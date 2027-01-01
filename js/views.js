const $ = selector => document.querySelector(selector);
const $$ = selector => document.querySelectorAll(selector);
const show = (selector, visible) => $(selector).classList.toggle('hidden', !visible);
const icon = name => `<svg class="icon" aria-hidden="true"><use href="icons/sprite.svg#${name}"/></svg>`;

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[c]);
}

function money(amount, currency) {
  return currencySymbol(currency || 'USD') + amount.toLocaleString('en-US', {
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2, maximumFractionDigits: 2
  });
}

function empty(symbol, title, hint) {
  return `<div class="empty">${icon(symbol)}<h3>${title}</h3><p>${hint}</p></div>`;
}

function orderedTrips(journals) {
  const saved = (lastValueGet('tripOrder') || '').split(',').map(Number);
  const rank = new Map(saved.map((id, index) => [id, index]));
  // Unranked trips keep their newest-first order ahead of the saved cards.
  return [...journals].sort((a, b) => (rank.get(a.trip.id) ?? -1) - (rank.get(b.trip.id) ?? -1));
}

function moveTrips(ids, selected, direction) {
  const moved = [...ids];
  for (let i = direction === -1 ? 1 : ids.length - 2; i >= 0 && i < ids.length; i -= direction) {
    const next = i + direction;
    if (selected.has(moved[i]) && !selected.has(moved[next])) {
      [moved[i], moved[next]] = [moved[next], moved[i]];
    }
  }
  return moved;
}

function dropTrips(ids, moving, source, target) {
  if (moving.has(target)) return ids;
  const rest = ids.filter(id => !moving.has(id));
  const after = ids.indexOf(source) < ids.indexOf(target);
  rest.splice(rest.indexOf(target) + Number(after), 0, ...ids.filter(id => moving.has(id)));
  return rest;
}

function startTripDrag(event, ids, selected, saveOrder) {
  const handle = event.target.closest('.trip-grip');
  if (!handle || !event.isPrimary || event.button !== 0) return;
  const list = event.currentTarget;
  const items = Array.from(list.children);
  const source = items.indexOf(handle.parentElement);
  const moving = selected.has(ids[source]) ? new Set(selected) : new Set([ids[source]]);
  const preview = document.createElement('div');
  preview.className = 'trip-drag-preview';
  preview.textContent = moving.size > 1 ? moving.size + ' trips' : items[source].querySelector('h3').textContent;
  const horizontal = items[0].offsetLeft !== items[1].offsetLeft;
  const { pointerId, clientX: startX, clientY: startY } = event;
  let x = startX, y = startY, target = -1, frame;
  const listeners = new AbortController();
  const options = { signal: listeners.signal };

  function position() {
    preview.style.left = Math.max(8, Math.min(x - preview.offsetWidth / 2, innerWidth - preview.offsetWidth - 8)) + 'px';
    preview.style.top = (y > 76 ? y - 64 : y + 20) + 'px';
    const hit = document.elementFromPoint(x, y);
    const item = hit?.closest('.trip-item');
    let next = items.indexOf(item);
    // Include the gutters between cards so a drop on the marker also works.
    if (hit === list) {
      let distance = Infinity;
      items.forEach((node, i) => {
        const rect = node.getBoundingClientRect();
        const d = Math.hypot(Math.max(rect.left - x, x - rect.right, 0), Math.max(rect.top - y, y - rect.bottom, 0));
        if (d < distance) { distance = d; next = i; }
      });
    }
    if (moving.has(ids[next])) next = -1;
    if (next === target) return;
    items[target]?.removeAttribute('data-drop');
    target = next;
    if (target >= 0) items[target].dataset.drop = horizontal
      ? (target < source ? 'left' : 'right') : (target < source ? 'top' : 'bottom');
  }

  function follow() {
    if (!handle.isConnected) return finish();
    const bar = $('#tripSelection').getBoundingClientRect();
    const top = bar.top <= 1 ? bar.bottom : 0;
    const speed = y < top + 64 ? -12 : y > innerHeight - 64 ? 12 : 0;
    if (speed) window.scrollBy(0, speed);
    position();
    frame = requestAnimationFrame(follow);
  }

  function finish(e) {
    if (e && e.pointerId !== pointerId) return;
    listeners.abort();
    cancelAnimationFrame(frame);
    if (handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId);
    if (e?.type === 'pointerup' && preview.isConnected) {
      x = e.clientX;
      y = e.clientY;
      position();
    }
    preview.remove();
    items[target]?.removeAttribute('data-drop');
    items.forEach(item => item.classList.remove('trip-dragging'));
    if (e?.type === 'pointerup' && target >= 0) saveOrder(dropTrips(ids, moving, ids[source], ids[target]));
  }

  handle.setPointerCapture(pointerId);
  handle.addEventListener('pointermove', e => {
    if (e.pointerId !== pointerId) return;
    x = e.clientX;
    y = e.clientY;
    if (preview.isConnected || Math.hypot(x - startX, y - startY) < 6) return;
    items.forEach((item, i) => item.classList.toggle('trip-dragging', moving.has(ids[i])));
    document.body.append(preview);
    follow();
  }, options);
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) handle.addEventListener(type, finish, options);
  window.addEventListener('blur', () => finish(), options);
  window.addEventListener('keydown', e => { if (e.key === 'Escape') finish(); }, options);
}

function renderHome(journals, editing = false, selected = new Set()) {
  const ordered = orderedTrips(journals);
  const samples = !journals.length;
  const lastYear = journals.flatMap(j => j.years).filter(y => y && +y < new Date().getFullYear()).sort().at(-1);
  show('#yearReview', lastYear);
  if (lastYear) {
    $('#yearReview').href = '#wrapped/' + lastYear;
    $('#yearReview span').textContent = 'Your ' + lastYear + ' Travel Wrapped';
  }
  $('#listHeading').textContent = samples ? 'Sample trips' : 'My trips';
  const edit = $('#editTrips');
  edit.hidden = samples;
  edit.textContent = editing ? 'Done' : 'Edit';
  edit.classList.toggle('primary', editing);
  edit.onclick = () => renderHome(journals, !editing);
  $('#tripSearch').oninput = () => renderHome(journals, editing);
  show('#tripSearchBox', !samples);
  show('#sampleHint', samples);
  const query = $('#tripSearch').value.trim().toLowerCase();
  const visible = samples ? SAMPLES.map(sampleJournal) : ordered.filter(({ trip }) =>
    [trip.name, ...(trip.destinations || []), ...(trip.companions || [])].join(' ').toLowerCase().includes(query)
  );
  const list = $('#tripList');
  list.replaceChildren();
  const ids = visible.map(({ trip }) => trip.id);
  const updateSelection = () => {
    $('#tripSelection').hidden = !selected.size;
    $('#selectionCount').textContent = selected.size + ' selected';
    $('#deleteSelected').hidden = selected.size !== 1;
    $('#moveEarlier').disabled = !ids.some((id, i) => i > 0 && selected.has(id) && !selected.has(ids[i - 1]));
    $('#moveLater').disabled = !ids.some((id, i) => i < ids.length - 1 && selected.has(id) && !selected.has(ids[i + 1]));
  };
  const saveOrder = moved => {
    // A filtered move only changes the positions occupied by matching trips.
    const matches = new Set(ids);
    let index = 0;
    const order = ordered.map(({ trip }) => matches.has(trip.id) ? moved[index++] : trip.id);
    lastValueSet('tripOrder', order.join(','));
    renderHome(journals, editing, selected);
  };
  list.onpointerdown = editing && ids.length > 1
    ? event => startTripDrag(event, ids, selected, saveOrder) : null;
  const move = direction => saveOrder(moveTrips(ids, selected, direction));
  $('#moveEarlier').onclick = () => move(-1);
  $('#moveLater').onclick = () => move(1);
  $('#clearSelection').onclick = () => renderHome(journals, editing);
  $('#deleteSelected').onclick = () => {
    if (selected.size === 1) openDeletion([...selected][0]);
  };
  updateSelection();
  if (!visible.length) list.innerHTML = empty('search', 'No matching trips', 'Try a different trip name, place or companion.');
  for (const { trip, bundle } of visible) {
    const count = Object.values(bundle).reduce((sum, rows) => sum + rows.length, 0);
    const destination = trip.destinations?.[0];
    const card = document.createElement('a');
    card.href = `#trip/${trip.id}`;
    card.className = 'trip-card';
    card.innerHTML = `
      <div class="card-cover">
        <img alt="">
        ${destination ? `<span class="place">${icon('map-pin')} ${escapeHtml(destination)}</span>` : ''}
      </div>
      <div class="card-body">
        <h3>${escapeHtml(trip.name)}</h3>
        <div class="date">${icon('calendar-days')} ${dateRange(trip.startDate, trip.endDate)}</div>
        <div class="card-stats">
          <span>${icon('book-open')} ${count} ${count === 1 ? 'entry' : 'entries'}</span>
          <span>${icon('wallet')} ${money(spending(bundle).total, trip.currency)}</span>
          ${icon('arrow-right')}
        </div>
      </div>`;
    card.querySelector('img').loading = 'lazy';
    card.querySelector('img').src = trip.cover || bundle.activities.find(a => a.photo)?.photo || 'assets/alpine.webp';
    if (!editing) {
      list.append(card);
      continue;
    }
    const item = document.createElement('div');
    item.className = 'trip-item';
    const label = document.createElement('label');
    label.className = 'trip-check';
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = selected.has(trip.id);
    box.setAttribute('aria-label', 'Select ' + trip.name);
    box.onchange = () => {
      if (box.checked) selected.add(trip.id);
      else selected.delete(trip.id);
      updateSelection();
    };
    label.append(box);
    if (ids.length > 1) {
      const grip = document.createElement('span');
      grip.className = 'trip-grip';
      grip.title = 'Drag to reorder';
      grip.setAttribute('aria-hidden', 'true');
      item.append(grip);
    }
    item.append(label, card);
    list.append(item);
  }
}

function renderTrip({ trip, bundle }, page) {
  $('#currentTripName').textContent = trip.name;
  const cover = trip.cover || bundle.activities.find(a => a.photo)?.photo;
  $('#tripCover').style.backgroundImage = cover ? `url("${cover}")` : '';
  const meta = [
    [icon('calendar-days'), dateRange(trip.startDate, trip.endDate)],
    [icon('map-pin'), trip.destinations?.join(', ')],
    [icon('wallet'), money(spending(bundle).total, trip.currency)],
    [icon('cloud'), trip.syncMode === 'cloud' ? (hasSessionKey() ? 'Cloud enabled' : 'Sync locked') : '']
  ];
  $('#tripMeta').innerHTML = meta.filter(([, text]) => text).map(([svg, text]) =>
    `<span>${svg} ${escapeHtml(text)}</span>`).join('');
  show('#tripActions', !trip.sample);
  show('#sampleActions', trip.sample);
  show('#collectionTools', page === 'expenses');
  show('#addEntry', page !== 'plan');
  show('#planner', page === 'plan');
  show('#sampleEdit', trip.sample && page !== 'plan');
  if (page === 'plan') renderPlanner(trip);
  $('#collectionAdd').textContent = page === 'photos' ? '+ Import photos' : '+ Add expense';
  $('#collectionAdd').onclick = () => {
    openEntry();
    if (page === 'photos') showTab('autofill');
    else $('#activityCost').focus();
  };
  const strip = $('#dayStrip');
  strip.replaceChildren();
  if (page === 'timeline' && trip.startDate && trip.endDate) {
    const date = calendarDate(trip.startDate);
    const end = calendarDate(trip.endDate);
    const counts = new Map();
    for (const {day} of timeline(bundle)) counts.set(day, 1 + (counts.get(day) || 0));
    const format = new Intl.DateTimeFormat('en', { month:'short', day:'numeric' });
    // Long or open-ended trips can pick any date in the entry editor.
    while (date <= end && strip.childElementCount < 90) {
      const day = localTime(date).slice(0,10);
      const button = document.createElement('button');
      button.setAttribute('aria-label', 'Add entry on ' + day);
      const n = counts.get(day);
      button.innerHTML = '<b>' + format.format(date) + '</b><small>' +
        (n ? n + (n === 1 ? ' entry' : ' entries') : '+ Add') + '</small>';
      button.onclick = () => openEntry(null, day);
      strip.append(button);
      date.setDate(date.getDate()+1);
    }
  }
  $('#tripTabs').innerHTML = [['timeline', 'Timeline'], ['plan', 'Plan'], ['photos', 'Photos'], ['expenses', 'Expenses']]
    .map(([key, text]) => `<a href="#trip/${trip.id}/${key}" ${key === page ? 'aria-current="page"' : ''}>${text}</a>`).join('');
  show('#timeline', page === 'timeline');
  if (page === 'timeline') renderTimeline({ trip, bundle });
}

function groupVisits(entries) {
  const groups = [];
  for (const item of entries) {
    const group = groups.at(-1);
    const start = group?.[0];
    const a = start?.data, b = item.data;
    if (start && a.id != null && b.id != null && item.day === start.day && a.category === 'visit' && b.category === 'visit' &&
        a.source === 'auto' && b.source === 'auto' && a.photo && b.photo && a.text === b.text &&
        a.cost == null && b.cost == null && !a.rating && !b.rating && !a.duration && !b.duration &&
        item.date - start.date <= STOP_TIME_GAP_MS &&
        haversineMeters(a.lat,a.lng,b.lat,b.lng) <= STOP_DIST_M) group.push(item);
    else groups.push([item]);
  }
  return groups;
}

function renderTimeline({ trip, bundle }) {
  const entries = timeline(bundle);
  show('.filters', entries.length);

  const filter = $('#entryFilter').value;
  const query = $('#entrySearch').value.trim();
  const visible = entries.filter(item => matchesEntry(item, filter, query));
  // Collapse consecutive photos at one stop into a strip, keeping each
  // image independently editable and available to the photo viewer.
  const groups = groupVisits(visible);
  renderJourneyTags(groups.map(group=>group[0]), trip);
  const container = $('#entryTimeline');
  container.replaceChildren();
  if (!entries.length) {
    container.innerHTML = empty('notebook-pen', 'Start your timeline', 'Log a visit, a journey, a local ride or a stay. You can also import photos with Auto-fill.');
    return;
  }
  const reverse = $('#entryOrder').value === 'newest';
  if (reverse) groups.reverse();
  let day;
  for (const group of groups) {
    if (reverse) group.reverse();
    const item = group[0];
    if (item.day !== day) {
      day = item.day;
      const heading = document.createElement('h3');
      heading.textContent = item.date.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
      const add = document.createElement('button');
      add.textContent = '+ Add';
      add.setAttribute('aria-label','Add entry for ' + item.day);
      add.onclick = () => openEntry(null, item.day);
      heading.append(add);
      container.append(heading);
    }
    if (group.length === 1) container.append(entryCard(item, trip));
    else {
      const block = document.createElement('section');
      block.className = 'visit-set';
      const title = document.createElement('strong');
      title.textContent = item.data.text + ' · ' + group.length + ' photos';
      const album = document.createElement('div');
      album.className = 'album';
      for (const entry of group) {
        const tile = document.createElement('div');
        const edit = document.createElement('button');
        edit.className = 'icon-btn';
        edit.innerHTML = icon('pencil');
        edit.setAttribute('aria-label','Edit visit at ' + entry.date.toLocaleTimeString());
        edit.onclick = () => openEntry(entry);
        const remove = document.createElement('button');
        remove.className = 'icon-btn';
        remove.innerHTML = icon('trash-2');
        remove.setAttribute('aria-label','Delete visit at ' + entry.date.toLocaleTimeString());
        remove.onclick = () => deleteEntry(entry);
        tile.append(photoButton(trip,entry.data),edit,remove);
        album.append(tile);
      }
      block.append(title,album);
      container.append(block);
    }
  }
  if (!day) container.innerHTML = empty('search', 'No matching entries', 'Try a different search or filter.');
}

function describeEntry({ type, data: d, date }) {
  const label = (options, value) => options.find(opt => opt.value === value)?.label;
  let title, tags, kind;
  if (type === 'activity') {
    kind = label(ACTIVITY_CATEGORIES, d.category) || 'Activity';
    title = d.text;
    tags = [label(DURATIONS, d.duration)];
  } else if (type === 'transit') {
    kind = label(TRANSIT_MODES, d.mode) || 'Transit';
    title = `${d.from} → ${d.to}`;
    tags = [d.carrier, d.number, label(FARE_CLASSES, d.fareClass), d.arriveTime && formatDuration(new Date(d.arriveTime) - date)];
  } else if (type === 'local') {
    kind = 'Local ride';
    title = label(LOCAL_MODES, d.mode) || 'Ride';
    tags = [d.from && d.to && (d.from + ' → ' + d.to)];
  } else {
    kind = 'Lodging';
    title = d.name || 'Where did you stay?';
    const n = nightsBetween(d.checkIn, d.checkOut);
    tags = [n && `${n} night${n === 1 ? '' : 's'}`, label(ROOM_TYPES, d.roomType), ...(d.amenities || [])];
  }
  return { title, kind, tags };
}

function entryCard(item, trip) {
  const { type, data: d, date, draft } = item;
  const { kind, title, tags } = describeEntry(item);
  const clock = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const article = document.createElement('article');
  article.className = `entry-card ${type}${draft ? ' draft' : ''}`;
  const stamp = type === 'stay' ? dateRange(d.checkIn, d.checkOut) : clock;
  article.innerHTML = `
    <div class="entry-badge">${icon(['local','transit'].includes(type) ? transport(d.mode).icon || 'car' : ENTRY_TYPES[type].icon)}</div>
    <div class="entry-content">
      <div class="entry-meta">${kind} · ${stamp} ${draft ? '<span class="badge">To review</span>' : ''}</div>
      ${title ? `<p>${escapeHtml(title)}</p>` : ''}
      ${d.note ? `<p>${escapeHtml(d.note)}</p>` : ''}
      <div class="tags">
        ${tags.filter(Boolean).map(text => `<span>${escapeHtml(text)}</span>`).join('')}
        ${d.rating ? `<span class="stars">${'★'.repeat(d.rating)}</span>` : ''}
        ${d.lat != null ? `<a href="https://maps.google.com/?q=${d.lat},${d.lng}" target="_blank" rel="noopener">${icon('map-pin')} Map</a>` : ''}
        ${d.phone ? `<a href="tel:${encodeURIComponent(d.phone)}">${icon('phone')} ${escapeHtml(d.phone)}</a>` : ''}
      </div>
    </div>
    <div class="entry-side">
      <strong>${d.cost == null ? '' : d.cost === 0 ? 'Free' : money(entryAmount(d), trip.currency)}</strong>
      ${trip.sample ? '' : `<div class="actions">
        <button class="edit icon-btn" aria-label="${draft ? 'Review' : 'Edit'} entry">${icon('pencil')}</button>
        <button class="remove icon-btn" aria-label="Delete entry">${icon('trash-2')}</button></div>`}
    </div>`;
  if (d.photo) article.append(photoButton(trip, d));
  if (!trip.sample) {
    article.querySelector('.edit').onclick = () => openEntry(item);
    article.querySelector('.remove').onclick = () => deleteEntry(item);
  }
  return article;
}

// Only a deliberate horizontal gesture changes items. Ignore pinches,
// cancelled gestures and vertical movement while scrolling a caption.
function onSwipe(surface, change, tap) {
  let start;
  surface.onpointerdown = event => {
    start = event.isPrimary && event.button === 0 ? event : null;
    if (start) surface.setPointerCapture(event.pointerId);
  };
  surface.onpointercancel = () => { start = null; };
  surface.onpointerup = event => {
    if (!start || event.pointerId !== start.pointerId) return;
    const dx = event.clientX - start.clientX;
    const dy = event.clientY - start.clientY;
    start = null;
    if (Math.abs(dx) > 35 && Math.abs(dx) > Math.abs(dy)) change(dx < 0 ? 1 : -1);
    else if (Math.hypot(dx, dy) < 12) tap?.();
  };
}

function photoButton(trip, activity) {
  const button = document.createElement('button');
  button.className = 'photo';
  const image = new Image();
  image.loading = 'lazy';
  image.alt = activity.text || trip.name;
  image.src = activity.photo;
  button.append(image);
  button.dataset.tripName = trip.name;
  button.dataset.caption = activity.text || '';
  button.onclick = () => openPhoto(button);
  return button;
}

function openPhoto(button) {
  const dialog = $('#photoDialog');
  const image = $('#fullPhoto');
  const photos = Array.from(button.closest('#collectionBody, #entryTimeline').querySelectorAll('.photo'));
  let index = photos.indexOf(button);
  function advance(step) {
    index = (index + step + photos.length) % photos.length;
    const item = photos[index];
    const preview = item.querySelector('img');
    image.src = preview.src;
    image.alt = preview.alt;
    $('#photoDialogTitle').textContent = item.dataset.tripName;
    $('#photoCaption').textContent = item.dataset.caption;
    $('#photoPosition').textContent = `${index + 1} / ${photos.length}`;
    dialog.scrollTop = 0;
  }
  show('#photoControls', photos.length > 1);
  $('#prevPhoto').onclick = () => advance(-1);
  $('#nextPhoto').onclick = () => advance(1);
  dialog.onkeydown = e => {
    if (e.key === 'ArrowLeft') advance(-1);
    if (e.key === 'ArrowRight') advance(1);
  };
  onSwipe(image, advance);
  advance(0);
  dialog.showModal();
  dialog.onclose = () => {
    image.removeAttribute('src');
    photos.length = 0;
  };
}

function renderCollection(journals, page) {
  const container = $('#collectionBody');
  disposePlaces();
  container.replaceChildren();
  $('#photoViews').hidden = page !== 'photos';
  if (page === 'photos') {
    const places = location.hash === '#places' || location.hash.endsWith('/places');
    const root = current ? '#trip/' + current.trip.id + '/' : '#';
    showLinkedAlbum(current?.trip);
    for (const [selector,key] of [['#viewGallery','photos'],['#viewPlaces','places']]) {
      const button = $(selector);
      button.setAttribute('aria-pressed', String(places === (key === 'places')));
      button.onclick = () => { location.hash = root + key; };
    }
    $('#wholeAlbum').onclick = () => {
      if (current) { openEntry(); showTab('autofill'); }
      else openAlbum();
      $('#albumOptions').open = true;
    };
    if (places) return renderPlaces(container, journals);
    for (const { trip, bundle } of journals) {
      const photos = bundle.activities.filter(a => a.photo).reverse();
      if (!photos.length) continue;
      const album = document.createElement('div');
      album.className = 'album';
      for (const activity of photos) album.append(photoButton(trip, activity));
      if (!current) container.append(tripLink(trip));
      container.append(album);
    }
  } else {
    // Keep trip currencies separate, with per-night stays counted in full.
    for (const { trip, bundle } of journals) {
      const { amounts, total } = spending(bundle);
      const summary = document.createElement('article');
      summary.className = 'expenses';
      const format = amount => money(amount, trip.currency);
      if (!current) summary.append(tripLink(trip));
      const left = (trip.budget || 0) - total;
      summary.insertAdjacentHTML('beforeend', `
        <div class="spend"><span>Total spent · ${escapeHtml(trip.currency || 'USD')}</span><b>${format(total)}</b></div>
        ${trip.budget ? `<div class="budget">${format(Math.abs(left))} ${left < 0 ? 'over' : 'left of'} ${format(trip.budget)} budget</div>` : ''}
        ${Object.entries(amounts).map(([type, amount]) => `
          <div class="breakdown ${type}">
            <span>${icon(ENTRY_TYPES[type].icon)} ${ENTRY_TYPES[type].label}</span>
            <progress value="${amount}" max="${total || 1}"></progress><strong>${format(amount)}</strong>
          </div>`).join('')}`);
      container.append(summary);
    }
  }
  if (!container.childElementCount) {
    container.innerHTML = page === 'photos'
      ? empty('images', 'No photos yet', 'Add a photo to a visit to see it here.')
      : empty('wallet', 'No trips yet', 'Create a trip to start tracking expenses.');
    if (!current) container.querySelector('.empty').insertAdjacentHTML('beforeend', '<a href="#trips">Go to my trips →</a>');
  }
}

function tripLink(trip) {
  const link = document.createElement('a');
  link.href = `#trip/${trip.id}`;
  link.className = 'trip-link';
  link.textContent = trip.name;
  link.insertAdjacentHTML('beforeend', icon('arrow-right'));
  return link;
}
