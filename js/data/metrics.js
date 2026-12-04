import { compareRecordsDesc, roundMoney } from './utils.js';

const pad2 = (n) => String(n).padStart(2, '0');
const toYmd = (y, mIdx, d) => `${y}-${pad2(mIdx + 1)}-${pad2(d)}`;
const isDateInRange = (iso, start, end) => {
 const ymd = String(iso || '').slice(0, 10);
 return ymd >= start && ymd <= end;
};

/* --- Combustible (método tanque a tanque) --- */
export function calculateFuelEfficiency(allFuelLogs, vehicleId = null) {
 const grouped = new Map();
 for (const log of allFuelLogs) {
   if (vehicleId !== null && vehicleId !== 'all' && log.vehicleId !== Number(vehicleId)) continue;
   if (!grouped.has(log.vehicleId)) grouped.set(log.vehicleId, []);
   grouped.get(log.vehicleId).push(log);
 }

 const byLogId = new Map();
 const points = [];

 for (const [vId, logs] of grouped.entries()) {
   const ordered = [...logs].sort((a, b) => {
     const d = String(a.date || '').localeCompare(String(b.date || ''));
     if (d !== 0) return d;
     const c = String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
     return c !== 0 ? c : (a.id || 0) - (b.id || 0);
   });

   let lastFull = null;
   let accLiters = 0;

   for (const log of ordered) {
     const liters = Number(log.liters) || 0;
     if (!lastFull) {
       if (log.fullTank) { lastFull = log; accLiters = 0; }
       byLogId.set(log.id, { efficiency: null, deltaKm: 0, segmentLiters: 0 });
       continue;
     }

     accLiters += liters;
     if (!log.fullTank) {
       byLogId.set(log.id, { efficiency: null, deltaKm: 0, segmentLiters: 0 });
       continue;
     }

     const deltaKm = Number(log.odometer) - Number(lastFull.odometer);
     if (deltaKm > 0 && accLiters > 0) {
       const efficiency = deltaKm / accLiters;
       byLogId.set(log.id, { efficiency, deltaKm, segmentLiters: accLiters });
       points.push({ logId: log.id, vehicleId: vId, date: log.date, odometer: log.odometer, deltaKm, liters: accLiters, efficiency });
     } else {
       byLogId.set(log.id, { efficiency: null, deltaKm: 0, segmentLiters: 0 });
     }
     lastFull = log;
     accLiters = 0;
   }
 }

 points.sort((a, b) => String(a.date).localeCompare(String(b.date)));
 return { byLogId, points };
}

export function calculateFuelPeriodSummary(filteredLogs, allFuelLogs) {
 const { byLogId } = calculateFuelEfficiency(allFuelLogs);
 let totalLiters = 0, totalCost = 0, segKm = 0, segLiters = 0;

 for (const log of filteredLogs) {
   totalLiters += Number(log.liters) || 0;
   totalCost += Number(log.totalCost) || 0;
   const m = byLogId.get(log.id);
   if (m && m.efficiency !== null && m.deltaKm > 0 && m.segmentLiters > 0) {
     segKm += m.deltaKm;
     segLiters += m.segmentLiters;
   }
 }

 return {
   count: filteredLogs.length,
   totalLiters,
   totalCost: roundMoney(totalCost),
   averageEfficiency: segLiters > 0 && segKm > 0 ? segKm / segLiters : null,
   byLogId
 };
}

/* --- Servicios y Repuestos --- */
export const buildPartsMap = (parts = []) => new Map(parts.map((p) => [p.id, p]));

export function buildPartToServiceMap(services = []) {
 const map = new Map();
 for (const srv of services) {
   for (const pid of srv.partIds || []) if (!map.has(pid)) map.set(pid, srv);
 }
 return map;
}

export function calculateServiceCosts(service, partsMap) {
 const tasksRaw = (service.tasks || []).reduce((s, t) => s + (Number(t.cost) || 0), 0);
 const associatedParts = [];
 let partsRaw = 0;

 for (const pid of [...new Set(service.partIds || [])]) {
   const part = partsMap.get(pid);
   if (part) {
     associatedParts.push(part);
     partsRaw += Number(part.totalCost) || 0;
   }
 }

 const laborRaw = Number(service.laborCost) || 0;
 const totalRaw = tasksRaw + partsRaw + laborRaw;
 return {
   tasksTotal: roundMoney(tasksRaw),
   partsTotal: roundMoney(partsRaw),
   laborCost: roundMoney(laborRaw),
   totalCost: roundMoney(totalRaw),
   effectiveCost: service.status === 'completed' ? roundMoney(totalRaw) : 0,
   associatedParts
 };
}

export function getPendingPartsSummary(parts = [], services = [], vehicleId = 'all') {
 const attached = buildPartToServiceMap(services);
 const pending = parts.filter((p) => {
   if (attached.has(p.id)) return false;
   return vehicleId === 'all' || p.vehicleId === Number(vehicleId);
 });
 return {
   parts: pending,
   count: pending.length,
   totalCost: roundMoney(pending.reduce((s, p) => s + (Number(p.totalCost) || 0), 0))
 };
}

/* --- Historial y Resumen (Dashboard) --- */
export function getPeriodRange(period = 'month', customRange = {}) {
 const now = new Date();
 const y = now.getFullYear();
 const m = now.getMonth();

 if (period === 'quarter') {
   const q = Math.floor(m / 3) * 3;
   return { start: toYmd(y, q, 1), end: toYmd(y, q + 2, new Date(y, q + 3, 0).getDate()) };
 }
 if (period === 'year') return { start: `${y}-01-01`, end: `${y}-12-31` };
 if (period === 'custom' && customRange.start && customRange.end) {
   return customRange.start <= customRange.end
     ? { start: customRange.start, end: customRange.end }
     : { start: customRange.end, end: customRange.start };
 }
 return { start: toYmd(y, m, 1), end: toYmd(y, m, new Date(y, m + 1, 0).getDate()) };
}

export function calculateKmDrivenForRange(services, fuelLogs, vehicleIds, startYmd, endYmd) {
 let totalKm = 0;
 let valid = false;

 for (const vId of vehicleIds) {
   const readings = [];
   for (const s of services) if (s.vehicleId === vId && Number.isFinite(s.odometer)) readings.push({ date: s.date, createdAt: s.createdAt, odometer: s.odometer });
   for (const f of fuelLogs) if (f.vehicleId === vId && Number.isFinite(f.odometer)) readings.push({ date: f.date, createdAt: f.createdAt, odometer: f.odometer });

   readings.sort((a, b) => {
     const d = String(a.date).localeCompare(String(b.date));
     return d !== 0 ? d : String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
   });

   const before = readings.filter((r) => String(r.date).slice(0, 10) < startYmd);
   const inside = readings.filter((r) => isDateInRange(r.date, startYmd, endYmd));
   if (before.length > 0 && inside.length > 0) {
     const delta = inside[inside.length - 1].odometer - before[before.length - 1].odometer;
     if (delta >= 0) { totalKm += delta; valid = true; }
   }
 }
 return valid ? totalKm : null;
}

export function buildUnifiedHistory({ vehicles, services, parts, fuelLogs }) {
 const vMap = new Map(vehicles.map((v) => [v.id, v]));
 const pMap = buildPartsMap(parts);

 const sItems = services.map((srv) => {
   const costs = calculateServiceCosts(srv, pMap);
   return {
     recordType: 'service',
     id: srv.id,
     vehicleId: srv.vehicleId,
     vehicleAlias: vMap.get(srv.vehicleId)?.alias || 'Vehículo eliminado',
     date: srv.date,
     createdAt: srv.createdAt,
     odometer: srv.odometer,
     status: srv.status,
     serviceType: srv.type,
     category: srv.category,
     title: srv.description || srv.tasks?.[0]?.name || (srv.type === 'repair' ? 'Reparación' : 'Mantenimiento'),
     place: srv.workshop || '',
     notes: srv.notes || '',
     displayCost: costs.totalCost,
     effectiveCost: costs.effectiveCost,
     partsCount: costs.associatedParts.length
   };
 });

 const fItems = fuelLogs.map((log) => ({
   recordType: 'fuel',
   id: log.id,
   vehicleId: log.vehicleId,
   vehicleAlias: vMap.get(log.vehicleId)?.alias || 'Vehículo eliminado',
   date: log.date,
   createdAt: log.createdAt,
   odometer: log.odometer,
   status: log.fullTank ? 'full' : 'partial',
   title: `Carga de combustible (${log.liters} L)`,
   place: log.station || '',
   notes: log.notes || '',
   displayCost: roundMoney(log.totalCost),
   effectiveCost: roundMoney(log.totalCost),
   partsCount: 0
 }));

 return [...sItems, ...fItems].sort(compareRecordsDesc);
}

function getMonthKeysInRange(startYmd, endYmd) {
 const [sy, sm] = startYmd.split('-').map(Number);
 const [ey, em] = endYmd.split('-').map(Number);
 const keys = [];
 for (let y = sy, m = sm; (y < ey || (y === ey && m <= em)) && keys.length < 60; ) {
   keys.push(`${y}-${pad2(m)}`);
   if (++m > 12) { m = 1; y += 1; }
 }
 return keys;
}

const formatMonthLabel = (ym) => {
 const [y, m] = ym.split('-').map(Number);
 return new Intl.DateTimeFormat('es-ES', { month: 'short', year: '2-digit' }).format(new Date(y, m - 1, 1));
};

export function calculateDashboardData({ vehicles, services, parts, fuelLogs, period = 'month', customRange = {}, vehicleId = 'all' }) {
 const range = getPeriodRange(period, customRange);
 const pMap = buildPartsMap(parts);
 const vIds = vehicleId === 'all' ? vehicles.map((v) => v.id) : [Number(vehicleId)];

 const inServices = services.filter((s) => vIds.includes(s.vehicleId) && isDateInRange(s.date, range.start, range.end));
 const inFuel = fuelLogs.filter((f) => vIds.includes(f.vehicleId) && isDateInRange(f.date, range.start, range.end));

 let maintRaw = 0, repairRaw = 0, assocPartsRaw = 0, fuelRaw = 0;
 const catTotals = new Map();
 const vStats = new Map(vIds.map((id) => [id, { spend: 0, servicesCount: 0 }]));

 for (const srv of inServices) {
   if (srv.status !== 'completed') continue;
   const costs = calculateServiceCosts(srv, pMap);
   if (srv.type === 'maintenance') maintRaw += costs.totalCost;
   else repairRaw += costs.totalCost;
   assocPartsRaw += costs.partsTotal;
   catTotals.set(srv.category, (catTotals.get(srv.category) || 0) + costs.totalCost);
   const st = vStats.get(srv.vehicleId);
   if (st) { st.spend += costs.totalCost; st.servicesCount += 1; }
 }

 for (const log of inFuel) {
   const cost = Number(log.totalCost) || 0;
   fuelRaw += cost;
   const st = vStats.get(log.vehicleId);
   if (st) st.spend += cost;
 }

 const totalSpend = roundMoney(maintRaw + repairRaw + fuelRaw);
 const kmDriven = calculateKmDrivenForRange(services, fuelLogs, vIds, range.start, range.end);
 const costPerKm = kmDriven !== null && kmDriven > 0 ? roundMoney(totalSpend / kmDriven) : null;
 const pendingParts = getPendingPartsSummary(parts, services, vehicleId);

 const scopedVehicles = vehicles
   .filter((v) => vIds.includes(v.id))
   .sort((a, b) => a.alias.localeCompare(b.alias, 'es', { sensitivity: 'base' }));

 let topVehicle = null;
 for (const v of scopedVehicles) {
   const spend = roundMoney(vStats.get(v.id)?.spend || 0);
   if (spend > 0 && (!topVehicle || spend > topVehicle.spend)) topVehicle = { id: v.id, alias: v.alias, spend };
 }

 const recentRecords = buildUnifiedHistory({ vehicles, services: inServices, parts, fuelLogs: inFuel }).slice(0, 5);
 const monthKeys = getMonthKeysInRange(range.start, range.end);
 const g01Map = new Map(monthKeys.map((k) => [k, { maintenance: 0, repair: 0, fuel: 0 }]));

 for (const srv of inServices) {
   if (srv.status !== 'completed') continue;
   const b = g01Map.get(String(srv.date).slice(0, 7));
   if (!b) continue;
   const { totalCost } = calculateServiceCosts(srv, pMap);
   if (srv.type === 'maintenance') b.maintenance += totalCost;
   else b.repair += totalCost;
 }
 for (const log of inFuel) {
   const b = g01Map.get(String(log.date).slice(0, 7));
   if (b) b.fuel += Number(log.totalCost) || 0;
 }

 const g01 = {
   labels: monthKeys.map(formatMonthLabel),
   maintenance: monthKeys.map((k) => roundMoney(g01Map.get(k).maintenance)),
   repair: monthKeys.map((k) => roundMoney(g01Map.get(k).repair)),
   fuel: monthKeys.map((k) => roundMoney(g01Map.get(k).fuel)),
   hasData: totalSpend > 0
 };

 const catEntries = [...catTotals.entries()].filter(([, val]) => val > 0);
 const g02 = { labels: catEntries.map(([c]) => c), values: catEntries.map(([, v]) => roundMoney(v)), hasData: catEntries.length > 0 };

 const effPoints = calculateFuelEfficiency(fuelLogs, vehicleId).points.filter((p) => isDateInRange(p.date, range.start, range.end));
 const g03 = {
   labels: effPoints.map((p) => p.date.slice(0, 10)),
   values: effPoints.map((p) => Number(p.efficiency.toFixed(2))),
   hasData: effPoints.length > 0
 };

 const g04Labels = [], g04Values = [];
 for (const ym of monthKeys) {
   const [yr, mo] = ym.split('-').map(Number);
   const mKm = calculateKmDrivenForRange(services, fuelLogs, vIds, `${ym}-01`, `${ym}-${pad2(new Date(yr, mo, 0).getDate())}`);
   if (mKm !== null && mKm > 0) {
     const b = g01Map.get(ym);
     g04Labels.push(formatMonthLabel(ym));
     g04Values.push(roundMoney((b.maintenance + b.repair + b.fuel) / mKm));
   }
 }
 const g04 = { labels: g04Labels, values: g04Values, hasData: g04Values.length > 0 };

 const g05 = {
   labels: scopedVehicles.map((v) => v.alias),
   spend: scopedVehicles.map((v) => roundMoney(vStats.get(v.id)?.spend || 0)),
   servicesCount: scopedVehicles.map((v) => vStats.get(v.id)?.servicesCount || 0),
   hasData: scopedVehicles.some((v) => {
     const s = vStats.get(v.id);
     return s && (s.spend > 0 || s.servicesCount > 0);
   })
 };

 return {
   range,
   kpis: {
     totalSpend,
     maintenanceSpend: roundMoney(maintRaw),
     repairSpend: roundMoney(repairRaw),
     fuelSpend: roundMoney(fuelRaw),
     associatedPartsSpend: roundMoney(assocPartsRaw),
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
