const TRIP_TYPES = [
  { value: 'vacation', label: 'Vacation' }, { value: 'business', label: 'Business' },
  { value: 'family', label: 'Family' }, { value: 'adventure', label: 'Adventure' },
  { value: 'pilgrimage', label: 'Pilgrimage' }, { value: 'other', label: 'Other' }
];
const ACTIVITY_CATEGORIES = [
  { value: 'visit', label: 'Visit' },
  { value: 'food', label: 'Food' }, { value: 'sightseeing', label: 'Sightseeing' },
  { value: 'adventure', label: 'Adventure' }, { value: 'shopping', label: 'Shopping' },
  { value: 'culture', label: 'Culture' }, { value: 'nature', label: 'Nature' },
  { value: 'rest', label: 'Rest' }
];
const DURATIONS = [
  { value: '15m', label: '15m' }, { value: '30m', label: '30m' }, { value: '1h', label: '1h' },
  { value: '2h', label: '2h' }, { value: 'half', label: 'Half-day' }, { value: 'full', label: 'Full-day' }
];
const TRANSIT_MODES = [
  { value: 'flight', label: 'Flight', icon: 'plane' },
  { value: 'car', label: 'Car', icon: 'car' },
  { value: 'scooter', label: 'Scooter', icon: 'scooter' },
  { value: 'motorbike', label: 'Motorbike', icon: 'bike' },
  { value: 'bike', label: 'Bicycle', icon: 'bike' },
  { value: 'train', label: 'Train', icon: 'rail' },
  { value: 'bus', label: 'Bus', icon: 'bus' },
  { value: 'ship', label: 'Ship', icon: 'ship' },
  { value: 'ferry', label: 'Ferry', icon: 'ship' },
  { value: 'walk', label: 'Walking', icon: 'walk' },
  { value: 'unknown', label: 'Unspecified', icon: 'map-pin' }
];
const FARE_CLASSES = [
  { value: 'economy', label: 'Economy' }, { value: 'premium', label: 'Premium' },
  { value: 'business', label: 'Business' }, { value: 'first', label: 'First' }
];
const LOCAL_MODES = [
  { value: 'taxi', label: 'Taxi' }, { value: 'metro', label: 'Metro' },
  { value: 'bus', label: 'Bus' }, { value: 'auto', label: 'Auto' },
  { value: 'rental', label: 'Rental' },
  ...TRANSIT_MODES.filter(m => ['car','scooter','motorbike','bike','walk'].includes(m.value))
];
const JOURNEY_MODES = [...TRANSIT_MODES, ...LOCAL_MODES.filter(m => !TRANSIT_MODES.some(t => t.value === m.value))];
function transport(value) {
  return JOURNEY_MODES.find(m => m.value === value) || { label: 'Unspecified', icon: 'map-pin' };
}
const ROOM_TYPES = [
  { value: 'private', label: 'Private room' }, { value: 'entire', label: 'Entire place' },
  { value: 'dorm', label: 'Shared dorm' }, { value: 'suite', label: 'Suite' }
];
const COST_MODES = [{ value: 'total', label: 'Total' }, { value: 'perNight', label: 'Per night' }];
const AMENITIES = ['WiFi', 'Breakfast', 'Pool', 'A/C', 'Kitchen', 'Parking'];
const PLATFORMS = [
  { value: 'airbnb', label: 'Airbnb' }, { value: 'booking', label: 'Booking.com' },
  { value: 'direct', label: 'Direct' }, { value: 'agent', label: 'Agent' }, { value: 'other', label: 'Other' }
];

function compressImageToDataUrl(file, maxDim = 1280, quality = 0.7) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const reader = new FileReader();
    reader.onload = () => { img.src = reader.result; };
    reader.onerror = reject;
    img.onload = () => {
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        const scale = maxDim / Math.max(width, height);
        width = Math.round(width * scale);
        height = Math.round(height * scale);
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      canvas.getContext('2d').drawImage(img, 0, 0, width, height);
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    img.onerror = reject;
    reader.readAsDataURL(file);
  });
}

const panels = { activity: '#entryForm', transit: '#transitForm', local: '#localForm', stay: '#stayForm', autofill: '#autofillPanel' };
let entryDraft;

function previewImage(field, value) {
  const image = $('#' + field + 'Preview');
  image.classList.toggle('hidden', !value);
  if (value) image.src = value;
  else image.removeAttribute('src');
  show(field === 'photo' ? '#clearPhoto' : '#clearCover', value);
}

function clearImage(draft, field) {
  draft[field] = null;
  if (field === 'photo' && draft.gpsFromPhoto) {
    draft.gps = null;
    renderLocation('gps');
  }
  draft.loading = null;
  previewImage(field, null);
}

async function chooseImage(event, draft, field) {
  const file = event.target.files[0];
  if (!file) return;
  event.target.value = '';
  draft.loading = file;
  try {
    const result = await compressImageToDataUrl(file);
    const meta = field === 'photo' ? await parsePhotoMetadata(file) : null;
    if (draft.loading !== file || (field === 'photo' ? entryDraft : tripDraft) !== draft) return;
    if (!draft.item && meta?.timestamp && Number.isFinite(+meta.timestamp)) $('#activityTime').value = localTime(meta.timestamp);
    if (field === 'photo' && draft.gpsFromPhoto && !validCoords(meta)) {
      draft.gps = null;
      renderLocation('gps');
    }
    if (validCoords(meta) && (!draft.gps || draft.gpsFromPhoto)) {
      draft.gps = {lat:meta.lat, lng:meta.lng};
      draft.gpsFromPhoto = true;
      renderLocation('gps');
    }
    if (event.target.id === 'capturePhoto') {
      if (!draft.item && !meta?.timestamp) $('#activityTime').value = localTime(Date.now());
      if (!draft.gps && $('#tagNewPhoto').checked) locate('gps');
    }
    draft[field] = result;
    previewImage(field, result);
  } catch {
    notify('Could not read that photo. Try a JPEG or PNG.');
  } finally {
    if (draft.loading === file) draft.loading = null;
  }
}

function renderLocation(field) {
  const value = entryDraft[field];
  const status = $(field === 'gps' ? '#gpsStatus' : '#stayGpsStatus');
  status.replaceChildren();
  if (!value) return;
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.textContent = 'Remove location';
  remove.onclick = () => {
    entryDraft[field] = null;
    renderLocation(field);
  };
  status.append(`${value.lat.toFixed(4)}, ${value.lng.toFixed(4)} `, remove);
}

function locate(field) {
  if (!nativeApp && !navigator.geolocation) return notify('Location is unavailable on this device.');
  const draft = entryDraft;
  const button = $(field === 'gps' ? '#gpsBtn' : '#stayGpsBtn');
  button.disabled = true;
  button.textContent = 'Locating…';
  const finish = coords => {
    if (draft !== entryDraft) return;
    button.disabled = false;
    button.innerHTML = icon('map-pin') + ' Location';
    if (coords) {
      if (field === 'gps') draft.gpsFromPhoto = false;
      draft[field] = { lat: coords.latitude, lng: coords.longitude };
      renderLocation(field);
    } else if ($('#entryEditor').open) notify('Location unavailable. Check your browser permissions.');
  };
  const options = { enableHighAccuracy: true, timeout: 15000 };
  if (nativeApp) nativeApp.Plugins.Geolocation.getCurrentPosition(options).then(pos => finish(pos.coords), () => finish());
  else navigator.geolocation.getCurrentPosition(pos => finish(pos.coords), () => finish(), options);
}

function showTab(type) {
  $$('#entryTabs button').forEach(btn => btn.setAttribute('aria-pressed', btn.dataset.tab === type));
  for (const [key, selector] of Object.entries(panels)) show(selector, type === key);
}

function openEntry(item, day) {
  const { trip, bundle } = current;
  $('#albumOptions').open = false;
  $('#albumNameField').hidden = true;
  $('#missingDateField').hidden = true;
  $('#imageQuality').value = 'compact';
  const { data = {}, type = 'activity' } = item || {};
  entryDraft = { tripId: trip.id, item, photo: data.photo };
  const draft = entryDraft;
  $('#entryEditorTitle').textContent = item ? item.draft ? 'Review entry' : 'Edit entry' : 'Add entry';
  show('#entryTabs', !item);
  for (const [key, selector] of Object.entries(panels)) {
    if (key === 'autofill') continue;
    const form = $(selector);
    form.reset();
    const submit = form.querySelector('[type=submit]');
    submit.dataset.original ||= submit.textContent;
    submit.textContent = item ? 'Save changes' : submit.dataset.original;
    const input = $('#' + key + 'Cost');
    input.placeholder = `${trip.currency || 'USD'} 0.00`;
    input.setAttribute('aria-label', `Cost in ${trip.currency || 'USD'}`);
  }
  $('#' + type + 'Cost').value = data.cost ?? '';
  for (const [id, options, value] of [
    ['activityCategory', ACTIVITY_CATEGORIES, item ? data.category : 'visit'],
    ['activityDuration', DURATIONS, data.duration],
    ['transitMode', TRANSIT_MODES, data.mode || (item ? 'unknown' : 'flight')],
    ['transitClass', FARE_CLASSES, data.fareClass || 'economy'],
    ['localMode', LOCAL_MODES, data.mode || 'taxi'],
    ['stayRoomType', ROOM_TYPES, data.roomType || 'private'],
    ['stayCostMode', COST_MODES, data.costMode || 'total'],
    ['stayPlatform', PLATFORMS, data.platform]
  ]) draft[id] = segmented($('#' + id), options, value);
  draft.stayAmenities = chipGroup($('#stayAmenities'), AMENITIES, data.amenities);
  draft.stayRating = starRating($('#stayRating'), data.rating);
  draft.activityRating = starRating($('#activityRating'), data.rating);
  $('#manualPlace').open = false;
  $('#entryText').value = data.text || '';
  $('#activityTime').value = $('#localTime').value = localTime(data.timestamp || Date.now());
  previewImage('photo', data.photo);
  if (data.lat != null) draft[type === 'stay' ? 'stayGps' : 'gps'] = { lat: data.lat, lng: data.lng };
  for (const button of $$('#gpsBtn, #stayGpsBtn')) {
    button.disabled = false;
    button.innerHTML = icon('map-pin') + ' Location';
  }
  renderLocation('gps');
  renderLocation('stayGps');
  for (const [selector, field] of [['#transitCarrierList','carrier'], ['#transitPlaceList','place'], ['#stayNameList','stayName']]) {
    $(selector).replaceChildren(...recentGet(field).map(v => new Option(v, v)));
  }
  $('#transitFrom').value = item ? data.from || '' : bundle.legs.at(-1)?.to || '';
  $('#transitTo').value = data.to || '';
  $('#transitCarrier').value = data.carrier || '';
  $('#transitNumber').value = data.number || '';
  $('#transitBookingRef').value = data.bookingRef || '';
  $('#transitNote').value = data.note || '';
  $('#transitDepart').value = data.departTime ? localTime(data.departTime) : '';
  $('#transitArrive').value = data.arriveTime ? localTime(data.arriveTime) : '';
  $('#localFrom').value = data.from || '';
  $('#localTo').value = data.to || '';
  if (!item) $('#localCost').value = lastValueGet(`localCost_${trip.id}`) || '';
  $('#stayName').value = data.name || '';
  $('#stayPhone').value = data.phone || '';
  $('#stayCheckIn').value = data.checkIn?.slice(0, 10) || '';
  $('#stayCheckOut').value = data.checkOut?.slice(0, 10) || '';
  $('#autofillStatus').textContent = $('#autofillPreview').textContent = '';
  show('#autofillImportBtn', false);
  show('#importDates', false);
  function fareFields(mode) {
    show('#fareFields', ['flight', 'train', 'bus', 'ship', 'ferry'].includes(mode));
  }
  fareFields(draft.transitMode.get());
  $('#transitMode').onclick = () => fareFields(draft.transitMode.get());
  if (!item && !day && trip.startDate) {
    const today = localTime(Date.now()).slice(0,10);
    if (today < trip.startDate.slice(0,10) || today > trip.endDate?.slice(0,10)) day = trip.startDate.slice(0,10);
  }
  if (day) {
    $('#activityTime').value = $('#localTime').value = $('#transitDepart').value = day + 'T12:00';
    $('#stayCheckIn').value = day;
  }
  showTab(type);
  $('#entryEditor').showModal();
  $('#entryEditor').scrollTop = 0;
}

function keepEndpoints(old, from, to) {
  const same = old && from === old.from && to === old.to;
  return Object.fromEntries(['fromLat','fromLng','toLat','toLng'].map(k => [k, same ? old[k] : undefined]));
}

function readEntry(type, draft) {
  const old = draft.item?.data;
  const value = id => $('#' + id).value.trim();
  const time = (id, original) => {
    const input = value(id);
    if (!input) return null;
    // datetime-local shows minutes. Preserve the original seconds and zone
    // when saving an unchanged timestamp, including on imported entries.
    return original && localTime(original) === input ? original : new Date(input).toISOString();
  };
  const cost = value(type + 'Cost') ? Number(value(type + 'Cost')) : null;
  const { lat = null, lng = null } = (type === 'stay' ? draft.stayGps : draft.gps) || {};
  switch (type) {
    case 'activity': {
      const text = value('entryText');
      if (!text && !draft.photo && cost == null && lat == null) throw new Error('Add a note, photo, location or cost.');
      return {
        text, timestamp: time('activityTime', old?.timestamp), lat, lng, photo: draft.photo || null, cost,
        category: draft.activityCategory.get(), duration: draft.activityDuration.get(), rating: draft.activityRating.get()
      };
    }
    case 'transit': {
      const departTime = time('transitDepart', old?.departTime);
      const arriveTime = time('transitArrive', old?.arriveTime);
      if (!value('transitFrom') || !value('transitTo')) throw new Error('Enter both departure and arrival points.');
      if (arriveTime && Date.parse(arriveTime) < Date.parse(departTime)) throw new Error('Arrival must follow departure.');
      return {
        ...keepEndpoints(old, value('transitFrom'), value('transitTo')),
        mode: draft.transitMode.get(), carrier: value('transitCarrier'), number: value('transitNumber'),
        from: value('transitFrom'), to: value('transitTo'), departTime, arriveTime, cost,
        bookingRef: value('transitBookingRef'), fareClass: $('#fareFields').classList.contains('hidden') ? null : draft.transitClass.get(), note: value('transitNote')
      };
    }
    case 'local':
      if (!!value('localFrom') !== !!value('localTo')) throw new Error('Enter both route endpoints or leave both blank.');
      return { ...keepEndpoints(old, value('localFrom'), value('localTo')),
        timestamp: time('localTime', old?.timestamp), mode: draft.localMode.get(), cost,
        from: value('localFrom'), to: value('localTo') };
    case 'stay': {
      const name = value('stayName');
      const checkIn = value('stayCheckIn');
      const checkOut = value('stayCheckOut');
      if (!name) throw new Error('Enter a property name.');
      if (checkOut && checkOut < checkIn) throw new Error('Check-out cannot precede check-in.');
      return {
        name, checkIn: new Date(checkIn).toISOString(), checkOut: checkOut ? new Date(checkOut).toISOString() : null,
        roomType: draft.stayRoomType.get(), cost, costMode: draft.stayCostMode.get(), phone: value('stayPhone'),
        lat, lng, amenities: draft.stayAmenities.get(), platform: draft.stayPlatform.get(), rating: draft.stayRating.get()
      };
    }
  }
}

async function entrySaved(tripId, message) {
  syncAfterSave(tripId);
  if (current?.trip.id !== tripId) return;
  $('#entryEditor').close();
  $('#entrySearch').value = $('#entryFilter').value = '';
  await refresh();
  notify(current?.trip.syncMode === 'cloud' && !hasSessionKey() ? 'Saved locally. Unlock sync in Edit trip → Privacy.' : message);
}

async function saveEntry(event, type) {
  event.preventDefault();
  const draft = entryDraft;
  const { item, tripId } = draft;
  if (draft.loading || event.target.querySelector('#gpsBtn:disabled, #stayGpsBtn:disabled')) return notify('Wait for the photo or location to finish loading.');
  const submit = event.target.querySelector('[type=submit]');
  if (submit.disabled) return;
  submit.disabled = true;
  try {
    const row = readEntry(type, draft);
    const table = db[ENTRY_TYPES[type].table];
    if (current?.trip.sample && current.trip.id === tripId) {
      return await copySample(id => table.add({ ...row, tripId:id }));
    }
    if (item) {
      if (type === 'activity' && item.data.photo !== row.photo) row.photoKey = null;
      if (item.draft) row.reviewed = true;
      if (!await table.update(item.data.id, row)) throw new Error('This entry no longer exists.');
    } else if (draft.plannedStop && type === 'activity') {
      await db.transaction('rw', db.trips, table, async () => {
        await changePlan(tripId, draft.plannedStop, { ...draft.plannedStop, done:true });
        await table.add({ tripId, ...row });
      });
    } else await table.add({ tripId, ...row });
    recentAdd('carrier', row.carrier);
    recentAdd('place', row.from);
    recentAdd('place', row.to);
    recentAdd('stayName', row.name);
    if (type === 'local' && row.cost != null) lastValueSet(`localCost_${tripId}`, row.cost);
    await entrySaved(tripId, item ? 'Entry updated' : 'Entry added');
  } catch (error) {
    notify(error.message);
  } finally {
    submit.disabled = false;
  }
}

async function deleteEntry({ data, type }) {
  if (!await ask('Delete entry?', 'This will permanently remove the entry from this trip.', 'Delete entry')) return;
  await db[ENTRY_TYPES[type].table].delete(data.id);
  await entrySaved(data.tripId, 'Entry deleted');
}

// Android returns read-only content URIs. Keep the temporary handles, not a
// second copy of the entire album, while the preview is open.
async function selectedPhoto(file) {
  if (file?.readBlob) return file.readBlob();
  if (typeof file !== 'string') return file;
  const response = await fetch(nativeApp.convertFileSrc(file));
  if (!response.ok) throw new Error('Unable to read selected photo.');
  return response.blob();
}

async function previewDrafts(event) {
  const files = Array.from(event.target.files);
  event.target.value = '';
  await prepareImport(files, event.target.id !== 'locationHistoryInput');
}

async function prepareImport(files, photos) {
  if (!files.length || !entryDraft) return;
  const draft = entryDraft;
  draft.files = files;
  draft.imports = draft.records = null;
  const status = $('#autofillStatus');
  status.textContent = 'Reading metadata…';
  $('#autofillPreview').replaceChildren();
  show('#autofillImportBtn', false);
  show('#importDates', false);
  $('#missingDateField').hidden = true;
  if (photos) {
    try {
      const album = await expandAlbum(files);
      if (draft !== entryDraft || draft.files !== files) return;
      if (draft.newTrip && album.name && !$('#albumName').value.trim()) $('#albumName').value = album.name.slice(0,120);
      files = draft.files = album.files;
    } catch (error) {
      if (draft === entryDraft && draft.files === files) status.textContent = error.message;
      return;
    }
  }
  const points = [], undated = [];
  let skipped = 0, duplicates = 0;
  const seen = new Set();
  const metadata = await albumSidecars(photos ? files : []);
  for (const [index,file] of files.entries()) {
    if (draft !== entryDraft || draft.files !== files) return;
    status.textContent = 'Reading file ' + (index+1) + ' of ' + files.length + '…';
    try {
      if (photos) {
        if (isSidecar(file)) continue;
        const point = await albumPoint(file, metadata, true);
        if (seen.has(point.photoKey) || await tripHasPhoto(draft.tripId, point.photoKey)) {
          duplicates++;
          continue;
        }
        seen.add(point.photoKey);
        (point.timestamp ? points : undated).push(point);
      } else {
        const batch = parseLocationHistoryJson(await file.text());
        if (!batch.length) skipped++;
        for (const point of batch) points.push(point);
      }
    } catch { skipped++; }
  }
  const atlas = await loadAtlas().catch(() => null);
  if (draft !== entryDraft || draft.files !== files) return;
  if (!points.length && !undated.length) {
    if (duplicates) {
      status.textContent = duplicates + ' already saved. No new photos.' + (skipped ? ' Could not read ' + skipped + ' files.' : '');
      return;
    }
    status.textContent = photos ? 'No capture dates found. Try original JPEG or HEIC files, or a Google Maps Timeline export.'
      : 'No usable locations found. Choose a Timeline JSON export or Google Photos metadata with location enabled.';
    return;
  }
  draft.records = { points, skipped, duplicates, atlas, undated };
  $('#missingDateField').hidden = !undated.length;
  $('#missingDate').value = '';
  $('#importStyle').value = photos ? 'visits' : 'journeys';
  $('#importMode').value = 'unknown';
  $('#importStart').value = photos ? '' : current?.trip.startDate?.slice(0,10) || '';
  $('#importEnd').value = photos ? '' : current?.trip.endDate?.slice(0,10) || '';
  show('#importDates', true);
  updateImportPreview();
}

function updateImportPreview() {
  const draft = entryDraft;
  if (!draft?.records) return;
  const visits = $('#importStyle').value === 'visits';
  $('#journeyMode').hidden = visits;
  const { points, skipped, atlas, undated } = draft.records;
  const fallback = $('#missingDate').value;
  const records = fallback ? points.concat(undated.map(p => ({...p, timestamp:new Date(fallback + 'T12:00')}))) : points;
  const start = $('#importStart').value, end = $('#importEnd').value;
  const selected = records.filter(p => {
    const day = localTime(p.timestamp).slice(0,10);
    return (!start || day >= start) && (!end || day <= end);
  });
  const status = $('#autofillStatus');
  const preview = $('#autofillPreview');
  preview.replaceChildren();
  draft.imports = null;
  show('#autofillImportBtn', false);
  if (undated.length && !fallback) {
    status.textContent = undated.length + ' photos have no capture date. Choose a date above or select originals with metadata.';
    return;
  }
  if (!selected.length) {
    status.textContent = 'None of the ' + points.length + ' records match these dates. Adjust or clear the date range.';
    return;
  }
  const stops = buildStops(selected);
  if (!visits && stops.length > 500) {
    status.textContent = stops.length + ' stops found. Choose a shorter date range to preview up to 500 stops at a time.';
    return;
  }
  const result = draft.imports = albumDrafts(stops, atlas, visits);
  $('#autofillImportBtn').textContent = visits ? 'Import visits' : 'Import draft itinerary';
  const dates = selected.map(p => localTime(p.timestamp).slice(0,10)).sort();
  result.startDate = dates[0];
  result.endDate = dates.at(-1);
  for (const leg of result.transitDrafts) if (leg.mode === 'unknown') leg.mode = $('#importMode').value;
  const rows = [
    ...result.activityDrafts.map(d => [d.timestamp, d.label]),
    ...result.transitDrafts.map(d => [d.departTime, transport(d.mode).label + ' · ' + d.from + ' → ' + d.to]),
    ...result.stayDrafts.map(d => [d.checkIn, d.label])
  ].sort((a, b) => a[0] - b[0]);
  const located = selected.filter(p => p.lat != null).length;
  const kind = visits ? 'visit' : 'draft';
  status.textContent = rows.length + ' ' + kind + (rows.length === 1 ? '' : 's') + ' from ' + selected.length +
    (selected.length === 1 ? ' record. ' : ' records. ') + located + ' with GPS.' +
    (draft.records.duplicates ? ' Already saved or repeated: ' + draft.records.duplicates + '.' : '') +
    (located < selected.length ? ' ' + (selected.length-located) + ' without GPS will stay off the map.' : '') +
    (skipped ? ' Skipped ' + skipped + ' files without usable metadata.' : '') + ' Review before importing.';
  for (const [time,label] of rows.slice(0,100)) {
    const p = document.createElement('p');
    p.textContent = label + ' · ' + time.toLocaleString();
    preview.append(p);
  }
  if (rows.length > 100) preview.append('Showing the first 100 of ' + rows.length + '.');
  show('#autofillImportBtn', true);
}

async function importDrafts() {
  const draft = entryDraft;
  const { tripId, imports } = draft;
  if (!imports) return;
  const name = $('#albumName').value.trim();
  if (draft.newTrip && !name) return notify('Name this trip first.');
  const original = $('#imageQuality').value === 'original';
  const activities = [];
  let bytes = 0;
  const button = $('#autofillImportBtn');
  button.disabled = true;
  try {
    for (const d of imports.activityDrafts) {
      let photo = null;
      if (d.coverPhoto) {
        const file = await selectedPhoto(d.coverPhoto);
        button.textContent = 'Preparing ' + (activities.length + 1) + ' of ' + imports.activityDrafts.length;
        photo = await albumImage(file, original, imports.activityDrafts.length);
        bytes += photo.length;
        if (bytes > 64000000) throw Error('This import is too large. Try compact quality or smaller batches.');
      }
      if (draft !== entryDraft || draft.imports !== imports || !$('#entryEditor').open) return;
      activities.push({timestamp:d.timestamp.toISOString(), text:d.label, lat:d.lat, lng:d.lng, photo, photoKey:d.photoKey, ...(imports.visits ? {category:'visit',reviewed:true} : {})});
    }
    const insert = async id => {
      const base = { tripId:id, source:'auto', reviewed:false };
      const fresh = [];
      for (const row of activities) {
        if (!await tripHasPhoto(id,row.photoKey)) fresh.push({...base,...row});
      }
      if (fresh.length !== activities.length) throw Error('This album changed during import. Select it again to review new photos.');
      await db.entries.bulkAdd(fresh);
      await db.transitLegs.bulkAdd(imports.transitDrafts.map(d => ({
        ...base, ...d, departTime: d.departTime.toISOString(), arriveTime: d.arriveTime.toISOString()
      })));
      await db.stays.bulkAdd(imports.stayDrafts.map(d => ({
        ...base, name: '', checkIn: localTime(d.checkIn).slice(0, 10), checkOut: localTime(d.checkOut).slice(0, 10), lat: d.lat, lng: d.lng
      })));
    };
    if (draft.newTrip) {
      const trip = { name, startDate:imports.startDate, endDate:imports.endDate, currency:$('#albumCurrency').value };
      return await restoreJournal({trip, bundle:{activities:[],legs:[],rides:[],stays:[]}}, insert);
    }
    if (current?.trip.id !== tripId) return;
    if (current.trip.sample) return await copySample(insert);
    await db.transaction('rw', db.trips, db.entries, db.transitLegs, db.stays, async () => {
      if (!await db.trips.get(tripId)) throw Error('This trip no longer exists.');
      await insert(tripId);
    });
    await entrySaved(tripId, imports.visits ? 'Visits imported' : 'Drafts imported for review');
  } catch (error) {
    notify(error.message || 'Could not import photos. Try a smaller selection.');
  } finally {
    button.disabled = false;
    if (draft === entryDraft && draft.imports === imports) button.textContent = imports.visits ? 'Import visits' : 'Import draft itinerary';
  }
}

function wireEntries() {
  $('#newAlbum').onclick = openAlbum;
  wireAlbumSources();
  suggestPlaces($('#visitCity'));
  $('#setVisitCity').onclick = async () => {
    const draft = entryDraft;
    const atlas = await loadAtlas().catch(()=>null);
    if (!draft || draft !== entryDraft) return;
    const place = atlas?.resolve($('#visitCity').value);
    if (!place?.city) return notify('Choose a city from the suggestions.');
    draft.gpsFromPhoto = false;
    draft.gps = {lat:place.coord[1],lng:place.coord[0]};
    if (!$('#entryText').value.trim()) $('#entryText').value = place.city;
    $('#manualPlace').open = false;
    renderLocation('gps');
  };
  $('#driveImages').onchange = previewDrafts;
  $('#missingDate').onchange = updateImportPreview;
  $('#addEntry').onclick = () => openEntry();
  $('#importPhone').onclick = () => { openEntry(); showTab('autofill'); };
  $('#importMode').replaceChildren(...TRANSIT_MODES.map(m => new Option(m.label, m.value)));
  $$('#importDates input, #importDates select').forEach(el => el.onchange = updateImportPreview);
  if (nativeApp?.getPlatform() === 'android') {
    $('[data-file="autofillInput"]').onclick = async () => {
      const draft = entryDraft;
      try {
        const {sources} = await nativeApp.Plugins.TripPhotos.choose();
        if (draft === entryDraft) await prepareImport(sources, true);
      } catch {
        if (draft === entryDraft) $('#autofillInput').click();
      }
    };
  }
  $('#entryEditor').addEventListener('close', () => { entryDraft = null; });
  $$('#entryTabs button').forEach(btn => btn.onclick = () => showTab(btn.dataset.tab));
  for (const [type, selector] of Object.entries(panels)) {
    if (type !== 'autofill') $(selector).onsubmit = event => saveEntry(event, type);
  }
  $$('#entrySearch, #entryFilter, #entryOrder').forEach(field => field.oninput = () => renderTimeline(current));
  costQuickChips($('#activityCostChips'), $('#activityCost'), [0, 5, 10, 20, 50], 'Free');
  costQuickChips($('#transitCostChips'), $('#transitCost'), [0, 25, 50, 100, 250]);
  costQuickChips($('#localCostChips'), $('#localCost'), [0, 2, 5, 10, 20]);
  $('#capturePhoto').onchange = $('#photoInput').onchange = e => chooseImage(e, entryDraft, 'photo');
  $('#clearPhoto').onclick = () => clearImage(entryDraft, 'photo');
  $('#gpsBtn').onclick = () => locate('gps');
  $('#stayGpsBtn').onclick = () => locate('stayGps');
  $('#autofillInput').onchange = $('#locationHistoryInput').onchange = previewDrafts;
  $('#autofillImportBtn').onclick = importDrafts;
}
