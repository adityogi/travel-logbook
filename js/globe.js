// A single offline renderer for the draggable map, portrait replay and export.
const routeInk = ['#daff56', '#8eecff', '#ff9571', '#f9db9b'];
const graticule = Geo.geoGraticule10();
const planeShape = new Path2D('M0 -17 Q2.4 -16 2.4 -11 L2.4 -4 L15 5 L15 8 L2.2 4 L1.8 12 L6 15 L6 17 L0 16 L-6 17 L-6 15 L-1.8 12 L-2.2 4 L-15 8 L-15 5 L-2.4 -4 L-2.4 -11 Q-2.4 -16 0 -17Z');

function dot(ctx, x, y, r, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

function sky(ctx, width, height) {
  const wash = ctx.createRadialGradient(width * .5, height * .44, 0, width * .5, height * .44, height * .62);
  wash.addColorStop(0, '#205961');
  wash.addColorStop(.58, '#0c303b');
  wash.addColorStop(1, '#071e29');
  ctx.fillStyle = wash;
  ctx.fillRect(0, 0, width, height);
  for (let i = 0; i < 210; i++) {
    dot(ctx, (i * 179.32 + i * i * 14.1) % width, ((i + 23) * 35.28 * i) % height, i % 5 ? .55 : 1, '#edfff97a');
  }
}

function drawGlobe(ctx, atlas, view, points, routes, active = null, progress = 0) {
  const { x, y, radius: r, center } = view;
  const projection = Geo.geoOrthographic().scale(r).translate([x, y]).rotate([-center[0], -center[1]]).precision(view.moving ? 1.8 : .6);
  const path = Geo.geoPath(projection, ctx);
  const visited = new Set(points.map(p => p.code).filter(Boolean));
  const visible = coord => Geo.geoDistance(coord, center) < Math.PI / 2;
  ctx.save();
  ctx.lineJoin = ctx.lineCap = 'round';
  ctx.shadowColor = '#4fc3d689';
  ctx.shadowBlur = view.moving ? 0 : 30;
  dot(ctx, x, y, r, '#12475a');
  ctx.shadowBlur = 0;
  ctx.strokeStyle = '#9de0ec';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.save();
  ctx.clip();
  ctx.beginPath();
  if (!view.moving) path(graticule);
  ctx.strokeStyle = '#a3dce22b';
  ctx.lineWidth = .6;
  ctx.stroke();
  // Batch adjacent polygons by fill rather than hundreds of GPU flushes.
  for (const highlight of [false, true]) {
    ctx.beginPath();
    for (const shape of atlas.shapes) if (visited.has(shape.id) === highlight) path(shape);
    ctx.fillStyle = highlight ? '#62d6ad' : '#427e81';
    ctx.fill();
    ctx.lineWidth = .65;
    ctx.strokeStyle = '#1a5058';
    ctx.stroke();
  }
  const light = ctx.createRadialGradient(x - .25*r, y - .34*r, .1*r, x, y, r);
  light.addColorStop(0, '#a2e4cd24');
  light.addColorStop(.58, '#10263511');
  light.addColorStop(.95, '#00111eb0');
  light.addColorStop(1, '#84e6ff40');
  dot(ctx, x, y, r, light);
  ctx.restore();

  function arc(leg, fraction, color, flying) {
    const interpolate = Geo.geoInterpolate(leg.from.coord, leg.to.coord);
    const lift = leg.mode === 'flight' ? Math.min(.19, interpolate.distance * .16) : 0;
    const projected = t => {
      const point = interpolate(t);
      const [px, py] = projection(point);
      const scale = 1 + Math.sin(Math.PI * t) * lift;
      return [x + (px - x) * scale, y + (py - y) * scale, point];
    };
    ctx.beginPath();
    let drawing = false;
    const steps = Math.max(8, Math.ceil(interpolate.distance * 36));
    for (let i = 0; i <= steps; i++) {
      const [px, py, coord] = projected(fraction * i / steps);
      if (!visible(coord)) { drawing = false; continue; }
      if (drawing) ctx.lineTo(px, py);
      else ctx.moveTo(px, py);
      drawing = true;
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = flying ? 3 : 1.7;
    ctx.shadowColor = color;
    ctx.shadowBlur = flying ? 12 : (view.moving || routes.length > 40 ? 0 : 3);
    ctx.stroke();
    ctx.shadowBlur = 0;
    if (!flying) return;
    const [px, py] = projected(fraction);
    const [nx, ny] = projected(fraction + .001);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(Math.atan2(ny - py, nx - px) + Math.PI / 2);
    ctx.shadowColor = '#002733';
    ctx.shadowBlur = 6;
    if (leg.mode === 'flight') {
      ctx.fillStyle = '#fff9e9';
      ctx.fill(planeShape);
    } else {
      dot(ctx, 0, 0, 8, '#d8ff53');
      dot(ctx, 0, 0, 4, '#fff');
    }
    ctx.restore();
  }
  routes.forEach((leg, index) => arc(leg, 1, routeInk[index % routeInk.length], false));
  if (view.heat) {
    paintHeat(ctx, view.heat, projection, visible, view);
    ctx.restore();
    return;
  }
  const labels = [];
  const pins = [];
  const marked = new Set();
  for (const p of points) {
    if (!visible(p.coord)) continue;
    const key = p.coord.join(',');
    if (marked.has(key)) continue;
    marked.add(key);
    const [px, py] = projection(p.coord);
    if (px < 0 || py < 0 || px > view.width || py > view.height) continue;
    dot(ctx, px, py, 5, '#153237');
    dot(ctx, px, py, 3.5, '#fff3cf');
    pins.push([px, py, p]);
  }
  for (const [px, py, p] of pins) {
    if (view.moving || labels.length >= 7) break;
    if (p.gps || (active && p !== active.from && p !== active.to)) continue;
    const text = pointName(p);
    ctx.font = '600 12px "DM Sans", sans-serif';
    const width = ctx.measureText(text).width + 16;
    const left = Math.max(4, Math.min(view.width - width - 4, px - width / 2));
    const top = [py - 32, py + 10].find(ty =>
      ty >= 0 && ty < view.height - 22 &&
      !labels.some(b => Math.abs(b.top - ty) < 25 && left < b.right + 5 && left + width > b.left - 5) &&
      !pins.some(([x, y]) => x > left - 5 && x < left + width + 5 && y > ty - 5 && y < ty + 27));
    if (top == null) continue;
    labels.push({ left, right: left + width, top });
    ctx.beginPath();
    ctx.roundRect(left, top, width, 22, 6);
    ctx.fillStyle = '#071d29dc';
    ctx.fill();
    ctx.fillStyle = '#fffaf0';
    ctx.textAlign = 'left';
    ctx.fillText(text, left + 8, top + 15);
  }
  if (active) arc(active, progress, '#dcff62', true);
  ctx.restore();
}

// Track fingers independently so lifting one finger after a pinch continues
// from the remaining finger's position. The browser owns vertical page pans.
function globeGestures(canvas, rotate, scale) {
  const pointers = new Map();
  const span = () => {
    const [a, b] = pointers.values();
    return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
  };
  canvas.onpointerdown = event => {
    if (event.button !== 0 || pointers.size >= 2) return;
    canvas.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, event);
  };
  canvas.onpointerup = canvas.onpointercancel = canvas.onlostpointercapture = event => {
    pointers.delete(event.pointerId);
  };
  canvas.onpointermove = event => {
    const prev = pointers.get(event.pointerId);
    if (!prev) return;
    const before = pointers.size === 2 ? span() : null;
    pointers.set(event.pointerId, event);
    if (before !== null) {
      if (before > 0) scale(span() / before);
    } else {
      rotate(prev.clientX - event.clientX, event.clientY - prev.clientY);
    }
  };
}

function attachGlobe(canvas, atlas, stats) {
  const ctx = canvas.getContext('2d');
  const initial = stats.legs.length ? stats.legs[0].from.coord : stats.points[0]?.coord || [25, 20];
  let center = initial, zoom = 1, drawId, settle, moving = false, heat = null;
  const width = () => canvas.clientWidth;
  const height = () => canvas.clientHeight;
  function draw() {
    drawId = null;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const w = width(), h = height();
    if (!w || !h) return;
    const pixelWidth = Math.round(w * ratio), pixelHeight = Math.round(h * ratio);
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, w, h);
    drawGlobe(ctx, atlas, { x: w/2, y: h/2, radius: Math.min(w, h) * .445 * zoom, center, width: w, height: h, moving, heat }, heat ? [] : stats.points, heat ? [] : stats.legs);
  }
  function schedule() {
    if (drawId == null) drawId = requestAnimationFrame(draw);
  }
  function interact() {
    moving = true;
    clearTimeout(settle);
    settle = setTimeout(() => { moving = false; schedule(); }, 120);
    schedule();
  }
  function move(dx, dy) {
    center = [center[0] + dx / zoom, Math.max(-86, Math.min(86, center[1] + dy / zoom))];
    interact();
  }
  function scale(factor) {
    zoom = Math.min(heat ? 100 : 12, Math.max(1, zoom * factor));
    interact();
  }
  globeGestures(canvas, (dx, dy) => {
    const step = 180 / Math.min(width(), height());
    move(dx * step, dy * step);
  }, scale);
  canvas.onkeydown = e => {
    const delta = { ArrowLeft: [-15, 0], ArrowRight: [15, 0], ArrowUp: [0, 15], ArrowDown: [0, -15] }[e.key];
    if (delta) { e.preventDefault(); move(...delta); }
  };
  $('#zoomIn').onclick = () => scale(1.5);
  $('#zoomOut').onclick = () => scale(1 / 1.5);
  $('#resetMap').onclick = () => { zoom = 1; center = heat?.[0] || initial; schedule(); };
  const observer = new ResizeObserver(schedule);
  observer.observe(canvas);
  draw();
  return {
    focus(coord, level = 1.6) { center = coord; zoom = level; schedule(); },
    heat(coords) { heat = coords; zoom = coords ? 2 : 1; center = coords?.[0] || initial; schedule(); },
    disconnect() { clearTimeout(settle); observer.disconnect(); cancelAnimationFrame(drawId); }
  };
}

function storyFrames(stats) {
  const frames = stats.legs.map(leg => ({ leg, focus: leg.to, km: leg.km }));
  const stops = stats.legs.flatMap(l => [l.from, l.to]);
  const included = new Set(stops.map(p => p.code));
  const cities = new Set(stops.filter(p => p.city).map(cityKey));
  for (const p of stats.points) {
    if (!p.code || (p.city ? cities.has(cityKey(p)) : included.has(p.code))) continue;
    frames.push({ focus: p, km: 0 });
    included.add(p.code);
    if (p.city) cities.add(cityKey(p));
  }
  return frames;
}

function paintStory(canvas, atlas, stats, title, frames, position, sample) {
  const ctx = canvas.getContext('2d');
  const w = 450, h = 800;
  ctx.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
  sky(ctx, w, h);
  const index = Math.floor(position);
  const frame = frames[index];
  const raw = Math.min(1, (position - index) / .84);
  const t = raw * raw * (3 - 2 * raw);
  const done = stats.legs.slice(0, index);
  const points = frame ? done.flatMap(l => [l.from, l.to]) : stats.points;
  if (frame) {
    if (frame.leg) points.unshift(frame.leg.from);
    if (t === 1 || !frame.leg) points.unshift(frame.focus);
    points.push(...frames.slice(0, index).filter(f => !f.leg).map(f => f.focus));
  }
  const km = frame ? done.reduce((n, leg) => n + leg.km, 0) + t * frame.km : stats.km;
  const codes = [...new Set(points.map(p => p.code).filter(Boolean))];
  const cities = new Set(points.filter(p => p.city).map(cityKey));
  const leg = frame?.leg;
  let center = frame?.focus.coord || stats.points[0]?.coord || [20, 30];
  let radius = 190;
  if (leg) {
    const journey = Geo.geoInterpolate(leg.from.coord, leg.to.coord);
    center = journey(t);
    radius += Math.sin(Math.PI * raw) * Math.min(490, 160 / Math.max(.2, journey.distance));
  }
  drawGlobe(ctx, atlas, { x: 225, y: 393, radius, center, width: w, height: h }, points, done, leg, t);
  const shade = ctx.createLinearGradient(0, 0, 0, h);
  for (const [offset, color] of [[0,'#071e29'],[.21,'#071e29c9'],[.35,'#071e2900'],[.61,'#071e2900'],[.79,'#071e29ec'],[1,'#071e29']]) shade.addColorStop(offset, color);
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, w, h);

  function line(text, y, size, color = '#fff8e9', display = false) {
    ctx.fillStyle = color;
    ctx.font = display ? `570 ${size}px Fraunces, serif` : `650 ${size}px "DM Sans", sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(text, 225, y, 402);
  }
  line(`${sample ? 'SAMPLE  ·  ' : ''}TRAVEL LOGBOOK   /   ${title.toUpperCase()}`, 49, 15, '#95e5ce');
  line(`${cities.size} ${cities.size === 1 ? 'city' : 'cities'}  ·  ${codes.length} ${codes.length === 1 ? 'country' : 'countries'}`, 107, 36, undefined, true);
  line(codes.slice(-10).map(flag).join(' '), 157, 25);
  if (frame) {
    const place = pointName(frame.focus);
    line(leg ? `${pointName(leg.from)}  →  ${place}` : place, 622, 26);
    line([leg && !['gps','destination'].includes(leg.mode) && transport(leg.mode).label, countryName(frame.focus.code), leg && `+${Math.round(t * leg.km).toLocaleString('en-US')} km`].filter(Boolean).join('   ·   '), 659, 20, '#ffcd89');
  } else {
    const flights = stats.legs.filter(l => l.mode === 'flight').length;
    const total = stats.legs.length;
    const subtitle = total ? `  ·  ${total} mapped ${flights === total ? 'flight' : 'route'}${total === 1 ? '' : 's'}` : '';
    line(`${stats.trips} ${stats.trips === 1 ? 'trip' : 'trips'}${subtitle}`, 626, 22);
    if (stats.abroad != null) {
      const qualifier = stats.classified === stats.trips ? '' : 'classified ';
      line(`${stats.abroad}% of ${qualifier}trips abroad`, 661, 18, '#ffcd89');
    }
  }
  line(stats.legs.length ? `${Math.round(km).toLocaleString('en-US')} km` : 'My travel map', 725, 48, undefined, true);
  line(stats.legs.length ? 'Estimated distance' : 'Places visited', 760, 16, '#99cfc9');
}

// Bin projected points per frame so dense albums cost one gradient per
// visible cell. The cell size stays in screen pixels as the globe zooms.
function paintHeat(ctx, coords, project, visible, view) {
  const bins = new Map();
  for (const coord of coords) {
    if (!visible(coord)) continue;
    const [x,y] = project(coord);
    if (x < -32 || x > view.width+32 || y < -32 || y > view.height+32) continue;
    const key = Math.floor(x/15) + ',' + Math.floor(y/15);
    const bin = bins.get(key) || {x:0,y:0,n:0};
    bin.x += x;
    bin.y += y;
    bin.n++;
    bins.set(key,bin);
  }
  for (const bin of bins.values()) {
    const x = bin.x/bin.n, y = bin.y/bin.n;
    const r = 16 + Math.min(30, Math.log2(bin.n)*7);
    const color = ctx.createRadialGradient(x,y,0,x,y,r);
    color.addColorStop(0, bin.n > 3 ? '#ff5e35' : '#fff598');
    color.addColorStop(.35, bin.n > 1 ? '#ffb53fd9' : '#9bff9ebf');
    color.addColorStop(1, '#36c8ff00');
    dot(ctx,x,y,r,color);
  }
}
