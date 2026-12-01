// Sunrise and sunset (NOAA's solar position approximation, accurate to about a minute), and the
// daylight window over a date range in local hours. Pure functions, shared with the tests.
(function (BRC) {
  "use strict";

  const RAD = Math.PI / 180;
  const DAY = 86400000;

  // Sunrise/sunset on the calendar day (local to this browser) containing dateMs, at lat/lon
  // (degrees, east positive). { rise, set } in epoch ms, or { polar: "day" | "night" }.
  function sunTimes(dateMs, lat, lon) {
    const d = new Date(dateMs);
    const dayUtc = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
    const n = Math.round((dayUtc - Date.UTC(d.getFullYear(), 0, 1)) / DAY); // day of year - 1
    const g = (2 * Math.PI / 365) * n; // fractional year at noon
    const eqTime = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
    const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g)
      - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
    const cosH = Math.cos(90.833 * RAD) / (Math.cos(lat * RAD) * Math.cos(decl)) - Math.tan(lat * RAD) * Math.tan(decl);
    if (cosH > 1) return { polar: "night" };
    if (cosH < -1) return { polar: "day" };
    const h = Math.acos(cosH) / RAD; // degrees
    return { rise: dayUtc + (720 - 4 * (lon + h) - eqTime) * 60000, set: dayUtc + (720 - 4 * (lon - h) - eqTime) * 60000 };
  }

  const localHour = (ms) => { const d = new Date(ms); return d.getHours() + d.getMinutes() / 60; };

  // Earliest-to-latest sunrise and sunset over [startMs, endMs], as local hours of the day
  // (the heatmap's axis). Sampled weekly plus the last day. Hours are unwrapped around the
  // first sample (a window is a stretch of the 24 h circle), then each window is shifted to
  // start within [0, 24); its end reads > 24 when it crosses midnight. That also holds for a
  // location far from this browser's time zone.
  function daylightWindow(startMs, endMs, lat, lon) {
    const rise = [Infinity, -Infinity], set = [Infinity, -Infinity];
    let refRise = null, refSet = null;
    const unwrap = (h, ref) => h + 24 * Math.round((ref - h) / 24);
    let polarDay = 0, polarNight = 0, sampled = 0;
    const days = [];
    for (let t = startMs; t < endMs; t += 7 * DAY) days.push(t);
    days.push(endMs);
    for (const t of days) {
      sampled++;
      const s = sunTimes(t, lat, lon);
      if (s.polar === "day") { polarDay++; continue; }
      if (s.polar === "night") { polarNight++; continue; }
      let r = localHour(s.rise), e = localHour(s.set);
      if (refRise === null) { refRise = r; refSet = e < r ? e + 24 : e; }
      r = unwrap(r, refRise);
      e = unwrap(e, refSet);
      rise[0] = Math.min(rise[0], r); rise[1] = Math.max(rise[1], r);
      set[0] = Math.min(set[0], e); set[1] = Math.max(set[1], e);
    }
    const any = rise[0] !== Infinity;
    // Start each window within the day [0, 24); its end may run past 24 (crossing midnight).
    const norm = ([a, b]) => { const k = 24 * Math.floor(a / 24); return [a - k, b - k]; };
    return { rise: any ? norm(rise) : null, set: any ? norm(set) : null, polarDay, polarNight, sampled };
  }

  // The browser's time zone and its representative city's coordinates, if known.
  function locationFromTimeZone(zone = Intl.DateTimeFormat().resolvedOptions().timeZone) {
    const c = BRC.TZ_COORDS && BRC.TZ_COORDS[zone];
    return c ? { lat: c[0], lon: c[1], zone } : { zone };
  }

  // "40.7, -74.0" -> { lat, lon } or null.
  function parseLatLon(text) {
    const m = /^\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(String(text || ""));
    if (!m) return null;
    const lat = +m[1], lon = +m[2];
    return lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180 ? { lat, lon } : null;
  }

  BRC.sun = { sunTimes, daylightWindow, locationFromTimeZone, parseLatLon };
  if (typeof module !== "undefined") module.exports = BRC;
})(globalThis.BRC || (globalThis.BRC = {}));
