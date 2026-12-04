import {
 STORES, AppDbError, runTransaction, reqToPromise,
 getAllFromStore, getByIdFromStore, getByIndexFromStore, getPreference
} from './storage.js';
import { getVehicleAsset } from './vehicleCatalog.js';
import { compareRecordsDesc, roundMoney, toLocalIsoTimestamp, validateVehicle, validateFuelLog } from './utils.js';

/* --- Vehículos --- */
export async function getAllVehicles() {
 const list = await getAllFromStore(STORES.VEHICLES);
 return list.sort((a, b) => a.alias.localeCompare(b.alias, 'es', { sensitivity: 'base' }));
}

export async function getActiveVehicles() {
 return (await getAllVehicles()).filter((v) => v.active);
}

export const getVehicleById = (id) => getByIdFromStore(STORES.VEHICLES, id);

export async function recalculateVehicleOdometerInTx(tx, vehicleId) {
 const vStore = tx.objectStore(STORES.VEHICLES);
 const vehicle = await reqToPromise(vStore.get(vehicleId));
 if (!vehicle) return null;

 const [services, fuelLogs] = await Promise.all([
   reqToPromise(tx.objectStore(STORES.SERVICES).index('vehicleId').getAll(vehicleId)),
   reqToPromise(tx.objectStore(STORES.FUEL_LOGS).index('vehicleId').getAll(vehicleId))
 ]);

 let maxOdo = Number(vehicle.baseOdometer ?? vehicle.odometer ?? 0);
 for (const s of services) if (Number.isFinite(s.odometer) && s.odometer > maxOdo) maxOdo = s.odometer;
 for (const f of fuelLogs) if (Number.isFinite(f.odometer) && f.odometer > maxOdo) maxOdo = f.odometer;

 if (vehicle.odometer !== maxOdo) {
   vehicle.odometer = maxOdo;
   vehicle.updatedAt = toLocalIsoTimestamp();
   await reqToPromise(vStore.put(vehicle));
 }
 return vehicle;
}

export async function createVehicle(payload) {
 const existingVehicles = await getAllVehicles();
 const check = validateVehicle(payload, { existingVehicles, distanceUnit: getPreference('distanceUnit') });
 if (!check.valid) {
   const err = new AppDbError('Datos de vehículo inválidos.', 'VALIDATION_ERROR');
   err.fieldErrors = check.errors;
   throw err;
 }

 const now = toLocalIsoTimestamp();
 const odometer = Math.round(Number(payload.odometer));
 const record = {
   alias: payload.alias.trim(),
   brand: payload.brand.trim(),
   model: payload.model.trim(),
   year: Number(payload.year),
   plate: String(payload.plate || '').trim().toUpperCase(),
   type: payload.type,
   fuelType: payload.fuelType,
   odometer,
   baseOdometer: odometer,
   image: getVehicleAsset(payload.type),
   notes: String(payload.notes || '').trim(),
   active: true,
   createdAt: now,
   updatedAt: now
 };

 return runTransaction(STORES.VEHICLES, 'readwrite', async (tx) => {
   const id = await reqToPromise(tx.objectStore(STORES.VEHICLES).add(record));
   return { ...record, id };
 });
}

export async function updateVehicle(id, payload) {
 const existingVehicles = await getAllVehicles();
 const existing = existingVehicles.find((v) => v.id === Number(id));
 if (!existing) throw new AppDbError('El vehículo no existe.', 'NOT_FOUND');

 const check = validateVehicle(payload, {
   existingVehicle: existing, existingVehicles, distanceUnit: getPreference('distanceUnit')
 });
 if (!check.valid) {
   const err = new AppDbError('Datos de vehículo inválidos.', 'VALIDATION_ERROR');
   err.fieldErrors = check.errors;
   throw err;
 }

 const newOdo = Math.round(Number(payload.odometer));
 const updated = {
   ...existing,
   alias: payload.alias.trim(),
   brand: payload.brand.trim(),
   model: payload.model.trim(),
   year: Number(payload.year),
   plate: String(payload.plate || '').trim().toUpperCase(),
   type: payload.type,
   fuelType: payload.fuelType,
   odometer: newOdo,
   baseOdometer: Math.max(existing.baseOdometer ?? 0, newOdo),
   image: getVehicleAsset(payload.type),
   notes: String(payload.notes || '').trim(),
   updatedAt: toLocalIsoTimestamp()
 };

 return runTransaction(STORES.VEHICLES, 'readwrite', async (tx) => {
   await reqToPromise(tx.objectStore(STORES.VEHICLES).put(updated));
   return updated;
 });
}

export async function toggleVehicleActive(id) {
 const existingVehicles = await getAllVehicles();
 const existing = existingVehicles.find((v) => v.id === Number(id));
 if (!existing) throw new AppDbError('El vehículo no existe.', 'NOT_FOUND');

 const nextActive = !existing.active;
 if (nextActive && existing.plate) {
   const clash = existingVehicles.find((v) => v.active && v.id !== existing.id && v.plate === existing.plate);
   if (clash) {
     throw new AppDbError(`No se puede reactivar: la placa ${existing.plate} está en uso por "${clash.alias}".`, 'CONFLICT');
   }
 }

 const updated = { ...existing, active: nextActive, updatedAt: toLocalIsoTimestamp() };
 return runTransaction(STORES.VEHICLES, 'readwrite', async (tx) => {
   await reqToPromise(tx.objectStore(STORES.VEHICLES).put(updated));
   return updated;
 });
}

export async function getVehicleDeleteImpact(vehicleId) {
 const id = Number(vehicleId);
 return runTransaction([STORES.VEHICLES, STORES.SERVICES, STORES.PARTS, STORES.FUEL_LOGS], 'readonly', async (tx) => {
   const [vehicle, services, parts, fuelLogs] = await Promise.all([
     reqToPromise(tx.objectStore(STORES.VEHICLES).get(id)),
     reqToPromise(tx.objectStore(STORES.SERVICES).index('vehicleId').getAll(id)),
     reqToPromise(tx.objectStore(STORES.PARTS).index('vehicleId').getAll(id)),
     reqToPromise(tx.objectStore(STORES.FUEL_LOGS).index('vehicleId').getAll(id))
   ]);
   return { vehicle, servicesCount: services.length, partsCount: parts.length, fuelLogsCount: fuelLogs.length };
 });
}

export async function deleteVehicleCascade(vehicleId) {
 const id = Number(vehicleId);
 return runTransaction([STORES.VEHICLES, STORES.SERVICES, STORES.PARTS, STORES.FUEL_LOGS], 'readwrite', async (tx) => {
   const vStore = tx.objectStore(STORES.VEHICLES);
   const sStore = tx.objectStore(STORES.SERVICES);
   const pStore = tx.objectStore(STORES.PARTS);
   const fStore = tx.objectStore(STORES.FUEL_LOGS);

   if (!(await reqToPromise(vStore.get(id)))) throw new AppDbError('El vehículo no existe.', 'NOT_FOUND');

   const [services, parts, fuelLogs] = await Promise.all([
     reqToPromise(sStore.index('vehicleId').getAll(id)),
     reqToPromise(pStore.index('vehicleId').getAll(id)),
     reqToPromise(fStore.index('vehicleId').getAll(id))
   ]);

   for (const s of services) await reqToPromise(sStore.delete(s.id));
   for (const p of parts) await reqToPromise(pStore.delete(p.id));
   for (const f of fuelLogs) await reqToPromise(fStore.delete(f.id));
   await reqToPromise(vStore.delete(id));

   return { deletedServices: services.length, deletedParts: parts.length, deletedFuelLogs: fuelLogs.length };
 });
}

/* --- Cargas de combustible --- */
export async function getAllFuelLogs() {
 return (await getAllFromStore(STORES.FUEL_LOGS)).sort(compareRecordsDesc);
}

export async function getFuelLogsByVehicle(vehicleId) {
 return (await getByIndexFromStore(STORES.FUEL_LOGS, 'vehicleId', Number(vehicleId))).sort(compareRecordsDesc);
}

export const getFuelLogById = (id) => getByIdFromStore(STORES.FUEL_LOGS, id);

export async function createFuelLog(payload) {
 const vehicleId = Number(payload.vehicleId);
 return runTransaction([STORES.VEHICLES, STORES.FUEL_LOGS], 'readwrite', async (tx) => {
   const vStore = tx.objectStore(STORES.VEHICLES);
   const vehicle = await reqToPromise(vStore.get(vehicleId));
   const check = validateFuelLog(payload, { vehicle, distanceUnit: getPreference('distanceUnit') });
   if (!check.valid) {
     const err = new AppDbError('Datos de carga inválidos.', 'VALIDATION_ERROR');
     err.fieldErrors = check.errors;
     throw err;
   }

   const now = toLocalIsoTimestamp();
   const odometer = Math.round(Number(payload.odometer));
   const record = {
     vehicleId,
     date: payload.date,
     odometer,
     liters: Number(payload.liters),
     pricePerLiter: roundMoney(payload.pricePerLiter),
     totalCost: roundMoney(payload.totalCost),
     station: String(payload.station || '').trim(),
     fullTank: Boolean(payload.fullTank),
     notes: String(payload.notes || '').trim(),
     createdAt: now,
     updatedAt: now
   };

   const id = await reqToPromise(tx.objectStore(STORES.FUEL_LOGS).add(record));
   if (odometer > vehicle.odometer) {
     vehicle.odometer = odometer;
     vehicle.updatedAt = now;
     await reqToPromise(vStore.put(vehicle));
   }
   return { ...record, id };
 });
}

export async function updateFuelLog(id, payload) {
 const logId = Number(id);
 return runTransaction([STORES.VEHICLES, STORES.SERVICES, STORES.FUEL_LOGS], 'readwrite', async (tx) => {
   const fStore = tx.objectStore(STORES.FUEL_LOGS);
   const existing = await reqToPromise(fStore.get(logId));
   if (!existing) throw new AppDbError('La carga no existe.', 'NOT_FOUND');

   const vehicleId = Number(payload.vehicleId ?? existing.vehicleId);
   const vehicle = await reqToPromise(tx.objectStore(STORES.VEHICLES).get(vehicleId));
   const check = validateFuelLog(payload, {
     vehicle, existingLog: existing, distanceUnit: getPreference('distanceUnit')
   });
   if (!check.valid) {
     const err = new AppDbError('Datos de carga inválidos.', 'VALIDATION_ERROR');
     err.fieldErrors = check.errors;
     throw err;
   }

   const updated = {
     ...existing,
     vehicleId,
     date: payload.date,
     odometer: Math.round(Number(payload.odometer)),
     liters: Number(payload.liters),
     pricePerLiter: roundMoney(payload.pricePerLiter),
     totalCost: roundMoney(payload.totalCost),
     station: String(payload.station || '').trim(),
     fullTank: Boolean(payload.fullTank),
     notes: String(payload.notes || '').trim(),
     updatedAt: toLocalIsoTimestamp()
   };

   await reqToPromise(fStore.put(updated));
   await recalculateVehicleOdometerInTx(tx, vehicleId);
   if (existing.vehicleId !== vehicleId) await recalculateVehicleOdometerInTx(tx, existing.vehicleId);
   return updated;
 });
}

export async function deleteFuelLog(id) {
 const logId = Number(id);
 return runTransaction([STORES.VEHICLES, STORES.SERVICES, STORES.FUEL_LOGS], 'readwrite', async (tx) => {
   const fStore = tx.objectStore(STORES.FUEL_LOGS);
   const existing = await reqToPromise(fStore.get(logId));
   if (!existing) throw new AppDbError('La carga no existe.', 'NOT_FOUND');

   await reqToPromise(fStore.delete(logId));
   await recalculateVehicleOdometerInTx(tx, existing.vehicleId);
   return existing;
 });
}
