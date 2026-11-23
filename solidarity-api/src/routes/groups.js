import express from 'express';
import Group from '../models/Group.js';
import District from '../models/District.js';
import Member from '../models/Member.js';
import User from '../models/User.js';
import { authenticate, requireRole, requireGroupAccess, isAreaLevelAdmin, areaGroupIdsFor, areasOf } from '../middleware/auth.js';
import { 
  createGroupValidation,
  paginationValidation,
  objectIdValidation,
  handleValidationErrors
} from '../middleware/validation.js';
import { body } from 'express-validator';
import { currentMemberMatch } from '../utils/ageOver.js';
import { areasWithMurabis, murabiCoverage } from '../services/murabiAreas.js';
import { otherMurabisOf } from '../services/murabiAccounts.js';

const router = express.Router();

// @route   GET /api/groups
// @desc    Get all groups
// @access  Private
router.get('/', authenticate, paginationValidation, async (req, res) => {
  try {
    const {
      page = 1,
      limit = 20,
      sort = 'name',
      district,
      isActive,
      search
    } = req.query;

    let filter = {};
    if (isActive !== undefined) filter.isActive = isActive === 'true';
    
    if (search) {
      filter.$or = [
        { name: { $regex: search, $options: 'i' } },
        { code: { $regex: search, $options: 'i' } }
      ];
    }

    // ponytail: `directory=true` is the read-only area picker used by the Leaders
    // page — every admin may browse all areas there, so skip the management-scope
    // filter below. Management screens omit the flag and stay scoped.
    const directory = req.query.directory === 'true';
    if (directory) {
      if (district) filter.district = district;
    } else if (req.user.role === 'group_admin') {
      // Area admins only see their own group(s)
      if (isAreaLevelAdmin(req.user) && req.user.district) {
        if (areasOf(req.user).length > 0) {
          // Every group of the admin's area(s) — a Murabi: each area of their list.
          const groupIds = await areaGroupIdsFor(req.user);
          filter._id = groupIds.length > 0 ? { $in: groupIds } : (req.user.group?._id || null);
        } else {
          filter._id = req.user.group?._id || null;
        }
      } else if (req.user.group) {
        filter._id = req.user.group._id;
      } else {
        filter._id = null;
      }
    } else if (req.user.role === 'district_admin') {
      // District admins see groups in their district — none if they have no district
      if (req.user.district) {
        filter.district = req.user.district._id;
      } else {
        filter._id = null;
      }
    }

    // Apply additional district filter if provided (for state_admin selecting a district)
    if (!directory && district && req.user.role === 'state_admin') {
      filter.district = district;
    }

    const options = {
      page: parseInt(page),
      limit: parseInt(limit),
      sort,
      populate: [
        { path: 'district', select: 'name code' },
        { path: 'admin', select: 'name phone email' },
        { path: 'createdBy', select: 'name phone' }
      ]
    };

    // Areas panel (state / district admins): each area's Murabi Admin, and murabi=none
    // to list only the areas no active Murabi holds.
    const murabiView = ['state_admin', 'district_admin'].includes(req.user.role)
      && (req.query.withMurabi === 'true' || req.query.murabi === 'none');
    let murabis = [];
    if (murabiView) {
      murabis = await User.find({
        role: 'group_admin', adminKind: 'murabi', isActive: true,
        ...(filter.district ? { district: filter.district } : {}),
      }).select('name role adminKind district roleTag murabiAreas').lean();
      if (req.query.murabi === 'none') {
        const candidates = await Group.find(filter).select('name district').lean();
        const coverage = murabiCoverage(candidates, murabis);
        filter._id = { $nin: candidates.filter((g) => coverage.isCovered(g)).map((g) => g._id) };
      }
    }

    const result = await Group.paginate(filter, options);
    const data = murabiView
      ? result.docs.map((doc) => {
        const row = doc.toJSON();
        const holder = areasWithMurabis([{ ...row, district: row.district?._id || row.district }], murabis
          .filter((m) => String(m.district) === String(row.district?._id || row.district)))[0]?.murabi;
        return { ...row, murabi: holder ? { _id: holder._id, name: holder.name } : null };
      })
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
    console.error('Get groups error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch groups'
    });
  }
});

// @route   GET /api/groups/:id
// @desc    Get single group by ID
// @access  Private
// @route   GET /api/groups/areas?district=<id>[&murabi=none]
// @desc    A district's areas (one row per area name) with the Murabi Admin holding each —
//          the Murabi area picker and the Areas panel. murabi=none: only areas without one.
// @access  Private (State Admin: any district; District Admin: own district)
router.get('/areas', authenticate, requireRole(['state_admin', 'district_admin']), async (req, res) => {
  try {
    const district = req.user.role === 'district_admin'
      ? String(req.user.district?._id || req.user.district || '')
      : String(req.query.district || '');
    if (!/^[a-f\d]{24}$/i.test(district)) {
      return res.status(400).json({ success: false, message: 'Choose a district' });
    }
    const [groups, murabis] = await Promise.all([
      Group.find({ district, isActive: { $ne: false } }).select('name code district').lean(),
      otherMurabisOf(district),
    ]);
    let rows = areasWithMurabis(groups, murabis);
    if (req.query.murabi === 'none') rows = rows.filter((r) => !r.murabi);
    rows.sort((a, b) => a.name.localeCompare(b.name));
    res.json({ success: true, data: rows });
  } catch (error) {
    console.error('Get district areas error:', error);
    res.status(500).json({ success: false, message: 'Failed to load areas' });
  }
});

router.get('/:id', authenticate, requireGroupAccess, objectIdValidation('id'), handleValidationErrors, async (req, res) => {
  try {
    const group = await Group.findById(req.params.id)
      .populate('district', 'name code')
      .populate('admin', 'name phone email')
      .populate('createdBy', 'name phone');

    if (!group) {
      return res.status(404).json({
        success: false,
        message: 'Group not found'
      });
    }

    // Check district access for district admin
    if (req.user.role === 'district_admin' && 
        group.district._id.toString() !== req.user.district._id.toString()) {
      return res.status(403).json({
        success: false,
        message: 'Access denied. Group not in your district.'
      });
    }

    // Update statistics
    await group.updateStatistics();

    // Get recent members
    const recentMembers = await Member.find({ group: group._id, ...currentMemberMatch() })
      .sort({ createdAt: -1 })
      .limit(10)
      .select('name phone status createdAt isApproved');

    res.status(200).json({
      success: true,
      data: {
        ...group.toObject(),
        recentMembers
      }
    });

  } catch (error) {
    console.error('Get group error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch group'
    });
  }
});

// @route   POST /api/groups
// @desc    Create new group
// @access  Private (State Admin and District Admin)
router.post('/', authenticate, requireRole(['state_admin', 'district_admin']), createGroupValidation, async (req, res) => {
  try {
    const groupData = req.body;

    // Validate district
    const district = await District.findById(groupData.district);
    if (!district) {
      return res.status(400).json({
        success: false,
        message: 'Invalid district ID'
      });
    }

    // District admin can only create groups in their district
    if (req.user.role === 'district_admin' && 
        groupData.district !== req.user.district._id.toString()) {
      return res.status(403).json({
        success: false,
        message: 'You can only create groups in your assigned district'
      });
    }

    // Check if group with same code already exists in the district
    const existingGroup = await Group.findOne({
      code: groupData.code,
      district: groupData.district
    });

    if (existingGroup) {
      return res.status(400).json({
        success: false,
        message: 'Group with this code already exists in the district'
      });
    }

    // Create group
    const group = new Group({
      ...groupData,
      createdBy: req.user._id
    });

    await group.save();

    // Populate the created group
    await group.populate([
      { path: 'district', select: 'name code' },
      { path: 'admin', select: 'name phone email' },
      { path: 'createdBy', select: 'name phone' }
    ]);

    // Update district statistics
    await district.updateStatistics();

    res.status(201).json({
      success: true,
      message: 'Group created successfully',
      data: group
    });

  } catch (error) {
    console.error('Create group error:', error);
    res.status(500).json({
      success: false,
      message: error.message || 'Failed to create group'
    });
  }
});

// @route   PUT /api/groups/:id
// @desc    Update group
// @access  Private (State Admin and District Admin)
router.put('/:id', 
  authenticate, 
  requireRole(['state_admin', 'district_admin']), 
  objectIdValidation('id'),
  [
    body('name').optional().trim().isLength({ min: 2, max: 100 }),
    body('code').optional().trim().isLength({ min: 2, max: 10 }).isAlphanumeric(),
    body('district').optional().isMongoId().withMessage('Invalid district ID'),
    body('admin').optional().isMongoId(),
    body('isActive').optional().isBoolean(),
    handleValidationErrors
  ],
  async (req, res) => {
    try {
      const group = await Group.findById(req.params.id).populate('district');
      
      if (!group) {
        return res.status(404).json({
          success: false,
          message: 'Group not found'
        });
      }

      // District admin can only update groups in their district
      if (req.user.role === 'district_admin' && 
          group.district._id.toString() !== req.user.district._id.toString()) {
        return res.status(403).json({
          success: false,
          message: 'Access denied. Group not in your district.'
        });
      }

      const updateData = req.body;

      // District admin can't move a group out of their district
      if (req.user.role === 'district_admin' &&
          updateData.district &&
          updateData.district.toString() !== req.user.district._id.toString()) {
        return res.status(403).json({
          success: false,
          message: 'You can only keep groups in your assigned district'
        });
      }

      // Check for duplicate code if being updated — in the district the group ends up in
      if (updateData.code) {
        const existingGroup = await Group.findOne({
          code: updateData.code,
          district: updateData.district || group.district._id,
          _id: { $ne: group._id }
        });

        if (existingGroup) {
          return res.status(400).json({
            success: false,
            message: 'Another group with this code already exists in the district'
          });
        }
      }

      // Update group
      const oldName = group.name;
      Object.assign(group, updateData);
      await group.save();
      // Murabi areas are matched by name: a renamed area carries its Murabis' entries with it.
      if (updateData.name && updateData.name !== oldName) {
        // Whole-array $set per holder (few): the Worker's D1 shim does not cast arrayFilters.
        const holders = await User.find({ 'murabiAreas.group': group._id }).select('murabiAreas').lean();
        await Promise.all(holders.map((holder) => User.updateOne({ _id: holder._id }, {
          $set: {
            murabiAreas: holder.murabiAreas.map((area) => ({
              group: area.group,
              name: String(area.group) === String(group._id) ? group.name : area.name,
            })),
          },
        })));
      }

      // Populate the updated group
      await group.populate([
        { path: 'district', select: 'name code' },
        { path: 'admin', select: 'name phone email' },
        { path: 'createdBy', select: 'name phone' }
      ]);

      res.status(200).json({
        success: true,
        message: 'Group updated successfully',
        data: group
      });

    } catch (error) {
      console.error('Update group error:', error);
      res.status(500).json({
        success: false,
        message: error.message || 'Failed to update group'
      });
    }
  }
);

// @route   DELETE /api/groups/:id
// @desc    Delete group
// @access  Private (State Admin and District Admin)
router.delete('/:id', authenticate, requireRole(['state_admin', 'district_admin']), objectIdValidation('id'), handleValidationErrors, async (req, res) => {
  try {
    const group = await Group.findById(req.params.id).populate('district');
    
    if (!group) {
      return res.status(404).json({
        success: false,
        message: 'Group not found'
      });
    }

    // District admin can only delete groups in their district
    if (req.user.role === 'district_admin' && 
        group.district._id.toString() !== req.user.district._id.toString()) {
      return res.status(403).json({
        success: false,
        message: 'Access denied. Group not in your district.'
      });
    }

    // Check if group has members
    const memberCount = await Member.countDocuments({ group: group._id });
    if (memberCount > 0) {
      return res.status(400).json({
        success: false,
        message: `Cannot delete group. It has ${memberCount} members.`
      });
    }

    await Group.findByIdAndDelete(req.params.id);

    // Update district statistics
    await group.district.updateStatistics();

    res.status(200).json({
      success: true,
      message: 'Group deleted successfully'
    });

  } catch (error) {
    console.error('Delete group error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to delete group'
    });
  }
});

// @route   GET /api/groups/:id/members
// @desc    Get all members in a group
// @access  Private
router.get('/:id/members', authenticate, requireGroupAccess, objectIdValidation('id'), handleValidationErrors, async (req, res) => {
  try {
    const group = await Group.findById(req.params.id).populate('district', 'name code').lean();
    if (!group) {
      return res.status(404).json({ success: false, message: 'Group not found' });
    }

    // Validate district_admin scope
    if (req.user.role === 'district_admin') {
      const userDistrictId = req.user.district?._id || req.user.district;
      const groupDistrictId = group.district?._id || group.district;
      if (userDistrictId?.toString() !== groupDistrictId?.toString()) {
        return res.status(403).json({ success: false, message: 'Access denied' });
      }
    } else if (isAreaLevelAdmin(req.user)) {
      // area-level group_admin: must be in own area's groups
      const areaGroupIds = await areaGroupIdsFor(req.user);
      if (!areaGroupIds.map(g => g.toString()).includes(req.params.id)) {
        return res.status(403).json({ success: false, message: 'Access denied' });
      }
    }

    const {
      page = 1,
      limit = 20,
      sort = '-createdAt',
      status,
      isApproved,
      search
    } = req.query;

    // Archived (age over) members are listed only on the state admin's Archives page
    let filter = { group: req.params.id, ...currentMemberMatch() };
    if (status) filter.status = status;
    if (isApproved !== undefined) filter.isApproved = isApproved === 'true';
    
    if (search) {
      filter.$or = [
        { name: { $regex: search, $options: 'i' } },
        { phone: { $regex: search, $options: 'i' } },
        { email: { $regex: search, $options: 'i' } }
      ];
    }

    const options = {
      page: parseInt(page),
      limit: parseInt(limit),
      sort,
      populate: [
        { path: 'district', select: 'name code' },
        { path: 'group', select: 'name code' },
        { path: 'createdBy', select: 'name phone' }
      ]
    };

    const result = await Member.paginate(filter, options);

    res.status(200).json({
      success: true,
      data: result.docs,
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
    console.error('Get group members error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch group members'
    });
  }
});

// @route   GET /api/groups/:id/stats
// @desc    Get group statistics
// @access  Private
router.get('/:id/stats', authenticate, requireGroupAccess, objectIdValidation('id'), handleValidationErrors, async (req, res) => {
  try {
    const group = await Group.findById(req.params.id).populate('district', 'name code');

    if (!group) {
      return res.status(404).json({
        success: false,
        message: 'Group not found'
      });
    }

    // Validate district_admin scope
    if (req.user.role === 'district_admin') {
      const userDistrictId = req.user.district?._id || req.user.district;
      const groupDistrictId = group.district?._id || group.district;
      if (userDistrictId?.toString() !== groupDistrictId?.toString()) {
        return res.status(403).json({ success: false, message: 'Access denied' });
      }
    } else if (isAreaLevelAdmin(req.user)) {
      // area-level group_admin: must be in own area's groups
      const areaGroupIds = await areaGroupIdsFor(req.user);
      if (!areaGroupIds.map(g => g.toString()).includes(req.params.id)) {
        return res.status(403).json({ success: false, message: 'Access denied' });
      }
    }

    // Get detailed statistics
    const stats = await Member.aggregate([
      { $match: { group: group._id, ...currentMemberMatch() } },
      {
        $group: {
          _id: null,
          totalMembers: { $sum: 1 },
          activeMembers: { $sum: { $cond: [{ $eq: ['$status', 'Active'] }, 1, 0] } },
          inactiveMembers: { $sum: { $cond: [{ $eq: ['$status', 'Inactive'] }, 1, 0] } },
          abroadMembers: { $sum: { $cond: [{ $eq: ['$status', 'Abroad'] }, 1, 0] } },
          applicantMembers: { $sum: { $cond: [{ $eq: ['$status', 'Applicant'] }, 1, 0] } },
          approvedMembers: { $sum: { $cond: ['$isApproved', 1, 0] } },
          pendingMembers: { $sum: { $cond: [{ $not: '$isApproved' }, 1, 0] } },
          totalBaithulMaal: { $sum: '$baithulMaal.monthlyAmount' },
          totalPaid: { $sum: '$baithulMaal.totalPaid' },
          averageAge: { $avg: '$age' }
        }
      }
    ]);

    // Get age distribution
    const ageDistribution = await Member.aggregate([
      { $match: { group: group._id, age: { $exists: true }, ...currentMemberMatch() } },
      {
        $bucket: {
          groupBy: '$age',
          boundaries: [0, 18, 25, 35, 45, 55, 65, 100],
          default: 'Unknown',
          output: {
            count: { $sum: 1 }
          }
        }
      }
    ]);

    // Get status distribution over time (last 12 months)
    const twelveMonthsAgo = new Date();
    twelveMonthsAgo.setMonth(twelveMonthsAgo.getMonth() - 12);

    const membershipTrend = await Member.aggregate([
      { 
        $match: { 
          group: group._id,
          ...currentMemberMatch(),
          createdAt: { $gte: twelveMonthsAgo }
        }
      },
      {
        $group: {
          _id: {
            year: { $year: '$createdAt' },
            month: { $month: '$createdAt' }
          },
          newMembers: { $sum: 1 }
        }
      },
      { $sort: { '_id.year': 1, '_id.month': 1 } }
    ]);

    res.status(200).json({
      success: true,
      data: {
        group: {
          id: group._id,
          name: group.name,
          code: group.code,
          district: group.district
        },
        statistics: stats[0] || {
          totalMembers: 0,
          activeMembers: 0,
          inactiveMembers: 0,
          abroadMembers: 0,
          applicantMembers: 0,
          approvedMembers: 0,
          pendingMembers: 0,
          totalBaithulMaal: 0,
          totalPaid: 0,
          averageAge: 0
        },
        ageDistribution,
        membershipTrend
      }
    });

  } catch (error) {
    console.error('Get group stats error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch group statistics'
    });
  }
});

export default router;