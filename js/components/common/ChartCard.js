import { escapeHtml } from '../../utils/format.js';
import { EmptyState } from './EmptyState.js';

export class ChartCard {
  constructor(
    container,
    { title = '', subtitle = '', wide = false, emptyTitle = 'Sin datos suficientes', emptyMessage = 'No hay datos para este gráfico en el período seleccionado.' } = {}
  ) {
    this.container = container;
    this.options = { title, subtitle, wide, emptyTitle, emptyMessage };
    this.cardEl = null;
    this.bodyEl = null;
    this.chartInstance = null;
    this.emptyState = null;
  }

  mount() {
    this.cardEl = document.createElement('section');
    this.cardEl.className = `card chart-card ${this.options.wide ? 'is-wide' : ''}`;
    this.cardEl.innerHTML = `
      <div class="card-header">
        <div>
          <h3>${escapeHtml(this.options.title)}</h3>
          ${this.options.subtitle ? `<span class="text-muted" style="font-size: 0.82rem;">${escapeHtml(this.options.subtitle)}</span>` : ''}
        </div>
      </div>
      <div class="card-body"></div>
    `;
    this.bodyEl = this.cardEl.querySelector('.card-body');
    this.container.appendChild(this.cardEl);
  }

  update(chartConfig, hasData) {
    this._destroyChart();
    this._destroyEmptyState();

    if (!this.bodyEl) return;

    if (!hasData) {
      this.bodyEl.innerHTML = '';
      this.emptyState = new EmptyState(this.bodyEl, {
        title: this.options.emptyTitle,
        message: this.options.emptyMessage,
        icon: '📊'
      });
      this.emptyState.mount();
      return;
    }

    if (typeof window.Chart !== 'function') {
      this.bodyEl.innerHTML = `
        <div class="alert alert-warning">
          No se encontró <code>lib/chart.umd.min.js</code>. Agrega Chart.js en local para visualizar este gráfico.
        </div>
      `;
      return;
    }

    this.bodyEl.innerHTML = `
      <div class="chart-canvas-wrap">
        <canvas role="img" aria-label="${escapeHtml(this.options.title)}"></canvas>
      </div>
    `;

    const canvas = this.bodyEl.querySelector('canvas');
    this.chartInstance = new window.Chart(canvas.getContext('2d'), chartConfig);
  }

  _destroyChart() {
    if (this.chartInstance) {
      this.chartInstance.destroy();
      this.chartInstance = null;
    }
  }

  _destroyEmptyState() {
    if (this.emptyState) {
      this.emptyState.destroy();
      this.emptyState = null;
    }
  }

  destroy() {
    this._destroyChart();
    this._destroyEmptyState();
    if (this.cardEl) {
      this.cardEl.remove();
      this.cardEl = null;
      this.bodyEl = null;
    }
  }
}
