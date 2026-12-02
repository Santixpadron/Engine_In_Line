import { STORES, AppDbError, runTransaction, reqToPromise } from './db.js';
import { getPreferences, setPreferences } from './preferences.js';
import { toLocalIsoTimestamp, toLocalIsoDateTime } from '../utils/format.js';
import { getVehicleAsset } from '../data/vehicleCatalog.js';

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

export function validateBackupPayload(payload) {
  if (!payload || typeof payload !== 'object') {
    return { valid: false, error: 'El archivo no contiene un objeto JSON válido.' };
  }
  if (payload.app !== APP_ID) {
    return { valid: false, error: 'El archivo no pertenece a esta aplicación ("vehicle-maintenance").' };
  }
  if (payload.schemaVersion !== SCHEMA_VERSION) {
    return {
      valid: false,
      error: `Versión de esquema no soportada (${payload.schemaVersion}). Se esperaba la versión ${SCHEMA_VERSION}.`
    };
  }

  const { data } = payload;
  if (
    !data ||
    !Array.isArray(data.vehicles) ||
    !Array.isArray(data.services) ||
    !Array.isArray(data.parts) ||
    !Array.isArray(data.fuelLogs)
  ) {
    return { valid: false, error: 'La estructura de datos está incompleta (faltan colecciones).' };
  }

  const collectIds = (items, label) => {
    const ids = new Set();
    for (const item of items) {
      if (!item || typeof item !== 'object' || !Number.isInteger(item.id) || item.id <= 0) {
        return { error: `Registro inválido o sin ID entero positivo en ${label}.` };
      }
      if (ids.has(item.id)) {
        return { error: `ID duplicado (${item.id}) en ${label}.` };
      }
      ids.add(item.id);
    }
    return { ids };
  };

  const vRes = collectIds(data.vehicles, 'vehicles');
  if (vRes.error) return { valid: false, error: vRes.error };
  const sRes = collectIds(data.services, 'services');
  if (sRes.error) return { valid: false, error: sRes.error };
  const pRes = collectIds(data.parts, 'parts');
  if (pRes.error) return { valid: false, error: pRes.error };
  const fRes = collectIds(data.fuelLogs, 'fuelLogs');
  if (fRes.error) return { valid: false, error: fRes.error };

  const partsMap = new Map(data.parts.map((p) => [p.id, p]));
  const usedPartIds = new Set();

  for (const part of data.parts) {
    if (part.vehicleId !== null && part.vehicleId !== undefined && !vRes.ids.has(part.vehicleId)) {
      return { valid: false, error: `Integridad referencial rota: repuesto #${part.id} apunta a un vehículo inexistente (#${part.vehicleId}).` };
    }
  }

  for (const log of data.fuelLogs) {
    if (!vRes.ids.has(log.vehicleId)) {
      return { valid: false, error: `Integridad referencial rota: carga #${log.id} apunta a un vehículo inexistente (#${log.vehicleId}).` };
    }
  }

  for (const srv of data.services) {
    if (!vRes.ids.has(srv.vehicleId)) {
      return { valid: false, error: `Integridad referencial rota: servicio #${srv.id} apunta a un vehículo inexistente (#${srv.vehicleId}).` };
    }
    const partIds = Array.isArray(srv.partIds) ? srv.partIds : [];
    for (const pid of partIds) {
      const part = partsMap.get(pid);
      if (!part) {
        return { valid: false, error: `Integridad referencial rota: servicio #${srv.id} referencia un repuesto inexistente (#${pid}).` };
      }
      if (usedPartIds.has(pid)) {
        return { valid: false, error: `Integridad referencial rota: el repuesto #${pid} está asociado a más de un servicio.` };
      }
      if (part.vehicleId !== null && part.vehicleId !== undefined && part.vehicleId !== srv.vehicleId) {
        return { valid: false, error: `Integridad referencial rota: el repuesto #${pid} pertenece a otro vehículo.` };
      }
      usedPartIds.add(pid);
    }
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
      const stores = [
        [STORES.VEHICLES, payload.data.vehicles],
        [STORES.SERVICES, payload.data.services],
        [STORES.PARTS, payload.data.parts],
        [STORES.FUEL_LOGS, payload.data.fuelLogs]
      ];

      for (const [name] of stores) {
        await reqToPromise(tx.objectStore(name).clear());
      }
      for (const [name, items] of stores) {
        const store = tx.objectStore(name);
        for (const item of items) {
          await reqToPromise(store.put(item));
        }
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
  const daysAgo = (days) => toLocalIsoDateTime(new Date(now.getTime() - days * 86400000));
  const ts = toLocalIsoTimestamp(now);

  const sample = {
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
        {
          id: 1, vehicleId: 1, date: daysAgo(40), odometer: 84400, liters: 40,
          pricePerLiter: 0.5, totalCost: 20, station: 'E/S Del Lago', fullTank: true, notes: 'Tanque base', createdAt: ts, updatedAt: ts
        },
        {
          id: 2, vehicleId: 1, date: daysAgo(20), odometer: 85000, liters: 38,
          pricePerLiter: 0.5, totalCost: 19, station: 'E/S Del Lago', fullTank: true, notes: '', createdAt: ts, updatedAt: ts
        },
        {
          id: 3, vehicleId: 1, date: daysAgo(10), odometer: 85450, liters: 20,
          pricePerLiter: 0.5, totalCost: 10, station: 'E/S Norte', fullTank: false, notes: 'Carga parcial', createdAt: ts, updatedAt: ts
        },
        {
          id: 4, vehicleId: 1, date: daysAgo(3), odometer: 86200, liters: 42,
          pricePerLiter: 0.5, totalCost: 21, station: 'E/S Del Lago', fullTank: true, notes: '', createdAt: ts, updatedAt: ts
        },
        {
          id: 5, vehicleId: 2, date: daysAgo(35), odometer: 141400, liters: 55,
          pricePerLiter: 0.5, totalCost: 27.5, station: 'E/S Sur', fullTank: true, notes: '', createdAt: ts, updatedAt: ts
        },
        {
          id: 6, vehicleId: 2, date: daysAgo(4), odometer: 142500, liters: 68,
          pricePerLiter: 0.5, totalCost: 34, station: 'E/S Sur', fullTank: true, notes: '', createdAt: ts, updatedAt: ts
        }
      ]
    }
  };

  return importBackup(sample, { applyPreferences: false });
}