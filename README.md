# EngineInShape — Sistema de Control de Mantenimiento de Vehículos (Web)

Aplicación web SPA en **JavaScript vanilla** (sin frameworks ni Web Components) para gestionar vehículos, mantenimientos, reparaciones, repuestos y consumo de combustible, con persistencia local en **IndexedDB** y preferencias en **LocalStorage**.

- **Despliegue público (HTTPS):** _[Insertar URL de Vercel / Netlify / GitHub Pages]_ — sigue **[DEPLOY.md](DEPLOY.md)** para publicarlo en Vercel y generar el QR de acceso.
- **Integrantes:** _[Integrante A]_ · _[Integrante B]_
- **Cátedra:** Universidad Rafael Urdaneta — Ingeniería de Computación · Trimestre 2026C

## Despliegue

La aplicación es estática y no requiere compilación. La guía paso a paso para publicarla en **Vercel** (recomendado), GitHub Pages o Netlify, y para generar el **QR de acceso** con `docs/qr.html`, está en **[DEPLOY.md](DEPLOY.md)**.

## Funcionalidades principales

- **Resumen (`#dashboard`):** KPIs del período, vehículo con mayor gasto, últimos 5 registros y 5 gráficos Chart.js (`G-01` a `G-05`) con filtros por período (mes, trimestre calendario, año, rango personalizado) y vehículo.
- **Vehículos (`#vehicles`, `#vehicle/:id`):** CRUD completo, catálogo editable (10 marcas × 4 modelos), archivado/reactivación, ficha detallada y borrado en cascada atómico con detalle de impacto.
- **Servicios (`#services`, `#service/new`, `#service/:id`):** Mantenimientos y reparaciones con tareas dinámicas, control de mano de obra, estado pendiente/completado y alta/asociación transaccional de repuestos.
- **Repuestos (`#parts`, `#part/new`, `#part/:id`):** Registro independiente o desde el servicio en modal, panel separado de pendientes e integridad referencial al eliminar.
- **Combustible (`#fuel`):** Cargas llenas y parciales, totales del período y rendimiento real tanque a tanque.
- **Historial (`#history`):** Línea de tiempo cronológica unificada con filtros y totales recalculados.
- **Ajustes (`#settings`):** Tema claro/oscuro, unidad (`km`/`mi`), moneda, formato de fecha, respaldo JSON validado en una transacción, almacenamiento persistente, datos de ejemplo, borrado confirmado por texto y controles PWA.

## Instalación y ejecución local

Debe servirse por HTTP (`localhost` o HTTPS) para soportar módulos ES y el Service Worker:

```bash
python3 -m http.server 8080
# o
npx serve .
```

Abrir <http://localhost:8080>.

## Estructura del proyecto (37 archivos de código)

- `css/`: `base.css`, `components.css`, `views.css`
- `js/data/`: `vehicleCatalog.js`, `storage.js`, `utils.js`, `backup.js`, `fleetRepository.js`, `maintenanceRepository.js`, `metrics.js`
- `js/components/`: `Router.js`, `Modal.js`, `ConfirmDialog.js`, `Toast.js`, `VehicleCard.js`, `VehicleForm.js`, `FuelForm.js`, `LoadingState.js`, `EmptyState.js`, `ErrorState.js`, `FilterBar.js`, `ChartCard.js`, `PartForm.js`
- `js/views/`: `DashboardView.js`, `VehiclesView.js`, `VehicleDetailView.js`, `ServicesView.js`, `ServiceFormView.js`, `ServiceDetailView.js`, `PartsView.js`, `PartDetailView.js`, `FuelView.js`, `HistoryView.js`, `SettingsView.js`
- `assets/vehicles/` (7 SVG locales), `assets/icons/` (iconos PWA), `lib/chart.umd.min.js` (Chart.js local)

## Modelo de datos (IndexedDB: `vehicle-maintenance-db`, v1)

| Store | Clave (`autoIncrement: true`) | Índices |
| --- | --- | --- |
| `vehicles` | `id` | `alias`, `type`, `fuelType`, `active` |
| `services` | `id` | `vehicleId`, `date`, `type`, `category`, `status`, `partIds` (multiEntry) |
| `parts` | `id` | `vehicleId`, `date`, `category` |
| `fuelLogs` | `id` | `vehicleId`, `date`, `fullTank` |

LocalStorage almacena únicamente preferencias con prefijo `vm.` y lectura tolerante a valores corruptos.

## Decisiones de diseño

- Se guarda `baseOdometer` en cada vehículo para que, al editar o eliminar servicios/cargas, el odómetro se recalcule como el máximo entre la ficha y las lecturas restantes sin disminuir jamás.
- Las listas usan carga incremental en lotes de 50 elementos (24 tarjetas en Vehículos) para mantener el rendimiento con más de 1.000 registros.
- `PartForm` funciona en modo modal (desde `ServiceDetailView`) y en modo página (`#part/new` y `#part/:id/edit`).
- Los selectores de marca y modelo emplean `<datalist>` editables para sugerir el catálogo y aceptar valores personalizados.

## Tecnologías y versión de Chart.js

- HTML5, CSS3, JavaScript ES Modules (vanilla).
- Chart.js: **v4.4.7** en `lib/chart.umd.min.js` (sin CDN).
- IndexedDB, LocalStorage, Web App Manifest y Service Worker.

## Plus PWA

- `manifest.webmanifest` configura nombre, `start_url`, `display: standalone`, colores e iconos 192×192 y 512×512.
- `sw.js` cachea todo el App Shell en `install` (`engineinshape-shell-v1.0.0`), depura versiones viejas en `activate` y atiende peticiones cache-first para abrir y operar offline.
- Ante una nueva versión del Service Worker, se muestra el aviso flotante de actualización y se aplica con `SKIP_WAITING` sin afectar IndexedDB.

## Capturas

Capturas reales de la aplicación con datos de ejemplo (archivos en `docs/screenshots/`):

### Resumen
![Resumen](docs/screenshots/dashboard.png)

### Vehículos
![Vehículos](docs/screenshots/vehicles.png)

### Detalle de vehículo
![Detalle de vehículo](docs/screenshots/vehicle-detail.png)

### Servicios
![Servicios](docs/screenshots/services.png)

### Detalle de servicio
![Detalle de servicio](docs/screenshots/service-detail.png)

### Repuestos
![Repuestos](docs/screenshots/parts.png)

### Combustible
![Combustible](docs/screenshots/fuel.png)

### Historial
![Historial](docs/screenshots/history.png)

### Ajustes
![Ajustes](docs/screenshots/settings.png)

### Modo sin conexión (PWA)
![Modo sin conexión](docs/screenshots/pwa-offline.png)

---

## Lista rápida de verificación final

- **Archivos incluidos en el repositorio:**
  - `lib/chart.umd.min.js` (Chart.js `4.4.7`).
  - `assets/icons/icon-192.png` y `assets/icons/icon-512.png`.
  - `manifest.webmanifest` y los 7 SVG de `assets/vehicles/`.
- **División limpia en Git:** El Integrante A crea y sube primero `index.html`, `manifest.webmanifest`, `assets/`, `lib/`, `css/base.css` y sus módulos de `js/data/` + `js/components/` + 4 vistas; el Integrante B sube en paralelo `css/components.css`, `css/views.css`, `maintenanceRepository.js`, `metrics.js`, sus 6 componentes y sus 7 vistas, integrando ambos en `js/app.js` y `sw.js`.
