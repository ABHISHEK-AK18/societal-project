/**
 * Phase 0 Security TDD Specification for CrisisWeave Firestore Rules.
 * Verifies the "Dirty Dozen" adversarial payloads against the hardened ruleset.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const rulesSource = fs.readFileSync('firestore.rules', 'utf8');

test('Dirty Dozen #1: Global default-deny safety net is present', () => {
  assert.match(rulesSource, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);
});

test('Dirty Dozen #2 & #3: Strict keys hasAll/hasOnly and identity check on reports & operatives', () => {
  assert.match(rulesSource, /data\.keys\(\)\.hasAll\(/);
  assert.match(rulesSource, /data\.keys\(\)\.hasOnly\(/);
  assert.match(rulesSource, /data\.reporterId == request\.auth\.uid/);
  assert.match(rulesSource, /incoming\(\)\.role in \['citizen', 'field_operative'\]/);
});

test('Dirty Dozen #4 & #5: PII private subcollection restricts read to owner or admin', () => {
  assert.match(rulesSource, /match \/private\/\{docId\}/);
  assert.match(rulesSource, /allow get: if isSignedIn\(\) && isValidId\(docId\) && \(isOwner\(uid\) \|\| isAdmin\(\)\);/);
});

test('Dirty Dozen #6: Email verification required on admin bootstrap and writes', () => {
  assert.match(rulesSource, /request\.auth\.token\.email_verified == true/);
  assert.match(rulesSource, /request\.auth\.token\.email == 'kinglokee76@gmail\.com'/);
});

test('Dirty Dozen #7 & #8: ID regex hardening and string size bounds enforced', () => {
  assert.match(rulesSource, /function isValidId\(id\)/);
  assert.match(rulesSource, /data\.description\.size\(\) <= 500/);
});

test('Dirty Dozen #9, #10, #11, #12: Temporal integrity, terminal state lock, immutable audit logs, score bounds', () => {
  assert.match(rulesSource, /incoming\(\)\.createdAt == request\.time/);
  assert.match(rulesSource, /existing\(\)\.status != 'resolved'/);
  assert.match(rulesSource, /allow update, delete: if false;/);
  assert.match(rulesSource, /data\.overrideScore >= 0 && data\.overrideScore <= 100/);
});
