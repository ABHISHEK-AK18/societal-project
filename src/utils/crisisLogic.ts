import type {
  AffectedZone,
  AlgorithmWeights,
  EmergencyReport,
  ProcessedZonesResponse,
  ReportCategory,
  ReportSeverity,
  RescueUnitType,
  ZoneOverride,
} from '../types/crisis';

const EARTH_RADIUS_KM = 6371;

export const ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
}

export function estimateEtaMinutes(distanceKm: number, unitType: RescueUnitType): number {
  const avgSpeedKmh: Record<RescueUnitType, number> = {
    medical_ambulance: 38,
    fire_tender: 32,
    urban_sar: 28,
    boat_rescue: 24,
    relief_logistics: 26,
  };
  const speed = avgSpeedKmh[unitType] ?? 28;
  return Math.max(2, Math.round((distanceKm / speed) * 60 + 2));
}

export function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function sanitizeReportInput(input: {
  locationLabel: string;
  description: string;
  lat: number;
  lng: number;
  affectedPeople: number;
  trappedCount: number;
}): { valid: boolean; error?: string } {
  const loc = input.locationLabel.trim();
  const desc = input.description.trim();
  if (loc.length < 2 || loc.length > 120) {
    return { valid: false, error: 'Location label must be between 2 and 120 characters.' };
  }
  if (desc.length < 4 || desc.length > 500) {
    return { valid: false, error: 'Incident description must be between 4 and 500 characters.' };
  }
  if (!Number.isFinite(input.lat) || input.lat < -90 || input.lat > 90) {
    return { valid: false, error: 'Latitude must be between -90 and 90.' };
  }
  if (!Number.isFinite(input.lng) || input.lng < -180 || input.lng > 180) {
    return { valid: false, error: 'Longitude must be between -180 and 180.' };
  }
  if (!Number.isFinite(input.affectedPeople) || input.affectedPeople < 0 || input.affectedPeople > 100000) {
    return { valid: false, error: 'Affected people count must be between 0 and 100,000.' };
  }
  if (!Number.isFinite(input.trappedCount) || input.trappedCount < 0 || input.trappedCount > 10000) {
    return { valid: false, error: 'Trapped people count must be between 0 and 10,000.' };
  }
  return { valid: true };
}

export function validateZoneOverride(score: number, reason: string): { valid: boolean; error?: string } {
  if (!Number.isFinite(score) || score < 0 || score > 100) {
    return { valid: false, error: 'Override score must be a number between 0 and 100.' };
  }
  const trimmed = reason.trim();
  if (trimmed.length < 5 || trimmed.length > 300) {
    return { valid: false, error: 'Provide an auditable justification (5 to 300 characters).' };
  }
  return { valid: true };
}

const CAT_BASE: Record<ReportCategory, number> = {
  fire: 38,
  earthquake: 36,
  medical: 35,
  flood: 32,
  road_block: 18,
  power_outage: 14,
};

const SEV_MULT: Record<ReportSeverity, number> = {
  critical: 1.0,
  high: 0.85,
  medium: 0.65,
  low: 0.45,
};

const UNIT_RECS: Record<ReportCategory, RescueUnitType[]> = {
  flood: ['boat_rescue', 'medical_ambulance', 'relief_logistics'],
  fire: ['fire_tender', 'medical_ambulance'],
  earthquake: ['urban_sar', 'medical_ambulance', 'relief_logistics'],
  medical: ['medical_ambulance'],
  road_block: ['urban_sar', 'relief_logistics'],
  power_outage: ['relief_logistics'],
};

/**
 * Local offline fallback clustering & urgency engine mirroring python_backend/engine.py.
 * Runs automatically when the browser is offline so isolated coordinators never lose triage capability.
 */
export function processReportsLocallyFallback(
  reports: EmergencyReport[],
  weights: AlgorithmWeights,
  overrides: Record<string, ZoneOverride>,
  nowMs: number = Date.now(),
): ProcessedZonesResponse {
  const sorted = [...reports].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
  );

  const unique: EmergencyReport[] = [];
  const duplicates: EmergencyReport[] = [];

  for (const rep of sorted) {
    const repTime = new Date(rep.createdAt).getTime();
    let parent: EmergencyReport | null = null;
    let reason = '';

    for (const ex of unique) {
      if (ex.category !== rep.category) continue;
      const distKm = haversineKm(ex.lat, ex.lng, rep.lat, rep.lng);
      const dtMin = Math.abs(repTime - new Date(ex.createdAt).getTime()) / 60_000;
      if (distKm <= weights.dedupRadiusKm && dtMin <= weights.dedupWindowMin) {
        if (rep.reporterId === ex.reporterId || distKm <= 0.12) {
          parent = ex;
          reason = `Offline dedup: within ${Math.round(distKm * 1000)}m and ${dtMin.toFixed(1)} min of ${ex.id}`;
          break;
        }
      }
    }

    if (parent) {
      duplicates.push({ ...rep, duplicateOf: parent.id, dedupReason: reason });
    } else {
      unique.push(rep);
    }
  }

  const visited = new Array<boolean>(unique.length).fill(false);
  const clusters: EmergencyReport[][] = [];

  for (let i = 0; i < unique.length; i++) {
    if (visited[i]) continue;
    visited[i] = true;
    const queue = [i];
    const items: EmergencyReport[] = [unique[i]];
    while (queue.length > 0) {
      const curr = queue.shift()!;
      for (let j = 0; j < unique.length; j++) {
        if (visited[j]) continue;
        const d = haversineKm(unique[curr].lat, unique[curr].lng, unique[j].lat, unique[j].lng);
        const thresh =
          unique[curr].category === unique[j].category
            ? weights.clusterRadiusKm
            : weights.clusterRadiusKm * 0.45;
        if (d <= thresh) {
          visited[j] = true;
          queue.push(j);
          items.push(unique[j]);
        }
      }
    }
    clusters.push(items);
  }

  const sevRank: Record<ReportSeverity, number> = { low: 1, medium: 2, high: 3, critical: 4 };

  const zones: AffectedZone[] = clusters.map((items) => {
    const centroidLat = items.reduce((s, r) => s + r.lat, 0) / items.length;
    const centroidLng = items.reduce((s, r) => s + r.lng, 0) / items.length;
    let radiusMeters = 350;
    for (const r of items) {
      const dm = haversineKm(centroidLat, centroidLng, r.lat, r.lng) * 1000 + 220;
      if (dm > radiusMeters) radiusMeters = dm;
    }

    const earliest = items[0];
    const slug = earliest.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24);
    const zoneId = `ZONE-${slug}`;

    let bestRatio = 0;
    let peakSeverity: ReportSeverity = 'low';
    const catCounts: Record<string, number> = {};
    for (const r of items) {
      catCounts[r.category] = (catCounts[r.category] ?? 0) + 1;
      const ratio = (CAT_BASE[r.category] / 40) * SEV_MULT[r.severity];
      if (ratio > bestRatio) bestRatio = ratio;
      if (sevRank[r.severity] > sevRank[peakSeverity]) peakSeverity = r.severity;
    }

    const dominantCategory = Object.entries(catCounts).sort((a, b) => b[1] - a[1])[0][0] as ReportCategory;
    const categoryScore = Number(Math.min(weights.categoryMax, bestRatio * weights.categoryMax).toFixed(1));
    const totalAffected = items.reduce((s, r) => s + (r.affectedPeople || 0), 0);
    const densityFactor = Math.min(
      1,
      (Math.log2(items.length + 1) / 3) * 0.65 + Math.min(1, totalAffected / 80) * 0.35,
    );
    const densityScore = Number((densityFactor * weights.densityMax).toFixed(1));

    const unresolved = items.filter((r) => r.status !== 'resolved');
    const refList = unresolved.length > 0 ? unresolved : items;
    const oldestMs = Math.min(...refList.map((r) => new Date(r.createdAt).getTime()));
    const elapsedMinutes = Math.max(0, (nowMs - oldestMs) / 60_000);
    const elapsedScore = Number((Math.min(1, elapsedMinutes / 90) * weights.elapsedMax).toFixed(1));

    const totalTrapped = items.reduce((s, r) => s + (r.trappedCount || 0), 0);
    const vulnerableReports = items.filter((r) => r.vulnerablePresent).length;
    const vulnFactor = Math.min(1, Math.min(1, totalTrapped / 10) * 0.7 + (vulnerableReports > 0 ? 0.3 : 0));
    const vulnerabilityScore = Number((vulnFactor * weights.vulnerabilityMax).toFixed(1));

    let rawTotal = categoryScore + densityScore + elapsedScore + vulnerabilityScore;
    if (unresolved.length === 0) rawTotal *= 0.25;
    const autoScore = Number(Math.min(100, Math.max(0, rawTotal)).toFixed(1));

    const override = overrides[zoneId];
    const isOverridden = Boolean(override);
    const effectiveScore = isOverridden ? Number(override.overrideScore.toFixed(1)) : autoScore;
    const priorityBand =
      effectiveScore >= 75
        ? 'Critical'
        : effectiveScore >= 55
          ? 'High'
          : effectiveScore >= 35
            ? 'Moderate'
            : 'Low';

    const idSet = new Set(items.map((r) => r.id));
    const dupCount = duplicates.filter((d) => d.duplicateOf && idSet.has(d.duplicateOf)).length;

    const openReports = items.filter((r) => r.status === 'open').length;
    const dispatchedReports = items.filter((r) => r.status === 'dispatched').length;
    const resolvedReports = items.filter((r) => r.status === 'resolved').length;
    const status =
      resolvedReports === items.length ? 'resolved' : dispatchedReports > 0 ? 'dispatched' : 'open';

    return {
      id: zoneId,
      rank: 1,
      name: earliest.locationLabel,
      category: dominantCategory,
      centroid: { lat: Number(centroidLat.toFixed(5)), lng: Number(centroidLng.toFixed(5)) },
      radiusMeters: Math.round(Math.min(2200, radiusMeters)),
      reportCount: items.length,
      duplicateCount: dupCount,
      reportIds: items.map((r) => r.id),
      reports: items,
      autoScore,
      effectiveScore,
      priorityBand,
      isOverridden,
      overrideReason: override?.reason ?? '',
      overriddenBy: override?.coordinatorName ?? '',
      breakdown: {
        categoryScore,
        categoryMax: weights.categoryMax,
        densityScore,
        densityMax: weights.densityMax,
        elapsedScore,
        elapsedMax: weights.elapsedMax,
        vulnerabilityScore,
        vulnerabilityMax: weights.vulnerabilityMax,
        elapsedMinutes: Number(elapsedMinutes.toFixed(1)),
        dominantCategory,
        peakSeverity,
        totalAffected,
        totalTrapped,
        vulnerableReports,
      },
      explanation: `${peakSeverity} ${dominantCategory.replace('_', ' ')} cluster (${items.length} reports, ${totalAffected} affected, ${totalTrapped} trapped). Offline fallback engine active.`,
      recommendedUnits: UNIT_RECS[dominantCategory] ?? ['relief_logistics'],
      status,
      openReports,
      dispatchedReports,
    };
  });

  zones.sort(
    (a, b) =>
      b.effectiveScore - a.effectiveScore ||
      b.breakdown.totalTrapped - a.breakdown.totalTrapped ||
      b.reportCount - a.reportCount,
  );
  zones.forEach((z, idx) => {
    z.rank = idx + 1;
  });

  return {
    zones,
    uniqueReports: unique,
    duplicatesRemoved: duplicates,
    summary: {
      totalIncoming: reports.length,
      uniqueCount: unique.length,
      duplicateCount: duplicates.length,
      zoneCount: zones.length,
      criticalZones: zones.filter((z) => z.priorityBand === 'Critical').length,
      totalAffected: zones.reduce((s, z) => s + z.breakdown.totalAffected, 0),
      totalTrapped: zones.reduce((s, z) => s + z.breakdown.totalTrapped, 0),
      processedAt: new Date(nowMs).toISOString(),
      engine: 'Offline Local Fallback Processor',
    },
  };
}
