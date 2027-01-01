// Google Photos shares are snapshots. Only a separately authorized folder
// can be read again. Never include a folder handle in a backup or sync job.
const androidPhotos = nativeApp?.getPlatform() === 'android' ? nativeApp.Plugins.TripPhotos : null;
const canWatchAlbum = !!androidPhotos || (!nativeApp && !!window.showDirectoryPicker);
const activeScans = new Set();
const albumMessages = new Map();

async function tripHasPhoto(tripId, key) {
  if (!Number.isInteger(tripId) || !key) return false;
  return !!await db.entries.where('[tripId+photoKey]').equals([tripId,key]).count();
}

async function releaseAlbum(link) {
  albumMessages.delete(link.tripId);
  if (link.tree && !await db.albumLinks.where('tree').equals(link.tree).count()) {
    try { await androidPhotos.unlink({tree:link.tree}); }
    catch { notify('Folder unlinked. Check folder permissions in Android settings.'); }
  }
}

async function showLinkedAlbum(trip) {
  const panel = $('#linkedAlbum');
  panel.hidden = true;
  if (!canWatchAlbum || !trip || trip.sample) return;
  const link = await db.albumLinks.get(trip.id);
  if (current?.trip !== trip) return;
  panel.hidden = false;
  $('#linkFolder').hidden = !!link;
  $('#scanFolder').hidden = $('#unlinkFolder').hidden = !link;
  $('#scanFolder').disabled = activeScans.has(trip.id);
  $('#linkStatus').textContent = link ? link.name + ' · ' + (activeScans.has(trip.id) ? 'Checking for photos…' :
    albumMessages.get(trip.id) || 'Auto-import on') : 'Auto-import new photos from a folder';
  $('#linkFolder').onclick = () => linkAlbum(trip);
  $('#scanFolder').onclick = () => checkAlbum(link,true);
  $('#unlinkFolder').onclick = async () => {
    if (!await ask('Unlink folder?', 'New files will no longer be imported. Saved photos and originals will stay in place.', 'Unlink')) return;
    await db.albumLinks.delete(trip.id);
    await releaseAlbum(link);
    await showLinkedAlbum(trip);
  };
}

async function linkAlbum(trip) {
  if (!await ask('Link a device folder?', 'Choose a dedicated trip folder. All dated photos in it, including future additions, will be saved as compact visits in ' +
    trip.name + ' when you open or return to the app. This includes locations when available. Existing trip backup settings apply. Google Photos cloud albums are separate.', 'Choose folder')) return;
  let link;
  try {
    const selection = androidPhotos ? await androidPhotos.folder({link:true}) :
      {handle:await window.showDirectoryPicker({mode:'read'})};
    if (!selection?.tree && !selection?.handle) return;
    link = {...selection,tripId:trip.id,uid:crypto.randomUUID(),name:selection.name || selection.handle?.name || 'Trip folder',seen:[]};
    await db.transaction('rw', db.trips, db.albumLinks, async () => {
      if (!await db.trips.get(trip.id)) throw Error('Trip deleted');
      await db.albumLinks.add(link);
    });
  } catch (e) {
    if (link) await releaseAlbum(link);
    if (e.name !== 'AbortError') notify('Could not link the folder. Choose a local trip folder.');
    return;
  }
  await checkAlbum(link,true);
}

async function listAlbumFiles(link, manual) {
  if (link.tree) {
    const {files} = await androidPhotos.scan({tree:link.tree});
    return files.map(f => ({...f,readBlob:()=>selectedPhoto(f.uri),text:async()=>(await selectedPhoto(f.uri)).text()}));
  }
  const handle = link.handle;
  const access = manual ? await handle.requestPermission({mode:'read'}) : await handle.queryPermission({mode:'read'});
  if (access !== 'granted') throw Error('Access unavailable');
  const files = [];
  for await (const entry of handle.values()) {
    if (entry.kind === 'file' && !entry.name.startsWith('.') && albumFilePattern.test(entry.name)) files.push(await entry.getFile());
  }
  return files;
}

function fileStamp(file) {
  return JSON.stringify([file.name,file.size,file.lastModified]);
}

// Commit the new visits and seen-file list together. An unlink, deletion or
// scan in another tab while images were decoding invalidates the whole batch.
async function saveAlbumBatch(link, stamps, rows, retry) {
  return db.transaction('rw', db.trips, db.albumLinks, db.entries, async () => {
    const latest = await db.albumLinks.get(link.tripId);
    if (latest?.uid !== link.uid || latest.seen.length !== link.seen.length ||
        !await db.trips.get(link.tripId)) return null;
    let added = 0;
    for (const row of rows) {
      if (await tripHasPhoto(link.tripId,row.photoKey)) continue;
      await db.entries.add({...row,tripId:link.tripId});
      added++;
    }
    await db.albumLinks.update(link.tripId,{seen:link.seen.concat(stamps),retry});
    return added;
  });
}

async function checkAlbum(link, manual = false) {
  const id = link.tripId;
  if (activeScans.has(id) || document.hidden) return;
  activeScans.add(id);
  const render = () => { if (current?.trip.id === id) showLinkedAlbum(current.trip); };
  render();
  try {
    const files = await listAlbumFiles(link, manual);
    const seen = new Set(link.seen), deferred = new Set(manual ? [] : link.retry);
    const retry = [];
    const pending = files.filter(file => {
      if (isSidecar(file) || seen.has(fileStamp(file))) return false;
      if (!deferred.has(fileStamp(file))) return true;
      retry.push(fileStamp(file));
      return false;
    });
    const retryHint = () => retry.length ? ' · ' + retry.length + ' unreadable or undated. Tap Check now to retry or Import album to set a date.' : '';
    if (!pending.length) {
      albumMessages.set(id,(retry.length ? 'Checked' : 'Up to date') + retryHint());
      return;
    }
    const metadata = await albumSidecars(files);
    const atlas = await loadAtlas().catch(()=>null);
    const rows = [], stamps = [], keys = new Set();
    let processed = 0, unmapped = 0, size = 0;
    for (const file of pending) {
      if (document.hidden || document.querySelector('dialog[open]')) return;
      if (size >= 12000000 || processed >= 80) break;
      processed++;
      try {
        if (file.size > 48000000) throw Error('Too large');
        const blob = await selectedPhoto(file);
        const point = await albumPoint({name:file.name,readBlob:()=>blob},metadata,true);
        if (!keys.has(point.photoKey) && !await tripHasPhoto(id,point.photoKey)) {
          if (!point.timestamp) { retry.push(fileStamp(file)); continue; }
          const photo = await albumImage(blob,false,pending.length);
          const [draft] = albumDrafts([{photos:[point]}],atlas,true).activityDrafts;
          rows.push({timestamp:point.timestamp.toISOString(),text:draft.label,lat:point.lat,lng:point.lng,
            photo,photoKey:point.photoKey,source:'auto',category:'visit',reviewed:true});
          size += photo.length;
          if (!validCoords(point)) unmapped++;
          keys.add(point.photoKey);
        }
        stamps.push(fileStamp(file));
      } catch { retry.push(fileStamp(file)); }
    }
    const count = await saveAlbumBatch(link,stamps,rows,retry);
    if (count === null) return;
    const remaining = pending.length - processed;
    albumMessages.set(id,(count ? count + ' added' : 'Checked') +
      (unmapped ? ' · ' + unmapped + ' without GPS' : '') +
      retryHint() +
      (remaining ? ' · ' + remaining + ' waiting' : ''));
    if (count) {
      syncAfterSave(id);
      if (!document.querySelector('dialog[open]') && (!current || current.trip.id === id)) {
        const filter = $('#tripFilter').value;
        await refresh();
        if (filter && !current && ['#photos','#places'].includes(location.hash)) {
          $('#tripFilter').value = filter;
          $('#tripFilter').onchange({target:$('#tripFilter')});
        }
      }
      notify(count + (count === 1 ? ' new photo from ' : ' new photos from ') + link.name);
    }
    if (remaining) setTimeout(()=>checkLinkedAlbums(),1000);
  } catch {
    albumMessages.set(id,'Check folder access and free space, then tap Check now.');
  } finally {
    activeScans.delete(id);
    render();
  }
}

async function checkLinkedAlbums() {
  if (document.hidden || document.querySelector('dialog[open]')) return;
  for (const link of await db.albumLinks.toArray()) await checkAlbum(link);
}

async function receivePhotos({sources}) {
  if (!sources?.length) return;
  const dialog = $('#receivedAlbum'), select = $('#receivedTrip');
  const trips = await db.trips.orderBy('id').reverse().toArray();
  if (dialog.open) return notify('Finish reviewing the current share and share again.');
  select.replaceChildren(new Option('New trip',''),...trips.map(t=>new Option(t.name,t.id)));
  if (current && !current.trip.sample) select.value = current.trip.id;
  $('#receivedTitle').textContent = sources.length + (sources.length === 1 ? ' shared photo' : ' shared photos');
  dialog.returnValue = '';
  dialog.showModal();
  await new Promise(resolve=>dialog.addEventListener('close',resolve,{once:true}));
  if (dialog.returnValue !== 'review') return;
  if (document.querySelector('dialog[open]')) {
    if (!await ask('Close the current editor?', 'Unsaved changes will be lost.', 'Continue')) return;
    $$('dialog[open]').forEach(d=>d.close());
    if (entryDraft) await new Promise(resolve=>$('#entryEditor').addEventListener('close',resolve,{once:true}));
  }
  if (select.value) {
    const target = '#trip/' + select.value + '/places';
    history.pushState(null,'',target);
    await refresh();
    if (String(current?.trip.id) !== select.value) return;
    openEntry();
    showTab('autofill');
  } else openAlbum();
  await prepareImport(sources,true);
}

function wireLinkedAlbums() {
  if (androidPhotos) {
    $('#shareAlbumHint').hidden = $('#googleAlbum').hidden = false;
    $('[data-file="autofillInput"]').textContent = 'System photo picker';
    $('#googleAlbum').onclick = async () => {
      const draft = entryDraft;
      try {
        const {sources} = await androidPhotos.googlePhotos();
        if (draft === entryDraft) await prepareImport(sources,true);
      } catch {
        if (draft === entryDraft) notify('Try the system picker or share photos from Google Photos.');
      }
    };
    androidPhotos.addListener('sharedPhotos', data=>receivePhotos(data).catch(()=>notify('Unable to open shared photos.')));
    nativeApp.Plugins.App.addListener('resume',checkLinkedAlbums);
  }
  if (!canWatchAlbum) return;
  checkLinkedAlbums();
  document.addEventListener('visibilitychange',checkLinkedAlbums);
  setInterval(()=> {
    if (location.hash.endsWith('places') || location.hash.endsWith('photos')) checkLinkedAlbums();
  },60000);
}
