// The day's facts every slide can draw from: prayer times (adhan, like Family Frame), Hijri date,
// and the Open-Meteo forecast. Location and methods come from the user's settings, never from source.

const HIJRI_MONTHS = ['Muharram', 'Safar', 'Rabi al-Awwal', 'Rabi al-Thani', 'Jumada al-Awwal', 'Jumada al-Thani',
  'Rajab', 'Shaban', 'Ramadan', 'Shawwal', 'Dhul Qadah', 'Dhul Hijjah'];

/** Tabular (Kuwaiti) Hijri date; can be a day out around new moons, hence `adjust`. */
export function hijri(date, adjust = 0) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate() + adjust);
  const day = d.getDate(); let m = d.getMonth() + 1, y = d.getFullYear();
  if (m < 3) { y -= 1; m += 12; }
  const a = Math.floor(y / 100), b = 2 - a + Math.floor(a / 4);
  const jd = Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + day + b - 1524;
  const iyear = 10631 / 30, shift1 = 8.01 / 60;
  let z = jd - 1948084; const cyc = Math.floor(z / 10631); z -= 10631 * cyc;
  const j = Math.floor((z - shift1) / iyear), iy = 30 * cyc + j; z -= Math.floor(j * iyear + shift1);
  let im = Math.floor((z + 28.5001) / 29.5); if (im === 13) im = 12;
  const id = z - Math.floor(29.5001 * im - 29);
  return `${id} ${HIJRI_MONTHS[im - 1]} ${iy}`;
}

const hm = (d) => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });

export function prayerTimes(date, s) {
  const A = window.adhan;
  if (!A || s.lat == null || s.lon == null) return null;
  const coords = new A.Coordinates(+s.lat, +s.lon);
  const params = (A.CalculationMethod[s.method] || A.CalculationMethod.MoonsightingCommittee)();
  params.madhab = s.madhab === 'hanafi' ? A.Madhab.Hanafi : A.Madhab.Shafi;
  params.highLatitudeRule = A.HighLatitudeRule.recommended(coords);
  const p = new A.PrayerTimes(coords, date, params);
  return { fajr: hm(p.fajr), sunrise: hm(p.sunrise), dhuhr: hm(p.dhuhr), asr: hm(p.asr), maghrib: hm(p.maghrib), isha: hm(p.isha),
    hijri: hijri(date, +s.hijriAdjust || 0), method: s.method, madhab: s.madhab };
}

const WMO = { 0: 'Clear', 1: 'Mostly clear', 2: 'Partly cloudy', 3: 'Overcast', 45: 'Fog', 48: 'Fog', 51: 'Drizzle', 53: 'Drizzle', 55: 'Drizzle',
  61: 'Light rain', 63: 'Rain', 65: 'Heavy rain', 71: 'Light snow', 73: 'Snow', 75: 'Heavy snow', 80: 'Showers', 81: 'Showers', 82: 'Downpours',
  95: 'Thunder', 96: 'Thunder', 99: 'Thunder' };

const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export async function weather(date, s) {
  if (s.lat == null || s.lon == null) return null;
  const day = isoDay(date);
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${(+s.lat).toFixed(3)}&longitude=${(+s.lon).toFixed(3)}&timezone=auto`
    + `&start_date=${day}&end_date=${day}&hourly=temperature_2m,precipitation_probability,pressure_msl,weather_code`
    + '&daily=temperature_2m_max,temperature_2m_min,sunrise,sunset,precipitation_probability_max,weather_code,wind_speed_10m_max,daylight_duration';
  const r = await fetch(url);
  if (!r.ok) return null;
  const j = await r.json(), h = j.hourly, dl = j.daily;
  return {
    max: dl.temperature_2m_max[0], min: dl.temperature_2m_min[0], summary: WMO[dl.weather_code[0]] || 'Mixed',
    rain: dl.precipitation_probability_max[0], wind: dl.wind_speed_10m_max[0], sunrise: dl.sunrise[0].slice(11), sunset: dl.sunset[0].slice(11),
    daylightHours: +(dl.daylight_duration[0] / 3600).toFixed(2), pressure: h.pressure_msl[12],
    hourly: h.time.map((t, i) => ({ hour: +t.slice(11, 13), temp: h.temperature_2m[i], rain: h.precipitation_probability[i], summary: WMO[h.weather_code[i]] || '' })),
  };
}

export async function dayData(date, s) {
  const [w] = await Promise.all([weather(date, s).catch(() => null)]);
  return {
    date: isoDay(date),
    dateLabel: date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }),
    weekday: date.toLocaleDateString('en-GB', { weekday: 'long' }),
    label: s.label || 'MY KEYS', owner: s.owner || '', place: s.place || '',
    prayer: prayerTimes(date, s), weather: w,
  };
}
