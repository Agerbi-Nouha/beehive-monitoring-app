import React from 'react';
import { NavLink } from 'react-router-dom';
import { LayoutDashboard, Hexagon, History, Bell, Thermometer, MapPin, Download, Settings, KeyRound } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';

const baseLink =
  'flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium hover:bg-black/5 dark:hover:bg-white/5';

function LinkItem({ to, icon: Icon, label }) {
  return (
    <NavLink
      to={to}
      className={({ isActive }) =>
        `${baseLink} ${isActive ? 'bg-accent/15 text-accent' : 'text-text'}`
      }
    >
      <Icon size={18} />
      <span>{label}</span>
    </NavLink>
  );
}

export default function Sidebar() {
  const { isAdmin } = useAuth();

  return (
    <aside className="w-64 shrink-0 border-r border-border bg-surface h-full flex flex-col">
      <div className="p-4">
        <div className="honeycomb-bg rounded-xl p-3 border border-border">
          <div className="text-sm text-muted">Navigation</div>
          <div className="text-xs text-muted">Honey-inspired UI</div>
        </div>
      </div>

      <nav className="px-3 pb-4 flex-1 space-y-1 overflow-y-auto">
        <LinkItem to="/" icon={LayoutDashboard} label="Dashboard" />
        <LinkItem to="/hives" icon={Hexagon} label="Hives" />
        <LinkItem to="/history" icon={History} label="History" />
        <LinkItem to="/alerts" icon={Bell} label="Alerts" />
        <LinkItem to="/sensors" icon={Thermometer} label="Sensors" />
        <LinkItem to="/map" icon={MapPin} label="Map" />
        <LinkItem to="/export" icon={Download} label="Export" />
        <LinkItem to="/settings" icon={Settings} label="Settings" />

        {isAdmin && (
          <div className="pt-3">
            <div className="px-2 pb-1 text-xs text-muted uppercase">Admin</div>
            <LinkItem to="/admin/devices" icon={KeyRound} label="Device Keys" />
          </div>
        )}
      </nav>

      <div className="p-4 text-xs text-muted border-t border-border">
        <div>Viewer can read-only.</div>
        <div>Admin can manage hives & devices.</div>
      </div>
    </aside>
  );
}
