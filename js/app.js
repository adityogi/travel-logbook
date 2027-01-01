let current = null;
let journals = [];
let revision = 0;
let tripDraft;
let toastTimer;

function notify(message) {
  const toast = $('#toast');
  (document.querySelector('dialog[open]') || document.body).append(toast);
  toast.textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.textContent = ''; }, 4000);
}

function ask(title, message, action, requiredName = null) {
  const dialog = $('#confirmDialog');
  $('#confirmDialogTitle').textContent = title;
  $('#confirmText').textContent = message;
  const ok = $('#confirmOk');
  const input = $('#confirmName');
  ok.textContent = action;
  $('#confirmNameLabel').hidden = requiredName === null;
  $('#confirmNameTarget').textContent = requiredName;
  input.value = '';
  const matches = () => requiredName === null || (input.value !== '' && input.value === requiredName);
  input.oninput = () => { ok.disabled = !matches(); };
  input.oninput();
  dialog.returnValue = '';
  dialog.showModal();
  if (requiredName !== null) input.focus();
  return new Promise(resolve => dialog.addEventListener('close', () => {
    resolve(dialog.returnValue === 'ok' && matches());
    input.value = '';
  }, { once: true }));
}

async function gatherTripBundle(tripId) {
  const groups = await Promise.all(Object.values(ENTRY_TYPES).map(async ({ table, group, time }) =>
    [group, await db[table].where('tripId').equals(tripId).sortBy(time)]
  ));
  return Object.fromEntries(groups);
}

// The library only needs one image per trip. Walk entries with a cursor so
// browsing past trips doesn't keep every full-sized photo in memory.
async function tripSummary(trip) {
  const bundle = {};
  const years = [];
  let cover = trip.cover;
  for (const { table, group } of Object.values(ENTRY_TYPES)) {
    const rows = [];
    await db[table].where('tripId').equals(trip.id).each(row => {
      if (!cover && row.photo) cover = row.photo;
      years.push(travelYear(row.checkIn || localTime(row.timestamp || row.departTime)));
      rows.push({ cost: row.cost, costMode: row.costMode, checkIn: row.checkIn, checkOut: row.checkOut });
    });
    bundle[group] = rows;
  }
  if (trip.destinations?.length) years.push(travelYear(trip.startDate));
  return { trip: { ...trip, cover }, bundle, years };
}

async function refresh() {
  disposePlaces();
  const version = ++revision;
  const recapYear = location.hash.match(/^#recap\/(\d{4})$/)?.[1];
  const wrappedYear = location.hash.match(/^#wrapped\/(\d{4})$/)?.[1];
  const stats = location.hash === '#stats' || !!recapYear || !!wrappedYear;
  disposeMap();
  if (stats) loadAtlas().catch(() => {});
  const [, key, section] = location.hash.split('/');
  const detail = location.hash.startsWith('#trip/');
  const sample = detail && SAMPLES.find(s => s.id === key);
  const trips = detail ? await db.trips.where('id').equals(Number(key) || -1).toArray()
    : await db.trips.orderBy('id').reverse().toArray();
  const loaded = await Promise.all(trips.map(async trip => {
    if (stats) return statsJournal(trip);
    if (!detail && !['#photos','#places'].includes(location.hash)) return tripSummary(trip);
    return { trip, bundle: await gatherTripBundle(trip.id) };
  }));
  if (version !== revision) return;
  journals = loaded;
  current = sample ? sampleJournal(sample) : detail ? loaded[0] : null;
  if (detail && !current) {
    location.replace('#trips');
    return;
  }

  const route = detail ? section : location.hash.slice(1);
  const page = route === 'places' ? 'photos' : detail && section === 'plan' ? 'plan' : stats ? 'stats' : ['photos', 'expenses'].includes(route) ? route : detail ? 'timeline' : 'trips';
  const collection = page === 'photos' || page === 'expenses';
  document.title = (current ? current.trip.name + ' · ' : '') + 'Travel Logbook';
  $$('nav a').forEach(a => {
    if (a.hash === '#' + (detail ? 'trips' : page)) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  show('#tripPanel', page === 'trips');
  show('#entrySection', detail);
  show('#collection', collection);
  show('#collectionHead', !detail);
  show('#stats', stats);
  if (stats) openStats(journals, recapYear, wrappedYear);
  if (page === 'trips') renderHome(journals);
  else $('#tripList').replaceChildren();
  if (location.hash === '#install') {
    history.replaceState(null, '', location.pathname + location.search);
    showInstallGuide();
  }
  if (current) renderTrip(current, page);
  if (page !== 'timeline') {
    $('#entryTimeline').replaceChildren();
    $('#tagRail').replaceChildren();
  }
  if (collection) {
    $('#collectionHead h1').textContent = page === 'photos' ? 'Photos' : 'Expenses';
    const filter = $('#tripFilter');
    filter.replaceChildren(new Option('All trips', ''), ...journals.map(({ trip }) => new Option(trip.name, trip.id)));
    show('#tripFilter', journals.length > 1);
    renderCollection(current ? [current] : journals, page);
  } else $('#collectionBody').replaceChildren();
}

function navigate() {
  $$('dialog[open]').forEach(dialog => dialog.close());
  $('#tripSearch').value = $('#entrySearch').value = $('#entryFilter').value = '';
  window.scrollTo(0, 0);
  refresh();
}

function syncAfterSave(id) {
  enqueueTripSync(id).catch(() => notify('Saved locally. Could not queue the encrypted backup.'));
}

async function openTripEditor(journal = null) {
  const trip = journal?.trip || {};
  const config = await getSyncConfig();
  $('#tripDetailsForm').reset();
  tripDraft = { trip, cover: trip.cover, config };
  $('#tripEditorTitle').textContent = journal ? 'Edit trip' : 'New trip';
  $('#saveTrip').textContent = journal ? 'Save changes' : 'Create trip';
  show('#deleteTrip', journal);
  $('#tripNameInput').value = trip.name || '';
  $('#tripStartDate').value = journal ? trip.startDate?.slice(0, 10) || '' : localTime(Date.now()).slice(0, 10);
  $('#tripEndDate').value = trip.endDate?.slice(0, 10) || '';
  $('#tripBudget').value = trip.budget ?? '';
  $('#tripCurrency').value = trip.currency || 'USD';
  $('#moreDetails').open = $('#privacy').open = false;
  previewImage('cover', trip.cover);
  tripDraft.destinations = tagInput($('#tripDestinations'), { recentField: 'destination', initial: trip.destinations });
  suggestPlaces($('#tripDestinations input'));
  tripDraft.companions = tagInput($('#tripCompanions'), { recentField: 'companion', initial: trip.companions });
  tripDraft.type = segmented($('#tripTypeSeg'), TRIP_TYPES, trip.tripType || 'vacation');
  tripDraft.mode = segmented($('#tripSyncSeg'), [
    { value: 'local', label: 'Local only' }, { value: 'cloud', label: 'Cloud sync' }
  ], trip.syncMode || 'local', updatePrivacy);
  updatePrivacy();
  $('#tripEditor').showModal();
}

function updatePrivacy() {
  const cloud = tripDraft.mode.get() === 'cloud';
  const config = tripDraft.config;
  const setup = cloud && config?.workerUrl && !hasSessionKey();
  $('#privacyTitle').textContent = cloud ? 'Privacy · Cloud sync' : 'Privacy · Local only';
  show('#syncPassphraseSetup', setup && !config.salt);
  show('#syncUnlockPrompt', setup && config.salt);
  $('#syncStatus').textContent = cloud
    ? !config?.workerUrl ? 'Add a cloud endpoint in Settings first.'
      : setup && config.salt ? 'Enter your passphrase to unlock backups for this session.'
      : 'Encrypted backups will be sent to your configured endpoint.'
    : tripDraft.trip.syncMode === 'cloud' ? 'Saving will queue the cloud copy for deletion.' : 'This trip stays on this device.';
}

async function saveTrip(event) {
  event.preventDefault();
  const draft = tripDraft;
  const name = $('#tripNameInput').value.trim();
  if (!name) return notify('Enter a trip name.');
  const start = $('#tripStartDate').value;
  const end = $('#tripEndDate').value;
  if (start && end && end < start) return notify('End date must be on or after the start date.');
  if (draft.loading) return notify('Wait for the cover photo to finish loading.');
  const details = {
    name, cover: draft.cover || null, tripType: draft.type.get(),
    currency: $('#tripCurrency').value, budget: $('#tripBudget').valueAsNumber || null,
    destinations: draft.destinations.get(), companions: draft.companions.get(),
    startDate: start ? new Date(start).toISOString() : null,
    endDate: end ? new Date(end).toISOString() : null
  };
  const mode = draft.mode.get();
  $('#saveTrip').disabled = true;
  try {
    if (mode === 'cloud') {
      $('#privacy').open = true;
      if (!draft.config?.workerUrl) return notify('Add a cloud endpoint in Settings first.');
      if (!hasSessionKey()) {
        if (draft.config.salt) await unlockSync($('#syncUnlockInput').value);
        else {
          const passphrase = $('#syncPassphraseInput').value;
          if (passphrase.length < 8) return notify('Use at least 8 characters for your passphrase.');
          if (passphrase !== $('#syncPassphraseConfirm').value) return notify('The passphrases do not match.');
          await setupSyncPassphrase(passphrase);
        }
      }
    }
    if (draft.trip.syncMode === 'cloud' && mode === 'local' &&
        !await ask('Stop encrypted sync?', 'This queues deletion of the encrypted server copy. Local entries and Drive files stay in place.', 'Stop and delete')) return;
    if (draft !== tripDraft || !$('#tripEditor').open) return;
    const id = await db.transaction('rw', db.trips, db.syncQueue, async () => {
      const data = { ...details, syncMode: mode };
      if (!draft.trip.id) return db.trips.add(data);
      if (!await db.trips.update(draft.trip.id, data)) throw new Error('This trip no longer exists.');
      if (draft.trip.syncMode === 'cloud' && mode === 'local') await enqueueRemoteDelete(draft.trip.id);
      return draft.trip.id;
    });
    if (mode === 'cloud') syncAfterSave(id);
    else if (draft.trip.syncMode === 'cloud') flushSyncQueue();
    details.destinations.forEach(place => recentAdd('destination', place));
    details.companions.forEach(person => recentAdd('companion', person));
    $('#tripEditor').close();
    if (draft.trip.id) await refresh();
    else location.hash = `trip/${id}`;
    notify('Trip saved');
  } catch (error) {
    notify(error.message);
  } finally {
    $('#saveTrip').disabled = false;
  }
}

const entryTables = Object.values(ENTRY_TYPES).map(({ table }) => db[table]);

// Reuse the import transaction for sample edits. Cancelling an editor never
// creates a trip and a failed insert cannot leave a partial album behind.
async function restoreJournal({ trip, bundle }, extra, suffix = '') {
  const id = await db.transaction('rw', [db.trips, ...entryTables], async () => {
    const tripId = await db.trips.add({ ...trip, syncMode: 'local' });
    for (const { table, group } of Object.values(ENTRY_TYPES)) {
      await db[table].bulkAdd(bundle[group].map(row => ({ ...row, tripId })));
    }
    if (extra) await extra(tripId);
    return tripId;
  });
  location.hash = `trip/${id}${suffix}`;
  notify('Saved as a new local trip');
}

async function copySample(extra, suffix = '') {
  const { trip: { id, sample, ...trip }, bundle } = structuredClone(current);
  const response = await fetch(trip.cover);
  if (!response.ok) throw Error('Sample image unavailable');
  trip.cover = await compressImageToDataUrl(await response.blob());
  bundle.activities = bundle.activities.map(a => a.photo ? { ...a, photo: trip.cover } : a);
  if (current?.trip.id === id) await restoreJournal({ trip, bundle }, extra, suffix);
}

async function importBackup(event) {
  const file = event.target.files[0];
  if (!file) return;
  event.target.value = '';
  try {
    const backup = readBackup(await file.text());
    if ($('#importDialog').open || $('#settingsPanel').open) await restoreJournal(backup);
  } catch (error) {
    notify(error.message);
  }
}

function download(format) {
  const { trip, bundle } = current;
  const types = { csv: 'text/csv;charset=utf-8', html: 'text/html', json: 'application/json' };
  // The UTF-8 BOM helps Excel recognize non-ASCII place names.
  const content = format === 'csv' ? '\uFEFF' + buildTripCsv(trip, bundle)
    : format === 'html' ? buildShareableHtml(trip, bundle)
    : JSON.stringify({ format: 'travel-logbook-v1', trip, bundle });
  const blob = new Blob([content], { type: types[format] });
  const suffix = format === 'json' ? 'logbook.json' : format;
  saveFile(blob, trip.name.replace(/\s+/g, '_') + '.' + suffix);
}

async function openSettings() {
  $('#clearSettings').hidden = !localStorage.getItem('gh_publish_config');
  $('#syncWorkerUrl').value = (await getSyncConfig())?.workerUrl || '';
  $('#settingsPanel').showModal();
}

function setLayout(layout) {
  $('#tripList').classList.toggle('list', layout === 'list');
  $$('[data-view]').forEach(btn => btn.setAttribute('aria-pressed', btn.dataset.view === layout));
}

// Some phone keyboards shrink only the visual viewport. Keep the open
// sheet inside it without moving the page or interfering with pinch zoom.
function fitEditorsToKeyboard() {
  const viewport = window.visualViewport;
  if (!viewport) return;
  function fit() {
    const root = document.documentElement;
    if (viewport.scale !== 1 || window.innerHeight - viewport.height < 80) {
      root.style.removeProperty('--keyboard-inset');
      root.style.removeProperty('--visible-height');
      return;
    }
    const bottom = Math.max(0, window.innerHeight - viewport.offsetTop - viewport.height);
    root.style.setProperty('--keyboard-inset', bottom + 'px');
    root.style.setProperty('--visible-height', viewport.height + 'px');
  }
  viewport.addEventListener('resize', fit);
  viewport.addEventListener('scroll', fit);
}

async function init() {
  fitEditorsToKeyboard();
  if (!nativeApp && 'serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => notify('Offline app installation failed. Reload when online to retry.'));
  function connection() {
    $('#storageStatus').textContent = navigator.onLine ? 'Saved locally' : 'Offline';
    $('#storageStatus').classList.toggle('offline', !navigator.onLine);
  }
  connection();
  window.addEventListener('online', connection);
  window.addEventListener('offline', connection);
  window.addEventListener('hashchange', navigate);
  // A second tap on the active tab should work even deep in a timeline.
  $$('nav a').forEach(link => link.addEventListener('click', () => {
    if (link.hash === location.hash) window.scrollTo(0, 0);
  }));
  $$('[data-close]').forEach(btn => btn.onclick = () => btn.closest('dialog').close());
  $$('[data-file]').forEach(btn => btn.onclick = () => $('#' + btn.dataset.file).click());
  $$('dialog').forEach(dialog => dialog.addEventListener('close', () => {
    dialog.querySelectorAll('input[type=password]').forEach(input => input.value = '');
    if (dialog.contains($('#toast'))) document.body.append($('#toast'));
    dialog.querySelectorAll('input[type=file]').forEach(input => input.value = '');
    if (dialog.id === 'tripEditor') tripDraft = null;
  }));
  $$('input[placeholder]:not([aria-label])').forEach(input => {
    if (!input.labels.length) input.setAttribute('aria-label', input.placeholder);
  });
  $('#tripCurrency').replaceChildren(...CURRENCIES.map(c => new Option(`${c.symbol} ${c.code}`, c.code)));
  setLayout(lastValueGet('layout') || 'grid');
  $$('[data-view]').forEach(btn => btn.onclick = () => {
    setLayout(btn.dataset.view);
    lastValueSet('layout', btn.dataset.view);
  });
  $('#tripFilter').onchange = e => renderCollection(journals.filter(j => !e.target.value || j.trip.id === Number(e.target.value)), location.hash === '#places' ? 'photos' : location.hash.slice(1));
  $('#newTrip').onclick = () => openTripEditor();
  $('#tripDetailsToggle').onclick = () => openTripEditor(current);
  $('#tripDetailsForm').onsubmit = saveTrip;
  $('#removeTrip').onclick = $('#deleteTrip').onclick = () => openDeletion(current.trip.id);
  $('#copyTrip').onclick = async event => {
    const button = event.currentTarget;
    button.disabled = true;
    try { await copySample(); }
    catch { notify('Could not copy this sample. Check available storage and try again.'); }
    finally { button.disabled = false; }
  };
  $('#coverInput').onchange = e => chooseImage(e, tripDraft, 'cover');
  $('#clearCover').onclick = () => clearImage(tripDraft, 'cover');
  $('#importTrip').onclick = () => $('#importDialog').showModal();
  $('#backupInput').onchange = importBackup;
  $('#shareBtn').onclick = () => {
    $('#publishStatus').textContent = '';
    describeBackup(current.trip.id);
    $('#shareDialog').showModal();
  };
  $('#publishBtn').onclick = () => download('html');
  $('#publishCsvBtn').onclick = () => download('csv');
  $('#backupBtn').onclick = () => download('json');
  wireStorage();
  $('#settingsToggle').onclick = openSettings;
  $('#clearSettings').onclick = () => {
    localStorage.removeItem('gh_publish_config');
    $('#clearSettings').hidden = true;
    notify('GitHub credentials cleared');
  };
  $('#syncConfigForm').onsubmit = async e => {
    e.preventDefault();
    const workerUrl = $('#syncWorkerUrl').value.trim();
    if (workerUrl && !/^https?:\/\//i.test(workerUrl)) return notify('Enter an HTTP or HTTPS URL.');
    await saveSyncConfig({ workerUrl });
    notify('Endpoint saved');
    flushSyncQueue();
  };
  wireEntries();
  for (const mode of JOURNEY_MODES) $('#statsMode').add(new Option(mode.value === 'flight' ? 'Flights only' : mode.label, mode.value));
  for (const id of ['localFrom', 'localTo']) suggestPlaces($('#' + id), recentGet('place'));
  suggestPlaces($('#transitFrom'), recentGet('place'));
  suggestPlaces($('#transitTo'), recentGet('place'));
  await refresh();
  if (new URLSearchParams(location.search).get('action') === 'new-trip') {
    history.replaceState(null, '', location.pathname);
    openTripEditor();
  }
  wireLinkedAlbums();
  flushSyncQueue();
}

document.addEventListener('DOMContentLoaded', () => init().catch(error => notify(error.message)));
