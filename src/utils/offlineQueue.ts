import type { EmergencyReport } from '../types/crisis';

const DB_NAME = 'crisisweave_offline_v1';
const STORE_NAME = 'report_outbox';
const LS_FALLBACK_KEY = 'crisisweave_offline_outbox_v1';

function openOfflineDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function readLocalStorageQueue(): EmergencyReport[] {
  try {
    const raw = localStorage.getItem(LS_FALLBACK_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as EmergencyReport[]) : [];
  } catch {
    return [];
  }
}

function writeLocalStorageQueue(items: EmergencyReport[]): void {
  try {
    localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

export async function enqueueOfflineReport(report: EmergencyReport): Promise<void> {
  const marked: EmergencyReport = { ...report, offlineQueued: true };
  const db = await openOfflineDb();
  if (!db) {
    const curr = readLocalStorageQueue().filter((r) => r.id !== marked.id);
    curr.push(marked);
    writeLocalStorageQueue(curr);
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(marked);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  }).catch(() => {
    const curr = readLocalStorageQueue().filter((r) => r.id !== marked.id);
    curr.push(marked);
    writeLocalStorageQueue(curr);
  });
}

export async function listOfflineReports(): Promise<EmergencyReport[]> {
  const db = await openOfflineDb();
  if (!db) {
    return readLocalStorageQueue();
  }
  return new Promise<EmergencyReport[]>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as EmergencyReport[]) || []);
      req.onerror = () => resolve(readLocalStorageQueue());
    } catch {
      resolve(readLocalStorageQueue());
    }
  });
}

export async function removeOfflineReport(reportId: string): Promise<void> {
  const db = await openOfflineDb();
  if (!db) {
    writeLocalStorageQueue(readLocalStorageQueue().filter((r) => r.id !== reportId));
    return;
  }
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(reportId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function clearOfflineQueue(): Promise<void> {
  const db = await openOfflineDb();
  writeLocalStorageQueue([]);
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
