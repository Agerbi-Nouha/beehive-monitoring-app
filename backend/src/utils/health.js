/*
 * health.js - Dynamic evaluation (settings-driven) + smart sound alerts.
 */

export const SENSOR_STATUS = {
  OK: 'OK',
  WARNING: 'WARNING',
  DANGER: 'DANGER',
};

const SEVERITY_RANK = {
  [SENSOR_STATUS.OK]: 0,
  [SENSOR_STATUS.WARNING]: 1,
  [SENSOR_STATUS.DANGER]: 2,
};

function maxSeverity(a, b) {
  return SEVERITY_RANK[a] >= SEVERITY_RANK[b] ? a : b;
}

function inRange(value, range) {
  return typeof value === 'number' && value >= range[0] && value <= range[1];
}

function asNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function categorizeSensor(sensor, value, thresholds) {
  const v = asNumber(value);
  if (v === null) return SENSOR_STATUS.OK;

  if (sensor === 'motion' || sensor === 'rain') return v === 1 ? SENSOR_STATUS.WARNING : SENSOR_STATUS.OK;
  if (sensor === 'flame') return v === 1 ? SENSOR_STATUS.DANGER : SENSOR_STATUS.OK;

  const th = thresholds?.[sensor];
  if (!th) return SENSOR_STATUS.OK;

  if (th.normal && inRange(v, th.normal)) return SENSOR_STATUS.OK;
  if (Array.isArray(th.warning)) {
    for (const rng of th.warning) {
      if (inRange(v, rng)) return SENSOR_STATUS.WARNING;
    }
  }
  return SENSOR_STATUS.DANGER;
}

export function evaluateMeasurement(measurement, prevMeasurement, settings = {}, soundContext = null) {
  const thresholds = settings.thresholds || {};
  const statuses = {};
  const events = [];

  // Temperature
  statuses.temperature = categorizeSensor('temperature', measurement.temperature, thresholds);
  if (statuses.temperature === SENSOR_STATUS.DANGER) {
    events.push({ type: 'HIGH_TEMP', severity: 'DANGER', message: `Temperature out of range: ${measurement.temperature}°C` });
  } else if (statuses.temperature === SENSOR_STATUS.WARNING) {
    events.push({ type: 'TEMP_WARNING', severity: 'WARNING', message: `Temperature warning: ${measurement.temperature}°C` });
  }

  // Humidity
  statuses.humidity = categorizeSensor('humidity', measurement.humidity, thresholds);
  if (statuses.humidity === SENSOR_STATUS.DANGER) {
    events.push({ type: 'LOW_HUMIDITY', severity: 'DANGER', message: `Humidity out of range: ${measurement.humidity}%` });
  } else if (statuses.humidity === SENSOR_STATUS.WARNING) {
    events.push({ type: 'HUMIDITY_WARNING', severity: 'WARNING', message: `Humidity warning: ${measurement.humidity}%` });
  }

  // Battery
  statuses.battery = categorizeSensor('battery', measurement.battery, thresholds);
  if (statuses.battery === SENSOR_STATUS.DANGER) {
    events.push({ type: 'LOW_BATTERY', severity: 'DANGER', message: `Battery critically low: ${measurement.battery}%` });
  } else if (statuses.battery === SENSOR_STATUS.WARNING) {
    events.push({ type: 'BATTERY_WARNING', severity: 'WARNING', message: `Battery warning: ${measurement.battery}%` });
  }

  // Light
  statuses.light = categorizeSensor('light', measurement.light, thresholds);
  if (statuses.light === SENSOR_STATUS.DANGER) {
    events.push({ type: 'LIGHT_HIGH', severity: 'DANGER', message: `Light level too high: ${measurement.light}` });
  } else if (statuses.light === SENSOR_STATUS.WARNING) {
    events.push({ type: 'LIGHT_WARNING', severity: 'WARNING', message: `Light level warning: ${measurement.light}` });
  }

  // Motion / Rain / Flame
  statuses.motion = categorizeSensor('motion', measurement.motion, thresholds);
  if (statuses.motion === SENSOR_STATUS.WARNING) events.push({ type: 'MOTION_DETECTED', severity: 'WARNING', message: 'Motion detected' });

  statuses.rain = categorizeSensor('rain', measurement.rain, thresholds);
  if (statuses.rain === SENSOR_STATUS.WARNING) events.push({ type: 'RAIN_DETECTED', severity: 'WARNING', message: 'Rain detected' });

  statuses.flame = categorizeSensor('flame', measurement.flame, thresholds);
  if (statuses.flame === SENSOR_STATUS.DANGER) events.push({ type: 'FLAME_DETECTED', severity: 'DANGER', message: 'Flame detected' });

  // Weight
  statuses.weight = SENSOR_STATUS.OK;
  const weightDropDangerKg = thresholds?.weight?.dropDangerKg ?? 2.0;
  if (prevMeasurement && typeof prevMeasurement.weight === 'number' && typeof measurement.weight === 'number') {
    const weightDrop = prevMeasurement.weight - measurement.weight;
    if (weightDrop > weightDropDangerKg) {
      statuses.weight = SENSOR_STATUS.DANGER;
      events.push({ type: 'WEIGHT_DROP', severity: 'DANGER', message: `Weight decreased by ${weightDrop.toFixed(2)} kg` });
    }
  }
  const range = thresholds?.weight?.range || [5, 60];
  if (typeof measurement.weight === 'number' && (measurement.weight < range[0] || measurement.weight > range[1])) {
    statuses.weight = SENSOR_STATUS.WARNING;
    events.push({ type: 'WEIGHT_OUT_OF_RANGE', severity: 'WARNING', message: `Weight out of expected range: ${measurement.weight} kg` });
  }

  // Sound intelligent
  statuses.sound = SENSOR_STATUS.OK;
  const hasSound = typeof measurement.soundPeakHz === 'number' || typeof measurement.soundRms === 'number';
  if (hasSound) {
    const soundTh = thresholds?.sound || {};
    const peakRange = soundTh.peakHzNormal || [180, 650];
    const sigmaWarn = soundTh.sigmaWarning ?? 2.5;
    const sigmaDanger = soundTh.sigmaDanger ?? 4.0;

    let baseSeverity = SENSOR_STATUS.OK;

    // Sustained anomaly (window-based)
    if (soundContext?.sustainedDanger) baseSeverity = SENSOR_STATUS.DANGER;
    else if (soundContext?.sustainedWarning) baseSeverity = maxSeverity(baseSeverity, SENSOR_STATUS.WARNING);

    if (typeof measurement.soundPeakHz === 'number' && !inRange(measurement.soundPeakHz, peakRange)) {
      baseSeverity = SENSOR_STATUS.WARNING;
      const dist = Math.min(Math.abs(measurement.soundPeakHz - peakRange[0]), Math.abs(measurement.soundPeakHz - peakRange[1]));
      if (dist > 250) baseSeverity = SENSOR_STATUS.DANGER;
    }

    if (soundContext?.peakHzZ != null) {
      const z = Math.abs(soundContext.peakHzZ);
      if (z > sigmaDanger) baseSeverity = SENSOR_STATUS.DANGER;
      else if (z > sigmaWarn) baseSeverity = maxSeverity(baseSeverity, SENSOR_STATUS.WARNING);
    }

    if (soundContext?.rmsZ != null) {
      const z = Math.abs(soundContext.rmsZ);
      if (z > sigmaDanger) baseSeverity = SENSOR_STATUS.DANGER;
      else if (z > sigmaWarn) baseSeverity = maxSeverity(baseSeverity, SENSOR_STATUS.WARNING);
    }

    let finalSeverity = baseSeverity;

    const correlation = soundTh.correlation || {};
    const reduceWhenRain = correlation.reduceWhenRain !== false;
    const useMotionAtNight = correlation.useMotionAtNight !== false;
    const useWeightDrop = correlation.useWeightDrop !== false;
    const useTempHumidity = correlation.useTempHumidity !== false;

    const isNight = !!soundContext?.isNight;
    const motion = measurement.motion === 1;
    const rain = measurement.rain === 1;
    const weightDropKg = soundContext?.weightDropKg ?? 0;

    if (useTempHumidity && (statuses.temperature !== SENSOR_STATUS.OK || statuses.humidity !== SENSOR_STATUS.OK) && finalSeverity === SENSOR_STATUS.WARNING) {
      finalSeverity = SENSOR_STATUS.DANGER;
      events.push({ type: 'SOUND_STRESS', severity: 'DANGER', message: 'Sound anomaly correlated with temperature/humidity stress' });
    }

    if (reduceWhenRain && rain && finalSeverity === SENSOR_STATUS.WARNING) finalSeverity = SENSOR_STATUS.OK;

    if (useMotionAtNight && isNight && motion && finalSeverity !== SENSOR_STATUS.OK) {
      finalSeverity = SENSOR_STATUS.DANGER;
      events.push({ type: 'POSSIBLE_INTRUSION', severity: 'DANGER', message: 'Sound anomaly with motion detected at night' });
    }

    if (useWeightDrop && weightDropKg > weightDropDangerKg && finalSeverity !== SENSOR_STATUS.OK) {
      finalSeverity = SENSOR_STATUS.DANGER;
      events.push({ type: 'POSSIBLE_SWARMING', severity: 'DANGER', message: `Sound anomaly with rapid weight drop (${weightDropKg.toFixed(2)} kg)` });
    }

    if (finalSeverity === SENSOR_STATUS.DANGER) {
      statuses.sound = SENSOR_STATUS.DANGER;
      events.push({ type: 'SOUND_ANOMALY', severity: 'DANGER', message: `Sound anomaly (peak ${measurement.soundPeakHz ?? '—'} Hz, rms ${measurement.soundRms ?? '—'})` });
    } else if (finalSeverity === SENSOR_STATUS.WARNING) {
      statuses.sound = SENSOR_STATUS.WARNING;
      events.push({ type: 'SOUND_ANOMALY', severity: 'WARNING', message: `Sound anomaly (peak ${measurement.soundPeakHz ?? '—'} Hz, rms ${measurement.soundRms ?? '—'})` });
    }
  }

  // Health score (keep same weights)
  const weights = { temperature: 0.4, humidity: 0.25, weight: 0.2, battery: 0.15 };
  const scores = {
    temperature: statuses.temperature === SENSOR_STATUS.OK ? 100 : statuses.temperature === SENSOR_STATUS.WARNING ? 50 : 0,
    humidity: statuses.humidity === SENSOR_STATUS.OK ? 100 : statuses.humidity === SENSOR_STATUS.WARNING ? 50 : 0,
    weight: statuses.weight === SENSOR_STATUS.OK ? 100 : statuses.weight === SENSOR_STATUS.WARNING ? 50 : 0,
    battery: statuses.battery === SENSOR_STATUS.OK ? 100 : statuses.battery === SENSOR_STATUS.WARNING ? 50 : 0,
  };
  let health = 0;
  for (const key of Object.keys(weights)) health += scores[key] * weights[key];
  health = Math.round(health);

  return { health, statuses, events };
}
