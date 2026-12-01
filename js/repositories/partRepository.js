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
import { validatePart } from '../utils/serviceValidators.js';

export async function getAllParts() {
  const parts = await getAllFromStore(STORES.PARTS);
  return parts.sort(compareRecordsDesc);
}

export async function getPartById(id) {
  return getByIdFromStore(STORES.PARTS, id);
}

export async function getPartsByVehicle(vehicleId) {
  const parts = await getByIndexFromStore(STORES.PARTS, 'vehicleId', Number(vehicleId));
  return parts.sort(compareRecordsDesc);
}

export async function getServiceForPart(partId) {
  const services = await getByIndexFromStore(STORES.SERVICES, 'partIds', Number(partId));
  return services[0] || null;
}

export async function createPart(payload) {
  const vehicleId = payload.vehicleId ? Number(payload.vehicleId) : null;
  return runTransaction([STORES.VEHICLES, STORES.PARTS], 'readwrite', async (tx) => {
    const vehicle = vehicleId
      ? await reqToPromise(tx.objectStore(STORES.VEHICLES).get(vehicleId))
      : null;

    const check = validatePart({ ...payload, vehicleId }, { vehicle, isNew: true });
    if (!check.valid) {
      const err = new AppDbError('Datos de repuesto inválidos.', 'VALIDATION_ERROR');
      err.fieldErrors = check.errors;
      throw err;
    }

    const now = toLocalIsoTimestamp();
    const record = {
      vehicleId,
      date: String(payload.date).slice(0, 10),
      name: payload.name.trim(),
      category: payload.category,
      brand: String(payload.brand || '').trim(),
      partNumber: String(payload.partNumber || '').trim(),
      quantity: Math.round(Number(payload.quantity)),
      unitCost: roundMoney(payload.unitCost),
      totalCost: roundMoney(payload.totalCost),
      supplier: String(payload.supplier || '').trim(),
      notes: String(payload.notes || '').trim(),
      createdAt: now,
      updatedAt: now
    };

    const id = await reqToPromise(tx.objectStore(STORES.PARTS).add(record));
    return { ...record, id };
  });
}

export async function updatePart(id, payload) {
  const partId = Number(id);
  const vehicleId = payload.vehicleId ? Number(payload.vehicleId) : null;

  return runTransaction([STORES.VEHICLES, STORES.SERVICES, STORES.PARTS], 'readwrite', async (tx) => {
    const pStore = tx.objectStore(STORES.PARTS);
    const sStore = tx.objectStore(STORES.SERVICES);

    const existing = await reqToPromise(pStore.get(partId));
    if (!existing) throw new AppDbError('El repuesto no existe.', 'NOT_FOUND');

    const vehicle = vehicleId
      ? await reqToPromise(tx.objectStore(STORES.VEHICLES).get(vehicleId))
      : null;

    const check = validatePart({ ...payload, vehicleId }, { vehicle, isNew: false });
    if (!check.valid) {
      const err = new AppDbError('Datos de repuesto inválidos.', 'VALIDATION_ERROR');
      err.fieldErrors = check.errors;
      throw err;
    }

    const referencing = await reqToPromise(sStore.index('partIds').getAll(partId));
    if (referencing.length > 0 && referencing[0].vehicleId !== vehicleId) {
      throw new AppDbError(
        'Este repuesto está asociado a un servicio. Desasócialo primero para cambiarle el vehículo.',
        'CONFLICT'
      );
    }

    const updated = {
      ...existing,
      vehicleId,
      date: String(payload.date).slice(0, 10),
      name: payload.name.trim(),
      category: payload.category,
      brand: String(payload.brand || '').trim(),
      partNumber: String(payload.partNumber || '').trim(),
      quantity: Math.round(Number(payload.quantity)),
      unitCost: roundMoney(payload.unitCost),
      totalCost: roundMoney(payload.totalCost),
      supplier: String(payload.supplier || '').trim(),
      notes: String(payload.notes || '').trim(),
      updatedAt: toLocalIsoTimestamp()
    };

    await reqToPromise(pStore.put(updated));
    return updated;
  });
}

export async function deletePart(id) {
  const partId = Number(id);
  return runTransaction([STORES.SERVICES, STORES.PARTS], 'readwrite', async (tx) => {
    const pStore = tx.objectStore(STORES.PARTS);
    const sStore = tx.objectStore(STORES.SERVICES);

    const existing = await reqToPromise(pStore.get(partId));
    if (!existing) throw new AppDbError('El repuesto no existe.', 'NOT_FOUND');

    const referencing = await reqToPromise(sStore.index('partIds').getAll(partId));
    const now = toLocalIsoTimestamp();
    for (const srv of referencing) {
      srv.partIds = (srv.partIds || []).filter((pid) => pid !== partId);
      srv.updatedAt = now;
      await reqToPromise(sStore.put(srv));
    }

    await reqToPromise(pStore.delete(partId));
    return { deletedPart: existing, updatedServicesCount: referencing.length };
  });
}
