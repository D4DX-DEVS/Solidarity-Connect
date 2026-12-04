import { useState, ReactNode, useEffect, useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { authAPI, memberAuthAPI } from "@/utils/api";
import { flushPendingDeletes } from "@/lib/undoDelete";
import { AuthContext, type CachedUser, type LoginAccount, type User, type UserRole } from "./AuthContext";

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [userRole, setUserRole] = useState<UserRole | null>(null);
  const [userDistrict, setUserDistrict] = useState<string | null>(null);
  const [userGroup, setUserGroup] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [availableRoles, setAvailableRoles] = useState<UserRole[]>([]);
  const [availableAccounts, setAvailableAccounts] = useState<LoginAccount[]>([]);
  const queryClient = useQueryClient();

  // Discover every account this phone holds (admin accounts + member) for the switcher.
  // Accounts are the richer list — two area-level accounts (Area + Murabi) collapse to
  // a single entry under `availableRoles`, so prefer `availableAccounts` in new UI.
  const refreshAvailableRoles = useCallback(async (phone: string | undefined) => {
    if (!phone) {
      setAvailableRoles([]);
      setAvailableAccounts([]);
      return;
    }
    try {
      const result = await authAPI.listAccounts();
      const accounts = (result.data?.accounts || []) as LoginAccount[];
      setAvailableAccounts(accounts);
      setAvailableRoles([...new Set(accounts.map((a) => a.role))]);
    } catch {
      setAvailableRoles([]);
      setAvailableAccounts([]);
    }
  }, []);

  const clearSession = useCallback(() => {
    localStorage.removeItem('token');
    localStorage.removeItem('userType');
    localStorage.removeItem('userData');
    // The next person on this device must not see this account's cached lists
    queryClient.clear();
    setToken(null);
    setIsAuthenticated(false);
    setUser(null);
    setUserRole(null);
    setUserDistrict(null);
    setUserGroup(null);
    setAvailableRoles([]);
    setAvailableAccounts([]);
  }, [queryClient]);

  const checkAuth = useCallback(async (): Promise<boolean> => {
    const storedToken = localStorage.getItem('token');
    const userType = localStorage.getItem('userType');

    if (!storedToken) {
      return false;
    }

    setToken(storedToken);

    // Step 1: Restore cached user immediately (fast PWA startup)
    const cachedRaw = localStorage.getItem('userData');
    let hasCachedSession = false;
    if (storedToken && cachedRaw) {
      try {
        const cached = JSON.parse(cachedRaw) as CachedUser;
        const restoredUser: User = {
          ...cached,
          permissions: [],
          isActive: true,
        };
        setIsAuthenticated(true);
        setUser(restoredUser);
        setUserRole(restoredUser.role);
        setUserDistrict(restoredUser.district?.name || null);
        setUserGroup(restoredUser.group?.name || null);
        hasCachedSession = true;
      } catch {
        // corrupted cache, will validate via network
      }
    }

    // Step 2: Validate token in background (server is source of truth)
    setIsRefreshing(true);
    try {
      const result = userType === 'member' ?
        await memberAuthAPI.getProfile() :
        await authAPI.getProfile();

      if (result && result.data) {
        let userData: User;

        if (userType === 'member') {
          userData = {
            id: result.data.profile.id,
            name: result.data.profile.name,
            phone: result.data.profile.phone,
            email: result.data.profile.email,
            avatar: result.data.profile.avatar ?? null,
            role: 'member' as UserRole,
            district: result.data.profile.district,
            group: result.data.profile.group,
            permissions: [],
            isActive: result.data.profile.status === 'Active'
          };
        } else {
          userData = result.data;
        }

        setIsAuthenticated(true);
        setUser(userData);
        setUserRole(userData.role);
        setUserDistrict(userData.district?.name || null);
        setUserGroup(userData.group?.name || null);

        // Cache only minimal UI-needed data
        const toCache: CachedUser = {
          id: userData.id,
          name: userData.name,
          phone: userData.phone,
          avatar: userData.avatar,
          role: userData.role,
          adminKind: userData.adminKind ?? null,
          district: userData.district,
          group: userData.group,
          roleTag: userData.roleTag,
          murabiAreas: userData.murabiAreas ?? [],
        };
        localStorage.setItem('userData', JSON.stringify(toCache));

        refreshAvailableRoles(userData.phone);

        return true;
      } else {
        // Server explicitly says no valid session
        clearSession();
        return false;
      }
    } catch (error: unknown) {
      console.error('Auth check failed:', error);

      // Detect auth errors (401/403) from our apiCall utility
      const status = (error as { status?: number })?.status;
      if (status === 401 || status === 403) {
        clearSession();
        return false;
      }

      // Network/server error — keep cached session alive for PWA
      return hasCachedSession;
    } finally {
      setIsRefreshing(false);
    }
  }, [clearSession, refreshAvailableRoles]);

  // Check if user is authenticated on app load
  useEffect(() => {
    checkAuth();
  }, [checkAuth]);

  const login = (tokenValue: string, userData: User, userType?: string) => {
    // Member payloads from login/select-account are raw Member docs — normalize the
    // fields the admin shape guarantees so downstream reads never hit undefined.
    const normalizedUserData: User = userType === "member"
      ? {
          ...userData,
          role: "member",
          permissions: userData.permissions ?? [],
          isActive: userData.isActive ?? true,
        }
      : userData;

    // Every login and account switch starts from an empty cache. Query keys don't carry
    // the account, so cached lists from the previous role would otherwise paint first
    // (e.g. a state admin's all-district areas on a district admin's Master Data).
    queryClient.clear();
    localStorage.setItem('token', tokenValue);
    if (userType) {
      localStorage.setItem('userType', userType);
    }
    // Cache only minimal data needed for PWA offline restore
    const toCache: CachedUser = {
      id: normalizedUserData.id,
      name: normalizedUserData.name,
      phone: normalizedUserData.phone,
      role: normalizedUserData.role,
      adminKind: normalizedUserData.adminKind ?? null,
      district: normalizedUserData.district,
      group: normalizedUserData.group,
      roleTag: normalizedUserData.roleTag,
      murabiAreas: normalizedUserData.murabiAreas ?? [],
    };
    localStorage.setItem('userData', JSON.stringify(toCache));
    setToken(tokenValue);
    setIsAuthenticated(true);
    setUser(normalizedUserData);
    setUserRole(normalizedUserData.role);
    setUserDistrict(normalizedUserData.district?.name || null);
    setUserGroup(normalizedUserData.group?.name || null);
    refreshAvailableRoles(normalizedUserData.phone);
  };

  const logout = () => {
    // Deletes still inside their undo window go out while the token is valid.
    flushPendingDeletes();
    clearSession();
  };

  const setUserAvatar = useCallback((avatar: string | null) => {
    setUser((prev) => (prev && (prev.avatar ?? null) !== avatar ? { ...prev, avatar } : prev));
    try {
      const cached = JSON.parse(localStorage.getItem('userData') || 'null') as CachedUser | null;
      if (cached) localStorage.setItem('userData', JSON.stringify({ ...cached, avatar }));
    } catch {
      // corrupted cache — the next checkAuth rewrites it
    }
  }, []);

  // Switch active role in-session (no new OTP). Server revalidates identity
  // from DB and issues a fresh token for the target role.
  const switchRole = async (targetRole: UserRole) => {
    flushPendingDeletes();
    const result = await authAPI.switchRole(targetRole);
    const { token: newToken, member, user: adminUser } = result.data;

    if (targetRole === 'member') {
      const memberUser: User = {
        id: member.id,
        name: member.name,
        phone: member.phone,
        email: member.email,
        role: 'member',
        district: member.district,
        group: member.group,
        permissions: [],
        isActive: member.status === 'Active',
      };
      login(newToken, memberUser, 'member');
    } else {
      login(newToken, adminUser, targetRole);
    }
  };

  // Switch to a specific account by id. Unlike switchRole this can tell two
  // area-level accounts apart (e.g. Area Admin vs Murabi Admin on one number).
  const switchAccount = async (account: LoginAccount) => {
    // Deletes still inside their undo window go out under the account that made them.
    flushPendingDeletes();
    const result = await authAPI.switchAccount(account.id, account.type);
    const { token: newToken, member, user: adminUser } = result.data;

    if (account.type === 'member') {
      const memberUser: User = {
        id: member.id,
        name: member.name,
        phone: member.phone,
        email: member.email,
        role: 'member',
        district: member.district,
        group: member.group,
        permissions: [],
        isActive: member.status === 'Active',
      };
      login(newToken, memberUser, 'member');
      return;
    }

    login(newToken, adminUser, adminUser.role);
  };

  return (
    <AuthContext.Provider value={{
      isAuthenticated,
      isRefreshing,
      user,
      userRole,
      userDistrict,
      userGroup,
      token,
      availableRoles,
      availableAccounts,
      login,
      logout,
      setUserAvatar,
      checkAuth,
      switchRole,
      switchAccount
    }}>
      {children}
    </AuthContext.Provider>
  );
};
