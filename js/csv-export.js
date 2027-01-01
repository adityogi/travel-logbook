// Use calendar dates for stays and keep expenses numeric for spreadsheets.
// User-supplied notes must be treated as text, even if they resemble a formula.
function csvEscape(value) {
  let str = value == null ? '' : String(value);
  if (typeof value === 'string' && /^\s*[=+\-@]/.test(str)) str = "'" + str;
  return /[",\r\n]/.test(str) ? '"' + str.replace(/"/g, '""') + '"' : str;
}

function buildTripCsv(trip, bundle) {
  const rows = [['Date', 'Time', 'Type', 'Description', 'Location', 'Cost', 'Currency', 'Notes']];
  for (const { type, data: d, date, day } of timeline(bundle)) {
    let description, details;
    switch (type) {
      case 'activity':
        description = d.text || ACTIVITY_CATEGORIES.find(c => c.value === d.category)?.label || 'Activity';
        details = [d.category, d.duration, d.rating && '★'.repeat(d.rating)];
        break;
      case 'transit':
        description = `${d.from} → ${d.to}`;
        details = [d.mode, d.carrier, d.number, d.fareClass, d.note];
        break;
      case 'local':
        description = LOCAL_MODES.find(m => m.value === d.mode)?.label || 'Ride';
        details = [d.from && d.to && (d.from + ' → ' + d.to)];
        break;
      case 'stay':
        description = d.name || 'Stay';
        details = [d.roomType, d.checkOut && `check-out ${d.checkOut.slice(0, 10)}`,
          d.costMode === 'perNight' && d.cost != null && `${d.cost} per night`];
        break;
    }
    const location = d.lat != null ? `${d.lat.toFixed(5)}, ${d.lng.toFixed(5)}` : '';
    const labels = { activity: 'Activity', transit: 'Transit', local: 'Local transport', stay: 'Lodging' };
    rows.push([day, type === 'stay' ? '' : localTime(date).slice(11), labels[type], description,
      location, d.cost == null ? '' : entryAmount(d), trip.currency || 'USD', details.filter(Boolean).join(' · ')]);
  }
  return rows.map(row => row.map(csvEscape).join(',')).join('\r\n');
}
