import { roundMoney } from '../utils/format.js';

export function buildPartsMap(parts = []) {
  return new Map(parts.map((p) => [p.id, p]));
}

export function buildPartToServiceMap(services = []) {
  const map = new Map();
  for (const srv of services) {
    for (const pid of srv.partIds || []) {
      if (!map.has(pid)) map.set(pid, srv);
    }
  }
  return map;
}

export function calculateServiceCosts(service, partsMap) {
  const tasksTotalRaw = (service.tasks || []).reduce(
    (sum, t) => sum + (Number(t.cost) || 0),
    0
  );

  // Deduplicación defensiva para garantizar que cada repuesto sume una sola vez
  const uniquePartIds = [...new Set(service.partIds || [])];
  const associatedParts = [];
  let partsTotalRaw = 0;

  for (const pid of uniquePartIds) {
    const part = partsMap.get(pid);
    if (part) {
      associatedParts.push(part);
      partsTotalRaw += Number(part.totalCost) || 0;
    }
  }

  const laborRaw = Number(service.laborCost) || 0;
  const totalRaw = tasksTotalRaw + partsTotalRaw + laborRaw;

  return {
    tasksTotal: roundMoney(tasksTotalRaw),
    partsTotal: roundMoney(partsTotalRaw),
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
    if (vehicleId !== 'all' && p.vehicleId !== Number(vehicleId)) return false;
    return true;
  });

  const totalRaw = pending.reduce((sum, p) => sum + (Number(p.totalCost) || 0), 0);
  return {
    parts: pending,
    count: pending.length,
    totalCost: roundMoney(totalRaw)
  };
}
