// Local-only data store. Everything here lives in IndexedDB on this device.
// No network call is ever made from this file — offline is the only mode.
const db = new Dexie('travel_logbook');

db.version(1).stores({
  trips: '++id, name, startDate, endDate',
  entries: '++id, tripId, timestamp'
});

// v2 adds the guided-questionnaire entry types (transit legs, local transport,
// stays) alongside the original free-form activity entries, plus richer
// trip-level metadata (destinations, companions, type, currency).
db.version(2).stores({
  trips: '++id, name, startDate, endDate',
  entries: '++id, tripId, timestamp',
  transitLegs: '++id, tripId, departTime',
  localTransport: '++id, tripId, timestamp',
  stays: '++id, tripId, checkIn'
});

// v3 adds the privacy toggle: a trip is 'local' (default — never touches the
// network) or 'cloud' (mirrored to the sync backend as an encrypted blob the
// server cannot read). syncQueue holds outbound encrypted blobs so a sync
// while offline queues instead of failing; syncConfig is a single-row table
// holding the local device's non-secret sync setup (salt, worker URL,
// account bucket id — never the passphrase or derived key, which live only
// in memory for the session).
db.version(3).stores({
  trips: '++id, name, startDate, endDate',
  entries: '++id, tripId, timestamp',
  transitLegs: '++id, tripId, departTime',
  localTransport: '++id, tripId, timestamp',
  stays: '++id, tripId, checkIn',
  syncQueue: '++id, tripId, status, queuedAt',
  syncConfig: 'id'
});

// syncQueue fields:
// { id, tripId, status: 'pending'|'done'|'failed', queuedAt, iv, ciphertext }

// syncConfig is a single row with id 'device':
// { id: 'device', salt, workerUrl, accountId }
// salt/accountId are not secret (see the privacy matrix); workerUrl points
// at the user's own sync endpoint if they've set one up.

// trips fields:
// { id, name, startDate, endDate, destinations: [], companions: [], tripType,
//   currency, syncMode: 'local' | 'cloud' }  // absent/undefined == 'local'

// entries (activities) fields:
// { id, tripId, timestamp, text, lat, lng, photo, category, cost, duration, rating }

// transitLegs fields:
// { id, tripId, mode, carrier, number, from, to, departTime, arriveTime,
//   bookingRef, fareClass, cost, note }

// localTransport fields:
// { id, tripId, timestamp, mode, cost, fromLat, fromLng, toLat, toLng }

// stays fields:
// { id, tripId, name, checkIn, checkOut, roomType, cost, costMode,
//   phone, lat, lng, amenities: [], platform, rating }

// Keep picker grants out of portable journals. Each explicit backup is a
// separate file, never an implicit overwrite of a previous good copy.
db.version(4).stores({ backups:'++id, tripId' });

// Permission handles and the list of already-seen files stay on this device.
db.version(5).stores({
  albumLinks: 'tripId, tree',
  entries: '++id, tripId, timestamp, [tripId+photoKey]'
});
