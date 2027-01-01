// Reads DateTimeOriginal + GPS coordinates straight out of a photo's binary
// header — no image is ever decoded, no upload happens, no network call is
// made. This is the entire "Smart Auto-Fill" data source: JPEG EXIF (full
// support) and HEIC (best-effort — common iOS encoder layout; anything
// unexpected falls back to null rather than throwing).

const TYPE_SIZES = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8 };

async function parsePhotoMetadata(file) {
  try {
    const head = await file.slice(0, 12).arrayBuffer();
    const headView = new DataView(head);
    if (headView.getUint16(0) === 0xffd8) {
      const buf = await file.arrayBuffer();
      return parseJpegExif(buf);
    }
    if (headView.getUint32(4) === 0x66747970) { // 'ftyp' at offset 4 => ISOBMFF (HEIC/HEIF)
      const buf = await file.arrayBuffer();
      return parseHeicExif(buf);
    }
    return null;
  } catch {
    return null;
  }
}

// ---------- JPEG ----------

function parseJpegExif(buf) {
  const view = new DataView(buf);
  if (view.getUint16(0) !== 0xffd8) return null;
  let offset = 2;
  while (offset + 4 <= view.byteLength) {
    if (view.getUint8(offset) !== 0xff) break;
    const marker = view.getUint8(offset + 1);
    if (marker === 0xd8 || marker === 0xd9) { offset += 2; continue; }
    if (marker >= 0xd0 && marker <= 0xd7) { offset += 2; continue; }
    if (marker === 0xda) break; // start of scan — no more metadata follows
    const size = view.getUint16(offset + 2);
    if (marker === 0xe1 && view.getUint32(offset + 4) === 0x45786966) { // APP1 "Exif"
      return parseTiff(view, offset + 4 + 6);
    }
    offset += 2 + size;
  }
  return null;
}

// ---------- HEIC/HEIF (ISOBMFF) ----------
// Walks top-level boxes to 'meta', then 'iinf' to find the item whose
// item_type is 'Exif', then 'iloc' to find that item's byte range, then
// parses the TIFF payload found there (skipping the 4-byte HEIF offset
// prefix). Covers the common iOS-encoder layout (iinf/iloc v0-2, 4-byte
// offset/length fields); anything else safely yields null.

function readUintN(view, offset, size) {
  if (size === 0) return 0;
  if (size === 1) return view.getUint8(offset);
  if (size === 2) return view.getUint16(offset);
  if (size === 4) return view.getUint32(offset);
  if (size === 8) return view.getUint32(offset) * 4294967296 + view.getUint32(offset + 4);
  return 0;
}

function readBoxes(view, start, end) {
  const boxes = [];
  let offset = start;
  while (offset + 8 <= end) {
    const size = view.getUint32(offset);
    const type = String.fromCharCode(
      view.getUint8(offset + 4), view.getUint8(offset + 5),
      view.getUint8(offset + 6), view.getUint8(offset + 7)
    );
    let boxSize = size, headerSize = 8;
    if (size === 1) { boxSize = readUintN(view, offset + 8, 8); headerSize = 16; }
    else if (size === 0) { boxSize = end - offset; }
    if (boxSize <= 0) break;
    boxes.push({ type, start: offset, dataStart: offset + headerSize, end: offset + boxSize });
    offset += boxSize;
  }
  return boxes;
}

function findBox(boxes, type) {
  return boxes.find((b) => b.type === type);
}

function parseHeicExif(buf) {
  const view = new DataView(buf);
  const top = readBoxes(view, 0, view.byteLength);
  const meta = findBox(top, 'meta');
  if (!meta) return null;
  const metaChildren = readBoxes(view, meta.dataStart + 4, meta.end); // +4 skips FullBox version/flags

  const iinf = findBox(metaChildren, 'iinf');
  const iloc = findBox(metaChildren, 'iloc');
  if (!iinf || !iloc) return null;

  const exifItemId = findExifItemId(view, iinf);
  if (exifItemId == null) return null;

  const extent = findItemExtent(view, iloc, exifItemId);
  if (!extent) return null;

  // HEIF Exif item payload: 4-byte big-endian offset to where the TIFF
  // header actually starts (skips an embedded "Exif\0\0", typically 6).
  const tiffPrefix = view.getUint32(extent.offset);
  return parseTiff(view, extent.offset + 4 + tiffPrefix);
}

function findExifItemId(view, iinf) {
  const version = view.getUint8(iinf.dataStart);
  let p = iinf.dataStart + 4; // skip FullBox header
  const entryCount = version === 0 ? view.getUint16(p) : view.getUint32(p);
  p += version === 0 ? 2 : 4;
  for (let i = 0; i < entryCount; i++) {
    const infe = readBoxes(view, p, iinf.end)[0];
    if (!infe) break;
    const infeVersion = view.getUint8(infe.dataStart);
    let q = infe.dataStart + 4;
    let itemId;
    if (infeVersion >= 2) {
      itemId = infeVersion === 3 ? view.getUint32(q) : view.getUint16(q);
      q += infeVersion === 3 ? 4 : 2;
      q += 2; // item_protection_index
      const itemType = String.fromCharCode(view.getUint8(q), view.getUint8(q + 1), view.getUint8(q + 2), view.getUint8(q + 3));
      if (itemType === 'Exif') return itemId;
    }
    p = infe.end;
  }
  return null;
}

function findItemExtent(view, iloc, targetItemId) {
  const version = view.getUint8(iloc.dataStart);
  let p = iloc.dataStart + 4;
  const sizesByte1 = view.getUint8(p); p += 1;
  const offsetSize = sizesByte1 >> 4, lengthSize = sizesByte1 & 0x0f;
  const sizesByte2 = view.getUint8(p); p += 1;
  const baseOffsetSize = sizesByte2 >> 4, indexSize = sizesByte2 & 0x0f;
  const itemCount = version < 2 ? view.getUint16(p) : view.getUint32(p);
  p += version < 2 ? 2 : 4;

  for (let i = 0; i < itemCount; i++) {
    const itemId = version < 2 ? view.getUint16(p) : view.getUint32(p);
    p += version < 2 ? 2 : 4;
    if (version === 1 || version === 2) p += 2; // construction_method
    p += 2; // data_reference_index
    const baseOffset = readUintN(view, p, baseOffsetSize); p += baseOffsetSize;
    const extentCount = view.getUint16(p); p += 2;
    let firstExtent = null;
    for (let e = 0; e < extentCount; e++) {
      if ((version === 1 || version === 2) && indexSize > 0) p += indexSize;
      const extOffset = readUintN(view, p, offsetSize); p += offsetSize;
      const extLength = readUintN(view, p, lengthSize); p += lengthSize;
      if (!firstExtent) firstExtent = { offset: baseOffset + extOffset, length: extLength };
    }
    if (itemId === targetItemId) return firstExtent;
  }
  return null;
}

// ---------- Shared TIFF/EXIF reader ----------

function parseTiff(view, tiffStart) {
  const little = view.getUint16(tiffStart) === 0x4949;
  const get16 = (o) => view.getUint16(o, little);
  const get32 = (o) => view.getUint32(o, little);

  function readValue(offset, type, count) {
    if (type === 2) {
      let str = '';
      for (let i = 0; i < count - 1; i++) str += String.fromCharCode(view.getUint8(offset + i));
      return str;
    }
    if (type === 3) return count === 1 ? get16(offset) : Array.from({ length: count }, (_, i) => get16(offset + i * 2));
    if (type === 4) return count === 1 ? get32(offset) : Array.from({ length: count }, (_, i) => get32(offset + i * 4));
    if (type === 5 || type === 10) {
      const vals = Array.from({ length: count }, (_, i) => {
        const num = get32(offset + i * 8), den = get32(offset + i * 8 + 4);
        return den ? num / den : 0;
      });
      return count === 1 ? vals[0] : vals;
    }
    return null;
  }

  function readIFD(ifdOffset) {
    const count = get16(ifdOffset);
    const tags = {};
    for (let i = 0; i < count; i++) {
      const entry = ifdOffset + 2 + i * 12;
      const tag = get16(entry);
      const type = get16(entry + 2);
      const numValues = get32(entry + 4);
      const typeSize = TYPE_SIZES[type] || 1;
      const totalSize = typeSize * numValues;
      const valueOffset = totalSize <= 4 ? entry + 8 : tiffStart + get32(entry + 8);
      tags[tag] = readValue(valueOffset, type, numValues);
    }
    return tags;
  }

  const ifd0 = readIFD(tiffStart + get32(tiffStart + 4));
  const result = { timestamp: null, lat: null, lng: null };

  if (ifd0[0x0132]) result.timestamp = parseExifDate(ifd0[0x0132]);
  if (ifd0[0x8769]) {
    const exifIfd = readIFD(tiffStart + ifd0[0x8769]);
    const dt = exifIfd[0x9003] || exifIfd[0x9004];
    if (dt) result.timestamp = parseExifDate(dt);
  }
  if (ifd0[0x8825]) {
    const gps = readIFD(tiffStart + ifd0[0x8825]);
    if (gps[2] && gps[4]) {
      result.lat = dmsToDecimal(gps[2]) * (gps[1] === 'S' ? -1 : 1);
      result.lng = dmsToDecimal(gps[4]) * (gps[3] === 'W' ? -1 : 1);
    }
  }

  return (result.timestamp || result.lat != null) ? result : null;
}

function dmsToDecimal(dms) {
  const [d, m, s] = dms;
  return d + m / 60 + s / 3600;
}

function parseExifDate(str) {
  const m = String(str).match(/^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/);
  if (!m) return null;
  return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
}
