import { useState, useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useDebouncedParam, useListParams } from "@/hooks/useListParams";
import {
  Users,
  Plus,
  Search,
  MoreVertical,
  Edit,
  Trash2,
  UserCheck,
  UserX,
  Shield,
  Building2,
  ChevronLeft,
  ChevronRight,
  Star,
  StarOff,
  Tag,
  Phone,
  Mail,
  CalendarDays,
  Clock3,
  Briefcase,
  Cake,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { MetricCard, PageHero, PageShell, SectionCard } from "@/components/app/AppShell";
import { PageSkeleton } from "@/components/ui/loading-skeletons";
import { usersAPI, districtsAPI, groupsAPI, leadersAPI, membersAPI, authAPI, type QueryParams } from "@/utils/api";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { getRoleLabel, isMurabiAdmin, ROLE_FILTER_OPTIONS } from "@/lib/adminKinds";
import { useAuth } from "@/contexts/AuthContext";
import { MurabiAreasPicker } from "@/components/admins/MurabiAreasPicker";
import { confirmAction } from "@/lib/confirm";
import { undoableDelete, usePendingDeletes } from "@/lib/undoDelete";
import { useLatest } from "@/hooks/useLatest";
interface User {
  _id: string;
  name: string;
  phone: string;
  email?: string;
  role: 'state_admin' | 'district_admin' | 'group_admin';
  // Distinguishes Area / Murabi / Coordinator admins (all role 'group_admin')
  adminKind?: 'area' | 'murabi' | 'coordinator' | null;
  district?: {
    _id: string;
    name: string;
    code: string;
  };
  group?: {
    _id: string;
    name: string;
    code: string;
  };
  isActive: boolean;
  isLeader?: boolean;
  roleTag?: { type?: string; name?: string };
  // A Murabi Admin's areas (first = main area); empty for other accounts.
  murabiAreas?: { group: string; name: string }[];
  lastLogin?: string;
  createdAt: string;
}

interface AdminForm {
  name: string;
  phone: string;
  email: string;
  role: string;
  adminKind: "area" | "murabi";
  district: string;
  group: string;
  murabiAreas: string[];
}

// The role picker lists Murabi Admin as its own choice; it is role group_admin + adminKind murabi.
const MURABI_ROLE = "group_admin:murabi";
const roleValueOf = (form: AdminForm) => (form.role === "group_admin" && form.adminKind === "murabi" ? MURABI_ROLE : form.role);

/** What POST/PUT /users takes: Murabi accounts send their area list, others their one area. */
const toPayload = (form: AdminForm) => {
  const { murabiAreas, adminKind, ...rest } = form;
  if (form.role !== "group_admin") return { ...rest, adminKind: "area" };
  return adminKind === "murabi" ? { ...rest, group: "", adminKind, murabiAreas } : { ...rest, adminKind };
};

interface Member {
  _id: string;
  name: string;
  phone: string;
  email?: string;
  status: 'Active' | 'Inactive' | 'Abroad' | 'Applicant' | 'Age over' | 'Dismissed';
  district?: { _id: string; name: string; code: string };
  group?: { _id: string; name: string; code: string };
  isApproved: boolean;
  isLeader?: boolean;
  roleTag?: { type?: string; name?: string };
  profession?: string;
  age?: number;
  createdAt: string;
}

const MEMBER_STATUSES = ['Active', 'Inactive', 'Abroad', 'Applicant', 'Age over', 'Dismissed'] as const;

interface District {
  _id: string;
  name: string;
  code: string;
}

interface Group {
  _id: string;
  name: string;
  code: string;
  district: {
    _id: string;
    name: string;
    code: string;
  } | string;
}

interface MemberLeaderPayload {
  isLeader: boolean;
  roleTag?: {
    type?: string;
    name?: string;
  };
}

interface UserStats {
  totalUsers: number;
  activeUsers: number;
  inactiveUsers: number;
  stateAdmins: number;
  districtAdmins: number;
  groupAdmins: number;
}

// roleFilter is "<role>" or "<role>:<adminKind>" — Murabi/Coordinator admins share
// role 'group_admin' and are only told apart by adminKind.
const applyRoleFilter = (params: QueryParams, roleFilter: string) => {
  if (roleFilter === 'all') return;
  const [role, adminKind] = roleFilter.split(':');
  params.role = role;
  if (adminKind) params.adminKind = adminKind;
};

const UserManagement = () => {
  const navigate = useNavigate();
  const { toast } = useToast();
  // District admins manage the Murabi Admins of their own district only (role + district locked).
  const { user: me } = useAuth();
  const isDistrictAdmin = me?.role === "district_admin";
  const emptyForm = (): AdminForm => (isDistrictAdmin
    ? { name: "", phone: "", email: "", role: "group_admin", adminKind: "murabi", district: me?.district?._id || "", group: "", murabiAreas: [] }
    : { name: "", phone: "", email: "", role: "", adminKind: "area", district: "", group: "", murabiAreas: [] });
  
  const [users, setUsers] = useState<User[]>([]);
  const pendingDeletes = usePendingDeletes();
  const visibleUsers = users.filter((user) => !pendingDeletes.has(user._id));
  const [members, setMembers] = useState<Member[]>([]);
  const [districts, setDistricts] = useState<District[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [userStats, setUserStats] = useState<UserStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [searching, setSearching] = useState(false);
  // Filters + page live in the URL so Back from a detail page restores the same view.
  const list = useListParams();
  const [searchTerm, setSearchTerm] = useDebouncedParam(list, "q", 500);
  const debouncedSearch = list.getParam("q");
  const defaultRole = isDistrictAdmin ? MURABI_ROLE : "all";
  const roleFilter = list.getParam("role") || defaultRole;
  const statusFilter = list.getParam("status") || "all";
  const districtFilter = list.getParam("district") || "all";
  const groupFilter = list.getParam("area") || "all";
  const asParam = (v: string) => (v === "all" ? "" : v);
  const setRoleFilter = (v: string) => list.setParams({ role: v === defaultRole ? "" : v, status: "" });
  const setStatusFilter = (v: string) => list.setParam("status", asParam(v));
  const setDistrictFilter = (v: string) => list.setParams({ district: asParam(v), area: "" });
  const setGroupFilter = (v: string) => list.setParam("area", asParam(v));
  const clearFilters = () => list.setParams({ q: "", role: "", status: "", district: "", area: "" });
  const [filterGroups, setFilterGroups] = useState<Group[]>([]);
  const [loadingFilterGroups, setLoadingFilterGroups] = useState(false);
  const currentPage = list.page;
  const setCurrentPage = (next: number | ((p: number) => number)) =>
    list.setPage(typeof next === "function" ? next(list.page) : next);
  const [totalPages, setTotalPages] = useState(1);
  const [totalDocs, setTotalDocs] = useState(0);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [hasPrevPage, setHasPrevPage] = useState(false);
  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [loadingGroups, setLoadingGroups] = useState(false);
  const [leaderMember, setLeaderMember] = useState<Member | null>(null);
  const [leaderForm, setLeaderForm] = useState({ isLeader: false, roleTagType: "", roleTagName: "" });
  const [savingLeader, setSavingLeader] = useState(false);
  
  // Form state
  const [formData, setFormData] = useState<AdminForm>(emptyForm);
  const [existingRoles, setExistingRoles] = useState<string[]>([]);

  // "Assign Murabi" from Master Data → Areas: open Add with the district and that area picked.
  const [searchParams, setSearchParams] = useSearchParams();
  useEffect(() => {
    if (searchParams.get("addMurabi") !== "1") return;
    const district = isDistrictAdmin ? me?.district?._id || "" : searchParams.get("district") || "";
    const area = searchParams.get("area");
    setFormData({ ...emptyForm(), role: "group_admin", adminKind: "murabi", district, murabiAreas: area ? [area] : [] });
    setShowCreateDialog(true);
    setSearchParams({}, { replace: true });
    // emptyForm only reads the signed-in account, which does not change on this page
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const roleLabels = {
    state_admin: "State Admin", 
    district_admin: "District Admin",
    group_admin: "Area Admin"
  };

  const roleColors = {
    state_admin: "bg-blue-100 text-blue-800",
    district_admin: "bg-green-100 text-green-800",
    group_admin: "bg-orange-100 text-orange-800"
  };

  const ROLE_TYPE_LABELS: Record<string, string> = {
    state: "State", district: "District", area: "Area",
    unit: "Unit", murabi: "Murabi", coordinator: "Coordinator",
  };
  const ROLE_TYPE_COLORS: Record<string, string> = {
    state: "bg-purple-100 text-purple-800",
    district: "bg-blue-100 text-blue-800",
    area: "bg-green-100 text-green-800",
    unit: "bg-orange-100 text-orange-800",
    murabi: "bg-teal-100 text-teal-800",
    coordinator: "bg-indigo-100 text-indigo-800",
  };
  const LEADER_ROLE_TYPES = ["state", "district", "area", "unit", "murabi", "coordinator"];

  // Area options follow the district in the URL (also after Back / refresh).
  useEffect(() => {
    fetchFilterGroupsForDistrict(districtFilter);
     
  }, [districtFilter]);

  // Fetch groups for the district filter selector
  const fetchFilterGroupsForDistrict = async (districtId: string) => {
    if (!districtId || districtId === 'all') { setFilterGroups([]); return; }
    setLoadingFilterGroups(true);
    try {
      const result = await groupsAPI.getGroups({ district: districtId, limit: 200, isActive: true });
      setFilterGroups(result.data || []);
    } catch { setFilterGroups([]); } finally { setLoadingFilterGroups(false); }
  };

  // Fetch districts + stats once on mount
  useEffect(() => {
    const init = async () => {
      try {
        const token = localStorage.getItem('token');
        if (!token) { navigate('/login'); return; }
        // Admin stats are state-admin only; a district admin's page lists their Murabis.
        const [statsResult, districtsResult] = await Promise.all([
          isDistrictAdmin ? Promise.resolve(null) : usersAPI.getUserStats(),
          districtsAPI.getDistricts({ limit: 100, isActive: true })
        ]);
        if (statsResult) setUserStats(statsResult.data.statistics);
        setDistricts(districtsResult.data || []);
      } catch (err) {
        console.error('Error fetching init data:', err);
      }
    };
    init();
  }, [navigate, isDistrictAdmin]);

  const [filterRole] = roleFilter.split(':');
  const isMemberView = filterRole === 'member';

  // Fetch users/members when page or filters change
  useEffect(() => {
    const fetchData = async () => {
      try {
        setSearching(true);
        const params: QueryParams = { page: currentPage, limit: 20 };
        if (debouncedSearch) params.search = debouncedSearch;

        if (isMemberView) {
          // Member statuses pass through verbatim (Abroad, Applicant, …); legacy lowercase values map to their labels
        if (statusFilter !== 'all') params.status = statusFilter === 'active' ? 'Active' : statusFilter === 'inactive' ? 'Inactive' : statusFilter;
          if (districtFilter !== 'all') params.district = districtFilter;
          if (groupFilter !== 'all') params.group = groupFilter;
          const result = await membersAPI.getMembers(params);
          setMembers(result.data || []);
          if (result.pagination) {
            setTotalPages(result.pagination.totalPages || 1);
            setTotalDocs(result.pagination.totalDocs || 0);
            setHasNextPage(result.pagination.hasNextPage || false);
            setHasPrevPage(result.pagination.hasPrevPage || false);
          }
        } else {
          applyRoleFilter(params, roleFilter);
          if (statusFilter === 'active') params.isActive = true;
          else if (statusFilter === 'inactive') params.isActive = false;
          if (districtFilter !== 'all') params.district = districtFilter;
          if (groupFilter !== 'all') params.group = groupFilter;
          const usersResult = await usersAPI.getUsers(params);
          setUsers(usersResult.data || []);
          if (usersResult.pagination) {
            setTotalPages(usersResult.pagination.totalPages || 1);
            setTotalDocs(usersResult.pagination.totalDocs || 0);
            setHasNextPage(usersResult.pagination.hasNextPage || false);
            setHasPrevPage(usersResult.pagination.hasPrevPage || false);
          }
          setGroups([]);
        }
      } catch (error) {
        console.error('Error fetching data:', error);
        toast({ title: "Error", description: "Failed to load data", variant: "destructive" });
      } finally {
        setSearching(false);
        setLoading(false);
      }
    };
    fetchData();
  }, [currentPage, debouncedSearch, roleFilter, statusFilter, districtFilter, groupFilter, isMemberView, toast]);

  const fetchData = async () => {
    try {
      setSearching(true);
      const params: QueryParams = { page: currentPage, limit: 20 };
      if (debouncedSearch) params.search = debouncedSearch;

      if (isMemberView) {
        // Member statuses pass through verbatim (Abroad, Applicant, …); legacy lowercase values map to their labels
        if (statusFilter !== 'all') params.status = statusFilter === 'active' ? 'Active' : statusFilter === 'inactive' ? 'Inactive' : statusFilter;
        if (districtFilter !== 'all') params.district = districtFilter;
        if (groupFilter !== 'all') params.group = groupFilter;
        const result = await membersAPI.getMembers(params);
        setMembers(result.data || []);
        if (result.pagination) {
          setTotalPages(result.pagination.totalPages || 1);
          setTotalDocs(result.pagination.totalDocs || 0);
          setHasNextPage(result.pagination.hasNextPage || false);
          setHasPrevPage(result.pagination.hasPrevPage || false);
        }
      } else {
        applyRoleFilter(params, roleFilter);
        if (statusFilter === 'active') params.isActive = true;
        else if (statusFilter === 'inactive') params.isActive = false;
        if (districtFilter !== 'all') params.district = districtFilter;
        if (groupFilter !== 'all') params.group = groupFilter;
        const usersResult = await usersAPI.getUsers(params);
        setUsers(usersResult.data || []);
        if (usersResult.pagination) {
          setTotalPages(usersResult.pagination.totalPages || 1);
          setTotalDocs(usersResult.pagination.totalDocs || 0);
          setHasNextPage(usersResult.pagination.hasNextPage || false);
          setHasPrevPage(usersResult.pagination.hasPrevPage || false);
        }
      }
    } catch (error) {
      console.error('Error refreshing data:', error);
    } finally {
      setSearching(false);
    }
  };

  const handleCreateUser = async () => {
    try {
      await usersAPI.createUser(toPayload(formData));
      
      toast({
        title: "Success",
        description: "User created successfully",
      });
      setShowCreateDialog(false);
      setFormData(emptyForm());
      setExistingRoles([]);
      fetchData();
    } catch (error) {
      toast({
        title: "Error", 
        description: error instanceof Error && error.message ? error.message : "Failed to create user",
        variant: "destructive",
      });
    }
  };

  const handlePhoneBlur = async () => {
    const phone = formData.phone.replace(/\D/g, '').replace(/^\+91/, '');
    if (phone.length === 10 && /^[6-9]/.test(phone)) {
      try {
        const result = await authAPI.checkRoles(phone);
        setExistingRoles(result.data?.roles || []);
      } catch {
        setExistingRoles([]);
      }
    } else {
      setExistingRoles([]);
    }
  };

  const handleUpdateUser = async () => {
    if (!editingUser) return;

    try {
      await usersAPI.updateUser(editingUser._id, toPayload(formData));
      
      toast({
        title: "Success",
        description: "User updated successfully",
      });
      setEditingUser(null);
      setFormData(emptyForm());
      fetchData();
    } catch (error) {
      toast({
        title: "Error",
        description: error instanceof Error && error.message ? error.message : "Failed to update user",
        variant: "destructive",
      });
    }
  };

  const handleToggleStatus = async (userId: string) => {
    try {
      const result = await usersAPI.toggleUserStatus(userId);
      
      toast({
        title: "Success",
        description: "User status updated successfully",
      });
      fetchData();
    } catch (error) {
      toast({
        title: "Error",
        description: error instanceof Error && error.message ? error.message : "Failed to update user status",
        variant: "destructive",
      });
    }
  };

  // Runs after the undo window, so refresh with the filters on screen then, not now
  const fetchDataRef = useLatest(fetchData);
  const handleDeleteUser = async (user: User) => {
    const confirmed = await confirmAction({
      title: "Delete this user?",
      description: "They lose access to the app straight away.",
      itemName: user.name,
      undoable: true,
    });
    if (!confirmed) return;
    undoableDelete({
      id: user._id,
      title: "User deleted",
      description: user.name,
      commit: () => usersAPI.deleteUser(user._id),
      onCommitted: () => fetchDataRef.current(),
    });
  };

  const handleToggleLeader = async (user: User) => {
    const newIsLeader = !user.isLeader;
    try {
      await leadersAPI.updateLeader(user._id, {
        isLeader: newIsLeader,
        ...(newIsLeader && user.roleTag ? { roleTag: user.roleTag } : {}),
      });
      toast({
        title: "Success",
        description: newIsLeader ? "User marked as leader" : "Leader status removed",
      });
      fetchData();
    } catch (error) {
      toast({
        title: "Error",
        description: error instanceof Error && error.message ? error.message : "Failed to update leader status",
        variant: "destructive",
      });
    }
  };

  const openLeaderDialog = (member: Member) => {
    setLeaderMember(member);
    setLeaderForm({
      isLeader: member.isLeader || false,
      roleTagType: member.roleTag?.type || "",
      roleTagName: member.roleTag?.name || "",
    });
  };

  const handleSaveMemberLeader = async () => {
    if (!leaderMember) return;
    setSavingLeader(true);
    try {
      const payload: MemberLeaderPayload = { isLeader: leaderForm.isLeader };
      if (leaderForm.isLeader && (leaderForm.roleTagType || leaderForm.roleTagName)) {
        payload.roleTag = {
          type: leaderForm.roleTagType || undefined,
          name: leaderForm.roleTagName || undefined,
        };
      }
      await membersAPI.updateMemberLeader(leaderMember._id, payload);
      toast({ title: "Saved", description: "Member leader status updated" });
      setLeaderMember(null);
      fetchData();
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : "Failed to update";
      toast({ title: "Error", description: message, variant: "destructive" });
    } finally {
      setSavingLeader(false);
    }
  };

  const openEditDialog = (user: User) => {
    setEditingUser(user);
    setFormData({
      name: user.name,
      phone: user.phone,
      email: user.email || "",
      role: user.role,
      adminKind: isMurabiAdmin(user) ? "murabi" : "area",
      district: user.district?._id || "",
      group: user.group?._id || "",
      murabiAreas: (user.murabiAreas || []).map((a) => a.group),
    });
    
    // Load groups for the user's district if they have one
    if (user.district?._id) {
      fetchGroupsForDistrict(user.district._id);
    }
  };




  // Groups are already filtered by district when loaded, so use them directly
  const filteredGroups = groups;

  // Function to fetch groups for a specific district
  const fetchGroupsForDistrict = async (districtId: string) => {
    if (!districtId) {
      setGroups([]); // Clear groups when no district is selected
      return;
    }
    
    setLoadingGroups(true);
    try {
      const result = await groupsAPI.getGroups({ district: districtId, limit: 100, isActive: true });
      
      // Set groups to only the district-specific groups
      setGroups(result.data || []);
    } catch (error) {
      console.error('Error fetching district groups:', error);
      setGroups([]); // Clear groups on error
      toast({
        title: "Error",
        description: "Failed to load groups for selected district",
        variant: "destructive",
      });
    } finally {
      setLoadingGroups(false);
    }
  };

  const topStats = userStats ? [
    { title: "Total Admins", value: String(userStats.totalUsers), icon: Users, tone: "primary" as const },
    { title: "Active", value: String(userStats.activeUsers), icon: UserCheck, tone: "success" as const },
    { title: "State Admins", value: String(userStats.stateAdmins), icon: Shield, tone: "neutral" as const },
    { title: "District Admins", value: String(userStats.districtAdmins), icon: Building2, tone: "warning" as const },
  ] : [];

  if (loading) {
    return (
      <PageSkeleton />
    );
  }

  return (
    <PageShell>
      <PageHero
        eyebrow="Access Control"
        title={isDistrictAdmin ? "Murabi Admins" : "Admin Management"}
        subtitle={isDistrictAdmin ? `Murabi Admins of ${me?.district?.name ?? "your district"} and the areas they hold.` : "Manage admin accounts, filters, and leader assignments."}
        icon={<Users className="h-6 w-6" />}
      />

      {/* ponytail: user-role stats hidden in member view — they count admin users, not members */}
      {isMemberView ? (
        <div className="grid grid-cols-2 gap-2 sm:gap-3">
          <MetricCard title="Members Found" value={String(totalDocs)} icon={Users} tone="primary" />
          <MetricCard title="Districts" value={String(districts.length)} icon={Building2} tone="neutral" />
        </div>
      ) : roleFilter !== "all" || isDistrictAdmin ? (
        <div className="grid grid-cols-2 gap-2 sm:gap-3">
          <MetricCard
            title={`${ROLE_FILTER_OPTIONS.find((o) => o.value === roleFilter)?.label ?? "Users"} Found`}
            value={String(totalDocs)}
            icon={Users}
            tone="primary"
          />
          {!isDistrictAdmin && <MetricCard title="Total Admins" value={String(userStats?.totalUsers ?? 0)} icon={Shield} tone="neutral" />}
        </div>
      ) : userStats && (
        <div className="grid grid-cols-2 gap-2 sm:gap-3 xl:grid-cols-4">
          {topStats.map((item) => (
            <MetricCard
              key={item.title}
              title={item.title}
              value={item.value}
              icon={item.icon}
              tone={item.tone}
            />
          ))}
        </div>
      )}

      <SectionCard title="Search & Filters" description="Search by person and narrow by role, status, district, or area.">
            <div className="flex flex-col gap-3">
              {/* Search + filter row: 2-per-row grid on mobile/tablet, all inline from lg up */}
              <div className="grid grid-cols-2 gap-2 lg:flex lg:flex-row lg:flex-wrap lg:items-center lg:gap-2">
                <div className="relative col-span-2 lg:w-64 lg:shrink-0">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    placeholder="Search by name or phone..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="pl-10"
                  />
                </div>

                {!isDistrictAdmin && <Select value={roleFilter} onValueChange={setRoleFilter}>
                  <SelectTrigger className="w-full lg:w-44 lg:flex-none">
                    <SelectValue placeholder="Filter by role" />
                  </SelectTrigger>
                  <SelectContent>
                    {ROLE_FILTER_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>}

                <Select value={statusFilter} onValueChange={setStatusFilter}>
                  <SelectTrigger className="w-full lg:w-40 lg:flex-none">
                    <SelectValue placeholder="Status" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Status</SelectItem>
                    {isMemberView ? (
                      MEMBER_STATUSES.map((s) => (
                        <SelectItem key={s} value={s}>{s}</SelectItem>
                      ))
                    ) : (
                      <>
                        <SelectItem value="active">Active</SelectItem>
                        <SelectItem value="inactive">Inactive</SelectItem>
                      </>
                    )}
                  </SelectContent>
                </Select>

                {!isDistrictAdmin && <Select
                  value={districtFilter}
                  onValueChange={setDistrictFilter}
                >
                  <SelectTrigger className="w-full lg:w-52 lg:flex-none">
                    <SelectValue placeholder="All Districts" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Districts</SelectItem>
                    {districts.map((d) => (
                      <SelectItem key={d._id} value={d._id}>
                        {d.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>}

                {districtFilter !== "all" && (
                  <Select
                    value={groupFilter}
                    onValueChange={setGroupFilter}
                    disabled={loadingFilterGroups}
                  >
                    <SelectTrigger className="w-full lg:w-52 lg:flex-none">
                      <SelectValue placeholder={loadingFilterGroups ? "Loading…" : "All Areas"} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Areas</SelectItem>
                      {filterGroups.map((g) => (
                        <SelectItem key={g._id} value={g._id}>
                          {g.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}

                {/* Active filter chips + clear button */}
                {((roleFilter !== "all" && !isDistrictAdmin) || statusFilter !== "all" || districtFilter !== "all" || groupFilter !== "all" || searchTerm) && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="w-full text-muted-foreground hover:text-foreground lg:w-auto"
                    onClick={() => {
                      setSearchTerm("");
                      clearFilters();
                    }}
                  >
                    Clear filters
                  </Button>
                )}

                <Dialog open={showCreateDialog} onOpenChange={setShowCreateDialog}>
                  {/* ponytail: icon-only on mobile so filter row stays compact */}
                  <DialogTrigger asChild>
                    <Button className="w-full shrink-0 px-3 sm:px-4 lg:ml-auto lg:w-auto">
                      <Plus className="mr-2 h-4 w-4" />
                      {isDistrictAdmin ? "Add Murabi Admin" : "Add User"}
                    </Button>
                  </DialogTrigger>
                </Dialog>
              </div>

              {/* Active filter summary chips */}
              {((roleFilter !== "all" && !isDistrictAdmin) || statusFilter !== "all" || districtFilter !== "all" || groupFilter !== "all") && (
                <div className="flex flex-wrap gap-2">
                  {roleFilter !== "all" && (
                    <Badge variant="secondary" className="gap-1 cursor-pointer" onClick={() => setRoleFilter("all")}>
                      {ROLE_FILTER_OPTIONS.find((o) => o.value === roleFilter)?.label ?? roleFilter} ×
                    </Badge>
                  )}
                  {statusFilter !== "all" && (
                    <Badge variant="secondary" className="gap-1 cursor-pointer capitalize" onClick={() => setStatusFilter("all")}>
                      {statusFilter} ×
                    </Badge>
                  )}
                  {districtFilter !== "all" && (
                    <Badge variant="secondary" className="gap-1 cursor-pointer" onClick={() => setDistrictFilter("all")}>
                      {districts.find((d) => d._id === districtFilter)?.name ?? "District"} ×
                    </Badge>
                  )}
                  {groupFilter !== "all" && (
                    <Badge variant="secondary" className="gap-1 cursor-pointer" onClick={() => setGroupFilter("all")}>
                      {filterGroups.find((g) => g._id === groupFilter)?.name ?? "Area"} ×
                    </Badge>
                  )}
                </div>
              )}
            </div>
      </SectionCard>

      <SectionCard
        title={isMemberView ? "Members" : "Admins"}
        description={isMemberView ? "Member records surfaced through the same search and filter controls." : "Admin accounts and their current access status."}
      >
        {searching && (
          <div className="flex items-center justify-center py-4">
            <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-primary"></div>
            <span className="ml-2 text-sm text-muted-foreground">Searching...</span>
          </div>
        )}
        {isMemberView && (
          <div className="space-y-3">
            {members.map((member) => {
              const statusColors: Record<string, string> = {
                Active: "bg-green-100 text-green-800",
                Inactive: "bg-gray-100 text-gray-700",
                Abroad: "bg-blue-100 text-blue-800",
                Applicant: "bg-yellow-100 text-yellow-800",
                "Age over": "bg-orange-100 text-orange-800",
                Dismissed: "bg-red-100 text-red-800",
              };
              return (
                <Card key={member._id} className="surface-card transition-transform hover:-translate-y-0.5">
                  <CardContent className="p-4">
                    <div className="flex items-start justify-between">
                      <div className="flex-1">
                        <div className="flex items-center gap-2 mb-2 flex-wrap">
                          <h3 className="font-semibold">{member.name}</h3>
                          <Badge className={statusColors[member.status] || ""}>
                            {member.status}
                          </Badge>
                          {!member.isApproved && (
                            <Badge variant="outline" className="text-xs text-yellow-700 border-yellow-400">
                              Pending Approval
                            </Badge>
                          )}
                          {member.isLeader && member.roleTag?.type && (
                            <Badge className={`text-xs ${ROLE_TYPE_COLORS[member.roleTag.type] || "bg-yellow-100 text-yellow-800"}`}>
                              <Star className="h-3 w-3 mr-1" />
                              {ROLE_TYPE_LABELS[member.roleTag.type]}{member.roleTag.name ? ` · ${member.roleTag.name}` : ""}
                            </Badge>
                          )}
                        </div>
                        <div className="grid gap-2 text-sm text-muted-foreground sm:grid-cols-2 xl:grid-cols-3">
                          <div className="flex items-center gap-2 rounded-2xl bg-muted/65 px-3 py-2"><Phone className="h-4 w-4" />{member.phone}</div>
                          {member.email && <div className="flex items-center gap-2 rounded-2xl bg-muted/65 px-3 py-2"><Mail className="h-4 w-4" />{member.email}</div>}
                          {member.district && <div className="flex items-center gap-2 rounded-2xl bg-muted/65 px-3 py-2"><Building2 className="h-4 w-4" />{member.district.name}</div>}
                          {member.group && <div className="flex items-center gap-2 rounded-2xl bg-muted/65 px-3 py-2"><Users className="h-4 w-4" />{member.group.name}</div>}
                          {member.profession && <div className="flex items-center gap-2 rounded-2xl bg-muted/65 px-3 py-2"><Briefcase className="h-4 w-4" />{member.profession}</div>}
                          {member.age && <div className="flex items-center gap-2 rounded-2xl bg-muted/65 px-3 py-2"><Cake className="h-4 w-4" />Age: {member.age}</div>}
                          <div className="flex items-center gap-2 rounded-2xl bg-muted/65 px-3 py-2"><CalendarDays className="h-4 w-4" />Created: {new Date(member.createdAt).toLocaleDateString()}</div>
                        </div>
                      </div>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="sm">
                            <MoreVertical className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => openLeaderDialog(member)}>
                            {member.isLeader ? (
                              <>
                                <StarOff className="h-4 w-4 mr-2" />
                                Manage Leader Role
                              </>
                            ) : (
                              <>
                                <Star className="h-4 w-4 mr-2" />
                                Make Leader
                              </>
                            )}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
            {members.length === 0 && !searching && (
              <Card className="surface-card">
                <CardContent className="p-8 text-center">
                  <Users className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
                  <h3 className="text-lg font-semibold mb-2">No members found</h3>
                  <p className="text-muted-foreground">Try adjusting your search or filters</p>
                </CardContent>
              </Card>
            )}
          </div>
        )}

        {/* Users List */}
        {!isMemberView && <div className="space-y-3">
          {visibleUsers.map((user) => (
            <Card key={user._id} className="surface-card transition-transform hover:-translate-y-0.5">
              <CardContent className="p-3 sm:p-4">
                <div className="flex items-start justify-between">
                  <div className="min-w-0 flex-1">
                    {/* ponytail: badges shrunk on mobile so name + role + status stay one line */}
                    <div className="mb-1.5 flex flex-wrap items-center gap-1.5 [&_.badge-sm]:px-1.5 [&_.badge-sm]:py-0 [&_.badge-sm]:text-[10px] sm:[&_.badge-sm]:px-2.5 sm:[&_.badge-sm]:py-0.5 sm:[&_.badge-sm]:text-xs">
                      <h3 className="min-w-0 truncate text-sm font-semibold sm:text-base">{user.name}</h3>
                      <Badge className={`badge-sm shrink-0 ${roleColors[user.role]}`}>
                        {getRoleLabel(user.role, user.adminKind)}
                      </Badge>
                      <Badge className="badge-sm shrink-0" variant={user.isActive ? "default" : "secondary"}>
                        {user.isActive ? "Active" : "Inactive"}
                      </Badge>
                      {user.isLeader && (
                        <Badge className={`badge-sm shrink-0 ${user.roleTag?.type ? ROLE_TYPE_COLORS[user.roleTag.type] : "bg-yellow-100 text-yellow-800 border border-yellow-300"}`}>
                          <Star className="h-3 w-3 mr-1" />
                          {user.roleTag?.type ? ROLE_TYPE_LABELS[user.roleTag.type] : "Leader"}{user.roleTag?.name ? ` · ${user.roleTag.name}` : ""}
                        </Badge>
                      )}
                    </div>
                    
                    {/* ponytail: single line, chips shrink-0 + horizontal scroll when they overflow; wraps normally at sm+ */}
                    <div className="-mx-0.5 flex flex-nowrap gap-1 overflow-x-auto px-0.5 pb-0.5 text-[10px] text-muted-foreground [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:flex-wrap sm:gap-1.5 sm:overflow-visible sm:text-sm">
                      <div className="flex shrink-0 items-center gap-1 rounded-full bg-muted/65 px-1.5 py-0.5 sm:gap-1.5 sm:px-2 sm:py-1" title="Phone"><Phone className="h-3 w-3 shrink-0 sm:h-3.5 sm:w-3.5" />{user.phone}</div>
                      {user.email && <div className="flex shrink-0 items-center gap-1 rounded-full bg-muted/65 px-1.5 py-0.5 sm:gap-1.5 sm:px-2 sm:py-1" title="Email"><Mail className="h-3 w-3 shrink-0 sm:h-3.5 sm:w-3.5" />{user.email}</div>}
                      {user.district && <div className="flex shrink-0 items-center gap-1 rounded-full bg-muted/65 px-1.5 py-0.5 sm:gap-1.5 sm:px-2 sm:py-1" title="District"><Building2 className="h-3 w-3 shrink-0 sm:h-3.5 sm:w-3.5" />{user.district.name}</div>}
                      {isMurabiAdmin(user) && user.murabiAreas?.length
                        ? user.murabiAreas.map((area) => (
                            <div key={area.group} className="flex shrink-0 items-center gap-1 rounded-full bg-teal-100 px-1.5 py-0.5 text-teal-800 sm:gap-1.5 sm:px-2 sm:py-1" title="Murabi area"><Users className="h-3 w-3 shrink-0 sm:h-3.5 sm:w-3.5" />{area.name}</div>
                          ))
                        : user.group && <div className="flex shrink-0 items-center gap-1 rounded-full bg-muted/65 px-1.5 py-0.5 sm:gap-1.5 sm:px-2 sm:py-1" title="Area"><Users className="h-3 w-3 shrink-0 sm:h-3.5 sm:w-3.5" />{user.group.name}</div>}
                      <div className="flex shrink-0 items-center gap-1 rounded-full bg-muted/65 px-1.5 py-0.5 sm:gap-1.5 sm:px-2 sm:py-1" title="Created"><CalendarDays className="h-3 w-3 shrink-0 sm:h-3.5 sm:w-3.5" />{new Date(user.createdAt).toLocaleDateString()}</div>
                      {user.lastLogin && (
                        <div className="flex shrink-0 items-center gap-1 rounded-full bg-muted/65 px-1.5 py-0.5 sm:gap-1.5 sm:px-2 sm:py-1" title="Last login"><Clock3 className="h-3 w-3 shrink-0 sm:h-3.5 sm:w-3.5" />{new Date(user.lastLogin).toLocaleDateString()}</div>
                      )}
                    </div>
                  </div>

                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="sm">
                        <MoreVertical className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={() => openEditDialog(user)}>
                        <Edit className="h-4 w-4 mr-2" />
                        Edit User
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => handleToggleStatus(user._id)}>
                        {user.isActive ? (
                          <>
                            <UserX className="h-4 w-4 mr-2" />
                            Deactivate
                          </>
                        ) : (
                          <>
                            <UserCheck className="h-4 w-4 mr-2" />
                            Activate
                          </>
                        )}
                      </DropdownMenuItem>
                      {!isDistrictAdmin && <DropdownMenuItem onClick={() => handleToggleLeader(user)}>
                        {user.isLeader ? (
                          <>
                            <StarOff className="h-4 w-4 mr-2" />
                            Remove Leader
                          </>
                        ) : (
                          <>
                            <Star className="h-4 w-4 mr-2" />
                            Make Leader
                          </>
                        )}
                      </DropdownMenuItem>}
                      {!isDistrictAdmin && <DropdownMenuSeparator />}
                      {!isDistrictAdmin && <DropdownMenuItem
                        onClick={() => handleDeleteUser(user)}
                        className="text-destructive"
                      >
                        <Trash2 className="h-4 w-4 mr-2" />
                        Delete User
                      </DropdownMenuItem>}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>}

        {!isMemberView && visibleUsers.length === 0 && !searching && (
          <Card className="surface-card">
            <CardContent className="p-8 text-center">
              <Users className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
              <h3 className="text-lg font-semibold mb-2">No users found</h3>
              <p className="text-muted-foreground">
                {searchTerm || roleFilter !== 'all' || statusFilter !== 'all'
                  ? "Try adjusting your search or filters"
                  : "Get started by creating your first user"
                }
              </p>
            </CardContent>
          </Card>
        )}
      </SectionCard>

        {totalPages > 1 && (
          <div className="data-strip flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-muted-foreground">
              Page {currentPage} of {totalPages} ({totalDocs} users)
            </p>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCurrentPage(p => p - 1)}
                disabled={!hasPrevPage || searching}
              >
                <ChevronLeft className="h-4 w-4 mr-1" /> Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCurrentPage(p => p + 1)}
                disabled={!hasNextPage || searching}
              >
                Next <ChevronRight className="h-4 w-4 ml-1" />
              </Button>
            </div>
          </div>
        )}

      {/* Create/Edit User Dialog */}
      <Dialog open={showCreateDialog || !!editingUser} onOpenChange={(open) => {
        if (!open) {
          setShowCreateDialog(false);
          setEditingUser(null);
          setFormData(emptyForm());
          setExistingRoles([]);
          setGroups([]); // Clear groups when dialog is closed
        }
      }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {isDistrictAdmin
                ? (editingUser ? "Edit Murabi Admin" : "Add Murabi Admin")
                : (editingUser ? "Edit User" : "Create New User")}
            </DialogTitle>
          </DialogHeader>
          
          <div className="space-y-4">
            <div>
              <Label htmlFor="name">Name *</Label>
              <Input
                id="name"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                placeholder="Enter full name"
              />
            </div>

            <div>
              <Label htmlFor="phone">Phone *</Label>
              <Input
                id="phone"
                value={formData.phone}
                onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                onBlur={handlePhoneBlur}
                disabled={isDistrictAdmin && !!editingUser}
                placeholder="+91XXXXXXXXXX"
              />
              {existingRoles.length > 0 && (
                <p className="text-xs text-amber-600 mt-1">
                  This phone already has roles: {existingRoles.map(r => roleLabels[r as keyof typeof roleLabels] || r).join(', ')}. A new role will be added.
                </p>
              )}
            </div>

            <div>
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                type="email"
                value={formData.email}
                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                placeholder="user@example.com"
              />
            </div>

            {!isDistrictAdmin && (
            <div>
              <Label htmlFor="role">Role *</Label>
              <Select
                value={roleValueOf(formData)}
                onValueChange={(value) => {
                  const murabi = value === MURABI_ROLE;
                  setFormData({ ...formData, role: murabi ? "group_admin" : value, adminKind: murabi ? "murabi" : "area" });
                }}
              >
                <SelectTrigger id="role">
                  <SelectValue placeholder="Select role" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="state_admin">State Admin</SelectItem>
                  <SelectItem value="district_admin">District Admin</SelectItem>
                  <SelectItem value="group_admin">Area Admin</SelectItem>
                  <SelectItem value={MURABI_ROLE}>Murabi Admin (one or more areas)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            )}

            {isDistrictAdmin && (
              <p className="rounded-md bg-muted/65 px-3 py-2 text-sm text-muted-foreground">
                Murabi Admin · {me?.district?.name ?? "your district"}
              </p>
            )}

            {!isDistrictAdmin && (formData.role === 'district_admin' || formData.role === 'group_admin') && (
              <div>
                <Label htmlFor="district">District *</Label>
                <Select value={formData.district} onValueChange={(value) => {
                  setFormData({ ...formData, district: value, group: "", murabiAreas: [] });
                  // Fetch groups for the selected district
                  if (value) {
                    fetchGroupsForDistrict(value);
                  }
                }}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select district" />
                  </SelectTrigger>
                  <SelectContent>
                    {districts.map((district) => (
                      <SelectItem key={district._id} value={district._id}>
                        {district.name} ({district.code})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {formData.role === 'group_admin' && formData.adminKind === 'murabi' && formData.district && (
              <MurabiAreasPicker
                district={formData.district}
                value={formData.murabiAreas}
                onChange={(ids) => setFormData({ ...formData, murabiAreas: ids })}
                editingUserId={editingUser?._id}
              />
            )}

            {formData.role === 'group_admin' && formData.adminKind !== 'murabi' && formData.district && (
              <div>
                <Label htmlFor="group">Area *</Label>
                <Select 
                  value={formData.group} 
                  onValueChange={(value) => setFormData({ ...formData, group: value })} 
                  disabled={loadingGroups || filteredGroups.length === 0}
                >
                  <SelectTrigger>
                    <SelectValue placeholder={
                      loadingGroups 
                        ? "Loading areas..." 
                        : filteredGroups.length === 0 
                          ? "No areas available" 
                          : "Select area"
                    } />
                  </SelectTrigger>
                  <SelectContent>
                    {filteredGroups.map((group) => (
                      <SelectItem key={group._id} value={group._id}>
                        {group.name} ({group.code})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {loadingGroups && (
                  <p className="text-sm text-muted-foreground mt-1">Loading areas for the selected district...</p>
                )}
                {!loadingGroups && filteredGroups.length === 0 && (
                  <p className="text-sm text-muted-foreground mt-1">No areas available in this district</p>
                )}
              </div>
            )}

            <div className="flex gap-2 pt-4">
              <Button 
                onClick={editingUser ? handleUpdateUser : handleCreateUser}
                className="flex-1"
                disabled={!formData.name || !formData.phone || !formData.role
                  || (formData.adminKind === 'murabi' && formData.murabiAreas.length === 0)}
              >
                {editingUser ? "Update User" : "Create User"}
              </Button>
              <Button 
                variant="outline" 
                onClick={() => {
                  setShowCreateDialog(false);
                  setEditingUser(null);
                  setFormData(emptyForm());
                  setGroups([]); // Clear groups when canceling
                }}
              >
                Cancel
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Member Leader Dialog */}
      <Dialog open={!!leaderMember} onOpenChange={(open) => { if (!open) setLeaderMember(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {leaderMember?.isLeader ? "Manage Leader Role" : "Make Leader"} — {leaderMember?.name}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <Switch
                id="member-is-leader"
                checked={leaderForm.isLeader}
                onCheckedChange={(checked) =>
                  setLeaderForm({ isLeader: checked, roleTagType: checked ? leaderForm.roleTagType : "", roleTagName: checked ? leaderForm.roleTagName : "" })
                }
              />
              <Label htmlFor="member-is-leader" className="text-sm font-medium">Is Leader</Label>
            </div>

            {leaderForm.isLeader && (
              <div className="space-y-3 pl-1 border-l-2 border-primary/20 ml-1">
                <div className="flex items-center gap-2">
                  <Tag className="h-4 w-4 text-muted-foreground flex-shrink-0" />
                  <Select
                    value={leaderForm.roleTagType}
                    onValueChange={(val) => setLeaderForm((f) => ({ ...f, roleTagType: val }))}
                  >
                    <SelectTrigger className="h-9 text-sm">
                      <SelectValue placeholder="Role type" />
                    </SelectTrigger>
                    <SelectContent>
                      {LEADER_ROLE_TYPES.map((rt) => (
                        <SelectItem key={rt} value={rt}>
                          {ROLE_TYPE_LABELS[rt]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <Input
                  placeholder="Role name (e.g. Secretary, President…)"
                  value={leaderForm.roleTagName}
                  onChange={(e) => setLeaderForm((f) => ({ ...f, roleTagName: e.target.value }))}
                  className="h-9 text-sm"
                />
              </div>
            )}

            <div className="flex gap-2 pt-2">
              <Button className="flex-1" onClick={handleSaveMemberLeader} disabled={savingLeader}>
                {savingLeader ? (
                  <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2" />
                ) : null}
                Save
              </Button>
              <Button variant="outline" onClick={() => setLeaderMember(null)}>Cancel</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </PageShell>
  );
};

export default UserManagement;