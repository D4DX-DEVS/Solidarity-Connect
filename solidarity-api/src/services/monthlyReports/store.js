// Monthly reports: database helpers shared by the admin and member routes.
import ReportForm from '../../models/ReportForm.js';
import ReportFormVersion from '../../models/ReportFormVersion.js';
import Group from '../../models/Group.js';
import { isAreaLevelAdmin, areaGroupIdsFor } from '../../middleware/auth.js';
import { areasOf, isMurabi } from '../murabiAreas.js';
import { REPORT_LEVELS, normaliseFormFields } from './fields.js';
import { DEFAULT_FORMS } from './defaultForms.js';

let formsReady = false;

/**
 * Seed and publish the starter form for any level that has none yet.
 * Idempotent and race-safe: the unique indexes reject a second insert.
 */
export async function ensureForms() {
  if (formsReady) return;
  for (const level of REPORT_LEVELS) {
    const exists = await ReportForm.exists({ level });
    if (exists) continue;
    const { title, fields: raw } = DEFAULT_FORMS[level];
    const { fields, nextFieldId } = normaliseFormFields(raw, { savedIds: [], nextFieldId: 1 });
    try {
      await ReportFormVersion.create({ level, version: 1, title, fields });
      await ReportForm.create({ level, title, fields, nextFieldId, version: 1, publishedAt: new Date() });
    } catch (error) {
      if (error?.code !== 11000) throw error; // another request seeded it first
    }
  }
  formsReady = true;
}

/** Fields of a published form version, or null when that version does not exist. */
export async function publishedForm(level, version) {
  if (!version) return null;
  return ReportFormVersion.findOne({ level, version }).select('level version title fields').lean();
}

const idOf = (value) => (value ? String(value._id ?? value) : null);

/** Area proper (roleTag 'area') — the only group admins who fill the area report. */
export const isAreaAdminProper = (user) =>
  user?.role === 'group_admin' && user.roleTag?.type === 'area' &&
  user.adminKind !== 'murabi' && user.adminKind !== 'coordinator';

/** The area (group) an admin belongs to — same rule as member scoping. */
export async function areaOf(user) {
  if (isAreaLevelAdmin(user)) {
    const ids = await areaGroupIdsFor(user);
    if (ids.length > 0) return idOf(ids[0]);
    if (user.roleTag?.areaId) return idOf(user.roleTag.areaId);
  }
  return idOf(user.group);
}

/** Who saved a report — stamped on every save, so later account changes never rewrite history. */
export const reportKindOf = (user) => {
  if (user?.role === 'state_admin') return 'state';
  if (user?.role === 'district_admin') return 'district';
  if (user?.adminKind === 'murabi' || user?.adminKind === 'coordinator') return user.adminKind;
  return 'area';
};

const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** An area's anchor group (the first group of the district with that name) — the one areaOf uses. */
async function anchorGroupOf(user, area) {
  const district = idOf(user.district);
  if (!district || !area?.name) return null;
  const group = await Group.findOne({ district, name: new RegExp(`^${escapeRe(area.name)}$`, 'i') }).select('_id').lean();
  return group ? idOf(group._id) : null;
}

const DEFAULT_DEPS = {
  anchorOf: anchorGroupOf,
  groupById: (id) => Group.findById(id).select('name district').lean(),
  areaOf,
};

/**
 * Where an admin sits for monthly reports.
 *   level/scopeKey/district/area — the report they own or view as "theirs"
 *   canFill — may create and edit that report (area admins proper and Murabis, for each of their areas)
 *   canMark — may make the one-click area mark (area admins proper and Murabis)
 *   areas   — area-level: [{ id, name }] they can switch between (a Murabi: their list)
 *   view    — what the consolidated view covers: 'all' | { district } | { district, area } | { district, areas }
 * `area` picks one of a Murabi's areas in scope (the area switcher, when set, leaves just
 * that one; else all, defaulting to the first); one outside them sets `areaDenied`. Returns null for an admin with no resolvable scope.
 */
export async function reportScopeFor(user, { area: wanted } = {}, deps = DEFAULT_DEPS) {
  if (user.role === 'state_admin') {
    return { level: 'state', scopeKey: 'state', district: null, area: null, canFill: true, canMark: false, view: 'all', label: 'State' };
  }
  if (user.role === 'district_admin') {
    const district = idOf(user.district);
    if (!district) return null;
    return {
      level: 'district', scopeKey: `district:${district}`, district, area: null,
      canFill: true, canMark: false, view: { district }, label: user.district?.name || 'District',
    };
  }
  if (user.role !== 'group_admin') return null;

  if (isMurabi(user) && user.murabiAreas?.length) {
    const district = idOf(user.district);
    if (!district) return null;
    // areasOf honours the area switcher: with one area picked, only that area is in scope
    const anchors = await Promise.all(areasOf(user).map(async (a) => ({ id: await deps.anchorOf(user, a), group: idOf(a.group), name: a.name })));
    const areas = anchors.filter((a) => a.id);
    if (areas.length === 0) return null;
    const pick = wanted ?? user.selectedArea;
    const match = pick ? areas.find((a) => a.id === String(pick) || a.group === String(pick)) : null;
    const current = match || areas[0];
    return {
      level: 'area', scopeKey: `area:${current.id}`, district, area: current.id,
      canFill: true, canMark: true, label: current.name,
      areas: areas.map(({ id, name }) => ({ id, name })),
      view: { district, areas: areas.map((a) => a.id) },
      ...(wanted && !match ? { areaDenied: true } : {}),
    };
  }

  const area = await deps.areaOf(user);
  if (!area) return null;
  const group = await deps.groupById(area);
  if (!group) return null;
  const district = idOf(group.district);
  const proper = isAreaAdminProper(user);
  return {
    level: 'area', scopeKey: `area:${area}`, district, area,
    canFill: proper, canMark: proper, view: { district, area }, label: group.name,
    areas: [{ id: area, name: group.name }],
    ...(wanted && String(wanted) !== area ? { areaDenied: true } : {}),
  };
}

/** Whether a viewer scope covers a report. */
export function scopeCovers(scope, report) {
  if (!scope) return false;
  if (scope.view === 'all') return true;
  if (scope.view.areas) return report.level === 'area' && scope.view.areas.includes(idOf(report.area));
  if (scope.view.area) return report.level === 'area' && idOf(report.area) === scope.view.area;
  return report.level !== 'state' && idOf(report.district) === scope.view.district;
}

/** The area form's Mark question (flagged in Setup), or null until one is chosen. */
export const markFieldOf = (fields) => (fields || []).find((f) => f.murabiMark && f.type === 'yesno') || null;

/**
 * Apply a one-click mark to a report document (plain or Mongoose): the mark itself,
 * who made it and as which kind, a history entry, and the Mark question's answer
 * when Setup flagged one.
 */
export function applyMark(report, { value, userId, kind, field, now }) {
  report.mark = { value: Boolean(value), by: userId, byKind: kind, at: now };
  const changed = [];
  if (field) {
    const key = `f${field.id}`;
    const answer = value ? 'yes' : 'no';
    if (report.answers?.[key] !== answer) changed.push(field.id);
    report.answers = { ...(report.answers || {}), [key]: answer };
  }
  report.history.push({ by: userId, at: now, action: value ? 'marked' : 'unmarked', byKind: kind, changed });
  return report;
}

/** Uploaded files must come from our own storage — same base URL the uploads route builds. */
export function isAllowedFileUrl(url) {
  const bucket = process.env.DO_SPACES_BUCKET;
  const cdn = process.env.DO_SPACES_CDN_ENDPOINT;
  const base = cdn
    ? cdn.replace(/\/$/, '')
    : bucket && process.env.DO_SPACES_ENDPOINT
      ? `https://${bucket}.${process.env.DO_SPACES_ENDPOINT.replace('https://', '')}`
      : null;
  // Without storage configured (local dev) only the scheme check applies.
  return base ? url.startsWith(`${base}/`) : true;
}
