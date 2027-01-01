// File picker permissions belong to this install. A downloaded/exported JSON
// never confers permission to remove a file on another device.
const androidBackup = nativeApp?.getPlatform() === 'android' ? nativeApp.Plugins.TripBackup : null;
const canLinkBackup = !!androidBackup || (!nativeApp && !!window.showSaveFilePicker);
const linkedFiles = id => db.backups.where('tripId').equals(id).toArray();
const changed = 'The trip changed. Reopen it and try again.';

async function snapshot(id) {
  const trip = await db.trips.get(id);
  if (!trip) throw Error(changed);
  return JSON.stringify({format:'travel-logbook-v1', trip, bundle:await gatherTripBundle(id)});
}

async function digestFile(blob) {
  return bufToBase64(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()));
}

async function saveAndroidFile(blob, name, digest) {
  const id = crypto.randomUUID();
  const fs = nativeApp.Plugins.Filesystem;
  const target = { directory:'CACHE', path:'backup-' + id };
  try {
    for (let i=0; i<blob.size; i+=393216) {
      const chunk = blob.slice(i, i+393216);
      const data = await new Promise((resolve,reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result.split(',')[1]);
        reader.onerror = () => reject(Error('Unable to prepare backup.'));
        reader.readAsDataURL(chunk);
      });
      if (i) await fs.appendFile({...target,data});
      else await fs.writeFile({...target,data});
    }
    const file = await androidBackup.save({id, name, digest});
    return {handle:file.handle, drive:file.drive, digest:file.digest, platform:'android'};
  } finally {
    await fs.deleteFile(target).catch(() => {});
  }
}

async function saveBackup(trip, status) {
  const name = trip.name.replace(/[^\p{L}\p{N} _-]/gu,'').slice(0,60) + '-' + Date.now() + '.logbook.json';
  // The web picker must run in the original click, before any database I/O.
  const handle = canLinkBackup && !androidBackup ? await window.showSaveFilePicker({suggestedName:name}) : null;
  status.textContent = 'Preparing your trip and photos…';
  const raw = await db.transaction('r', [db.trips,...entryTables], () => snapshot(trip.id));
  readBackup(raw);
  const blob = new Blob([raw], {type:'application/json'});
  if (!canLinkBackup) {
    await saveFile(blob,name);
    status.textContent = 'Check your saved file in Drive. This browser cannot verify or delete exported files.';
    return;
  }
  const digest = await digestFile(blob);
  let file;
  if (androidBackup) {
    status.textContent = 'Select a folder in Drive, then tap Save.';
    file = await saveAndroidFile(blob,name,digest);
  } else {
    if ((await handle.getFile()).size) throw Error('Choose a new filename to protect your existing backup.');
    const writer = await handle.createWritable();
    await writer.write(blob);
    await writer.close();
    file = {handle, platform:'web', digest:await digestFile(await handle.getFile())};
  }
  if (file.digest !== digest) throw Error('The saved file did not match. The local trip was kept.');
  await db.backups.add({...file, tripId:trip.id, name:handle?.name || name, saved:Date.now()});
  status.textContent = 'Backup verified in ' + (file.drive ? 'Google Drive' : 'Files') + '. Check cloud sync in your provider.';
  return raw;
}

async function removeFile(file) {
  if (file.platform === 'android') {
    if (!androidBackup) throw Error('Open this backup on its original device.');
    await androidBackup.remove({handle:file.handle});
  } else {
    const handle = file.handle;
    if (!handle.remove) throw Error('This browser requires manual file deletion. Use Drive or Files.');
    if (await handle.requestPermission({mode:'readwrite'}) !== 'granted') throw Error('File access denied.');
    if (await digestFile(await handle.getFile()) !== file.digest) throw Error('The file changed. Check it in Drive or Files.');
    await handle.remove();
  }
  await db.backups.delete(file.id);
}

async function describeBackup(id) {
  const files = await linkedFiles(id);
  $('#driveHelp').textContent = 'Choose a private folder in Google Drive. JSON includes photos and locations, unencrypted. ' +
    (files.length ? 'Last linked backup · ' + new Date(files.at(-1).saved).toLocaleString() : 'Each save creates a new backup.');
}

async function openDeletion(id, message = '') {
  const dialog = $('#deleteDialog');
  const trip = await db.trips.get(id);
  const inLibrary = !$('#tripPanel').classList.contains('hidden') && journals.some(j => j.trip.id === id);
  if (!trip || (current ? current.trip.id !== id : !inLibrary)) return;
  const files = await linkedFiles(id);
  const sync = trip.syncMode === 'cloud';
  const hasBackup = sync || files.length > 0;
  const targets = [sync && 'encrypted sync endpoint', ...files.map(f => (f.drive ? 'Drive · ' : 'Files · ') + f.name)].filter(Boolean);
  $('#deleteInfo').textContent = trip.name + ' · This device' + (hasBackup ? ' + ' + targets.join(', ') : ' · No linked backup');
  $('#deleteScope').textContent = 'Only linked backups are included. Original photos, manual exports and other devices are untouched. Backups may be older than this trip. A new backup includes private details and locations in plain JSON.';
  const status = $('#deleteStatus');
  status.textContent = message;
  const choices = $('#deleteChoices');
  choices.inert = false;
  for (const button of choices.querySelectorAll('button')) {
    const action = button.dataset.delete;
    button.hidden = action === 'backup' ? !canLinkBackup : action !== 'local' && !hasBackup;
    if (action === 'backup') button.textContent = 'Back up to Drive or Files, then remove locally';
    if (action === 'remote') button.textContent = files.some(f => !f.drive) ? 'Delete linked backups only' : 'Delete cloud backups only';
    button.onclick = async () => {
      choices.inert = true;
      const title = action === 'backup' ? 'Remove local trip?' : button.textContent + '?';
      try {
        let raw;
        if (action === 'backup') {
          raw = await saveBackup(trip,status);
          if (!raw || !dialog.open) return;
        }
        const detail = action === 'backup'
          ? 'The file matched your trip. Check that Drive has finished uploading before removing the local copy.'
          : action === 'local' ? 'All local entries will be lost. Linked backups will stay as they are.'
          : action === 'remote' ? 'Delete the listed backups and stop syncing. Your local trip stays here.'
          : 'Delete the listed backups and all local entries. This cannot be undone.';
        if (!await ask(title, '“' + trip.name + '” · ' + detail, action === 'backup' ? 'Remove local copy' : 'Delete', trip.name)) return;
        if (!dialog.open) return;
        status.textContent = 'Updating storage…';
        await removeTripCopies(trip, files, action, raw);
        dialog.close();
        $('#tripEditor').close();
        if (!current || action === 'remote') await refresh();
        else location.hash = 'trips';
        notify(action === 'remote' ? 'Backups removed. Local trip kept.' : action === 'all' ? 'Trip and linked backups deleted' : 'Local trip removed');
      } catch (error) {
        status.textContent = (error.name === 'AbortError' ? 'Cancelled.' : error.message) +
          ' Local trip kept. Reopen to check remaining backups.';
      } finally {
        choices.inert = false;
        if (dialog.open && action !== 'local') await openDeletion(id, status.textContent);
      }
    };
  }
  if (!dialog.open) dialog.showModal();
}

async function removeTripCopies(trip, files, action, raw) {
  const id = trip.id;
  const remote = action === 'remote' || action === 'all';
  const eraseLocal = action !== 'remote';
  if (action === 'backup' && !raw) throw Error('Verify a backup first.');
  const check = async () => {
    if (JSON.stringify(await db.trips.get(id)) !== JSON.stringify(trip)) throw Error(changed);
    if (raw && await snapshot(id) !== raw) throw Error(changed);
  };
  await check();
  if (remote) {
    for (const file of files) await removeFile(file);
    if (trip.syncMode === 'cloud') await deleteSyncedCopy(id);
  }
  let album;
  await db.transaction('rw', [db.trips, db.backups, db.syncQueue, db.albumLinks, ...entryTables], async () => {
    await check();
    if (remote && (await linkedFiles(id)).length) throw Error(changed);
    await db.syncQueue.where('tripId').equals(id).delete();
    if (eraseLocal) {
      album = await db.albumLinks.get(id);
      await db.albumLinks.delete(id);
      for (const table of entryTables) await table.where('tripId').equals(id).delete();
      await db.backups.where('tripId').equals(id).delete();
      await db.trips.delete(id);
    } else await db.trips.update(id, {syncMode:'local'});
  });
  if (album) await releaseAlbum(album);
}

function wireStorage() {
  $('#driveBackup').onclick = async event => {
    const button = event.currentTarget, status = $('#publishStatus');
    const trip = current.trip;
    button.disabled = true;
    try {
      await saveBackup(trip,status);
      await describeBackup(trip.id);
    } catch (e) {
      status.textContent = e.name === 'AbortError' ? 'Backup cancelled.' : e.message;
    } finally { button.disabled = false; }
  };
}
