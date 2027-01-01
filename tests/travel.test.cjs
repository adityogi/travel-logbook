const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');

const app = vm.createContext({});
for (const script of ['vendor/geo.min', 'journal', 'travel']) {
  vm.runInContext(readFileSync(join(__dirname, '../js', script + '.js'), 'utf8'), app);
}
const atlas = app.buildAtlas(require('../assets/maps/world.json'), require('../assets/maps/places.json'));
const today = '2027-01-01';
const trip = { id: 1, startDate: '2026-01-01' };
const flight = (from, to, departTime = '2026-04-12T11:00:00Z') => ({ mode: 'flight', from, to, departTime });
function journal(legs = [], destinations = [], activities = []) {
  return app.mapJournal({ trip: { ...trip, destinations }, bundle: { legs, activities, stays: [] } }, atlas, today);
}

test('offline lookup accepts airport codes, autocomplete values and qualified city names', () => {
  assert.equal(atlas.resolve('BLR').city, 'Bengaluru');
  assert.equal(atlas.resolve('London (LHR)').iata, 'LHR');
  assert.equal(atlas.resolve('JFK · New York, United States').iata, 'JFK');
  assert.equal(atlas.resolve('London, Canada').code, 'CA');
  assert.equal(atlas.resolve('Reykjavík').code, 'IS');
  assert.equal(atlas.resolve('USA', true).code, 'US');
  assert.equal(atlas.resolve('USA').city, undefined);
  assert.equal(atlas.gpsPoint(12.97, 77.59).code, 'IN');
  assert.equal(atlas.gpsPoint(40.72, -73.96).code, 'US');
  assert.equal(atlas.gpsPoint(91, 100), null);
});

test('annual stats count repeated routes but only one visit per trip per country', () => {
  const there = journal([flight('LHR', 'DEL'), flight('DEL', 'LHR')], ['United Kingdom', 'India']);
  const domestic = journal([flight('BLR', 'BOM')]);
  const stats = app.travelStats([there, domestic, journal([], ['Unmapped island'])], '2026', false, 'IN');
  assert.equal(stats.countries.size, 2);
  assert.equal(stats.countries.get('IN'), 2);
  assert.equal(stats.cities.size, 4);
  assert.equal(stats.trips, 3);
  assert.equal(stats.legs.length, 3);
  assert.equal(stats.abroad, 50);
  assert.equal(stats.unknown.length, 1);
  assert.ok(Math.abs(there.legs[0].km - 6731) < 2);
  assert.equal(app.travelStats([there], '', false, '').abroad, null);
});

test('flights and year filters use departure dates, even across new year', () => {
  const mapped = journal([flight('DXB', 'CDG','2025-12-30T14:00:00Z'), flight('CDG','DXB'),
    { ...flight('Paris','Berlin'), mode: 'train' }, flight('SFO','LAX','2028-05-05T11:00:00Z')]);
  assert.equal(app.travelStats([mapped], '2025', true, 'AE').legs.length, 1);
  assert.equal(app.travelStats([mapped], '2026', false, 'AE').legs.length, 2);
  assert.equal(app.travelStats([mapped], '', true, 'AE').legs.length, 2);
  assert.equal(app.travelStats([mapped], '2028', true, 'AE').trips, 0);
});

test('country-only and unresolved routes never invent distance or domestic status', () => {
  const unknown = journal([flight('London', 'Unmapped island')]);
  const country = journal([], ['India', 'Japan']);
  const stats = app.travelStats([unknown, country], '', false, 'GB');
  assert.equal(stats.km, 0);
  assert.equal(stats.missing.length, 1);
  assert.equal(stats.international, 1);
  assert.equal(stats.domestic, 0);
  assert.equal(stats.countries.size, 3);
});

test('GPS and destination estimates stay within each trip and never duplicate transit', () => {
  const stops = [
    { lat: 48.85, lng: 2.35, timestamp: '2026-01-02T12:00:00Z' },
    { lat: 51.5, lng: -.12, timestamp: '2026-01-03T12:00:00Z' }
  ];
  const gps = journal([], ['London','Paris'], stops);
  assert.equal(gps.legs.length, 1);
  assert.equal(gps.legs[0].mode, 'gps');
  assert.ok(gps.legs[0].km > 330 && gps.legs[0].km < 350);
  const route = journal([flight('LHR','CDG')], [], stops);
  assert.equal(route.legs.length, 1);
  assert.equal(route.legs[0].mode, 'flight');
  const cities = journal([], ['New York', 'Paris']);
  assert.equal(cities.legs[0].mode, 'destination');
  assert.equal(app.travelStats([gps, cities], '', false, 'GB').legs.length, 2);
  assert.equal(app.travelStats([gps, cities], '', true, 'GB').trips, 0);
});

test('mode filters measure rides, retain imported GPS and exclude unrelated locations', () => {
  const mapped = app.mapJournal({trip, bundle: {
    rides: [{mode:'scooter',timestamp:'2026-03-30T09:00Z',from:'Bengaluru',to:'Mysuru'}],
    legs: [{mode:'ship',from:'Stop 1', to:'Stop 2', fromLat:35, fromLng:135, toLat:36, toLng:135, departTime:'2026-04-02T10:00Z'}],
    stays:[], activities:[{timestamp:'2026-03-30T12:00Z',lat:40,lng:-74}]
  }},atlas,today);
  const ride = app.travelStats([mapped],'2026','scooter','IN');
  assert.equal(ride.legs.length,1);
  assert.equal(ride.events.length,1);
  assert.equal(ride.domestic,1);
  assert.ok(ride.km > 100 && ride.km < 160);
  assert.equal(Math.round(app.travelStats([mapped],'2026','ship').km),111);
  assert.equal(app.travelStats([mapped],'2026','bike').trips,0);
  assert.equal(app.travelStats([mapped],'2026','all').events.length,3);
});

test('Travel Wrapped counts actual days and streaks through leap day', () => {
  vm.runInContext(readFileSync(join(__dirname,'../js/wrapped.js'),'utf8'),app);
  const days = ['2023-12-31','2024-02-28','2024-02-29','2024-02-29','2024-03-01','2024-03-12'];
  const review = app.yearInReview(days.map(day=>({day,mode:'bike'})), '2024');
  assert.equal(review.streak,3);
  assert.equal(review.days.size,4);
  assert.equal(review.month,'February');
  assert.equal(review.weekday,'Thu');
  assert.equal(review.modes[0][1],5);
  assert.equal(app.yearInReview([], '2026').streak,0);
});
