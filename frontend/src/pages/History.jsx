import React, { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import { Link } from 'react-router-dom';

const periods = [
  { key: '1h', label: 'Last 1 hour', ms: 60 * 60 * 1000, bucket: 1 },
  { key: '24h', label: 'Last 24 hours', ms: 24 * 60 * 60 * 1000, bucket: 10 },
  { key: '7d', label: 'Last 7 days', ms: 7 * 24 * 60 * 60 * 1000, bucket: 60 },
];

function formatTick(ts) {
  try {
    return new Date(ts).toLocaleTimeString();
  } catch {
    return '';
  }
}

export default function History() {
  const [hives, setHives] = useState([]);
  const [selectedHive, setSelectedHive] = useState('');
  const [periodKey, setPeriodKey] = useState('24h');
  const [history, setHistory] = useState([]);

  const period = useMemo(() => periods.find((p) => p.key === periodKey) || periods[1], [periodKey]);
  const start = useMemo(() => new Date(Date.now() - period.ms).toISOString(), [period]);
  const end = useMemo(() => new Date().toISOString(), []);

  useEffect(() => {
    async function init() {
      const res = await axios.get('/api/hives');
      setHives(res.data);
      if (!selectedHive && res.data.length) setSelectedHive(res.data[0].hiveId);
    }
    init();
  }, []);

  useEffect(() => {
    async function fetchHistory() {
      if (!selectedHive) return;
      const url = `/api/history?hiveId=${encodeURIComponent(selectedHive)}&start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}&bucketMinutes=${period.bucket}`;
      const res = await axios.get(url);
      setHistory(res.data);
    }
    fetchHistory();
  }, [selectedHive, periodKey]);

  return (
    <div className="space-y-4">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">History</h1>
          <div className="text-sm text-muted">Downsampled for long ranges so charts stay fast.</div>
        </div>
        {selectedHive && (
          <Link to={`/hives/${selectedHive}`} className="text-sm text-accent hover:underline">
            Open hive details →
          </Link>
        )}
      </div>

      <div className="card p-4 flex flex-col md:flex-row gap-3 md:items-center md:justify-between">
        <div className="flex gap-2 items-center">
          <label className="text-sm text-muted">Hive</label>
          <select className="input w-56" value={selectedHive} onChange={(e) => setSelectedHive(e.target.value)}>
            {hives.map((h) => (
              <option key={h.hiveId} value={h.hiveId}>
                {h.name || h.hiveId}
              </option>
            ))}
          </select>
        </div>

        <div className="flex gap-2">
          {periods.map((p) => (
            <button key={p.key} className={`btn ${periodKey === p.key ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setPeriodKey(p.key)}>
              {p.label}
            </button>
          ))}
        </div>
      </div>

      <div className="card p-4">
        <div className="font-semibold mb-2">Sensors</div>
        <div className="h-80">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={history}>
              <CartesianGrid strokeDasharray="3 3" opacity={0.15} />
              <XAxis dataKey="createdAt" tickFormatter={formatTick} minTickGap={24} />
              <YAxis />
              <Tooltip labelFormatter={(v) => new Date(v).toLocaleString()} />
              <Legend />
              <Line type="monotone" dataKey="temperature" dot={false} strokeWidth={2} />
              <Line type="monotone" dataKey="humidity" dot={false} strokeWidth={2} />
              <Line type="monotone" dataKey="weight" dot={false} strokeWidth={2} />
              <Line type="monotone" dataKey="battery" dot={false} strokeWidth={2} />
              <Line type="monotone" dataKey="soundPeakHz" dot={false} strokeWidth={2} />
              <Line type="monotone" dataKey="soundRms" dot={false} strokeWidth={2} />
            </LineChart>
          </ResponsiveContainer>
        </div>
        <div className="text-xs text-muted mt-2">
          Note: sound fields will appear when the ESP32 sends <code>soundPeakHz</code> and <code>soundRms</code>.
        </div>
      </div>
    </div>
  );
}
