const DB_NAME = "jetnote";
const DB_VERSION = 1;
let dbPromise = null;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("scores")) {
        const store = db.createObjectStore("scores", { keyPath: "id" });
        store.createIndex("updatedAt", "updatedAt");
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

export async function getScore(id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("scores", "readonly");
    const req = tx.objectStore("scores").get(id);
    req.onsuccess = () => resolve(req.result ?? null);
    req.onerror = () => reject(req.error);
  });
}

export async function saveScore(score) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("scores", "readwrite");
    tx.objectStore("scores").put(score);
    tx.oncomplete = () => resolve(score);
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteScore(id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("scores", "readwrite");
    tx.objectStore("scores").delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function listScores() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const store = db.transaction("scores", "readonly").objectStore("scores");
    const req = store.index("updatedAt").getAll();
    req.onsuccess = () =>
      resolve((req.result ?? []).sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0)));
    req.onerror = () => reject(req.error);
  });
}

export function uidScore() {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `score-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}
