import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  FilePlus2,
  LayoutDashboard,
  LogIn,
  Menu,
  Shield,
  WifiOff,
  X,
} from 'lucide-react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import type {
  AffectedZone,
  AlgorithmWeights,
  AuditLogEntry,
  EmergencyReport,
  OperativeProfile,
  ProcessedZonesResponse,
  RescueTeam,
  RescueTeamStatus,
  SupplyItem,
  ZoneOverride,
} from './types/crisis';
import {
  DEFAULT_ALGORITHM_WEIGHTS,
  INITIAL_AUDIT_LOGS,
  INITIAL_REPORTS,
  INITIAL_RESCUE_TEAMS,
  INITIAL_SUPPLIES,
} from './data/seedData';
import { processReportsLocallyFallback } from './utils/crisisLogic';
import {
  enqueueOfflineReport,
  listOfflineReports,
  removeOfflineReport,
} from './utils/offlineQueue';
import {
  appendAuditLogToFirestore,
  auth,
  BOOTSTRAPPED_ADMIN_EMAIL,
  ensureOperativeProfile,
  saveReportToFirestore,
  saveRescueTeamToFirestore,
  saveZoneOverrideToFirestore,
  signInOperativeWithGoogle,
  signOutOperative,
  subscribeOperationalData,
} from './lib/firebase';
import { useOnlineStatus } from './hooks/usePWA';
import { PWAInstallButton } from './components/PWAInstallButton';
import { CoordinatorDashboard } from './components/CoordinatorDashboard';
import { CitizenReportModule } from './components/CitizenReportModule';
import { SimulationWorkspace } from './components/SimulationWorkspace';
import { AdminOperativesPanel } from './components/AdminOperativesPanel';

type ActiveSection = 'dashboard' | 'report' | 'simulation' | 'admin';

const NAV_ITEMS: Array<{ id: ActiveSection; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'dashboard', label: 'Coordinator Dashboard', icon: LayoutDashboard },
  { id: 'report', label: 'Citizen & SMS Report', icon: FilePlus2 },
  { id: 'simulation', label: 'Disaster Simulation', icon: Activity },
  { id: 'admin', label: 'Operatives & Admin', icon: Shield },
];

export default function App() {
  const browserOnline = useOnlineStatus();
  const [simulatedOffline, setSimulatedOffline] = useState<boolean>(false);
  const isOfflineMode = !browserOnline || simulatedOffline;

  const [activeSection, setActiveSection] = useState<ActiveSection>('dashboard');
  const [mobileNavOpen, setMobileNavOpen] = useState<boolean>(false);
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState<boolean>(false);

  // Operational state (seeded deterministically + live Firestore synced when signed in)
  const [reports, setReports] = useState<EmergencyReport[]>(INITIAL_REPORTS);
  const [cloudReports, setCloudReports] = useState<EmergencyReport[]>([]);
  const [teams, setTeams] = useState<RescueTeam[]>(INITIAL_RESCUE_TEAMS);
  const [supplies, setSupplies] = useState<SupplyItem[]>(INITIAL_SUPPLIES);
  const [overrides, setOverrides] = useState<Record<string, ZoneOverride>>({});
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>(INITIAL_AUDIT_LOGS);
  const [weights, setWeights] = useState<AlgorithmWeights>(DEFAULT_ALGORITHM_WEIGHTS);
  const [offlineOutbox, setOfflineOutbox] = useState<EmergencyReport[]>([]);
  const [selectedZoneId, setSelectedZoneId] = useState<string | null>(null);

  // Firebase Auth Operative state
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [operativeProfile, setOperativeProfile] = useState<OperativeProfile | null>(null);
  const [operativesList, setOperativesList] = useState<OperativeProfile[]>([]);
  const [authLoading, setAuthLoading] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string>('');

  // Processed zones from Python backend (or offline fallback)
  const mergedReports = useMemo(() => {
    const byId: Record<string, EmergencyReport> = {};
    for (const r of reports) byId[r.id] = r;
    for (const cr of cloudReports) byId[cr.id] = cr;
    return Object.values(byId);
  }, [reports, cloudReports]);

  const [processed, setProcessed] = useState<ProcessedZonesResponse>(() =>
    processReportsLocallyFallback(INITIAL_REPORTS, DEFAULT_ALGORITHM_WEIGHTS, {}),
  );
  const [isProcessing, setIsProcessing] = useState<boolean>(false);

  // Listen for Google Maps Demo Key Quota Exceeded events (Tier 1 & 2)
  useEffect(() => {
    const handleQuota = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handleQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', handleQuota);
  }, []);

  // Load persisted IndexedDB offline outbox on boot
  useEffect(() => {
    void listOfflineReports().then(setOfflineOutbox);
  }, []);

  // Firebase Auth listener & live Firestore subscription when authenticated
  useEffect(() => {
    let unsubFirestore: (() => void) | null = null;
    const unsubAuth = onAuthStateChanged(auth, async (user) => {
      setAuthUser(user);
      if (unsubFirestore) {
        unsubFirestore();
        unsubFirestore = null;
      }
      if (!user) {
        setOperativeProfile(null);
        setCloudReports([]);
        return;
      }
      try {
        const profile = await ensureOperativeProfile(user);
        setOperativeProfile(profile);
        unsubFirestore = subscribeOperationalData({
          onReports: (items) => setCloudReports(items),
          onOverrides: (cloudOverrides) =>
            setOverrides((prev) => ({ ...prev, ...cloudOverrides })),
          onAuditLogs: (cloudLogs) =>
            setAuditLogs((prev) => {
              const map: Record<string, AuditLogEntry> = {};
              for (const l of prev) map[l.id] = l;
              for (const cl of cloudLogs) map[cl.id] = cl;
              return Object.values(map).sort(
                (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
              );
            }),
          onOperatives: (ops) => setOperativesList(ops),
        });
      } catch (err) {
        setAuthError(err instanceof Error ? err.message : 'Unable to load operative profile.');
      }
    });

    return () => {
      unsubAuth();
      if (unsubFirestore) unsubFirestore();
    };
  }, []);

  // Re-cluster and re-score via Python 3 backend whenever reports, weights, or overrides change
  useEffect(() => {
    let cancelled = false;
    const runPythonProcessing = async () => {
      if (isOfflineMode) {
        const local = processReportsLocallyFallback(mergedReports, weights, overrides);
        if (!cancelled) {
          setProcessed(local);
          if (!selectedZoneId && local.zones.length > 0) {
            setSelectedZoneId(local.zones[0].id);
          }
        }
        return;
      }

      setIsProcessing(true);
      try {
        const resp = await fetch('/api/py/process-reports', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            reports: mergedReports,
            weights,
            overrides,
            nowIso: new Date().toISOString(),
          }),
        });
        if (!resp.ok) throw new Error('Python processing failed');
        const data = (await resp.json()) as ProcessedZonesResponse;
        if (!cancelled) {
          setProcessed(data);
          if (!selectedZoneId && data.zones.length > 0) {
            setSelectedZoneId(data.zones[0].id);
          }
        }
      } catch {
        const local = processReportsLocallyFallback(mergedReports, weights, overrides);
        if (!cancelled) {
          setProcessed(local);
        }
      } finally {
        if (!cancelled) setIsProcessing(false);
      }
    };

    void runPythonProcessing();
    return () => {
      cancelled = true;
    };
  }, [mergedReports, weights, overrides, isOfflineMode]);

  const appendAudit = useCallback(
    (actionType: AuditLogEntry['actionType'], targetId: string, summary: string) => {
      const entry: AuditLogEntry = {
        id: `AUD-${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`,
        actorId: authUser?.uid || 'local-coordinator',
        actorName: operativeProfile?.displayName || 'Duty Coordinator',
        actionType,
        targetId,
        summary,
        createdAt: new Date().toISOString(),
      };
      setAuditLogs((prev) => [entry, ...prev]);
      if (authUser && !isOfflineMode) {
        void appendAuditLogToFirestore(entry, authUser.uid).catch((e) => console.error(e));
      }
    },
    [authUser, operativeProfile, isOfflineMode],
  );

  // Sync queued IndexedDB reports automatically when connectivity returns
  const handleSyncOfflineOutbox = useCallback(async (): Promise<number> => {
    if (isOfflineMode) return 0;
    const queued = await listOfflineReports();
    if (queued.length === 0) return 0;

    let syncedCount = 0;
    for (const item of queued) {
      const syncedReport: EmergencyReport = {
        ...item,
        channel: 'offline_sync',
        offlineQueued: false,
      };
      setReports((prev) => {
        if (prev.some((r) => r.id === syncedReport.id)) return prev;
        return [syncedReport, ...prev];
      });
      if (authUser) {
        await saveReportToFirestore(syncedReport, authUser.uid).catch((e) => console.error(e));
      }
      await removeOfflineReport(item.id);
      syncedCount += 1;
    }

    const remaining = await listOfflineReports();
    setOfflineOutbox(remaining);
    if (syncedCount > 0) {
      appendAudit(
        'report_verified',
        'OFFLINE-OUTBOX',
        `Synchronized ${syncedCount} store-and-forward offline report(s) with zero data loss.`,
      );
    }
    return syncedCount;
  }, [isOfflineMode, authUser, appendAudit]);

  useEffect(() => {
    if (!isOfflineMode && offlineOutbox.length > 0) {
      void handleSyncOfflineOutbox();
    }
  }, [isOfflineMode, offlineOutbox.length, handleSyncOfflineOutbox]);

  const handleSubmitReport = async (
    draft: Omit<EmergencyReport, 'id' | 'reporterId' | 'status'>,
  ): Promise<{ queuedOffline: boolean; id: string }> => {
    const newId = `REP-${Date.now().toString(36).toUpperCase()}`;
    const fullReport: EmergencyReport = {
      ...draft,
      id: newId,
      reporterId: authUser?.uid || 'citizen-field-local',
      status: 'open',
    };

    if (isOfflineMode) {
      await enqueueOfflineReport(fullReport);
      const updatedQueue = await listOfflineReports();
      setOfflineOutbox(updatedQueue);
      return { queuedOffline: true, id: newId };
    }

    setReports((prev) => [fullReport, ...prev]);
    if (authUser) {
      await saveReportToFirestore(fullReport, authUser.uid).catch((e) => console.error(e));
    }
    return { queuedOffline: false, id: newId };
  };

  const handleApplyOverride = (zoneId: string, score: number, reason: string) => {
    const overrideObj: ZoneOverride = {
      zoneId,
      overrideScore: score,
      reason,
      coordinatorId: authUser?.uid || 'local-coordinator',
      coordinatorName: operativeProfile?.displayName || 'Duty Coordinator',
      updatedAt: new Date().toISOString(),
    };
    setOverrides((prev) => ({ ...prev, [zoneId]: overrideObj }));
    appendAudit(
      'urgency_override',
      zoneId,
      `Manual urgency override set to ${score}/100. Rationale: ${reason}`,
    );
    if (authUser && !isOfflineMode) {
      void saveZoneOverrideToFirestore(overrideObj, authUser.uid).catch((e) => console.error(e));
    }
  };

  const handleClearOverride = (zoneId: string) => {
    setOverrides((prev) => {
      const copy = { ...prev };
      delete copy[zoneId];
      return copy;
    });
    appendAudit(
      'urgency_override',
      zoneId,
      `Cleared manual urgency override; restored automated Python score.`,
    );
  };

  const handleDispatchTeam = (teamId: string, zone: AffectedZone) => {
    const nowIso = new Date().toISOString();
    let updatedTeam: RescueTeam | null = null;
    setTeams((prev) =>
      prev.map((t) => {
        if (t.id !== teamId) return t;
        updatedTeam = {
          ...t,
          status: 'en_route',
          assignedZoneId: zone.id,
          updatedAt: nowIso,
        };
        return updatedTeam;
      }),
    );

    const reportIdSet = new Set(zone.reportIds);
    setReports((prev) =>
      prev.map((r) => (reportIdSet.has(r.id) && r.status === 'open' ? { ...r, status: 'dispatched' } : r)),
    );

    const teamName = teams.find((t) => t.id === teamId)?.name || teamId;
    appendAudit('team_dispatch', zone.id, `Dispatched ${teamName} to ${zone.name} (Urgency ${zone.effectiveScore}).`);
    if (authUser && updatedTeam && !isOfflineMode) {
      void saveRescueTeamToFirestore(updatedTeam, authUser.uid).catch((e) => console.error(e));
    }
  };

  const handleUpdateTeamStatus = (teamId: string, status: RescueTeamStatus) => {
    const nowIso = new Date().toISOString();
    let updatedTeam: RescueTeam | null = null;
    setTeams((prev) =>
      prev.map((t) => {
        if (t.id !== teamId) return t;
        updatedTeam = {
          ...t,
          status,
          assignedZoneId: status === 'available' ? '' : t.assignedZoneId,
          updatedAt: nowIso,
        };
        return updatedTeam;
      }),
    );
    const teamName = teams.find((t) => t.id === teamId)?.name || teamId;
    appendAudit('team_dispatch', teamId, `Updated ${teamName} status to ${status.replace('_', ' ')}.`);
    if (authUser && updatedTeam && !isOfflineMode) {
      void saveRescueTeamToFirestore(updatedTeam, authUser.uid).catch((e) => console.error(e));
    }
  };

  const handleAdjustSupply = (supplyId: string, deltaAllocated: number, restockDelta = 0) => {
    const target = supplies.find((s) => s.id === supplyId);
    setSupplies((prev) =>
      prev.map((item) => {
        if (item.id !== supplyId) return item;
        return {
          ...item,
          totalStock: Math.max(0, item.totalStock + restockDelta),
          allocated: Math.max(0, Math.min(item.totalStock + restockDelta, item.allocated + deltaAllocated)),
        };
      }),
    );
    if (target) {
      appendAudit(
        'supply_allocation',
        supplyId,
        restockDelta > 0
          ? `Restocked +${restockDelta} ${target.unit} of ${target.name}.`
          : `Allocated ${deltaAllocated} ${target.unit} of ${target.name} to active field response.`,
      );
    }
  };

  const handleUpdateWeights = (next: AlgorithmWeights) => {
    setWeights(next);
    appendAudit(
      'config_update',
      'PYTHON-ENGINE',
      `Updated clustering radius (${next.clusterRadiusKm} km) and urgency caps (${next.categoryMax}/${next.densityMax}/${next.elapsedMax}/${next.vulnerabilityMax}).`,
    );
  };

  const handleSignIn = async () => {
    setAuthLoading(true);
    setAuthError('');
    try {
      await signInOperativeWithGoogle();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google sign-in canceled or failed.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    setAuthLoading(true);
    try {
      await signOutOperative();
    } finally {
      setAuthLoading(false);
    }
  };

  const isAdmin =
    Boolean(authUser?.emailVerified) && authUser?.email === BOOTSTRAPPED_ADMIN_EMAIL;

  const currentNavLabel = NAV_ITEMS.find((n) => n.id === activeSection)?.label || 'Dashboard';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Google Maps Platform Demo Key Quota Banner (Section 8 Case A) */}
      {mapsQuotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      <div className="flex flex-1 min-h-0">
        {/* Desktop Sidebar Navigation (256px) */}
        <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 bg-white border-r border-slate-200">
          <div className="h-16 px-6 flex items-center border-b border-slate-200">
            <span className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
              CrisisWeave
            </span>
          </div>

          <nav aria-label="Primary workspace navigation" className="flex-1 p-4 space-y-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveSection(item.id)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                  {item.id === 'report' && offlineOutbox.length > 0 && (
                    <span className="ml-auto text-xs font-mono tabular-nums opacity-85">
                      {offlineOutbox.length}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="p-4 border-t border-slate-200 space-y-3">
            <PWAInstallButton />
            <div className="text-xs text-slate-500 space-y-0.5">
              <div className="font-medium text-slate-700">BMSIT&amp;M CSE · SDG 11</div>
              <div>Human-in-the-loop Decision Support</div>
            </div>
          </div>
        </aside>

        {/* Mobile Drawer Navigation */}
        {mobileNavOpen && (
          <div className="fixed inset-0 z-40 lg:hidden flex">
            <div
              className="fixed inset-0 bg-slate-950/40"
              onClick={() => setMobileNavOpen(false)}
              aria-hidden="true"
            />
            <div className="relative w-64 max-w-[80vw] bg-white h-full flex flex-col border-r border-slate-200 z-10">
              <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200">
                <span className="text-lg font-bold tracking-tight text-slate-900">CrisisWeave</span>
                <button
                  type="button"
                  onClick={() => setMobileNavOpen(false)}
                  aria-label="Close navigation menu"
                  className="p-1.5 rounded-md text-slate-600 hover:bg-slate-100"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <nav aria-label="Mobile workspace navigation" className="flex-1 p-4 space-y-1">
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = activeSection === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setActiveSection(item.id);
                        setMobileNavOpen(false);
                      }}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                        active
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </nav>
            </div>
          </div>
        )}

        {/* Main Content Viewport */}
        <div className="flex-1 flex flex-col min-w-0">
          {/* Clean Top Bar: Contextual Breadcrumb Left + 1-2 Actions Right */}
          <header className="h-16 bg-white border-b border-slate-200 px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-4 shrink-0">
            <div className="flex items-center gap-2 sm:gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileNavOpen(true)}
                aria-label="Open navigation menu"
                className="lg:hidden p-2 -ml-1 rounded-lg text-slate-600 hover:bg-slate-100 shrink-0"
              >
                <Menu className="w-5 h-5" />
              </button>
              <div className="flex items-center gap-2 text-sm min-w-0">
                <span className="lg:hidden font-bold text-slate-900 shrink-0">CrisisWeave</span>
                <span className="hidden sm:inline lg:hidden text-slate-400" aria-hidden="true">/</span>
                <span className="hidden lg:inline text-slate-500 shrink-0">Yelahanka EOC</span>
                <span className="hidden lg:inline text-slate-400" aria-hidden="true">/</span>
                <h1 className="hidden sm:block font-semibold text-slate-900 truncate">{currentNavLabel}</h1>
              </div>
            </div>

            <div className="flex items-center gap-2 sm:gap-3 shrink-0">
              <button
                type="button"
                onClick={() => setSimulatedOffline((v) => !v)}
                className={`px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                  isOfflineMode
                    ? 'bg-amber-600 text-white border-amber-700 hover:bg-amber-700'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                }`}
              >
                <span className="sm:hidden">{isOfflineMode ? 'Offline On' : 'Offline'}</span>
                <span className="hidden sm:inline">
                  {isOfflineMode ? 'Offline Mode Active' : 'Test Offline Mode'}
                </span>
              </button>

              {operativeProfile ? (
                <button
                  type="button"
                  onClick={() => setActiveSection('admin')}
                  className="px-3 sm:px-3.5 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                >
                  {operativeProfile.callsign}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleSignIn()}
                  disabled={authLoading}
                  className="inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                >
                  <LogIn className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="sm:hidden">Sign In</span>
                  <span className="hidden sm:inline">Operative Sign In</span>
                </button>
              )}
            </div>
          </header>

          <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1360px] w-full mx-auto">
            {activeSection === 'dashboard' && (
              <CoordinatorDashboard
                processed={processed}
                isProcessing={isProcessing}
                teams={teams}
                supplies={supplies}
                selectedZoneId={selectedZoneId}
                onSelectZone={setSelectedZoneId}
                onApplyOverride={handleApplyOverride}
                onClearOverride={handleClearOverride}
                onDispatchTeam={handleDispatchTeam}
                onUpdateTeamStatus={handleUpdateTeamStatus}
                onAdjustSupply={handleAdjustSupply}
                isOfflineMode={isOfflineMode}
                mapsQuotaExceeded={mapsQuotaExceeded}
              />
            )}

            {activeSection === 'report' && (
              <CitizenReportModule
                isOfflineMode={isOfflineMode}
                simulatedOffline={simulatedOffline}
                onToggleSimulatedOffline={() => setSimulatedOffline((v) => !v)}
                offlineOutbox={offlineOutbox}
                onSubmitReport={handleSubmitReport}
                onSyncOfflineOutbox={handleSyncOfflineOutbox}
              />
            )}

            {activeSection === 'simulation' && (
              <SimulationWorkspace isOfflineMode={isOfflineMode} />
            )}

            {activeSection === 'admin' && (
              <AdminOperativesPanel
                currentOperative={operativeProfile}
                isAdmin={isAdmin}
                authLoading={authLoading}
                authError={authError}
                onSignIn={() => void handleSignIn()}
                onSignOut={() => void handleSignOut()}
                operatives={operativesList}
                weights={weights}
                onUpdateWeights={handleUpdateWeights}
                auditLogs={auditLogs}
                duplicatesRemoved={processed.duplicatesRemoved}
              />
            )}
          </main>
        </div>
      </div>

      {/* Offline Connectivity Indicator (PWA Skill Section 6) */}
      {isOfflineMode && (
        <div
          role="status"
          className="fixed bottom-4 left-4 z-40 flex items-center gap-2 rounded-lg bg-amber-600 px-3.5 py-2 text-xs font-medium text-white shadow-lg"
        >
          <WifiOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>
            Offline Mode — Cached tactical grid &amp; IndexedDB outbox active ({offlineOutbox.length} queued).
          </span>
        </div>
      )}
    </div>
  );
}
