import { escapeHtml } from '../data/utils.js';

export class EmptyState {
 constructor(container, { title = 'Sin registros', message = '', actionLabel = '', actionHref = '', onAction = null, icon = '📭' } = {}) {
   this.container = container;
   this.options = { title, message, actionLabel, actionHref, onAction, icon };
   this._onClick = this._handleClick.bind(this);
 }

 mount() {
   const { title, message, actionLabel, actionHref, icon } = this.options;
   let actionHtml = '';
   if (actionLabel && actionHref) {
     actionHtml = `<a href="${escapeHtml(actionHref)}" class="btn btn-primary">${escapeHtml(actionLabel)}</a>`;
   } else if (actionLabel) {
     actionHtml = `<button type="button" class="btn btn-primary" data-action="empty-cta">${escapeHtml(actionLabel)}</button>`;
   }

   this.container.innerHTML = `
     <div class="state-box">
       <div class="state-icon" aria-hidden="true">${escapeHtml(icon)}</div>
       <h2>${escapeHtml(title)}</h2>
       ${message ? `<p>${escapeHtml(message)}</p>` : ''}
       ${actionHtml}
     </div>
   `;
   this.container.addEventListener('click', this._onClick);
 }

 _handleClick(event) {
   if (event.target.closest('[data-action="empty-cta"]')) this.options.onAction?.();
 }

 destroy() {
   this.container.removeEventListener('click', this._onClick);
   this.container.innerHTML = '';
 }
}
