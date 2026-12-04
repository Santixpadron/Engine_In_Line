import {
 STORES, AppDbError, runTransaction, reqToPromise,
 getAllFromStore, getByIdFromStore, getByIndexFromStore, getPreference
} from './storage.js';
import { compareRecordsDesc, roundMoney, toLocalIsoTimestamp, validateService, validatePart } from './utils.js';
import { recalculateVehicleOdometerInTx } from './fleetRepository.js';

/* --- Repuestos --- */
export async function getAllParts() {
 return (await getAllFromStore(STORES.PARTS)).sort(compareRecordsDesc);
}

export const getPartById = (id) => getByIdFromStore(STORES.PARTS, id);

export async function getPartsByVehicle(vehicleId) {
 return (await getByIndexFromStore(STORES.PARTS, 'vehicleId', Number(vehicleId))).sort(compareRecordsDesc);
}

export async function getServiceForPart(partId) {
 const list = await getByIndexFromStore(STORES.SERVICES, 'partIds', Number(partId));
 return list[0] || null;
}

export async function createPart(payload) {
 const vehicleId = payload.vehicleId ? Number(payload.vehicleId) : null;
 return runTransaction([STORES.VEHICLES, STORES.PARTS], 'readwrite', async (tx) => {
   const vehicle = vehicleId ? await reqToPromise(tx.objectStore(STORES.VEHICLES).get(vehicleId)) : null;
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

   const vehicle = vehicleId ? await reqToPromise(tx.objectStore(STORES.VEHICLES).get(vehicleId)) : null;
   const check = validatePart({ ...payload, vehicleId }, { vehicle, isNew: false });
   if (!check.valid) {
     const err = new AppDbError('Datos de repuesto inválidos.', 'VALIDATION_ERROR');
     err.fieldErrors = check.errors;
     throw err;
   }

   const refs = await reqToPromise(sStore.index('partIds').getAll(partId));
   if (refs.length > 0 && refs[0].vehicleId !== vehicleId) {
     throw new AppDbError('Desasocia el repuesto de su servicio antes de cambiarle el vehículo.', 'CONFLICT');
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

   const refs = await reqToPromise(sStore.index('partIds').getAll(partId));
   const now = toLocalIsoTimestamp();
   for (const srv of refs) {
     srv.partIds = (srv.partIds || []).filter((pid) => pid !== partId);
     srv.updatedAt = now;
     await reqToPromise(sStore.put(srv));
   }

   await reqToPromise(pStore.delete(partId));
   return { deletedPart: existing, updatedServicesCount: refs.length };
 });
}

/* --- Servicios --- */
export async function getAllServices() {
 return (await getAllFromStore(STORES.SERVICES)).sort(compareRecordsDesc);
}

export const getServiceById = (id) => getByIdFromStore(STORES.SERVICES, id);

export async function getServicesByVehicle(vehicleId) {
 return (await getByIndexFromStore(STORES.SERVICES, 'vehicleId', Number(vehicleId))).sort(compareRecordsDesc);
}

const normalizeTasks = (tasks = []) =>
 tasks
   .filter((t) => String(t.name || '').trim().length > 0)
   .map((t) => ({ name: String(t.name).trim(), cost: roundMoney(t.cost ?? 0), notes: String(t.notes || '').trim() }));

export async function createService(payload) {
 const vehicleId = Number(payload.vehicleId);
 return runTransaction([STORES.VEHICLES, STORES.SERVICES], 'readwrite', async (tx) => {
   const vStore = tx.objectStore(STORES.VEHICLES);
   const vehicle = await reqToPromise(vStore.get(vehicleId));
   const check = validateService(payload, { vehicle, distanceUnit: getPreference('distanceUnit') });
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

   const id = await reqToPromise(tx.objectStore(STORES.SERVICES).add(record));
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
 return runTransaction([STORES.VEHICLES, STORES.SERVICES, STORES.FUEL_LOGS], 'readwrite', async (tx) => {
   const sStore = tx.objectStore(STORES.SERVICES);
   const existing = await reqToPromise(sStore.get(serviceId));
   if (!existing) throw new AppDbError('El servicio no existe.', 'NOT_FOUND');

   const vehicleId = Number(payload.vehicleId ?? existing.vehicleId);
   if (vehicleId !== existing.vehicleId && (existing.partIds || []).length > 0) {
     throw new AppDbError('Desasocia los repuestos del servicio antes de cambiarlo de vehículo.', 'CONFLICT');
   }

   const vehicle = await reqToPromise(tx.objectStore(STORES.VEHICLES).get(vehicleId));
   const check = validateService(payload, {
     vehicle, existingService: existing, distanceUnit: getPreference('distanceUnit')
   });
   if (!check.valid) {
     const err = new AppDbError('Datos de servicio inválidos.', 'VALIDATION_ERROR');
     err.fieldErrors = check.errors;
     throw err;
   }

   const now = toLocalIsoTimestamp();
   const status = payload.status === 'pending' ? 'pending' : 'completed';
   const completedAt = status === 'completed' ? (existing.completedAt || now) : null;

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
   if (existing.vehicleId !== vehicleId) await recalculateVehicleOdometerInTx(tx, existing.vehicleId);
   return updated;
 });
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
 return runTransaction([STORES.VEHICLES, STORES.SERVICES, STORES.FUEL_LOGS], 'readwrite', async (tx) => {
   const sStore = tx.objectStore(STORES.SERVICES);
   const existing = await reqToPromise(sStore.get(serviceId));
   if (!existing) throw new AppDbError('El servicio no existe.', 'NOT_FOUND');

   await reqToPromise(sStore.delete(serviceId));
   await recalculateVehicleOdometerInTx(tx, existing.vehicleId);
   return { deletedService: existing, releasedPartsCount: (existing.partIds || []).length };
 });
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
     throw new AppDbError(`El repuesto ya pertenece al servicio #${otherOwner.id}. Desasócialo primero.`, 'PART_ALREADY_ATTACHED');
   }
   if (part.vehicleId != null && part.vehicleId !== service.vehicleId) {
     throw new AppDbError('El repuesto pertenece a otro vehículo.', 'VEHICLE_MISMATCH');
   }

   const now = toLocalIsoTimestamp();
   if (part.vehicleId == null) {
     part.vehicleId = service.vehicleId;
     part.updatedAt = now;
     await reqToPromise(pStore.put(part));
   }

   const ids = new Set(service.partIds || []);
   ids.add(pId);
   service.partIds = [...ids];
   service.updatedAt = now;
   await reqToPromise(sStore.put(service));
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
 return runTransaction([STORES.VEHICLES, STORES.SERVICES, STORES.PARTS], 'readwrite', async (tx) => {
   const sStore = tx.objectStore(STORES.SERVICES);
   const pStore = tx.objectStore(STORES.PARTS);
   const service = await reqToPromise(sStore.get(sId));
   if (!service) throw new AppDbError('El servicio no existe.', 'NOT_FOUND');

   const vehicle = await reqToPromise(tx.objectStore(STORES.VEHICLES).get(service.vehicleId));
   const check = validatePart({ ...partPayload, vehicleId: service.vehicleId }, { vehicle, isNew: false });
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
   service.partIds = [...new Set([...(service.partIds || []), partId])];
   service.updatedAt = now;
   await reqToPromise(sStore.put(service));
   return { service, part: { ...partRecord, id: partId } };
 });
}
