// Streaks count days with journal entries, never the gap between two trips.
function yearInReview(events, year) {
  const days = new Map(), modes = new Map(), months = Array(12).fill(0), weekdays = Array(7).fill(0);
  for (const {day, mode} of events) {
    if (day.slice(0,4) !== year) continue;
    const date = new Date(day + 'T00:00Z');
    if (!Number.isFinite(+date)) continue;
    const ordinal = Math.floor(+date / 86400000);
    days.set(ordinal, (days.get(ordinal) || 0) + 1);
    weekdays[date.getUTCDay()]++;
    months[date.getUTCMonth()]++;
    if (mode) modes.set(mode, (modes.get(mode) || 0) + 1);
  }
  let last, streak = 0, run = 0;
  for (const day of [...days.keys()].sort((a,b) => a - b)) {
    run = day === last + 1 ? run + 1 : 1;
    last = day;
    streak = Math.max(streak, run);
  }
  const best = values => values.indexOf(Math.max(...values));
  const month = days.size ? 'January February March April May June July August September October November December'.split(' ')[best(months)] : '—';
  const weekday = days.size ? 'Sun Mon Tue Wed Thu Fri Sat'.split(' ')[best(weekdays)] : '—';
  return { days, streak, month, weekday, months, modes: [...modes].sort((a,b) => b[1]-a[1]) };
}

function renderWrapped(year, stats, mode, sample) {
  const canvas = $('#wrapCanvas');
  const summary = $('#wrapSummary');
  const data = yearInReview(stats.events, year);
  const enabled = year && (data.days.size || stats.points.length);
  show('#wrapCanvas', enabled);
  show('#saveWrapped', enabled);
  show('#playMoments', enabled);
  $('#playMoments').onclick = enabled ? () => openMoments({ year, stats, data, mode, sample }) : null;
  $('#wrappedTitle').textContent = enabled ? year + ' Travel Wrapped' : 'Travel Wrapped';
  if (!enabled) {
    summary.textContent = 'No dated journeys for this selection. Add an entry or choose another travel mode.';
    return;
  }
  const filter = mode === 'all' ? 'All travel' : transport(mode).label;
  const mix = data.modes.map(([m,n]) => transport(m).label + ' × ' + n).join(', ');
  const daysLabel = n => n === 1 ? '1 day' : n + ' days';
  summary.textContent = (sample ? 'Sample · ' : '') + year + ' · ' + filter + ' · ' + daysLabel(data.days.size) +
    ' with entries. Longest streak of ' + daysLabel(data.streak) + '. Busiest month and weekday by entry count. ' + mix;
  canvas.setAttribute('aria-label', year + ' · ' + Math.round(stats.km) + ' estimated km, ' + stats.trips +
    ' trips, ' + stats.countries.size + ' countries. Busiest month ' + data.month + ', weekday ' + data.weekday);
  const paint = () => drawPoster(canvas, data, stats, year, filter, sample, innerWidth <= 650);
  paint();
  if (document.fonts?.status === 'loading') document.fonts.ready.then(() => {
    if (mapSession && $('#wrapCanvas').onredraw === paint) paint();
  });
  canvas.onredraw = paint;
  $('#saveWrapped').onclick = () => canvas.toBlob(blob => saveFile(blob, 'Travel-Wrapped-' + year + '-' + mode + '.png'));
}

function drawPoster(canvas, data, stats, year, filter, sample, portrait) {
  const w = portrait ? 670 : 1180, h = portrait ? 1050 : 630;
  canvas.width = w * 2;
  canvas.height = h * 2;
  const ctx = canvas.getContext('2d');
  ctx.scale(2,2);
  const black = '#101015', paper = '#fffaf3';
  const colors = ['#d9fc50','#ff69b5','#c6afff','#ff883a','#6bc5ff'];
  function rect(x,y,width,height,color,r=0) {
    ctx.fillStyle = color;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x,y,width,height,r);
    else ctx.rect(x,y,width,height);
    ctx.fill();
  }
  function text(str,x,y,size,limit,color=black,mono=false) {
    ctx.fillStyle = color;
    ctx.font = mono ? 'bold '+size+'px monospace' : '900 '+size+'px "DM Sans", sans-serif';
    ctx.fillText(str,x,y,limit);
  }
  rect(0,0,w,h,black);
  text((sample ? 'SAMPLE  /  ' : '') + 'TRAVEL LOGBOOK',36,56,20,350,colors[0],true);
  text('My '+year,32,portrait ? 150 : 145,portrait ? 95 : 82,portrait ? 590 : 406,paper);
  text(filter.toUpperCase()+'   /   '+ stats.trips + (stats.trips===1?' TRIP':' TRIPS'),36,portrait ? 200 : 196,21,portrait ? 590 : 385,colors[2],true);
  const x = portrait ? 30 : 460, y = portrait ? 236 : 30, width = w - x - 30;
  const gap = 14, left = Math.round(width*.59);
  function tile(tx,ty,tw,th,index,label,value,size) {
    rect(tx,ty,tw,th,colors[index],26);
    text(label,tx+20,ty+36,19,tw-40,black,true);
    text(value,tx+17,ty+th-24,size,tw-34);
  }
  tile(x,y,left,175,0,'EST. DISTANCE · KM',stats.legs.length ? Math.round(stats.km).toLocaleString('en-US') : '—',92);
  tile(x+left+gap,y,width-left-gap,175,1,'STREAK · DAYS',data.streak,94);
  const third = (width-2*gap)/3;
  const row = y + 189;
  tile(x,row,third,131,2,'TOP MONTH',data.month,43);
  tile(x+third+gap,row,third,131,3,'TOP DAY',data.weekday,54);
  tile(x+2*(third+gap),row,third,131,4,'COUNTRIES',stats.countries.size,54);

  const chartY = portrait ? 608 : 258, chartWidth = portrait ? 600 : 378;
  text('ENTRIES BY MONTH',36,chartY,18,chartWidth,paper,true);
  const max = Math.max(1,...data.months);
  data.months.forEach((value,i) => {
    const bh = value ? 8 + 64*value/max : 4;
    rect(36+i*chartWidth/12,chartY+92-bh,chartWidth/12-6,bh,value === max ? colors[0] : value ? colors[2] : '#3f3f4e',2);
    text('JFMAMJJASOND'[i],40+i*chartWidth/12,chartY+114,15,20,paper,true);
  });

  const calendarY = portrait ? 776 : 434;
  text(data.days.size + (data.days.size === 1 ? ' DAY LOGGED' : ' DAYS LOGGED'),36,calendarY,20,chartWidth,colors[0],true);
  const start = Date.UTC(+year,0,1)/86400000, end = Date.UTC(+year+1,0,1)/86400000;
  const offset = (new Date(start*86400000).getUTCDay()+6)%7;
  const cell = chartWidth/Math.ceil((end-start+offset)/7);
  for (let day = start; day < end; day++) {
    const i = day - start + offset;
    const n = data.days.get(day) || 0;
    rect(36+Math.floor(i/7)*cell,calendarY+18+(i%7)*cell,cell-1.25,cell-1.25,
      ['#292b36','#51a382','#70e2ad',colors[0]][Math.min(n,3)],1);
  }
  const mixY = portrait ? 922 : 435;
  const modes = data.modes.slice(0,4);
  if (data.modes.length>4) modes.push(['other',data.modes.slice(4).reduce((sum,[,n]) => sum+n,0)]);
  const total = modes.reduce((sum,[,n]) => sum+n,0);
  text('HOW I TRAVELLED',x,mixY,19,width,paper,true);
  let at = x;
  modes.forEach(([key,n],i) => {
    const fraction = n/total;
    rect(at,mixY+20,width*fraction,24,colors[i]);
    at += width*fraction;
    text((key === 'other' ? 'Other' : transport(key).label)+' '+Math.round(fraction*100)+'%', x+i*width/modes.length,mixY+76,20,width/modes.length-6,colors[i]);
  });
  if (!total) text('No transport logged',x,mixY+65,26,width,colors[2]);
  if (!portrait) {
    rect(34,548,w-68,2,'#3e3b47');
    text('TRAVEL WRAPPED     /     '+year,36,591,19,520,paper,true);
    text(stats.cities.size+' CITIES   •   '+stats.legs.length+' MAPPED ROUTES',x,591,19,width,colors[4],true);
  }
}

if (typeof window !== 'undefined') {
  matchMedia('(max-width: 650px)').addEventListener('change', () => {
    if (mapSession && !$('#wrapCanvas').classList.contains('hidden')) $('#wrapCanvas').onredraw?.();
  });
}
