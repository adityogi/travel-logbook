// Android Timeline, iOS Timeline, legacy Takeout and Photos metadata all
// feed the same local stop builder. Do not geocode personal coordinates online.
function timelineMode(value) {
  const type = String(value || '').toUpperCase();
  for (const [mode, pattern] of [
    ['flight', /FLY|FLIGHT|AIRPLANE/], ['scooter', /SCOOTER/], ['motorbike', /MOTORCYCL|MOTORBIKE|MOTORBIKING/],
    ['bike', /CYCL|BIK/], ['walk', /WALK|FOOT|RUNNING|HIKING/], ['train', /TRAIN|RAIL|SUBWAY|METRO|TRAM/],
    ['bus', /BUS/], ['ferry', /FERRY/], ['ship', /SHIP|BOAT|SAILING/], ['car', /CAR|VEHICLE|DRIV|TAXI/]
  ]) if (pattern.test(type)) return mode;
  return 'unknown';
}

function parseLocationHistoryJson(jsonText) {
  const data = JSON.parse(jsonText);
  const points = [];
  function add(time, location, mode) {
    if (time == null || !location) return;
    const timestamp = new Date(time);
    if (!Number.isFinite(+timestamp)) return;
    let {lat, lng, latitudeE7, longitudeE7} = location;
    const pair = location.latLng || location;
    if (typeof pair === 'string') {
      const match = pair.match(/^(?:geo:)?\s*([+-]?[\d.]+)°?\s*,\s*([+-]?[\d.]+)°?\s*$/i);
      if (!match) return;
      lat = Number(match[1]);
      lng = Number(match[2]);
    } else if (latitudeE7 != null && longitudeE7 != null) {
      lat = latitudeE7 / 1e7;
      lng = longitudeE7 / 1e7;
    }
    if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat)<=90 && Math.abs(lng)<=180) {
      points.push({timestamp,lat,lng,mode});
    }
  }
  const segments = Array.isArray(data) ? data : data?.semanticSegments || data?.timelineObjects;
  if (Array.isArray(data?.locations)) {
    for (const row of data.locations) add(row.timestampMs ? Number(row.timestampMs) : row.timestamp, row);
  } else if (Array.isArray(segments)) {
    for (const segment of segments) {
      const visit = segment.visit || segment.placeVisit;
      const activity = segment.activity || segment.activitySegment;
      const duration = (visit || activity)?.duration;
      const start = segment.startTime || duration?.startTimestamp;
      const end = segment.endTime || duration?.endTimestamp;
      if (visit) {
        const place = visit.topCandidate?.placeLocation || visit.location;
        add(start, place);
        add(end, place);
      } else if (activity) {
        add(start, activity.start || activity.startLocation, timelineMode(activity.topCandidate?.type || activity.activityType));
        add(end, activity.end || activity.endLocation);
      }
    }
    // Path-only exports lack visits. Avoid counting a second GPS track when
    // the same export already describes journeys and their endpoints.
    if (!points.length) for (const segment of segments) {
      for (const sample of segment.timelinePath || []) {
        add(sample.time || Date.parse(segment.startTime) + 60000 * Number(sample.durationMinutesOffsetFromStartTime), sample.point);
      }
    }
  } else if (data?.photoTakenTime?.timestamp) {
    for (const pos of [data.geoDataExif, data.geoData]) {
      if (pos && (pos.latitude || pos.longitude)) add(Number(data.photoTakenTime.timestamp)*1000, {lat:pos.latitude,lng:pos.longitude});
      if (points.length) break;
    }
  } else throw new Error('Choose a Maps Timeline export, Google Photos metadata or a Takeout location history JSON file.');
  return points.sort((a,b) => a.timestamp - b.timestamp);
}

function analyzeLocationHistory(points) {
  return analyzePhotos(points);
}
