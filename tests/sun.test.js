const test = require("node:test");
const assert = require("node:assert/strict");
process.env.TZ = "America/New_York"; // local hours below are New York's
const { BRC } = require("./helpers");

const S = BRC.sun;
const near = (ms, iso, mins = 3) => assert.ok(Math.abs(ms - Date.parse(iso)) <= mins * 60000, `${new Date(ms).toISOString()} vs ${iso}`);

test("sunrise and sunset match published times within a few minutes", () => {
  const ny = S.sunTimes(Date.UTC(2024, 5, 20, 16), 40.71, -74.01);
  near(ny.rise, "2024-06-20T09:25:00Z");
  near(ny.set, "2024-06-21T00:31:00Z");
  const london = S.sunTimes(Date.UTC(2024, 11, 21, 17), 51.51, -0.13);
  near(london.rise, "2024-12-21T08:04:00Z");
  near(london.set, "2024-12-21T15:54:00Z");
  const sydney = S.sunTimes(Date.UTC(2024, 11, 21, 17), -33.87, 151.22); // NY's Dec 21 = Sydney's Dec 22 morning
  assert.ok(sydney.rise && sydney.set);
});

test("polar day and night", () => {
  assert.deepEqual(S.sunTimes(Date.UTC(2024, 5, 21, 16), 69.65, 18.96), { polar: "day" });   // Tromsø, June
  assert.deepEqual(S.sunTimes(Date.UTC(2024, 11, 21, 16), 69.65, 18.96), { polar: "night" }); // Tromsø, December
});

test("daylight window over a year spans the solstices, in local hours", () => {
  const w = S.daylightWindow(Date.UTC(2024, 0, 1, 17), Date.UTC(2024, 11, 31, 17), 40.71, -74.01);
  // New York: earliest sunrise ~5:25 (June, EDT), latest ~7:20 (early Nov, EDT) / ~7:20 Jan (EST).
  assert.ok(w.rise[0] > 5.2 && w.rise[0] < 5.6, `earliest rise ${w.rise[0]}`);
  assert.ok(w.rise[1] > 7.1 && w.rise[1] < 7.5, `latest rise ${w.rise[1]}`);
  assert.ok(w.set[0] > 16.4 && w.set[0] < 16.7, `earliest set ${w.set[0]}`);
  assert.ok(w.set[1] > 20.3 && w.set[1] < 20.6, `latest set ${w.set[1]}`);
  assert.equal(w.polarDay + w.polarNight, 0);
  const month = S.daylightWindow(Date.UTC(2024, 5, 1, 17), Date.UTC(2024, 5, 30, 17), 40.71, -74.01);
  assert.ok(month.rise[1] - month.rise[0] < 0.2, "a June window is narrow");
  const arctic = S.daylightWindow(Date.UTC(2024, 5, 10, 17), Date.UTC(2024, 5, 30, 17), 69.65, 18.96);
  assert.equal(arctic.rise, null);
  assert.equal(arctic.polarDay, arctic.sampled);
});

test("time zone table and lat/lon parsing", () => {
  assert.deepEqual(S.locationFromTimeZone("America/New_York"), { lat: 40.71, lon: -74.01, zone: "America/New_York" });
  assert.deepEqual(S.locationFromTimeZone("Asia/Calcutta"), S.locationFromTimeZone("Asia/Kolkata") && { ...S.locationFromTimeZone("Asia/Kolkata"), zone: "Asia/Calcutta" });
  assert.ok(S.locationFromTimeZone("Australia/Sydney").lat < 0);
  assert.ok(S.locationFromTimeZone("Europe/London").lon < 0);
  assert.deepEqual(S.locationFromTimeZone("UTC"), { zone: "UTC" });
  assert.deepEqual(S.parseLatLon(" 40.7, -74.0 "), { lat: 40.7, lon: -74 });
  assert.deepEqual(S.parseLatLon("-33.9 151.2"), { lat: -33.9, lon: 151.2 });
  assert.equal(S.parseLatLon("91, 0"), null);
  assert.equal(S.parseLatLon("New York"), null);
});

test("windows stay contiguous for a location far from the browser's time zone", () => {
  // Tromsø (UTC+1/+2) seen from New York: sunrise/sunset land at odd local hours, but each
  // window must still be a short stretch, not most of the day.
  const w = S.daylightWindow(Date.UTC(2024, 8, 1, 17), Date.UTC(2024, 8, 30, 17), 69.65, 18.96);
  assert.ok(w.rise[1] - w.rise[0] < 4, `rise window ${w.rise}`);
  assert.ok(w.set[1] - w.set[0] < 4, `set window ${w.set}`);
  for (const [a, b] of [w.rise, w.set]) assert.ok(a >= 0 && a < 24 && b >= a && b < 48, `normalized ${a}..${b}`);
  const tokyo = S.daylightWindow(Date.UTC(2024, 0, 1, 17), Date.UTC(2024, 11, 31, 17), 35.68, 139.69);
  // Tokyo's ~2.5 h yearly spread plus 1 h because New York has daylight saving and Tokyo doesn't.
  assert.ok(tokyo.rise[1] - tokyo.rise[0] < 4 && tokyo.set[1] - tokyo.set[0] < 4, JSON.stringify(tokyo));
});
