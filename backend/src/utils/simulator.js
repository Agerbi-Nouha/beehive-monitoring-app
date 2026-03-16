import Measurement from '../models/measurement.js';
import { evaluateMeasurement } from './health.js';
import { upsertActiveEvent, resolveInactiveEvents } from './alertLifecycle.js';
import { getEffectiveSettings } from './settingsService.js';

// List of simulated hives and their base locations (do not change IDs)
const simulatedHives = [
  { hiveId: 'Hive_02', lat: 36.8008, lng: 10.18 },
  { hiveId: 'Hive_03', lat: 36.8009, lng: 10.1801 },
  { hiveId: 'Hive_04', lat: 36.801, lng: 10.1802 },
  { hiveId: 'Hive_05', lat: 36.8011, lng: 10.1803 },
];

function randomInRange(min, max) {
  return Math.random() * (max - min) + min;
}

function generateMeasurement(hive) {
  const temp = randomInRange(30, 38);
  const humidity = randomInRange(40, 80);
  const weight = randomInRange(10, 55);
  const battery = randomInRange(20, 100);
  const light = randomInRange(0, 1200);
  const motion = Math.random() > 0.95 ? 1 : 0;
  const rain = Math.random() > 0.9 ? 1 : 0;
  const flame = Math.random() > 0.99 ? 1 : 0;

  return {
    hiveId: hive.hiveId,
    temperature: parseFloat(temp.toFixed(1)),
    humidity: parseFloat(humidity.toFixed(1)),
    weight: parseFloat(weight.toFixed(2)),
    battery: parseFloat(battery.toFixed(1)),
    light: parseFloat(light.toFixed(1)),
    motion,
    rain,
    flame,
    lat: hive.lat + randomInRange(-0.0001, 0.0001),
    lng: hive.lng + randomInRange(-0.0001, 0.0001),
  };
}

export function startSimulation(io) {
  const interval = parseInt(process.env.SIM_INTERVAL, 10) || 10000;
  setInterval(async () => {
    for (const hive of simulatedHives) {
      const measurement = generateMeasurement(hive);

      const prev = await Measurement.findOne({ hiveId: hive.hiveId }).sort({ createdAt: -1 }).lean();

      // Save measurement
      await Measurement.create(measurement);

      // Evaluate + alerts (anti-spam applies to simulator too)
      const settings = await getEffectiveSettings(hive.hiveId);
      const cooldownMs = parseInt(process.env.ALERT_COOLDOWN_MS || '', 10) || settings.alertCooldownMs || 300000;

      const { health, statuses, events } = evaluateMeasurement(measurement, prev, settings, {
        isNight: measurement.light < 50,
        weightDropKg: prev ? Math.max(0, (prev.weight ?? 0) - (measurement.weight ?? 0)) : 0,
      });

      const activeTypes = [];
      for (const evt of events) {
        activeTypes.push(evt.type);
        await upsertActiveEvent({
          hiveId: hive.hiveId,
          type: evt.type,
          severity: evt.severity,
          message: evt.message,
          cooldownMs,
        });
      }
      await resolveInactiveEvents({ hiveId: hive.hiveId, stillActiveTypes: activeTypes });

      io.emit('sensor_update', { hiveId: hive.hiveId, measurement, health, statuses });
    }
  }, interval);
}
