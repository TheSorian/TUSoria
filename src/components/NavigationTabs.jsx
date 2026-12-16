import React from 'react';
import { Bell, BusFront, Map } from 'lucide-react';

const TABS = [
  { id: 'map', label: 'Mapa', Icon: Map },
  { id: 'lines', label: 'Líneas', Icon: BusFront },
  { id: 'alerts', label: 'Avisos', Icon: Bell }
];

export default function NavigationTabs({ activeTab, onTabChange, alertsCount = 0 }) {
  return (
    <nav className="bottom-nav" aria-label="Navegación principal">
      {TABS.map(({ id, label, Icon }) => (
        <button
          key={id}
          type="button"
          className={`bottom-nav-item ${activeTab === id ? 'active' : ''}`}
          onClick={() => onTabChange(id)}
          aria-current={activeTab === id ? 'page' : undefined}
        >
          <span className="tab-icon-wrap">
            <Icon className="tab-icon" size={19} strokeWidth={2} aria-hidden="true" />
            {id === 'alerts' && alertsCount > 0 && <span className="alert-dot" aria-hidden="true" />}
          </span>
          <span className="tab-label">{label}</span>
        </button>
      ))}
    </nav>
  );
}
