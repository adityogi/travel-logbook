// Choose highlights across trips first, then days, with ratings breaking ties.
// Keep IDs during the scan so only the final photos need to be decoded.
function selectHighlights(rows, limit = 7) {
  const trips = new Set(), days = new Set(), picks = [];
  const ranked = rows.slice().sort((a,b) => b.rating - a.rating || a.date.localeCompare(b.date));
  for (const field of ['tripId', 'date', 'id']) {
    for (const row of ranked) {
      if (picks.length >= limit) break;
      if (picks.includes(row) || (field === 'tripId' && trips.has(row.tripId)) ||
        (field === 'date' && days.has(row.date))) continue;
      picks.push(row);
      trips.add(row.tripId);
      days.add(row.date);
    }
  }
  return picks.sort((a,b) => a.date.localeCompare(b.date));
}

async function momentPhotos({year, mode, sample}) {
  if (sample) return SAMPLES.map(s => ({src: 'assets/' + s.id + '.webp', name: s.name, date: year}));
  const today = localTime(Date.now()).slice(0,10);
  const allowed = new Map(mapSession.mapped.filter(j =>
    mode === 'all' || j.events.some(e => e.year === year && e.mode === mode)
  ).map(j => [j.trip.id, j.trip.name]));
  const candidates = [], seen = new Set();
  await db.entries.each(row => {
    if (!row.photo || !row.timestamp || !allowed.has(row.tripId)) return;
    const date = localTime(row.timestamp).slice(0,10);
    if (date.slice(0,4) !== year || date > today) return;
    candidates.push({ date, id: row.id, tripId: row.tripId, rating: row.rating || 0 });
    seen.add(row.tripId);
  });
  await db.trips.each(trip => {
    const date = trip.startDate?.slice(0,10);
    if (trip.cover && allowed.has(trip.id) && !seen.has(trip.id) && date?.startsWith(year) && date <= today) {
      candidates.push({ date, tripId: trip.id, cover: true, rating: 0 });
    }
  });
  const photos = [];
  for (const item of selectHighlights(candidates)) {
    const src = item.cover ? (await db.trips.get(item.tripId))?.cover : (await db.entries.get(item.id))?.photo;
    if (src && !photos.some(p => p.src === src)) photos.push({...item, src, name: allowed.get(item.tripId)});
  }
  return photos;
}

async function openMoments(selection) {
  const dialog = $('#momentSetup');
  const start = $('#startMoments');
  const error = $('#mixError');
  const strip = $('#momentPhotos');
  const tracks = $('#momentTracks');
  const summary = $('#photoSummary');
  const preview = new Audio();
  const run = Symbol();
  dialog.session = run;
  let photos = [], selected, playing;
  function stopPreview() {
    preview.pause();
    if (playing) playing.textContent = '▶';
    playing = null;
  }
  preview.onended = stopPreview;
  const stopHidden = () => { if (document.hidden) stopPreview(); };
  document.addEventListener('visibilitychange', stopHidden);
  function pick(id) {
    selected = id;
    stopPreview();
    error.textContent = '';
    for (const choice of tracks.querySelectorAll('[data-track]')) {
      choice.setAttribute('aria-pressed', choice.dataset.track === id);
    }
  }
  function recommend() {
    const profile = travelProfile.current();
    const mix = chooseSound(profile, selection.data.modes);
    pick(mix.id);
    $('#mixReason').textContent = mix.reason + ' · ' + SOUNDTRACKS[mix.id].title;
  }
  $('#momentTitle').textContent = selection.year + (selection.sample ? ' sample moments' : ' moments');
  tracks.replaceChildren();
  for (const [id, song] of Object.entries(SOUNDTRACKS)) {
    const row = document.createElement('div');
    const choice = document.createElement('button');
    choice.dataset.track = id;
    choice.innerHTML = '<span>' + song.title + '</span>' + (song.bpm ? '<small>' + song.genre + ' · ' + song.bpm + ' BPM</small>' : '');
    choice.onclick = () => pick(id);
    row.append(choice);
    if (song.bpm) {
      const listen = document.createElement('button');
      listen.setAttribute('aria-label', 'Preview ' + song.title);
      listen.textContent = '▶';
      listen.onclick = async () => {
        if (playing === listen) return stopPreview();
        pick(id);
        playing = listen;
        listen.textContent = 'Ⅱ';
        preview.src = 'assets/music/' + id + '.mp3';
        try { await preview.play(); }
        catch {
          if (playing === listen) {
            stopPreview();
            error.textContent = 'Preview unavailable. Try another track or play without music.';
          }
        }
      };
      row.append(listen);
    }
    tracks.append(row);
  }
  recommend();
  const profile = $('#profileDialog');
  profile.addEventListener('close', recommend);
  $('#openTaste').onclick = () => { stopPreview(); travelProfile.open(); };
  dialog.onclose = () => {
    stopPreview();
    document.removeEventListener('visibilitychange', stopHidden);
    profile.removeEventListener('close', recommend);
    strip.replaceChildren();
    dialog.session = null;
    start.onclick = null;
    tracks.replaceChildren();
  };
  strip.replaceChildren();
  summary.textContent = 'Finding your highlights…';
  start.disabled = true;
  tracks.inert = false;
  dialog.showModal();
  try {
    const choices = await momentPhotos(selection);
    photos = (await Promise.all(choices.map(async photo => {
      const image = new Image();
      image.alt = photo.name;
      image.src = photo.src;
      try { await image.decode(); } catch { return null; }
      return {...photo, image};
    }))).filter(Boolean);
  } catch {
    error.textContent = 'Some photos are unavailable. You can still play the highlights.';
  }
  if (!dialog.open || dialog.session !== run) return;
  function count() {
    const n = photos.filter(p => !p.skip).length;
    summary.textContent = photos.length ? n + ' of ' + photos.length + (selection.sample ? ' sample photos' : ' highlights') +
      ' selected. Tap to include or skip.' : 'No photos for this selection. Your recap will feature travel stats.';
  }
  for (const photo of photos) {
    const thumb = document.createElement('button');
    thumb.setAttribute('aria-pressed','true');
    thumb.append(photo.image);
    thumb.onclick = () => {
      photo.skip = !photo.skip;
      thumb.setAttribute('aria-pressed', !photo.skip);
      count();
    };
    strip.append(thumb);
  }
  count();
  start.disabled = false;
  start.onclick = async () => {
    const id = selected;
    stopPreview();
    error.textContent = '';
    start.disabled = true;
    $('#openTaste').disabled = true;
    tracks.inert = true;
    let music;
    try {
      if (id !== 'silent') music = await loadSoundtrack(id);
      if (!dialog.open || dialog.session !== run) return music?.close();
      const frames = momentFrames(selection, photos.filter(p => !p.skip), travelProfile.current().name);
      travelProfile.picked(id);
      dialog.close();
      playRecap({ ...selection, frames, music, title: selection.year + '-moments', moments: true });
    } catch {
      music?.close();
      error.textContent = 'Could not start playback. Try No music or reload the app.';
    } finally {
      start.disabled = false;
      $('#openTaste').disabled = false;
      tracks.inert = false;
    }
  };
}

// The same source feeds the speakers and video encoder. Seek replaces the
// source at an exact offset so audio and the canvas stay on the same clock.
async function loadSoundtrack(id) {
  const context = new AudioContext();
  try {
    await context.resume();
    const res = await fetch('assets/music/' + id + '.mp3');
    if (!res.ok) throw Error('Track unavailable');
    const buffer = await context.decodeAudioData(await res.arrayBuffer());
    let source, origin, output;
    const stop = () => { source?.stop(); source?.disconnect(); source = null; };
    return {
      play(seconds) {
        stop();
        source = context.createBufferSource();
        source.buffer = buffer;
        source.connect(context.destination);
        if (output) source.connect(output);
        origin = context.currentTime - seconds;
        source.start(0, seconds);
      },
      elapsed: () => context.currentTime - origin,
      record() {
        output = context.createMediaStreamDestination();
        return output.stream.getAudioTracks()[0];
      },
      stop,
      close() { stop(); context.close(); }
    };
  } catch (error) {
    context.close();
    throw error;
  }
}

function momentFrames({year, stats, data, mode}, photos, name) {
  const count = (n, noun, plural = noun + 's') => n + ' ' + (n === 1 ? noun : plural);
  const km = Math.round(stats.km).toLocaleString('en-US');
  const filter = mode === 'all' ? 'On the move' : transport(mode).label;
  const facts = [
    [filter, count(stats.trips, 'trip')],
    ...(stats.legs.length ? [['Estimated distance', km + ' km']] : []),
    ...(stats.countries.size ? [['Across borders', count(stats.countries.size,'country','countries')]] : []),
    ...(data.days.size ? [['Days logged', String(data.days.size)], ['Busiest month', data.month]] : []),
    ...(data.modes.length ? [['Most used', transport(data.modes[0][0]).label]] : []),
    ...(data.streak > 1 ? [['Longest streak', count(data.streak,'day')]] : [])
  ];
  const frames = [{label: name ? name + '’s travels' : 'My travels', value: year, photo: photos[0]}];
  const total = Math.max(photos.length, Math.min(6, facts.length));
  let fact = 0;
  for (let i = 0; i < total; i++) {
    const photo = photos[i];
    const [label, value] = (!photo || (i % 2 && fact < facts.length)) ? facts[fact++] :
      [photo.date.length > 4 ? calendarDate(photo.date).toLocaleString('en-US',{month:'long', day:'numeric'}) : year, photo.name];
    frames.push({label, value, photo});
  }
  frames.push({label: 'Travel Wrapped  /  ' + year, value: count(stats.trips,'trip'), closing: true,
    caption: [stats.countries.size ? count(stats.countries.size,'country','countries') : '', stats.legs.length ? km + ' km estimated' : ''].filter(Boolean).join('  ·  ')});
  return frames;
}

function paintMoment(canvas, frames, position, sample) {
  const ctx = canvas.getContext('2d');
  const i = Math.min(frames.length - 1, Math.floor(position));
  const frame = frames[i], t = position - i;
  const colors = ['#dbff52','#ff87b6','#c6afff','#ff964e','#80d6ff'];
  const accent = colors[i % colors.length], ink = '#101015';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  ctx.save();
  // The map recap uses this same canvas with centered type.
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.setTransform(canvas.width / 450, 0, 0, canvas.height / 800, 0, 0);
  const text = (value,y,size,color,weight=800) => {
    ctx.font = weight + ' ' + size + 'px "DM Sans",sans-serif';
    ctx.fillStyle = color;
    ctx.fillText(value,28,y,394);
  };
  ctx.fillStyle = ink;
  ctx.fillRect(0,0,450,800);
  const image = frame.photo?.image;
  if (image) {
    const width = image.naturalWidth || image.width, height = image.naturalHeight || image.height;
    const scale = Math.max(450/width,800/height) * (1 + (reduced ? 0 : .055*t));
    const w = width*scale, h = height*scale;
    ctx.drawImage(image,(450-w)/2,(800-h)/2,w,h);
    const shade = ctx.createLinearGradient(0,0,0,800);
    shade.addColorStop(0,'#04081499');
    shade.addColorStop(.3,'#04081400');
    shade.addColorStop(.56,'#04081410');
    shade.addColorStop(1,'#040814f7');
    ctx.fillStyle = shade;
    ctx.fillRect(0,0,450,800);
  } else {
    ctx.strokeStyle = accent;
    ctx.lineWidth = 26;
    for (let ring = 0; ring < 6; ring++) {
      ctx.beginPath();
      ctx.ellipse(333,270,50+ring*46,17+ring*40, -.5+(reduced?0:.17*t),0,Math.PI*2);
      ctx.stroke();
    }
  }
  text((sample ? 'SAMPLE   /   ' : '') + 'TRAVEL LOGBOOK',50,15,'white');
  ctx.translate(0, reduced ? 0 : Math.pow(1 - Math.min(1,t*5), 3) * 28);
  text(frame.label.toUpperCase(),582,18,accent,700);
  text(frame.value,675,i === 0 ? 112 : 76,'white');
  if (frame.caption || (frame.photo && frame.photo.name !== frame.value)) text(frame.caption || frame.photo.name,720,19,'white',600);
  ctx.setTransform(canvas.width / 450, 0, 0, canvas.height / 800, 0, 0);
  for (let n = 0; n < frames.length; n++) {
    ctx.fillStyle = n <= i ? accent : '#ffffff55';
    ctx.fillRect(28+n*394/frames.length,769,394/frames.length-4,3.5);
  }
  ctx.restore();
}
