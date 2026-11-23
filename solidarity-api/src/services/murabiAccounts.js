/**
 * Murabi Admin accounts: the DB side of murabiAreas.js — load the chosen areas,
 * check one Murabi per area, and set the account's area list + its first area.
 */
import Group from '../models/Group.js';
import User from '../models/User.js';
import { allAreasOf, isMurabi, murabiAreaConflicts, parseAreaIds, resolveMurabiAreas } from './murabiAreas.js';

const idOf = (v) => (v ? String(v._id ?? v) : '');

/** Other active Murabi accounts of a district (optionally excluding one account). */
export const otherMurabisOf = (district, exceptId) => User.find({
  role: 'group_admin',
  adminKind: 'murabi',
  isActive: true,
  district,
  ...(exceptId ? { _id: { $ne: exceptId } } : {}),
}).select('name phone role adminKind district group roleTag murabiAreas').lean();

/** 409 naming the Murabi who already holds an area, or null. */
export async function murabiConflictError(user, areas) {
  const conflicts = murabiAreaConflicts(areas, await otherMurabisOf(idOf(user.district), user._id));
  if (conflicts.length === 0) return null;
  const list = conflicts.map((c) => `${c.area} (${c.murabi})`).join(', ');
  return { status: 409, message: `Each area can have only one Murabi Admin. Already assigned: ${list}.`, data: { conflicts } };
}

/**
 * Set a Murabi account's areas from a request body value (ids or { group }).
 * `user.district` must already be set. Sets murabiAreas and `group` = the first area,
 * so applyAreaAccess then points roleTag at it. Returns {} or { error }.
 */
export async function applyMurabiAreas(user, input) {
  if (!idOf(user.district)) return { error: { status: 400, message: 'Select the district of this Murabi Admin.' } };
  const parsed = parseAreaIds(input);
  if (parsed.error) return parsed;
  const groups = await Group.find({ _id: { $in: parsed.ids } }).select('name district').lean();
  const resolved = resolveMurabiAreas({ ids: parsed.ids, district: user.district, groups });
  if (resolved.error) return resolved;
  if (user.isActive !== false) {
    const conflict = await murabiConflictError(user, resolved.areas);
    if (conflict) return { error: conflict };
  }
  user.murabiAreas = resolved.areas;
  user.group = resolved.areas[0].group;
  return {};
}

/** Re-activating a Murabi: their areas must still be free. Returns null or an error. */
export async function reactivationError(user) {
  if (!isMurabi(user)) return null;
  return murabiConflictError(user, allAreasOf(user));
}
