import { randomBytes } from 'node:crypto';
import { DateTime, IANAZone } from 'luxon';
import { quietTime, silentTime } from './outages.js';

const HOUR = 3600000;
const signed = n => `${Math.round(n) > 0 ? '+' : ''}${Math.round(n)}`;
const range = values => `${signed(Math.min(...values))}..${signed(Math.max(...values))}°C`;
const icon = codes => codes.some(c => c >= 95) ? '⛈' : codes.some(c => c >= 71 && c <= 77 || c >= 85 && c <= 86) ? '🌨' : codes.some(c => c >= 51 && c <= 67 || c >= 80 && c <= 82) ? '🌧' : codes.some(c => c >= 45 && c <= 48) ? '🌫' : codes.includes(3) ? '☁️' : codes.includes(2) ? '⛅' : codes.includes(1) ? '🌤' : '☀️';
const dirs = ['Пн', 'Пн-Сх', 'Сх', 'Пд-Сх', 'Пд', 'Пд-Зх', 'Зх', 'Пн-Зх'];
const direction = n => dirs[Math.round(((n % 360) + 360) % 360 / 45) % 8];
const condition = c => c === 0 ? 'ясно' : c <= 3 ? 'хмарно з проясненнями' : c <= 48 ? 'туман' : c <= 57 ? 'мряка' : c <= 67 ? 'дощ' : c <= 77 ? 'сніг' : c <= 82 ? 'зливи' : c <= 86 ? 'снігопад' : c >= 95 && c <= 99 ? 'гроза' : null;

export function weatherConfig(env = process.env) {
  const latitude = env.WEATHER_LATITUDE ?? '51.064', longitude = env.WEATHER_LONGITUDE ?? '31.4815';
  if (!latitude.trim() || !longitude.trim() || !Number.isFinite(Number(latitude)) || !Number.isFinite(Number(longitude)) || Math.abs(Number(latitude)) > 90 || Math.abs(Number(longitude)) > 180) throw new Error('Invalid weather coordinates');
  const timezone = env.TIMEZONE || 'Europe/Kyiv';
  if (!IANAZone.isValidZone(timezone)) throw new Error('TIMEZONE must be a valid IANA time zone');
  const times = (env.WEATHER_TIMES || '09:00,18:00').split(',').map(s => s.trim());
  if (!times.length || times.some(s => !/^([01]\d|2[0-3]):[0-5]\d$/.test(s)) || new Set(times).size !== times.length) throw new Error('WEATHER_TIMES must contain unique HH:mm times');
  return { latitude: Number(latitude), longitude: Number(longitude), timezone, times: times.sort() };
}

export function weatherUrl(config) {
  const p = new URLSearchParams({ latitude: config.latitude, longitude: config.longitude, timezone: config.timezone || 'Europe/Kyiv', forecast_days: '3', wind_speed_unit: 'kmh',
    current: 'temperature_2m,relative_humidity_2m,apparent_temperature,pressure_msl',
    hourly: 'temperature_2m,apparent_temperature,precipitation_probability,rain,showers,snowfall,wind_speed_10m,wind_direction_10m,wind_gusts_10m,weather_code',
    daily: 'temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset' });
  return `https://api.open-meteo.com/v1/forecast?${p}`;
}

export function formatWeather(data, now, evening, timezone = 'Europe/Kyiv') {
  const local = ms => DateTime.fromMillis(ms, { zone: timezone });
  const today = local(now).startOf('day'), day = today.plus({ days: evening ? 1 : 0 }), tomorrow = today.plus({ days: 1 });
  const h = data.hourly, d = data.daily, c = data.current;
  if (!h || !d || !c || !Array.isArray(h.time) || !Array.isArray(d.time)) throw new Error('Invalid weather response');
  const fields = ['temperature_2m','apparent_temperature','precipitation_probability','rain','showers','snowfall','wind_speed_10m','wind_direction_10m','wind_gusts_10m','weather_code'];
  if (fields.some(k => !Array.isArray(h[k]) || h[k].length !== h.time.length || h[k].some(v => !Number.isFinite(v))) || ['temperature_2m_max','temperature_2m_min','precipitation_probability_max','sunrise','sunset'].some(k => !Array.isArray(d[k]) || d[k].length !== d.time.length) || !Number.isFinite(c.pressure_msl) || !Number.isFinite(c.relative_humidity_2m)) throw new Error('Incomplete weather response');
  const idx = date => d.time.indexOf(date.toISODate());
  const di = idx(day), ti = idx(tomorrow);
  if (di < 0 || ti < 0 || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(d.sunrise[di]) || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(d.sunset[di])) throw new Error('Missing forecast day');
  const hours = h.time.map((t,i) => ({ t, i })).filter(x => x.t.startsWith(day.toISODate()));
  const daytime = date => h.time.map((t,i) => ({ t, i })).filter(x => tBetween(x.t, date.toISODate() + 'T09:00', date.toISODate() + 'T20:00'));
  const dayHours = daytime(day), tomorrowHours = daytime(tomorrow);
  const night = h.time.map((t,i) => ({ t, i })).filter(x => tBetween(x.t, day.toISODate() + 'T21:00', day.plus({ days: 1 }).toISODate() + 'T08:00'));
  const tonight = h.time.map((t,i) => ({ t, i })).filter(x => tBetween(x.t, today.toISODate() + 'T21:00', tomorrow.toISODate() + 'T08:00'));
  if ((evening && !tonight.length) || !hours.length || !dayHours.length || !night.length || (!evening && !tomorrowHours.length) || !Number.isFinite(d.precipitation_probability_max[ti])) throw new Error('Missing forecast hours');
  const temperatures = entries => entries.map(x => h.temperature_2m[x.i]);
  const feel = hours.map(x => h.apparent_temperature[x.i]);
  const weatherCodes = hours.map(x => h.weather_code[x.i]);
  const codes = [...new Set(weatherCodes.map(condition).filter(Boolean))];
  const max = hours.reduce((a,b) => h.wind_speed_10m[b.i] > h.wind_speed_10m[a.i] ? b : a);
  const pressure = Math.round(c.pressure_msl * 0.750061683);
  const start = evening ? today.plus({ days: 1 }).toISODate() + 'T00:00' : local(now).toFormat("yyyy-MM-dd'T'HH:mm");
  const end = evening ? day.plus({ days: 1 }).toISODate() + 'T00:00' : today.plus({ days: 1 }).toISODate() + 'T00:00';
  const periods = [];
  for (const x of h.time.map((t,i)=>({t,i}))) {
    const stamp = x.t;
    if (!(stamp > start && stamp <= end)) continue;
    const types = [h.rain[x.i] + h.showers[x.i] > 0 ? 'дощ' : null, h.snowfall[x.i] > 0 ? 'сніг' : null].filter(Boolean).join(' і ');
    if (!types) continue;
    const finish = Date.parse(stamp + ':00Z'), begin = finish - HOUR;
    const previous = periods.at(-1);
    if (previous && previous.end === begin && previous.types === types) previous.end = finish;
    else periods.push({ begin, end: finish, types });
  }
  const wall = n => new Date(n).toISOString().slice(11,16);
  const groupedPeriods = new Map();
  for (const p of periods) {
    if (!groupedPeriods.has(p.types)) groupedPeriods.set(p.types, []);
    groupedPeriods.get(p.types).push(`${wall(p.begin)}–${wall(p.end)}`);
  }
  const precipitation = periods.length ? `Опади: ${[...groupedPeriods].map(([types, intervals]) => `${types} ${intervals.join(', ')}`).join('; ')}.` : 'Без опадів.';
  const description = codes.length ? codes.join(', ') : 'немає даних';
  const lines = [`${icon(weatherCodes)} Погода ${evening ? 'на завтра' : 'на сьогодні'} (${day.toFormat('dd.MM')})`];
  if (evening) lines.push('');
  lines.push(`${description[0].toUpperCase()}${description.slice(1)}. ${precipitation}`, '',
    evening ? `🌡 Температура зараз: ${range(temperatures(tonight))};` : '🌡 Температура:',
    `вдень: ${range(temperatures(dayHours))}, відчувається: ${range(feel)};`,
    `${evening ? 'наступна ніч' : 'вночі'}: ${range(temperatures(night))}.`, '');
  lines.push(`Вітер: до ${Math.round(h.wind_speed_10m[max.i])} км/год о ${max.t.slice(11,16)}, напрямок ${direction(h.wind_direction_10m[max.i])}.`,
    `Тиск: ${pressure} мм. Вологість: ${Math.round(c.relative_humidity_2m)}%.`,
    `${String(d.sunrise[di]).slice(11,16)} > ☀️ > ${String(d.sunset[di]).slice(11,16)}`);
  if (!evening) lines.push('', `Завтра: ${range(temperatures(tomorrowHours))}, ймовірність опадів ${Math.round(d.precipitation_probability_max[ti])}%.`);
  return lines.join('\n');
}
const tBetween = (v, start, end) => v >= start && v < end;

export async function checkWeather({ state, config, now, startedAt = 0, save, log, send, fetchWeather = fetch }) {
  const current = DateTime.fromMillis(now(), { zone: config.weather.timezone || 'Europe/Kyiv' }), date = current.toISODate();
  const available = config.weather.times.filter(t => t <= current.toFormat('HH:mm'));
  if (!available.length) return;
  const time = available.at(-1), slot = `${date} ${time}`;
  const w = state.weather ||= {};
  const scheduled = DateTime.fromISO(`${date}T${time}`, { zone: current.zone }).toMillis();
  // Do not catch up a slot missed before startup. A future retry for an existing
  // failed attempt remains eligible after restart, but an overdue retry does not.
  const pendingRetry = w.slot === slot && !w.sent && w.retryAfter > startedAt;
  if (scheduled < startedAt && !pendingRetry) return;
  if (w.slot !== slot) Object.assign(w, { slot, retryAfter: 0, sent: false, pending: null });
  if (w.sent || w.retryAfter > now()) return;
  w.retryAfter = now() + 15 * 60000;
  await save(state);
  try {
    if (!w.pending) {
      const response = await fetchWeather(weatherUrl(config.weather), { signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error(`Weather API HTTP ${response.status}`);
      const data = await response.json();
      w.pending = { text: formatWeather(data, now(), Number(time.slice(0,2)) >= 12, config.weather.timezone), randomId: randomBytes(8).readBigInt64LE().toString() };
      await save(state);
    }
    await send(w.pending.text, w.pending.randomId, { silent: quietTime(now(), config) || silentTime(now(), config) });
    w.sent = true; w.pending = null;
    log('weather_sent', { slot });
    await save(state);
  } catch (error) {
    log('operation_failed', { operation: 'weather', error: error.error_message || error.message || String(error) });
    const flood = (error.error_message || error.message || '').match(/(?:FLOOD_WAIT|SLOWMODE_WAIT)_(\d+)/);
    if (flood) state.blockedUntil = now() + Number(flood[1]) * 1000;
    await save(state);
  }
}
