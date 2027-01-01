// A printable journal with embedded photos, no scripts and no external assets.
function buildShareableHtml(trip, bundle) {
  const items = timeline(bundle);
  const currency = trip.currency || 'USD';
  const meta = [
    trip.destinations?.join(', '),
    (trip.startDate || trip.endDate) && dateRange(trip.startDate, trip.endDate),
    trip.companions?.length && `with ${trip.companions.join(', ')}`
  ].filter(Boolean).map(escapeHtml).join(' · ');
  const highlights = bundle.activities.filter(a => a.rating >= 4).sort((a, b) => b.rating - a.rating).slice(0, 5);
  const { amounts, total } = spending(bundle);
  const summary = Object.entries(amounts).filter(([, amount]) => amount > 0).map(([type, amount]) =>
    `<div>${ENTRY_TYPES[type].label}<b>${money(amount, currency)}</b></div>`).join('');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${escapeHtml(trip.name)} — Trip journal</title>
<style>
  body { max-width: 700px; padding: 40px 20px; margin: auto; color: #15383a; background: #faf9f5;
         font: 16px/1.6 system-ui,sans-serif; overflow-wrap: anywhere; }
  h1,h2 { font-family: Georgia,serif; line-height: 1.2; letter-spacing: -.03em; margin: 0 0 12px; }
  h1 { font-size: clamp(2rem, 7vw, 3.8rem); }
  header, footer, time { color: #566a69; font-size: .9rem; }
  header { margin-bottom: 28px; }
  small { display: block; font-weight: bold; color: #ae3413; letter-spacing: .1em; margin-bottom: 12px; }
  img { width: 100%; border-radius: 15px; display: block; margin: 16px 0; }
  section { border: 1px solid #dce3db; border-radius: 16px; background: #fff; padding: 20px; margin-bottom: 20px; }
  section div { display: flex; justify-content: space-between; gap: 12px; margin-top: 5px; }
  .total { border-top: 1px solid #dce3db; padding-top: 10px; margin-top: 10px; }
  article { padding: 24px 0; border-bottom: 1px solid #dce3db; break-inside: avoid; }
  p { margin: 8px 0; white-space: pre-wrap; }
  a { margin-right: 14px; }
  a, .tags { color: #12665c; font-size: .9rem; }
  footer { margin: 30px 0; text-align: center; }
</style>
</head>
<body>
  <header>
    <small>TRAVEL LOGBOOK · ${items.length} ${items.length === 1 ? 'ENTRY' : 'ENTRIES'}</small>
    <h1>${escapeHtml(trip.name)}</h1>
    ${meta}
    ${trip.cover ? `<img src="${trip.cover}" alt="">` : ''}
  </header>
  ${summary ? `<section><h2>Trip spend</h2>${summary}
    <div class="total">Total<b>${money(total, currency)}</b></div></section>` : ''}
  ${highlights.length ? `<section><h2>Highlights</h2>${highlights.map(a =>
    `<p>${'★'.repeat(a.rating)} ${escapeHtml(a.text || 'Photo')}</p>`).join('')}</section>` : ''}
  ${items.map(item => renderStaticCard(item, currency)).join('\n') || '<p>No entries yet.</p>'}
  <footer>Made with Travel Logbook</footer>
</body>
</html>`;
}

function renderStaticCard(item, currency) {
  const { data: d, type, date } = item;
  const { title, kind, tags } = describeEntry(item);
  if (type === 'activity' || type === 'transit') tags.unshift(kind);
  if (d.cost != null) tags.push(d.cost === 0 ? 'Free' : money(entryAmount(d), currency));
  if (d.rating) tags.push('★'.repeat(d.rating));
  return `<article>
    <time>${type === 'stay' ? dateRange(d.checkIn, d.checkOut) : date.toLocaleString()}</time>
    ${d.photo ? `<img src="${d.photo}" alt="">` : ''}
    ${title ? `<p>${escapeHtml(title)}</p>` : ''}
    ${d.note ? `<p>${escapeHtml(d.note)}</p>` : ''}
    <p class="tags">${tags.filter(Boolean).map(escapeHtml).join(' · ')}</p>
    ${d.lat != null ? `<a href="https://maps.google.com/?q=${d.lat},${d.lng}" target="_blank" rel="noopener">View location</a>` : ''}
    ${d.phone ? `<a href="tel:${encodeURIComponent(d.phone)}">${escapeHtml(d.phone)}</a>` : ''}
  </article>`;
}
