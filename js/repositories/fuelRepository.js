import {
  STORES,
  AppDbError,
  runTransaction,
  reqToPromise,
  getAllFromStore,
  getByIdFromStore,
  getByIndexFromStore
} from '../storage/db.js';
import { compareRecordsDesc, roundMoney, toLocalIsoTimestamp } from '../utils/format.js';
import { validateFuelLog } from '../utils/validators.js';
import { getPreference } from '../storage/preferences.js';
import { recalculateVehicleOdometerInTx } from './vehicleRepository.js';

export async function getAllFuelLogs() {
  const logs = await getAllFromStore(STORES.FUEL_LOGS);
  return logs.sort(compareRecordsDesc);
}

export async function getFuelLogsByVehicle(vehicleId) {
  const logs = await getByIndexFromStore(STORES.FUEL_LOGS, 'vehicleId', Number(vehicleId));
  return logs.sort(compareRecordsDesc);
}

export async function getFuelLogById(id) {
  return getByIdFromStore(STORES.FUEL_LOGS, id);
}

export async function createFuelLog(payload) {
  const vehicleId = Number(payload.vehicleId);
  return runTransaction(
    [STORES.VEHICLES, STORES.FUEL_LOGS],
    'readwrite',
    async (tx) => {
      const vStore = tx.objectStore(STORES.VEHICLES);
      const fStore = tx.objectStore(STORES.FUEL_LOGS);

      const vehicle = await reqToPromise(vStore.get(vehicleId));
      const check = validateFuelLog(payload, {
        vehicle,
        distanceUnit: getPreference('distanceUnit')
      });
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

      const id = await reqToPromise(fStore.add(record));
      if (odometer > vehicle.odometer) {
        vehicle.odometer = odometer;
        vehicle.updatedAt = now;
        await reqToPromise(vStore.put(vehicle));
      }

      return { ...record, id };
    }
  );
}

export async function updateFuelLog(id, payload) {
  const logId = Number(id);
  return runTransaction(
    [STORES.VEHICLES, STORES.SERVICES, STORES.FUEL_LOGS],
    'readwrite',
    async (tx) => {
      const vStore = tx.objectStore(STORES.VEHICLES);
      const fStore = tx.objectStore(STORES.FUEL_LOGS);

      const existing = await reqToPromise(fStore.get(logId));
      if (!existing) throw new AppDbError('La carga no existe.', 'NOT_FOUND');

      const vehicleId = Number(payload.vehicleId ?? existing.vehicleId);
      const vehicle = await reqToPromise(vStore.get(vehicleId));

      const check = validateFuelLog(payload, {
        vehicle,
        existingLog: existing,
        distanceUnit: getPreference('distanceUnit')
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
      if (existing.vehicleId !== vehicleId) {
        await recalculateVehicleOdometerInTx(tx, existing.vehicleId);
      }
      return updated;
    }
  );
}

export async function deleteFuelLog(id) {
  const logId = Number(id);
  return runTransaction(
    [STORES.VEHICLES, STORES.SERVICES, STORES.FUEL_LOGS],
    'readwrite',
    async (tx) => {
      const fStore = tx.objectStore(STORES.FUEL_LOGS);
      const existing = await reqToPromise(fStore.get(logId));
      if (!existing) throw new AppDbError('La carga no existe.', 'NOT_FOUND');

      await reqToPromise(fStore.delete(logId));
      await recalculateVehicleOdometerInTx(tx, existing.vehicleId);
      return existing;
    }
  );
}