import express from 'express';
import User from '../models/User.js';
import Member from '../models/Member.js';
import Group from '../models/Group.js';
import otpService from '../services/otpService.js';
import { attachLeaderUnits } from '../services/leaderUnits.js';
import { authenticate, requireRole, matchesLeaderRoleType, canManageLeaderTarget, leaderEditScopeFor, leaderEditError } from '../middleware/auth.js';
import { compareRecords } from '../services/personLeaderRoles.js';
import { applyAreaAccess, attachPersonLinks, leaderRecordError, listPeople, loadPersonRecords, planPersonSync, savePersonEdit, syncNewAccount } from '../services/personRecords.js';
import { isMurabi, murabiManageError } from '../services/murabiAreas.js';
import { applyMurabiAreas, reactivationError } from '../services/murabiAccounts.js';
import { 
  paginationValidation,
  objectIdValidation,
  handleValidationErrors
} from '../middleware/validation.js';
import { body } from 'express-validator';

const router = express.Router();

const ADMIN_KINDS = ['area', 'murabi', 'coordinator'];
// Fields POST /users takes from the body; everything else is derived on the server.
const CREATE_FIELDS = ['name', 'phone', 'email', 'role', 'adminKind', 'district', 'group'];
// What a district admin may change on a Murabi Admin in their district.
const DISTRICT_EDIT_FIELDS = ['name', 'email', 'murabiAreas'];
const idOf = (v) => String(v?._id || v || '');
const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Every group id of the area `groupId` belongs to (same name, same district). */
async function sameAreaGroupIds(groupId) {
  const id = String(groupId);
  if (!/^[a-f\d]{24}$/i.test(id)) return [id];
  const area = await Group.findById(id).select('name district').lean();
  if (!area?.name) return [id];
  const groups = await Group.find({ district: area.district, name: new RegExp(`^${escapeRe(area.name)}$`, 'i') })
    .select('_id').lean();
  return [...new Set([id, ...groups.map((g) => idOf(g._id))])];
}

// @route   GET /api/users
// @desc    Get all users
// @access  Private (State Admin, District Admin)
router.get('/', authenticate, requireRole(['state_admin', 'district_admin']), paginationValidation, async (req, res) => {
  try {
    const {
      page = 1,
      limit = 20,
      sort = '-createdAt',
      role,
      adminKind,
      district,
      group,
      isActive,
      isLeader,
      withLinks,
      groupBy,
      severalAccounts,
      search
    } = req.query;

    let filter = {};
    if (role) filter.role = role;
    // Role Management's leader-status filter; $ne keeps records that never had the field.
    if (isLeader === 'true') filter.isLeader = true;
    if (isLeader === 'false') filter.isLeader = { $ne: true };
    // Area-level admins share role 'group_admin'; adminKind narrows to one flavour
    // (area / murabi / coordinator). Legacy rows predate the field, so a request for
    // 'area' must also match documents where it was never set.
    if (adminKind) {
      filter.adminKind = adminKind === 'area'
        ? { $in: ['area', null] }
        : adminKind;
    }
    if (district) filter.district = district;
    if (group) {
      // An area can span several groups with one name; a Murabi holds extra areas only in
      // murabiAreas (their `group` is the first one), so match both.
      const areaIds = await sameAreaGroupIds(group);
      filter.$and = [{ $or: [{ group: { $in: areaIds } }, { 'murabiAreas.group': { $in: areaIds } }] }];
    }
    if (isActive !== undefined) filter.isActive = isActive === 'true';
    if (search && search.trim()) {
      const searchRegex = { $regex: search.trim(), $options: 'i' };
      filter.$or = [
        { name: searchRegex },
        { phone: searchRegex },
        { email: searchRegex }
      ];
    }

    // District admins can only see users in their own district
    if (req.user.role === 'district_admin' && req.user.district) {
      filter.district = req.user.district._id || req.user.district;
    }

    const options = {
      page: parseInt(page),
      limit: parseInt(limit),
      sort,
      populate: [
        { path: 'district', select: 'name code' },
        { path: 'group', select: 'name code' }
      ]
    };

    // Role Management "All Roles": one row per person — their admin logins grouped by phone.
    const byPerson = groupBy === 'person' && !role && !adminKind;
    let result;
    if (byPerson) {
      const match = { ...filter };
      delete match.isLeader; // the person's Leader status — checked after grouping
      result = await listPeople({
        match,
        access: req.user.role === 'district_admin' && req.user.district ? { district: filter.district } : {},
        sort: options.sort,
        page: options.page,
        limit: options.limit,
        isLeader: isLeader === 'true' ? true : isLeader === 'false' ? false : undefined,
        severalAccounts: severalAccounts === 'true',
      });
    } else {
      result = await User.paginate(filter, options);
    }
    // Role Management: which of these people hold other logins, and where their roles are edited.
    const data = byPerson
      ? result.docs
      : withLinks === 'true'
        ? await attachPersonLinks(result.docs.map((doc) => doc.toJSON()))
        : result.docs;

    res.status(200).json({
      success: true,
      data,
      pagination: {
        currentPage: result.page,
        totalPages: result.totalPages,
        totalDocs: result.totalDocs,
        limit: result.limit,
        hasNextPage: result.hasNextPage,
        hasPrevPage: result.hasPrevPage
      }
    });

  } catch (error) {
    console.error('Get users error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch users'
    });
  }
});

// @route   GET /api/users/leaders
// @desc    Get all leaders from both User and Member collections
// @access  Private (authenticated users)
router.get('/leaders', authenticate, async (req, res) => {
  try {
    const {
      roleType,
      search,
      districtId,
      groupId,
      unitName,
      page = 1,
      limit = 50,
    } = req.query;

    const pageNum = parseInt(page);
    const limitNum = parseInt(limit);

    // Org-wide directory for every role: the page opens on State leaders and
    // the district/area/unit filters narrow from there.
    // Build filter common to both collections
    const filter = { isLeader: true };
    // roleType is filtered in JS after multi-role fan-out (extraRoleTags may match too).
    // State leaders are the shared top of the hierarchy — never scope them out,
    // otherwise district/area admins get an empty default "State" view.
    if (roleType !== 'state') {
      if (districtId) filter.district = districtId;
      if (groupId) filter.group = groupId;
    }
    if (unitName) filter['roleTag.name'] = unitName;
    if (search) {
      filter.$or = [
        { name: { $regex: search, $options: 'i' } },
        { phone: { $regex: search, $options: 'i' } },
        { 'roleTag.name': { $regex: search, $options: 'i' } },
        { 'extraRoleTags.name': { $regex: search, $options: 'i' } }
      ];
    }

    // Query both collections in parallel
    const [users, members, userCount, memberCount] = await Promise.all([
      User.find(filter)
        .select('name phone role adminKind roleTag extraRoleTags isLeader district group')
        .populate('district', 'name code')
        .populate('group', 'name code')
        .populate('roleTag.areaId', 'name code')
        .lean(),
      Member.find(filter)
        .select('name phone roleTag extraRoleTags isLeader district group address')
        .populate('district', 'name code')
        .populate('group', 'name code')
        .lean(),
      User.countDocuments(filter),
      Member.countDocuments(filter),
    ]);

    // Normalize member records to match user shape
    const normalizedMembers = members.map(m => ({
      ...m,
      role: 'member',
    }));

    // Deduplicate by phone number — prefer User record over Member record
    const normalizePhone = (raw) => {
      const digits = (raw || '').replace(/\D/g, '');
      // Strip leading 91 country code for Indian numbers (result should be 10 digits)
      if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
      return digits;
    };
    const seenPhones = new Set();
    const deduped = [];
    // Add users first (higher priority). One person can hold several logins
    // (e.g. State Admin + Murabi); keep the most senior so the badge is right.
    // Same order Role Management uses to pick where a person's roles are edited.
    const bySeniority = [...users].sort(compareRecords);
    for (const u of bySeniority) {
      const phone = normalizePhone(u.phone);
      if (phone && seenPhones.has(phone)) continue;
      if (phone) seenPhones.add(phone);
      deduped.push(u);
    }
    // Then add members only if their phone hasn't been seen
    // Duplicate member records of one phone: same order Role Management edits by.
    for (const m of [...normalizedMembers].sort(compareRecords)) {
      const phone = normalizePhone(m.phone);
      if (phone && seenPhones.has(phone)) continue;
      if (phone) seenPhones.add(phone);
      deduped.push(m);
    }

    // Multi-role fan-out: one row per role. roleSlot 0 = primary roleTag,
    // roleSlot N = extraRoleTags[N-1]. Rows carry the full extraRoleTags array
    // so the client can save slot-level edits back as a full replace.
    // canEdit: may this viewer change this person's leader roles (scope + hierarchy)?
    // Decided per person before fan-out, so every row of a person agrees.
    await attachLeaderUnits(deduped);
    const inEditScope = await leaderEditScopeFor(req.user);
    for (const leader of deduped) {
      leader.canEdit = inEditScope(leader) && canManageLeaderTarget(req.user, leader);
    }
    // A filter (district, area, unit) can hide the record that holds a person's roles,
    // leaving another copy on screen — that copy is view-only and names the real one.
    await attachPersonLinks(deduped);
    for (const leader of deduped) {
      if (leader.leaderRecord) leader.canEdit = false;
    }
    let expanded = [];
    for (const leader of deduped) {
      expanded.push({ ...leader, roleSlot: 0 });
      (leader.extraRoleTags || []).forEach((extra, i) => {
        if (!extra || (!extra.type && !extra.name)) return;
        expanded.push({ ...leader, roleTag: extra, roleSlot: i + 1 });
      });
    }
    if (roleType) expanded = expanded.filter(matchesLeaderRoleType(roleType));

    // Merge, sort, and paginate.
    // Primary sort: roleTag.listingOrder ASC (leaders without a listing order sink to the bottom),
    // then by roleTag.type, then by name — so the admin-defined order wins across all dashboards.
    const normalizeOrder = (v) => (typeof v === 'number' && !Number.isNaN(v) ? v : Number.POSITIVE_INFINITY);
    const combined = expanded.sort((a, b) => {
      const orderA = normalizeOrder(a.roleTag?.listingOrder);
      const orderB = normalizeOrder(b.roleTag?.listingOrder);
      if (orderA !== orderB) return orderA - orderB;

      const typeA = a.roleTag?.type || '';
      const typeB = b.roleTag?.type || '';
      if (typeA !== typeB) return typeA.localeCompare(typeB);

      return (a.name || '').localeCompare(b.name || '');
    });

    const total = combined.length;
    const start = (pageNum - 1) * limitNum;
    const paginated = combined.slice(start, start + limitNum);

    res.status(200).json({
      success: true,
      data: paginated,
      pagination: {
        currentPage: pageNum,
        totalDocs: total,
        totalPages: Math.ceil(total / limitNum),
        limit: limitNum,
        hasNextPage: start + limitNum < total,
        hasPrevPage: pageNum > 1,
      }
    });
  } catch (error) {
    console.error('Get leaders error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch leaders' });
  }
});

// @route   PATCH /api/users/:id/leader
// @desc    Update isLeader and roleTag for a user
// @access  Private (state_admin, district_admin, group_admin)
router.patch('/:id/leader',
  authenticate,
  requireRole(['state_admin', 'district_admin', 'group_admin']),
  objectIdValidation('id'),
  handleValidationErrors,
  async (req, res) => {
    try {
      const { isLeader, roleTag, extraRoles } = req.body;
      const targetUser = await User.findById(req.params.id)
        .populate('district', 'name code')
        .populate('group', 'name code');

      if (!targetUser) {
        return res.status(404).json({ success: false, message: 'User not found' });
      }

      const inScope = await leaderEditScopeFor(req.user);
      if (!inScope(targetUser)) {
        return res.status(403).json({ success: false, message: 'Access denied. This admin account is outside your district or area.' });
      }
      const denied = leaderEditError(req.user, targetUser, req.body);
      if (denied) {
        return res.status(denied.status).json({ success: false, message: denied.message });
      }
      // One person, several records on this phone: roles are edited on one of them only.
      const personRecords = await loadPersonRecords(targetUser);
      const elsewhere = leaderRecordError(targetUser, personRecords);
      if (elsewhere) {
        return res.status(elsewhere.status).json({ success: false, message: elsewhere.message, data: elsewhere.data });
      }
      const isStateAdmin = req.user.role === 'state_admin';

      targetUser.isLeader = isLeader !== undefined ? isLeader : targetUser.isLeader;

      const toOrder = (v) => {
        if (v === null || v === undefined || v === '') return null;
        const parsed = Number(v);
        return Number.isFinite(parsed) ? parsed : null;
      };
      if (isLeader === false) {
        targetUser.extraRoleTags = [];
      } else if (Array.isArray(extraRoles)) {
        // Full replace of additional roles (multi-role support).
        targetUser.extraRoleTags = extraRoles
          .filter((r) => r && (r.type || r.name))
          .map((r) => ({ type: r.type || undefined, name: r.name || undefined, listingOrder: toOrder(r.listingOrder) }));
      }

      if (isLeader === false) {
        // An area/unit admin's roleTag is also their access scope (isAreaLevelAdmin,
        // areaGroupIdsFor) — dropping leader status must not strip it.
        if (targetUser.role !== 'group_admin') targetUser.roleTag = undefined;
      } else if (roleTag) {
        // Normalise listingOrder: allow null/"" to clear it, cast strings to numbers.
        let nextListingOrder = targetUser.roleTag && targetUser.roleTag.listingOrder;
        if (roleTag.listingOrder !== undefined) {
          if (roleTag.listingOrder === null || roleTag.listingOrder === '') {
            nextListingOrder = null;
          } else {
            const parsed = Number(roleTag.listingOrder);
            nextListingOrder = Number.isFinite(parsed) ? parsed : null;
          }
        }

        targetUser.roleTag = {
          type: roleTag.type || (targetUser.roleTag && targetUser.roleTag.type),
          name: roleTag.name || (targetUser.roleTag && targetUser.roleTag.name),
          // areaId / roleDescription bind an admin to an area — state admin only.
          areaId: roleTag.areaId !== undefined && isStateAdmin ? (roleTag.areaId || null) : (targetUser.roleTag && targetUser.roleTag.areaId),
          roleDescription: roleTag.roleDescription !== undefined && isStateAdmin ? roleTag.roleDescription : (targetUser.roleTag && targetUser.roleTag.roleDescription),
          listingOrder: nextListingOrder
        };
      }

      // Copy the result to the person's member record and other admin logins.
      const sync = planPersonSync(req.user, targetUser, personRecords, inScope);
      if (sync.error) {
        return res.status(sync.error.status).json({ success: false, message: sync.error.message });
      }

      try {
        await savePersonEdit(targetUser, sync.changes);
      } catch (saveError) {
        if (saveError.name === 'ValidationError') {
          return res.status(400).json({ success: false, message: saveError.message });
        }
        console.error('Leader role save error:', saveError);
        return res.status(500).json({ success: false, message: "Couldn't save the leader roles. Nothing was changed — please try again." });
      }

      await targetUser.populate([
        { path: 'district', select: 'name code' },
        { path: 'group', select: 'name code' }
      ]);

      res.status(200).json({
        success: true,
        message: 'Leader status updated successfully',
        data: targetUser
      });
    } catch (error) {
      console.error('Update leader error:', error);
      res.status(500).json({ success: false, message: 'Failed to update leader status' });
    }
  }
);

// @route   GET /api/users/stats/overview
// @desc    Get users overview statistics
// @access  Private (State Admin only)
router.get('/stats/overview', authenticate, requireRole('state_admin'), async (req, res) => {
  try {
    const stats = await User.aggregate([
      {
        $group: {
          _id: null,
          totalUsers: { $sum: 1 },
          activeUsers: { $sum: { $cond: ['$isActive', 1, 0] } },
          inactiveUsers: { $sum: { $cond: [{ $not: '$isActive' }, 1, 0] } },
          stateAdmins: { $sum: { $cond: [{ $eq: ['$role', 'state_admin'] }, 1, 0] } },
          districtAdmins: { $sum: { $cond: [{ $eq: ['$role', 'district_admin'] }, 1, 0] } },
          groupAdmins: { $sum: { $cond: [{ $eq: ['$role', 'group_admin'] }, 1, 0] } }
        }
      }
    ]);

    // Get recent users
    const recentUsers = await User.find()
      .sort({ createdAt: -1 })
      .limit(5)
      .populate('district', 'name')
      .populate('group', 'name')
      .select('name phone role isActive createdAt');

    res.status(200).json({
      success: true,
      data: {
        statistics: stats[0] || {
          totalUsers: 0,
          activeUsers: 0,
          inactiveUsers: 0,
          stateAdmins: 0,
          districtAdmins: 0,
          groupAdmins: 0
        },
        recentUsers
      }
    });

  } catch (error) {
    console.error('Get users stats error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch user statistics'
    });
  }
});

// @route   GET /api/users/:id
// @desc    Get single user by ID
// @access  Private
router.get('/:id', authenticate, objectIdValidation('id'), handleValidationErrors, async (req, res) => {
  try {
    const user = await User.findById(req.params.id)
      .populate('district', 'name code')
      .populate('group', 'name code district')
      .select('-otp'); // Exclude OTP data

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }

    // Users can only view their own profile unless they're state admin
    if (req.user.role !== 'state_admin' && req.user._id.toString() !== user._id.toString()) {
      return res.status(403).json({
        success: false,
        message: 'Access denied'
      });
    }

    res.status(200).json({
      success: true,
      data: user
    });

  } catch (error) {
    console.error('Get user error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch user'
    });
  }
});

// @route   PUT /api/users/:id
// @desc    Update user
// @access  Private
router.put('/:id', 
  authenticate, 
  objectIdValidation('id'),
  [
    body('name').optional().trim().isLength({ min: 2, max: 100 }),
    body('email').optional({ checkFalsy: true }).isEmail().normalizeEmail(),
    body('role').optional().isIn(['state_admin', 'district_admin', 'group_admin']),
    body('district').optional({ checkFalsy: true }).isMongoId(),
    body('group').optional({ checkFalsy: true }).isMongoId(),
    body('adminKind').optional({ checkFalsy: true }).isIn(ADMIN_KINDS),
    body('murabiAreas').optional().isArray({ max: 50 }),
    body('isActive').optional().isBoolean(),
    handleValidationErrors
  ],
  async (req, res) => {
    try {
      const user = await User.findById(req.params.id);

      if (!user) {
        return res.status(404).json({
          success: false,
          message: 'User not found'
        });
      }

      // Check permissions
      const isSelfUpdate = req.user._id.toString() === user._id.toString();
      const isStateAdmin = req.user.role === 'state_admin';
      // A district admin manages the Murabi Admins of their own district.
      const isDistrictMurabiEdit = !isStateAdmin && req.user.role === 'district_admin' && !murabiManageError(req.user, user);

      if (!isSelfUpdate && !isStateAdmin && !isDistrictMurabiEdit) {
        return res.status(403).json({
          success: false,
          message: 'Access denied'
        });
      }

      // Non-state admins may only edit their own name and email (a district admin also
      // a Murabi's areas). A blacklist let roleTag / adminKind / isLeader / phone through,
      // which set access scope.
      const allowedFields = isStateAdmin ? null : isDistrictMurabiEdit ? DISTRICT_EDIT_FIELDS : ['name', 'email'];
      const updateData = Object.fromEntries(Object.entries(req.body).filter(([key]) =>
        allowedFields ? allowedFields.includes(key) : !['roleTag', 'permissions', 'murabiAreas'].includes(key)));
      const requestedAreas = allowedFields && !allowedFields.includes('murabiAreas') ? undefined : req.body.murabiAreas;
      delete updateData.murabiAreas; // set only through applyMurabiAreas below

      // Clean up empty string values that should be undefined for ObjectId fields
      if (updateData.district === '') {
        delete updateData.district;
      }
      if (updateData.group === '') {
        delete updateData.group;
      }
      if (updateData.email === '') {
        delete updateData.email;
      }

      // Multi-role: same phone may hold other role docs. Changing role to one
      // that already exists for this phone violates the unique (phone, role)
      // index — catch it here with a friendly error instead of a raw E11000.
      const nextRole = updateData.role || user.role;
      const nextKind = nextRole === 'group_admin' ? (updateData.adminKind || user.adminKind || 'area') : 'area';
      if ((updateData.role && updateData.role !== user.role) || nextKind !== (user.adminKind || 'area')) {
        const phoneVariants = otpService.getPhoneVariants(user.phone);
        const conflict = await User.findOne({
          phone: { $in: phoneVariants },
          role: nextRole,
          adminKind: nextKind === 'area' ? { $in: ['area', null] } : nextKind,
          _id: { $ne: user._id }
        });
        if (conflict) {
          return res.status(400).json({
            success: false,
            message: `This phone number already has a separate ${nextKind === 'murabi' ? 'Murabi Admin' : nextRole.replace('_', ' ')} account. Edit that account instead.`
          });
        }
      }

      // Update user
      const before = { role: user.role, phone: user.phone, group: idOf(user.group), district: idOf(user.district), adminKind: user.adminKind, isActive: user.isActive };
      Object.assign(user, updateData);
      if (user.role !== 'group_admin') user.adminKind = 'area';
      // Murabi Admin areas: re-checked whenever the list, the kind or the district changes.
      if (isMurabi(user)) {
        const kindOrDistrictChanged = user.adminKind !== before.adminKind || idOf(user.district) !== before.district;
        if (requestedAreas !== undefined || kindOrDistrictChanged || !user.murabiAreas?.length) {
          const areas = await applyMurabiAreas(user, requestedAreas ?? (user.group ? [idOf(user.group)] : []));
          if (areas.error) {
            return res.status(areas.error.status).json({ success: false, message: areas.error.message, data: areas.error.data });
          }
        }
      } else if (user.murabiAreas?.length) {
        user.murabiAreas = [];
      }
      // Re-activated here (not via toggle-status): its areas must still be free.
      if (isMurabi(user) && before.isActive === false && user.isActive !== false) {
        const conflict = await reactivationError(user);
        if (conflict) return res.status(conflict.status).json({ success: false, message: conflict.message, data: conflict.data });
      }
      // Area Admin access = the district + area chosen on the Admins page (never Role Management).
      // Set when the area, district or role changes, or the account has none yet — a name or
      // phone edit leaves it as it is.
      const accessEdited = user.role !== before.role || idOf(user.group) !== before.group || idOf(user.district) !== before.district
        || !user.roleTag?.type || !user.roleTag?.areaId || !user.roleTag?.roleDescription;
      const access = (isStateAdmin || isDistrictMurabiEdit) && accessEdited ? await applyAreaAccess(user) : { typeChanged: false };
      if (access.error) {
        return res.status(access.error.status).json({ success: false, message: access.error.message });
      }
      await user.save();
      // Now a different role (seniority), another phone (person) or a new access type: line its leader roles up with the person's.
      if (user.role !== before.role || user.phone !== before.phone || access.typeChanged) {
        try {
          await syncNewAccount(user);
        } catch (syncError) {
          console.error('Update user: leader roles not copied:', syncError);
        }
      }

      // Populate the updated user
      await user.populate([
        { path: 'district', select: 'name code' },
        { path: 'group', select: 'name code district' }
      ]);

      // Remove sensitive data
      user.otp = undefined;

      res.status(200).json({
        success: true,
        message: 'User updated successfully',
        data: user
      });

    } catch (error) {
      console.error('Update user error:', error);
      res.status(500).json({
        success: false,
        message: error.message || 'Failed to update user'
      });
    }
  }
);

// @route   POST /api/users
// @desc    Create new user (State Admin only)
// @access  Private
router.post('/',
  authenticate,
  // District admins may add Murabi Admins in their own district (murabiManageError).
  requireRole(['state_admin', 'district_admin']),
  [
    body('name').trim().isLength({ min: 2, max: 100 }),
    body('phone').matches(/^[6-9]\d{9}$/),  // 10 digit phone number starting with 6-9
    body('email').optional({ checkFalsy: true }).isEmail().normalizeEmail(),
    body('role').isIn(['state_admin', 'district_admin', 'group_admin']),
    body('adminKind').optional({ checkFalsy: true }).isIn(ADMIN_KINDS),
    body('district').optional({ checkFalsy: true }).isMongoId(),
    body('group').optional({ checkFalsy: true }).isMongoId(),
    body('murabiAreas').optional().isArray({ max: 50 }),
    handleValidationErrors
  ],
  async (req, res) => {
    try {
      // Only the account fields the Admins page sets — access (roleTag), permissions
      // and leader roles are derived on the server, never taken from the body.
      const userData = Object.fromEntries(
        Object.entries(req.body).filter(([key]) => CREATE_FIELDS.includes(key))
      );
      userData.adminKind = userData.role === 'group_admin' ? (userData.adminKind || 'area') : 'area';
      // A district admin's Murabi always lands in their own district.
      if (req.user.role === 'district_admin') userData.district = idOf(req.user.district);
      const denied = murabiManageError(req.user, userData);
      if (denied) return res.status(denied.status).json({ success: false, message: denied.message });

      // Check if user with same phone, role and kind already exists — one phone may
      // hold both an Area Admin and a Murabi Admin account (unique phone+role+adminKind).
      // Match all stored phone formats (10-digit and +91-prefixed) so the
      // unique index never throws a raw E11000.
      const existingUser = await User.findOne({
        phone: { $in: otpService.getPhoneVariants(userData.phone) },
        role: userData.role,
        adminKind: userData.adminKind === 'area' ? { $in: ['area', null] } : userData.adminKind
      });
      if (existingUser) {
        return res.status(400).json({
          success: false,
          message: `This phone number already has a ${userData.adminKind === 'murabi' ? 'Murabi Admin' : userData.role.replace('_', ' ')} account.`
        });
      }

      // Clean up empty string values that should be undefined for ObjectId fields
      if (userData.district === '') {
        delete userData.district;
      }
      if (userData.group === '') {
        delete userData.group;
      }
      if (userData.email === '') {
        delete userData.email;
      }

      // Create user
      const user = new User(userData);
      // A Murabi Admin's areas (1..6 in the district, one Murabi per area); the
      // first one becomes `group`, which applyAreaAccess turns into the access tag.
      if (isMurabi(user)) {
        const areas = await applyMurabiAreas(user, req.body.murabiAreas ?? (userData.group ? [userData.group] : []));
        if (areas.error) {
          return res.status(areas.error.status).json({ success: false, message: areas.error.message, data: areas.error.data });
        }
      }
      // An Area Admin's access: the district + area chosen on the Admins page.
      const access = await applyAreaAccess(user);
      if (access.error) {
        return res.status(access.error.status).json({ success: false, message: access.error.message });
      }
      await user.save();
      // Same person (phone) already a leader: the new account carries their leader roles too.
      try {
        await syncNewAccount(user);
      } catch (syncError) {
        console.error('Create user: leader roles not copied:', syncError);
      }

      // Populate the created user
      await user.populate([
        { path: 'district', select: 'name code' },
        { path: 'group', select: 'name code district' }
      ]);

      // Remove sensitive data
      user.otp = undefined;

      res.status(201).json({
        success: true,
        message: 'User created successfully',
        data: user
      });

    } catch (error) {
      console.error('Create user error:', error);
      res.status(500).json({
        success: false,
        message: error.message || 'Failed to create user'
      });
    }
  }
);

// @route   DELETE /api/users/:id
// @desc    Delete user (State Admin only)
// @access  Private
router.delete('/:id', authenticate, requireRole('state_admin'), objectIdValidation('id'), handleValidationErrors, async (req, res) => {
  try {
    const user = await User.findById(req.params.id);
    
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }

    // Prevent deleting self
    if (req.user._id.toString() === user._id.toString()) {
      return res.status(400).json({
        success: false,
        message: 'You cannot delete your own account'
      });
    }

    await User.findByIdAndDelete(req.params.id);

    res.status(200).json({
      success: true,
      message: 'User deleted successfully'
    });

  } catch (error) {
    console.error('Delete user error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to delete user'
    });
  }
});

// @route   POST /api/users/:id/toggle-status
// @desc    Toggle user active status
// @access  Private (State Admin; District Admin for Murabi Admins of their district)
router.post('/:id/toggle-status', authenticate, requireRole(['state_admin', 'district_admin']), objectIdValidation('id'), handleValidationErrors, async (req, res) => {
  try {
    const user = await User.findById(req.params.id);
    
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }

    // Prevent deactivating self
    if (req.user._id.toString() === user._id.toString()) {
      return res.status(400).json({
        success: false,
        message: 'You cannot deactivate your own account'
      });
    }

    const denied = murabiManageError(req.user, user);
    if (denied) return res.status(denied.status).json({ success: false, message: denied.message });

    // Deactivating a Murabi frees their areas; re-activating needs them still free.
    if (!user.isActive) {
      const conflict = await reactivationError(user);
      if (conflict) return res.status(conflict.status).json({ success: false, message: conflict.message, data: conflict.data });
    }

    user.isActive = !user.isActive;
    await user.save();

    res.status(200).json({
      success: true,
      message: `User ${user.isActive ? 'activated' : 'deactivated'} successfully`,
      data: {
        id: user._id,
        isActive: user.isActive
      }
    });

  } catch (error) {
    console.error('Toggle user status error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to toggle user status'
    });
  }
});

export default router;