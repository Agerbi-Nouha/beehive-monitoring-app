import express from 'express';
import Measurement from '../models/measurement.js';
import Hive from '../models/hive.js';
import { requireDeviceApiKey } from '../middleware/deviceAuth.js';
import { evaluateMeasurement } from '../utils/health.js';
import { getEffectiveSettings } from '../utils/settingsService.js';
import { computeSoundBaseline, zscoreRobust } from '../utils/soundBaseline.js';
import { upsertActiveEvent, resolveInactiveEvents } from '../utils/alertLifecycle.js';

const router = express.Router();

function isSimulatedHiveId(hiveId) {
  return /^Hive_0[2-5]$/.test(String(hiveId));
}


// POST /api/sensors
// Ingestion endpoint for REAL device only (ESP32).
// Must include header x-api-key.
router.post('/', requireDeviceApiKey, async (req, res) => {
  try {
    const data = req.body || {};

    // Force hiveId from the device assignment (prevents spoofing)
    data.hiveId = req.deviceHiveId;

    if (isSimulatedHiveId(data.hiveId)) {
      return res.status(400).json({ message: 'Simulated hives (Hive_02..Hive_05) do not accept live device ingestion' });
    }

    const required = ['hiveId', 'temperature', 'humidity', 'weight', 'battery', 'light', 'motion', 'rain', 'flame'];
    for (const field of required) {
      if (typeof data[field] === 'undefined') {
        return res.status(400).json({ message: `Missing field ${field}` });
      }
    }

    // Ensure live hive exists in DB (admin can edit later)
    await Hive.findOneAndUpdate(
      { hiveId: data.hiveId },
      { $setOnInsert: { hiveId: data.hiveId, name: data.hiveId, active: true } },
      { upsert: true, new: true }
    );

    // Save measurement
    const measurement = await Measurement.create(data);

    // Previous measurement (for weight trend)
    const prev = await Measurement.findOne({ hiveId: data.hiveId, _id: { $lt: measurement._id } }).sort({ createdAt: -1 }).lean();

    // Settings (global + per hive override)
    const settings = await getEffectiveSettings(data.hiveId);

    // Sound baseline (optional)
    const soundWindowH = settings?.thresholds?.sound?.baselineWindowHours ?? 24;
    const baseline = await computeSoundBaseline({ hiveId: data.hiveId, windowHours: soundWindowH });
    const peakHzZ = zscoreRobust(data.soundPeakHz, baseline.medianPeakHz, baseline.sigmaPeakHz);
    const rmsZ = zscoreRobust(data.soundRms, baseline.medianRms, baseline.sigmaRms);

    const isNight = typeof data.light === 'number' ? data.light < 50 : false;
    const weightDropKg = prev && typeof prev.weight === 'number' && typeof data.weight === 'number' ? Math.max(0, prev.weight - data.weight) : 0;

        // Sustained anomaly detection (reduces noise): check last N minutes window
    const sustainedMinutes = settings?.thresholds?.sound?.sustainedMinutes ?? 5;
    let sustainedWarning = false;
    let sustainedDanger = false;

    if (typeof data.soundPeakHz === 'number' || typeof data.soundRms === 'number') {
      const since = new Date(Date.now() - sustainedMinutes * 60 * 1000);
      const windowDocs = await Measurement.find({ hiveId: data.hiveId, createdAt: { $gte: since } })
        .sort({ createdAt: -1 })
        .limit(200)
        .lean();

      const sigmaWarn = settings?.thresholds?.sound?.sigmaWarning ?? 2.5;
      const sigmaDanger = settings?.thresholds?.sound?.sigmaDanger ?? 4.0;

      const zs = windowDocs
        .map((d) => ({
          peak: zscoreRobust(d.soundPeakHz, baseline.medianPeakHz, baseline.sigmaPeakHz),
          rms: zscoreRobust(d.soundRms, baseline.medianRms, baseline.sigmaRms),
        }))
        .filter((z) => z.peak != null || z.rms != null);

      if (zs.length >= 3) {
        const warnHits = zs.filter((z) => Math.max(Math.abs(z.peak || 0), Math.abs(z.rms || 0)) > sigmaWarn).length;
        const dangerHits = zs.filter((z) => Math.max(Math.abs(z.peak || 0), Math.abs(z.rms || 0)) > sigmaDanger).length;

        sustainedWarning = warnHits / zs.length >= 0.7;
        sustainedDanger = dangerHits / zs.length >= 0.7;
      }
    }

const { health, statuses, events } = evaluateMeasurement(data, prev, settings, { peakHzZ, rmsZ, isNight, weightDropKg, baseline, sustainedWarning, sustainedDanger });

    // Alerts lifecycle + anti-spam
    const cooldownMs = parseInt(process.env.ALERT_COOLDOWN_MS || '', 10) || settings.alertCooldownMs || 300000;

    const activeTypes = [];
    for (const evt of events) {
      activeTypes.push(evt.type);
      await upsertActiveEvent({
        hiveId: data.hiveId,
        type: evt.type,
        severity: evt.severity,
        message: evt.message,
        cooldownMs,
      });
    }
    await resolveInactiveEvents({ hiveId: data.hiveId, stillActiveTypes: activeTypes });

    // Emit via socket.io
    const io = req.app.get('io');
    io.emit('sensor_update', { hiveId: data.hiveId, measurement: data, health, statuses });

    return res.status(201).json({
      message: 'Measurement saved',
      hiveId: data.hiveId,
      health,
      statuses,
      events: events.map((e) => ({ type: e.type, severity: e.severity })),
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'Internal server error' });
  }
});

export default router;
