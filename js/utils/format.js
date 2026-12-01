import { getPreference } from '../storage/preferences.js';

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
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

export function kmToDisplay(km, unit = getPreference('distanceUnit')) {
  const val = Number(km);
  if (!Number.isFinite(val)) return 0;
  return unit === 'mi' ? Math.round(val / KM_PER_MILE) : Math.round(val);
}

export function displayToKm(value, unit = getPreference('distanceUnit')) {
  const val = Number(value);
  if (!Number.isFinite(val)) return NaN;
  return unit === 'mi' ? Math.round(val * KM_PER_MILE) : Math.round(val);
}

export function formatNumber(value, decimals = 0) {
  const num = Number(value);
  if (!Number.isFinite(num)) return '—';
  return new Intl.NumberFormat('es-ES', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  }).format(num);
}

export function formatDistance(km, unit = getPreference('distanceUnit')) {
  if (km === null || km === undefined || !Number.isFinite(Number(km))) return '—';
  const converted = kmToDisplay(km, unit);
  return `${formatNumber(converted, 0)} ${unit}`;
}

export function formatCurrency(amount, currency = getPreference('currency')) {
  if (amount === null || amount === undefined || !Number.isFinite(Number(amount))) return '—';
  const rounded = roundMoney(amount);
  try {
    return new Intl.NumberFormat('es-ES', {
      style: 'currency',
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    }).format(rounded);
  } catch {
    return `${formatNumber(rounded, 2)} ${currency}`;
  }
}

export function formatEfficiency(kmPerLiter, unit = getPreference('distanceUnit')) {
  if (kmPerLiter === null || kmPerLiter === undefined || !Number.isFinite(kmPerLiter) || kmPerLiter <= 0) {
    return '—';
  }
  const value = unit === 'mi' ? kmPerLiter / KM_PER_MILE : kmPerLiter;
  const suffix = unit === 'mi' ? 'mi/L' : 'km/L';
  return `${formatNumber(value, 2)} ${suffix}`;
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

export function toLocalIsoDateTime(date = new Date()) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}T${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function toLocalIsoTimestamp(date = new Date()) {
  return `${toLocalIsoDateTime(date)}:${pad2(date.getSeconds())}`;
}

export function todayLocalIso() {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function parseIsoDate(iso) {
  if (!iso || typeof iso !== 'string') return null;
  const normalized = iso.length === 10 ? `${iso}T00:00` : iso;
  const date = new Date(normalized);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDate(iso, { includeTime = false, format = getPreference('dateFormat') } = {}) {
  const date = parseIsoDate(iso);
  if (!date) return '—';

  const day = pad2(date.getDate());
  const month = pad2(date.getMonth() + 1);
  const year = date.getFullYear();
  let datePart = `${day}/${month}/${year}`;

  if (format === 'YYYY-MM-DD') {
    datePart = `${year}-${month}-${day}`;
  } else if (format === 'MEDIUM') {
    datePart = new Intl.DateTimeFormat('es-ES', {
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    }).format(date);
  }

  if (!includeTime) return datePart;
  return `${datePart} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function compareRecordsDesc(a, b) {
  const dateDiff = String(b.date || '').localeCompare(String(a.date || ''));
  if (dateDiff !== 0) return dateDiff;
  const createdDiff = String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
  if (createdDiff !== 0) return createdDiff;
  return (b.id || 0) - (a.id || 0);
}