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
import { validateService, validatePart } from '../utils/serviceValidators.js';
import { getPreference } from '../storage/preferences.js';
import { recalculateVehicleOdometerInTx } from './vehicleRepository.js';

export async function getAllServices() {
  const list = await getAllFromStore(STORES.SERVICES);
  return list.sort(compareRecordsDesc);
}

export async function getServiceById(id) {
  return getByIdFromStore(STORES.SERVICES, id);
}

export async function getServicesByVehicle(vehicleId) {
  const list = await getByIndexFromStore(STORES.SERVICES, 'vehicleId', Number(vehicleId));
  return list.sort(compareRecordsDesc);
}

function normalizeTasks(tasks = []) {
  return tasks
    .filter((t) => String(t.name || '').trim().length > 0)
    .map((t) => ({
      name: String(t.name).trim(),
      cost: roundMoney(t.cost ?? 0),
      notes: String(t.notes || '').trim()
    }));
}

export async function createService(payload) {
  const vehicleId = Number(payload.vehicleId);
  return runTransaction([STORES.VEHICLES, STORES.SERVICES], 'readwrite', async (tx) => {
    const vStore = tx.objectStore(STORES.VEHICLES);
    const sStore = tx.objectStore(STORES.SERVICES);

    const vehicle = await reqToPromise(vStore.get(vehicleId));
    const check = validateService(payload, {
      vehicle,
      distanceUnit: getPreference('distanceUnit')
    });
    if (!check.valid) {
      const err = new AppDbError('Datos de servicio inválidos.', 'VALIDATION_ERROR');
      err.fieldErrors = check.errors;
      throw err;
    }

    const now = toLocalIsoTimestamp();
    const status = payload.status === 'pending' ? 'pending' : 'completed';
    const odometer = Math.round(Number(payload.odometer));

    const record = {
      vehicleId,
      type: payload.type,
      category: payload.category,
      date: payload.date,
      odometer,
      workshop: String(payload.workshop || '').trim(),
      description: String(payload.description || '').trim(),
      tasks: normalizeTasks(payload.tasks),
      partIds: [],
      laborCost: roundMoney(payload.laborCost ?? 0),
      status,
      completedAt: status === 'completed' ? now : null,
      notes: String(payload.notes || '').trim(),
      createdAt: now,
      updatedAt: now
    };

    const id = await reqToPromise(sStore.add(record));
    if (odometer > vehicle.odometer) {
      vehicle.odometer = odometer;
      vehicle.updatedAt = now;
      await reqToPromise(vStore.put(vehicle));
    }

    return { ...record, id };
  });
}

export async function updateService(id, payload) {
  const serviceId = Number(id);
  return runTransaction(
    [STORES.VEHICLES, STORES.SERVICES, STORES.FUEL_LOGS],
    'readwrite',
    async (tx) => {
      const vStore = tx.objectStore(STORES.VEHICLES);
      const sStore = tx.objectStore(STORES.SERVICES);

      const existing = await reqToPromise(sStore.get(serviceId));
      if (!existing) throw new AppDbError('El servicio no existe.', 'NOT_FOUND');

      const vehicleId = Number(payload.vehicleId ?? existing.vehicleId);
      if (vehicleId !== existing.vehicleId && (existing.partIds || []).length > 0) {
        throw new AppDbError(
          'Desasocia los repuestos del servicio antes de cambiarlo de vehículo.',
          'CONFLICT'
        );
      }

      const vehicle = await reqToPromise(vStore.get(vehicleId));
      const check = validateService(payload, {
        vehicle,
        existingService: existing,
        distanceUnit: getPreference('distanceUnit')
      });
      if (!check.valid) {
        const err = new AppDbError('Datos de servicio inválidos.', 'VALIDATION_ERROR');
        err.fieldErrors = check.errors;
        throw err;
      }

      const now = toLocalIsoTimestamp();
      const status = payload.status === 'pending' ? 'pending' : 'completed';
      let completedAt = existing.completedAt || null;
      if (status === 'completed' && !completedAt) completedAt = now;
      if (status === 'pending') completedAt = null;

      const updated = {
        ...existing,
        vehicleId,
        type: payload.type,
        category: payload.category,
        date: payload.date,
        odometer: Math.round(Number(payload.odometer)),
        workshop: String(payload.workshop || '').trim(),
        description: String(payload.description || '').trim(),
        tasks: normalizeTasks(payload.tasks),
        laborCost: roundMoney(payload.laborCost ?? 0),
        status,
        completedAt,
        notes: String(payload.notes || '').trim(),
        updatedAt: now
      };

      await reqToPromise(sStore.put(updated));
      await recalculateVehicleOdometerInTx(tx, vehicleId);
      if (existing.vehicleId !== vehicleId) {
        await recalculateVehicleOdometerInTx(tx, existing.vehicleId);
      }
      return updated;
    }
  );
}

export async function toggleServiceStatus(id) {
  const serviceId = Number(id);
  return runTransaction(STORES.SERVICES, 'readwrite', async (tx) => {
    const sStore = tx.objectStore(STORES.SERVICES);
    const existing = await reqToPromise(sStore.get(serviceId));
    if (!existing) throw new AppDbError('El servicio no existe.', 'NOT_FOUND');

    const now = toLocalIsoTimestamp();
    const nextStatus = existing.status === 'pending' ? 'completed' : 'pending';
    const updated = {
      ...existing,
      status: nextStatus,
      completedAt: nextStatus === 'completed' ? now : null,
      updatedAt: now
    };
    await reqToPromise(sStore.put(updated));
    return updated;
  });
}

export async function deleteService(id) {
  const serviceId = Number(id);
  return runTransaction(
    [STORES.VEHICLES, STORES.SERVICES, STORES.FUEL_LOGS],
    'readwrite',
    async (tx) => {
      const sStore = tx.objectStore(STORES.SERVICES);
      const existing = await reqToPromise(sStore.get(serviceId));
      if (!existing) throw new AppDbError('El servicio no existe.', 'NOT_FOUND');

      // Los repuestos NO se eliminan: quedan pendientes automáticamente al borrarse el servicio
      await reqToPromise(sStore.delete(serviceId));
      await recalculateVehicleOdometerInTx(tx, existing.vehicleId);
      return {
        deletedService: existing,
        releasedPartsCount: (existing.partIds || []).length
      };
    }
  );
}

export async function attachPartToService(serviceId, partId) {
  const sId = Number(serviceId);
  const pId = Number(partId);

  return runTransaction([STORES.SERVICES, STORES.PARTS], 'readwrite', async (tx) => {
    const sStore = tx.objectStore(STORES.SERVICES);
    const pStore = tx.objectStore(STORES.PARTS);

    const [service, part, owners] = await Promise.all([
      reqToPromise(sStore.get(sId)),
      reqToPromise(pStore.get(pId)),
      reqToPromise(sStore.index('partIds').getAll(pId))
    ]);

    if (!service) throw new AppDbError('El servicio no existe.', 'NOT_FOUND');
    if (!part) throw new AppDbError('El repuesto no existe.', 'NOT_FOUND');

    const otherOwner = owners.find((o) => o.id !== sId);
    if (otherOwner) {
      throw new AppDbError(
        `El repuesto ya está asociado al servicio #${otherOwner.id}. Desasócialo primero para moverlo.`,
        'PART_ALREADY_ATTACHED'
      );
    }

    if (part.vehicleId !== null && part.vehicleId !== undefined && part.vehicleId !== service.vehicleId) {
      throw new AppDbError(
        'El repuesto pertenece a otro vehículo y no puede asociarse a este servicio.',
        'VEHICLE_MISMATCH'
      );
    }

    const now = toLocalIsoTimestamp();
    if (part.vehicleId === null || part.vehicleId === undefined) {
      part.vehicleId = service.vehicleId;
      part.updatedAt = now;
      await reqToPromise(pStore.put(part));
    }

    const partIds = Array.isArray(service.partIds) ? [...service.partIds] : [];
    if (!partIds.includes(pId)) {
      partIds.push(pId);
      service.partIds = partIds;
      service.updatedAt = now;
      await reqToPromise(sStore.put(service));
    }

    return { service, part };
  });
}

export async function detachPartFromService(serviceId, partId) {
  const sId = Number(serviceId);
  const pId = Number(partId);

  return runTransaction(STORES.SERVICES, 'readwrite', async (tx) => {
    const sStore = tx.objectStore(STORES.SERVICES);
    const service = await reqToPromise(sStore.get(sId));
    if (!service) throw new AppDbError('El servicio no existe.', 'NOT_FOUND');

    service.partIds = (service.partIds || []).filter((id) => id !== pId);
    service.updatedAt = toLocalIsoTimestamp();
    await reqToPromise(sStore.put(service));
    return service;
  });
}

export async function createAndAttachPartToService(serviceId, partPayload) {
  const sId = Number(serviceId);
  return runTransaction(
    [STORES.VEHICLES, STORES.SERVICES, STORES.PARTS],
    'readwrite',
    async (tx) => {
      const sStore = tx.objectStore(STORES.SERVICES);
      const pStore = tx.objectStore(STORES.PARTS);
      const vStore = tx.objectStore(STORES.VEHICLES);

      const service = await reqToPromise(sStore.get(sId));
      if (!service) throw new AppDbError('El servicio no existe.', 'NOT_FOUND');

      const vehicle = await reqToPromise(vStore.get(service.vehicleId));
      const fullPayload = { ...partPayload, vehicleId: service.vehicleId };
      const check = validatePart(fullPayload, { vehicle, isNew: false });
      if (!check.valid) {
        const err = new AppDbError('Datos de repuesto inválidos.', 'VALIDATION_ERROR');
        err.fieldErrors = check.errors;
        throw err;
      }

      const now = toLocalIsoTimestamp();
      const partRecord = {
        vehicleId: service.vehicleId,
        date: String(partPayload.date).slice(0, 10),
        name: partPayload.name.trim(),
        category: partPayload.category,
        brand: String(partPayload.brand || '').trim(),
        partNumber: String(partPayload.partNumber || '').trim(),
        quantity: Math.round(Number(partPayload.quantity)),
        unitCost: roundMoney(partPayload.unitCost),
        totalCost: roundMoney(partPayload.totalCost),
        supplier: String(partPayload.supplier || '').trim(),
        notes: String(partPayload.notes || '').trim(),
        createdAt: now,
        updatedAt: now
      };

      const partId = await reqToPromise(pStore.add(partRecord));
      const uniqueIds = new Set(service.partIds || []);
      uniqueIds.add(partId);
      service.partIds = [...uniqueIds];
      service.updatedAt = now;
      await reqToPromise(sStore.put(service));

      return { service, part: { ...partRecord, id: partId } };
    }
  );
}
