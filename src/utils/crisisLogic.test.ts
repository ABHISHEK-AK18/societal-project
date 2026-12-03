import test from 'node:test';
import assert from 'node:assert/strict';
import {
  estimateEtaMinutes,
  haversineKm,
  isSafeHttpUrl,
  processReportsLocallyFallback,
  sanitizeReportInput,
  validateZoneOverride,
} from './crisisLogic';
import { DEFAULT_ALGORITHM_WEIGHTS } from '../data/seedData';
import type { EmergencyReport } from '../types/crisis';

test('haversineKm computes expected Bengaluru sector distance', () => {
  const km = haversineKm(13.1007, 77.5963, 13.0358, 77.597);
  assert.ok(km > 6.5 && km < 8.0, `Expected ~7.2 km, got ${km}`);
});

test('estimateEtaMinutes returns realistic dispatch ETA by vehicle type', () => {
  const amb = estimateEtaMinutes(6, 'medical_ambulance');
  const boat = estimateEtaMinutes(6, 'boat_rescue');
  assert.ok(amb < boat, 'Ambulance should reach faster than boat transport');
  assert.ok(amb >= 2);
});

test('sanitizeReportInput rejects invalid coordinates and empty descriptions', () => {
  assert.equal(
    sanitizeReportInput({
      locationLabel: 'Yelahanka',
      description: 'ok',
      lat: 13.1,
      lng: 77.5,
      affectedPeople: 5,
      trappedCount: 1,
    }).valid,
    false,
  );
  assert.equal(
    sanitizeReportInput({
      locationLabel: 'Yelahanka Lake',
      description: 'Rising water level blocking lane',
      lat: 99,
      lng: 77.5,
      affectedPeople: 5,
      trappedCount: 1,
    }).valid,
    false,
  );
  assert.equal(
    sanitizeReportInput({
      locationLabel: 'Yelahanka Lake',
      description: 'Rising water level blocking lane',
      lat: 13.108,
      lng: 77.595,
      affectedPeople: 12,
      trappedCount: 2,
    }).valid,
    true,
  );
});

test('validateZoneOverride enforces score range and mandatory reason', () => {
  assert.equal(validateZoneOverride(105, 'Valid reason here').valid, false);
  assert.equal(validateZoneOverride(88, 'bad').valid, false);
  assert.equal(validateZoneOverride(88, 'Dialysis center running on low backup battery').valid, true);
});

test('isSafeHttpUrl blocks javascript and data URIs', () => {
  assert.equal(isSafeHttpUrl('https://maps.google.com/?cid=12345'), true);
  assert.equal(isSafeHttpUrl('javascript:alert(1)'), false);
  assert.equal(isSafeHttpUrl('data:text/html,<h1>x</h1>'), false);
});

test('processReportsLocallyFallback deduplicates and respects coordinator overrides', () => {
  const now = Date.parse('2026-12-02T12:00:00Z');
  const sample: EmergencyReport[] = [
    {
      id: 'R-A',
      reporterId: 'u1',
      channel: 'web',
      category: 'flood',
      severity: 'high',
      lat: 13.1088,
      lng: 77.5952,
      locationLabel: 'Yelahanka Lake',
      description: 'Water rising near bund',
      affectedPeople: 15,
      trappedCount: 3,
      vulnerablePresent: true,
      status: 'open',
      createdAt: '2026-12-02T11:30:00Z',
    },
    {
      id: 'R-B',
      reporterId: 'u1',
      channel: 'sms',
      category: 'flood',
      severity: 'high',
      lat: 13.1089,
      lng: 77.5953,
      locationLabel: 'Yelahanka Lake',
      description: 'Water rising near bund',
      affectedPeople: 15,
      trappedCount: 3,
      vulnerablePresent: true,
      status: 'open',
      createdAt: '2026-12-02T11:34:00Z',
    },
  ];
  const res = processReportsLocallyFallback(
    sample,
    DEFAULT_ALGORITHM_WEIGHTS,
    {
      'ZONE-R-A': {
        zoneId: 'ZONE-R-A',
        overrideScore: 96,
        reason: 'Confirmed rising discharge from upstream lake',
        coordinatorId: 'coord-1',
        coordinatorName: 'Lead Coord',
        updatedAt: '2026-12-02T11:55:00Z',
      },
    },
    now,
  );
  assert.equal(res.uniqueReports.length, 1);
  assert.equal(res.duplicatesRemoved.length, 1);
  assert.equal(res.zones[0].effectiveScore, 96);
  assert.equal(res.zones[0].isOverridden, true);
});
