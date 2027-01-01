const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, existsSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');

// Load the same classic scripts the browser uses without requiring a bundler.
const read = file => readFileSync(join(__dirname, '..', file), 'utf8');
const app = vm.createContext({});
for (const script of ['components', 'journal', 'entries', 'views', 'samples', 'publish', 'csv-export', 'cluster', 'location-history']) {
  vm.runInContext(read(`js/${script}.js`), app, { filename: script });
}

function journal() {
  return {
    format: 'travel-logbook-v1',
    trip: { id: 123, name: 'A & B', currency: 'EUR', syncMode: 'cloud' },
    bundle: {
      activities: [{ id: 1, tripId: 123, text: 'Tea', timestamp: '2026-06-04T15:40:33Z', cost: 0.1 }],
      rides: [{ mode: 'taxi', timestamp: '2026-06-03T18:45:00Z', cost: 0.2 }],
      legs: [{ from: 'Lyon', to: 'Paris', departTime: '2026-06-03T15:00:00Z', cost: 30.05 }],
      stays: [{ name: 'Guest house', checkIn: '2026-06-03T00:00:00Z', checkOut: '2026-06-07T00:00:00Z', cost: 40, costMode: 'perNight' }]
    }
  };
}

test('spending counts nightly rates, whole stays and decimal amounts', () => {
  const { bundle } = journal();
  assert.equal(app.spending(bundle).total, 190.35);
  assert.equal(app.spending(bundle).amounts.stay, 160);
  bundle.stays[0].costMode = 'total';
  assert.equal(app.spending(bundle).total, 70.35);
  bundle.stays[0].costMode = 'perNight';
  delete bundle.stays[0].checkOut;
  assert.equal(app.spending(bundle).total, 70.35);
  assert.equal(app.nightsBetween('2026-03-07', '2026-03-10'), 3);
});

test('a lodging date is independent of local UTC offset', () => {
  const { bundle, trip } = journal();
  const stay = app.timeline(bundle).find(item => item.type === 'stay');
  assert.equal(stay.day, '2026-06-03');
  assert.equal(stay.date.getHours(), 0);
  const csv = app.buildTripCsv(trip, bundle);
  assert.match(csv, /2026-06-03,,Lodging,Guest house,,160,EUR,check-out/);
  assert.match(csv, /check-out 2026-06-07/);
  const html = app.buildShareableHtml(trip, bundle);
  assert.match(html, /Jun 3 – 7, 2026/);
  assert.match(html, /€190.35/);
});

test('timeline search handles routes and draft state, ignoring photo bytes', () => {
  const { bundle } = journal();
  Object.assign(bundle.activities[0], { photo: 'image-payload', source: 'auto', reviewed: false });
  const items = app.timeline(bundle);
  const filter = (type, query) => items.filter(item => app.matchesEntry(item, type, query));
  assert.equal(filter('transit', 'PARIS').length, 1);
  assert.equal(filter('draft', 'tea').length, 1);
  assert.equal(filter('stay', 'tea').length, 0);
  assert.equal(filter('', 'image-payload').length, 0);
  assert.equal(items.at(-1).date.toISOString(), '2026-06-04T15:40:33.000Z');
});

test('backups import as independent local records with no credentials', () => {
  const data = journal();
  data.trip.ghToken = 'ignored';
  data.bundle.activities[0].photo = 'data:image/jpeg;base64,AAA=';
  const { trip, bundle } = app.readBackup(JSON.stringify(data));
  assert.equal(trip.name, data.trip.name);
  assert.equal(trip.syncMode, undefined);
  assert.equal(trip.ghToken, undefined);
  assert.equal(trip.id, undefined);
  assert.equal(bundle.activities[0].tripId, undefined);
  assert.equal(bundle.activities[0].id, undefined);
  assert.equal(bundle.activities[0].photo, data.bundle.activities[0].photo);
  assert.equal(app.spending(bundle).total, app.spending(data.bundle).total);
});

test('invalid backup data cannot introduce remote photos or unusable records', () => {
  assert.throws(() => app.readBackup('unreadable'), /Invalid backup/);
  for (const patch of [{ photo: 'https://example.com/image' }, { rating: 99 }, { timestamp: 'bad' }, { lat: 5 }, { cost: 'x' }]) {
    const data = journal();
    Object.assign(data.bundle.activities[0], patch);
    assert.throws(() => app.readBackup(JSON.stringify(data)), /Invalid backup/);
  }
});

test('shared files encode user text and prevent spreadsheet formulas', () => {
  const { trip, bundle } = journal();
  bundle.activities[0].text = '<script>unsafe()</script>';
  bundle.legs[0].note = '=1+2';
  bundle.stays[0].phone = '123" onclick="bad';
  const html = app.buildShareableHtml(trip, bundle);
  assert.match(html, /A &amp; B/);
  assert.doesNotMatch(html, /<script|tel:123" onclick=/);
  assert.equal(app.csvEscape('=1+2'), "'=1+2");
  assert.equal(app.csvEscape('a,"b"'), '"a,""b"""');
});

test('Takeout import filters invalid locations and groups nearby points', () => {
  const points = app.parseLocationHistoryJson(JSON.stringify({ locations: [
    { timestamp: '2026-06-04T09:00:00Z', lat: 35, lng: 135 },
    { timestamp: '2026-06-04T09:04:00Z', lat: 35.0001, lng: 135 },
    { timestamp: '2026-06-04T10:00:00Z', lat: 36, lng: 135 },
    { timestamp: '2026-06-04T10:00:00Z', lat: 100, lng: 135 }
  ] }));
  assert.equal(points.length, 3);
  const drafts = app.analyzeLocationHistory(points);
  assert.equal(drafts.activityDrafts.length, 2);
  assert.equal(drafts.transitDrafts.length, 1);
});

test('the offline shell precaches all scripts, styles, images and fonts', () => {
  const { assets } = vm.runInNewContext(read('sw.js') + '\n;({assets: ASSETS})', { self: { addEventListener() {} } });
  for (const asset of assets) assert.ok(existsSync(join(__dirname, '..', asset)), asset);
  const html = read('index.html');
  const matches = [...html.matchAll(/(?:src|href)="((?:js|css|icons|assets)\/[^"#]+)/g)];
  for (const [, file] of matches) assert.ok(assets.includes('./' + file), file);
  for (const file of ['alpine', 'japan', 'italy', 'iceland']) assert.ok(assets.includes(`./assets/${file}.webp`));
});

test('phone Timeline imports use semantic endpoints and modes without duplicate path points', () => {
  const segment = { startTime: '2026-01-01T11:00:00Z', endTime: '2026-01-01T12:00:00Z',
    activity: { start: {latLng: '12.97°, 77.59°'}, end: 'geo:12.3,76.65', topCandidate: {type:'IN_PASSENGER_VEHICLE'} } };
  const path = { startTime: segment.startTime, timelinePath: [
    {point:'geo:12.00,76.00',durationMinutesOffsetFromStartTime:'12'}] };
  const parse = obj => app.parseLocationHistoryJson(JSON.stringify(obj));
  const records = parse({semanticSegments:[segment,path]});
  assert.equal(records.length,2);
  const [leg] = app.analyzeLocationHistory(records).transitDrafts;
  assert.equal(leg.mode,'car');
  assert.equal(leg.fromLat,12.97);
  assert.equal(leg.toLng,76.65);
  assert.equal(parse([path])[0].timestamp.toISOString(),'2026-01-01T11:12:00.000Z');
  assert.equal(parse([{startTime:segment.startTime,visit:{topCandidate:{placeLocation:'geo:-25.12,44.11'}}}])[0].lat,-25.12);
  assert.equal(app.timelineMode('MOTORCYCLING'),'motorbike');
  assert.equal(app.timelineMode('CYCLING'),'bike');
});

test('Photos metadata ignores missing coordinates and falls back to geoData', () => {
  const data = { photoTakenTime: { timestamp: '1711111111' }, geoDataExif: {latitude:0,longitude:0} };
  const parse = () => app.parseLocationHistoryJson(JSON.stringify(data));
  assert.equal(parse().length,0);
  data.geoData = {latitude: 34,longitude: -118};
  assert.equal(parse()[0].lng,-118);
  assert.equal(+parse()[0].timestamp,1711111111000);
});
