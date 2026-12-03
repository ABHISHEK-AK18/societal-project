import React, { useState } from 'react';
import { Lock, LogIn, LogOut, RotateCcw, ShieldCheck, Sliders } from 'lucide-react';
import type {
  AlgorithmWeights,
  AuditLogEntry,
  EmergencyReport,
  OperativeProfile,
} from '../types/crisis';
import { DEFAULT_ALGORITHM_WEIGHTS } from '../data/seedData';

interface AdminOperativesPanelProps {
  currentOperative: OperativeProfile | null;
  isAdmin: boolean;
  authLoading: boolean;
  authError: string;
  onSignIn: () => void;
  onSignOut: () => void;
  operatives: OperativeProfile[];
  weights: AlgorithmWeights;
  onUpdateWeights: (next: AlgorithmWeights) => void;
  auditLogs: AuditLogEntry[];
  duplicatesRemoved: EmergencyReport[];
}

export const AdminOperativesPanel: React.FC<AdminOperativesPanelProps> = ({
  currentOperative,
  isAdmin,
  authLoading,
  authError,
  onSignIn,
  onSignOut,
  operatives,
  weights,
  onUpdateWeights,
  auditLogs,
  duplicatesRemoved,
}) => {
  const [draftWeights, setDraftWeights] = useState<AlgorithmWeights>(weights);
  const [savedNotice, setSavedNotice] = useState<string>('');

  const handleApplyWeights = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateWeights(draftWeights);
    setSavedNotice('Python clustering and urgency weights updated and applied to live zones.');
  };

  const handleResetWeights = () => {
    setDraftWeights(DEFAULT_ALGORITHM_WEIGHTS);
    onUpdateWeights(DEFAULT_ALGORITHM_WEIGHTS);
    setSavedNotice('Restored default BMSIT&M urgency scoring weights.');
  };

  return (
    <div className="space-y-8">
      {/* Secure Field Operative Authentication */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 text-base font-semibold text-slate-900">
              <ShieldCheck className="w-4 h-4 text-blue-700" aria-hidden="true" />
              Field Operative Authentication &amp; Role Security (Firebase Auth)
            </div>
            <p className="text-xs text-slate-500 max-w-2xl">
              Operatives authenticate via Google Identity (Firebase Auth) with verified email enforcement. Public operational callsigns are separated from private contact PII in Firestore security rules.
            </p>
          </div>

          {currentOperative ? (
            <button
              type="button"
              onClick={onSignOut}
              disabled={authLoading}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium border border-slate-300 text-slate-800 rounded-lg hover:bg-slate-100 whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              Sign Out
            </button>
          ) : (
            <button
              type="button"
              onClick={onSignIn}
              disabled={authLoading}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
              {authLoading ? 'Authenticating...' : 'Sign In with Google'}
            </button>
          )}
        </div>

        {authError && (
          <div role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
            {authError}
          </div>
        )}

        {currentOperative ? (
          <dl className="grid grid-cols-1 sm:grid-cols-4 gap-4 pt-3 border-t border-slate-200 text-xs">
            <div>
              <dt className="text-slate-500">Operative Name</dt>
              <dd className="font-semibold text-slate-900 mt-0.5">{currentOperative.displayName}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Callsign / Unit</dt>
              <dd className="font-mono text-slate-900 mt-0.5">
                {currentOperative.callsign} · {currentOperative.unitName}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Access Role</dt>
              <dd className="font-semibold text-blue-700 mt-0.5 capitalize">
                {isAdmin ? 'Administrator / Lead Coordinator' : currentOperative.role.replace('_', ' ')}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Cloud Persistence</dt>
              <dd className="font-medium text-emerald-700 mt-0.5">
                Firestore Live Sync Enabled
              </dd>
            </div>
          </dl>
        ) : (
          <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5 flex items-center gap-2">
            <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
            <span>
              Currently operating in local demonstration mode. Sign in with Google to synchronize field reports, team dispatches, and coordinator overrides across devices in Firestore.
            </span>
          </div>
        )}

        {operatives.length > 0 && (
          <div className="pt-3 border-t border-slate-200 space-y-2">
            <div className="text-xs font-semibold text-slate-800">
              Registered Field Operatives ({operatives.length})
            </div>
            <div className="divide-y divide-slate-100 text-xs">
              {operatives.map((op) => (
                <div key={op.uid} className="py-2 flex items-center justify-between gap-4">
                  <div>
                    <span className="font-medium text-slate-900">{op.displayName}</span>
                    <span className="text-slate-400 mx-2">·</span>
                    <span className="font-mono text-slate-600">{op.callsign}</span>
                  </div>
                  <div className="text-slate-600 capitalize">
                    {op.unitName} · {op.role.replace('_', ' ')}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Algorithm Transparency & Parameter Configuration */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900 inline-flex items-center gap-2">
              <Sliders className="w-4 h-4 text-slate-500" aria-hidden="true" />
              Transparent Clustering &amp; Urgency Scoring Parameters
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Every automated rule is configurable by coordinators and immediately recalculates via the Python backend
            </p>
          </div>
          <button
            type="button"
            onClick={handleResetWeights}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-100"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            Reset Defaults
          </button>
        </div>

        <form onSubmit={handleApplyWeights} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
            <div>
              <label htmlFor="w-cluster-radius" className="flex justify-between font-medium text-slate-700 mb-1">
                <span>Clustering Radius (eps_km)</span>
                <span className="font-mono tabular-nums">{draftWeights.clusterRadiusKm} km</span>
              </label>
              <input
                id="w-cluster-radius"
                type="range"
                min={0.4}
                max={4.0}
                step={0.1}
                value={draftWeights.clusterRadiusKm}
                onChange={(e) =>
                  setDraftWeights((w) => ({ ...w, clusterRadiusKm: Number(e.target.value) }))
                }
                className="w-full accent-slate-900"
              />
            </div>

            <div>
              <label htmlFor="w-dedup-radius" className="flex justify-between font-medium text-slate-700 mb-1">
                <span>Deduplication Radius</span>
                <span className="font-mono tabular-nums">{draftWeights.dedupRadiusKm} km</span>
              </label>
              <input
                id="w-dedup-radius"
                type="range"
                min={0.1}
                max={1.0}
                step={0.05}
                value={draftWeights.dedupRadiusKm}
                onChange={(e) =>
                  setDraftWeights((w) => ({ ...w, dedupRadiusKm: Number(e.target.value) }))
                }
                className="w-full accent-slate-900"
              />
            </div>

            <div>
              <label htmlFor="w-cat-max" className="flex justify-between font-medium text-slate-700 mb-1">
                <span>Hazard Severity Cap</span>
                <span className="font-mono tabular-nums">{draftWeights.categoryMax} pts</span>
              </label>
              <input
                id="w-cat-max"
                type="range"
                min={20}
                max={55}
                step={1}
                value={draftWeights.categoryMax}
                onChange={(e) =>
                  setDraftWeights((w) => ({ ...w, categoryMax: Number(e.target.value) }))
                }
                className="w-full accent-slate-900"
              />
            </div>

            <div>
              <label htmlFor="w-den-max" className="flex justify-between font-medium text-slate-700 mb-1">
                <span>Report Density Cap</span>
                <span className="font-mono tabular-nums">{draftWeights.densityMax} pts</span>
              </label>
              <input
                id="w-den-max"
                type="range"
                min={10}
                max={40}
                step={1}
                value={draftWeights.densityMax}
                onChange={(e) =>
                  setDraftWeights((w) => ({ ...w, densityMax: Number(e.target.value) }))
                }
                className="w-full accent-slate-900"
              />
            </div>

            <div>
              <label htmlFor="w-elp-max" className="flex justify-between font-medium text-slate-700 mb-1">
                <span>Elapsed Wait Cap</span>
                <span className="font-mono tabular-nums">{draftWeights.elapsedMax} pts</span>
              </label>
              <input
                id="w-elp-max"
                type="range"
                min={5}
                max={35}
                step={1}
                value={draftWeights.elapsedMax}
                onChange={(e) =>
                  setDraftWeights((w) => ({ ...w, elapsedMax: Number(e.target.value) }))
                }
                className="w-full accent-slate-900"
              />
            </div>

            <div>
              <label htmlFor="w-vul-max" className="flex justify-between font-medium text-slate-700 mb-1">
                <span>Trapped &amp; Vulnerable Cap</span>
                <span className="font-mono tabular-nums">{draftWeights.vulnerabilityMax} pts</span>
              </label>
              <input
                id="w-vul-max"
                type="range"
                min={5}
                max={35}
                step={1}
                value={draftWeights.vulnerabilityMax}
                onChange={(e) =>
                  setDraftWeights((w) => ({ ...w, vulnerabilityMax: Number(e.target.value) }))
                }
                className="w-full accent-slate-900"
              />
            </div>
          </div>

          {savedNotice && <p className="text-xs text-emerald-700 font-medium">{savedNotice}</p>}

          <button
            type="submit"
            className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors"
          >
            Apply &amp; Re-Cluster Zones
          </button>
        </form>
      </section>

      {/* Audit Log & Deduplicated Reports Transparency */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Immutable Coordinator Audit Log
            </h2>
            <p className="text-xs text-slate-500">
              Every urgency override, rescue dispatch, and configuration change is permanently logged
            </p>
          </div>
          <div className="divide-y divide-slate-100 border-t border-slate-200 max-h-72 overflow-y-auto">
            {auditLogs.map((log) => (
              <div key={log.id} className="py-2.5 text-xs space-y-0.5">
                <div className="flex items-center justify-between text-slate-500">
                  <span className="font-medium text-slate-900">{log.actorName}</span>
                  <span className="font-mono tabular-nums">
                    {new Date(log.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
                <div className="text-slate-700">{log.summary}</div>
                <div className="text-[11px] font-mono text-slate-400">
                  {log.actionType} · Target {log.targetId}
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Deduplicated Reports Audit ({duplicatesRemoved.length})
            </h2>
            <p className="text-xs text-slate-500">
              Inspect every report suppressed by the Python deduplicator to guarantee transparency
            </p>
          </div>
          {duplicatesRemoved.length === 0 ? (
            <p className="text-xs text-slate-500 py-4">No duplicate reports currently suppressed.</p>
          ) : (
            <div className="divide-y divide-slate-100 border-t border-slate-200 max-h-72 overflow-y-auto">
              {duplicatesRemoved.map((dup) => (
                <div key={dup.id} className="py-2.5 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-semibold text-slate-900">
                      {dup.id} &rarr; merged into {dup.duplicateOf}
                    </span>
                    <span className="uppercase text-slate-500">{dup.channel}</span>
                  </div>
                  <div className="text-slate-700">{dup.dedupReason}</div>
                  <div className="text-slate-500 truncate">{dup.description}</div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Academic Documentation (BMSIT&M CSE 2026-27 Synopsis) */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
        <h2 className="text-base font-semibold text-slate-900">
          Project Documentation — BMSIT&amp;M CSE Societal Project (2026–27)
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs text-slate-600 pt-1">
          <div className="space-y-1">
            <div className="font-semibold text-slate-900">Institution &amp; Domain</div>
            <p>BMS Institute of Technology and Management, Yelahanka, Bengaluru 560119</p>
            <p>Batch No: 18 · Guide: Prof. Belji T</p>
            <p>Domain: Safety, Accessibility and Social Inclusion (SDG 11)</p>
          </div>
          <div className="space-y-1">
            <div className="font-semibold text-slate-900">Student Team</div>
            <p>1TD25CS277 — Shravana A N</p>
            <p>1TE25CS009 — Abhishek A K</p>
            <p>1TE25CS165 — Mourya Reddy T M</p>
            <p>26UG1BYCS483-T — Prajwal N Poojari</p>
          </div>
          <div className="space-y-1">
            <div className="font-semibold text-slate-900">Human-in-the-Loop Architecture</div>
            <p>Frontend: React 19 + TypeScript + PWA Service Worker + IndexedDB Outbox</p>
            <p>Data Processing: Python 3 Clustering, Deduplication, Urgency Scoring &amp; CA Simulation</p>
            <p>Maps &amp; Auth: Google Maps Platform + Maps Grounding + Firebase Auth &amp; Firestore</p>
          </div>
        </div>
      </section>
    </div>
  );
};
