# 🚌 TUSoria — Transporte Urbano de Soria en Tiempo Real

[![Vite](https://img.shields.io/badge/Vite-8.2+-646CFF?style=flat&logo=vite&logoColor=white)](https://vitejs.dev/)
[![React](https://img.shields.io/badge/React-19+-61DAFB?style=flat&logo=react&logoColor=black)](https://react.dev/)
[![Vitest](https://img.shields.io/badge/Tests-140%20passing-brightgreen?style=flat&logo=vitest&logoColor=white)](https://vitest.dev/)
[![PWA](https://img.shields.io/badge/PWA-Installable-blueviolet?style=flat&logo=pwa&logoColor=white)](https://web.dev/progressive-web-apps/)

**TUSoria** es una aplicación web progresiva (PWA) y app nativa Android de alto rendimiento, diseñada para consultar en tiempo real el transporte urbano de la ciudad de Soria (Avanza Soria) y la conexión metropolitana con Golmayo / Las Camaretas.

Permite consultar el mapa, las llegadas estimadas, la matriz de horarios integrada y planificar rutas punto a punto. La procedencia y fecha de los horarios se detallan en la sección de fuentes; no se consideran actualizados hasta completar la revisión de Avanza.

---

## 📱 Aplicación Android

La aplicación web puede empaquetarse con Capacitor; su configuración de producción conserva `server.url` en Vercel y carga la aplicación desde `https://tu-soria.vercel.app`.

El artefacto histórico adjunto a la release `latest-apk` se llama `app-debug.apk`. No se ha verificado su firma ni que pueda actualizarse sobre instalaciones previas, así que no se presenta como una versión Release actualizable. El flujo de Release requiere un almacén de firma estable guardado como secretos de GitHub Actions (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEY_ALIAS`, `ANDROID_KEYSTORE_PASSWORD` y `ANDROID_KEY_PASSWORD`). No se guardan ni solicitan claves de firma en el repositorio o en el chat. Hasta que esos secretos se configuren y el flujo se ejecute con éxito, no se puede garantizar la firma ni la actualización sobre el APK anterior.

> La compilación, instalación y actualización en un dispositivo Android real no se han probado en esta auditoría. Consulta `.github/workflows/build-apk.yml` y `docs/ANDROID_RELEASE.md` para el proceso de Release.

---

## ✨ Características Principales

### 🗺️ 1. Mapa Interactivo en Vivo
- Visualización de la red completa de paradas y trazados oficiales.
- Renderizado de alto rendimiento a 60 FPS con aceleración por hardware (`preferCanvas: true`, GPU compositing).
- Flechas direccionales dinámicas y visualización de rutas con un solo clic.

### ⏱️ 2. Motor de Tiempos de Llegada Híbrido (SAE 2.0)
- **ETA SAE:** el cliente consulta el proxy de Avanza en Vercel y puede combinar llegadas, GPS y horarios integrados. Esta auditoría no probó el endpoint de Avanza en vivo.
- **Interpolación Topológica Progresiva:** Si una parada no reporta señal GPS directa, el algoritmo busca la parada ancla anterior en el grafo de la línea y calcula el tiempo exacto de llegada considerando la velocidad comercial media.
- **Fallback programado:** si no hay ETA en vivo disponible, calcula la próxima salida usando la matriz horaria integrada (con la fecha de procedencia y revisión pendiente indicadas más abajo).

### 🧭 3. Planificador Inteligente de Rutas
- **`⏱️ Salir ahora`**: Busca las mejores opciones con el tráfico y estado actual de los autobuses.
- **`🕐 Salir a las...`**: Planifica trayectos a futuro especificando hora y día (`Hoy` / `Mañana`).
- **`🏁 Llegar a las...`** *(Backward Scheduling)*: Permite fijar la hora a la que necesitas estar en tu destino (ej. Hospital o Estación) y calcula hacia atrás a qué hora exacta debes salir de casa.
- **Transbordos optimizados:** Detección de enlaces en paradas hub (Mariano Granados, Hospital, Estación de Autobuses, etc.) con margen de seguridad mínimo de 2 minutos.

### 📅 4. Horarios de la red
- La matriz local identifica como fuente el folleto de Avanza vigente desde el 20 de marzo de 2025.
- La página oficial enlaza ahora un folleto de septiembre de 2025; la matriz aún requiere una comparación completa línea por línea y no se afirma que esté reconciliada o vigente.
- El flujo de revisión descarga y extrae el PDF oficial, comprueba cobertura de líneas y horarios y genera un artefacto para revisión; no cambia ni publica horarios automáticamente. Consulta [`docs/AVANZA_SOURCES.md`](docs/AVANZA_SOURCES.md).
- La tabla interactiva se desglosa por paradas y expediciones estándar y con prolongaciones (`*Calaverón` y `*Polígono`).

### 📱 5. PWA (Progressive Web App) Offline-Ready
- Totalmente instalable en iOS, Android y escritorio.
- Iconos adaptativos W3C con zona segura *Maskable* (192x192 y 512x512).
- Service Worker con caché inteligente (Workbox).

### 🔔 6. Avisos de servicio
- Avisos gestionados manualmente desde `/admin`, con borradores, severidad, líneas y fechas de vigencia.
- Acceso con contraseña de administrador aleatoria almacenada como secreto en el servidor.
- El archivo maestro vive en un repositorio privado de GitHub; el endpoint público solo entrega avisos publicados y vigentes.
- Guía de despliegue: [`docs/ALERTS_ADMIN.md`](docs/ALERTS_ADMIN.md).

---

## 🚏 Red de Líneas y Recorridos

| Línea | Denominación Oficial | Recorrido / Terminales | Tipo de Servicio |
|:---:|:---|:---|:---:|
| **L1** | Centro – Hospitales (vía Pajaritos) | Plaza Mariano Granados ➔ Campus Los Pajaritos ➔ Hospital Santa Bárbara (*Calaverón) | Laborables y sábados |
| **L2** | Centro – Polígono – Estación Autobuses | El Salvador ➔ Estación Autobuses ➔ Santa Bárbara (*Polígono Las Casas) | Laborables y sábados |
| **L3** | Centro – Hospitales (vía Royales) | Plaza Mariano Granados ➔ Los Royales ➔ Hospital Santa Bárbara (*Calaverón) | Laborables |
| **L4** | Centro – Hospitales – Estación | Plaza Mariano Granados ➔ Hospital Santa Bárbara ➔ Estación de Autobuses | Laborables (mañanas) |
| **L4E** | El Salvador – Barrio de Las Casas | El Salvador ➔ Polígono Industrial ➔ Barrio de Las Casas | Laborables (mañanas) |
| **C** | **Línea Circular** (Festivos) | El Salvador ➔ Barriada ➔ Royales ➔ Granados ➔ Calaverón ➔ Hospital ➔ Estación | Domingos y festivos |
| **EX** | Exprés Polígono Industrial Valcorba | Plaza Mariano Granados ➔ Polígono Valcorba / Las Casas | Laborables y sábados |
| **LC** | Soria – CC Camaretas (Golmayo) | Av. Duques de Soria / Estación ➔ Centro Cívico Las Camaretas | Diario (Lunes a Domingo) |

> ℹ️ *Los horarios exactos de paso para cada parada pueden consultarse interactivamente desde la sección **Líneas y Horarios** de la aplicación.*

---

## 🛠️ Estructura del Proyecto

```text
SoriaBus/
├── .github/
│   └── workflows/
│       └── build-apk.yml       # Build Android Release firmado por demanda, sujeto a secretos CI
├── android/                    # Proyecto nativo Android (Capacitor)
├── api/
│   ├── admin/                  # Acceso con contraseña, sesión y edición protegida de avisos
│   ├── alerts.js               # Endpoint público de avisos publicados/vigentes
│   └── eta.js                  # Proxy Serverless para la API de Avanza (TLS y fallback)
├── lib/
│   ├── adminAuth.js            # Sesiones firmadas, cookies y allowlist
│   ├── alertValidation.js      # Validación del JSON de avisos
│   └── alertsRepository.js     # Lectura/escritura en GitHub privado
├── public/
│   ├── favicon.svg             # Favicon vectorial
│   ├── pwa-192x192.png         # Iconos PWA estándar
│   ├── pwa-512x512.png
│   ├── pwa-maskable-192x192.png# Iconos PWA con safe-zone W3C
│   └── pwa-maskable-512x512.png
├── src/
│   ├── components/
│   │   ├── MapView.jsx         # Mapa interactivo Leaflet
│   │   ├── SearchBar.jsx       # Búsqueda de paradas, lugares y selector de horas
│   │   ├── RouteResultsDrawer.jsx # Visualizador de itinerarios paso a paso
│   │   ├── StopDetailModal.jsx # Tiempos en tiempo real y horarios por parada
│   │   ├── LinesView.jsx       # Selector y tablas completas de horarios
│   │   ├── AlertsView.jsx      # Avisos del servicio e incidencias
│   │   └── AdminAlertsView.jsx # Panel privado de edición de avisos
│   ├── context/
│   │   └── LiveDataContext.jsx # Estado global y suscripciones en tiempo real
│   ├── data/
│   │   ├── soriaLines.js       # Metadatos y colores de líneas
│   │   ├── soriaLinesData.js   # Paradas oficiales con coordenadas GPS
│   │   ├── avanzaSchedules.js  # Matriz horaria oficial Avanza
│   │   ├── camaretasSchedule.js# Horarios línea Camaretas
│   │   ├── topologyMap.js      # Grafo y topología de secuencias de paradas
│   │   └── serviceAlerts.json  # Semilla vacía de avisos: no se republican incidencias antiguas
│   ├── services/
│   │   ├── avanzaApi.js        # Cliente API de tiempos de espera
│   │   ├── etaEngine.js        # Motor de interpolación y cálculo de ETAs
│   │   └── routePlanner.js     # Motor de búsqueda de rutas directas y transbordos
│   ├── utils/
│   │   ├── geoUtils.js         # Cálculos de distancia y geocodificación
│   │   └── stopMatcher.js      # Normalización y casamiento de nombres de parada
│   ├── App.jsx                 # Componente raíz
│   ├── index.css               # Estilos globales y temas
│   └── main.jsx                # Punto de entrada Vite
├── tests/                      # Suite de tests unitarios y de integración (Vitest)
├── capacitor.config.json       # Configuración Capacitor nativo
├── vite.config.js              # Configuración de Vite y PWA Manifest
└── package.json
```

---

## 🚀 Puesta en Marcha en Local

### Requisitos previos
- Node.js 18+ (recomendado Node.js 20 o 22)
- npm o pnpm

### 1. Clonar el repositorio
```bash
git clone https://github.com/TheSorian/TUSoria.git
cd TUSoria
```

### 2. Instalar dependencias
```bash
npm install
```

### 3. Ejecutar en modo desarrollo
```bash
npm run dev
```
La aplicación estará disponible en `http://localhost:5173`. En modo desarrollo local, el servidor de Vite actúa como proxy hacia `/api/eta` para evitar bloqueos por CORS.

---

## 🧪 Pruebas y Validación

El proyecto cuenta con una cobertura integral de pruebas automáticas con **Vitest**:

```bash
# Ejecutar toda la suite de tests
npm test

# Ejecutar el linter (Oxlint)
npm run lint

# Compilar para producción
npm run build
```

---

## 📦 Despliegue

- **Web / PWA y backend:** producción se sirve en **Vercel**. Las funciones de `api/` gestionan ETA y avisos; `/admin` y su almacenamiento requieren Vercel y un repositorio privado de GitHub. No se usa GitHub Pages. Configuración: [`docs/ALERTS_ADMIN.md`](docs/ALERTS_ADMIN.md).
- **Android Nativo:** El proyecto Capacitor sincroniza la carpeta `dist` con el proyecto Android:
  ```bash
  npm run build
  npx cap sync android
  ```

---

## 📄 Licencia

El repositorio no incluye actualmente un archivo `LICENSE`; por tanto, este README no declara ni presupone una licencia MIT. Añade un archivo de licencia explícito si el titular decide publicar una.

---

<p align="center">Desarrollado con ❤️ para los ciudadanos y visitantes de <b>Soria</b>.</p>
