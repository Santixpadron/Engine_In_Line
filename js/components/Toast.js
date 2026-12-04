import { escapeHtml } from '../data/utils.js';

let activeInstance = null;

export class Toast {
 constructor(container) {
   this.container = container;
   this.timers = new Map();
   activeInstance = this;
 }

 show(message, { type = 'info', duration = 3800 } = {}) {
   if (!this.container) return;
   const item = document.createElement('div');
   item.className = `toast toast-${type}`;
   item.setAttribute('role', type === 'error' ? 'alert' : 'status');
   item.innerHTML = `
     <span>${escapeHtml(message)}</span>
     <button type="button" class="btn btn-ghost btn-sm" aria-label="Cerrar notificación"><span aria-hidden="true">✕</span></button>
   `;

   const dismiss = () => {
     const t = this.timers.get(item);
     if (t) clearTimeout(t);
     this.timers.delete(item);
     item.remove();
   };

   item.querySelector('button').addEventListener('click', dismiss);
   this.container.appendChild(item);
   if (duration > 0) this.timers.set(item, setTimeout(dismiss, duration));
 }

 destroy() {
   for (const timer of this.timers.values()) clearTimeout(timer);
   this.timers.clear();
   if (this.container) this.container.innerHTML = '';
   if (activeInstance === this) activeInstance = null;
 }
}

export function notify(message, type = 'info', duration = 3800) {
 activeInstance?.show(message, { type, duration });
}
