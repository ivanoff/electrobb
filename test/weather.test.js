import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DateTime } from 'luxon';
import { weatherConfig, formatWeather, checkWeather } from '../src/weather.js';
const at = s => DateTime.fromISO(s, { zone: 'Europe/Kyiv' }).toMillis();
function forecast() {
  const start = DateTime.fromISO('2026-11-29T00:00', { zone: 'Europe/Kyiv' });
  const time = Array.from({ length: 72 }, (_, i) => start.plus({ hours: i }).toFormat("yyyy-MM-dd'T'HH:mm"));
  const arr = n => time.map(() => n);
  const hourly = { time, temperature_2m: arr(2), apparent_temperature: arr(-1), precipitation_probability: arr(10), rain: arr(0), showers: arr(0), snowfall: arr(0), wind_speed_10m: arr(10), wind_direction_10m: arr(90), wind_gusts_10m: arr(20), weather_code: arr(1) };
  hourly.rain[11] = hourly.rain[12] = 1;
  hourly.wind_speed_10m[15] = 25;
  return { hourly, current: { temperature_2m: -3, pressure_msl: 1013, relative_humidity_2m: 70 }, daily: { time: ['2026-11-29','2026-11-30','2026-12-01'], temperature_2m_max: [4,5,6], temperature_2m_min: [-1,-2,-3], precipitation_probability_max: [20,30,40], sunrise: ['2026-11-29T07:30','2026-11-30T07:31','2026-12-01T07:32'], sunset: ['2026-11-29T16:00','2026-11-30T15:59','2026-12-01T15:58'] } };
}
test('weather reports preceding-hour rain, wind and pressure', () => {
  const text = formatWeather(forecast(), at('2026-11-29T09:00'), false);
  assert.match(text, /дощ 10:00–12:00/); assert.match(text, /25 км\/год о 15:00, напрямок Сх/);
  assert.match(text, /Тиск: 760 мм\. Вологість: 70%\./); assert.match(text, /ймовірність опадів 30%/);
});
test('morning and evening messages follow the compact weather format', () => {
  const data = forecast();
  data.hourly.apparent_temperature[0] = -10;
  data.hourly.apparent_temperature[24] = -8;
  assert.equal(formatWeather(data, at('2026-11-29T09:00'), false), [
    '🌤 Погода на сьогодні (29.11)',
    'Хмарно з проясненнями. Опади: дощ 10:00–12:00.', '',
    '🌡 Температура:',
    'вдень: +2..+2°C, відчувається: -10..-1°C;',
    'вночі: +2..+2°C.', '',
    'Вітер: до 25 км/год о 15:00, напрямок Сх.',
    'Тиск: 760 мм. Вологість: 70%.',
    '07:30 > ☀️ > 16:00', '',
    'Завтра: +2..+2°C, ймовірність опадів 30%.'
  ].join('\n'));
  assert.equal(formatWeather(data, at('2026-11-29T18:00'), true), [
    '🌤 Погода на завтра (30.11)', '',
    'Хмарно з проясненнями. Без опадів.', '',
    '🌡 Температура зараз: +2..+2°C;',
    'вдень: +2..+2°C, відчувається: -8..-1°C;',
    'наступна ніч: +2..+2°C.', '',
    'Вітер: до 10 км/год о 00:00, напрямок Сх.',
    'Тиск: 760 мм. Вологість: 70%.',
    '07:31 > ☀️ > 15:59'
  ].join('\n'));
});
test('evening temperature covers the whole upcoming night from 21:00 through 07:00', () => {
  const data = forecast();
  delete data.current.temperature_2m;
  const set = (time, value) => { data.hourly.temperature_2m[data.hourly.time.indexOf(time)] = value; };
  set('2026-11-29T20:00', -20);
  for (let hour = 21; hour < 32; hour++) data.hourly.temperature_2m[hour] = -2;
  set('2026-11-29T21:00', -3);
  set('2026-11-30T08:00', 20);
  assert.match(formatWeather(data, at('2026-11-29T18:00'), true), /🌡 Температура зараз: -3\.\.-2°C;/);
  set('2026-11-29T21:00', -2);
  set('2026-11-30T07:00', -4);
  assert.match(formatWeather(data, at('2026-11-29T18:00'), true), /🌡 Температура зараз: -4\.\.-2°C;/);
  const incomplete = forecast();
  incomplete.hourly.time = incomplete.hourly.time.map(t => t >= '2026-11-29T21:00' && t < '2026-11-30T08:00' ? t.replace('2026-11', '2026-10') : t);
  assert.throws(() => formatWeather(incomplete, at('2026-11-29T18:00'), true), /Missing forecast hours/);
});
test('weather uses daytime and following night ranges for each forecast', () => {
  const data = forecast();
  const set = (time, value) => { data.hourly.temperature_2m[data.hourly.time.indexOf(time)] = value; };
  set('2026-11-29T08:00', -30); set('2026-11-29T09:00', -5); set('2026-11-29T19:00', -6);
  set('2026-11-29T20:00', 30); set('2026-11-29T21:00', -7); set('2026-11-30T07:00', -5);
  set('2026-11-30T09:00', -4); set('2026-11-30T19:00', -2);
  set('2026-11-30T21:00', -9); set('2026-12-01T07:00', -8);
  data.hourly.weather_code.fill(0); data.hourly.weather_code[12] = 3;
  const morning = formatWeather(data, at('2026-11-29T09:00'), false);
  assert.match(morning, /^☁️ Погода/);
  assert.match(morning, /Ясно, хмарно з проясненнями\. Опади/);
  assert.match(morning, /🌡 Температура:\nвдень: -6\.\.\+2°C, відчувається: -1\.\.-1°C;\nвночі: -7\.\.\+2°C\.\n\nВітер/);
  assert.match(morning, /\n\nЗавтра: -4\.\.\+2°C/);
  assert.doesNotMatch(morning, /пориви|Погода: /);
  const evening = formatWeather(data, at('2026-11-29T18:00'), true);
  assert.match(evening, /^☀️ Погода на завтра/);
  assert.match(evening, /наступна ніч: -9\.\.\+2°C/);
  assert.doesNotMatch(evening, /\nЗавтра:/);
});
test('weather retries after 15 minutes, persists delivery and sends silently during quiet hours', async () => {
  const state = {}, logs = [], sent = []; let now = at('2026-11-29T09:00'), attempts = 0;
  const config = { weather: weatherConfig({}), quietStart: 0, quietEnd: 600 };
  const args = { state, config, now: () => now, save: async () => {}, log: (event, data) => logs.push({ event, ...data }), send: async (...a) => sent.push(a), fetchWeather: async () => { attempts++; if (attempts === 1) throw new Error('offline'); return { ok: true, json: async () => forecast() }; } };
  await checkWeather(args); now += 899000; await checkWeather(args); assert.equal(attempts, 1);
  now += 1000; await checkWeather(args); assert.equal(attempts, 2); assert.equal(sent[0][2].silent, true);
  await checkWeather(args); assert.equal(sent.length, 1); assert(logs.some(x => x.operation === 'weather'));
});
test('weather delivery uses silent flag during quiet hours', async () => {
  const sent = [];
  await checkWeather({ state: {}, config: { weather: weatherConfig({}), quietStart: 0, quietEnd: 600 }, now: () => at('2026-11-29T09:00'), save: async () => {}, log: () => {}, send: async (...a) => sent.push(a), fetchWeather: async () => ({ ok: true, json: async () => forecast() }) });
  assert.equal(sent[0][2].silent, true);
});

test('weather respects silent hours outside quiet hours', async () => {
  const sent = [];
  await checkWeather({ state: {}, config: { weather: weatherConfig({}), quietStart: null, quietEnd: null, silentStart: 480, silentEnd: 660 }, now: () => at('2026-11-29T09:00'), save: async () => {}, log: () => {}, send: async (...a) => sent.push(a), fetchWeather: async () => ({ ok: true, json: async () => forecast() }) });
  assert.equal(sent[0][2].silent, true);
});

test('configured time zone controls weather schedule and API time zone across DST', async () => {
  const weather = weatherConfig({ TIMEZONE: 'Europe/Warsaw', WEATHER_TIMES: '09:00' });
  for (const date of ['2026-01-15', '2026-07-15']) {
    const scheduled = DateTime.fromISO(`${date}T09:00`, { zone: 'Europe/Warsaw' }).toMillis();
    let now = scheduled - 1000, requests = 0;
    const state = {};
    const args = { state, config: { weather }, now: () => now, save: async () => {}, log: () => {}, send: async () => {}, fetchWeather: async url => {
      requests++;
      assert.equal(new URL(url).searchParams.get('timezone'), 'Europe/Warsaw');
      throw new Error('offline');
    } };
    await checkWeather(args); assert.equal(requests, 0);
    now = scheduled; await checkWeather(args); assert.equal(requests, 1);
    assert.equal(state.weather.slot, `${date} 09:00`);
  }
});

test('weather formats forecast dates in configured time zone', () => {
  const text = formatWeather(forecast(), DateTime.fromISO('2026-11-29T23:30Z').toMillis(), false, 'America/New_York');
  assert.match(text, /на сьогодні \(29\.11\)/);
  assert.throws(() => weatherConfig({ TIMEZONE: 'Not/A_Zone' }), /TIMEZONE/);
});

test('restart skips missed weather slots and waits for the next scheduled time', async () => {
  let now = at('2026-11-29T18:16'), count = 0;
  const startedAt = now, state = {};
  const args = { state, config: { weather: weatherConfig({}) }, now: () => now, startedAt, save: async () => {}, log: () => {}, send: async () => { count++; }, fetchWeather: async () => ({ ok: true, json: async () => forecast() }) };
  await checkWeather(args);
  now = at('2026-11-29T23:59'); await checkWeather(args);
  assert.equal(count, 0);
  now = at('2026-11-30T09:00'); await checkWeather(args);
  assert.equal(count, 1);
});

test('restart preserves a future 15-minute retry but skips an overdue retry', async () => {
  const scheduled = at('2026-11-29T09:00');
  for (const [startedAt, expected] of [[scheduled + 5 * 60000, 1], [scheduled + 16 * 60000, 0]]) {
    let now = startedAt, count = 0;
    const state = { weather: { slot: '2026-11-29 09:00', sent: false, retryAfter: scheduled + 15 * 60000 } };
    const args = { state, config: { weather: weatherConfig({}) }, now: () => now, startedAt, save: async () => {}, log: () => {}, send: async () => { count++; }, fetchWeather: async () => ({ ok: true, json: async () => forecast() }) };
    await checkWeather(args); assert.equal(count, 0);
    now = Math.max(now, scheduled + 15 * 60000); await checkWeather(args); assert.equal(count, expected);
  }
});

test('weather groups separate snow intervals and retains other precipitation types', () => {
  const data = forecast();
  for (const hour of [8, 9, 10, 11, 18, 19]) data.hourly.snowfall[hour] = 1;
  data.hourly.rain.fill(0);
  const morning = formatWeather(data, at('2026-11-29T06:00'), false);
  assert.match(morning, /Опади: сніг 07:00–11:00, 17:00–19:00\./);
  assert.doesNotMatch(morning, /Відчувається протягом дня/);
  data.hourly.rain[14] = 1;
  assert.match(formatWeather(data, at('2026-11-29T06:00'), false), /Опади: сніг 07:00–11:00, 17:00–19:00; дощ 13:00–14:00\./);
  for (const hour of [8, 9, 10, 11, 18, 19]) data.hourly.snowfall[24 + hour] = 1;
  assert.match(formatWeather(data, at('2026-11-29T18:00'), true), /Опади: сніг 07:00–11:00, 17:00–19:00\./);
});
