import { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  BarChart3,
  Clock,
  Database,
  Download,
  FileSpreadsheet,
  GitBranch,
  LayoutDashboard,
  LogOut,
  Menu,
  Plus,
  Search,
  Send,
  X,
} from 'lucide-react';
import { auth, db } from './firebase';
import {
  ensureUserProfile,
  fromFirestoreClaim,
  normalizeUserPermissions,
  seedSampleClaims,
  syncRootAdminGrants,
} from './lib/claimsService';
import { handleFirestoreError, OperationType } from './lib/firestoreError';
import {
  formatINR,
  type ClaimRecord,
  type MasterItem,
  type UserAssignmentRecord,
  type UserProfile,
} from './types/claim';
import { ErrorBoundary } from './components/ErrorBoundary';
import { SignInScreen } from './components/SignInScreen';
import { AccessPendingScreen } from './components/AccessPendingScreen';
import { NewClaimModal } from './components/NewClaimModal';
import { ClaimWorkspace } from './components/ClaimWorkspace';
import { WorkflowBlueprintView } from './components/WorkflowBlueprintView';
import { MasterDataView } from './components/MasterDataView';
import { DashboardView } from './components/DashboardView';
import { BrandLogo } from './components/BrandLogo';
import { ThemeSwitcher } from './components/ThemeSwitcher';
import {
  CLAIM_TABLE_COLUMNS,
  ColumnSelectorPopover,
  DEFAULT_COLUMN_ORDER,
  DEFAULT_VISIBLE_COLUMNS,
  loadStoredColumnPrefs,
  saveStoredColumnPrefs,
  type ClaimColumnDef,
  type ClaimColumnId,
  type StoredColumnPrefs,
} from './components/ClaimsTableConfig';
import {
  WORKSPACE_THEMES,
  applyThemeToDocument,
  loadStoredTheme,
  saveStoredTheme,
  type ThemeId,
} from './types/theme';

type NavView = 'dashboard' | 'pipeline' | 'queries' | 'settlement' | 'masters' | 'blueprint';

function exportClaimsCSV(rows: ClaimRecord[], activeColumns: ClaimColumnDef[]) {
  const headers = activeColumns.map((col) => col.label);
  const escape = (val: unknown) => {
    const s = String(val ?? '').replace(/"/g, '""');
    return `"${s}"`;
  };
  const lines = [
    headers.map(escape).join(','),
    ...rows.map((c) =>
      activeColumns.map((col) => escape(col.getCsvValue(c))).join(','),
    ),
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `healthcare-solutions-tpa-export-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

function PortalShell() {
  const [authReady, setAuthReady] = useState(false);
  const [profileReady, setProfileReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [hasAdminGrant, setHasAdminGrant] = useState(false);
  const [pendingUsersCount, setPendingUsersCount] = useState(0);
  const [focusUsersTrigger, setFocusUsersTrigger] = useState(0);

  const [claims, setClaims] = useState<ClaimRecord[]>([]);
  const [claimsLoading, setClaimsLoading] = useState(true);
  const [masters, setMasters] = useState<MasterItem[]>([]);
  const [mastersLoading, setMastersLoading] = useState(true);
  const [userAssignments, setUserAssignments] = useState<UserAssignmentRecord[]>([]);
  const [seeding, setSeeding] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [entrySuccessMessage, setEntrySuccessMessage] = useState<string | null>(null);

  const [activeView, setActiveView] = useState<NavView>('dashboard');
  const [selectedClaimId, setSelectedClaimId] = useState<string | null>(null);
  const [showNewModal, setShowNewModal] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [searchTerm, setSearchTerm] = useState('');
  const [stageFilter, setStageFilter] = useState<'ALL' | 'QUERY' | number>('ALL');
  const [sortColumn, setSortColumn] = useState<ClaimColumnId | null>(null);
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');
  const [doaStartDate, setDoaStartDate] = useState('');
  const [doaEndDate, setDoaEndDate] = useState('');

  function handleHeaderSort(colId: ClaimColumnId) {
    if (sortColumn === colId) {
      setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortColumn(colId);
      setSortDirection('asc');
    }
  }
  const [themeId, setThemeId] = useState<ThemeId>(() => loadStoredTheme());
  const [columnPrefs, setColumnPrefs] = useState<StoredColumnPrefs>(() =>
    loadStoredColumnPrefs(),
  );

  useEffect(() => {
    applyThemeToDocument(themeId);
    saveStoredTheme(themeId);
  }, [themeId]);

  useEffect(() => {
    saveStoredColumnPrefs(columnPrefs);
  }, [columnPrefs]);

  const activeColumns = useMemo(() => {
    const colMap = new Map(CLAIM_TABLE_COLUMNS.map((c) => [c.id, c]));
    return columnPrefs.order
      .filter((id) => columnPrefs.visible.includes(id))
      .map((id) => colMap.get(id))
      .filter((c): c is ClaimColumnDef => Boolean(c));
  }, [columnPrefs]);

  function handleToggleColumn(id: ClaimColumnId) {
    setColumnPrefs((prev) => {
      const exists = prev.visible.includes(id);
      if (exists && prev.visible.length <= 1) return prev;
      return {
        ...prev,
        visible: exists
          ? prev.visible.filter((v) => v !== id)
          : [...prev.visible, id],
      };
    });
  }

  function handleMoveColumn(id: ClaimColumnId, direction: 'up' | 'down') {
    setColumnPrefs((prev) => {
      const idx = prev.order.indexOf(id);
      if (idx === -1) return prev;
      const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (swapIdx < 0 || swapIdx >= prev.order.length) return prev;
      const nextOrder = [...prev.order];
      [nextOrder[idx], nextOrder[swapIdx]] = [nextOrder[swapIdx], nextOrder[idx]];
      return { ...prev, order: nextOrder };
    });
  }

  function handleResetColumns() {
    setColumnPrefs({
      order: DEFAULT_COLUMN_ORDER,
      visible: DEFAULT_VISIBLE_COLUMNS,
    });
  }

  const activeTheme = useMemo(
    () => WORKSPACE_THEMES.find((t) => t.id === themeId) || WORKSPACE_THEMES[0],
    [themeId],
  );

  // Auth Readiness Gate
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      if (firebaseUser) {
        setProfileReady(false);
        try {
          const prof = await ensureUserProfile(firebaseUser);
          setProfile(prof);
        } catch (err) {
          setActionError(err instanceof Error ? err.message : 'Unable to load user profile.');
        } finally {
          setProfileReady(true);
        }
      } else {
        setProfile(null);
        setProfileReady(false);
        setPendingUsersCount(0);
        setClaims([]);
        setMasters([]);
        setUserAssignments([]);
        setSelectedClaimId(null);
      }
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Keep current user's profile (including accessStatus, assignedHospital & role) synced live
  useEffect(() => {
    if (!authReady || !user?.uid) return;
    const unsub = onSnapshot(
      doc(db, 'users', user.uid),
      (snap) => {
        if (!snap.exists()) return;
        const d = snap.data() as Partial<UserProfile>;
        const isRootAdminEmail = user.email === 'tousheef@gmail.com';
        setProfile((prev) => ({
          uid: d.uid || user.uid,
          displayName: d.displayName || prev?.displayName || user.displayName || 'TPA Coordinator',
          role: isRootAdminEmail ? 'admin' : d.role === 'admin' ? 'admin' : 'coordinator',
          accessStatus: isRootAdminEmail ? 'APPROVED' : d.accessStatus || 'PENDING',
          assignedHospital: d.assignedHospital || '',
          assignmentId: d.assignmentId || '',
          email: (user.email || prev?.email || '').toLowerCase(),
          permissions: isRootAdminEmail
            ? { canView: true, canUpdate: true, canDelete: true }
            : normalizeUserPermissions(d.permissions),
        }));
      },
      () => {
        // Initial ensureUserProfile handles fatal errors
      },
    );
    return unsub;
  }, [authReady, user?.uid, user?.email, user?.displayName]);

  // Keep current user's /admins/{uid} grant synced live so UI isAdmin matches Firestore rules
  useEffect(() => {
    if (!authReady || !user?.uid) {
      setHasAdminGrant(false);
      return;
    }
    const unsub = onSnapshot(
      doc(db, 'admins', user.uid),
      (snap) => {
        setHasAdminGrant(snap.exists());
      },
      () => {
        setHasAdminGrant(false);
      },
    );
    return unsub;
  }, [authReady, user?.uid]);

  const isAdmin = user?.email === 'tousheef@gmail.com' || hasAdminGrant || profile?.role === 'admin';
  const isApproved = isAdmin || profile?.accessStatus === 'APPROVED';
  const rawAssignedHospital = typeof profile?.assignedHospital === 'string' ? profile.assignedHospital : '';
  const assignedHospital = rawAssignedHospital.trim();
  const userPerms = isAdmin
    ? { canView: true, canUpdate: true, canDelete: true }
    : normalizeUserPermissions(profile?.permissions);
  const canViewClaims = isAdmin || userPerms.canView;
  const canUpdateClaims = isAdmin || userPerms.canUpdate;
  const canDeleteClaims = isAdmin || userPerms.canDelete;

  useEffect(() => {
    if (!isAdmin && (activeView === 'masters' || activeView === 'blueprint')) {
      setActiveView('pipeline');
    }
  }, [isAdmin, activeView]);

  useEffect(() => {
    if (!canViewClaims && selectedClaimId) {
      setSelectedClaimId(null);
    }
  }, [canViewClaims, selectedClaimId]);

  useEffect(() => {
    if (!authReady || user?.email?.toLowerCase() !== 'tousheef@gmail.com') return;
    void syncRootAdminGrants();
  }, [authReady, user?.email]);

  // Admin live pending approval requests counter
  useEffect(() => {
    if (!authReady || !user?.uid || !profileReady || !isAdmin) {
      setPendingUsersCount(0);
      return;
    }
    const q = query(
      collection(db, 'users'),
      where('accessStatus', '==', 'PENDING'),
      limit(50),
    );
    const unsub = onSnapshot(
      q,
      (snapshot) => {
        setPendingUsersCount(snapshot.size);
      },
      () => {
        // Ignore transient query failure
      },
    );
    return unsub;
  }, [authReady, user?.uid, profileReady, isAdmin]);

  // Firestore Live Claims Listener (strictly gated on authReady, profileReady, approval & view permission)
  useEffect(() => {
    if (!authReady || !user?.uid || !profileReady || !isApproved || !canViewClaims) {
      setClaims([]);
      setClaimsLoading(false);
      return;
    }

    setClaimsLoading(true);
    const path = 'claims';
    const q = isAdmin
      ? query(collection(db, path), limit(200))
      : rawAssignedHospital
        ? query(collection(db, path), where('hospital', '==', rawAssignedHospital), limit(200))
        : query(collection(db, path), where('ownerId', '==', user.uid), limit(100));

    const unsub = onSnapshot(
      q,
      (snapshot) => {
        const list: ClaimRecord[] = snapshot.docs.map((d) =>
          fromFirestoreClaim(d.id, d.data() as Record<string, unknown>),
        );
        list.sort((a, b) => {
          const tA = a.updatedAt?.toMillis?.() ?? 0;
          const tB = b.updatedAt?.toMillis?.() ?? 0;
          return tB - tA;
        });
        setClaims(list);
        setClaimsLoading(false);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, path);
      },
    );

    return unsub;
  }, [authReady, user?.uid, profileReady, isApproved, isAdmin, rawAssignedHospital, canViewClaims]);

  // Firestore Live Masters Listener (gated on admin approval)
  useEffect(() => {
    if (!authReady || !user?.uid || !profileReady || !isApproved) {
      setMasters([]);
      setMastersLoading(false);
      return;
    }

    setMastersLoading(true);
    const path = 'masters';
    const q = query(collection(db, path), limit(200));
    const unsub = onSnapshot(
      q,
      (snapshot) => {
        const list: MasterItem[] = snapshot.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<MasterItem, 'id'>),
        }));
        setMasters(list);
        setMastersLoading(false);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, path);
      },
    );

    return unsub;
  }, [authReady, user?.uid, profileReady, isApproved]);

  // Firestore Live User Assignments Listener
  useEffect(() => {
    if (!authReady || !user?.uid || !profileReady || !isApproved) {
      setUserAssignments([]);
      return;
    }

    const path = 'userAssignments';
    const normalizedEmail = (user.email || '').toLowerCase();
    const q = isAdmin
      ? query(collection(db, path), limit(200))
      : normalizedEmail
        ? query(collection(db, path), where('email', '==', normalizedEmail), limit(5))
        : null;

    if (!q) {
      setUserAssignments([]);
      return;
    }

    const unsub = onSnapshot(
      q,
      (snapshot) => {
        const list: UserAssignmentRecord[] = snapshot.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<UserAssignmentRecord, 'id'>),
        }));
        setUserAssignments(list);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, path);
      },
    );

    return unsub;
  }, [authReady, user?.uid, user?.email, profileReady, isApproved, isAdmin]);

  const selectedClaim = useMemo(
    () => claims.find((c) => c.id === selectedClaimId) || null,
    [claims, selectedClaimId],
  );

  const stageCounts = useMemo(() => {
    const counts: Record<number, number> = {
      1: 0,
      2: 0,
      3: 0,
      4: 0,
      5: 0,
      6: 0,
      7: 0,
      8: 0,
    };
    for (const c of claims) {
      const stage = c.status === 'CLOSED' ? 8 : Math.min(8, Math.max(1, c.currentStage));
      counts[stage] = (counts[stage] || 0) + 1;
    }
    return counts;
  }, [claims]);

  // Metrics
  const metrics = useMemo(() => {
    const withdrawnAndDenied = claims.filter(
      (c) =>
        c.status === 'CASHLESS_WITHDRAWN' ||
        c.status === 'DENIED' ||
        c.preAuthQueryStatus === 'CASHLESS_WITHDRAWN' ||
        c.preAuthQueryStatus === 'DENIED',
    );
    const active = claims.filter(
      (c) =>
        c.status !== 'CLOSED' &&
        c.status !== 'CASHLESS_WITHDRAWN' &&
        c.status !== 'DENIED',
    );
    const queries = claims.filter(
      (c) =>
        c.status === 'PRE_AUTH_QUERY' ||
        c.status === 'FINAL_APPROVAL_QUERY' ||
        c.portalQueryStatus === 'RESUBMIT_NEEDED',
    );
    const dispatchAndSettlement = claims.filter(
      (c) => c.currentStage === 6 || c.currentStage === 7,
    );
    const closed = claims.filter((c) => c.status === 'CLOSED');

    const activeVolume = active.reduce(
      (sum, c) => sum + (c.finalBillAmount || c.estimatedClaimAmount || 0),
      0,
    );
    const outstandingTotal = dispatchAndSettlement.reduce(
      (sum, c) =>
        sum +
        (c.outstandingBalance ||
          Math.max(
            0,
            (c.finalApprovedAmount || c.finalBillAmount || 0) -
              (c.settlementAmount || 0),
          )),
      0,
    );
    const settledTotal = closed.reduce(
      (sum, c) => sum + (c.settlementAmount || 0),
      0,
    );

    return {
      activeCount: active.length,
      activeVolume,
      queryCount: queries.length,
      settlementQueueCount: dispatchAndSettlement.length,
      outstandingTotal,
      closedCount: closed.length,
      settledTotal,
      withdrawnAndDeniedCount: withdrawnAndDenied.length,
    };
  }, [claims]);

  // Filtered rows based on active view + search + stage filter + DOA date range + sorting
  const filteredClaims = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const result = claims.filter((c) => {
      if (activeView === 'queries') {
        const isQuery =
          c.status === 'PRE_AUTH_QUERY' ||
          c.status === 'FINAL_APPROVAL_QUERY' ||
          c.portalQueryStatus === 'RESUBMIT_NEEDED';
        if (!isQuery) return false;
      } else if (activeView === 'settlement') {
        if (c.currentStage < 6) return false;
      }

      if (stageFilter === 'QUERY') {
        const isQuery =
          c.status === 'PRE_AUTH_QUERY' ||
          c.status === 'FINAL_APPROVAL_QUERY' ||
          c.portalQueryStatus === 'RESUBMIT_NEEDED';
        if (!isQuery) return false;
      } else if (typeof stageFilter === 'number') {
        if (c.currentStage !== stageFilter) return false;
      }

      if (doaStartDate && c.admissionDate && c.admissionDate < doaStartDate) return false;
      if (doaEndDate && c.admissionDate && c.admissionDate > doaEndDate) return false;

      if (!q) return true;
      const haystack = [
        c.claimNumber,
        c.patientId,
        c.patientName,
        c.policyHolderName,
        c.policyNumber,
        c.memberId,
        c.hospital,
        c.tpaName,
        c.insuranceCompany,
        c.diagnosis,
        c.utrReference,
        c.courierPodNo,
        c.portalDocRef,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });

    if (sortColumn) {
      const colDef = activeColumns.find((col) => col.id === sortColumn);
      if (colDef) {
        result.sort((a, b) => {
          const valA = colDef.getCsvValue(a);
          const valB = colDef.getCsvValue(b);
          if (typeof valA === 'number' && typeof valB === 'number') {
            return sortDirection === 'asc' ? valA - valB : valB - valA;
          }
          const strA = String(valA ?? '').toLowerCase();
          const strB = String(valB ?? '').toLowerCase();
          const cmp = strA.localeCompare(strB);
          return sortDirection === 'asc' ? cmp : -cmp;
        });
      }
    }

    return result;
  }, [claims, activeView, stageFilter, searchTerm, doaStartDate, doaEndDate, sortColumn, sortDirection, activeColumns]);

  if (!authReady || (user && !profileReady)) {
    return (
      <div className="min-h-screen hs-canvas flex items-center justify-center p-6">
        <div className="text-sm text-slate-500">Initializing TPA workspace...</div>
      </div>
    );
  }

  if (!user) {
    return <SignInScreen />;
  }

  if (!isApproved) {
    return (
      <AccessPendingScreen
        uid={user.uid}
        displayName={profile?.displayName || user.displayName || 'Coordinator'}
        email={user.email || profile?.email || ''}
        accessStatus={profile?.accessStatus || 'PENDING'}
      />
    );
  }

  const navItems: { id: NavView; label: string; icon: typeof LayoutDashboard; count?: number }[] = [
    { id: 'dashboard', label: 'Dashboard & SLA', icon: BarChart3 },
    {
      id: 'pipeline',
      label: 'Claims Pipeline',
      icon: LayoutDashboard,
      ...(canViewClaims ? { count: claims.length } : {}),
    },
    {
      id: 'queries',
      label: 'Active Queries',
      icon: AlertCircle,
      ...(canViewClaims ? { count: metrics.queryCount } : {}),
    },
    {
      id: 'settlement',
      label: 'Dispatch & Settlement',
      icon: Send,
      ...(canViewClaims ? { count: metrics.settlementQueueCount } : {}),
    },
    ...(isAdmin
      ? [
          { id: 'masters' as const, label: 'Master Data', icon: Database, count: masters.length },
          { id: 'blueprint' as const, label: 'Workflow Blueprint', icon: GitBranch },
        ]
      : []),
  ];

  const breadcrumbTitle = selectedClaim
    ? `${selectedClaim.claimNumber} · ${selectedClaim.patientName}`
    : navItems.find((n) => n.id === activeView)?.label || 'Dashboard & SLA';

  async function handleSeedSamples() {
    if (!user?.uid || seeding) return;
    setSeeding(true);
    setActionError(null);
    try {
      await seedSampleClaims(user.uid);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to load sample TPA cases.');
    } finally {
      setSeeding(false);
    }
  }

  return (
    <div className="no-print min-h-screen hs-canvas flex">
      {/* Mobile Sidebar Overlay */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/40 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Left Sidebar (264px) */}
      <aside
        className={`fixed lg:static inset-y-0 left-0 z-50 w-[264px] shrink-0 hs-sidebar border-r flex flex-col justify-between transition-transform duration-150 lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div>
          <div className="min-h-[96px] py-3 px-3 flex items-center justify-between gap-1.5 border-b border-[var(--hs-sidebar-border)]">
            <button
              type="button"
              onClick={() => {
                setSelectedClaimId(null);
                setActiveView('dashboard');
                setMobileMenuOpen(false);
              }}
              className="flex-1 flex items-center justify-center min-w-0 cursor-pointer"
            >
              <BrandLogo variant="compact" inverted={activeTheme.darkSidebar} />
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="lg:hidden p-1.5 text-[var(--hs-sidebar-muted)] hover:text-[var(--hs-sidebar-title)] shrink-0"
              aria-label="Close navigation"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <nav className="p-3 space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = !selectedClaim && activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setSelectedClaimId(null);
                    setActiveView(item.id);
                    setStageFilter('ALL');
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full relative flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--hs-sidebar-active-bg)] text-[var(--hs-sidebar-active-text)] shadow-xs'
                      : 'text-[var(--hs-sidebar-text)] hover:bg-[var(--hs-sidebar-hover)] hover:text-[var(--hs-sidebar-title)]'
                  }`}
                >
                  {active && (
                    <span className="absolute left-0 top-1.5 bottom-1.5 w-1 bg-teal-600 rounded-r" />
                  )}
                  <span className="flex items-center gap-2.5 truncate">
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        active
                          ? 'text-[var(--hs-sidebar-active-text)]'
                          : 'text-[var(--hs-sidebar-muted)]'
                      }`}
                    />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {typeof item.count === 'number' && (
                    <span
                      className={`font-mono text-xs tabular-nums ${
                        active
                          ? 'text-[var(--hs-sidebar-active-text)]'
                          : 'text-[var(--hs-sidebar-muted)]'
                      }`}
                    >
                      {item.count}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="p-4 border-t border-[var(--hs-sidebar-border)] space-y-3">
          <div>
            <div className="text-xs font-semibold text-[var(--hs-sidebar-title)] truncate">
              {profile?.displayName || user.displayName || 'TPA Coordinator'}
            </div>
            <div className="text-[11px] text-[var(--hs-sidebar-muted)] truncate">
              {isAdmin ? 'Administrator (All Hospitals)' : 'Claims Coordinator'}
            </div>
            {!isAdmin && assignedHospital && (
              <div
                className={`text-[11px] font-medium truncate mt-0.5 ${
                  activeTheme.darkSidebar ? 'text-teal-300' : 'text-teal-700'
                }`}
              >
                {assignedHospital}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => signOut(auth)}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-[var(--hs-sidebar-title)] bg-[var(--hs-sidebar-hover)] border border-[var(--hs-sidebar-border)] hover:opacity-90 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Header Contract */}
        <header className="h-16 hs-header border-b px-6 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 rounded-lg"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-500 hidden sm:inline whitespace-nowrap font-medium">
                HEALTHCARE SOLUTIONS
              </span>
              <span className="text-slate-400 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <span className="font-semibold text-slate-900 truncate">
                {breadcrumbTitle}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <ThemeSwitcher themeId={themeId} onChangeTheme={setThemeId} />
            <button
              type="button"
              onClick={() => signOut(auth)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
              title="Sign Out"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
            <button
              type="button"
              onClick={() => setShowNewModal(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              New Patient Claim
            </button>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-6 max-w-[1440px] w-full mx-auto space-y-6">


          {actionError && (
            <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 flex items-center justify-between gap-4 text-xs text-red-800">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span className="break-all">{actionError}</span>
              </div>
              <button
                type="button"
                onClick={() => setActionError(null)}
                className="text-red-700 hover:text-red-900 font-medium cursor-pointer shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}
          {entrySuccessMessage && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 flex items-center justify-between gap-4 text-xs text-emerald-900">
              <span>{entrySuccessMessage}</span>
              <button
                type="button"
                onClick={() => setEntrySuccessMessage(null)}
                className="text-emerald-800 hover:text-emerald-950 font-medium cursor-pointer shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {selectedClaim && canViewClaims ? (
            <ClaimWorkspace
              claim={selectedClaim}
              stageCounts={stageCounts}
              masters={masters}
              currentUserId={user.uid}
              isAdmin={isAdmin}
              canUpdateClaims={canUpdateClaims}
              canDeleteClaims={canDeleteClaims}
              assignedHospital={assignedHospital}
              onBack={() => setSelectedClaimId(null)}
            />
          ) : isAdmin && activeView === 'masters' ? (
            <MasterDataView
              masters={masters}
              userAssignments={userAssignments}
              loading={mastersLoading}
              isAdmin={isAdmin}
              currentUserId={user.uid}
              pendingUsersCount={pendingUsersCount}
              focusUsersTrigger={focusUsersTrigger}
            />
          ) : isAdmin && activeView === 'blueprint' ? (
            <WorkflowBlueprintView
              claims={claims}
              onSelectStageFilter={(filter) => {
                setStageFilter(filter);
                setActiveView('pipeline');
              }}
            />
          ) : !canViewClaims ? (
            <div className="bg-white border border-slate-200 rounded-xl py-16 px-6 text-center max-w-lg mx-auto space-y-4">
              <FileSpreadsheet className="w-8 h-8 text-teal-700 mx-auto" />
              <div className="space-y-1.5">
                <h3 className="text-base font-semibold text-slate-900">
                  Claim Entry Mode Enabled
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Admin has enabled claim entry for your account without claim list viewing access. You can log new patient claims using the button below.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowNewModal(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                New Patient Claim
              </button>
            </div>
          ) : activeView === 'dashboard' ? (
            <DashboardView
              claims={claims}
              assignedHospital={assignedHospital}
              isAdmin={isAdmin}
              onOpenClaim={(claimId) => setSelectedClaimId(claimId)}
              onOpenPipeline={() => setActiveView('pipeline')}
            />
          ) : (
            <>
              {/* 5-Column KPI Row */}
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="text-xs font-medium text-slate-500">
                    Active Claims in Pipeline
                  </div>
                  <div className="mt-2 flex items-baseline justify-between gap-2">
                    <span className="text-2xl font-bold font-mono tabular-nums text-slate-900">
                      {metrics.activeCount}
                    </span>
                    <span className="text-xs font-mono tabular-nums text-slate-600">
                      {formatINR(metrics.activeVolume)}
                    </span>
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="text-xs font-medium text-slate-500">
                    Open TPA Queries
                  </div>
                  <div className="mt-2 flex items-baseline justify-between gap-2">
                    <span className="text-2xl font-bold font-mono tabular-nums text-red-700">
                      {metrics.queryCount}
                    </span>
                    <span className="text-xs text-slate-600">
                      Action & resubmit needed
                    </span>
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="text-xs font-medium text-slate-500">
                    Dispatch & Settlement Pending
                  </div>
                  <div className="mt-2 flex items-baseline justify-between gap-2">
                    <span className="text-2xl font-bold font-mono tabular-nums text-amber-700">
                      {metrics.settlementQueueCount}
                    </span>
                    <span className="text-xs font-mono tabular-nums text-slate-600">
                      {formatINR(metrics.outstandingTotal)} due
                    </span>
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="text-xs font-medium text-slate-500">
                    Withdrawn & Denied Cases
                  </div>
                  <div className="mt-2 flex items-baseline justify-between gap-2">
                    <span className="text-2xl font-bold font-mono tabular-nums text-orange-700">
                      {metrics.withdrawnAndDeniedCount}
                    </span>
                    <span className="text-xs text-slate-600">
                      Closed / Withdrawn
                    </span>
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="text-xs font-medium text-slate-500">
                    Settled & Closed Claims
                  </div>
                  <div className="mt-2 flex items-baseline justify-between gap-2">
                    <span className="text-2xl font-bold font-mono tabular-nums text-emerald-700">
                      {metrics.closedCount}
                    </span>
                    <span className="text-xs font-mono tabular-nums text-emerald-700 font-medium">
                      {formatINR(metrics.settledTotal)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Filter Toolbar & High-Density Table Container */}
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="p-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg">
                      <button
                        type="button"
                        onClick={() => setStageFilter('ALL')}
                        className="px-3 py-1.5 text-xs font-semibold rounded-md bg-white text-slate-900 shadow-xs cursor-pointer whitespace-nowrap"
                      >
                        Claims
                      </button>
                    </div>
                    {stageFilter !== 'ALL' && (
                      <button
                        type="button"
                        onClick={() => setStageFilter('ALL')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-lg hover:bg-teal-100 cursor-pointer"
                      >
                        <span>
                          {stageFilter === 'QUERY'
                            ? 'Filtered: Open Queries'
                            : `Filtered: Stage ${stageFilter}`}
                        </span>
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>

                  <div className="flex-1 flex flex-wrap items-center justify-end gap-2 min-w-0">
                    <div className="flex items-center gap-1.5 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1">
                      <span className="font-medium text-slate-700">DOA Range:</span>
                      <input
                        type="date"
                        value={doaStartDate}
                        onChange={(e) => setDoaStartDate(e.target.value)}
                        className="bg-white px-2 py-0.5 text-xs border border-slate-200 rounded focus:outline-none focus:ring-1 focus:ring-teal-700"
                        title="From Admission Date (DOA)"
                      />
                      <span>to</span>
                      <input
                        type="date"
                        value={doaEndDate}
                        onChange={(e) => setDoaEndDate(e.target.value)}
                        className="bg-white px-2 py-0.5 text-xs border border-slate-200 rounded focus:outline-none focus:ring-1 focus:ring-teal-700"
                        title="To Admission Date (DOA)"
                      />
                      {(doaStartDate || doaEndDate) && (
                        <button
                          type="button"
                          onClick={() => { setDoaStartDate(''); setDoaEndDate(''); }}
                          className="text-slate-400 hover:text-slate-700 p-0.5 ml-0.5 cursor-pointer"
                          title="Clear date filter"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                    <div className="relative flex-1 min-w-[220px] max-w-xl">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        placeholder="Search patient, UHID, TPA, UTR, POD..."
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        className="w-full pl-9 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                      />
                    </div>
                    <ColumnSelectorPopover
                      columnOrder={columnPrefs.order}
                      visibleColumns={columnPrefs.visible}
                      onToggle={handleToggleColumn}
                      onMove={handleMoveColumn}
                      onReset={handleResetColumns}
                    />
                    <button
                      type="button"
                      disabled={filteredClaims.length === 0}
                      onClick={() => exportClaimsCSV(filteredClaims, activeColumns)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Export CSV
                    </button>
                  </div>
                </div>

                {/* Data Grid / Loading / Empty States */}
                {claimsLoading ? (
                  <div className="p-6 space-y-3">
                    {[1, 2, 3, 4].map((n) => (
                      <div
                        key={n}
                        className="h-10 bg-slate-100 rounded-lg animate-pulse"
                      />
                    ))}
                  </div>
                ) : filteredClaims.length === 0 ? (
                  <div className="py-16 px-6 text-center max-w-md mx-auto">
                    <FileSpreadsheet className="w-8 h-8 text-slate-400 mx-auto mb-3" />
                    <h3 className="text-sm font-semibold text-slate-900 mb-1">
                      {claims.length === 0
                        ? 'No patient claims logged yet'
                        : 'No matching claims found'}
                    </h3>
                    <p className="text-xs text-slate-500 leading-relaxed mb-5">
                      {claims.length === 0
                        ? 'Start by logging a new Patient & Claim Entry, or load sample Indian hospital TPA claims across pre-auth, billing, courier dispatch, and settlement stages.'
                        : 'Adjust your search query or stage/date filter to view claims.'}
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-3">
                      <button
                        type="button"
                        onClick={() => setShowNewModal(true)}
                        className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                      >
                        Log First Claim
                      </button>
                      {isAdmin && claims.length === 0 && (
                        <button
                          type="button"
                          disabled={seeding}
                          onClick={handleSeedSamples}
                          className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-60 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                        >
                          {seeding ? 'Loading Sample Cases...' : 'Load Sample TPA Cases'}
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="max-h-[580px] overflow-y-auto overflow-x-auto [&::-webkit-scrollbar]:w-2 [&::-webkit-scrollbar]:h-2 [&::-webkit-scrollbar-track]:bg-slate-100 [&::-webkit-scrollbar-thumb]:bg-slate-300 [&::-webkit-scrollbar-thumb]:rounded-full hover:[&::-webkit-scrollbar-thumb]:bg-slate-400">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-500 shadow-xs">
                          {activeColumns.map((col) => (
                            <th
                              key={col.id}
                              onClick={() => handleHeaderSort(col.id)}
                              className={`py-2.5 px-4 whitespace-nowrap cursor-pointer select-none hover:bg-slate-100 transition-colors group ${
                                col.align === 'right' ? 'text-right' : ''
                              }`}
                            >
                              <div className={`inline-flex items-center gap-1.5 ${col.align === 'right' ? 'justify-end w-full' : ''}`}>
                                <span>{col.label}</span>
                                {sortColumn === col.id ? (
                                  sortDirection === 'asc' ? (
                                    <ArrowUp className="w-3 h-3 text-teal-700 shrink-0" />
                                  ) : (
                                    <ArrowDown className="w-3 h-3 text-teal-700 shrink-0" />
                                  )
                                ) : (
                                  <ArrowUpDown className="w-3 h-3 text-slate-300 opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                                )}
                              </div>
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {filteredClaims.map((c) => (
                          <tr
                            key={c.id}
                            onClick={() => setSelectedClaimId(c.id)}
                            className="hover:bg-slate-50 transition-colors cursor-pointer"
                          >
                            {activeColumns.map((col) => (
                              <td key={col.id} className="py-3 px-4">
                                {col.renderCell(c)}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </main>
      </div>

      {showNewModal && (
        <NewClaimModal
          ownerId={user.uid}
          masters={masters}
          assignedHospital={assignedHospital}
          isAdmin={isAdmin}
          onClose={() => setShowNewModal(false)}
          onCreated={(claimId) => {
            setShowNewModal(false);
            if (canViewClaims) {
              setSelectedClaimId(claimId);
            } else {
              setEntrySuccessMessage('New patient claim entry saved successfully.');
            }
          }}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <PortalShell />
    </ErrorBoundary>
  );
}
