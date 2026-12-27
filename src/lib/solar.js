import { clamp } from './util.js';

/**
 * Where the sun is between sunrise and sunset.
 * Returns { phase, fraction, up } where phase is clamped 0..1 across daylight,
 * raw fraction can be negative (before dawn) or > 1 (after dusk).
 */
export function sunPosition(sunriseIso, sunsetIso, now = Date.now()) {
  const rise = Date.parse(sunriseIso);
  const set = Date.parse(sunsetIso);
  if (!Number.isFinite(rise) || !Number.isFinite(set) || set <= rise) {
    return { fraction: null, phase: 0.5, up: null, progress: 0 };
  }
  const fraction = (now - rise) / (set - rise);
  return {
    fraction,
    phase: clamp(fraction, 0, 1),
    up: fraction >= 0 && fraction <= 1,
    progress: clamp((now - rise) / (set - rise), -0.25, 1.25),
  };
}

/** Rough moon phase name for a date (no dependencies). */
export function moonPhase(date = new Date()) {
  const synodic = 29.530588853;
  const ref = Date.UTC(2000, 0, 6, 18, 14);
  const days = (date.getTime() - ref) / 86400000;
  const phase = ((days % synodic) + synodic) % synodic / synodic;
  const illum = Math.round((1 - Math.cos(2 * Math.PI * phase)) * 50);
  let name = 'New moon';
  if (phase < 0.03 || phase >= 0.97) name = 'New moon';
  else if (phase < 0.22) name = 'Waxing crescent';
  else if (phase < 0.28) name = 'First quarter';
  else if (phase < 0.47) name = 'Waxing gibbous';
  else if (phase < 0.53) name = 'Full moon';
  else if (phase < 0.72) name = 'Waning gibbous';
  else if (phase < 0.78) name = 'Last quarter';
  else name = 'Waning crescent';
  return { phase, illuminationPct: illum, name };
}
