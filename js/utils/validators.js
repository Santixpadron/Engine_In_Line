import { VEHICLE_TYPES, FUEL_TYPES } from '../data/vehicleCatalog.js';
import { formatDistance, parseIsoDate, toLocalIsoDateTime } from './format.js';

export function hasMaxTwoDecimals(value) {
  if (value === '' || value === null || value === undefined) return false;
  const num = Number(value);
  if (!Number.isFinite(num)) return false;
  return Math.abs(Math.round(num * 100) - num * 100) < 1e-6;
}

export function isValidMoney(value) {
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 && hasMaxTwoDecimals(num);
}

export function isIntegerInRange(value, min, max) {
  const num = Number(value);
  return Number.isInteger(num) && num >= min && num <= max;
}

export function isFutureDateTime(iso) {
  const date = parseIsoDate(iso);
  if (!date) return false;
  const now = parseIsoDate(toLocalIsoDateTime(new Date()));
  return date.getTime() > now.getTime();
}

export function validateVehicle(data, { existingVehicle = null, existingVehicles = [], distanceUnit = 'km' } = {}) {
  const errors = {};
  const maxYear = new Date().getFullYear() + 1;

  const alias = String(data.alias || '').trim();
  const brand = String(data.brand || '').trim();
  const model = String(data.model || '').trim();
  const plate = String(data.plate || '').trim().toUpperCase();
  const year = Number(data.year);
  const odometer = Number(data.odometer);

  if (alias.length < 1 || alias.length > 40) {
    errors.alias = 'El alias es obligatorio y debe tener entre 1 y 40 caracteres.';
  }
  if (brand.length < 1 || brand.length > 40) {
    errors.brand = 'La marca es obligatoria y debe tener entre 1 y 40 caracteres.';
  }
  if (model.length < 1 || model.length > 40) {
    errors.model = 'El modelo es obligatorio y debe tener entre 1 y 40 caracteres.';
  }
  if (!isIntegerInRange(year, 1950, maxYear)) {
    errors.year = `El año debe ser un entero entre 1950 y ${maxYear}.`;
  }
  if (!VEHICLE_TYPES.includes(data.type)) {
    errors.type = 'Selecciona un tipo de vehículo válido.';
  }
  if (!FUEL_TYPES.includes(data.fuelType)) {
    errors.fuelType = 'Selecciona un tipo de combustible válido.';
  }

  if (plate) {
    if (!/^[A-Z0-9]{1,12}$/.test(plate)) {
      errors.plate = 'La placa debe tener hasta 12 caracteres alfanuméricos (sin espacios ni símbolos).';
    } else {
      const willBeActive = existingVehicle ? existingVehicle.active : true;
      if (willBeActive) {
        const duplicate = existingVehicles.find(
          (v) =>
            v.active &&
            v.id !== existingVehicle?.id &&
            String(v.plate || '').trim().toUpperCase() === plate
        );
        if (duplicate) {
          errors.plate = `La placa ${plate} ya está registrada en el vehículo activo "${duplicate.alias}".`;
        }
      }
    }
  }

  if (!isIntegerInRange(odometer, 0, 9999999)) {
    errors.odometer = 'El odómetro debe ser un entero entre 0 y 9.999.999 km.';
  } else if (existingVehicle && odometer < existingVehicle.odometer) {
    errors.odometer = `El odómetro no puede ser menor al actual (${formatDistance(existingVehicle.odometer, distanceUnit)}).`;
  }

  return { valid: Object.keys(errors).length === 0, errors };
}

export function validateFuelLog(data, { vehicle = null, existingLog = null, distanceUnit = 'km' } = {}) {
  const errors = {};

  if (!vehicle) {
    errors.vehicleId = 'Debes seleccionar un vehículo válido.';
  } else if (!existingLog && !vehicle.active) {
    errors.vehicleId = 'No se pueden registrar cargas en un vehículo archivado.';
  }

  if (!data.date || !parseIsoDate(data.date)) {
    errors.date = 'La fecha y hora de la carga son obligatorias.';
  } else if (isFutureDateTime(data.date)) {
    errors.date = 'La fecha de la carga no puede ser futura.';
  }

  const odometer = Number(data.odometer);
  if (!isIntegerInRange(odometer, 0, 9999999)) {
    errors.odometer = 'El odómetro debe ser un número entero entre 0 y 9.999.999 km.';
  } else if (vehicle) {
    if (!existingLog && odometer < vehicle.odometer) {
      errors.odometer = `El odómetro no puede ser menor al actual (${formatDistance(vehicle.odometer, distanceUnit)}).`;
    } else if (existingLog && odometer !== existingLog.odometer) {
      const baseOdo = vehicle.baseOdometer ?? 0;
      const isEditingHighest = existingLog.odometer === vehicle.odometer;
      if (!isEditingHighest && odometer < vehicle.odometer) {
        errors.odometer = `El odómetro no puede ser menor al actual (${formatDistance(vehicle.odometer, distanceUnit)}) salvo conservando ${formatDistance(existingLog.odometer, distanceUnit)}.`;
      } else if (isEditingHighest && odometer < baseOdo) {
        errors.odometer = `El odómetro no puede ser menor al valor base de la ficha (${formatDistance(baseOdo, distanceUnit)}).`;
      }
    }
  }

  const liters = Number(data.liters);
  if (!Number.isFinite(liters) || liters <= 0 || liters > 500) {
    errors.liters = 'Los litros deben ser mayores a 0 y hasta 500 L.';
  }

  if (!isValidMoney(data.pricePerLiter)) {
    errors.pricePerLiter = 'El precio por litro debe ser un monto mayor o igual a 0 (máximo 2 decimales).';
  }

  if (!isValidMoney(data.totalCost)) {
    errors.totalCost = 'El costo total debe ser un monto mayor o igual a 0 (máximo 2 decimales).';
  }

  return { valid: Object.keys(errors).length === 0, errors };
}