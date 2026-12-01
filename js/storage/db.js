export const DB_NAME = 'vehicle-maintenance-db';
export const DB_VERSION = 1;

export const STORES = {
  VEHICLES: 'vehicles',
  SERVICES: 'services',
  PARTS: 'parts',
  FUEL_LOGS: 'fuelLogs'
};

export class AppDbError extends Error {
  constructor(message, code = 'DB_ERROR', originalError = null) {
    super(message);
    this.name = 'AppDbError';
    this.code = code;
    this.originalError = originalError;
  }
}

let dbPromise = null;
const versionChangeListeners = new Set();
const blockedListeners = new Set();

export function onDbVersionChange(cb) {
  versionChangeListeners.add(cb);
  return () => versionChangeListeners.delete(cb);
}

export function onDbBlocked(cb) {
  blockedListeners.add(cb);
  return () => blockedListeners.delete(cb);
}

export function mapIdbError(err) {
  if (err instanceof AppDbError) return err;
  const name = err?.name || '';
  if (name === 'QuotaExceededError') {
    return new AppDbError(
      'El almacenamiento local está lleno. Exporta un respaldo desde Ajustes y libera espacio.',
      'QUOTA_EXCEEDED',
      err
    );
  }
  return new AppDbError(
    err?.message || 'Error al acceder a la base de datos local (IndexedDB).',
    name || 'DB_ERROR',
    err
  );
}

export function openDb() {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) {
      reject(new AppDbError('Este navegador no soporta IndexedDB.', 'NO_IDB'));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = event.target.result;

      if (!db.objectStoreNames.contains(STORES.VEHICLES)) {
        const store = db.createObjectStore(STORES.VEHICLES, { keyPath: 'id', autoIncrement: true });
        store.createIndex('alias', 'alias', { unique: false });
        store.createIndex('type', 'type', { unique: false });
        store.createIndex('fuelType', 'fuelType', { unique: false });
        store.createIndex('active', 'active', { unique: false });
      }

      if (!db.objectStoreNames.contains(STORES.SERVICES)) {
        const store = db.createObjectStore(STORES.SERVICES, { keyPath: 'id', autoIncrement: true });
        store.createIndex('vehicleId', 'vehicleId', { unique: false });
        store.createIndex('date', 'date', { unique: false });
        store.createIndex('type', 'type', { unique: false });
        store.createIndex('category', 'category', { unique: false });
        store.createIndex('status', 'status', { unique: false });
        store.createIndex('partIds', 'partIds', { unique: false, multiEntry: true });
      }

      if (!db.objectStoreNames.contains(STORES.PARTS)) {
        const store = db.createObjectStore(STORES.PARTS, { keyPath: 'id', autoIncrement: true });
        store.createIndex('vehicleId', 'vehicleId', { unique: false });
        store.createIndex('date', 'date', { unique: false });
        store.createIndex('category', 'category', { unique: false });
      }

      if (!db.objectStoreNames.contains(STORES.FUEL_LOGS)) {
        const store = db.createObjectStore(STORES.FUEL_LOGS, { keyPath: 'id', autoIncrement: true });
        store.createIndex('vehicleId', 'vehicleId', { unique: false });
        store.createIndex('date', 'date', { unique: false });
        store.createIndex('fullTank', 'fullTank', { unique: false });
      }
    };

    request.onblocked = () => {
      const msg = 'Otra pestaña tiene una versión anterior abierta. Cierra las demás pestañas y recarga.';
      blockedListeners.forEach((cb) => cb(msg));
    };

    request.onerror = () => {
      dbPromise = null;
      reject(mapIdbError(request.error));
    };

    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
        const msg = 'La base de datos se actualizó en otra pestaña. Recarga la página para continuar.';
        versionChangeListeners.forEach((cb) => cb(msg));
      };
      resolve(db);
    };
  });

  return dbPromise;
}

export function reqToPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(mapIdbError(request.error));
  });
}

export async function runTransaction(storeNames, mode, callback) {
  const db = await openDb();
  const names = Array.isArray(storeNames) ? storeNames : [storeNames];

  return new Promise((resolve, reject) => {
    let settled = false;
    let resultValue;

    const tx = db.transaction(names, mode);

    tx.oncomplete = () => {
      if (!settled) {
        settled = true;
        resolve(resultValue);
      }
    };

    tx.onerror = () => {
      if (!settled) {
        settled = true;
        reject(mapIdbError(tx.error));
      }
    };

    tx.onabort = () => {
      if (!settled) {
        settled = true;
        reject(mapIdbError(tx.error || new AppDbError('Transacción cancelada.', 'ABORT_ERR')));
      }
    };

    Promise.resolve()
      .then(() => callback(tx))
      .then((val) => {
        resultValue = val;
      })
      .catch((err) => {
        if (!settled) {
          settled = true;
          try { tx.abort(); } catch { /* ya abortada */ }
          reject(mapIdbError(err));
        }
      });
  });
}

export async function getAllFromStore(storeName) {
  return runTransaction(storeName, 'readonly', (tx) =>
    reqToPromise(tx.objectStore(storeName).getAll())
  );
}

export async function getByIdFromStore(storeName, id) {
  const numericId = Number(id);
  if (!Number.isInteger(numericId) || numericId <= 0) return null;
  return runTransaction(storeName, 'readonly', (tx) =>
    reqToPromise(tx.objectStore(storeName).get(numericId))
  );
}

export async function getByIndexFromStore(storeName, indexName, value) {
  return runTransaction(storeName, 'readonly', (tx) =>
    reqToPromise(tx.objectStore(storeName).index(indexName).getAll(value))
  );
}