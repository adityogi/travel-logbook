let mapSession;
let globe;
let mapVersion = 0;

// Keep the map independent of photo size. Only the coordinates, dates and
// routes needed for statistics survive the IndexedDB cursor.
async function statsJournal({ id, name, destinations, startDate }) {
  const bundle = { activities: [], stays: [], legs: [], rides: [] };
  await Promise.all(['activity', 'stay', 'transit', 'local'].map(type => {
    const { table, group } = ENTRY_TYPES[type];
    return db[table].where('tripId').equals(id).each(row => {
      const { from, to, departTime, mode, lat, lng, checkIn, timestamp, fromLat, fromLng, toLat, toLng } = row;
      bundle[group].push({ hasPhoto:!!row.photo, from, to, departTime, mode, lat, lng, checkIn, timestamp, fromLat, fromLng, toLat, toLng });
    });
  }));
  return { trip: { id, name, destinations, startDate }, bundle };
}

function previewTrips() {
  const year = new Date().getFullYear() - 1;
  return [
    ['West Coast', 'LHR LAX JFK LHR', ['flight','car','flight']],
    ['A long weekend', 'London Oxford London', ['train','bus']],
    ['Southern India', 'BLR Mysuru Bengaluru BOM BLR', ['motorbike','car','flight','flight']],
    ['Spring in Japan', 'Tokyo Yokohama Tokyo Kyoto Osaka Kobe Osaka Tokyo', ['bike','train','train','scooter','ship','ferry','train']]
  ].map(([name, codes, modes], index) => {
    const date = `${year}-0${2 * index + 2}`;
    const stops = codes.split(' ');
    const legs = stops.slice(1).map((to, i) => ({
      mode: modes[i], from: stops[i], to, departTime: `${date}-${12 + i}T11:00:00Z`
    }));
    return { trip: { name, startDate: date + '-11' }, bundle: { activities: [], stays: [], legs } };
  });
}

function disposeMap() {
  mapVersion++;
  globe?.disconnect();
  globe = mapSession = null;
}

async function openStats(records, recapYear, wrappedYear) {
  const version = mapVersion;
  const status = $('#mapStatus');
  status.textContent = 'Loading your travel map…';
  show('#statsContent', false);
  try {
    const atlas = await loadAtlas();
    if (version !== mapVersion) return;
    const sample = !records.length;
    const today = localTime(Date.now()).slice(0, 10);
    const mapped = (sample ? previewTrips() : records).map(j => mapJournal(j, atlas, today)).filter(Boolean);
    mapSession = { atlas, mapped, sample, records };
    const years = new Set();
    for (const journal of mapped) {
      years.add(journal.tripYear);
      for (const item of [...journal.points, ...journal.missing, ...journal.legs, ...journal.events]) years.add(item.year);
    }
    const previous = recapYear || wrappedYear || $('#statsYear').value;
    if (recapYear || wrappedYear) $('#statsMode').value = 'all';
    $('#statsYear').replaceChildren(new Option('All years', ''),
      ...[...years].filter(Boolean).sort().reverse().map(y => new Option(y, y)));
    if (years.has(previous)) $('#statsYear').value = previous;
    const home = $('#homeCountry');
    home.replaceChildren(new Option('Choose your home country', ''),
      ...atlas.countries.map(code => new Option(`${flag(code)}  ${countryName(code)}`, code)));
    home.value = lastValueGet('homeCountry') || '';
    home.onchange = () => {
      lastValueSet('homeCountry', home.value);
      renderStats();
    };
    $('#statsYear').onchange = $('#statsMode').onchange = renderStats;
    status.replaceChildren();
    if (sample) {
      status.innerHTML = '<b>Sample map</b> <span>These example journeys show how your recap will look.</span> <button>New trip</button>';
      status.querySelector('button').onclick = () => openTripEditor();
    }
    show('#statsContent', true);
    renderStats();
    if (wrappedYear) {
      history.replaceState(null, '', '#stats');
      $('#wrapped').scrollIntoView({ block: 'start' });
    }
    if (recapYear) {
      history.replaceState(null, '', '#stats');
      if (years.has(recapYear) && !sample) $('#playRecap').click();
    }
  } catch (error) {
    console.error(error);
    status.textContent = 'Unable to load the map. Reload the app when online to finish caching it.';
  }
}

function renderStats() {
  if (!mapSession) return;
  const { atlas, mapped, sample } = mapSession;
  const year = $('#statsYear').value;
  const mode = $('#statsMode').value;
  const flights = mode === 'flight';
  const home = $('#homeCountry').value;
  const stats = travelStats(mapped, year, mode, home);
  const title = `${year || 'All years'} · ${$('#statsMode').selectedOptions[0].textContent}`;
  $('#mapLabel').textContent = title;
  $('#distance').innerHTML = stats.legs.length ? `${Math.round(stats.km).toLocaleString('en-US')} <span>km</span>` : '—';
  $('#distanceNote').textContent = stats.legs.length ? `Estimated distance ${flights ? 'flown' : 'traveled'}` : 'Add a route to measure distance';
  $('#mapCounts').innerHTML = [
    [stats.trips, 'Trip', 'Trips'], [stats.countries.size, 'Country', 'Countries'],
    [stats.cities.size, 'City', 'Cities'], [stats.legs.length, flights ? 'Flight' : 'Route', flights ? 'Flights' : 'Routes']
  ].map(([count, one, many]) => `<div><b>${count}</b>${count === 1 ? one : many}</div>`).join('');
  const posterYear = year || stats.events.map(e => e.year).sort().at(-1) ||
    stats.legs.map(l => l.year).filter(Boolean).sort().at(-1) || $('#statsYear').options[1]?.value;
  renderWrapped(posterYear, travelStats(mapped, posterYear, mode, home), mode, sample);
  const frames = storyFrames(stats);
  $('#playRecap').disabled = !frames.length;
  $('#playRecap').onclick = () => playRecap({ atlas, stats, title, frames, sample });

  globe?.disconnect();
  const canvas = $('#worldMap');
  globe = attachGlobe(canvas, atlas, stats);
  function focus(coord, scale) {
    globe.focus(coord, scale);
    canvas.scrollIntoView({ block: 'nearest' });
    canvas.focus({ preventScroll: true });
  }
  setupHeatmap(mapSession, year, mode, focus);
  const mix = $('#abroadStats');
  if (!home) mix.textContent = 'Choose a home country to compare domestic and international trips. This preference stays on your device.';
  else if (!stats.classified) mix.textContent = 'No trips with enough location data for this comparison.';
  else {
    const other = stats.trips - stats.classified;
    mix.innerHTML = `<strong>${stats.abroad}% abroad</strong>
      <div class="mix-bar"><div style="width:${stats.abroad}%"></div></div>
      <div class="mix-key"><span>${stats.international} international</span><span>${stats.domestic} domestic</span></div>
      ${other ? `<p class="hint">${other} unclassified · excluded from the percentage</p>` : ''}`;
  }
  const countries = $('#countryList');
  countries.replaceChildren();
  for (const [code, n] of [...stats.countries].sort((a, b) => b[1] - a[1])) {
    const button = document.createElement('button');
    button.innerHTML = `<span>${flag(code)}  ${escapeHtml(countryName(code))}</span><small>${n} ${n === 1 ? 'trip' : 'trips'} ${icon('arrow-right')}</small>`;
    button.onclick = () => focus(atlas.centers[code], 2.3);
    countries.append(button);
  }
  if (!countries.childElementCount) countries.textContent = 'Add a country or city under Edit trip → Destinations, or log a flight with airport codes.';
  const list = $('#journeyList');
  list.replaceChildren();
  for (const leg of stats.legs) {
    const row = document.createElement('div');
    const button = document.createElement('button');
    const mid = Geo.geoInterpolate(leg.from.coord, leg.to.coord);
    const symbol = transport(leg.mode).icon || 'car';
    button.innerHTML = `${icon(symbol)}<span>${escapeHtml(pointName(leg.from))} → ${escapeHtml(pointName(leg.to))}</span>`;
    const kind = ['destination', 'gps'].includes(leg.mode) ? 'Estimated route' : transport(leg.mode).label;
    const detail = document.createElement('small');
    detail.textContent = kind;
    button.querySelector('span').prepend(detail);
    button.onclick = () => focus(mid(.5), Math.min(8, .92 / Math.max(.03, Math.sin(mid.distance/2))));
    const label = document.createElement(sample ? 'span' : 'a');
    if (!sample) label.href = `#trip/${leg.trip.id}`;
    label.textContent = leg.trip.name;
    const distance = document.createElement('b');
    distance.textContent = `${Math.round(leg.km).toLocaleString('en-US')} km`;
    row.append(button, label, distance);
    list.append(row);
  }
  if (!list.childElementCount) list.textContent = flights ? 'No mapped flights. Add a flight in Add entry → Transit.' : 'No mapped routes for this period.';
  const unmapped = $('#unmapped');
  unmapped.replaceChildren();
  const links = new Map();
  for (const trip of stats.unknown) links.set(trip.id, trip);
  for (const { trip } of stats.missing) links.set(trip.id, trip);
  if (links.size) {
    unmapped.append('Missing a location or route. Add a destination or enter city names or airport codes for ');
    for (const trip of links.values()) unmapped.append(tripLink(trip));
  }
}

function playRecap({ atlas, stats, title, frames, sample, moments = false, music }) {
  const dialog = $('#recap');
  const canvas = $('#storyCanvas');
  const track = $('#storyPosition');
  const pause = $('#pauseRecap');
  const movie = $('#saveMovie');
  const status = $('#movieStatus');
  const count = frames.length;
  const step = moments ? 24000 / count : Math.min(3600, Math.max(900, 52000 / count));
  const prefix = 'travel-' + title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  let position = 0, previousTime, animation, recorder;
  let playing = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  track.max = count;
  $('#prevLeg').setAttribute('aria-label', moments ? 'Previous moment' : 'Previous journey');
  $('#nextLeg').setAttribute('aria-label', moments ? 'Next moment' : 'Next journey');
  canvas.setAttribute('aria-label', moments ? 'Travel photo highlights for ' + title.slice(0,4) : 'Animated travel recap');
  status.textContent = '';
  dialog.showModal();

  function paint() {
    if (moments) paintMoment(canvas, frames, position, sample);
    else paintStory(canvas, atlas, stats, title, frames, position, sample);
    track.value = position;
    pause.textContent = playing ? 'Pause' : position >= count ? 'Replay' : 'Play';
  }
  function tick(time) {
    if (!dialog.open || !playing) return;
    if (music) position = music.elapsed() * 1000 / step;
    else if (previousTime != null) position += (time - previousTime) / step;
    previousTime = time;
    if (position >= count) {
      position = count;
      if (!recorder || moments || time >= recorder.finish) {
        playing = false;
        music?.stop();
        if (recorder) recorder.stop();
      }
    }
    paint();
    if (playing) animation = requestAnimationFrame(tick);
  }
  function seek(value, play = playing) {
    cancelAnimationFrame(animation);
    position = Math.max(0, Math.min(value, count));
    playing = play && position < count;
    if (playing) music?.play(position * step / 1000);
    else music?.stop();
    previousTime = null;
    paint();
    if (playing) animation = requestAnimationFrame(tick);
  }
  pause.onclick = () => seek(position === count ? 0 : position, !playing);
  $('#prevLeg').onclick = () => seek(Math.floor(position) - 1);
  $('#nextLeg').onclick = () => seek(Math.floor(position) + 1);
  track.oninput = () => seek(Number(track.value), false);
  onSwipe(canvas, direction => {
    if (!recorder) seek(Math.floor(position) + direction);
  }, () => pause.click());
  dialog.onkeydown = e => {
    if (recorder || e.target === track) return;
    if (e.key === 'ArrowLeft') $('#prevLeg').click();
    if (e.key === 'ArrowRight') $('#nextLeg').click();
  };
  $('#saveCard').onclick = () => {
    seek(count, false);
    canvas.toBlob(blob => saveFile(blob, prefix + '.png'));
  };
  const formats = music ? ['video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/webm;codecs=vp8,opus', 'video/webm'] :
    ['video/mp4;codecs=avc1.42E01F', 'video/webm;codecs=vp9', 'video/webm'];
  const format = window.MediaRecorder && canvas.captureStream && formats.find(f => MediaRecorder.isTypeSupported(f));
  movie.hidden = !format;
  function recording(active) {
    $$('#recap .story-controls button, #storyPosition').forEach(b => b.disabled = active);
    status.textContent = active ? 'Recording… Keep this window open to save the video.' : '';
  }
  recording(false);
  movie.onclick = () => {
    const chunks = [];
    let stream;
    try {
      stream = canvas.captureStream(30);
      if (music) stream.addTrack(music.record());
      recorder = new MediaRecorder(stream, { mimeType: format, videoBitsPerSecond: 5000000 });
      recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      recorder.onstop = () => {
        stream.getTracks().forEach(t => t.stop());
        if (!recorder) return;
        recorder = null;
        recording(false);
        if (chunks.length) saveFile(new Blob(chunks, { type: format }), prefix + (format.includes('mp4') ? '.mp4' : '.webm'));
        else status.textContent = 'Recording failed. You can still save the card.';
      };
      recording(true);
      seek(0, true);
      recorder.finish = performance.now() + count * step + 2000;
      recorder.start();
    } catch {
      stream?.getTracks().forEach(t => t.stop());
      recorder = null;
      recording(false);
      status.textContent = 'Video is unavailable in this browser. You can still save the card.';
    }
  };
  const onHide = () => {
    if (!document.hidden || !playing) return;
    if (recorder) {
      recorder.stop();
      recorder = null;
      recording(false);
      status.textContent = 'Recording interrupted. Keep the app open and try again.';
    }
    seek(position,false);
  };
  document.addEventListener('visibilitychange', onHide);
  dialog.onclose = () => {
    document.removeEventListener('visibilitychange', onHide);
    cancelAnimationFrame(animation);
    music?.close();
    if (recorder?.state === 'recording') recorder.stop();
    recorder = null;
    pause.onclick = track.oninput = movie.onclick = dialog.onkeydown = dialog.onclose = null;
    $('#saveCard').onclick = $('#prevLeg').onclick = $('#nextLeg').onclick = null;
    canvas.onpointerdown = canvas.onpointerup = canvas.onpointercancel = null;
    if (moments) canvas.getContext('2d').clearRect(0,0,canvas.width,canvas.height);
  };
  seek(0);
}

function setupHeatmap(session, year, mode, focus) {
  const button = $('#heatToggle');
  const places = $('#heatPlaces');
  const photos = [], groups = new Map();
  let total = 0;
  for (const {trip,bundle} of session.records) {
    if (mode !== 'all' && ![...bundle.legs,...bundle.rides].some(l =>
      l.mode === mode && (!year || travelYear(localTime(l.departTime || l.timestamp)) === year))) continue;
    for (const row of bundle.activities) {
      if (!row.hasPhoto || (year && travelYear(localTime(row.timestamp)) !== year)) continue;
      total++;
      const place = session.atlas.gpsPoint(row.lat,row.lng);
      if (!place) continue;
      photos.push(place.coord);
      const label = place.city || trip.name;
      const key = label + ',' + place.code;
      const group = groups.get(key) || {coord:place.coord,label,count:0};
      group.count++;
      groups.set(key,group);
    }
  }
  $('#heatSummary').textContent = photos.length
    ? photos.length + ' of ' + total + ' photos have locations. Warmer areas have more photos.'
    : total ? 'No coordinates found. Import originals or matching Google Takeout files.'
      : 'Import geotagged photos to see where you took them.';
  button.disabled = !photos.length;
  function toggle(on) {
    globe.heat(on ? photos : null);
    button.textContent = on ? 'Show journeys' : 'Show heat map';
    button.setAttribute('aria-pressed',on);
    places.hidden = !on;
  }
  places.replaceChildren();
  for (const group of [...groups.values()].sort((a,b)=>b.count-a.count).slice(0,12)) {
    const chip = document.createElement('button');
    chip.textContent = group.label + ' · ' + group.count;
    chip.onclick = () => focus(group.coord, 24);
    places.append(chip);
  }
  button.textContent = 'Show heat map';
  button.setAttribute('aria-pressed','false');
  places.hidden = true;
  button.onclick = () => {
    const on = button.getAttribute('aria-pressed') !== 'true';
    toggle(on);
    if (on) $('#worldMap').scrollIntoView({block:'center'});
  };
}
