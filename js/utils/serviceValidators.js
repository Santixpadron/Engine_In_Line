import { SERVICE_CATEGORIES, PART_CATEGORIES } from '../data/vehicleCatalog.js';
import { formatDistance, parseIsoDate, todayLocalIso } from './format.js';
import { isValidMoney, isIntegerInRange, isFutureDateTime } from './validators.js';

export function hasDuplicateLaborWarning(tasks = [], laborCost = 0) {
  const hasLaborField = Number(laborCost) > 0;
  if (!hasLaborField) return false;
  return tasks.some((t) => /mano\s+de\s+obra/i.test(String(t.name || '')) && Number(t.cost) > 0);
}

export function validateService(data, { vehicle = null, existingService = null, distanceUnit = 'km' } = {}) {
  const errors = {};

  if (!vehicle) {
    errors.vehicleId = 'Debes seleccionar un vehículo válido.';
  } else if (!existingService && !vehicle.active) {
    errors.vehicleId = 'No se pueden registrar servicios en un vehículo archivado.';
  }

  if (!['maintenance', 'repair'].includes(data.type)) {
    errors.type = 'Selecciona Mantenimiento o Reparación.';
  }

  if (!SERVICE_CATEGORIES.includes(data.category)) {
    errors.category = 'Selecciona una categoría válida.';
  }

  const status = data.status === 'pending' ? 'pending' : 'completed';

  if (!data.date || !parseIsoDate(data.date)) {
    errors.date = 'La fecha y hora del servicio son obligatorias.';
  } else if (status !== 'pending' && isFutureDateTime(data.date)) {
    errors.date = 'La fecha no puede ser futura salvo que el servicio quede en estado Pendiente.';
  }

  const odometer = Number(data.odometer);
  if (!isIntegerInRange(odometer, 0, 9999999)) {
    errors.odometer = 'El odómetro debe ser un número entero entre 0 y 9.999.999 km.';
  } else if (vehicle) {
    if (!existingService && odometer < vehicle.odometer) {
      errors.odometer = `El odómetro no puede ser menor al actual (${formatDistance(vehicle.odometer, distanceUnit)}).`;
    } else if (existingService && odometer !== existingService.odometer) {
      const baseOdo = vehicle.baseOdometer ?? 0;
      const isEditingHighest = existingService.odometer === vehicle.odometer;
      if (!isEditingHighest && odometer < vehicle.odometer) {
        errors.odometer = `El odómetro no puede ser menor al actual (${formatDistance(vehicle.odometer, distanceUnit)}) salvo conservando ${formatDistance(existingService.odometer, distanceUnit)}.`;
      } else if (isEditingHighest && odometer < baseOdo) {
        errors.odometer = `El odómetro no puede ser menor al valor base de la ficha (${formatDistance(baseOdo, distanceUnit)}).`;
      }
    }
  }

  const description = String(data.description || '').trim();
  const tasks = Array.isArray(data.tasks) ? data.tasks : [];
  const validTasks = tasks.filter((t) => String(t.name || '').trim().length > 0);

  if (!description && validTasks.length === 0) {
    errors.content = 'El servicio debe incluir al menos una tarea con nombre o una descripción.';
  }

  for (let i = 0; i < tasks.length; i += 1) {
    const task = tasks[i];
    const name = String(task.name || '').trim();
    if (!name && (Number(task.cost) > 0 || String(task.notes || '').trim())) {
      errors[`task_${i}_name`] = `La tarea #${i + 1} requiere un nombre.`;
    }
    if (!isValidMoney(task.cost ?? 0)) {
      errors[`task_${i}_cost`] = `El costo de la tarea #${i + 1} debe ser ≥ 0 con máximo 2 decimales.`;
    }
  }

  if (!isValidMoney(data.laborCost ?? 0)) {
    errors.laborCost = 'La mano de obra debe ser un monto ≥ 0 con máximo 2 decimales.';
  }

  return { valid: Object.keys(errors).length === 0, errors };
}

export function validatePart(data, { vehicle = null, isNew = true } = {}) {
  const errors = {};

  const name = String(data.name || '').trim();
  if (name.length < 1 || name.length > 60) {
    errors.name = 'El nombre del repuesto es obligatorio y debe tener entre 1 y 60 caracteres.';
  }

  if (!PART_CATEGORIES.includes(data.category)) {
    errors.category = 'Selecciona una categoría de repuesto válida.';
  }

  if (data.vehicleId !== null && data.vehicleId !== undefined && data.vehicleId !== '') {
    if (!vehicle) {
      errors.vehicleId = 'El vehículo seleccionado no existe.';
    } else if (isNew && !vehicle.active) {
      errors.vehicleId = 'No se pueden asignar nuevos repuestos a un vehículo archivado.';
    }
  }

  const dateStr = String(data.date || '').slice(0, 10);
  if (!dateStr || !parseIsoDate(dateStr)) {
    errors.date = 'La fecha de compra o instalación es obligatoria.';
  } else if (dateStr > todayLocalIso()) {
    errors.date = 'La fecha del repuesto no puede ser posterior a hoy.';
  }

  if (!isIntegerInRange(Number(data.quantity), 1, 99999)) {
    errors.quantity = 'La cantidad debe ser un número entero mayor o igual a 1.';
  }

  if (!isValidMoney(data.unitCost ?? 0)) {
    errors.unitCost = 'El costo unitario debe ser ≥ 0 con máximo 2 decimales.';
  }

  if (!isValidMoney(data.totalCost ?? 0)) {
    errors.totalCost = 'El costo total debe ser ≥ 0 con máximo 2 decimales.';
  }

  return { valid: Object.keys(errors).length === 0, errors };
}
