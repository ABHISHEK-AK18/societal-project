import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type {
  AuditLogEntry,
  EmergencyReport,
  OperativeProfile,
  OperativeRole,
  RescueTeam,
  ZoneOverride,
} from '../types/crisis';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();

export const BOOTSTRAPPED_ADMIN_EMAIL = 'kinglokee76@gmail.com';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

export async function signInOperativeWithGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function signOutOperative(): Promise<void> {
  await signOut(auth);
}

function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 120);
  return cleaned.length > 0 ? cleaned : `id_${Date.now()}`;
}

export async function ensureOperativeProfile(user: User): Promise<OperativeProfile> {
  const uid = sanitizeId(user.uid);
  const profilePath = `operatives/${uid}`;
  const privatePath = `operatives/${uid}/private/contact`;

  try {
    const snap = await getDoc(doc(db, 'operatives', uid));
    if (snap.exists()) {
      const data = snap.data();
      return {
        uid,
        displayName: String(data.displayName || user.displayName || 'Field Operative'),
        callsign: String(data.callsign || `CW-${uid.slice(0, 5).toUpperCase()}`),
        unitName: String(data.unitName || 'Yelahanka Field Response'),
        role: (data.role as OperativeRole) || 'field_operative',
        email: user.email ?? undefined,
      };
    }

    const displayName = (user.displayName || 'Field Operative').slice(0, 80);
    const callsign = `CW-${uid.slice(0, 6).toUpperCase()}`;
    const unitName = 'Yelahanka Response Unit';
    const initialRole: OperativeRole = 'field_operative';

    await setDoc(doc(db, 'operatives', uid), {
      uid,
      displayName,
      callsign,
      unitName,
      role: initialRole,
      visibility: 'operational',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (user.email) {
      await setDoc(doc(db, 'operatives', uid, 'private', 'contact'), {
        ownerId: uid,
        email: user.email.slice(0, 120),
        badgeNumber: callsign,
        updatedAt: serverTimestamp(),
      });
    }

    return {
      uid,
      displayName,
      callsign,
      unitName,
      role: user.email === BOOTSTRAPPED_ADMIN_EMAIL ? 'coordinator' : initialRole,
      email: user.email ?? undefined,
      badgeNumber: callsign,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${profilePath} | ${privatePath}`);
  }
}

export async function saveReportToFirestore(report: EmergencyReport, uid: string): Promise<void> {
  const safeId = sanitizeId(report.id);
  const path = `reports/${safeId}`;
  try {
    await setDoc(doc(db, 'reports', safeId), {
      id: safeId,
      reporterId: sanitizeId(uid),
      channel: report.channel,
      category: report.category,
      severity: report.severity,
      lat: Number(report.lat),
      lng: Number(report.lng),
      locationLabel: report.locationLabel.trim().slice(0, 120),
      description: report.description.trim().slice(0, 500),
      affectedPeople: Math.max(0, Math.min(100000, Math.round(report.affectedPeople))),
      trappedCount: Math.max(0, Math.min(10000, Math.round(report.trappedCount))),
      vulnerablePresent: Boolean(report.vulnerablePresent),
      status: 'open',
      visibility: 'operational',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function saveZoneOverrideToFirestore(
  override: ZoneOverride,
  uid: string,
): Promise<void> {
  const safeZoneId = sanitizeId(override.zoneId);
  const path = `zone_overrides/${safeZoneId}`;
  try {
    const ref = doc(db, 'zone_overrides', safeZoneId);
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, {
        overrideScore: Math.max(0, Math.min(100, Number(override.overrideScore))),
        reason: override.reason.trim().slice(0, 300),
        coordinatorId: sanitizeId(uid),
        coordinatorName: override.coordinatorName.trim().slice(0, 80),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        zoneId: safeZoneId,
        overrideScore: Math.max(0, Math.min(100, Number(override.overrideScore))),
        reason: override.reason.trim().slice(0, 300),
        coordinatorId: sanitizeId(uid),
        coordinatorName: override.coordinatorName.trim().slice(0, 80),
        visibility: 'operational',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveRescueTeamToFirestore(team: RescueTeam, uid: string): Promise<void> {
  const safeTeamId = sanitizeId(team.id);
  const path = `rescue_teams/${safeTeamId}`;
  try {
    const ref = doc(db, 'rescue_teams', safeTeamId);
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, {
        status: team.status,
        lat: Number(team.lat),
        lng: Number(team.lng),
        assignedZoneId: (team.assignedZoneId || '').slice(0, 128),
        updatedBy: sanitizeId(uid),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        id: safeTeamId,
        name: team.name.trim().slice(0, 80),
        unitType: team.unitType,
        status: team.status,
        lat: Number(team.lat),
        lng: Number(team.lng),
        assignedZoneId: (team.assignedZoneId || '').slice(0, 128),
        personnelCount: Math.max(1, Math.min(100, Math.round(team.personnelCount))),
        updatedBy: sanitizeId(uid),
        visibility: 'operational',
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function appendAuditLogToFirestore(entry: AuditLogEntry, uid: string): Promise<void> {
  const safeId = sanitizeId(entry.id);
  const path = `audit_logs/${safeId}`;
  try {
    await setDoc(doc(db, 'audit_logs', safeId), {
      id: safeId,
      actorId: sanitizeId(uid),
      actorName: entry.actorName.trim().slice(0, 80),
      actionType: entry.actionType,
      targetId: entry.targetId.trim().slice(0, 128),
      summary: entry.summary.trim().slice(0, 300),
      visibility: 'operational',
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeOperationalData(handlers: {
  onReports: (items: EmergencyReport[]) => void;
  onOverrides: (items: Record<string, ZoneOverride>) => void;
  onAuditLogs: (items: AuditLogEntry[]) => void;
  onOperatives: (items: OperativeProfile[]) => void;
}): () => void {
  const unsubs: Unsubscribe[] = [];

  const reportsQ = query(collection(db, 'reports'), where('visibility', '==', 'operational'));
  unsubs.push(
    onSnapshot(
      reportsQ,
      (snap) => {
        const list: EmergencyReport[] = snap.docs.map((d) => {
          const data = d.data();
          const createdIso =
            data.createdAt && typeof data.createdAt.toDate === 'function'
              ? data.createdAt.toDate().toISOString()
              : new Date().toISOString();
          return {
            id: String(data.id || d.id),
            reporterId: String(data.reporterId || ''),
            channel: data.channel || 'web',
            category: data.category || 'flood',
            severity: data.severity || 'medium',
            lat: Number(data.lat || 13.1007),
            lng: Number(data.lng || 77.5963),
            locationLabel: String(data.locationLabel || 'Yelahanka'),
            description: String(data.description || ''),
            affectedPeople: Number(data.affectedPeople || 0),
            trappedCount: Number(data.trappedCount || 0),
            vulnerablePresent: Boolean(data.vulnerablePresent),
            status: data.status || 'open',
            createdAt: createdIso,
          };
        });
        handlers.onReports(list);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'reports');
      },
    ),
  );

  const overridesQ = query(
    collection(db, 'zone_overrides'),
    where('visibility', '==', 'operational'),
  );
  unsubs.push(
    onSnapshot(
      overridesQ,
      (snap) => {
        const map: Record<string, ZoneOverride> = {};
        for (const d of snap.docs) {
          const data = d.data();
          const updatedIso =
            data.updatedAt && typeof data.updatedAt.toDate === 'function'
              ? data.updatedAt.toDate().toISOString()
              : new Date().toISOString();
          const zId = String(data.zoneId || d.id);
          map[zId] = {
            zoneId: zId,
            overrideScore: Number(data.overrideScore ?? 50),
            reason: String(data.reason || ''),
            coordinatorId: String(data.coordinatorId || ''),
            coordinatorName: String(data.coordinatorName || 'Coordinator'),
            updatedAt: updatedIso,
          };
        }
        handlers.onOverrides(map);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'zone_overrides');
      },
    ),
  );

  const logsQ = query(collection(db, 'audit_logs'), where('visibility', '==', 'operational'));
  unsubs.push(
    onSnapshot(
      logsQ,
      (snap) => {
        const list: AuditLogEntry[] = snap.docs
          .map((d) => {
            const data = d.data();
            const createdIso =
              data.createdAt && typeof data.createdAt.toDate === 'function'
                ? data.createdAt.toDate().toISOString()
                : new Date().toISOString();
            return {
              id: String(data.id || d.id),
              actorId: String(data.actorId || ''),
              actorName: String(data.actorName || 'Operative'),
              actionType: data.actionType || 'report_verified',
              targetId: String(data.targetId || ''),
              summary: String(data.summary || ''),
              createdAt: createdIso,
            };
          })
          .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        handlers.onAuditLogs(list);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'audit_logs');
      },
    ),
  );

  const operativesQ = query(collection(db, 'operatives'), where('visibility', '==', 'operational'));
  unsubs.push(
    onSnapshot(
      operativesQ,
      (snap) => {
        const list: OperativeProfile[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            uid: String(data.uid || d.id),
            displayName: String(data.displayName || 'Operative'),
            callsign: String(data.callsign || 'CW-OP'),
            unitName: String(data.unitName || 'Response Unit'),
            role: (data.role as OperativeRole) || 'field_operative',
          };
        });
        handlers.onOperatives(list);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'operatives');
      },
    ),
  );

  return () => {
    unsubs.forEach((fn) => fn());
  };
}
