import { reportKindOf, reportScopeFor, scopeCovers, applyMark, markFieldOf } from '../store.js';
import { normaliseFormFields } from '../fields.js';

const D1 = 'd1d1d1d1d1d1d1d1d1d1d1d1';
const D2 = 'd2d2d2d2d2d2d2d2d2d2d2d2';
const id = (c) => c.repeat(24);
const A = id('a'); const B = id('b'); const C = id('c'); const X = id('e');

const murabi = {
  _id: 'u1', role: 'group_admin', adminKind: 'murabi', district: { _id: D1 },
  group: { _id: A }, roleTag: { type: 'murabi', areaId: A, roleDescription: 'Kondotty' },
  murabiAreas: [{ group: A, name: 'Kondotty' }, { group: B, name: 'Areekode' }, { group: C, name: 'Manjeri' }],
};
const areaAdmin = { _id: 'u2', role: 'group_admin', adminKind: 'area', district: { _id: D1 }, group: { _id: A }, roleTag: { type: 'area', areaId: A, roleDescription: 'Kondotty' } };
const coordinator = { ...areaAdmin, _id: 'u3', adminKind: 'coordinator', roleTag: { type: 'coordinator', areaId: A, roleDescription: 'Kondotty' } };

// Anchor = the area's own group here; group lookups by id answer from this table.
const deps = {
  anchorOf: async (_user, area) => String(area.group),
  groupById: async (gid) => ({ [A]: { name: 'Kondotty', district: D1 } }[gid] || null),
  areaOf: async () => A,
};

describe('reportKindOf', () => {
  test('stamps who saved: state / district / area / murabi / coordinator', () => {
    expect(reportKindOf({ role: 'state_admin' })).toBe('state');
    expect(reportKindOf({ role: 'district_admin' })).toBe('district');
    expect(reportKindOf(areaAdmin)).toBe('area');
    expect(reportKindOf(murabi)).toBe('murabi');
    expect(reportKindOf(coordinator)).toBe('coordinator');
  });
});

describe('reportScopeFor — Murabi', () => {
  test('lists every area and defaults to the first; fills and marks like an Area Admin', async () => {
    const scope = await reportScopeFor(murabi, {}, deps);
    expect(scope.areas.map((a) => a.name)).toEqual(['Kondotty', 'Areekode', 'Manjeri']);
    expect(scope.scopeKey).toBe(`area:${A}`);
    expect(scope.canFill).toBe(true);
    expect(scope.canMark).toBe(true);
    expect(scope.view).toEqual({ district: D1, areas: [A, B, C] });
  });

  test('?area picks one of their areas — the same report document the Area Admin fills', async () => {
    const scope = await reportScopeFor(murabi, { area: B }, deps);
    expect(scope.scopeKey).toBe(`area:${B}`);
    expect(scope.label).toBe('Areekode');
  });

  test('the area switcher narrows the report scope to that one area', async () => {
    const narrowed = { ...murabi, selectedArea: C };
    const scope = await reportScopeFor(narrowed, {}, deps);
    expect(scope.area).toBe(C);
    expect(scope.areas.map((a) => a.name)).toEqual(['Manjeri']);
    expect(scope.view).toEqual({ district: D1, areas: [C] });
    // another of their areas while the switcher is on Manjeri: denied, never a silent swap
    expect((await reportScopeFor(narrowed, { area: B }, deps)).areaDenied).toBe(true);
  });

  test('an area outside the list is flagged, not silently swapped', async () => {
    const scope = await reportScopeFor(murabi, { area: X }, deps);
    expect(scope.areaDenied).toBe(true);
  });
});

describe('reportScopeFor — area admins', () => {
  test('area admin proper: fills and marks their one area', async () => {
    const scope = await reportScopeFor(areaAdmin, {}, deps);
    expect(scope).toMatchObject({ scopeKey: `area:${A}`, canFill: true, canMark: true, view: { district: D1, area: A } });
    expect(scope.areas).toEqual([{ id: A, name: 'Kondotty' }]);
  });

  test('coordinator: view only', async () => {
    const scope = await reportScopeFor(coordinator, {}, deps);
    expect(scope.canFill).toBe(false);
    expect(scope.canMark).toBe(false);
  });
});

describe('scopeCovers', () => {
  const view = { view: { district: D1, areas: [A, B] } };
  test('a Murabi covers each own area report', () => {
    expect(scopeCovers(view, { level: 'area', area: A, district: D1 })).toBe(true);
    expect(scopeCovers(view, { level: 'area', area: B, district: D1 })).toBe(true);
  });
  test('not another area of the same district, nor district / state reports', () => {
    expect(scopeCovers(view, { level: 'area', area: C, district: D1 })).toBe(false);
    expect(scopeCovers(view, { level: 'district', district: D1 })).toBe(false);
    expect(scopeCovers(view, { level: 'state' })).toBe(false);
    expect(scopeCovers(view, { level: 'area', area: A, district: D2 })).toBe(true);
  });
});

describe('applyMark', () => {
  const field = { id: 7, type: 'yesno', label: 'Done?', murabiMark: true };
  const now = new Date('2026-11-20T10:00:00Z');

  test('records the mark, who and which kind, and a history entry', () => {
    const report = { answers: {}, history: [] };
    applyMark(report, { value: true, userId: 'u1', kind: 'murabi', field: null, now });
    expect(report.mark).toEqual({ value: true, by: 'u1', byKind: 'murabi', at: now });
    expect(report.history).toEqual([{ by: 'u1', at: now, action: 'marked', byKind: 'murabi', changed: [] }]);
  });

  test('a flagged Mark question gets the answer too', () => {
    const report = { answers: { f1: 'x' }, history: [] };
    applyMark(report, { value: true, userId: 'u2', kind: 'area', field, now });
    expect(report.answers).toEqual({ f1: 'x', f7: 'yes' });
    expect(report.history[0].changed).toEqual([7]);
    applyMark(report, { value: false, userId: 'u2', kind: 'area', field, now });
    expect(report.answers.f7).toBe('no');
    expect(report.history[1].action).toBe('unmarked');
  });
});

describe('Mark question in Setup', () => {
  const norm = (fields) => normaliseFormFields(fields, { savedIds: [], nextFieldId: 1 });

  test('a yes/no question can be flagged; markFieldOf finds it', () => {
    const { fields } = norm([{ id: 1, type: 'yesno', label: 'Done?', murabiMark: true }, { id: 2, type: 'text', label: 'Note', murabiMark: true }]);
    expect(fields[0].murabiMark).toBe(true);
    expect(fields[1].murabiMark).toBeUndefined();
    expect(markFieldOf(fields)?.id).toBe(1);
    expect(markFieldOf([])).toBeNull();
  });

  test('only one, and never inside a per-unit section', () => {
    expect(norm([{ id: 1, type: 'yesno', label: 'A', murabiMark: true }, { id: 2, type: 'yesno', label: 'B', murabiMark: true }]).error).toMatch(/Only one/);
    expect(norm([{ id: 1, type: 'heading', label: 'Units', repeat: true }, { id: 2, type: 'yesno', label: 'B', murabiMark: true }]).error).toMatch(/per-unit/);
  });
});
