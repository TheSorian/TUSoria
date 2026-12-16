import { createRoot } from 'react-dom/client'
import './index.css'
import './components/ProfessionalUI.css'
import App from './App.jsx'
import AdminAlertsView from './components/AdminAlertsView.jsx'

import { registerSW } from 'virtual:pwa-register'

const updateSW = registerSW({
  onNeedRefresh() {
    if (confirm('Hay una nueva versión disponible. ¿Recargar para actualizar?')) {
      updateSW(true)
    }
  },
  onOfflineReady() {
    console.log('App lista para uso sin conexión')
  },
})

const pathname = window.location.pathname.replace(/\/+$/, '')
const isAlertsAdmin = pathname === '/admin' || pathname === '/admin/avisos'

createRoot(document.getElementById('root')).render(isAlertsAdmin ? <AdminAlertsView /> : <App />)
