import { STORES, AppDbError, runTransaction, reqToPromise, getPreferences, setPreferences } from './storage.js';
import { toLocalIsoTimestamp, toLocalIsoDateTime } from './utils.js';
import { VEHICLE_TYPES, FUEL_TYPES, SERVICE_CATEGORIES, PART_CATEGORIES, getVehicleAsset } from './vehicleCatalog.js';

export const SCHEMA_VERSION = 1;
export const APP_ID = 'vehicle-maintenance';

export async function exportBackup() {
 const data = await runTransaction(
   [STORES.VEHICLES, STORES.SERVICES, STORES.PARTS, STORES.FUEL_LOGS],
   'readonly',
   async (tx) => {
     const [vehicles, services, parts, fuelLogs] = await Promise.all([
       reqToPromise(tx.objectStore(STORES.VEHICLES).getAll()),
       reqToPromise(tx.objectStore(STORES.SERVICES).getAll()),
       reqToPromise(tx.objectStore(STORES.PARTS).getAll()),
       reqToPromise(tx.objectStore(STORES.FUEL_LOGS).getAll())
     ]);
     return { vehicles, services, parts, fuelLogs };
   }
 );

 const prefs = getPreferences();
 return {
   schemaVersion: SCHEMA_VERSION,
   app: APP_ID,
   exportedAt: toLocalIsoTimestamp(),
   preferences: {
     theme: prefs.theme,
     distanceUnit: prefs.distanceUnit,
     currency: prefs.currency,
     dateFormat: prefs.dateFormat
   },
   data
 };
}

const isNonEmptyString = (value, max) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;
const isOptionalString = (value) => value === undefined || value === null || typeof value === 'string';
const isMoneyValue = (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const isIntegerValue = (value, min, max = Number.MAX_SAFE_INTEGER) => Number.isInteger(value) && value >= min && value <= max;
const isIsoDateTime = (value) => typeof value === 'string'
  && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(value)
  && !Number.isNaN(new Date(value).getTime());
const isIsoDate = (value) => typeof value === 'string'
  && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && !Number.isNaN(new Date(`${value}T00:00`).getTime());

function validateVehicleRecord(v) {
  if (!isNonEmptyString(v.alias, 40)) return `Vehículo #${v.id}: alias inválido (1–40 caracteres).`;
  if (!isNonEmptyString(v.brand, 40)) return `Vehículo #${v.id}: marca inválida (1–40 caracteres).`;
  if (!isNonEmptyString(v.model, 40)) return `Vehículo #${v.id}: modelo inválido (1–40 caracteres).`;
  if (!isIntegerValue(v.year, 1950, new Date().getFullYear() + 1)) return `Vehículo #${v.id}: año inválido.`;
  if (!VEHICLE_TYPES.includes(v.type)) return `Vehículo #${v.id}: tipo inválido.`;
  if (!FUEL_TYPES.includes(v.fuelType)) return `Vehículo #${v.id}: combustible inválido.`;
  if (!isIntegerValue(v.odometer, 0, 9999999)) return `Vehículo #${v.id}: odómetro inválido.`;
  if (v.baseOdometer !== undefined && !isIntegerValue(v.baseOdometer, 0, 9999999)) return `Vehículo #${v.id}: odómetro base inválido.`;
  if (!isOptionalString(v.plate) || (typeof v.plate === 'string' && !/^[A-Za-z0-9]{0,12}$/.test(v.plate))) return `Vehículo #${v.id}: placa inválida.`;
  if (!isOptionalString(v.image) || !isOptionalString(v.notes)) return `Vehículo #${v.id}: texto opcional inválido.`;
  if (typeof v.active !== 'boolean') return `Vehículo #${v.id}: estado activo inválido.`;
  if (!isIsoDateTime(v.createdAt) || !isIsoDateTime(v.updatedAt)) return `Vehículo #${v.id}: fechas de auditoría inválidas.`;
  return null;
}

function validateServiceRecord(s) {
  if (!isIntegerValue(s.vehicleId, 1)) return `Servicio #${s.id}: vehículo inválido.`;
  if (!['maintenance', 'repair'].includes(s.type)) return `Servicio #${s.id}: tipo inválido.`;
  if (!SERVICE_CATEGORIES.includes(s.category)) return `Servicio #${s.id}: categoría inválida.`;
  if (!isIsoDateTime(s.date)) return `Servicio #${s.id}: fecha inválida.`;
  if (!isIntegerValue(s.odometer, 0, 9999999)) return `Servicio #${s.id}: odómetro inválido.`;
  if (!Array.isArray(s.tasks)) return `Servicio #${s.id}: lista de tareas inválida.`;
  for (const [i, t] of s.tasks.entries()) {
    if (!t || typeof t !== 'object') return `Servicio #${s.id}: tarea #${i + 1} inválida.`;
    if (typeof t.name !== 'string') return `Servicio #${s.id}: nombre de tarea #${i + 1} inválido.`;
    if (!isMoneyValue(t.cost ?? 0)) return `Servicio #${s.id}: costo de tarea #${i + 1} inválido (≥ 0).`;
    if (!isOptionalString(t.notes)) return `Servicio #${s.id}: notas de tarea #${i + 1} inválidas.`;
  }
  if (!Array.isArray(s.partIds) || s.partIds.some((pid) => !isIntegerValue(pid, 1))) return `Servicio #${s.id}: lista de repuestos inválida.`;
  if (!isMoneyValue(s.laborCost ?? 0)) return `Servicio #${s.id}: mano de obra inválida (≥ 0).`;
  if (!['completed', 'pending'].includes(s.status)) return `Servicio #${s.id}: estado inválido.`;
  if (s.completedAt !== null && s.completedAt !== undefined && !isIsoDateTime(s.completedAt)) return `Servicio #${s.id}: fecha de finalización inválida.`;
  if (!isOptionalString(s.workshop) || !isOptionalString(s.description) || !isOptionalString(s.notes)) return `Servicio #${s.id}: texto opcional inválido.`;
  if (!isIsoDateTime(s.createdAt) || !isIsoDateTime(s.updatedAt)) return `Servicio #${s.id}: fechas de auditoría inválidas.`;
  return null;
}

function validatePartRecord(p) {
  if (p.vehicleId !== null && p.vehicleId !== undefined && !isIntegerValue(p.vehicleId, 1)) return `Repuesto #${p.id}: vehículo inválido.`;
  if (!isIsoDate(p.date)) return `Repuesto #${p.id}: fecha inválida.`;
  if (!isNonEmptyString(p.name, 60)) return `Repuesto #${p.id}: nombre inválido (1–60 caracteres).`;
  if (!PART_CATEGORIES.includes(p.category)) return `Repuesto #${p.id}: categoría inválida.`;
  if (!isIntegerValue(p.quantity, 1, 99999)) return `Repuesto #${p.id}: cantidad inválida.`;
  if (!isMoneyValue(p.unitCost ?? 0) || !isMoneyValue(p.totalCost ?? 0)) return `Repuesto #${p.id}: costos inválidos (≥ 0).`;
  if (!isOptionalString(p.brand) || !isOptionalString(p.partNumber) || !isOptionalString(p.supplier) || !isOptionalString(p.notes)) return `Repuesto #${p.id}: texto opcional inválido.`;
  if (!isIsoDateTime(p.createdAt) || !isIsoDateTime(p.updatedAt)) return `Repuesto #${p.id}: fechas de auditoría inválidas.`;
  return null;
}

function validateFuelLogRecord(f) {
  if (!isIntegerValue(f.vehicleId, 1)) return `Carga #${f.id}: vehículo inválido.`;
  if (!isIsoDateTime(f.date)) return `Carga #${f.id}: fecha inválida.`;
  if (!isIntegerValue(f.odometer, 0, 9999999)) return `Carga #${f.id}: odómetro inválido.`;
  if (typeof f.liters !== 'number' || !Number.isFinite(f.liters) || f.liters <= 0 || f.liters > 500) return `Carga #${f.id}: litros inválidos (> 0 y ≤ 500).`;
  if (!isMoneyValue(f.pricePerLiter) || !isMoneyValue(f.totalCost)) return `Carga #${f.id}: costos inválidos (≥ 0).`;
  if (typeof f.fullTank !== 'boolean') return `Carga #${f.id}: tanque lleno inválido.`;
  if (!isOptionalString(f.station) || !isOptionalString(f.notes)) return `Carga #${f.id}: texto opcional inválido.`;
  if (!isIsoDateTime(f.createdAt) || !isIsoDateTime(f.updatedAt)) return `Carga #${f.id}: fechas de auditoría inválidas.`;
  return null;
}
export function validateBackupPayload(payload) {
 if (!payload || typeof payload !== 'object') return { valid: false, error: 'El archivo no es un objeto JSON válido.' };
 if (payload.app !== APP_ID) return { valid: false, error: 'El archivo no corresponde a "vehicle-maintenance".' };
 if (payload.schemaVersion !== SCHEMA_VERSION) {
   return { valid: false, error: `Versión de esquema desconocida (${payload.schemaVersion}). Se requiere versión ${SCHEMA_VERSION}.` };
 }

 const { data } = payload;
 if (!data || !Array.isArray(data.vehicles) || !Array.isArray(data.services) || !Array.isArray(data.parts) || !Array.isArray(data.fuelLogs)) {
   return { valid: false, error: 'Estructura incompleta: faltan colecciones de datos.' };
 }

 const collectIds = (items, label) => {
   const ids = new Set();
   for (const item of items) {
     if (!item || typeof item !== 'object' || !Number.isInteger(item.id) || item.id <= 0) {
       return { error: `Registro inválido o sin ID entero positivo en ${label}.` };
     }
     if (ids.has(item.id)) return { error: `ID duplicado (#${item.id}) en ${label}.` };
     ids.add(item.id);
   }
   return { ids };
 };

 const vRes = collectIds(data.vehicles, 'vehicles'); if (vRes.error) return { valid: false, error: vRes.error };
 const sRes = collectIds(data.services, 'services'); if (sRes.error) return { valid: false, error: sRes.error };
 const pRes = collectIds(data.parts, 'parts');       if (pRes.error) return { valid: false, error: pRes.error };
 const fRes = collectIds(data.fuelLogs, 'fuelLogs'); if (fRes.error) return { valid: false, error: fRes.error };

  for (const v of data.vehicles) { const e = validateVehicleRecord(v); if (e) return { valid: false, error: e }; }
  for (const s of data.services) { const e = validateServiceRecord(s); if (e) return { valid: false, error: e }; }
  for (const p of data.parts) { const e = validatePartRecord(p); if (e) return { valid: false, error: e }; }
  for (const f of data.fuelLogs) { const e = validateFuelLogRecord(f); if (e) return { valid: false, error: e }; }

 const partsMap = new Map(data.parts.map((p) => [p.id, p]));
 const usedPartIds = new Set();

 for (const p of data.parts) {
   if (p.vehicleId != null && !vRes.ids.has(p.vehicleId)) {
     return { valid: false, error: `Repuesto #${p.id} apunta a un vehículo inexistente (#${p.vehicleId}).` };
   }
 }
 for (const f of data.fuelLogs) {
   if (!vRes.ids.has(f.vehicleId)) {
     return { valid: false, error: `Carga #${f.id} apunta a un vehículo inexistente (#${f.vehicleId}).` };
   }
 }
 for (const s of data.services) {
   if (!vRes.ids.has(s.vehicleId)) {
     return { valid: false, error: `Servicio #${s.id} apunta a un vehículo inexistente (#${s.vehicleId}).` };
   }
   for (const pid of Array.isArray(s.partIds) ? s.partIds : []) {
     const part = partsMap.get(pid);
     if (!part) return { valid: false, error: `Servicio #${s.id} referencia un repuesto inexistente (#${pid}).` };
     if (usedPartIds.has(pid)) return { valid: false, error: `El repuesto #${pid} está asociado a más de un servicio.` };
     if (part.vehicleId != null && part.vehicleId !== s.vehicleId) {
       return { valid: false, error: `El repuesto #${pid} pertenece a otro vehículo.` };
     }
     usedPartIds.add(pid);
   }
 }

 if (payload.preferences !== undefined && (payload.preferences === null || typeof payload.preferences !== 'object')) {
   return { valid: false, error: 'Las preferencias del respaldo tienen un tipo inválido.' };
 }
 if (payload.preferences) {
   const pref = payload.preferences;
   if (pref.theme !== undefined && !['light', 'dark'].includes(pref.theme)) return { valid: false, error: 'Preferencia de tema inválida.' };
   if (pref.distanceUnit !== undefined && !['km', 'mi'].includes(pref.distanceUnit)) return { valid: false, error: 'Preferencia de unidad inválida.' };
   if (pref.currency !== undefined && (typeof pref.currency !== 'string' || pref.currency.length !== 3)) return { valid: false, error: 'Preferencia de moneda inválida.' };
   if (pref.dateFormat !== undefined && !['DD/MM/YYYY', 'YYYY-MM-DD', 'MEDIUM'].includes(pref.dateFormat)) return { valid: false, error: 'Preferencia de formato de fecha inválida.' };
 }

 return {
   valid: true,
   summary: {
     vehicles: data.vehicles.length,
     services: data.services.length,
     parts: data.parts.length,
     fuelLogs: data.fuelLogs.length,
     hasPreferences: Boolean(payload.preferences && typeof payload.preferences === 'object')
   }
 };
}

export async function importBackup(payload, { applyPreferences = false } = {}) {
 const check = validateBackupPayload(payload);
 if (!check.valid) throw new AppDbError(check.error, 'INVALID_BACKUP');

 await runTransaction(
   [STORES.VEHICLES, STORES.SERVICES, STORES.PARTS, STORES.FUEL_LOGS],
   'readwrite',
   async (tx) => {
     const entries = [
       [STORES.VEHICLES, payload.data.vehicles],
       [STORES.SERVICES, payload.data.services],
       [STORES.PARTS, payload.data.parts],
       [STORES.FUEL_LOGS, payload.data.fuelLogs]
     ];
     for (const [name] of entries) await reqToPromise(tx.objectStore(name).clear());
     for (const [name, list] of entries) {
       const store = tx.objectStore(name);
       for (const item of list) await reqToPromise(store.put(item));
     }
   }
 );

 if (applyPreferences && payload.preferences) {
   setPreferences({
     theme: payload.preferences.theme,
     distanceUnit: payload.preferences.distanceUnit,
     currency: payload.preferences.currency,
     dateFormat: payload.preferences.dateFormat
   });
 }
 return check.summary;
}

export async function clearAllData() {
 await runTransaction(
   [STORES.VEHICLES, STORES.SERVICES, STORES.PARTS, STORES.FUEL_LOGS],
   'readwrite',
   async (tx) => {
     await Promise.all([
       reqToPromise(tx.objectStore(STORES.VEHICLES).clear()),
       reqToPromise(tx.objectStore(STORES.SERVICES).clear()),
       reqToPromise(tx.objectStore(STORES.PARTS).clear()),
       reqToPromise(tx.objectStore(STORES.FUEL_LOGS).clear())
     ]);
   }
 );
}

export async function seedSampleData() {
 const now = new Date();
 const daysAgo = (d) => toLocalIsoDateTime(new Date(now.getTime() - d * 86400000));
 const ts = toLocalIsoTimestamp(now);

 return importBackup({
   schemaVersion: SCHEMA_VERSION,
   app: APP_ID,
   exportedAt: ts,
   data: {
     vehicles: [
       {
         id: 1, alias: 'El Corolla', brand: 'Toyota', model: 'Corolla', year: 2019,
         plate: 'AB123CD', type: 'Sedán', fuelType: 'Gasolina', odometer: 86200,
         baseOdometer: 84000, image: getVehicleAsset('Sedán'), notes: 'Uso diario en ciudad.',
         active: true, createdAt: ts, updatedAt: ts
       },
       {
         id: 2, alias: 'La Explorer', brand: 'Ford', model: 'Explorer', year: 2012,
         plate: 'XY987ZT', type: 'SUV', fuelType: 'Gasolina', odometer: 142500,
         baseOdometer: 141000, image: getVehicleAsset('SUV'), notes: 'Viajes familiares.',
         active: true, createdAt: ts, updatedAt: ts
       }
     ],
     parts: [
       {
         id: 1, vehicleId: 1, date: daysAgo(14).slice(0, 10), name: 'Filtro de aceite OEM',
         category: 'Repuesto', brand: 'Toyota', partNumber: '90915-YZZF2', quantity: 1,
         unitCost: 14, totalCost: 14, supplier: 'Repuestos Central', notes: '', createdAt: ts, updatedAt: ts
       },
       {
         id: 2, vehicleId: 1, date: daysAgo(14).slice(0, 10), name: 'Aceite sintético 5W-30 (4L)',
         category: 'Consumible', brand: 'Mobil 1', partNumber: 'M1-5W30', quantity: 1,
         unitCost: 42, totalCost: 42, supplier: 'Lubricantes Sur', notes: '', createdAt: ts, updatedAt: ts
       },
       {
         id: 3, vehicleId: 2, date: daysAgo(6).slice(0, 10), name: 'Pastillas de freno delanteras',
         category: 'Repuesto', brand: 'Brembo', partNumber: 'P24-061', quantity: 1,
         unitCost: 68, totalCost: 65, supplier: 'Frenos Express', notes: 'Descuento en factura', createdAt: ts, updatedAt: ts
       },
       {
         id: 4, vehicleId: 1, date: daysAgo(2).slice(0, 10), name: 'Escobillas limpiaparabrisas',
         category: 'Accesorio', brand: 'Bosch', partNumber: 'A863S', quantity: 2,
         unitCost: 15, totalCost: 30, supplier: 'AutoPartes 24', notes: 'Por instalar', createdAt: ts, updatedAt: ts
       }
     ],
     services: [
       {
         id: 1, vehicleId: 1, type: 'maintenance', category: 'Fluidos', date: daysAgo(14),
         odometer: 85100, workshop: 'Taller Don Pedro', description: 'Cambio de aceite y revisión de niveles',
         tasks: [{ name: 'Cambio de aceite y filtro', cost: 25, notes: 'Sin fugas' }],
         partIds: [1, 2], laborCost: 0, status: 'completed', completedAt: daysAgo(14),
         notes: 'Próximo cambio a los 90.000 km', createdAt: ts, updatedAt: ts
       },
       {
         id: 2, vehicleId: 2, type: 'repair', category: 'Frenos', date: daysAgo(6),
         odometer: 142100, workshop: 'Frenos del Norte', description: 'Chillido al frenar en bajadas',
         tasks: [{ name: 'Rectificación de discos delanteros', cost: 40, notes: '' }],
         partIds: [3], laborCost: 35, status: 'completed', completedAt: daysAgo(6),
         notes: '', createdAt: ts, updatedAt: ts
       },
       {
         id: 3, vehicleId: 1, type: 'maintenance', category: 'Neumáticos', date: daysAgo(-3),
         odometer: 86200, workshop: 'Serviteca Norte', description: 'Alineación y balanceo programado',
         tasks: [{ name: 'Alineación y rotación', cost: 30, notes: '' }],
         partIds: [], laborCost: 0, status: 'pending', completedAt: null,
         notes: 'Cita confirmada', createdAt: ts, updatedAt: ts
       }
     ],
     fuelLogs: [
       { id: 1, vehicleId: 1, date: daysAgo(40), odometer: 84400, liters: 40, pricePerLiter: 0.5, totalCost: 20, station: 'E/S Del Lago', fullTank: true, notes: 'Tanque base', createdAt: ts, updatedAt: ts },
       { id: 2, vehicleId: 1, date: daysAgo(20), odometer: 85000, liters: 38, pricePerLiter: 0.5, totalCost: 19, station: 'E/S Del Lago', fullTank: true, notes: '', createdAt: ts, updatedAt: ts },
       { id: 3, vehicleId: 1, date: daysAgo(10), odometer: 85450, liters: 20, pricePerLiter: 0.5, totalCost: 10, station: 'E/S Norte', fullTank: false, notes: 'Carga parcial', createdAt: ts, updatedAt: ts },
       { id: 4, vehicleId: 1, date: daysAgo(3), odometer: 86200, liters: 42, pricePerLiter: 0.5, totalCost: 21, station: 'E/S Del Lago', fullTank: true, notes: '', createdAt: ts, updatedAt: ts },
       { id: 5, vehicleId: 2, date: daysAgo(35), odometer: 141400, liters: 55, pricePerLiter: 0.5, totalCost: 27.5, station: 'E/S Sur', fullTank: true, notes: '', createdAt: ts, updatedAt: ts },
       { id: 6, vehicleId: 2, date: daysAgo(4), odometer: 142500, liters: 68, pricePerLiter: 0.5, totalCost: 34, station: 'E/S Sur', fullTank: true, notes: '', createdAt: ts, updatedAt: ts }
     ]
   }
 });
}
