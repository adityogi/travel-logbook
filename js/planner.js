// Plans live with the trip. Only saved journal entries count towards travel stats.
async function changePlan(id, before, after) {
  const trip = await db.trips.get(id);
  if (!trip) throw Error('Trip no longer available.');
  const plan = trip.plan || [];
  if (before) {
    const at = plan.findIndex(row => row.uid === before.uid);
    if (at < 0 || Object.keys(before).some(key => plan[at][key] !== before[key])) {
      throw Error('This plan changed. Reopen the trip to refresh it.');
    }
    if (after) plan[at] = after;
    else plan.splice(at, 1);
  } else plan.push(after);
  await db.trips.update(id, { plan });
}

function planCalendar(items, now = new Date()) {
  const stamp = now.toISOString().replace(/[-:]/g,'').split('.')[0] + 'Z';
  const lines = ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Travel Logbook//Itinerary//EN'];
  for (const item of items) {
    if (!item.day || item.kind !== 'stop') continue;
    const title = item.text.replace(/[\\;,]/g, '\\$&').replace(/\r\n?|\n/g, '\\n');
    lines.push('BEGIN:VEVENT', 'UID:' + item.uid + '@travel-logbook', 'DTSTAMP:' + stamp,
      'DTSTART;VALUE=DATE:' + item.day.replaceAll('-', ''), 'SUMMARY:' + title, 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  // Calendar lines are limited by UTF-8 byte length, including the continuation space.
  const encoder = new TextEncoder();
  return lines.map(line => {
    let result = '', size = 0;
    for (const char of line) {
      const bytes = encoder.encode(char).length;
      if (size + bytes > 75) { result += '\r\n '; size = 1; }
      result += char;
      size += bytes;
    }
    return result;
  }).join('\r\n') + '\r\n';
}

function renderPlanner(trip) {
  show('#planSample', trip.sample);
  show('#planBody', true);
  const form = $('#planForm'), kind = $('#planKind'), text = $('#planText'), day = $('#planDay');
  const submit = $('#planSubmit'), cancel = $('#planCancel'), list = $('#planItems');
  const today = localTime(Date.now()).slice(0,10);
  let editing = null;
  function edit(item) {
    editing = item;
    kind.value = item?.kind || 'stop';
    kind.disabled = !!item;
    text.value = item?.text || '';
    day.value = item?.day || '';
    submit.textContent = item ? 'Save' : 'Add';
    cancel.hidden = !item;
    kind.onchange();
  }
  kind.onchange = () => {
    $('#planWhen').hidden = kind.value === 'task';
    text.placeholder = kind.value === 'task' ? 'Pack a charger' : 'Visit a temple';
  };
  cancel.onclick = () => edit(null);
  edit(null);

  const items = trip.plan || [];
  async function save(before, after) {
    if (submit.disabled || current?.trip !== trip) return;
    submit.disabled = true;
    try {
      if (trip.sample) return await copySample(id => changePlan(id, null, after), '/plan');
      await db.transaction('rw', db.trips, () => changePlan(trip.id, before, after));
      syncAfterSave(trip.id);
      if (current?.trip === trip) {
        if (before) {
          const at = items.indexOf(before);
          if (after) items[at] = after;
          else items.splice(at, 1);
        } else items.push(after);
        trip.plan = items;
        if (editing === before && (!before || !after || before.done === after.done)) edit(null);
        else if (editing === before) editing = after;
        draw();
      }
    } catch (error) { notify(error.message); draw(); }
    finally { submit.disabled = false; }
  }
  form.onsubmit = event => {
    event.preventDefault();
    if (!text.value.trim()) return text.focus();
    if (kind.value === 'stop' && day.value && day.value.length !== 10) return notify('Choose a four-digit year.');
    save(editing, { uid:editing?.uid || Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2,'0')).join(''), kind:kind.value, text:text.value.trim(),
      day:kind.value === 'task' ? '' : day.value, done:editing?.done || false });
  };
  $('#planExport').onclick = () => saveFile(new Blob([planCalendar(items)], {type:'text/calendar;charset=utf-8'}), 'Itinerary.ics');

  function draw() {
    list.replaceChildren();
    const tasks = items.filter(i => i.kind === 'task');
    const dated = items.filter(i => i.day);
    $('#planCount').textContent = items.length
      ? dated.length + ' scheduled · ' + items.filter(i => i.kind === 'stop' && !i.day).length +
        ' ideas · ' + tasks.filter(i => i.done).length + '/' + tasks.length + ' tasks done'
      : 'Add a stop with a date, leave it blank for ideas, or start a checklist.';
    $('#planExport').hidden = !dated.length;
    const days = [...new Set(dated.map(i => i.day))].sort();
    for (const key of [...days, 'ideas', 'tasks']) {
      const group = items.filter(i => (i.kind === 'task' ? 'tasks' : i.day || 'ideas') === key);
      if (!group.length) continue;
      const heading = document.createElement('h3');
      heading.textContent = key === 'tasks' ? 'Checklist' : key === 'ideas' ? 'Ideas' :
        (key === today ? 'Today · ' : '') + dateRange(key);
      list.append(heading);
      for (const item of group) {
        const row = document.createElement('div');
        row.className = 'plan-row';
        const label = document.createElement('label');
        label.textContent = item.text;
        row.append(label);
        function action(title, handler) {
          const button = document.createElement('button');
          button.textContent = title;
          button.onclick = handler;
          row.append(button);
        }
        if (item.kind === 'task') {
          const check = document.createElement('input');
          check.type = 'checkbox';
          check.checked = item.done;
          check.onchange = () => save(item, {...item, done:check.checked});
          label.prepend(check);
        } else if (!item.done) {
          action('Log visit', () => {
            openEntry(null, item.day || today);
            entryDraft.plannedStop = item;
            $('#entryText').value = item.text;
            show('#entryTabs', false);
          });
        } else label.textContent += ' · Logged';
        action('Edit', () => { edit(item); text.focus(); form.scrollIntoView({block:'center'}); });
        action('Remove', async () => {
          if (await ask('Remove from plan?', item.text + ' — journal entries will stay.', 'Remove')) await save(item, null);
        });
        list.append(row);
      }
    }
  }
  draw();
}
