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
 if (err?.name === 'QuotaExceededError') {
   return new AppDbError(
     'El almacenamiento local está lleno. Exporta un respaldo desde Ajustes y libera espacio.',
     'QUOTA_EXCEEDED',
     err
   );
 }
 return new AppDbError(err?.message || 'Error al acceder a IndexedDB.', err?.name || 'DB_ERROR', err);
}

export function openDb() {
 if (dbPromise) return dbPromise;

 dbPromise = new Promise((resolve, reject) => {
   if (!('indexedDB' in window)) {
     reject(new AppDbError('Este navegador no soporta IndexedDB.', 'NO_IDB'));
     return;
   }

   const req = indexedDB.open(DB_NAME, DB_VERSION);

   req.onupgradeneeded = (event) => {
     const db = event.target.result;
     if (!db.objectStoreNames.contains(STORES.VEHICLES)) {
       const s = db.createObjectStore(STORES.VEHICLES, { keyPath: 'id', autoIncrement: true });
       s.createIndex('alias', 'alias', { unique: false });
       s.createIndex('type', 'type', { unique: false });
       s.createIndex('fuelType', 'fuelType', { unique: false });
       s.createIndex('active', 'active', { unique: false });
     }
     if (!db.objectStoreNames.contains(STORES.SERVICES)) {
       const s = db.createObjectStore(STORES.SERVICES, { keyPath: 'id', autoIncrement: true });
       s.createIndex('vehicleId', 'vehicleId', { unique: false });
       s.createIndex('date', 'date', { unique: false });
       s.createIndex('type', 'type', { unique: false });
       s.createIndex('category', 'category', { unique: false });
       s.createIndex('status', 'status', { unique: false });
       s.createIndex('partIds', 'partIds', { unique: false, multiEntry: true });
     }
     if (!db.objectStoreNames.contains(STORES.PARTS)) {
       const s = db.createObjectStore(STORES.PARTS, { keyPath: 'id', autoIncrement: true });
       s.createIndex('vehicleId', 'vehicleId', { unique: false });
       s.createIndex('date', 'date', { unique: false });
       s.createIndex('category', 'category', { unique: false });
     }
     if (!db.objectStoreNames.contains(STORES.FUEL_LOGS)) {
       const s = db.createObjectStore(STORES.FUEL_LOGS, { keyPath: 'id', autoIncrement: true });
       s.createIndex('vehicleId', 'vehicleId', { unique: false });
       s.createIndex('date', 'date', { unique: false });
       s.createIndex('fullTank', 'fullTank', { unique: false });
     }
   };

   req.onblocked = () => {
     const msg = 'Otra pestaña tiene una versión anterior abierta. Cierra las demás pestañas y recarga.';
     blockedListeners.forEach((cb) => cb(msg));
   };

   req.onerror = () => {
     dbPromise = null;
     reject(mapIdbError(req.error));
   };

   req.onsuccess = () => {
     const db = req.result;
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

   tx.oncomplete = () => { if (!settled) { settled = true; resolve(resultValue); } };
   tx.onerror = () => { if (!settled) { settled = true; reject(mapIdbError(tx.error)); } };
   tx.onabort = () => {
     if (!settled) {
       settled = true;
       reject(mapIdbError(tx.error || new AppDbError('Transacción cancelada.', 'ABORT_ERR')));
     }
   };

   Promise.resolve()
     .then(() => callback(tx))
     .then((val) => { resultValue = val; })
     .catch((err) => {
       if (!settled) {
         settled = true;
         try { tx.abort(); } catch { /* ya abortada */ }
         reject(mapIdbError(err));
       }
     });
 });
}

export const getAllFromStore = (store) =>
 runTransaction(store, 'readonly', (tx) => reqToPromise(tx.objectStore(store).getAll()));

export async function getByIdFromStore(store, id) {
 const numId = Number(id);
 if (!Number.isInteger(numId) || numId <= 0) return null;
 return runTransaction(store, 'readonly', (tx) => reqToPromise(tx.objectStore(store).get(numId)));
}

export const getByIndexFromStore = (store, indexName, value) =>
 runTransaction(store, 'readonly', (tx) => reqToPromise(tx.objectStore(store).index(indexName).getAll(value)));

/* --- LocalStorage (preferencias con prefijo vm.) --- */
const PREF_PREFIX = 'vm.';

export const DEFAULT_PREFERENCES = {
 theme: 'light',
 distanceUnit: 'km',
 currency: 'USD',
 dateFormat: 'DD/MM/YYYY',
 defaultVehicleId: 'all',
 lastPeriod: 'month',
 lastCustomRange: { start: '', end: '' },
 lastDashboardVehicleId: 'all',
 lastRoute: '#dashboard',
 dismissedInstallPrompt: false
};

const PREF_VALIDATORS = {
 theme: (v) => v === 'light' || v === 'dark',
 distanceUnit: (v) => v === 'km' || v === 'mi',
 currency: (v) => typeof v === 'string' && v.length === 3,
 dateFormat: (v) => ['DD/MM/YYYY', 'YYYY-MM-DD', 'MEDIUM'].includes(v),
 defaultVehicleId: (v) => v === 'all' || (Number.isInteger(v) && v > 0),
 lastPeriod: (v) => ['month', 'quarter', 'year', 'custom'].includes(v),
 lastCustomRange: (v) => v && typeof v === 'object' && typeof v.start === 'string' && typeof v.end === 'string',
 lastDashboardVehicleId: (v) => v === 'all' || (Number.isInteger(v) && v > 0),
 lastRoute: (v) => typeof v === 'string' && v.startsWith('#'),
 dismissedInstallPrompt: (v) => typeof v === 'boolean'
};

export function getPreference(key) {
 const fallback = DEFAULT_PREFERENCES[key];
 try {
   const raw = localStorage.getItem(`${PREF_PREFIX}${key}`);
   if (raw === null) return fallback;
   const parsed = JSON.parse(raw);
   return PREF_VALIDATORS[key] && !PREF_VALIDATORS[key](parsed) ? fallback : parsed;
 } catch {
   return fallback;
 }
}

export function setPreference(key, value) {
 if (!(key in DEFAULT_PREFERENCES)) return;
 if (PREF_VALIDATORS[key] && !PREF_VALIDATORS[key](value)) return;
 try {
   localStorage.setItem(`${PREF_PREFIX}${key}`, JSON.stringify(value));
 } catch { /* almacenamiento restringido */ }
 if (key === 'theme') applyTheme(value);
}

export function getPreferences() {
 const out = {};
 for (const key of Object.keys(DEFAULT_PREFERENCES)) out[key] = getPreference(key);
 return out;
}

export function setPreferences(partial = {}) {
 for (const [k, v] of Object.entries(partial)) setPreference(k, v);
}

export function applyTheme(theme = getPreference('theme')) {
 document.documentElement.setAttribute('data-theme', theme === 'dark' ? 'dark' : 'light');
}
