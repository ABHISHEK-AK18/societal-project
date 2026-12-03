export type ReportCategory =
  | 'flood'
  | 'fire'
  | 'earthquake'
  | 'medical'
  | 'road_block'
  | 'power_outage';

export type ReportSeverity = 'critical' | 'high' | 'medium' | 'low';
export type ReportChannel = 'web' | 'sms' | 'offline_sync';
export type ReportStatus = 'open' | 'dispatched' | 'resolved';

export type RescueUnitType =
  | 'boat_rescue'
  | 'fire_tender'
  | 'medical_ambulance'
  | 'urban_sar'
  | 'relief_logistics';

export type RescueTeamStatus = 'available' | 'en_route' | 'on_scene' | 'returning';

export type OperativeRole = 'citizen' | 'field_operative' | 'coordinator';

export interface EmergencyReport {
  id: string;
  reporterId: string;
  reporterName?: string;
  channel: ReportChannel;
  category: ReportCategory;
  severity: ReportSeverity;
  lat: number;
  lng: number;
  locationLabel: string;
  description: string;
  affectedPeople: number;
  trappedCount: number;
  vulnerablePresent: boolean;
  status: ReportStatus;
  createdAt: string;
  updatedAt?: string;
  offlineQueued?: boolean;
  duplicateOf?: string;
  dedupReason?: string;
}

export interface UrgencyBreakdown {
  categoryScore: number;
  categoryMax: number;
  densityScore: number;
  densityMax: number;
  elapsedScore: number;
  elapsedMax: number;
  vulnerabilityScore: number;
  vulnerabilityMax: number;
  elapsedMinutes: number;
  dominantCategory: ReportCategory;
  peakSeverity: ReportSeverity;
  totalAffected: number;
  totalTrapped: number;
  vulnerableReports: number;
}

export interface ZoneOverride {
  zoneId: string;
  overrideScore: number;
  reason: string;
  coordinatorId: string;
  coordinatorName: string;
  updatedAt: string;
}

export interface AffectedZone {
  id: string;
  rank: number;
  name: string;
  category: ReportCategory;
  centroid: { lat: number; lng: number };
  radiusMeters: number;
  reportCount: number;
  duplicateCount: number;
  reportIds: string[];
  reports: EmergencyReport[];
  autoScore: number;
  effectiveScore: number;
  priorityBand: 'Critical' | 'High' | 'Moderate' | 'Low';
  isOverridden: boolean;
  overrideReason: string;
  overriddenBy: string;
  breakdown: UrgencyBreakdown;
  explanation: string;
  recommendedUnits: RescueUnitType[];
  status: ReportStatus;
  openReports: number;
  dispatchedReports: number;
}

export interface ProcessingSummary {
  totalIncoming: number;
  uniqueCount: number;
  duplicateCount: number;
  zoneCount: number;
  criticalZones: number;
  totalAffected: number;
  totalTrapped: number;
  processedAt: string;
  engine: string;
}

export interface ProcessedZonesResponse {
  zones: AffectedZone[];
  uniqueReports: EmergencyReport[];
  duplicatesRemoved: EmergencyReport[];
  summary: ProcessingSummary;
}

export interface AlgorithmWeights {
  categoryMax: number;
  densityMax: number;
  elapsedMax: number;
  vulnerabilityMax: number;
  clusterRadiusKm: number;
  dedupRadiusKm: number;
  dedupWindowMin: number;
}

export interface RescueTeam {
  id: string;
  name: string;
  unitType: RescueUnitType;
  status: RescueTeamStatus;
  lat: number;
  lng: number;
  baseLabel: string;
  assignedZoneId: string;
  personnelCount: number;
  equipmentSummary: string;
  updatedAt: string;
}

export interface SupplyItem {
  id: string;
  name: string;
  unit: string;
  totalStock: number;
  allocated: number;
  depot: string;
  reorderThreshold: number;
}

export interface AuditLogEntry {
  id: string;
  actorId: string;
  actorName: string;
  actionType: 'urgency_override' | 'team_dispatch' | 'supply_allocation' | 'report_verified' | 'config_update';
  targetId: string;
  summary: string;
  createdAt: string;
}

export interface OperativeProfile {
  uid: string;
  displayName: string;
  callsign: string;
  unitName: string;
  role: OperativeRole;
  email?: string;
  badgeNumber?: string;
  phone?: string;
}

export interface SimulationAgentFrame {
  id: string;
  r: number;
  c: number;
  status: string;
  target: [number, number] | null;
  assisted: number;
}

export interface SimulationFrame {
  step: number;
  simMinutes: number;
  hazardGrid: number[][];
  rescuedGrid: number[][];
  agents: SimulationAgentFrame[];
  activeHazardCells: number;
  rescuedCells: number;
  peopleAssisted: number;
}

export interface SimulationStrategyResult {
  strategy: string;
  frames: SimulationFrame[];
  metrics: {
    avgDispatchMinutes: number;
    highUrgencyReachedPct: number;
    highUrgencyTotal: number;
    highUrgencyReached: number;
    peopleAssisted: number;
    zonesStabilized: number;
  };
}

export interface SimulationComparisonResult {
  config: {
    disasterType: 'flood' | 'fire' | 'earthquake';
    gridSize: number;
    steps: number;
    windDir: string;
    teamCount: number;
    seed: number;
  };
  crisisweave: SimulationStrategyResult;
  manualBaseline: SimulationStrategyResult;
  comparison: {
    dispatchTimeReductionPct: number;
    highUrgencyGainPct: number;
    additionalPeopleAssisted: number;
  };
}

export interface EvaluationScenarioResult {
  id: string;
  name: string;
  disasterType: string;
  clusteringPrecisionPct: number;
  expectedDuplicates: number;
  detectedDuplicates: number;
  crisisweaveDispatchMin: number;
  manualDispatchMin: number;
  dispatchReductionPct: number;
  crisisweaveHighUrgencyPct: number;
  manualHighUrgencyPct: number;
  peopleAssistedCrisisWeave: number;
  peopleAssistedManual: number;
}

export interface EvaluationBenchmarkResponse {
  scenarios: EvaluationScenarioResult[];
  aggregate: {
    avgClusteringPrecisionPct: number;
    avgDispatchTimeReductionPct: number;
    avgHighUrgencyReachedPct: number;
    targetPrecisionMet: boolean;
    offlineZeroLossVerified: boolean;
  };
}

export interface MapsGroundingPlace {
  title: string;
  uri: string;
  snippets: string[];
}

export interface MapsGroundingResult {
  summary: string;
  places: MapsGroundingPlace[];
  coordinates: { lat: number; lng: number };
}
