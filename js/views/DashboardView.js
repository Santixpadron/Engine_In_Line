import { PERIOD_OPTIONS } from '../data/vehicleCatalog.js';
import { getAllVehicles } from '../repositories/vehicleRepository.js';
import { getAllServices } from '../repositories/serviceRepository.js';
import { getAllParts } from '../repositories/partRepository.js';
import { getAllFuelLogs } from '../repositories/fuelRepository.js';
import { calculateDashboardData } from '../domain/dashboardMetrics.js';
import { getPreference, setPreference } from '../storage/preferences.js';
import {
  KM_PER_MILE,
  escapeHtml,
  formatCurrency,
  formatDate,
  formatDistance,
  roundMoney
} from '../utils/format.js';
import { LoadingState } from '../components/common/LoadingState.js';
import { EmptyState } from '../components/common/EmptyState.js';
import { ErrorState } from '../components/common/ErrorState.js';
import { FilterBar } from '../components/common/FilterBar.js';
import { ChartCard } from '../components/common/ChartCard.js';

const DOUGHNUT_COLORS = [
  '#0f766e', '#0284c7', '#d97706', '#dc2626',
  '#7c3aed', '#16a34a', '#db2777', '#475569'
];

export class DashboardView {
  constructor(container, params, router) {
    this.container = container;
    this.router = router;
    this.data = { vehicles: [], services: [], parts: [], fuelLogs: [] };
    this.destroyed = false;

    const savedRange = getPreference('lastCustomRange');
    const savedVehicle = getPreference('lastDashboardVehicleId');
    const defaultVehicle = getPreference('defaultVehicleId');

    this.filters = {
      vehicleId: String(savedVehicle ?? defaultVehicle ?? 'all'),
      period: getPreference('lastPeriod') || 'month',
      start: savedRange.start || '',
      end: savedRange.end || ''
    };

    this.filterBar = null;
    this.stateComponent = null;
    this.recentEmptyState = null;
    this.chartCards = {};
  }

  async mount() {
    this.container.innerHTML = `
      <div class="page-header">
        <div class="page-title-group">
          <h1>Resumen</h1>
          <p class="page-subtitle">Estado general, costos acumulados y rendimiento de tus vehículos.</p>
        </div>
        <div class="page-actions">
          <a href="#service/new" class="btn btn-secondary btn-sm">+ Servicio</a>
          <a href="#fuel" class="btn btn-primary btn-sm">+ Combustible</a>
        </div>
      </div>
      <div id="dashboard-filter-root"></div>
      <div id="dashboard-body-root"></div>
    `;

    await this._loadData();
  }

  async _loadData() {
    const bodyRoot = this.container.querySelector('#dashboard-body-root');
    this._clearBody();
    this.stateComponent = new LoadingState(bodyRoot, { message: 'Calculando indicadores y gráficos...' });
    this.stateComponent.mount();

    try {
      const [vehicles, services, parts, fuelLogs] = await Promise.all([
        getAllVehicles(),
        getAllServices(),
        getAllParts(),
        getAllFuelLogs()
      ]);
      if (this.destroyed) return;

      this.data = { vehicles, services, parts, fuelLogs };

      if (
        this.filters.vehicleId !== 'all' &&
        !vehicles.some((v) => v.id === Number(this.filters.vehicleId))
      ) {
        this.filters.vehicleId = 'all';
        setPreference('lastDashboardVehicleId', 'all');
      }

      if (vehicles.length === 0) {
        this._clearBody();
        this.filterBar?.destroy();
        this.filterBar = null;
        this.stateComponent = new EmptyState(bodyRoot, {
          icon: '🚗',
          title: 'Bienvenido a AutoControl',
          message: 'Registra tu primer vehículo para comenzar a visualizar gastos, mantenimientos y rendimiento.',
          actionLabel: 'Agregar vehículo',
          actionHref: '#vehicles'
        });
        this.stateComponent.mount();
        return;
      }

      this._mountFilterBar();
      this._renderDashboard();
    } catch (err) {
      if (this.destroyed) return;
      this._clearBody();
      this.stateComponent = new ErrorState(bodyRoot, {
        title: 'No se pudo cargar el Resumen',
        message: err?.message || 'Ocurrió un error al consultar los registros locales.',
        onRetry: () => this._loadData(),
        showHomeLink: false
      });
      this.stateComponent.mount();
    }
  }

  _buildFilterFields() {
    const isCustom = this.filters.period === 'custom';
    return [
      {
        name: 'vehicleId',
        label: 'Vehículo',
        type: 'select',
        defaultValue: 'all',
        options: [
          { value: 'all', label: 'Todos los vehículos' },
          ...this.data.vehicles.map((v) => ({
            value: String(v.id),
            label: v.active ? v.alias : `${v.alias} (Archivado)`
          }))
        ]
      },
      {
        name: 'period',
        label: 'Período',
        type: 'select',
        defaultValue: 'month',
        options: PERIOD_OPTIONS
      },
      { name: 'start', label: 'Desde', type: 'date', defaultValue: '', hidden: !isCustom },
      { name: 'end', label: 'Hasta', type: 'date', defaultValue: '', hidden: !isCustom }
    ];
  }

  _mountFilterBar() {
    const filterRoot = this.container.querySelector('#dashboard-filter-root');
    this.filterBar?.destroy();
    this.filterBar = new FilterBar(filterRoot, {
      fields: this._buildFilterFields(),
      values: this.filters,
      showReset: false,
      onChange: (next, changedName) => {
        this.filters = next;
        setPreference('lastPeriod', next.period);
        setPreference(
          'lastDashboardVehicleId',
          next.vehicleId === 'all' ? 'all' : Number(next.vehicleId)
        );
        setPreference('lastCustomRange', { start: next.start || '', end: next.end || '' });

        if (changedName === 'period') {
          this.filterBar.updateFields(this._buildFilterFields(), this.filters);
        }
        this._renderDashboard();
      }
    });
    this.filterBar.mount();
  }

  _renderDashboard() {
    const bodyRoot = this.container.querySelector('#dashboard-body-root');
    this._clearBody();

    const unit = getPreference('distanceUnit');
    const metrics = calculateDashboardData({
      ...this.data,
      period: this.filters.period,
      customRange: { start: this.filters.start, end: this.filters.end },
      vehicleId: this.filters.vehicleId
    });

    const { kpis, range, recentRecords, charts } = metrics;
    const costPerUnit =
      kpis.costPerKm !== null
        ? roundMoney(unit === 'mi' ? kpis.costPerKm * KM_PER_MILE : kpis.costPerKm)
        : null;

    bodyRoot.innerHTML = `
      <p class="text-muted" style="margin: 0 0 0.85rem; font-size: 0.88rem;">
        Período analizado: <strong>${escapeHtml(formatDate(range.start))}</strong> al <strong>${escapeHtml(formatDate(range.end))}</strong>
      </p>

      <section class="kpi-grid" aria-label="Indicadores principales">
        <div class="card kpi-card is-highlight">
          <span class="kpi-label">Gasto total</span>
          <span class="kpi-value num">${escapeHtml(formatCurrency(kpis.totalSpend))}</span>
          <span class="kpi-sub">Servicios completados + combustible</span>
        </div>
        <div class="card kpi-card">
          <span class="kpi-label">Mantenimiento</span>
          <span class="kpi-value num">${escapeHtml(formatCurrency(kpis.maintenanceSpend))}</span>
          <span class="kpi-sub">Preventivo (incluye repuestos)</span>
        </div>
        <div class="card kpi-card">
          <span class="kpi-label">Reparaciones</span>
          <span class="kpi-value num">${escapeHtml(formatCurrency(kpis.repairSpend))}</span>
          <span class="kpi-sub">Correctivo (incluye repuestos)</span>
        </div>
        <div class="card kpi-card">
          <span class="kpi-label">Combustible</span>
          <span class="kpi-value num">${escapeHtml(formatCurrency(kpis.fuelSpend))}</span>
          <span class="kpi-sub">Cargas del período</span>
        </div>
        <div class="card kpi-card">
          <span class="kpi-label">Distancia recorrida</span>
          <span class="kpi-value num">${kpis.kmDriven !== null ? escapeHtml(formatDistance(kpis.kmDriven, unit)) : '—'}</span>
          <span class="kpi-sub">Diferencia de odómetro</span>
        </div>
        <div class="card kpi-card">
          <span class="kpi-label">Costo por ${escapeHtml(unit)}</span>
          <span class="kpi-value num">${costPerUnit !== null ? `${escapeHtml(formatCurrency(costPerUnit))}/${escapeHtml(unit)}` : '—'}</span>
          <span class="kpi-sub">Gasto total ÷ distancia</span>
        </div>
        <div class="card kpi-card">
          <span class="kpi-label">Repuestos en servicios</span>
          <span class="kpi-value num">${escapeHtml(formatCurrency(kpis.associatedPartsSpend))}</span>
          <span class="kpi-sub">Informativo (ya incluido)</span>
        </div>
        <div class="card kpi-card is-info">
          <span class="kpi-label">Repuestos pendientes</span>
          <span class="kpi-value num">${escapeHtml(formatCurrency(kpis.pendingPartsSpend))}</span>
          <span class="kpi-sub">${kpis.pendingPartsCount} sin servicio (no suma al total)</span>
        </div>
        <div class="card kpi-card">
          <span class="kpi-label">Vehículo con mayor gasto</span>
          <span class="kpi-value" style="font-size: 1.15rem;">
            ${kpis.topVehicle ? `<a href="#vehicle/${kpis.topVehicle.id}">${escapeHtml(kpis.topVehicle.alias)}</a>` : '—'}
          </span>
          <span class="kpi-sub num">${kpis.topVehicle ? escapeHtml(formatCurrency(kpis.topVehicle.spend)) : 'Sin gastos en el período'}</span>
        </div>
      </section>

      <section class="charts-grid" id="dashboard-charts-root" aria-label="Gráficos estadísticos"></section>

      <section class="card">
        <div class="card-header">
          <h2>Últimos 5 registros del período</h2>
          <a href="#history" class="btn btn-ghost btn-sm">Ver historial completo</a>
        </div>
        <div class="card-body" id="dashboard-recent-root"></div>
      </section>
    `;

    this._renderCharts(charts, unit);
    this._renderRecent(recentRecords, unit);
  }

  _renderCharts(charts, unit) {
    const chartsRoot = this.container.querySelector('#dashboard-charts-root');
    const effUnit = unit === 'mi' ? 'mi/L' : 'km/L';

    this.chartCards.g01 = new ChartCard(chartsRoot, {
      title: 'Gasto mensual por tipo',
      subtitle: 'Mantenimiento, reparación y combustible (barras apiladas)',
      wide: true
    });
    this.chartCards.g01.mount();
    this.chartCards.g01.update(
      {
        type: 'bar',
        data: {
          labels: charts.g01.labels,
          datasets: [
            { label: 'Mantenimiento', data: charts.g01.maintenance, backgroundColor: '#0f766e' },
            { label: 'Reparación', data: charts.g01.repair, backgroundColor: '#d97706' },
            { label: 'Combustible', data: charts.g01.fuel, backgroundColor: '#0284c7' }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          scales: { x: { stacked: true }, y: { stacked: true, beginAtZero: true } }
        }
      },
      charts.g01.hasData
    );

    this.chartCards.g02 = new ChartCard(chartsRoot, {
      title: 'Distribución por categoría',
      subtitle: 'Servicios completados (incluye repuestos)'
    });
    this.chartCards.g02.mount();
    this.chartCards.g02.update(
      {
        type: 'doughnut',
        data: {
          labels: charts.g02.labels,
          datasets: [
            {
              data: charts.g02.values,
              backgroundColor: charts.g02.labels.map((_, i) => DOUGHNUT_COLORS[i % DOUGHNUT_COLORS.length])
            }
          ]
        },
        options: { responsive: true, maintainAspectRatio: false }
      },
      charts.g02.hasData
    );

    const effValues = charts.g03.values.map((v) =>
      Number((unit === 'mi' ? v / KM_PER_MILE : v).toFixed(2))
    );
    this.chartCards.g03 = new ChartCard(chartsRoot, {
      title: `Rendimiento de combustible (${effUnit})`,
      subtitle: 'Evolución tanque a tanque entre cargas llenas',
      emptyMessage: 'Registra al menos dos cargas con tanque lleno para ver el rendimiento.'
    });
    this.chartCards.g03.mount();
    this.chartCards.g03.update(
      {
        type: 'line',
        data: {
          labels: charts.g03.labels.map((d) => formatDate(d)),
          datasets: [
            {
              label: `Rendimiento (${effUnit})`,
              data: effValues,
              borderColor: '#0f766e',
              backgroundColor: 'rgba(15, 118, 110, 0.16)',
              tension: 0.25,
              fill: true
            }
          ]
        },
        options: { responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true } } }
      },
      charts.g03.hasData
    );

    const costUnitValues = charts.g04.values.map((v) =>
      roundMoney(unit === 'mi' ? v * KM_PER_MILE : v)
    );
    this.chartCards.g04 = new ChartCard(chartsRoot, {
      title: `Costo por ${unit} mes a mes`,
      subtitle: 'Se omiten meses sin lecturas suficientes de odómetro',
      emptyMessage: 'Se requieren lecturas de odómetro previas y dentro de cada mes.'
    });
    this.chartCards.g04.mount();
    this.chartCards.g04.update(
      {
        type: 'line',
        data: {
          labels: charts.g04.labels,
          datasets: [
            {
              label: `Costo / ${unit}`,
              data: costUnitValues,
              borderColor: '#d97706',
              backgroundColor: 'rgba(217, 119, 6, 0.16)',
              tension: 0.25,
              fill: true
            }
          ]
        },
        options: { responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true } } }
      },
      charts.g04.hasData
    );

    this.chartCards.g05 = new ChartCard(chartsRoot, {
      title: 'Comparativa entre vehículos',
      subtitle: 'Gasto total y cantidad de servicios completados en el período'
    });
    this.chartCards.g05.mount();
    this.chartCards.g05.update(
      {
        type: 'bar',
        data: {
          labels: charts.g05.labels,
          datasets: [
            { label: 'Gasto total', data: charts.g05.spend, backgroundColor: '#0284c7', yAxisID: 'y' },
            { label: 'Servicios', data: charts.g05.servicesCount, backgroundColor: '#16a34a', yAxisID: 'y1' }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          scales: {
            y: { beginAtZero: true, position: 'left' },
            y1: { beginAtZero: true, position: 'right', grid: { drawOnChartArea: false }, ticks: { precision: 0 } }
          }
        }
      },
      charts.g05.hasData
    );
  }

  _renderRecent(recentRecords, unit) {
    const recentRoot = this.container.querySelector('#dashboard-recent-root');
    if (recentRecords.length === 0) {
      this.recentEmptyState = new EmptyState(recentRoot, {
        icon: '📋',
        title: 'Sin actividad en este período',
        message: 'No hay servicios ni cargas de combustible para los filtros seleccionados.'
      });
      this.recentEmptyState.mount();
      return;
    }

    recentRoot.innerHTML = `
      <div class="timeline-list">
        ${recentRecords.map((item) => {
          const isService = item.recordType === 'service';
          const isPending = isService && item.status === 'pending';
          const marker = isPending ? 'is-pending' : (isService ? 'is-service' : 'is-fuel');
          const href = isService ? `#service/${item.id}` : '#fuel';
          return `
            <article class="card timeline-item">
              <div class="timeline-marker ${marker}" aria-hidden="true"></div>
              <div class="timeline-content">
                <div class="record-badges">
                  <span class="badge ${isService ? 'badge-primary' : 'badge-info'}">
                    ${isService ? (item.serviceType === 'repair' ? 'Reparación' : 'Mantenimiento') : 'Combustible'}
                  </span>
                  ${isPending ? '<span class="badge badge-warning">Pendiente</span>' : ''}
                  <span class="badge badge-neutral">${escapeHtml(item.vehicleAlias)}</span>
                </div>
                <h3 class="record-title"><a href="${href}">${escapeHtml(item.title)}</a></h3>
                <div class="record-meta">
                  <span>${escapeHtml(formatDate(item.date, { includeTime: true }))}</span>
                  <span class="num">${escapeHtml(formatDistance(item.odometer, unit))}</span>
                </div>
              </div>
              <div class="timeline-side">
                <span class="record-amount num">${escapeHtml(formatCurrency(item.displayCost))}</span>
                ${isPending ? '<span class="text-muted" style="font-size:0.78rem;">No suma al total</span>' : ''}
              </div>
            </article>
          `;
        }).join('')}
      </div>
    `;
  }

  _clearBody() {
    this.stateComponent?.destroy();
    this.stateComponent = null;
    this.recentEmptyState?.destroy();
    this.recentEmptyState = null;
    for (const card of Object.values(this.chartCards)) card.destroy();
    this.chartCards = {};
    const bodyRoot = this.container.querySelector('#dashboard-body-root');
    if (bodyRoot) bodyRoot.innerHTML = '';
  }

  destroy() {
    this.destroyed = true;
    this._clearBody();
    this.filterBar?.destroy();
    this.container.innerHTML = '';
  }
}
