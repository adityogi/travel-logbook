// The storage-routing choke point: every path that could put trip data on
// the network funnels through here, and every function re-reads the trip's
// syncMode itself before touching fetch() — callers can't cause a leak by
// passing a stale flag. 'local' trips never reach this file's network calls
// at all; 'cloud' trips are encrypted (js/crypto.js) before they ever queue.

const SYNC_CONFIG_ID = 'device';

async function getSyncConfig() {
  return (await db.syncConfig.get(SYNC_CONFIG_ID)) || null;
}

async function saveSyncConfig(patch) {
  const existing = (await getSyncConfig()) || { id: SYNC_CONFIG_ID };
  await db.syncConfig.put({ ...existing, ...patch, id: SYNC_CONFIG_ID });
}

// Called once, the first time the user turns on Cloud Sync for any trip.
async function setupSyncPassphrase(passphrase) {
  const salt = generateSalt();
  const key = await deriveKey(passphrase, salt);
  const accountId = await deriveAccountId(passphrase);
  const canary = await encryptJson(key, { check: 'travel-logbook' });
  await saveSyncConfig({
    salt: bufToBase64(salt), accountId,
    canaryIv: canary.iv, canaryCiphertext: canary.ciphertext,
    workerUrl: (await getSyncConfig())?.workerUrl || ''
  });
  setSessionKey(key);
  return accountId;
}

// Called each new session (key only ever lives in memory) to unlock
// already-configured cloud sync. Throws a clear error on a wrong passphrase
// rather than a cryptic WebCrypto failure, by testing against a stored canary.
async function unlockSync(passphrase) {
  const config = await getSyncConfig();
  if (!config) throw new Error('Cloud Sync has not been set up on this device yet.');
  const salt = new Uint8Array(base64ToBuf(config.salt));
  const key = await deriveKey(passphrase, salt);
  try {
    const check = await decryptJson(key, { iv: config.canaryIv, ciphertext: config.canaryCiphertext });
    if (check.check !== 'travel-logbook') throw new Error('bad canary');
  } catch {
    throw new Error('Incorrect passphrase.');
  }
  setSessionKey(key);
  return true;
}

// Each upload replaces the full snapshot. Serialize encryption so an older,
// larger snapshot can't finish last and overwrite a more recent edit.
let saving = Promise.resolve();
function enqueueTripSync(tripId) {
  saving = saving.catch(() => {}).then(async () => {
    const trip = await db.trips.get(tripId);
    if (!trip || trip.syncMode !== 'cloud' || !hasSessionKey()) return;
    const bundle = await gatherTripBundle(tripId);
    const payload = await encryptJson(getSessionKey(), { trip, bundle });
    await db.transaction('rw', db.trips, db.syncQueue, async () => {
      if ((await db.trips.get(tripId))?.syncMode !== 'cloud') return;
      await db.syncQueue.where('tripId').equals(tripId).delete();
      await db.syncQueue.add({ tripId, action: 'upsert', status: 'pending', queuedAt: new Date().toISOString(), ...payload });
    });
    flushSyncQueue();
  });
  return saving;
}

// Called inside the same transaction as the privacy change or trip deletion.
async function enqueueRemoteDelete(tripId) {
  await db.syncQueue.where('tripId').equals(tripId).delete();
  await db.syncQueue.add({ tripId, action: 'delete', status: 'pending', queuedAt: new Date().toISOString() });
}

let sending = Promise.resolve();
function flushSyncQueue() {
  sending = sending.catch(() => {}).then(sendPending);
  return sending;
}

async function sendPending() {
  if (!navigator.onLine) return;
  const config = await getSyncConfig();
  if (!config?.workerUrl || !config.accountId) return;

  const ids = await db.syncQueue.where('status').equals('pending').primaryKeys();
  for (const id of ids) {
    const item = await db.syncQueue.get(id);
    if (!item) continue;
    const trip = await db.trips.get(item.tripId);
    if (item.action === 'upsert' && trip?.syncMode !== 'cloud') {
      await db.syncQueue.delete(id);
      continue;
    }
    try {
      const url = `${config.workerUrl.replace(/\/$/, '')}/trips/${config.accountId}/${item.tripId}`;
      const res = await fetch(url, {
        method: item.action === 'delete' ? 'DELETE' : 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: item.action === 'delete' ? undefined : JSON.stringify({ iv: item.iv, ciphertext: item.ciphertext })
      });
      // A failed request stays pending for the next online event or restart.
      if (res.ok || (item.action === 'delete' && res.status === 404)) await db.syncQueue.delete(id);
    } catch {
      // The connection may have dropped during the request.
    }
  }
}

window.addEventListener('online', flushSyncQueue);

// A destructive action must wait for the endpoint, unlike background sync.
// Serialize with in-flight uploads and keep the local trip on failure.
function deleteSyncedCopy(id) {
  sending = sending.catch(() => {}).then(async () => {
    const config = await getSyncConfig();
    if (!navigator.onLine || !config?.workerUrl || !config.accountId) {
      throw Error('Connect to your sync endpoint to remove this backup.');
    }
    const url = config.workerUrl.replace(/\/$/, '') + '/trips/' + config.accountId + '/' + id;
    const response = await fetch(url, {method:'DELETE', signal:AbortSignal.timeout(20000)});
    if (!response.ok && response.status !== 404) throw Error('Cloud deletion failed.');
  });
  return sending;
}
