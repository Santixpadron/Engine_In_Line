import { VEHICLE_TYPES, FUEL_TYPES, SERVICE_CATEGORIES, PART_CATEGORIES } from './vehicleCatalog.js';
import { getPreference } from './storage.js';

export const KM_PER_MILE = 1.609344;

export function escapeHtml(value) {
 if (value === null || value === undefined) return '';
 return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function roundMoney(value) {
 const n = Number(value);
 return Number.isFinite(n) ? Math.round((n + Number.EPSILON) * 100) / 100 : 0;
}

export function kmToDisplay(km, unit = getPreference('distanceUnit')) {
 const v = Number(km);
 if (!Number.isFinite(v)) return 0;
 return unit === 'mi' ? Math.round(v / KM_PER_MILE) : Math.round(v);
}

export function displayToKm(val, unit = getPreference('distanceUnit')) {
 const v = Number(val);
 if (!Number.isFinite(v)) return NaN;
 return unit === 'mi' ? Math.round(v * KM_PER_MILE) : Math.round(v);
}

export function formatNumber(value, decimals = 0) {
 const n = Number(value);
 if (!Number.isFinite(n)) return '—';
 return new Intl.NumberFormat('es-ES', {
   minimumFractionDigits: decimals,
   maximumFractionDigits: decimals
 }).format(n);
}

export function formatDistance(km, unit = getPreference('distanceUnit')) {
 if (km === null || km === undefined || !Number.isFinite(Number(km))) return '—';
 return `${formatNumber(kmToDisplay(km, unit), 0)} ${unit}`;
}

export function formatCurrency(amount, currency = getPreference('currency')) {
 if (amount === null || amount === undefined || !Number.isFinite(Number(amount))) return '—';
 const rounded = roundMoney(amount);
 try {
   return new Intl.NumberFormat('es-ES', {
     style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: 2
   }).format(rounded);
 } catch {
   return `${formatNumber(rounded, 2)} ${currency}`;
 }
}

export function formatEfficiency(kmPerLiter, unit = getPreference('distanceUnit')) {
 if (!Number.isFinite(kmPerLiter) || kmPerLiter <= 0) return '—';
 const val = unit === 'mi' ? kmPerLiter / KM_PER_MILE : kmPerLiter;
 return `${formatNumber(val, 2)} ${unit === 'mi' ? 'mi/L' : 'km/L'}`;
}

const pad2 = (n) => String(n).padStart(2, '0');

export function toLocalIsoDateTime(d = new Date()) {
 return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function toLocalIsoTimestamp(d = new Date()) {
 return `${toLocalIsoDateTime(d)}:${pad2(d.getSeconds())}`;
}

export function todayLocalIso() {
 const d = new Date();
 return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function parseIsoDate(iso) {
 if (!iso || typeof iso !== 'string') return null;
 const d = new Date(iso.length === 10 ? `${iso}T00:00` : iso);
 return Number.isNaN(d.getTime()) ? null : d;
}

export function formatDate(iso, { includeTime = false, format = getPreference('dateFormat') } = {}) {
 const d = parseIsoDate(iso);
 if (!d) return '—';
 let part = `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}`;
 if (format === 'YYYY-MM-DD') part = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
 else if (format === 'MEDIUM') {
   part = new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: 'short', year: 'numeric' }).format(d);
 }
 return includeTime ? `${part} ${pad2(d.getHours())}:${pad2(d.getMinutes())}` : part;
}

export function compareRecordsDesc(a, b) {
 const d = String(b.date || '').localeCompare(String(a.date || ''));
 if (d !== 0) return d;
 const c = String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
 return c !== 0 ? c : (b.id || 0) - (a.id || 0);
}

/* --- Validadores de dominio --- */
export function hasMaxTwoDecimals(value) {
 if (value === '' || value === null || value === undefined) return false;
 const n = Number(value);
 return Number.isFinite(n) && Math.abs(Math.round(n * 100) - n * 100) < 1e-6;
}

export const isValidMoney = (v) => Number.isFinite(Number(v)) && Number(v) >= 0 && hasMaxTwoDecimals(v);
export const isIntegerInRange = (v, min, max) => Number.isInteger(Number(v)) && Number(v) >= min && Number(v) <= max;

export function isFutureDateTime(iso) {
 const d = parseIsoDate(iso);
 const now = parseIsoDate(toLocalIsoDateTime(new Date()));
 return Boolean(d && now && d.getTime() > now.getTime());
}

export function hasDuplicateLaborWarning(tasks = [], laborCost = 0) {
 return Number(laborCost) > 0 && tasks.some((t) => /mano\s+de\s+obra/i.test(String(t.name || '')) && Number(t.cost) > 0);
}

function validateOdometerReading(odometer, vehicle, existingRecord, unit) {
 if (!isIntegerInRange(odometer, 0, 9999999)) {
   return 'El odómetro debe ser un número entero entre 0 y 9.999.999 km.';
 }
 if (!vehicle) return null;
 if (!existingRecord && odometer < vehicle.odometer) {
   return `El odómetro no puede ser menor al actual (${formatDistance(vehicle.odometer, unit)}).`;
 }
 if (existingRecord && odometer !== existingRecord.odometer) {
   const base = vehicle.baseOdometer ?? 0;
   const isHighest = existingRecord.odometer === vehicle.odometer;
   if (!isHighest && odometer < vehicle.odometer) {
     return `El odómetro no puede ser menor al actual (${formatDistance(vehicle.odometer, unit)}) salvo conservando ${formatDistance(existingRecord.odometer, unit)}.`;
   }
   if (isHighest && odometer < base) {
     return `El odómetro no puede ser menor al valor base de la ficha (${formatDistance(base, unit)}).`;
   }
 }
 return null;
}

export function validateVehicle(data, { existingVehicle = null, existingVehicles = [], distanceUnit = 'km' } = {}) {
 const errors = {};
 const maxYear = new Date().getFullYear() + 1;
 const alias = String(data.alias || '').trim();
 const brand = String(data.brand || '').trim();
 const model = String(data.model || '').trim();
 const plate = String(data.plate || '').trim().toUpperCase();

 if (alias.length < 1 || alias.length > 40) errors.alias = 'El alias es obligatorio (1–40 caracteres).';
 if (brand.length < 1 || brand.length > 40) errors.brand = 'La marca es obligatoria (1–40 caracteres).';
 if (model.length < 1 || model.length > 40) errors.model = 'El modelo es obligatorio (1–40 caracteres).';
 if (!isIntegerInRange(data.year, 1950, maxYear)) errors.year = `El año debe ser un entero entre 1950 y ${maxYear}.`;
 if (!VEHICLE_TYPES.includes(data.type)) errors.type = 'Selecciona un tipo de vehículo válido.';
 if (!FUEL_TYPES.includes(data.fuelType)) errors.fuelType = 'Selecciona un tipo de combustible válido.';

 if (plate) {
   if (!/^[A-Z0-9]{1,12}$/.test(plate)) {
     errors.plate = 'La placa admite hasta 12 caracteres alfanuméricos sin espacios.';
   } else if (existingVehicle ? existingVehicle.active : true) {
     const dup = existingVehicles.find(
       (v) => v.active && v.id !== existingVehicle?.id && String(v.plate || '').trim().toUpperCase() === plate
     );
     if (dup) errors.plate = `La placa ${plate} ya pertenece al vehículo activo "${dup.alias}".`;
   }
 }

 if (!isIntegerInRange(data.odometer, 0, 9999999)) {
   errors.odometer = 'El odómetro debe ser un entero entre 0 y 9.999.999 km.';
 } else if (existingVehicle && Number(data.odometer) < existingVehicle.odometer) {
   errors.odometer = `El odómetro no puede ser menor al actual (${formatDistance(existingVehicle.odometer, distanceUnit)}).`;
 }

 return { valid: Object.keys(errors).length === 0, errors };
}

export function validateFuelLog(data, { vehicle = null, existingLog = null, distanceUnit = 'km' } = {}) {
 const errors = {};
 if (!vehicle) errors.vehicleId = 'Debes seleccionar un vehículo válido.';
 else if (!existingLog && !vehicle.active) errors.vehicleId = 'No se pueden registrar cargas en un vehículo archivado.';

 if (!data.date || !parseIsoDate(data.date)) errors.date = 'La fecha y hora de la carga son obligatorias.';
 else if (isFutureDateTime(data.date)) errors.date = 'La fecha de la carga no puede ser futura.';

 const odoErr = validateOdometerReading(Number(data.odometer), vehicle, existingLog, distanceUnit);
 if (odoErr) errors.odometer = odoErr;

 const liters = Number(data.liters);
 if (!Number.isFinite(liters) || liters <= 0 || liters > 500) errors.liters = 'Los litros deben ser mayores a 0 y hasta 500 L.';
 if (!isValidMoney(data.pricePerLiter)) errors.pricePerLiter = 'El precio por litro debe ser ≥ 0 con máximo 2 decimales.';
 if (!isValidMoney(data.totalCost)) errors.totalCost = 'El costo total debe ser ≥ 0 con máximo 2 decimales.';

 return { valid: Object.keys(errors).length === 0, errors };
}

export function validateService(data, { vehicle = null, existingService = null, distanceUnit = 'km' } = {}) {
 const errors = {};
 if (!vehicle) errors.vehicleId = 'Debes seleccionar un vehículo válido.';
 else if (!existingService && !vehicle.active) errors.vehicleId = 'No se pueden registrar servicios en un vehículo archivado.';

 if (!['maintenance', 'repair'].includes(data.type)) errors.type = 'Selecciona Mantenimiento o Reparación.';
 if (!SERVICE_CATEGORIES.includes(data.category)) errors.category = 'Selecciona una categoría válida.';

 const status = data.status === 'pending' ? 'pending' : 'completed';
 if (!data.date || !parseIsoDate(data.date)) errors.date = 'La fecha y hora del servicio son obligatorias.';
 else if (status !== 'pending' && isFutureDateTime(data.date)) {
   errors.date = 'La fecha no puede ser futura salvo que el servicio quede Pendiente.';
 }

 const odoErr = validateOdometerReading(Number(data.odometer), vehicle, existingService, distanceUnit);
 if (odoErr) errors.odometer = odoErr;

 const tasks = Array.isArray(data.tasks) ? data.tasks : [];
 const validTasks = tasks.filter((t) => String(t.name || '').trim().length > 0);
 if (!String(data.description || '').trim() && validTasks.length === 0) {
   errors.content = 'El servicio debe tener al menos una tarea con nombre o una descripción.';
 }

 tasks.forEach((t, i) => {
   if (!String(t.name || '').trim() && (Number(t.cost) > 0 || String(t.notes || '').trim())) {
     errors[`task_${i}_name`] = `La tarea #${i + 1} requiere un nombre.`;
   }
   if (!isValidMoney(t.cost ?? 0)) {
     errors[`task_${i}_cost`] = `El costo de la tarea #${i + 1} debe ser ≥ 0 (máx. 2 decimales).`;
   }
 });

 if (!isValidMoney(data.laborCost ?? 0)) errors.laborCost = 'La mano de obra debe ser ≥ 0 con máximo 2 decimales.';
 return { valid: Object.keys(errors).length === 0, errors };
}

export function validatePart(data, { vehicle = null, isNew = true } = {}) {
 const errors = {};
 const name = String(data.name || '').trim();
 if (name.length < 1 || name.length > 60) errors.name = 'El nombre es obligatorio (1–60 caracteres).';
 if (!PART_CATEGORIES.includes(data.category)) errors.category = 'Selecciona una categoría válida.';

 if (data.vehicleId !== null && data.vehicleId !== undefined && data.vehicleId !== '') {
   if (!vehicle) errors.vehicleId = 'El vehículo seleccionado no existe.';
   else if (isNew && !vehicle.active) errors.vehicleId = 'No se pueden asignar nuevos repuestos a un vehículo archivado.';
 }

 const dateStr = String(data.date || '').slice(0, 10);
 if (!dateStr || !parseIsoDate(dateStr)) errors.date = 'La fecha es obligatoria.';
 else if (dateStr > todayLocalIso()) errors.date = 'La fecha del repuesto no puede ser posterior a hoy.';

 if (!isIntegerInRange(data.quantity, 1, 99999)) errors.quantity = 'La cantidad debe ser un entero ≥ 1.';
 if (!isValidMoney(data.unitCost ?? 0)) errors.unitCost = 'El costo unitario debe ser ≥ 0 (máx. 2 decimales).';
 if (!isValidMoney(data.totalCost ?? 0)) errors.totalCost = 'El costo total debe ser ≥ 0 (máx. 2 decimales).';

 return { valid: Object.keys(errors).length === 0, errors };
}
