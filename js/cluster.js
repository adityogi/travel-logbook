// Turns a flat list of {timestamp, lat, lng, file} photos into a small
// number of meaningful "Stops" plus draft cards for the gaps between them.
// Photos are already time-ordered by nature of a trip, so a single linear
// pass with two thresholds does the job — no DBSCAN/k-means needed, and
// it's O(n log n) total (the sort dominates), trivial even for thousands
// of photos on a phone.

const STOP_DIST_M = 500;              // same-stop radius
const STOP_TIME_GAP_MS = 3 * 3600e3;  // >3h apart (even if nearby) starts a new stop
const LODGING_TIME_GAP_MS = 5 * 3600e3; // overnight-scale gap
const LODGING_DIST_M = 300;           // ...at roughly the same spot => probably where you slept
const TRANSIT_DIST_M = 800;           // beyond this between stops, assume a journey happened

function haversineMeters(lat1, lng1, lat2, lng2) {
  if (lat1 == null || lng1 == null || lat2 == null || lng2 == null) return Infinity;
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1), dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function buildStops(photos) {
  const withTime = photos.filter((p) => p.timestamp).sort((a, b) => a.timestamp - b.timestamp);
  const stops = [];
  let cur = null;

  const startStop = (p) => ({
    startTime: p.timestamp, endTime: p.timestamp,
    latSum: p.lat != null ? p.lat : 0, lngSum: p.lng != null ? p.lng : 0,
    gpsCount: p.lat != null ? 1 : 0, photos: [p]
  });
  const centroid = (s) => (s.gpsCount ? { lat: s.latSum / s.gpsCount, lng: s.lngSum / s.gpsCount } : { lat: null, lng: null });
  const finalize = (s) => ({ startTime: s.startTime, endTime: s.endTime, ...centroid(s), photos: s.photos });

  for (const p of withTime) {
    if (!cur) { cur = startStop(p); continue; }
    const c = centroid(cur);
    const gapMs = p.timestamp - cur.endTime;
    const sameStop = (c.lat != null && p.lat != null)
      ? haversineMeters(c.lat, c.lng, p.lat, p.lng) <= STOP_DIST_M && gapMs <= STOP_TIME_GAP_MS
      : gapMs <= STOP_TIME_GAP_MS; // no GPS on one/both sides — fall back to time only
    if (sameStop) {
      cur.endTime = p.timestamp;
      if (p.lat != null) { cur.latSum += p.lat; cur.lngSum += p.lng; cur.gpsCount++; }
      cur.photos.push(p);
    } else {
      stops.push(finalize(cur));
      cur = startStop(p);
    }
  }
  if (cur) stops.push(finalize(cur));
  return stops;
}

function pickCoverPhoto(photos) {
  // The middle photo of a stop tends to represent it better than the very
  // first frame (often a blurry "just arrived" shot).
  const images = photos.filter(p => p.file);
  return images[Math.floor(images.length / 2)]?.file;
}

function buildDrafts(stops, atlas) {
  const labels = stops.map((stop,i) => {
    const city = atlas?.gpsPoint(stop.lat,stop.lng)?.city;
    return city ? city + ' · Stop ' + (i+1) : 'Stop ' + (i+1);
  });
  const activityDrafts = [];
  const transitDrafts = [];
  const stayDrafts = [];

  stops.forEach((stop, i) => {
    activityDrafts.push({
      label: labels[i],
      timestamp: stop.startTime,
      lat: stop.lat, lng: stop.lng,
      coverPhoto: pickCoverPhoto(stop.photos)
    });

    if (i === stops.length - 1) return;
    const next = stops[i + 1];
    const gapMs = next.startTime - stop.endTime;
    const distM = haversineMeters(stop.lat, stop.lng, next.lat, next.lng);

    if (gapMs >= LODGING_TIME_GAP_MS && distM <= LODGING_DIST_M) {
      stayDrafts.push({
        label: `Stay after Stop ${i + 1}`,
        checkIn: stop.endTime, checkOut: next.startTime,
        lat: stop.lat, lng: stop.lng
      });
    } else if (distM > TRANSIT_DIST_M || gapMs > STOP_TIME_GAP_MS) {
      transitDrafts.push({
        from: labels[i], to: labels[i+1],
        fromLat: stop.lat, fromLng: stop.lng, toLat: next.lat, toLng: next.lng,
        mode: stop.photos.slice().reverse().find(p => p.mode)?.mode || 'unknown',
        departTime: stop.endTime, arriveTime: next.startTime
      });
    }
    // else: a short, nearby pause (e.g. lunch) — no card needed
  });

  return { activityDrafts, transitDrafts, stayDrafts: mergeAdjacentStays(stayDrafts) };
}

// Two lodging gaps in a row (e.g. "near the station" then "at the hotel",
// both close enough to count as the same spot) share a boundary — merge
// them into one continuous stay rather than showing two overlapping drafts.
function mergeAdjacentStays(stayDrafts) {
  if (!stayDrafts.length) return stayDrafts;
  const merged = [{ ...stayDrafts[0] }];
  for (let i = 1; i < stayDrafts.length; i++) {
    const prev = merged[merged.length - 1];
    const cur = stayDrafts[i];
    if (+prev.checkOut === +cur.checkIn) {
      prev.checkOut = cur.checkOut;
    } else {
      merged.push({ ...cur });
    }
  }
  return merged;
}

function analyzePhotos(photos, atlas) {
  const stops = buildStops(photos);
  return { stops, ...buildDrafts(stops, atlas) };
}
