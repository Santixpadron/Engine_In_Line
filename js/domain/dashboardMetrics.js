import { compareRecordsDesc, roundMoney } from '../utils/format.js';
import { calculateFuelEfficiency } from './fuelMetrics.js';
import { buildPartsMap, calculateServiceCosts, getPendingPartsSummary } from './serviceMetrics.js';

function pad2(n) {
  return String(n).padStart(2, '0');
}

function toYmd(year, monthIndex, day) {
  return `${year}-${pad2(monthIndex + 1)}-${pad2(day)}`;
}

export function getPeriodRange(period = 'month', customRange = {}) {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();

  if (period === 'quarter') {
    const qStart = Math.floor(m / 3) * 3;
    const endDay = new Date(y, qStart + 3, 0).getDate();
    return { start: toYmd(y, qStart, 1), end: toYmd(y, qStart + 2, endDay) };
  }
  if (period === 'year') {
    return { start: `${y}-01-01`, end: `${y}-12-31` };
  }
  if (period === 'custom' && customRange.start && customRange.end) {
    return customRange.start <= customRange.end
      ? { start: customRange.start, end: customRange.end }
      : { start: customRange.end, end: customRange.start };
  }

  const lastDay = new Date(y, m + 1, 0).getDate();
  return { start: toYmd(y, m, 1), end: toYmd(y, m, lastDay) };
}

function isDateInRange(iso, startYmd, endYmd) {
  const ymd = String(iso || '').slice(0, 10);
  return ymd >= startYmd && ymd <= endYmd;
}

function collectOdometerReadings(services, fuelLogs, vehicleId) {
  const readings = [];
  for (const s of services) {
    if (s.vehicleId === vehicleId && Number.isFinite(s.odometer)) {
      readings.push({ date: s.date, createdAt: s.createdAt, odometer: s.odometer });
    }
  }
  for (const f of fuelLogs) {
    if (f.vehicleId === vehicleId && Number.isFinite(f.odometer)) {
      readings.push({ date: f.date, createdAt: f.createdAt, odometer: f.odometer });
    }
  }
  readings.sort((a, b) => {
    const d = String(a.date).localeCompare(String(b.date));
    return d !== 0 ? d : String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
  });
  return readings;
}

export function calculateKmDrivenForRange(services, fuelLogs, vehicleIds, startYmd, endYmd) {
  let totalKm = 0;
  let hasValidVehicle = false;

  for (const vId of vehicleIds) {
    const readings = collectOdometerReadings(services, fuelLogs, vId);
    const before = readings.filter((r) => String(r.date).slice(0, 10) < startYmd);
    const inside = readings.filter((r) => isDateInRange(r.date, startYmd, endYmd));

    if (before.length > 0 && inside.length > 0) {
      const lastBefore = before[before.length - 1].odometer;
      const lastInside = inside[inside.length - 1].odometer;
      const delta = lastInside - lastBefore;
      if (delta >= 0) {
        totalKm += delta;
        hasValidVehicle = true;
      }
    }
  }

  return hasValidVehicle ? totalKm : null;
}

function getMonthKeysInRange(startYmd, endYmd) {
  const [sy, sm] = startYmd.split('-').map(Number);
  const [ey, em] = endYmd.split('-').map(Number);
  const keys = [];
  let y = sy;
  let m = sm;
  while (y < ey || (y === ey && m <= em)) {
    keys.push(`${y}-${pad2(m)}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
    if (keys.length > 60) break;
  }
  return keys;
}

function formatMonthLabel(ym) {
  const [y, m] = ym.split('-').map(Number);
  return new Intl.DateTimeFormat('es-ES', { month: 'short', year: '2-digit' }).format(new Date(y, m - 1, 1));
}

export function buildUnifiedHistory({ vehicles, services, parts, fuelLogs }) {
  const vehicleMap = new Map(vehicles.map((v) => [v.id, v]));
  const partsMap = buildPartsMap(parts);

  const serviceItems = services.map((srv) => {
    const costs = calculateServiceCosts(srv, partsMap);
    return {
      recordType: 'service',
      id: srv.id,
      vehicleId: srv.vehicleId,
      vehicleAlias: vehicleMap.get(srv.vehicleId)?.alias || 'Vehículo eliminado',
      date: srv.date,
      createdAt: srv.createdAt,
      odometer: srv.odometer,
      status: srv.status,
      serviceType: srv.type,
      category: srv.category,
      title: srv.description || (srv.tasks?.[0]?.name) || (srv.type === 'repair' ? 'Reparación' : 'Mantenimiento'),
      place: srv.workshop || '',
      notes: srv.notes || '',
      displayCost: costs.totalCost,
      effectiveCost: costs.effectiveCost,
      partsCount: costs.associatedParts.length,
      raw: srv
    };
  });

  const fuelItems = fuelLogs.map((log) => ({
    recordType: 'fuel',
    id: log.id,
    vehicleId: log.vehicleId,
    vehicleAlias: vehicleMap.get(log.vehicleId)?.alias || 'Vehículo eliminado',
    date: log.date,
    createdAt: log.createdAt,
    odometer: log.odometer,
    status: log.fullTank ? 'full' : 'partial',
    title: `Carga de combustible (${log.liters} L)`,
    place: log.station || '',
    notes: log.notes || '',
    displayCost: roundMoney(log.totalCost),
    effectiveCost: roundMoney(log.totalCost),
    partsCount: 0,
    raw: log
  }));

  return [...serviceItems, ...fuelItems].sort(compareRecordsDesc);
}

export function calculateDashboardData({
  vehicles,
  services,
  parts,
  fuelLogs,
  period = 'month',
  customRange = {},
  vehicleId = 'all'
}) {
  const range = getPeriodRange(period, customRange);
  const partsMap = buildPartsMap(parts);
  const selectedVehicleIds =
    vehicleId === 'all' ? vehicles.map((v) => v.id) : [Number(vehicleId)];

  const inScopeServices = services.filter(
    (s) =>
      selectedVehicleIds.includes(s.vehicleId) &&
      isDateInRange(s.date, range.start, range.end)
  );
  const inScopeFuel = fuelLogs.filter(
    (f) =>
      selectedVehicleIds.includes(f.vehicleId) &&
      isDateInRange(f.date, range.start, range.end)
  );

  let maintenanceRaw = 0;
  let repairRaw = 0;
  let associatedPartsRaw = 0;
  const categoryTotals = new Map();
  const vehicleSpendMap = new Map(selectedVehicleIds.map((id) => [id, { spend: 0, servicesCount: 0 }]));

  for (const srv of inScopeServices) {
    if (srv.status !== 'completed') continue;
    const costs = calculateServiceCosts(srv, partsMap);

    if (srv.type === 'maintenance') maintenanceRaw += costs.totalCost;
    else repairRaw += costs.totalCost;

    associatedPartsRaw += costs.partsTotal;
    categoryTotals.set(srv.category, (categoryTotals.get(srv.category) || 0) + costs.totalCost);

    const vStat = vehicleSpendMap.get(srv.vehicleId);
    if (vStat) {
      vStat.spend += costs.totalCost;
      vStat.servicesCount += 1;
    }
  }

  let fuelRaw = 0;
  for (const log of inScopeFuel) {
    const cost = Number(log.totalCost) || 0;
    fuelRaw += cost;
    const vStat = vehicleSpendMap.get(log.vehicleId);
    if (vStat) vStat.spend += cost;
  }

  const totalSpend = roundMoney(maintenanceRaw + repairRaw + fuelRaw);
  const kmDriven = calculateKmDrivenForRange(services, fuelLogs, selectedVehicleIds, range.start, range.end);
  const costPerKm = kmDriven !== null && kmDriven > 0 ? roundMoney(totalSpend / kmDriven) : null;
  const pendingParts = getPendingPartsSummary(parts, services, vehicleId);

  // Vehículo con mayor gasto del período (empate -> alias alfabéticamente primero)
  let topVehicle = null;
  const scopedVehicles = vehicles
    .filter((v) => selectedVehicleIds.includes(v.id))
    .sort((a, b) => a.alias.localeCompare(b.alias, 'es', { sensitivity: 'base' }));

  for (const v of scopedVehicles) {
    const spend = roundMoney(vehicleSpendMap.get(v.id)?.spend || 0);
    if (spend > 0 && (!topVehicle || spend > topVehicle.spend)) {
      topVehicle = { id: v.id, alias: v.alias, spend };
    }
  }

  // Últimos 5 registros (incluye pendientes con su etiqueta)
  const recentRecords = buildUnifiedHistory({
    vehicles,
    services: inScopeServices,
    parts,
    fuelLogs: inScopeFuel
  }).slice(0, 5);

  // G-01: Gasto mensual por tipo (barras apiladas)
  const monthKeys = getMonthKeysInRange(range.start, range.end);
  const g01Map = new Map(monthKeys.map((k) => [k, { maintenance: 0, repair: 0, fuel: 0 }]));

  for (const srv of inScopeServices) {
    if (srv.status !== 'completed') continue;
    const bucket = g01Map.get(String(srv.date).slice(0, 7));
    if (!bucket) continue;
    const { totalCost } = calculateServiceCosts(srv, partsMap);
    if (srv.type === 'maintenance') bucket.maintenance += totalCost;
    else bucket.repair += totalCost;
  }
  for (const log of inScopeFuel) {
    const bucket = g01Map.get(String(log.date).slice(0, 7));
    if (bucket) bucket.fuel += Number(log.totalCost) || 0;
  }

  const g01 = {
    labels: monthKeys.map(formatMonthLabel),
    maintenance: monthKeys.map((k) => roundMoney(g01Map.get(k).maintenance)),
    repair: monthKeys.map((k) => roundMoney(g01Map.get(k).repair)),
    fuel: monthKeys.map((k) => roundMoney(g01Map.get(k).fuel)),
    hasData: totalSpend > 0
  };

  // G-02: Distribución por categoría (dona)
  const catEntries = [...categoryTotals.entries()].filter(([, val]) => val > 0);
  const g02 = {
    labels: catEntries.map(([cat]) => cat),
    values: catEntries.map(([, val]) => roundMoney(val)),
    hasData: catEntries.length > 0
  };

  // G-03: Rendimiento de combustible (líneas)
  const { points } = calculateFuelEfficiency(fuelLogs, vehicleId);
  const periodEfficiencyPoints = points.filter((p) => isDateInRange(p.date, range.start, range.end));
  const g03 = {
    labels: periodEfficiencyPoints.map((p) => p.date.slice(0, 10)),
    values: periodEfficiencyPoints.map((p) => Number(p.efficiency.toFixed(2))),
    hasData: periodEfficiencyPoints.length > 0
  };

  // G-04: Costo por kilómetro mes a mes (líneas; omite meses sin lecturas suficientes)
  const g04Labels = [];
  const g04Values = [];
  for (const ym of monthKeys) {
    const [yr, mo] = ym.split('-').map(Number);
    const mStart = `${ym}-01`;
    const mEnd = `${ym}-${pad2(new Date(yr, mo, 0).getDate())}`;
    const monthKm = calculateKmDrivenForRange(services, fuelLogs, selectedVehicleIds, mStart, mEnd);
    if (monthKm !== null && monthKm > 0) {
      const b = g01Map.get(ym);
      const mSpend = b.maintenance + b.repair + b.fuel;
      g04Labels.push(formatMonthLabel(ym));
      g04Values.push(roundMoney(mSpend / monthKm));
    }
  }
  const g04 = { labels: g04Labels, values: g04Values, hasData: g04Values.length > 0 };

  // G-05: Comparativa entre vehículos (barras agrupadas)
  const g05 = {
    labels: scopedVehicles.map((v) => v.alias),
    spend: scopedVehicles.map((v) => roundMoney(vehicleSpendMap.get(v.id)?.spend || 0)),
    servicesCount: scopedVehicles.map((v) => vehicleSpendMap.get(v.id)?.servicesCount || 0),
    hasData: scopedVehicles.some((v) => {
      const s = vehicleSpendMap.get(v.id);
      return s && (s.spend > 0 || s.servicesCount > 0);
    })
  };

  return {
    range,
    kpis: {
      totalSpend,
      maintenanceSpend: roundMoney(maintenanceRaw),
      repairSpend: roundMoney(repairRaw),
      fuelSpend: roundMoney(fuelRaw),
      associatedPartsSpend: roundMoney(associatedPartsRaw),
      pendingPartsSpend: pendingParts.totalCost,
      pendingPartsCount: pendingParts.count,
      kmDriven,
      costPerKm,
      topVehicle
    },
    recentRecords,
    charts: { g01, g02, g03, g04, g05 }
  };
}
