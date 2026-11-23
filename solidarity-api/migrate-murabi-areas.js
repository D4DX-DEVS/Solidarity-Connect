/**
 * Migration: give every existing Murabi Admin account an area list (User.murabiAreas).
 *
 * Murabi Admins can now hold 1–6 areas. Accounts created before that had one area,
 * on roleTag (areaId + roleDescription) / group. This sets
 *   murabiAreas = [{ group: <their area's anchor group>, name: <area name> }]
 * so nothing changes for them until an admin adds areas. It also reports:
 *   - accounts whose area cannot be resolved (left untouched),
 *   - areas held by more than one active Murabi (one Murabi per area is enforced
 *     from now on; existing doubles must be fixed by hand on the Admins page).
 *
 * Usage:
 *   node migrate-murabi-areas.js            (dry run — reports, changes nothing)
 *   node migrate-murabi-areas.js --execute  (apply; backup under backups/murabi-areas-<stamp>/)
 */
import mongoose from 'mongoose';
import dotenv from 'dotenv';
import { mkdirSync, writeFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

import User from './src/models/User.js';
import Group from './src/models/Group.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: join(__dirname, '.env') });

const EXECUTE = process.argv.includes('--execute');
const log = (...args) => console.log(...args);
const idOf = (v) => (v ? String(v._id ?? v) : '');
const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The area's anchor group: the first group of the district with that name (same rule as areaOf). */
async function anchorOf(user) {
  const name = user.roleTag?.roleDescription;
  const district = idOf(user.district);
  if (name && district) {
    const group = await Group.findOne({ district, name: new RegExp(`^${escapeRe(name)}$`, 'i') }).select('name').lean();
    if (group) return { group: group._id, name: group.name };
  }
  if (user.group) {
    const group = await Group.findById(user.group).select('name district').lean();
    if (group && (!district || idOf(group.district) === district)) return { group: group._id, name: group.name };
  }
  return null;
}

async function main() {
  await mongoose.connect(process.env.MONGODB_URI);
  log(EXECUTE ? 'EXECUTE — writing changes' : 'DRY RUN — nothing is written');

  const murabis = await User.find({ role: 'group_admin', adminKind: 'murabi' })
    .select('name phone district group roleTag murabiAreas isActive').lean();
  log(`Murabi Admin accounts: ${murabis.length}`);

  const updates = [];
  const unresolved = [];
  for (const user of murabis) {
    if (user.murabiAreas?.length) continue;
    const area = await anchorOf(user);
    if (!area) {
      unresolved.push(user);
      continue;
    }
    updates.push({ user, area });
    log(`  · ${user.name} (${user.phone}) → ${area.name}`);
  }
  log(`To update: ${updates.length}, already migrated: ${murabis.length - updates.length - unresolved.length}`);
  for (const u of unresolved) log(`  ! cannot resolve the area of ${u.name} (${u.phone}) — left as is`);

  // One Murabi per area: report doubles among active accounts.
  const byArea = new Map();
  for (const user of murabis.filter((u) => u.isActive !== false)) {
    const area = updates.find((x) => x.user === user)?.area;
    const names = area ? [area.name] : (user.murabiAreas || []).map((a) => a.name);
    for (const name of names) {
      const key = `${idOf(user.district)}:${name.trim().toLowerCase()}`;
      byArea.set(key, [...(byArea.get(key) || []), user]);
    }
  }
  for (const [key, users] of byArea) {
    if (users.length > 1) log(`  ! area ${key.split(':')[1]} has ${users.length} active Murabis: ${users.map((u) => `${u.name} (${u.phone})`).join(', ')}`);
  }

  if (EXECUTE && updates.length > 0) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const dir = join(__dirname, 'backups', `murabi-areas-${stamp}`);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'before.json'), JSON.stringify(updates.map((x) => x.user), null, 2));
    for (const { user, area } of updates) {
      await User.updateOne({ _id: user._id }, { $set: { murabiAreas: [area] } });
    }
    log(`✓ updated ${updates.length} account(s); backup in ${dir}`);
  }

  await mongoose.disconnect();
}

main().catch(async (error) => {
  console.error(error);
  await mongoose.disconnect();
  process.exit(1);
});
