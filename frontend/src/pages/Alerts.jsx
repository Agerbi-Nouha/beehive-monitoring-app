import React, { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { CheckCircle, Check, Filter } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';

export default function Alerts() {
  const { isAdmin } = useAuth();
  const [tab, setTab] = useState('Active');
  const [events, setEvents] = useState([]);
  const [hives, setHives] = useState([]);
  const [hiveFilter, setHiveFilter] = useState('');
  const [severityFilter, setSeverityFilter] = useState('');

  async function load() {
    const [hRes, eRes] = await Promise.all([
      axios.get('/api/hives'),
      axios.get(`/api/events?status=${encodeURIComponent(tab)}${hiveFilter ? `&hiveId=${encodeURIComponent(hiveFilter)}` : ''}`),
    ]);
    setHives(hRes.data);
    setEvents(eRes.data);
  }

  useEffect(() => {
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, [tab, hiveFilter]);

  async function resolve(id) {
    await axios.patch(`/api/events/${id}/resolve`);
    await load();
  }
  async function ack(id) {
    await axios.patch(`/api/events/${id}/ack`);
    await load();
  }

  const filtered = useMemo(() => {
    return events.filter((e) => (severityFilter ? e.severity === severityFilter : true));
  }, [events, severityFilter]);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold">Alerts</h1>
        <div className="text-sm text-muted">Active/Resolved lifecycle with cooldown (no spam).</div>
      </div>

      <div className="card p-4 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div className="flex gap-2">
          <button className={`btn ${tab === 'Active' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setTab('Active')}>
            Active
          </button>
          <button className={`btn ${tab === 'Resolved' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setTab('Resolved')}>
            Resolved
          </button>
        </div>

        <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
          <div className="flex items-center gap-2">
            <Filter size={16} className="text-muted" />
            <select className="input w-52" value={hiveFilter} onChange={(e) => setHiveFilter(e.target.value)}>
              <option value="">All hives</option>
              {hives.map((h) => (
                <option key={h.hiveId} value={h.hiveId}>
                  {h.name || h.hiveId}
                </option>
              ))}
            </select>
          </div>

          <select className="input w-40" value={severityFilter} onChange={(e) => setSeverityFilter(e.target.value)}>
            <option value="">All severities</option>
            <option value="WARNING">WARNING</option>
            <option value="DANGER">DANGER</option>
          </select>
        </div>
      </div>

      <div className="space-y-2">
        {filtered.length === 0 ? (
          <div className="text-sm text-muted">No alerts.</div>
        ) : (
          filtered.map((e) => (
            <div key={e._id} className="card p-4 flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className={`badge ${e.severity === 'DANGER' ? 'bg-danger text-white' : 'bg-warning text-white'}`}>{e.severity}</span>
                  <div className="font-semibold">{e.type}</div>
                  <div className="text-xs text-muted">• {e.hiveId}</div>
                </div>
                <div className="text-sm text-muted mt-1">{e.message}</div>
                <div className="text-xs text-muted mt-1">
                  Created: {new Date(e.createdAt).toLocaleString()}
                  {e.resolvedAt ? ` • Resolved: ${new Date(e.resolvedAt).toLocaleString()}` : ''}
                </div>
              </div>

              {isAdmin && tab === 'Active' && (
                <div className="flex gap-2">
                  <button className="btn btn-ghost" onClick={() => ack(e._id)} title="Acknowledge">
                    <Check size={16} />
                  </button>
                  <button className="btn btn-ghost" onClick={() => resolve(e._id)} title="Resolve">
                    <CheckCircle size={16} />
                  </button>
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
