/**
 * Area scope of an area-level admin. An Area Admin has one area (roleTag); a Murabi
 * Admin holds a list of 1..MAX_MURABI_AREAS areas in one district (`murabiAreas`).
 * An area = an anchor group + its name; scoping matches every group in the district
 * with that name (anchored, case-insensitive) — the rule areaGroupIdsFor always used.
 *
 * Pure functions only; middleware/auth.js runs the queries.
 */
import { MAX_MURABI_AREAS } from '../config/features.js';

export { MAX_MURABI_AREAS };

const OBJECT_ID = /^[a-f\d]{24}$/i;
const idOf = (v) => (v ? String(v._id ?? v) : '');
const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const sameName = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

export const isMurabi = (user) => user?.role === 'group_admin' && user.adminKind === 'murabi';

/** Every area the account holds, ignoring the area switcher. [{ group, name }] */
export const allAreasOf = (user) => {
  if (user?.role !== 'group_admin') return [];
  if (isMurabi(user) && user.murabiAreas?.length) {
    return user.murabiAreas.map((a) => ({ group: a.group?._id ?? a.group, name: a.name }));
  }
  const name = user.roleTag?.roleDescription;
  if (!name) return [];
  return [{ group: user.roleTag?.areaId?._id ?? user.roleTag?.areaId ?? user.group?._id ?? user.group, name }];
};

/**
 * The area a Murabi picked in the area switcher (X-Area-Scope header), or null.
 * Only an area of their own list counts — the header can narrow scope, never widen it.
 */
export const selectedAreaOf = (user, requested) => {
  if (!isMurabi(user) || typeof requested !== 'string' || !OBJECT_ID.test(requested)) return null;
  return allAreasOf(user).some((a) => idOf(a.group) === requested) ? requested : null;
};

/** Areas the current request covers: the switcher's area when one is picked, else all. */
export const areasOf = (user) => {
  const areas = allAreasOf(user);
  if (!user?.selectedArea) return areas;
  return areas.filter((a) => idOf(a.group) === String(user.selectedArea));
};

/**
 * Group query for the areas a request covers; `only` narrows to one of them.
 * null when there is nothing to match (no district, no area, `only` outside the list).
 */
export const areaGroupQuery = (user, { only } = {}) => {
  const district = idOf(user?.district);
  const areas = areasOf(user).filter((a) => !only || idOf(a.group) === String(only));
  if (!district || areas.length === 0) return null;
  return { district, name: { $in: areas.map((a) => new RegExp(`^${escapeRe(a.name)}$`, 'i')) } };
};

/** Does this admin's area list include a group with this name? (member view checks) */
export const coversAreaName = (user, groupName) =>
  !!groupName && areasOf(user).some((a) => sameName(a.name, groupName));

/** Request body → unique area group ids. Accepts ids or { group } objects. */
export const parseAreaIds = (input) => {
  if (!Array.isArray(input)) return { error: { status: 400, message: 'Choose the areas this Murabi Admin manages.' } };
  const ids = [];
  for (const item of input) {
    const id = typeof item === 'string' ? item : idOf(item?.group);
    if (!OBJECT_ID.test(id)) return { error: { status: 400, message: 'One of the chosen areas is not valid.' } };
    if (!ids.includes(id)) ids.push(id);
  }
  return { ids };
};

/**
 * Validate a Murabi's areas against the loaded groups. Areas sharing a name are one
 * area (the first pick wins). Returns { areas: [{ group, name }] } or { error }.
 */
export const resolveMurabiAreas = ({ ids, district, groups }) => {
  const byId = new Map(groups.map((gr) => [idOf(gr._id), gr]));
  const areas = [];
  for (const id of ids) {
    const group = byId.get(id);
    if (!group) return { error: { status: 400, message: 'One of the chosen areas no longer exists. Reload and choose again.' } };
    if (idOf(group.district) !== idOf(district)) {
      return { error: { status: 400, message: `${group.name} is not in this Murabi Admin's district.` } };
    }
    if (!areas.some((a) => sameName(a.name, group.name))) areas.push({ group: group._id, name: group.name });
  }
  if (areas.length === 0) return { error: { status: 400, message: 'Choose at least one area.' } };
  if (areas.length > MAX_MURABI_AREAS) {
    return { error: { status: 400, message: `A Murabi Admin can hold at most ${MAX_MURABI_AREAS} areas.` } };
  }
  return { areas };
};

/**
 * One Murabi per area: which `wanted` areas another (active) Murabi already holds.
 * Compared by area name, the same rule scoping uses. `others` = the other active
 * Murabi accounts of the district. Returns [{ area, murabi }].
 */
export const murabiAreaConflicts = (wanted, others) => {
  const conflicts = [];
  for (const area of wanted) {
    const holder = others.find((o) => allAreasOf(o).some((a) => sameName(a.name, area.name)));
    if (holder) conflicts.push({ area: area.name, murabi: holder.name });
  }
  return conflicts;
};

/**
 * May `editor` create or change this admin account (`target` = the account as it
 * will be saved)? State admins: any. District admins: Murabi accounts in their own
 * district only. null when allowed, else { status, message }.
 */
export const murabiManageError = (editor, target) => {
  if (editor?.role === 'state_admin') return null;
  if (editor?.role === 'district_admin') {
    if (!isMurabi(target)) return { status: 403, message: 'District admins can only add or change Murabi Admin accounts.' };
    if (!idOf(editor.district) || idOf(target.district) !== idOf(editor.district)) {
      return { status: 403, message: 'You can only manage Murabi Admins in your own district.' };
    }
    return null;
  }
  return { status: 403, message: 'Access denied' };
};

/**
 * A district's areas, one row per area name — the first group is the anchor (the
 * same one areaOf / reports use) — each with the active Murabi holding it, if any.
 * `groups` in DB order, `murabis` = the district's active Murabi accounts.
 */
export const areasWithMurabis = (groups, murabis) => {
  const rows = [];
  for (const group of groups) {
    const row = rows.find((r) => sameName(r.name, group.name));
    if (row) {
      row.groupIds.push(group._id);
      continue;
    }
    const holder = murabis.find((m) => allAreasOf(m).some((a) => sameName(a.name, group.name)));
    rows.push({
      group: group._id,
      name: group.name,
      code: group.code,
      groupIds: [group._id],
      murabi: holder ? { _id: holder._id, name: holder.name, phone: holder.phone } : null,
    });
  }
  return rows;
};

/**
 * Which groups' areas have an active Murabi: same district, same area name. Shaped
 * like dashboardOverview's areaCoverage — { total, withoutMurabi, byDistrict, isCovered }.
 */
export const murabiCoverage = (groups, murabis) => {
  const keyOf = (district, name) => `${idOf(district)}|${String(name || '').trim().toLowerCase()}`;
  const covered = new Set(murabis.flatMap((m) => allAreasOf(m).map((a) => keyOf(m.district, a.name))));
  const isCovered = (g) => covered.has(keyOf(g.district, g.name));
  const byDistrict = new Map();
  let withoutMurabi = 0;
  for (const g of groups) {
    const key = idOf(g.district);
    const entry = byDistrict.get(key) || { areas: 0, withoutMurabi: 0 };
    entry.areas += 1;
    if (!isCovered(g)) {
      entry.withoutMurabi += 1;
      withoutMurabi += 1;
    }
    byDistrict.set(key, entry);
  }
  return { total: groups.length, withoutMurabi, byDistrict, isCovered };
};
