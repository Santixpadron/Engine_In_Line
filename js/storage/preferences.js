const PREFIX = 'vm.';

export const DEFAULT_PREFERENCES = {
  theme: 'light',
  distanceUnit: 'km',
  currency: 'USD',
  dateFormat: 'DD/MM/YYYY',
  defaultVehicleId: 'all',
  lastPeriod: 'month',
  lastCustomRange: { start: '', end: '' },
  lastDashboardVehicleId: 'all',
  lastRoute: '#dashboard',
  dismissedInstallPrompt: false
};

const VALIDATORS = {
  theme: (v) => v === 'light' || v === 'dark',
  distanceUnit: (v) => v === 'km' || v === 'mi',
  currency: (v) => typeof v === 'string' && v.length === 3,
  dateFormat: (v) => ['DD/MM/YYYY', 'YYYY-MM-DD', 'MEDIUM'].includes(v),
  defaultVehicleId: (v) => v === 'all' || (Number.isInteger(v) && v > 0),
  lastPeriod: (v) => ['month', 'quarter', 'year', 'custom'].includes(v),
  lastCustomRange: (v) => v && typeof v === 'object' && typeof v.start === 'string' && typeof v.end === 'string',
  lastDashboardVehicleId: (v) => v === 'all' || (Number.isInteger(v) && v > 0),
  lastRoute: (v) => typeof v === 'string' && v.startsWith('#'),
  dismissedInstallPrompt: (v) => typeof v === 'boolean'
};

export function getPreference(key) {
  const fallback = DEFAULT_PREFERENCES[key];
  try {
    const raw = localStorage.getItem(`${PREFIX}${key}`);
    if (raw === null) return fallback;
    const parsed = JSON.parse(raw);
    if (VALIDATORS[key] && !VALIDATORS[key](parsed)) return fallback;
    return parsed;
  } catch {
    return fallback;
  }
}

export function setPreference(key, value) {
  if (!(key in DEFAULT_PREFERENCES)) return;
  if (VALIDATORS[key] && !VALIDATORS[key](value)) return;
  try {
    localStorage.setItem(`${PREFIX}${key}`, JSON.stringify(value));
  } catch {
    // Silencioso si el almacenamiento está restringido
  }
  if (key === 'theme') applyTheme(value);
}

export function getPreferences() {
  const result = {};
  for (const key of Object.keys(DEFAULT_PREFERENCES)) {
    result[key] = getPreference(key);
  }
  return result;
}

export function setPreferences(partial = {}) {
  for (const [key, value] of Object.entries(partial)) {
    setPreference(key, value);
  }
}

export function applyTheme(theme = getPreference('theme')) {
  document.documentElement.setAttribute('data-theme', theme === 'dark' ? 'dark' : 'light');
}