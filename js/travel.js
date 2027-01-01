// Offline place matching. Keep coordinates and searches on the device.
const regionNames = new Intl.DisplayNames(['en'], { type: 'region' });
const countryName = code => code ? regionNames.of(code) : '';
const flag = code => code ? String.fromCodePoint(...[...code].map(c => c.charCodeAt(0) + 127397)) : '';
const normalizePlace = text => (text || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[.']/g, '').trim();
let atlasRequest;

function loadAtlas() {
  if (!atlasRequest) {
    atlasRequest = Promise.all(['world', 'places'].map(async file => {
      const response = await fetch(`assets/maps/${file}.json`);
      if (!response.ok) throw new Error('Map data unavailable.');
      return response.json();
    })).then(([world, places]) => buildAtlas(world, places)).catch(error => {
      atlasRequest = null;
      throw error;
    });
  }
  return atlasRequest;
}

function buildAtlas({ map, centers }, { cities, airports }) {
  const shapes = Geo.feature(map, map.objects.countries).features;
  const regions = new Map();
  const byCode = new Map();
  const byCity = new Map();
  const countries = Object.keys(centers).sort((a, b) => countryName(a).localeCompare(countryName(b)));
  const options = [];
  for (const code of countries) {
    regions.set(normalizePlace(countryName(code)), code);
    regions.set(code.toLowerCase(), code);
    options.push(countryName(code));
  }
  for (const [name, code] of Object.entries({
    usa: 'US', 'united states of america': 'US', uk: 'GB', england: 'GB', scotland: 'GB', wales: 'GB',
    'great britain': 'GB', uae: 'AE', turkey: 'TR', 'czech republic': 'CZ', 'south korea': 'KR', vietnam: 'VN'
  })) regions.set(name, code);

  function addCity(name, code, lng, lat) {
    if (!centers[code]) return;
    const point = { city: name, code, coord: [lng, lat] };
    const key = normalizePlace(name);
    // GeoNames cities are ordered by population. A country suffix or airport
    // code lets the user disambiguate London, Canada from London, UK.
    if (!byCity.has(key)) byCity.set(key, point);
    const qualified = key + ',' + code;
    if (!byCity.has(qualified)) {
      byCity.set(qualified, point);
      options.push(`${name}, ${countryName(code)}`);
    }
  }
  for (const row of cities) addCity(...row);
  for (const row of [['Positano', 'IT', 14.485, 40.629], ['Vík', 'IS', -19.009, 63.418],
    ['Kawaguchiko', 'JP', 138.77, 35.5], ['Goa', 'IN', 73.83, 15.49], ['Bali', 'ID', 115.19, -8.41]]) addCity(...row);
  for (const [alias, name] of Object.entries({
    bangalore: 'bengaluru', bombay: 'mumbai', calcutta: 'kolkata', madras: 'chennai',
    gurgaon: 'gurugram', nyc: 'new york city', 'new york': 'new york city', la: 'los angeles',
    'san fran': 'san francisco'
  })) {
    if (byCity.has(name)) byCity.set(alias, byCity.get(name));
  }
  for (const [iata, city, code, lng, lat] of airports) {
    if (!centers[code]) continue;
    byCode.set(iata, { city, code, iata, coord: [lng, lat] });
    options.push(`${iata} · ${city}, ${countryName(code)}`);
    if (!byCity.has(normalizePlace(city))) addCity(city, code, lng, lat);
  }

  function resolve(value, destination = false) {
    const text = (value || '').trim();
    const key = normalizePlace(text);
    const code = regions.get(key);
    if (code && (destination || key === 'usa' || key === 'uae')) return { code, coord: centers[code] };
    const iata = text.match(/^(?:([a-z]{3})(?:$|[\s]*[·–-])|.*\(([a-z]{3})\)$)/i);
    const airport = iata && byCode.get((iata[1] || iata[2]).toUpperCase());
    if (airport && (text === text.toUpperCase() || text.length > 3 || !byCity.has(key))) return airport;
    const parts = key.split(',').map(s => s.trim());
    const region = regions.get(parts.at(-1));
    const city = parts.length > 1 && region ? byCity.get(parts[0] + ',' + region) : byCity.get(key);
    if (city) return city;
    const country = code || (parts.length > 1 && region);
    return country ? { code: country, coord: centers[country] } : null;
  }

  const bounds = shapes.map(shape => ({ shape, box: Geo.geoBounds(shape) }));
  // Narrow the city scan to adjacent latitude bands. Cache exact lookups
  // across filters and repeated endpoints, bounded to this app session.
  const bands = new Map(), resolved = new Map();
  for (const row of cities) {
    const band = Math.floor(row[3]);
    if (!bands.has(band)) bands.set(band, []);
    bands.get(band).push(row);
  }
  function gpsPoint(lat, lng) {
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
    const key = lat + ',' + lng;
    if (resolved.has(key)) return resolved.get(key);
    const coord = [lng, lat];
    const match = bounds.find(({ shape, box: [[w, s], [e, n]] }) =>
      lat >= s && lat <= n && (w <= e ? lng >= w && lng <= e : lng >= w || lng <= e) && Geo.geoContains(shape, coord));
    // Simplified coastlines sometimes miss waterfront stops. Only use a
    // nearby city as a fallback within 10 km, keeping the recorded position.
    let city, nearbyCode, distance = 10 / 6371;
    const nearby = [];
    for (let band = Math.floor(lat-.1); band <= Math.floor(lat+.1); band++) nearby.push(...(bands.get(band) || []));
    for (const [name, code, x, y] of nearby) {
      if (Math.abs(lat - y) > .1 || (match && match.shape.id !== code)) continue;
      const gap = Geo.geoDistance(coord, [x, y]);
      if (gap < distance) {
        distance = gap;
        nearbyCode = code;
        city = name;
      }
    }
    const result = { coord, city, code: match?.shape.id || nearbyCode, gps:true };
    if (resolved.size >= 4096) resolved.delete(resolved.keys().next().value);
    resolved.set(key, result);
    return result;
  }
  return { shapes, centers, cities, countries, resolve, gpsPoint, options };
}

function suggestPlaces(input, recent = []) {
  let list = input.list;
  if (!list) {
    list = document.createElement('datalist');
    list.id = 'places-' + input.closest('[id]').id;
    input.setAttribute('list', list.id);
    input.after(list);
  }
  input.addEventListener('input', async () => {
    const query = normalizePlace(input.value);
    const atlas = await loadAtlas().catch(() => null);
    if (!atlas || normalizePlace(input.value) !== query) return;
    const results = [];
    if (query.length >= 2) {
      if (query.length === 3) {
        const airport = atlas.resolve(query.toUpperCase());
        if (airport?.iata) results.push(`${airport.iata} · ${airport.city}, ${countryName(airport.code)}`);
      }
      for (const name of atlas.options) {
        if (normalizePlace(name).startsWith(query)) results.push(name);
        if (results.length >= 14) break;
      }
    }
    list.replaceChildren(...[...new Set([...results, ...recent])].map(value => new Option(value, value)));
  });
}

function pointName(p) {
  return p.city || countryName(p.code) || 'GPS stop';
}

function travelYear(value) {
  return (value || '').slice(0, 4);
}

function mapJournal({ trip, bundle }, atlas, today) {
  const points = [];
  const legs = [];
  const missing = [];
  const start = trip.startDate?.slice(0, 10);
  const date = value => value ? localTime(value).slice(0, 10) : start;
  const rides = bundle.rides || [];
  const events = [];
  for (const group of [bundle.activities, bundle.stays, bundle.legs, rides]) {
    for (const entry of group) {
      const day = entry.checkIn?.slice(0,10) || date(entry.timestamp || entry.departTime);
      if (day && day <= today) events.push({day, year: travelYear(day), mode: entry.mode});
    }
  }
  const routes = [...bundle.legs, ...rides.filter(r => r.from && r.to).map(r => ({ ...r, departTime: r.timestamp }))]
    .filter(l => date(l.departTime) <= today);
  const stops = [...bundle.activities.map(row => ({ ...row, day: date(row.timestamp) })),
    ...bundle.stays.map(row => ({ ...row, day: row.checkIn?.slice(0, 10) }))]
    .filter(row => row.day <= today && row.lat != null)
    .sort((a, b) => (a.timestamp || a.day).localeCompare(b.timestamp || b.day));
  const firstDay = [start, ...events.map(e => e.day)].filter(Boolean).sort()[0];
  if (firstDay > today || (!firstDay && bundle.legs.length)) return null;

  function addLeg(from, to, mode, time) {
    const km = Geo.geoDistance(from.coord, to.coord) * 6371;
    if (!km && mode === 'gps') return;
    legs.push({ from, to, mode, km, time, year: travelYear(date(time)), trip });
  }

  for (const leg of routes) {
    const endpoint = key => atlas.gpsPoint(leg[key + 'Lat'], leg[key + 'Lng']) || atlas.resolve(leg[key]);
    const from = endpoint('from'), to = endpoint('to');
    const year = travelYear(date(leg.departTime));
    for (const point of [from, to]) if (point) points.push({ point, year, mode: leg.mode });
    // A country alone is enough to shade the map, never a distance endpoint.
    if ((from?.city || from?.gps) && (to?.city || to?.gps)) addLeg(from, to, leg.mode, leg.departTime);
    else missing.push({ ...leg, year, trip });
  }

  const destinations = start > today ? [] : (trip.destinations || []).map(d => atlas.resolve(d, true));
  const tripYear = travelYear(start || firstDay);
  for (const point of destinations) if (point) points.push({ point, year: tripYear });
  const gps = stops.map(s => ({ day: s.day, point: atlas.gpsPoint(s.lat, s.lng) })).filter(s => s.point);
  for (const { day, point } of gps) points.push({ point, year: travelYear(day) });

  // Avoid counting a route twice, or connecting unrelated trips. When no
  // transit was logged, use recorded stops, then ordered city destinations.
  if (!bundle.legs.length && !routes.length) {
    const chain = gps.length > 1 ? gps : destinations.map(point => ({ point, day: start }));
    for (let i = 1; i < chain.length; i++) {
      const a = chain[i - 1].point, b = chain[i].point;
      if ((a?.city || a?.gps) && (b?.city || b?.gps)) {
        const time = chain[i].day ? chain[i].day + 'T12:00' : null;
        addLeg(a, b, a.gps ? 'gps' : 'destination', time);
      }
    }
  }
  return { trip, tripYear, points, legs, missing, events, incomplete: destinations.includes(null) };
}

function travelStats(mapped, year, mode, home) {
  const filter = mode === true ? 'flight' : mode === 'all' ? '' : mode;
  const events = [];
  const countries = new Map();
  const cities = new Set();
  const legs = [], missing = [], unknown = [], points = [];
  let trips = 0, international = 0, domestic = 0, km = 0;
  const matches = item => (!year || item.year === year) && (!filter || item.mode === filter);
  for (const journal of mapped) {
    const selected = journal.points.filter(matches);
    const unresolved = journal.missing.filter(matches);
    const log = journal.events.filter(matches);
    if (!log.length && !selected.length && !unresolved.length && (filter || (year && journal.tripYear !== year))) continue;
    events.push(...log);
    trips++;
    const codes = new Set();
    for (const { point } of selected) {
      points.push(point);
      if (point.code) codes.add(point.code);
      if (point.city) cities.add(cityKey(point));
    }
    for (const code of codes) countries.set(code, (countries.get(code) || 0) + 1);
    const incomplete = !filter && journal.incomplete && (!year || journal.tripYear === year);
    if (!codes.size || incomplete) unknown.push(journal.trip);
    if (home && codes.size) {
      if ([...codes].some(code => code !== home)) international++;
      else if (!incomplete && !unresolved.length) domestic++;
    }
    for (const leg of journal.legs.filter(matches)) {
      km += leg.km;
      legs.push(leg);
    }
    missing.push(...unresolved);
  }
  legs.sort((a, b) => (Date.parse(a.time) || 0) - (Date.parse(b.time) || 0));
  const classified = international + domestic;
  const abroad = classified ? Math.round(international / classified * 100) : null;
  return { events, countries, cities, km, trips, legs, points, missing, unknown, domestic, international, classified, abroad };
}

function cityKey(point) {
  const name = normalizePlace(point.city);
  return point.code + '/' + (name === 'new york city' ? 'new york' : name === 'delhi' ? 'new delhi' : name);
}
