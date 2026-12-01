import { roundMoney } from '../utils/format.js';

function sortAsc(a, b) {
  const d = String(a.date || '').localeCompare(String(b.date || ''));
  if (d !== 0) return d;
  const c = String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
  if (c !== 0) return c;
  return (a.id || 0) - (b.id || 0);
}

/**
 * Calcula el rendimiento tanque a tanque por vehículo.
 * Devuelve:
 * - byLogId: Map<logId, { efficiency: number|null, deltaKm: number, segmentLiters: number }>
 * - points: puntos cronológicos con rendimiento calculable
 */
export function calculateFuelEfficiency(allFuelLogs, vehicleId = null) {
  const grouped = new Map();
  for (const log of allFuelLogs) {
    if (vehicleId !== null && vehicleId !== 'all' && log.vehicleId !== Number(vehicleId)) {
      continue;
    }
    if (!grouped.has(log.vehicleId)) grouped.set(log.vehicleId, []);
    grouped.get(log.vehicleId).push(log);
  }

  const byLogId = new Map();
  const points = [];

  for (const [vId, logs] of grouped.entries()) {
    const ordered = [...logs].sort(sortAsc);
    let lastFullLog = null;
    let accumulatedLiters = 0;

    for (const log of ordered) {
      const liters = Number(log.liters) || 0;

      if (!lastFullLog) {
        if (log.fullTank) {
          lastFullLog = log;
          accumulatedLiters = 0;
        }
        byLogId.set(log.id, { efficiency: null, deltaKm: 0, segmentLiters: 0 });
        continue;
      }

      accumulatedLiters += liters;

      if (!log.fullTank) {
        byLogId.set(log.id, { efficiency: null, deltaKm: 0, segmentLiters: 0 });
        continue;
      }

      const deltaKm = Number(log.odometer) - Number(lastFullLog.odometer);
      if (deltaKm > 0 && accumulatedLiters > 0) {
        const efficiency = deltaKm / accumulatedLiters;
        byLogId.set(log.id, { efficiency, deltaKm, segmentLiters: accumulatedLiters });
        points.push({
          logId: log.id,
          vehicleId: vId,
          date: log.date,
          odometer: log.odometer,
          deltaKm,
          liters: accumulatedLiters,
          efficiency
        });
      } else {
        byLogId.set(log.id, { efficiency: null, deltaKm: 0, segmentLiters: 0 });
      }

      lastFullLog = log;
      accumulatedLiters = 0;
    }
  }

  points.sort((a, b) => String(a.date).localeCompare(String(b.date)));
  return { byLogId, points };
}

export function calculateFuelPeriodSummary(filteredLogs, allFuelLogs) {
  const { byLogId } = calculateFuelEfficiency(allFuelLogs);

  let totalLiters = 0;
  let totalCost = 0;
  let segmentKm = 0;
  let segmentLiters = 0;

  for (const log of filteredLogs) {
    totalLiters += Number(log.liters) || 0;
    totalCost += Number(log.totalCost) || 0;

    const metric = byLogId.get(log.id);
    if (metric && metric.efficiency !== null && metric.deltaKm > 0 && metric.segmentLiters > 0) {
      segmentKm += metric.deltaKm;
      segmentLiters += metric.segmentLiters;
    }
  }

  return {
    count: filteredLogs.length,
    totalLiters,
    totalCost: roundMoney(totalCost),
    averageEfficiency: segmentLiters > 0 && segmentKm > 0 ? segmentKm / segmentLiters : null,
    byLogId
  };
}