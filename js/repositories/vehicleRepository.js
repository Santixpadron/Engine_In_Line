import {
  STORES,
  AppDbError,
  runTransaction,
  reqToPromise,
  getAllFromStore,
  getByIdFromStore
} from '../storage/db.js';
import { getVehicleAsset } from '../data/vehicleCatalog.js';
import { toLocalIsoTimestamp } from '../utils/format.js';
import { validateVehicle } from '../utils/validators.js';
import { getPreference } from '../storage/preferences.js';

export async function getAllVehicles() {
  const list = await getAllFromStore(STORES.VEHICLES);
  return list.sort((a, b) => a.alias.localeCompare(b.alias, 'es', { sensitivity: 'base' }));
}

export async function getActiveVehicles() {
  const all = await getAllVehicles();
  return all.filter((v) => v.active);
}

export async function getVehicleById(id) {
  return getByIdFromStore(STORES.VEHICLES, id);
}

export async function recalculateVehicleOdometerInTx(tx, vehicleId) {
  const vehicleStore = tx.objectStore(STORES.VEHICLES);
  const serviceStore = tx.objectStore(STORES.SERVICES);
  const fuelStore = tx.objectStore(STORES.FUEL_LOGS);

  const vehicle = await reqToPromise(vehicleStore.get(vehicleId));
  if (!vehicle) return null;

  const [services, fuelLogs] = await Promise.all([
    reqToPromise(serviceStore.index('vehicleId').getAll(vehicleId)),
    reqToPromise(fuelStore.index('vehicleId').getAll(vehicleId))
  ]);

  let maxOdometer = Number(vehicle.baseOdometer ?? vehicle.odometer ?? 0);
  for (const s of services) {
    if (Number.isFinite(s.odometer) && s.odometer > maxOdometer) maxOdometer = s.odometer;
  }
  for (const f of fuelLogs) {
    if (Number.isFinite(f.odometer) && f.odometer > maxOdometer) maxOdometer = f.odometer;
  }

  if (vehicle.odometer !== maxOdometer) {
    vehicle.odometer = maxOdometer;
    vehicle.updatedAt = toLocalIsoTimestamp();
    await reqToPromise(vehicleStore.put(vehicle));
  }
  return vehicle;
}

export async function createVehicle(payload) {
  const existingVehicles = await getAllVehicles();
  const check = validateVehicle(payload, {
    existingVehicles,
    distanceUnit: getPreference('distanceUnit')
  });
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
    existingVehicle: existing,
    existingVehicles,
    distanceUnit: getPreference('distanceUnit')
  });
  if (!check.valid) {
    const err = new AppDbError('Datos de vehículo inválidos.', 'VALIDATION_ERROR');
    err.fieldErrors = check.errors;
    throw err;
  }

  const newOdometer = Math.round(Number(payload.odometer));
  const updated = {
    ...existing,
    alias: payload.alias.trim(),
    brand: payload.brand.trim(),
    model: payload.model.trim(),
    year: Number(payload.year),
    plate: String(payload.plate || '').trim().toUpperCase(),
    type: payload.type,
    fuelType: payload.fuelType,
    odometer: newOdometer,
    baseOdometer: Math.max(existing.baseOdometer ?? 0, newOdometer),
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
    const clash = existingVehicles.find(
      (v) => v.active && v.id !== existing.id && v.plate === existing.plate
    );
    if (clash) {
      throw new AppDbError(
        `No se puede reactivar: la placa ${existing.plate} ya está en uso por "${clash.alias}".`,
        'CONFLICT'
      );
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
  return runTransaction(
    [STORES.VEHICLES, STORES.SERVICES, STORES.PARTS, STORES.FUEL_LOGS],
    'readonly',
    async (tx) => {
      const [vehicle, services, parts, fuelLogs] = await Promise.all([
        reqToPromise(tx.objectStore(STORES.VEHICLES).get(id)),
        reqToPromise(tx.objectStore(STORES.SERVICES).index('vehicleId').getAll(id)),
        reqToPromise(tx.objectStore(STORES.PARTS).index('vehicleId').getAll(id)),
        reqToPromise(tx.objectStore(STORES.FUEL_LOGS).index('vehicleId').getAll(id))
      ]);
      return {
        vehicle,
        servicesCount: services.length,
        partsCount: parts.length,
        fuelLogsCount: fuelLogs.length
      };
    }
  );
}

export async function deleteVehicleCascade(vehicleId) {
  const id = Number(vehicleId);
  return runTransaction(
    [STORES.VEHICLES, STORES.SERVICES, STORES.PARTS, STORES.FUEL_LOGS],
    'readwrite',
    async (tx) => {
      const vStore = tx.objectStore(STORES.VEHICLES);
      const sStore = tx.objectStore(STORES.SERVICES);
      const pStore = tx.objectStore(STORES.PARTS);
      const fStore = tx.objectStore(STORES.FUEL_LOGS);

      const vehicle = await reqToPromise(vStore.get(id));
      if (!vehicle) throw new AppDbError('El vehículo no existe.', 'NOT_FOUND');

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
    }
  );
}