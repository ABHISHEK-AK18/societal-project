# CrisisWeave Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Default Deny**: All unmatched paths under `/databases/{database}/documents` are denied read and write.
2. **Verified Identity**: All write operations require `request.auth != null && request.auth.token.email_verified == true`.
3. **No Self-Escalation**: Users creating `/operatives/{uid}` may only create their own document (`uid == request.auth.uid`) with `role` restricted to `'citizen'` or `'field_operative'`. Only verified admins may promote a user to `'coordinator'` or write `/admins/{uid}` (actually `/admins/{uid}` is read-only from client SDK).
4. **PII Isolation**: Email, phone, and badge numbers are stored strictly under `/operatives/{uid}/private/contact` and readable/writable only by the owner (`request.auth.uid == uid`) or a verified admin.
5. **Immutable Audit Trail**: `/audit_logs/{logId}` documents are append-only (`update` and `delete` strictly forbidden) with `actorId == request.auth.uid` and `createdAt == request.time`.
6. **Terminal State Locking**: Once an `/reports/{reportId}` document has `status == 'resolved'`, non-admin updates are blocked.
7. **Temporal Integrity**: All `createdAt` and `updatedAt` fields must equal `request.time` on creation/modification, and `createdAt` + `reporterId` are immutable on updates.
8. **Secure List Queries**: No `get()` or `exists()` calls inside `allow list` rules; list rules explicitly evaluate `resource.data` fields (`visibility == 'operational'` or `reporterId == request.auth.uid`).

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Shadow Field Injection on Report Create**: Valid report payload + extra ghost field `isVerified: true`.
2. **Identity Spoofing on Report Create**: Report payload with `reporterId: "other-user-uid"`.
3. **Self-Role Escalation on Operative Profile Create**: Creating `/operatives/{uid}` with `role: "coordinator"`.
4. **Role Escalation via Update**: Updating `/operatives/{uid}` to change `role` from `"field_operative"` to `"coordinator"`.
5. **PII Blanket Read**: Authenticated non-owner reading `/operatives/victimUid/private/contact`.
6. **Email Spoofing**: Unverified token (`email_verified: false`) matching admin email attempting to write `/zone_overrides/zone-1`.
7. **ID Poisoning**: Creating a report at `/reports/invalid$id!with*spaces` or a 200-char document ID.
8. **Oversized String Denial-of-Wallet**: Creating a report with `description` of 1,200 characters (> 500 maxLength).
9. **Client Timestamp Forgery**: Creating a report with a backdated `createdAt` timestamp instead of `request.time`.
10. **Terminal State Violation**: Non-admin attempting to reopen a report whose existing `status == "resolved"`.
11. **Audit Log Tampering**: Attempting to update or delete an existing `/audit_logs/{logId}` entry.
12. **Out-of-Bounds Coordinate / Value Poisoning**: Updating `overrideScore` on `/zone_overrides/zone-1` to `999` or `"critical"` (non-number / out of 0..100).
