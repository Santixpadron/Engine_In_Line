export const VEHICLE_CATALOG = {
  Toyota: ['Corolla', 'Yaris', 'Hilux', '4Runner'],
  Ford: ['Explorer', 'Fiesta', 'Ranger', 'Mustang'],
  Chevrolet: ['Aveo', 'Cruze', 'Silverado', 'Spark'],
  Honda: ['Civic', 'Accord', 'CR-V', 'Fit'],
  Hyundai: ['Elantra', 'Tucson', 'Accent', 'Santa Fe'],
  Kia: ['Rio', 'Sportage', 'Cerato', 'Picanto'],
  Nissan: ['Sentra', 'Versa', 'Frontier', 'X-Trail'],
  Volkswagen: ['Jetta', 'Golf', 'Polo', 'Tiguan'],
  Mazda: ['Mazda 3', 'CX-5', 'Mazda 2', 'BT-50'],
  Yamaha: ['FZ-S', 'MT-03', 'NMAX', 'XTZ 150']
};

export const VEHICLE_TYPES = [
  'Sedán',
  'Hatchback',
  'SUV',
  'Camioneta',
  'Van',
  'Motocicleta',
  'Deportivo'
];

export const VEHICLE_TYPE_ASSETS = {
  'Sedán': './assets/vehicles/sedan.svg',
  'Hatchback': './assets/vehicles/hatchback.svg',
  'SUV': './assets/vehicles/suv.svg',
  'Camioneta': './assets/vehicles/pickup.svg',
  'Van': './assets/vehicles/van.svg',
  'Motocicleta': './assets/vehicles/motorcycle.svg',
  'Deportivo': './assets/vehicles/sports.svg'
};

export const FUEL_TYPES = ['Gasolina', 'Diésel', 'Híbrido', 'Eléctrico', 'GLP'];

export const SERVICE_TYPES = [
  { value: 'maintenance', label: 'Mantenimiento' },
  { value: 'repair', label: 'Reparación' }
];

export const SERVICE_CATEGORIES = [
  'Motor',
  'Frenos',
  'Neumáticos',
  'Fluidos',
  'Eléctrico',
  'Suspensión',
  'Transmisión',
  'General'
];

export const SERVICE_STATUSES = [
  { value: 'completed', label: 'Completado' },
  { value: 'pending', label: 'Pendiente' }
];

export const PART_CATEGORIES = ['Repuesto', 'Accesorio', 'Consumible', 'Herramienta'];

export const CURRENCIES = [
  { code: 'USD', label: 'Dólar estadounidense (USD)' },
  { code: 'EUR', label: 'Euro (EUR)' },
  { code: 'VES', label: 'Bolívar (VES)' },
  { code: 'COP', label: 'Peso colombiano (COP)' },
  { code: 'MXN', label: 'Peso mexicano (MXN)' }
];

export const DATE_FORMATS = [
  { value: 'DD/MM/YYYY', label: 'DD/MM/AAAA (29/11/2026)' },
  { value: 'YYYY-MM-DD', label: 'AAAA-MM-DD (2026-11-29)' },
  { value: 'MEDIUM', label: 'Texto corto (29 nov 2026)' }
];

export const PERIOD_OPTIONS = [
  { value: 'month', label: 'Mes actual' },
  { value: 'quarter', label: 'Trimestre calendario' },
  { value: 'year', label: 'Año en curso' },
  { value: 'custom', label: 'Rango personalizado' }
];

export function getVehicleAsset(type) {
  return VEHICLE_TYPE_ASSETS[type] || VEHICLE_TYPE_ASSETS['Sedán'];
}