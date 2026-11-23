import {
  murabiAreaConflicts,
  areasWithMurabis,
  murabiCoverage,
  murabiManageError,
  MAX_MURABI_AREAS,
  areasOf,
  areaGroupQuery,
  selectedAreaOf,
  coversAreaName,
  parseAreaIds,
  resolveMurabiAreas,
} from '../murabiAreas.js';

const D1 = 'd1d1d1d1d1d1d1d1d1d1d1d1';
const D2 = 'd2d2d2d2d2d2d2d2d2d2d2d2';
const g = (id, name, district = D1) => ({ _id: id.padEnd(24, '0'), name, district });
const A = g('a', 'Kondotty');
const B = g('b', 'Areekode');
const C = g('c', 'Manjeri');
const OTHER = g('e', 'Tirur', D2);

const murabi = (areas, extra = {}) => ({
  role: 'group_admin',
  adminKind: 'murabi',
  district: { _id: D1 },
  group: { _id: areas[0]?._id },
  roleTag: { type: 'murabi', areaId: areas[0]?._id, roleDescription: areas[0]?.name },
  murabiAreas: areas.map((a) => ({ group: a._id, name: a.name })),
  ...extra,
});
const areaAdmin = { role: 'group_admin', adminKind: 'area', district: { _id: D1 }, group: { _id: A._id }, roleTag: { type: 'area', areaId: A._id, roleDescription: 'Kondotty' } };

describe('areasOf', () => {
  test('a Murabi covers every area in their list', () => {
    expect(areasOf(murabi([A, B, C])).map((a) => a.name)).toEqual(['Kondotty', 'Areekode', 'Manjeri']);
  });

  test('an area admin covers the one area on their roleTag', () => {
    expect(areasOf(areaAdmin)).toEqual([{ group: A._id, name: 'Kondotty' }]);
  });

  test('a Murabi not yet migrated falls back to the roleTag area', () => {
    expect(areasOf(murabi([A], { murabiAreas: [] }))).toEqual([{ group: A._id, name: 'Kondotty' }]);
  });

  test('an area selected in the switcher narrows to that area only', () => {
    const user = { ...murabi([A, B, C]), selectedArea: String(B._id) };
    expect(areasOf(user)).toEqual([{ group: B._id, name: 'Areekode' }]);
  });

  test('no area for admins without one, or non group admins', () => {
    expect(areasOf({ role: 'group_admin', roleTag: {} })).toEqual([]);
    expect(areasOf({ role: 'district_admin', district: { _id: D1 } })).toEqual([]);
    expect(areasOf(null)).toEqual([]);
  });
});

describe('selectedAreaOf', () => {
  test('accepts only an area in the Murabi list', () => {
    const user = murabi([A, B]);
    expect(selectedAreaOf(user, String(B._id))).toBe(String(B._id));
    expect(selectedAreaOf(user, String(C._id))).toBeNull();
    expect(selectedAreaOf(user, 'not-an-id')).toBeNull();
    expect(selectedAreaOf(user, undefined)).toBeNull();
  });

  test('is ignored for everyone but a Murabi', () => {
    expect(selectedAreaOf(areaAdmin, String(A._id))).toBeNull();
  });
});

describe('areaGroupQuery', () => {
  test('Murabi with 3 areas: union of their names, in their district', () => {
    const q = areaGroupQuery(murabi([A, B, C]));
    expect(q.district).toBe(D1);
    expect(q.name.$in).toHaveLength(3);
    expect(q.name.$in.map((r) => r.test('kondotty'))).toEqual([true, false, false]);
  });

  test('only: narrows to one area of the list, outside the list gives null', () => {
    const user = murabi([A, B, C]);
    expect(areaGroupQuery(user, { only: String(B._id) }).name.$in).toHaveLength(1);
    expect(areaGroupQuery(user, { only: String(OTHER._id) })).toBeNull();
  });

  test('names are anchored — ALAPPUZHA never matches AMBALAPPUZHA', () => {
    const user = { ...areaAdmin, roleTag: { type: 'area', roleDescription: 'ALAPPUZHA' } };
    const [re] = areaGroupQuery(user).name.$in;
    expect(re.test('ALAPPUZHA')).toBe(true);
    expect(re.test('AMBALAPPUZHA')).toBe(false);
  });

  test('regex characters in an area name are escaped', () => {
    const user = { ...areaAdmin, roleTag: { type: 'area', roleDescription: 'A.B (East)' } };
    const [re] = areaGroupQuery(user).name.$in;
    expect(re.test('A.B (East)')).toBe(true);
    expect(re.test('AxB (East)')).toBe(false);
  });

  test('null without a district or any area', () => {
    expect(areaGroupQuery({ ...areaAdmin, district: null })).toBeNull();
    expect(areaGroupQuery({ role: 'group_admin', district: { _id: D1 }, roleTag: {} })).toBeNull();
  });
});

describe('coversAreaName', () => {
  test('matches a member group name against any of the areas, case-insensitively', () => {
    const user = murabi([A, B]);
    expect(coversAreaName(user, 'AREEKODE')).toBe(true);
    expect(coversAreaName(user, 'Manjeri')).toBe(false);
    expect(coversAreaName(user, '')).toBe(false);
  });
});

describe('parseAreaIds', () => {
  test('accepts ids or { group } objects, drops duplicates', () => {
    expect(parseAreaIds([String(A._id), { group: String(B._id) }, String(A._id)])).toEqual({ ids: [String(A._id), String(B._id)] });
  });

  test('rejects a non-array or a bad id', () => {
    expect(parseAreaIds('x').error).toBeDefined();
    expect(parseAreaIds(['nope']).error).toBeDefined();
  });
});

describe('resolveMurabiAreas', () => {
  const groups = [A, B, C, OTHER];
  const run = (ids, district = D1) => resolveMurabiAreas({ ids, district, groups });

  test('returns { group, name } in the requested order', () => {
    expect(run([String(C._id), String(A._id)])).toEqual({
      areas: [{ group: C._id, name: 'Manjeri' }, { group: A._id, name: 'Kondotty' }],
    });
  });

  test('at least one area', () => {
    expect(run([]).error.status).toBe(400);
  });

  test(`at most ${MAX_MURABI_AREAS} areas`, () => {
    const many = Array.from({ length: MAX_MURABI_AREAS + 1 }, (_, i) => g(`f${i}`, `Area ${i}`));
    const res = resolveMurabiAreas({ ids: many.map((x) => String(x._id)), district: D1, groups: many });
    expect(res.error.status).toBe(400);
  });

  test('an unknown area is rejected', () => {
    expect(run(['ffffffffffffffffffffffff']).error.status).toBe(400);
  });

  test('every area must be in the Murabi district', () => {
    expect(run([String(A._id), String(OTHER._id)]).error.message).toMatch(/Tirur/);
  });

  test('two picks with the same area name count as one area', () => {
    const twin = g('a2', 'KONDOTTY');
    const res = resolveMurabiAreas({ ids: [String(A._id), String(twin._id)], district: D1, groups: [A, twin] });
    expect(res.areas).toHaveLength(1);
  });
});

describe('murabiAreaConflicts — one Murabi per area', () => {
  const held = murabi([B], { _id: 'm2', name: 'Other Murabi' });

  test('an area another active Murabi holds is a conflict, matched by name', () => {
    const wanted = [{ group: A._id, name: 'Kondotty' }, { group: 'x', name: 'AREEKODE' }];
    expect(murabiAreaConflicts(wanted, [held])).toEqual([{ area: 'AREEKODE', murabi: 'Other Murabi' }]);
  });

  test('free areas are fine', () => {
    expect(murabiAreaConflicts([{ group: C._id, name: 'Manjeri' }], [held])).toEqual([]);
  });

  test('legacy single-area Murabis count by their roleTag area', () => {
    const legacy = murabi([C], { murabiAreas: [], name: 'Legacy' });
    expect(murabiAreaConflicts([{ group: C._id, name: 'Manjeri' }], [legacy])).toHaveLength(1);
  });
});

describe('murabiManageError — who may create or edit a Murabi account', () => {
  const state = { role: 'state_admin' };
  const district = { role: 'district_admin', district: { _id: D1 } };
  const target = { role: 'group_admin', adminKind: 'murabi', district: D1 };

  test('state admin: any account', () => {
    expect(murabiManageError(state, { role: 'district_admin' })).toBeNull();
  });

  test('district admin: Murabi accounts in their own district only', () => {
    expect(murabiManageError(district, target)).toBeNull();
    expect(murabiManageError(district, { ...target, district: D2 }).status).toBe(403);
    expect(murabiManageError(district, { ...target, adminKind: 'area' }).status).toBe(403);
    expect(murabiManageError(district, { role: 'district_admin', district: D1 }).status).toBe(403);
  });

  test('nobody else', () => {
    expect(murabiManageError(areaAdmin, target).status).toBe(403);
    expect(murabiManageError(undefined, target).status).toBe(403);
  });
});

describe('areasWithMurabis — the district area list for pickers and the Areas panel', () => {
  const twin = g('a2', 'KONDOTTY');
  const m = murabi([B], { _id: 'm1', name: 'Rashid', phone: '9000000001' });

  test('one row per area name (first group is the anchor), with its Murabi', () => {
    const rows = areasWithMurabis([A, twin, B, C], [m]);
    expect(rows.map((r) => [r.name, r.groupIds.length, r.murabi?.name ?? null])).toEqual([
      ['Kondotty', 2, null],
      ['Areekode', 1, 'Rashid'],
      ['Manjeri', 1, null],
    ]);
    expect(rows[0].group).toBe(A._id);
  });
});

describe('murabiCoverage — areas without a Murabi', () => {
  const twin = g('a2', 'KONDOTTY');
  test('counts groups whose area (by name, per district) no active Murabi holds', () => {
    const m = murabi([A, B]);
    const cov = murabiCoverage([A, twin, B, C, OTHER], [m]);
    expect(cov.withoutMurabi).toBe(2); // Manjeri + Tirur
    expect(cov.byDistrict.get(D1)).toEqual({ areas: 4, withoutMurabi: 1 });
    expect(cov.byDistrict.get(D2)).toEqual({ areas: 1, withoutMurabi: 1 });
    expect(cov.isCovered(twin)).toBe(true);
    expect(cov.isCovered(C)).toBe(false);
  });

  test('a Murabi of another district does not cover a same-named area', () => {
    const elsewhere = murabi([g('z', 'Manjeri', D2)], { district: { _id: D2 } });
    expect(murabiCoverage([C], [elsewhere]).withoutMurabi).toBe(1);
  });
});
