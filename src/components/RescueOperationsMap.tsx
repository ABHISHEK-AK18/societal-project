import React, { useEffect, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useAdvancedMarkerRef,
  useMap,
} from '@vis.gl/react-google-maps';
import type { AffectedZone, RescueTeam } from '../types/crisis';

const MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) || '';
const DEFAULT_CENTER = { lat: 13.088, lng: 77.584 };

interface RescueOperationsMapProps {
  zones: AffectedZone[];
  teams: RescueTeam[];
  selectedZoneId: string | null;
  onSelectZone: (zoneId: string) => void;
  isOfflineMode: boolean;
  mapsQuotaExceeded: boolean;
}

const PRIORITY_COLORS: Record<AffectedZone['priorityBand'], { bg: string; border: string; text: string }> = {
  Critical: { bg: '#DC2626', border: '#991B1B', text: '#FFFFFF' },
  High: { bg: '#D97706', border: '#92400E', text: '#FFFFFF' },
  Moderate: { bg: '#2563EB', border: '#1E40AF', text: '#FFFFFF' },
  Low: { bg: '#475569', border: '#1E293B', text: '#FFFFFF' },
};

const TEAM_COLORS: Record<RescueTeam['status'], { bg: string; border: string }> = {
  available: { bg: '#15803D', border: '#14532D' },
  en_route: { bg: '#1D4ED8', border: '#1E3A8A' },
  on_scene: { bg: '#0F172A', border: '#020617' },
  returning: { bg: '#64748B', border: '#334155' },
};

const MapCameraController: React.FC<{ target: { lat: number; lng: number } | null }> = ({ target }) => {
  const map = useMap();
  useEffect(() => {
    if (map && target) {
      map.panTo(target);
    }
  }, [map, target]);
  return null;
};

const ZoneMarkerItem: React.FC<{
  zone: AffectedZone;
  isSelected: boolean;
  showInfoWindow: boolean;
  onSelect: () => void;
  onCloseInfo: () => void;
}> = ({ zone, isSelected, showInfoWindow, onSelect, onCloseInfo }) => {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const palette = PRIORITY_COLORS[zone.priorityBand];

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={zone.centroid}
        title={`${zone.name} — Urgency ${zone.effectiveScore} (${zone.priorityBand})`}
        onClick={onSelect}
        zIndex={isSelected ? 30 : 20 - zone.rank}
      >
        <Pin
          background={palette.bg}
          borderColor={isSelected ? '#0F172A' : palette.border}
          glyphColor={palette.text}
          scale={isSelected ? 1.3 : 1.05}
          glyphText={`#${zone.rank}`}
        />
      </AdvancedMarker>
      {showInfoWindow && marker && (
        <InfoWindow anchor={marker} maxWidth={260} onCloseClick={onCloseInfo}>
          <div className="p-1 text-slate-900 space-y-1">
            <div className="text-xs font-semibold text-slate-500">
              Rank #{zone.rank} · {zone.priorityBand} Priority
            </div>
            <div className="text-sm font-semibold leading-snug">{zone.name}</div>
            <div className="text-xs text-slate-600 tabular-nums">
              Urgency: <strong>{zone.effectiveScore}</strong> / 100
              {zone.isOverridden ? ' (Coordinator Override)' : ' (Auto)'}
            </div>
            <div className="text-xs text-slate-600 tabular-nums">
              {zone.reportCount} unique reports · {zone.breakdown.totalAffected} affected ·{' '}
              {zone.breakdown.totalTrapped} trapped
            </div>
          </div>
        </InfoWindow>
      )}
    </>
  );
};

const TeamMarkerItem: React.FC<{
  team: RescueTeam;
  isOpen: boolean;
  onToggle: () => void;
}> = ({ team, isOpen, onToggle }) => {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const colors = TEAM_COLORS[team.status];

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: team.lat, lng: team.lng }}
        title={`${team.name} (${team.status})`}
        onClick={onToggle}
        zIndex={15}
      >
        <div
          className="px-2 py-1 rounded-md text-[11px] font-semibold text-white shadow-sm border whitespace-nowrap"
          style={{ backgroundColor: colors.bg, borderColor: colors.border }}
        >
          {team.id.replace('TEAM-', '')}
        </div>
      </AdvancedMarker>
      {isOpen && marker && (
        <InfoWindow anchor={marker} maxWidth={240} onCloseClick={onToggle}>
          <div className="p-1 text-slate-900 space-y-1">
            <div className="text-xs font-semibold text-slate-500">
              Rescue Unit · {team.status.replace('_', ' ')}
            </div>
            <div className="text-sm font-semibold">{team.name}</div>
            <div className="text-xs text-slate-600">
              {team.personnelCount} personnel · {team.baseLabel}
            </div>
            <div className="text-xs text-slate-600">{team.equipmentSummary}</div>
          </div>
        </InfoWindow>
      )}
    </>
  );
};

/**
 * Local Offline Tactical Coordinate Map fallback for isolated zero-connectivity regions.
 * Projects WGS-84 coordinates into a crisp local SVG vector grid with dispatch corridors.
 */
const OfflineTacticalGridMap: React.FC<{
  zones: AffectedZone[];
  teams: RescueTeam[];
  selectedZoneId: string | null;
  onSelectZone: (zoneId: string) => void;
  reasonText: string;
}> = ({ zones, teams, selectedZoneId, onSelectZone, reasonText }) => {
  const minLat = 13.01;
  const maxLat = 13.155;
  const minLng = 77.505;
  const maxLng = 77.635;

  const project = (lat: number, lng: number) => {
    const x = ((lng - minLng) / (maxLng - minLng)) * 720 + 40;
    const y = ((maxLat - lat) / (maxLat - minLat)) * 380 + 30;
    return {
      x: Math.max(24, Math.min(776, x)),
      y: Math.max(24, Math.min(416, y)),
    };
  };

  const zoneById: Record<string, AffectedZone> = {};
  for (const z of zones) zoneById[z.id] = z;

  return (
    <div className="relative h-[460px] w-full bg-slate-900 rounded-lg overflow-hidden border border-slate-800">
      <div className="absolute top-3 left-3 z-10 bg-slate-950/85 border border-slate-700 rounded-md px-3 py-1.5 text-xs text-slate-200">
        Offline Tactical Vector Grid · {reasonText}
      </div>
      <svg
        viewBox="0 0 800 440"
        className="w-full h-full"
        role="img"
        aria-label="Offline tactical coordinate map of affected zones and rescue teams in North Bengaluru"
      >
        {/* Coordinate Grid Lines */}
        {[1, 2, 3, 4, 5, 6, 7].map((i) => (
          <line
            key={`v-${i}`}
            x1={i * 100}
            y1={0}
            x2={i * 100}
            y2={440}
            stroke="#1E293B"
            strokeWidth={1}
          />
        ))}
        {[1, 2, 3, 4].map((i) => (
          <line
            key={`h-${i}`}
            x1={0}
            y1={i * 90}
            x2={800}
            y2={i * 90}
            stroke="#1E293B"
            strokeWidth={1}
          />
        ))}

        {/* Reference Arterial Labels */}
        <text x={480} y={56} fill="#64748B" fontSize="11" fontFamily="JetBrains Mono, monospace">
          Yelahanka / BMSIT&amp;M Sector (13.13°N)
        </text>
        <text x={80} y={375} fill="#64748B" fontSize="11" fontFamily="JetBrains Mono, monospace">
          Peenya Industrial (77.52°E)
        </text>
        <text x={500} y={355} fill="#64748B" fontSize="11" fontFamily="JetBrains Mono, monospace">
          Hebbal NH-44 (13.04°N)
        </text>

        {/* Active Dispatch Corridors */}
        {teams
          .filter((t) => t.assignedZoneId && zoneById[t.assignedZoneId])
          .map((t) => {
            const p1 = project(t.lat, t.lng);
            const p2 = project(
              zoneById[t.assignedZoneId].centroid.lat,
              zoneById[t.assignedZoneId].centroid.lng,
            );
            return (
              <line
                key={`route-${t.id}`}
                x1={p1.x}
                y1={p1.y}
                x2={p2.x}
                y2={p2.y}
                stroke="#38BDF8"
                strokeWidth={2}
                strokeDasharray="6 4"
              />
            );
          })}

        {/* Affected Zones */}
        {zones.map((z) => {
          const p = project(z.centroid.lat, z.centroid.lng);
          const color = PRIORITY_COLORS[z.priorityBand].bg;
          const selected = z.id === selectedZoneId;
          const r = Math.max(16, Math.min(34, Math.round(z.radiusMeters / 55)));
          return (
            <g
              key={z.id}
              onClick={() => onSelectZone(z.id)}
              className="cursor-pointer"
            >
              <circle cx={p.x} cy={p.y} r={r} fill={color} fillOpacity={0.22} stroke={color} strokeWidth={selected ? 2.5 : 1.5} />
              <circle cx={p.x} cy={p.y} r={10} fill={color} stroke="#FFFFFF" strokeWidth={selected ? 2 : 1} />
              <text
                x={p.x}
                y={p.y + 4}
                textAnchor="middle"
                fill="#FFFFFF"
                fontSize="10"
                fontWeight="700"
                fontFamily="JetBrains Mono, monospace"
              >
                {z.rank}
              </text>
              <text
                x={p.x}
                y={p.y + r + 14}
                textAnchor="middle"
                fill="#E2E8F0"
                fontSize="11"
                fontWeight={selected ? '700' : '500'}
              >
                {z.name.slice(0, 26)} ({z.effectiveScore})
              </text>
            </g>
          );
        })}

        {/* Rescue Teams */}
        {teams.map((t) => {
          const p = project(t.lat, t.lng);
          const fill = TEAM_COLORS[t.status].bg;
          return (
            <g key={t.id}>
              <rect
                x={p.x - 26}
                y={p.y - 10}
                width={52}
                height={20}
                rx={4}
                fill={fill}
                stroke="#F8FAFC"
                strokeWidth={1}
              />
              <text
                x={p.x}
                y={p.y + 3}
                textAnchor="middle"
                fill="#FFFFFF"
                fontSize="9.5"
                fontWeight="600"
                fontFamily="JetBrains Mono, monospace"
              >
                {t.id.replace('TEAM-', '')}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};

export const RescueOperationsMap: React.FC<RescueOperationsMapProps> = ({
  zones,
  teams,
  selectedZoneId,
  onSelectZone,
  isOfflineMode,
  mapsQuotaExceeded,
}) => {
  const [mapMode, setMapMode] = useState<'google' | 'offline_grid'>('google');
  const [activeTeamId, setActiveTeamId] = useState<string | null>(null);
  const [dismissedInfoZoneId, setDismissedInfoZoneId] = useState<string | null>(null);

  useEffect(() => {
    setDismissedInfoZoneId(null);
  }, [selectedZoneId]);

  const selectedZone = zones.find((z) => z.id === selectedZoneId) || null;
  const shouldUseOfflineGrid =
    mapMode === 'offline_grid' || isOfflineMode || mapsQuotaExceeded || !MAPS_API_KEY;

  const offlineReason = isOfflineMode
    ? 'Network offline — using cached local WGS-84 coordinates'
    : mapsQuotaExceeded
      ? 'Google Maps quota reached — using local vector grid'
      : !MAPS_API_KEY
        ? 'Google Maps key unavailable — local vector grid active'
        : 'Manual Offline Tactical View selected';

  return (
    <div className="space-y-3" data-testid="operations-map-container">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Live Rescue &amp; Affected-Zone Map
          </h2>
          <p className="text-xs text-slate-500">
            North Bengaluru / Yelahanka Sector · Click any numbered zone pin to inspect urgency factors or dispatch teams
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg shrink-0">
          <button
            type="button"
            onClick={() => setMapMode('google')}
            disabled={isOfflineMode || !MAPS_API_KEY}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              !shouldUseOfflineGrid
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900 disabled:opacity-50'
            }`}
          >
            Google Maps
          </button>
          <button
            type="button"
            onClick={() => setMapMode('offline_grid')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              shouldUseOfflineGrid
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Offline Vector Grid
          </button>
        </div>
      </div>

      {shouldUseOfflineGrid ? (
        <OfflineTacticalGridMap
          zones={zones}
          teams={teams}
          selectedZoneId={selectedZoneId}
          onSelectZone={onSelectZone}
          reasonText={offlineReason}
        />
      ) : (
        <div className="h-[460px] w-full rounded-lg overflow-hidden border border-slate-200 bg-slate-100">
          <APIProvider apiKey={MAPS_API_KEY} libraries={['marker']} language="en" region="IN">
            <GoogleMap
              mapId="DEMO_MAP_ID"
              defaultCenter={DEFAULT_CENTER}
              defaultZoom={12}
              gestureHandling="greedy"
              streetViewControl={false}
              mapTypeControl={true}
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              style={{ width: '100%', height: '100%' }}
            >
              <MapCameraController target={selectedZone ? selectedZone.centroid : null} />
              {zones.map((zone) => (
                <ZoneMarkerItem
                  key={zone.id}
                  zone={zone}
                  isSelected={zone.id === selectedZoneId}
                  showInfoWindow={zone.id === selectedZoneId && dismissedInfoZoneId !== zone.id}
                  onSelect={() => {
                    setActiveTeamId(null);
                    setDismissedInfoZoneId(null);
                    onSelectZone(zone.id);
                  }}
                  onCloseInfo={() => setDismissedInfoZoneId(zone.id)}
                />
              ))}
              {teams.map((team) => (
                <TeamMarkerItem
                  key={team.id}
                  team={team}
                  isOpen={activeTeamId === team.id}
                  onToggle={() =>
                    setActiveTeamId((prev) => (prev === team.id ? null : team.id))
                  }
                />
              ))}
            </GoogleMap>
          </APIProvider>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-slate-600">
        <span className="font-medium text-slate-900">Map Legend:</span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-xs bg-red-600 inline-block" aria-hidden="true" />
          Critical Zone (75+)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-xs bg-amber-600 inline-block" aria-hidden="true" />
          High Zone (55–74)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-xs bg-blue-600 inline-block" aria-hidden="true" />
          Moderate Zone (35–54)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-xs bg-emerald-700 inline-block" aria-hidden="true" />
          Available Rescue Unit
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-xs bg-blue-800 inline-block" aria-hidden="true" />
          En-Route Unit
        </span>
      </div>
    </div>
  );
};
