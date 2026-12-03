import React, { useEffect, useState } from 'react';
import {
  ExternalLink,
  MapPin,
  Search,
  Send,
  ShieldAlert,
  SlidersHorizontal,
  Truck,
} from 'lucide-react';
import type {
  AffectedZone,
  EmergencyReport,
  MapsGroundingResult,
  ProcessedZonesResponse,
  RescueTeam,
  RescueTeamStatus,
  SupplyItem,
} from '../types/crisis';
import {
  estimateEtaMinutes,
  haversineKm,
  isSafeHttpUrl,
  validateZoneOverride,
} from '../utils/crisisLogic';
import { RescueOperationsMap } from './RescueOperationsMap';

interface CoordinatorDashboardProps {
  processed: ProcessedZonesResponse;
  isProcessing: boolean;
  teams: RescueTeam[];
  supplies: SupplyItem[];
  selectedZoneId: string | null;
  onSelectZone: (zoneId: string) => void;
  onApplyOverride: (zoneId: string, score: number, reason: string) => void;
  onClearOverride: (zoneId: string) => void;
  onDispatchTeam: (teamId: string, zone: AffectedZone) => void;
  onUpdateTeamStatus: (teamId: string, status: RescueTeamStatus) => void;
  onAdjustSupply: (supplyId: string, deltaAllocated: number, restockDelta?: number) => void;
  isOfflineMode: boolean;
  mapsQuotaExceeded: boolean;
}

const PRIORITY_TEXT_CLASS: Record<AffectedZone['priorityBand'], string> = {
  Critical: 'text-red-700 font-semibold',
  High: 'text-amber-700 font-semibold',
  Moderate: 'text-blue-700 font-semibold',
  Low: 'text-slate-600 font-medium',
};

const UNIT_LABELS: Record<RescueTeam['unitType'], string> = {
  boat_rescue: 'Boat Rescue',
  fire_tender: 'Fire Tender',
  medical_ambulance: 'Medical ALS',
  urban_sar: 'Urban SAR',
  relief_logistics: 'Relief Logistics',
};

export const CoordinatorDashboard: React.FC<CoordinatorDashboardProps> = ({
  processed,
  isProcessing,
  teams,
  supplies,
  selectedZoneId,
  onSelectZone,
  onApplyOverride,
  onClearOverride,
  onDispatchTeam,
  onUpdateTeamStatus,
  onAdjustSupply,
  isOfflineMode,
  mapsQuotaExceeded,
}) => {
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [overrideScoreInput, setOverrideScoreInput] = useState<string>('85');
  const [overrideReasonInput, setOverrideReasonInput] = useState<string>('');
  const [overrideError, setOverrideError] = useState<string>('');
  const [overrideSuccess, setOverrideSuccess] = useState<string>('');

  // Google Maps Grounding state (Gemini 4 Hydrogen + googleMaps tool)
  const [groundingQuery, setGroundingQuery] = useState<string>('');
  const [groundingResult, setGroundingResult] = useState<MapsGroundingResult | null>(null);
  const [groundingLoading, setGroundingLoading] = useState<boolean>(false);
  const [groundingError, setGroundingError] = useState<string>('');
  const [groundingFallbackLinks, setGroundingFallbackLinks] = useState<
    Array<{ title: string; uri: string }>
  >([]);

  const filteredZones = processed.zones.filter((z) =>
    categoryFilter === 'all' ? true : z.category === categoryFilter,
  );

  const selectedZone =
    processed.zones.find((z) => z.id === selectedZoneId) ||
    filteredZones[0] ||
    processed.zones[0] ||
    null;

  useEffect(() => {
    if (selectedZone) {
      setOverrideScoreInput(String(Math.round(selectedZone.effectiveScore)));
      setOverrideReasonInput(selectedZone.overrideReason || '');
      setOverrideError('');
      setOverrideSuccess('');
    }
  }, [selectedZone?.id, selectedZone?.effectiveScore, selectedZone?.overrideReason]);

  const handleOverrideSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedZone) return;
    const numericScore = Number(overrideScoreInput);
    const check = validateZoneOverride(numericScore, overrideReasonInput);
    if (!check.valid) {
      setOverrideError(check.error || 'Invalid override parameters.');
      setOverrideSuccess('');
      return;
    }
    setOverrideError('');
    onApplyOverride(selectedZone.id, numericScore, overrideReasonInput.trim());
    setOverrideSuccess(`Manual priority set to ${numericScore}/100 and logged.`);
  };

  const runMapsGroundingLookup = async (customQuery?: string) => {
    if (!selectedZone) return;
    if (isOfflineMode) {
      setGroundingError('Google Maps Grounding requires an active network connection.');
      return;
    }
    setGroundingLoading(true);
    setGroundingError('');
    setGroundingFallbackLinks([]);
    try {
      const resp = await fetch('/api/maps-grounding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: customQuery ?? groundingQuery,
          lat: selectedZone.centroid.lat,
          lng: selectedZone.centroid.lng,
          zoneName: selectedZone.name,
          category: selectedZone.category,
        }),
      });
      const data = (await resp.json()) as MapsGroundingResult & {
        error?: string;
        directMapsLinks?: Array<{ title: string; uri: string }>;
      };
      if (!resp.ok) {
        setGroundingError(data.error || 'Unable to fetch Google Maps grounded facilities.');
        if (Array.isArray(data.directMapsLinks)) {
          setGroundingFallbackLinks(data.directMapsLinks);
        }
      } else {
        setGroundingResult(data);
        setGroundingFallbackLinks([]);
      }
    } catch (err) {
      setGroundingError(err instanceof Error ? err.message : 'Network error querying Google Maps Grounding.');
    } finally {
      setGroundingLoading(false);
    }
  };

  const availableTeamsCount = teams.filter((t) => t.status === 'available').length;
  const activeDispatchedCount = teams.filter((t) => t.status === 'en_route' || t.status === 'on_scene').length;

  return (
    <div className="space-y-8">
      {/* 4-Column Full-Width KPI Strip */}
      <section aria-label="Operational summary metrics" className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">Affected Zones Ranked</div>
          <div className="mt-1.5 flex items-baseline justify-between">
            <span className="text-2xl font-bold text-slate-900 tabular-nums">
              {processed.summary.zoneCount}
            </span>
            <span className="text-xs text-red-700 font-medium tabular-nums">
              {processed.summary.criticalZones} Critical
            </span>
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {isProcessing ? 'Re-clustering via Python...' : processed.summary.engine}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">Affected &amp; Trapped</div>
          <div className="mt-1.5 flex items-baseline justify-between">
            <span className="text-2xl font-bold text-slate-900 tabular-nums">
              {processed.summary.totalAffected}
            </span>
            <span className="text-xs text-red-700 font-semibold tabular-nums">
              {processed.summary.totalTrapped} Trapped
            </span>
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Includes vulnerable priority flags
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">Rescue Units Tracked</div>
          <div className="mt-1.5 flex items-baseline justify-between">
            <span className="text-2xl font-bold text-slate-900 tabular-nums">
              {availableTeamsCount} / {teams.length}
            </span>
            <span className="text-xs text-blue-700 font-medium tabular-nums">
              {activeDispatchedCount} Active
            </span>
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Ready for immediate dispatch
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">Duplicates Filtered</div>
          <div className="mt-1.5 flex items-baseline justify-between">
            <span className="text-2xl font-bold text-slate-900 tabular-nums">
              {processed.summary.duplicateCount}
            </span>
            <span className="text-xs text-emerald-700 font-medium tabular-nums">
              {processed.summary.uniqueCount} Unique
            </span>
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            From {processed.summary.totalIncoming} incoming Web &amp; SMS alerts
          </div>
        </div>
      </section>

      {/* Main Operational Split: Map + Grounding (Left) | Urgency Queue + Explainable Override (Right) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-7 space-y-6">
          <section className="bg-white border border-slate-200 rounded-xl p-5">
            <RescueOperationsMap
              zones={processed.zones}
              teams={teams}
              selectedZoneId={selectedZone?.id ?? null}
              onSelectZone={onSelectZone}
              isOfflineMode={isOfflineMode}
              mapsQuotaExceeded={mapsQuotaExceeded}
            />
          </section>

          {/* Google Maps Grounding Panel (Gemini 4 Hydrogen + googleMaps tool) */}
          <section
            aria-label="Google Maps Grounding nearby relief facilities"
            className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Nearby Hospitals, Shelters &amp; Fire Stations (Google Maps Grounding)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Retrieves live verified emergency infrastructure around{' '}
                  <span className="font-medium text-slate-700">
                    {selectedZone ? selectedZone.name : 'selected zone'}
                  </span>{' '}
                  via Google Maps data.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void runMapsGroundingLookup()}
                disabled={groundingLoading || !selectedZone || isOfflineMode}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                {groundingLoading ? 'Querying Maps...' : 'Find Nearby Relief Hubs'}
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runMapsGroundingLookup(groundingQuery);
              }}
              className="flex gap-2"
            >
              <label htmlFor="maps-grounding-query" className="sr-only">
                Custom Google Maps grounding query
              </label>
              <input
                id="maps-grounding-query"
                type="text"
                value={groundingQuery}
                onChange={(e) => setGroundingQuery(e.target.value)}
                placeholder="Ask e.g. 'Nearest 24/7 trauma hospitals and fire stations with ambulance access'"
                className="flex-1 min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <button
                type="submit"
                disabled={groundingLoading || !selectedZone || isOfflineMode}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium border border-slate-300 bg-slate-50 text-slate-800 rounded-lg hover:bg-slate-100 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                <Search className="w-3.5 h-3.5" aria-hidden="true" />
                Search
              </button>
            </form>

            {groundingError && (
              <div role="alert" className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3.5 py-2.5 space-y-2">
                <p className="leading-relaxed">{groundingError}</p>
                {groundingFallbackLinks.length > 0 && (
                  <ul className="space-y-1 pt-1 border-t border-amber-200/80">
                    {groundingFallbackLinks.map((link, idx) =>
                      isSafeHttpUrl(link.uri) ? (
                        <li key={`${link.uri}-${idx}`}>
                          <a
                            href={link.uri}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 font-medium text-blue-700 hover:underline"
                          >
                            {link.title}
                            <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                          </a>
                        </li>
                      ) : null,
                    )}
                  </ul>
                )}
              </div>
            )}

            {groundingResult && (
              <div className="space-y-3 pt-2 border-t border-slate-200">
                <div className="text-sm text-slate-700 whitespace-pre-line leading-relaxed max-h-56 overflow-y-auto pr-1">
                  {groundingResult.summary}
                </div>
                {groundingResult.places.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-slate-700">
                      Verified Google Maps Sources ({groundingResult.places.length})
                    </div>
                    <ul className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                      {groundingResult.places.map((place, idx) =>
                        isSafeHttpUrl(place.uri) ? (
                          <li key={`${place.uri}-${idx}`} className="px-3 py-2 flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <a
                                href={place.uri}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-xs font-semibold text-blue-700 hover:underline inline-flex items-center gap-1"
                              >
                                {place.title}
                                <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                              </a>
                              {place.snippets[0] && (
                                <p className="text-xs text-slate-500 mt-0.5 line-clamp-2">
                                  {place.snippets[0]}
                                </p>
                              )}
                            </div>
                            <span className="text-[11px] font-mono text-slate-400 shrink-0">
                              Google Maps
                            </span>
                          </li>
                        ) : null,
                      )}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>

        {/* Right Column: Ranked Zones + Explainable Urgency & Override */}
        <div className="xl:col-span-5 space-y-6">
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-slate-900">
                Prioritized Affected Zones
              </h2>
              <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
                {[
                  { key: 'all', label: 'All' },
                  { key: 'flood', label: 'Flood' },
                  { key: 'fire', label: 'Fire' },
                  { key: 'medical', label: 'Medical' },
                ].map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setCategoryFilter(tab.key)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      categoryFilter === tab.key
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {filteredZones.length === 0 ? (
              <p className="text-sm text-slate-500 py-6 text-center">
                No affected zones match the selected filter.
              </p>
            ) : (
              <div className="divide-y divide-slate-200 border-t border-b border-slate-200">
                {filteredZones.map((zone) => {
                  const isSelected = selectedZone?.id === zone.id;
                  return (
                    <button
                      key={zone.id}
                      type="button"
                      onClick={() => onSelectZone(zone.id)}
                      className={`w-full text-left py-3 px-3 transition-colors flex items-start justify-between gap-3 ${
                        isSelected ? 'bg-slate-100' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 text-xs text-slate-500">
                          <span className="font-mono font-semibold text-slate-900">
                            #{zone.rank}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className={PRIORITY_TEXT_CLASS[zone.priorityBand]}>
                            {zone.priorityBand}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="capitalize">{zone.category.replace('_', ' ')}</span>
                          {zone.isOverridden && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-blue-700 font-medium">Overridden</span>
                            </>
                          )}
                        </div>
                        <div className="text-sm font-semibold text-slate-900 truncate">
                          {zone.name}
                        </div>
                        <div className="text-xs text-slate-600 tabular-nums">
                          {zone.reportCount} reports ({zone.duplicateCount} dup) ·{' '}
                          {zone.breakdown.totalAffected} affected ·{' '}
                          {zone.breakdown.totalTrapped} trapped
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-lg font-bold font-mono text-slate-900 tabular-nums">
                          {zone.effectiveScore}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {zone.isOverridden ? `Auto ${zone.autoScore}` : 'Auto score'}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* Explainable Urgency Breakdown + Human Override + Dispatch */}
          {selectedZone && (
            <section
              aria-label="Explainable urgency scoring and coordinator override"
              className="bg-white border border-slate-200 rounded-xl p-5 space-y-5"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs text-slate-500">
                    Explainable Decision Audit · {selectedZone.id}
                  </div>
                  <h3 className="text-base font-semibold text-slate-900 mt-0.5">
                    {selectedZone.name}
                  </h3>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-xl font-bold font-mono text-slate-900 tabular-nums">
                    {selectedZone.effectiveScore} / 100
                  </div>
                  <div className={`text-xs ${PRIORITY_TEXT_CLASS[selectedZone.priorityBand]}`}>
                    {selectedZone.priorityBand} Priority
                  </div>
                </div>
              </div>

              <p className="text-xs text-slate-700 leading-relaxed bg-slate-50 border border-slate-200 rounded-lg p-3">
                {selectedZone.explanation}
              </p>

              {/* Transparent Score Factor Bars */}
              <div className="space-y-2.5">
                {[
                  {
                    label: 'Hazard Category & Peak Severity',
                    val: selectedZone.breakdown.categoryScore,
                    max: selectedZone.breakdown.categoryMax,
                  },
                  {
                    label: 'Report Density & Affected Scale',
                    val: selectedZone.breakdown.densityScore,
                    max: selectedZone.breakdown.densityMax,
                  },
                  {
                    label: `Elapsed Wait Time (${selectedZone.breakdown.elapsedMinutes} min)`,
                    val: selectedZone.breakdown.elapsedScore,
                    max: selectedZone.breakdown.elapsedMax,
                  },
                  {
                    label: `Trapped (${selectedZone.breakdown.totalTrapped}) & Vulnerable Inclusion`,
                    val: selectedZone.breakdown.vulnerabilityScore,
                    max: selectedZone.breakdown.vulnerabilityMax,
                  },
                ].map((factor) => {
                  const pct = Math.min(100, Math.round((factor.val / Math.max(1, factor.max)) * 100));
                  return (
                    <div key={factor.label} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-700">{factor.label}</span>
                        <span className="font-mono text-slate-900 tabular-nums">
                          {factor.val} / {factor.max}
                        </span>
                      </div>
                      <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-slate-800 rounded-full transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Human Coordinator Override Form */}
              <form onSubmit={handleOverrideSubmit} className="pt-4 border-t border-slate-200 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                    <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                    Coordinator Manual Override
                  </div>
                  {selectedZone.isOverridden && (
                    <button
                      type="button"
                      onClick={() => onClearOverride(selectedZone.id)}
                      className="text-xs font-medium text-blue-700 hover:underline"
                    >
                      Restore Auto ({selectedZone.autoScore})
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label htmlFor="override-score" className="block text-xs font-medium text-slate-600 mb-1">
                      Override Score (0–100)
                    </label>
                    <input
                      id="override-score"
                      type="number"
                      min={0}
                      max={100}
                      value={overrideScoreInput}
                      onChange={(e) => setOverrideScoreInput(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="override-reason" className="block text-xs font-medium text-slate-600 mb-1">
                      Auditable Coordinator Rationale
                    </label>
                    <input
                      id="override-reason"
                      type="text"
                      value={overrideReasonInput}
                      onChange={(e) => setOverrideReasonInput(e.target.value)}
                      placeholder="e.g. Field radio confirms rising water near dialysis clinic"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                </div>

                {overrideError && (
                  <p role="alert" className="text-xs text-red-700">
                    {overrideError}
                  </p>
                )}
                {overrideSuccess && (
                  <p className="text-xs text-emerald-700 font-medium">{overrideSuccess}</p>
                )}

                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors"
                >
                  <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                  Apply Coordinator Override
                </button>
              </form>

              {/* Quick Team Assignment */}
              <div className="pt-4 border-t border-slate-200 space-y-2.5">
                <div className="text-xs font-semibold text-slate-900">
                  Assign Nearest Rescue Team to {selectedZone.name}
                </div>
                <div className="space-y-2">
                  {[...teams]
                    .map((t) => {
                      const dist = haversineKm(
                        t.lat,
                        t.lng,
                        selectedZone.centroid.lat,
                        selectedZone.centroid.lng,
                      );
                      const eta = estimateEtaMinutes(dist, t.unitType);
                      return { team: t, dist, eta };
                    })
                    .sort((a, b) => a.eta - b.eta)
                    .slice(0, 3)
                    .map(({ team, dist, eta }) => {
                      const alreadyAssigned = team.assignedZoneId === selectedZone.id;
                      return (
                        <div
                          key={team.id}
                          className="flex items-center justify-between gap-2 text-xs py-1.5 border-b border-slate-100 last:border-b-0"
                        >
                          <div className="min-w-0">
                            <div className="font-medium text-slate-900 truncate">{team.name}</div>
                            <div className="text-slate-500 tabular-nums">
                              {UNIT_LABELS[team.unitType]} · {dist.toFixed(1)} km · ETA ~{eta} min ·{' '}
                              <span className="capitalize">{team.status.replace('_', ' ')}</span>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => onDispatchTeam(team.id, selectedZone)}
                            disabled={alreadyAssigned}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 bg-white text-slate-800 hover:bg-slate-100 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                          >
                            <Send className="w-3 h-3" aria-hidden="true" />
                            {alreadyAssigned ? 'Assigned' : 'Dispatch'}
                          </button>
                        </div>
                      );
                    })}
                </div>
              </div>
            </section>
          )}
        </div>
      </div>

      {/* Bottom Resource Tracking Tables: Rescue Teams + Supplies */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Rescue Units &amp; Deployment Status</h2>
              <p className="text-xs text-slate-500">Live unit coordinates, staffing, and active zone assignments</p>
            </div>
            <Truck className="w-4 h-4 text-slate-400" aria-hidden="true" />
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-3 font-medium">Unit</th>
                  <th className="py-2 px-2 font-medium">Status</th>
                  <th className="py-2 px-2 font-medium">Assigned Zone</th>
                  <th className="py-2 pl-2 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {teams.map((team) => {
                  const zoneName =
                    processed.zones.find((z) => z.id === team.assignedZoneId)?.name || 'Standby';
                  return (
                    <tr key={team.id} className="hover:bg-slate-50">
                      <td className="py-2.5 pr-3">
                        <div className="font-medium text-slate-900">{team.name}</div>
                        <div className="text-slate-500 tabular-nums">
                          {UNIT_LABELS[team.unitType]} · {team.personnelCount} crew
                        </div>
                      </td>
                      <td className="py-2.5 px-2 whitespace-nowrap">
                        <span
                          className={
                            team.status === 'available'
                              ? 'text-emerald-700 font-medium'
                              : team.status === 'en_route'
                                ? 'text-blue-700 font-medium'
                                : 'text-slate-900 font-semibold'
                          }
                        >
                          {team.status.replace('_', ' ')}
                        </span>
                      </td>
                      <td className="py-2.5 px-2 text-slate-700 max-w-[160px] truncate">
                        {zoneName}
                      </td>
                      <td className="py-2.5 pl-2 text-right whitespace-nowrap">
                        {team.status === 'en_route' && (
                          <button
                            type="button"
                            onClick={() => onUpdateTeamStatus(team.id, 'on_scene')}
                            className="px-2.5 py-1 rounded-md border border-slate-300 text-slate-800 hover:bg-slate-100 font-medium"
                          >
                            Mark On Scene
                          </button>
                        )}
                        {team.status === 'on_scene' && (
                          <button
                            type="button"
                            onClick={() => onUpdateTeamStatus(team.id, 'available')}
                            className="px-2.5 py-1 rounded-md border border-slate-300 text-slate-800 hover:bg-slate-100 font-medium"
                          >
                            Release Unit
                          </button>
                        )}
                        {team.status === 'available' && selectedZone && (
                          <button
                            type="button"
                            onClick={() => onDispatchTeam(team.id, selectedZone)}
                            className="px-2.5 py-1 rounded-md bg-slate-900 text-white hover:bg-slate-800 font-medium"
                          >
                            Dispatch to #{selectedZone.rank}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Relief Supply Inventory</h2>
            <p className="text-xs text-slate-500">Depot stock levels with real-time field allocation tracking</p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-3 font-medium">Resource &amp; Depot</th>
                  <th className="py-2 px-2 text-right font-medium">Available</th>
                  <th className="py-2 px-2 text-right font-medium">Allocated</th>
                  <th className="py-2 pl-2 text-right font-medium">Manage</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {supplies.map((item) => {
                  const available = Math.max(0, item.totalStock - item.allocated);
                  const isLow = available <= item.reorderThreshold;
                  return (
                    <tr key={item.id} className="hover:bg-slate-50">
                      <td className="py-2.5 pr-3">
                        <div className="font-medium text-slate-900">{item.name}</div>
                        <div className="text-slate-500">
                          {item.depot}
                          {isLow ? ' · Low stock threshold reached' : ''}
                        </div>
                      </td>
                      <td
                        className={`py-2.5 px-2 text-right font-mono tabular-nums ${
                          isLow ? 'text-red-700 font-semibold' : 'text-slate-900 font-medium'
                        }`}
                      >
                        {available} {item.unit}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-600">
                        {item.allocated}
                      </td>
                      <td className="py-2.5 pl-2 text-right whitespace-nowrap space-x-1.5">
                        <button
                          type="button"
                          onClick={() => onAdjustSupply(item.id, Math.min(10, available))}
                          disabled={available === 0}
                          aria-label={`Allocate 10 ${item.name}`}
                          className="px-2 py-1 rounded-md border border-slate-300 text-slate-800 hover:bg-slate-100 disabled:opacity-40 font-medium"
                        >
                          Dispatch 10
                        </button>
                        <button
                          type="button"
                          onClick={() => onAdjustSupply(item.id, 0, 20)}
                          aria-label={`Restock 20 ${item.name}`}
                          className="px-2 py-1 rounded-md border border-slate-300 text-slate-700 hover:bg-slate-100 font-medium"
                        >
                          +20
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Incoming Unique Reports Log */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Active Reports in {selectedZone ? selectedZone.name : 'All Sectors'}
            </h2>
            <p className="text-xs text-slate-500">
              Showing deduplicated citizen web, SMS, and offline-synced reports clustered into the selected zone
            </p>
          </div>
          <span className="text-xs font-mono text-slate-500 tabular-nums">
            {selectedZone ? `${selectedZone.reports.length} clustered reports` : ''}
          </span>
        </div>

        <div className="divide-y divide-slate-100 border-t border-slate-200">
          {(selectedZone?.reports ?? []).map((rep: EmergencyReport) => (
            <div key={rep.id} className="py-3 flex flex-wrap items-start justify-between gap-4 text-xs">
              <div className="space-y-1 max-w-2xl">
                <div className="flex items-center gap-2 text-slate-500">
                  <span className="font-mono font-medium text-slate-900">{rep.id}</span>
                  <span aria-hidden="true">·</span>
                  <span className="uppercase font-medium">{rep.channel.replace('_', ' ')}</span>
                  <span aria-hidden="true">·</span>
                  <span className="capitalize font-medium text-slate-800">{rep.severity} severity</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {rep.lat.toFixed(4)}, {rep.lng.toFixed(4)}
                  </span>
                </div>
                <p className="text-sm text-slate-800">{rep.description}</p>
              </div>
              <div className="text-right text-slate-600 tabular-nums shrink-0">
                <div>
                  {rep.affectedPeople} affected · {rep.trappedCount} trapped
                </div>
                <div className="text-slate-500 mt-0.5">
                  {rep.vulnerablePresent ? 'Vulnerable priority flagged' : 'Standard priority'} ·{' '}
                  {new Date(rep.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
