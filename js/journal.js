// Shared calendar, timeline, and money rules. Trip and lodging dates are
// calendar days (historically stored at UTC midnight), never local instants.
const ENTRY_TYPES = {
  activity: { table: 'entries', group: 'activities', time: 'timestamp', icon: 'map-pin', label: 'Activities' },
  transit: { table: 'transitLegs', group: 'legs', time: 'departTime', icon: 'plane', label: 'Transit' },
  local: { table: 'localTransport', group: 'rides', time: 'timestamp', icon: 'car', label: 'Local rides' },
  stay: { table: 'stays', group: 'stays', time: 'checkIn', icon: 'bed-double', label: 'Lodging' }
};

function localTime(value) {
  const d = new Date(value);
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
}

function formatDuration(ms) {
  const minutes = Math.max(0, Math.round(ms / 60000));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return [h && h + 'h', (m || !h) && m + 'm'].filter(Boolean).join(' ');
}

function calendarDate(value) {
  return new Date(value.slice(0, 10) + 'T00:00:00');
}

function dateRange(start, end) {
  const fmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  if (!start && !end) return 'Dates open';
  if (!start || !end || start.slice(0, 10) >= end.slice(0, 10)) return fmt.format(calendarDate(start || end));
  return fmt.formatRange(calendarDate(start), calendarDate(end)).replace(/\s*–\s*/g, ' – ');
}

function nightsBetween(start, end) {
  if (!start || !end) return null;
  return Math.max(1, (Date.parse(end.slice(0, 10)) - Date.parse(start.slice(0, 10))) / 86400000);
}

function entryAmount(entry) {
  const nights = entry.costMode === 'perNight' ? nightsBetween(entry.checkIn, entry.checkOut) : 1;
  return Math.round((entry.cost || 0) * 100) * (nights || 1) / 100;
}

function spending(bundle) {
  const amounts = {};
  let cents = 0;
  for (const [type, { group }] of Object.entries(ENTRY_TYPES)) {
    const sum = bundle[group].reduce((n, entry) => n + Math.round(entryAmount(entry) * 100), 0);
    amounts[type] = sum / 100;
    cents += sum;
  }
  return { amounts, total: cents / 100 };
}

function timeline(bundle) {
  return Object.entries(ENTRY_TYPES).flatMap(([type, { group, time }]) =>
    bundle[group].map(data => {
      const timeValue = data[time];
      const date = type === 'stay' ? calendarDate(timeValue) : new Date(timeValue);
      return { type, data, date, day: localTime(date).slice(0, 10), draft: data.source === 'auto' && !data.reviewed };
    })
  ).sort((a, b) => a.date - b.date);
}

function matchesEntry({ type, data, draft }, filter, query) {
  if (filter && !(filter === 'draft' ? draft : filter === 'visit' ? data.category === 'visit' : type === filter)) return false;
  if (!query) return true;
  const { photo, id, tripId, ...searchable } = data;
  return [ENTRY_TYPES[type].label, ...Object.values(searchable)].join(' ').toLowerCase().includes(query.toLowerCase());
}

// Import only fields the journal knows. Never import IDs, sync settings,
// remote images or credentials. Validate the entire file before writing.
function readBackup(raw) {
  function check(valid) {
    if (!valid) throw new Error('Invalid backup. Choose a Travel Logbook JSON backup.');
  }
  function fields(row, names) {
    check(row && typeof row === 'object' && !Array.isArray(row));
    const result = {};
    for (const key of names.split(' ')) {
      const v = row[key];
      if (v == null) continue;
      if (['destinations', 'companions', 'amenities'].includes(key)) {
        check(Array.isArray(v) && v.every(s => typeof s === 'string'));
      } else if (key === 'photoKey') {
        check(typeof v === 'string' && /^[a-z0-9+/]{43}=(\.-?\d{1,16})?$/i.test(v));
      } else if (['photo', 'cover'].includes(key)) {
        check(typeof v === 'string' && /^data:image\/(?:jpeg|png|webp);base64,[a-z0-9+/=]+$/i.test(v));
      } else if (['startDate','endDate','timestamp','departTime','arriveTime','checkIn','checkOut'].includes(key)) {
        check(typeof v === 'string' && /^\d{4}-\d\d-\d\d/.test(v) && Number.isFinite(Date.parse(v)));
      } else if (['cost','budget','lat','lng','rating','fromLat','fromLng','toLat','toLng'].includes(key)) {
        check(Number.isFinite(v));
        if (key === 'rating') check(Number.isInteger(v) && v >= 0 && v <= 5);
      } else if (key === 'reviewed') {
        check(typeof v === 'boolean');
      } else {
        check(typeof v === 'string');
      }
      result[key] = v;
    }
    check((result.lat == null) === (result.lng == null));
    return result;
  }
  let backup;
  try { backup = JSON.parse(raw); } catch { check(false); }
  check(backup?.format === 'travel-logbook-v1' && backup.bundle);
  const trip = fields(backup.trip, 'name startDate endDate destinations companions tripType currency budget cover');
  check(trip.name?.trim() && (!trip.currency || /^[A-Z]{3}$/.test(trip.currency)));
  if (backup.trip.plan != null) {
    const ids = new Set();
    check(Array.isArray(backup.trip.plan));
    trip.plan = backup.trip.plan.map(item => {
      const entry = fields(item, 'uid kind text day');
      check(/^[a-z0-9-]{1,64}$/i.test(entry.uid || '') && !ids.has(entry.uid));
      ids.add(entry.uid);
      check(['task','stop'].includes(entry.kind) && entry.text?.trim() && entry.text.length <= 180);
      check(typeof item.done === 'boolean' && typeof entry.day === 'string');
      if (entry.day) {
        check(entry.kind === 'stop' && /^\d{4}-\d{2}-\d{2}$/.test(entry.day) && Number.isFinite(Date.parse(entry.day)));
        check(new Date(entry.day).toISOString().slice(0,10) === entry.day);
      }
      return { ...entry, done:item.done };
    });
  }
  const schema = {
    activities: 'timestamp text lat lng photo photoKey category duration rating',
    legs: 'departTime arriveTime mode carrier number from to fromLat fromLng toLat toLng bookingRef fareClass note',
    rides: 'timestamp mode from to fromLat fromLng toLat toLng',
    stays: 'checkIn checkOut name roomType costMode phone lat lng amenities platform rating'
  };
  const bundle = {};
  for (const { group, time } of Object.values(ENTRY_TYPES)) {
    check(Array.isArray(backup.bundle[group]));
    bundle[group] = backup.bundle[group].map(row => {
      const entry = fields(row, schema[group] + ' cost source reviewed');
      check(entry[time]);
      return entry;
    });
  }
  return { trip, bundle };
}
