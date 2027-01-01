// Photo imports never enumerate the library. JSON companions are matched by
// exact filename so location from an unrelated photo cannot leak into a card.
function openAlbum() {
  $('#importDialog').close();
  $('#albumOptions').open = true;
  entryDraft = { newTrip:true };
  $('#entryEditorTitle').textContent = 'Trip from photos';
  show('#entryTabs', false);
  showTab('autofill');
  $('#albumNameField').hidden = false;
  $('#albumName').value = '';
  $('#albumCurrency').replaceChildren(...CURRENCIES.map(c => new Option(c.code,c.code)));
  $('#albumCurrency').value = 'USD';
  $('#imageQuality').value = 'compact';
  $('#missingDateField').hidden = true;
  $('#autofillStatus').textContent = $('#autofillPreview').textContent = '';
  show('#autofillImportBtn', false);
  show('#importDates', false);
  $('#entryEditor').showModal();
  $('#entryEditor').scrollTop = 0;
}

function validCoords(meta) {
  return Number.isFinite(meta?.lat) && Math.abs(meta.lat) <= 90 &&
    Number.isFinite(meta.lng) && Math.abs(meta.lng) <= 180;
}
function isSidecar(file) {
  return /\.json$/i.test(file.name || '') || file.type === 'application/json';
}

function companionKey(file, name) {
  const path = file.webkitRelativePath || file.path || '';
  return path.slice(0,path.lastIndexOf('/')+1) + name;
}

async function albumSidecars(files) {
  const matches = new Map();
  for (const file of files.filter(isSidecar)) {
    try {
      const raw = await file.text();
      const data = JSON.parse(raw);
      if (!data.photoTakenTime?.timestamp) continue;
      const timestamp = new Date(Number(data.photoTakenTime.timestamp) * 1000);
      const name = data.title || file.name.replace(/(\.supplemental-metadata)?\.json$/i,'');
      if (!name || !Number.isFinite(+timestamp)) continue;
      const key = companionKey(file, name);
      matches.set(key, matches.has(key) ? null : parseLocationHistoryJson(raw)[0] || {timestamp});
    } catch { /* The image itself may still have valid EXIF. */ }
  }
  return matches;
}

async function albumPoint(file, metadata, fingerprint = false) {
  const blob = await selectedPhoto(file);
  const meta = await parsePhotoMetadata(blob);
  const companion = metadata.get(companionKey(file, file.name));
  const timestamp = meta?.timestamp || companion?.timestamp;
  const location = validCoords(meta) ? meta : validCoords(companion) ? companion : null;
  // The same image may represent different visits in a Takeout export.
  // Picker URIs and filenames can change between shares.
  const photoKey = fingerprint ? await digestFile(blob) + (companion && !meta?.timestamp ? '.' + Number(timestamp) : '') : undefined;
  return { file, photoKey, timestamp:timestamp && Number.isFinite(+timestamp) ? timestamp : null,
    lat:location?.lat ?? null, lng:location?.lng ?? null };
}

// Group transit by stops while retaining each image and its own precise
// date and position. Never assign a nearby photo's GPS to an untagged photo.
function albumDrafts(stops, atlas, visits = false) {
  if (visits) {
    const activityDrafts = stops.flatMap(stop => stop.photos.map(p => {
      const place = atlas?.gpsPoint(p.lat,p.lng);
      const label = place?.city || (place?.code ? countryName(place.code) : validCoords(p) ? 'Visit' : 'Photo');
      return { label, coverPhoto:p.file, photoKey:p.photoKey, timestamp:p.timestamp, lat:p.lat, lng:p.lng };
    }));
    return {visits:true, activityDrafts, transitDrafts:[], stayDrafts:[]};
  }
  const drafts = buildDrafts(stops, atlas);
  drafts.activityDrafts = drafts.activityDrafts.flatMap((draft,index) => {
    const images = stops[index].photos.filter(p => p.file);
    if (!images.length) return [draft];
    return images.map((p,i) => ({
      label: draft.label + (images.length > 1 ? ' · Photo ' + (i+1) : ''),
      coverPhoto:p.file, photoKey:p.photoKey, timestamp:p.timestamp, lat:p.lat, lng:p.lng
    }));
  });
  return drafts;
}

async function albumImage(file, original, count = 1) {
  if (!original || !/^image\/(jpeg|png|webp)$/i.test(file.type)) {
    try {
      // Budget compact previews across the whole selection, keeping the
      // existing transaction limit so a failed decode cannot save half a trip.
      let size = count > 350 ? 640 : count > 120 ? 960 : 1280;
      const budget = Math.floor(63500000 / count);
      let image = await compressImageToDataUrl(file, size);
      while (image.length > budget && size > 320) {
        size = Math.max(320, Math.floor(size * Math.sqrt(budget / image.length) * .9));
        image = await compressImageToDataUrl(file, size);
      }
      return image;
    }
    catch { throw Error('Could not decode a photo. Try JPEG or PNG. No entries were saved.'); }
  }
  if (file.size > 48000000) throw Error('Choose compact quality for images over 48 MB.');
  const img = await createImageBitmap(file);
  img.close();
  return new Promise((resolve,reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(Error('Unable to read this photo.'));
    reader.readAsDataURL(file);
  });
}
