import { escapeHtml } from '../data/utils.js';

export class ErrorState {
 constructor(container, { title = 'Ocurrió un problema', message = 'No se pudo completar la operación.', onRetry = null, showHomeLink = true } = {}) {
   this.container = container;
   this.options = { title, message, onRetry, showHomeLink };
   this._onClick = this._handleClick.bind(this);
 }

 mount() {
   const { title, message, onRetry, showHomeLink } = this.options;
   this.container.innerHTML = `
     <div class="state-box" role="alert">
       <div class="state-icon" aria-hidden="true">⚠️</div>
       <h2>${escapeHtml(title)}</h2>
       <p>${escapeHtml(message)}</p>
       <div class="page-actions" style="justify-content: center;">
         ${typeof onRetry === 'function' ? '<button type="button" class="btn btn-primary" data-action="retry">Reintentar</button>' : ''}
         ${showHomeLink ? '<a href="#dashboard" class="btn btn-secondary">Ir al Resumen</a>' : ''}
       </div>
     </div>
   `;
   this.container.addEventListener('click', this._onClick);
 }

 _handleClick(event) {
   if (event.target.closest('[data-action="retry"]')) this.options.onRetry?.();
 }

 destroy() {
   this.container.removeEventListener('click', this._onClick);
   this.container.innerHTML = '';
 }
}
