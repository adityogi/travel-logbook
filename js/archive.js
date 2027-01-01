// Read only the selected album. Keep a handle per photo, inflating one file
// at a time for EXIF and then again only if the user confirms the import.
const albumFilePattern = /\.(jpe?g|png|webp|heic|heif|avif|json)$/i;

async function albumArchive(file) {
  await import('./vendor/zip.min.js');
  const reader = new zip.ZipReader(new zip.BlobReader(file), { useWebWorkers:false });
  const files = [];
  let total = 0, entries = 0;
  for await (const entry of reader.getEntriesGenerator()) {
    if (++entries > 20000) throw Error('Too many files. Export just one album.');
    const path = entry.filename;
    if (entry.directory || !albumFilePattern.test(path) || /(^|\/)(\.|__MACOSX\/)/.test(path)) continue;
    const name = path.split('/').pop();
    const limit = /\.json$/i.test(name) ? 4000000 : 48000000;
    total += entry.uncompressedSize;
    if (entry.encrypted || entry.uncompressedSize > limit || total > 8000000000) {
      throw Error('Choose an unencrypted album up to 8 GB with photos under 48 MB.');
    }
    const ext = name.split('.').pop().toLowerCase();
    const type = ext === 'json' ? 'application/json' : 'image/' + (ext === 'jpg' ? 'jpeg' : ext);
    const readBlob = async () => {
      const chunks = [];
      let length = 0;
      const output = new WritableStream({write(chunk) {
        length += chunk.byteLength;
        if (length > entry.uncompressedSize) throw Error('Invalid album file size.');
        chunks.push(chunk);
      }});
      await entry.getData(output, {checkSignature:true, useWebWorkers:false});
      return new Blob(chunks,{type});
    };
    files.push({name, type, path, readBlob, text:async () => (await readBlob()).text()});
  }
  await reader.close();
  return files;
}

async function expandAlbum(files) {
  let name = '';
  if (files.length === 1 && /\.zip$/i.test(files[0].name || '')) {
    name = files[0].name.slice(0,-4);
    try { files = await albumArchive(files[0]); }
    catch (error) {
      throw Error('Could not open album ZIP. Try an extracted folder. ' + error.message);
    }
  } else if (files[0]?.webkitRelativePath) {
    name = files[0].webkitRelativePath.split('/')[0];
    files = files.filter(f => albumFilePattern.test(f.name) && !/(^|\/)\./.test(f.webkitRelativePath));
  }
  if (!files.some(f => !isSidecar(f))) throw Error('No supported images found. Choose a photo album with JPEG, PNG, WebP or supported HEIC images.');
  return {name,files};
}

function wireAlbumSources() {
  $('#albumZip').onchange = $('#albumFolder').onchange = previewDrafts;
  const folder = $('[data-file="albumFolder"]');
  if (nativeApp?.getPlatform() !== 'android') {
    folder.hidden = !('webkitdirectory' in $('#albumFolder'));
    return;
  }
  folder.onclick = async () => {
    const draft = entryDraft;
    try {
      const {files,name} = await nativeApp.Plugins.TripPhotos.folder();
      if (entryDraft !== draft || !files) return;
      if (draft.newTrip && !$('#albumName').value.trim()) $('#albumName').value = name.slice(0,120);
      await prepareImport(files.map(({name,uri}) => {
        const readBlob = () => selectedPhoto(uri);
        return {name,readBlob,text:async () => (await readBlob()).text()};
      }), true);
    } catch {
      if (entryDraft === draft) notify('Could not read that folder. Choose an album ZIP instead.');
    }
  };
}
