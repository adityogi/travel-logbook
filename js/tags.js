// The rail always runs from earliest to latest, even with the list reversed.
function renderJourneyTags(items, trip) {
  const rail = $('#tagRail'), strip = $('#tagScroll'), toggle = $('#tagsToggle');
  show('#tagsToggle', items.length);
  show('#tagShelf', items.length && toggle.getAttribute('aria-expanded') !== 'false');
  rail.replaceChildren();
  strip.scrollLeft = 0;
  if (!items.length) return;
  toggle.onclick = () => {
    const open = toggle.getAttribute('aria-expanded') !== 'true';
    toggle.setAttribute('aria-expanded', open);
    show('#tagShelf', open);
  };
  $('#pauseTags').onclick = event => {
    const paused = rail.classList.toggle('paused');
    event.currentTarget.setAttribute('aria-pressed', paused);
    event.currentTarget.textContent = paused ? 'Resume motion' : 'Pause motion';
  };
  for (const dir of [-1,1]) {
    $(dir === 1 ? '#nextTags' : '#prevTags').onclick = () => {
      strip.scrollBy({left: dir * Math.max(164, strip.clientWidth - 164)});
    };
  }
  const fragment = document.createDocumentFragment();
  items.forEach((item, i) => {
    const {date, data: d, type} = item;
    const {title, tags, kind} = describeEntry(item);
    const ride = type === 'local' || type === 'transit';
    const heading = (type === 'local' ? tags[0] : title) || trip.name;
    const label = ride ? transport(d.mode).label : kind;
    const stamp = date.toLocaleDateString(undefined, {month:'short', day:'numeric', year:'numeric'});
    const time = type === 'stay' ? dateRange(d.checkIn,d.checkOut) : date.toLocaleTimeString([], {hour:'numeric',minute:'2-digit'});
    const details = [time, ...(type === 'local' ? [] : tags), d.note, d.cost != null && money(d.cost, trip.currency)].filter(Boolean);
    const button = document.createElement('button');
    button.className = 'trip-tag';
    button.type = 'button';
    button.style.setProperty('--length', [46,60,39,54,44][i%5] + 'px');
    button.style.setProperty('--duration', (3.6 + (i%4)*.37) + 's');
    button.style.animationDelay = -i*1.27 + 's';
    button.style.setProperty('--ribbon', 'var(--sw' + [1,3,2,4,0][i%5] + ')');
    button.setAttribute('aria-pressed', 'false');
    button.innerHTML = `
      <span class="lanyard"></span>
      <span class="tag-flip">
        <span class="tag-face">
          <span class="tag-symbol">${icon(ride ? transport(d.mode).icon || 'car' : ENTRY_TYPES[type].icon)}</span>
          <small>${escapeHtml(label)}</small>
          <strong>${escapeHtml(heading)}</strong>
          <span class="tag-date">${escapeHtml(stamp)}</span>
          <span class="barcode" aria-hidden="true"></span>
        </span>
        <span class="tag-face tag-back">
          <small>№ ${String(i+1).padStart(3,'0')}</small>
          <strong>${escapeHtml(heading)}</strong>
          <span>${escapeHtml(details.join(' · '))}</span>
        </span>
      </span>`;
    if (d.photo) {
      const img = document.createElement('img');
      img.alt = '';
      img.loading = 'lazy';
      img.src = d.photo;
      button.querySelector('.tag-symbol').replaceChildren(img);
    }
    const flip = back => {
      button.setAttribute('aria-pressed', back);
      button.setAttribute('aria-label', [stamp, label, heading, back ? details.join(', ') : 'Flip for details'].join(' · '));
    };
    flip(false);
    button.onclick = () => flip(button.getAttribute('aria-pressed') !== 'true');
    fragment.append(button);
  });
  rail.append(fragment);
}
