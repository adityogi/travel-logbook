// This view shares the journal's bundled city atlas. Only the explicit
// Streets action requests tiles. Nothing sends photo files or captions.
let placesVersion = 0, closePlaces;
function disposePlaces() {
  placesVersion++;
  closePlaces?.();
  closePlaces = null;
}

function photoLocations(journals, atlas) {
  const groups = new Map(), photos = [];
  let total = 0;
  for (const {trip,bundle} of journals) {
    for (const row of bundle.activities) {
      if (!row.photo) continue;
      total++;
      if (!validCoords(row)) continue;
      const point = atlas.gpsPoint(row.lat,row.lng);
      const name = point?.city || [row.lat,row.lng].map(n=>n.toFixed(2)).join(', ');
      const key = name + '/' + (point?.code || '');
      const group = groups.get(key) || {name,photos:[]};
      const photo = {trip,row,coord:[row.lat,row.lng],day:localTime(row.timestamp).slice(0,10)};
      group.photos.push(photo);
      photos.push(photo);
      groups.set(key,group);
    }
  }
  return {total, photos:photos.sort((a,b)=>b.day.localeCompare(a.day)), groups:[...groups.values()].sort((a,b)=>b.photos.length-a.photos.length)};
}

// Accumulate small radial kernels on a half-resolution raster. A single
// color pass keeps dense areas warm even when hundreds of photos coincide.
function photoHeat(canvas, points, width, height) {
  canvas.width = Math.ceil(width/2);
  canvas.height = Math.ceil(height/2);
  const ctx = canvas.getContext('2d');
  const pixels = ctx.createImageData(canvas.width,canvas.height);
  const density = new Float32Array(canvas.width*canvas.height);
  const radius = 19;
  const cells = new Map();
  for (const point of points) {
    const x = Math.round(point.x/4)*2, y = Math.round(point.y/4)*2;
    const key = x + ',' + y;
    const cell = cells.get(key) || {x,y,n:0};
    cell.n++;
    cells.set(key,cell);
  }
  let peak = 1.25;
  for (const {x,y,n} of cells.values()) {
    for (let i=Math.max(0,y-radius); i<Math.min(canvas.height,y+radius); i++) {
      for (let j=Math.max(0,x-radius); j<Math.min(canvas.width,x+radius); j++) {
        const w = 1-((j-x)**2+(i-y)**2)/(radius*radius);
        if (w <= 0) continue;
        const index = i*canvas.width+j;
        density[index] += w*w*n;
        peak = Math.max(peak,density[index]);
      }
    }
  }
  const colors = [[87,50,211],[103,66,248],[38,191,244],[47,222,162],[253,226,70],[255,125,35],[250,52,70]];
  for (let i=0; i<density.length; i++) {
    if (!density[i]) continue;
    const value = Math.log1p(density[i])/Math.log1p(peak)*6;
    const k = Math.min(5,Math.floor(value));
    for (let c=0; c<3; c++) pixels.data[i*4+c] = colors[k][c]+(colors[k+1][c]-colors[k][c])*(value-k);
    pixels.data[i*4+3] = Math.min(218, density[i]*360);
  }
  ctx.putImageData(pixels,0,0);
}

async function renderPlaces(container,journals) {
  const version = placesVersion;
  container.innerHTML = '<p class="hint">Finding photo locations…</p>';
  let atlas;
  try {
    [atlas] = await Promise.all([loadAtlas(),import('./vendor/leaflet.js')]);
  } catch {
    if (version === placesVersion) container.textContent = 'Map files unavailable. Reopen the app when the offline download finishes.';
    return;
  }
  if (version !== placesVersion) return;
  const {total,photos,groups} = photoLocations(journals,atlas);
  if (!photos.length) {
    container.innerHTML = empty('map-pin','No mapped photos yet',total ?
      'These photos have no coordinates. Import originals with GPS or an album with its Takeout JSON files.' :
      'Add photos with location data to see your places.');
    return;
  }
  container.innerHTML = `
    <div class="places-map" aria-label="Photo locations"></div>
    <div class="map-switches">
      <button id="photoPins" aria-pressed="true">Photo pins</button>
      <button id="photoDensity" aria-pressed="true">Heat map</button>
      <button id="streetTiles" aria-pressed="false">Streets</button>
      <button id="allPlaces">Fit all</button>
    </div>
    <p class="hint" id="placesStatus" role="status"></p>
    <div id="placeChips"></div>
    <div id="placeDays"></div>`;
  const box = container.querySelector('.places-map');
  const map = L.map(box,{preferCanvas:true,minZoom:1,maxZoom:18,scrollWheelZoom:false,worldCopyJump:true});
  map.attributionControl.setPrefix(false);
  L.control.scale({imperial:false,maxWidth:84}).addTo(map);
  map.attributionControl.addAttribution('Natural Earth · GeoNames');
  const bounds = rows => L.latLngBounds(rows.map(p=>p.coord));
  const focus = rows => map.fitBounds(bounds(rows),{paddingTopLeft:[42,64],paddingBottomRight:[42,40],maxZoom:14,animate:false});
  focus(photos);
  L.geoJSON(atlas.shapes,{interactive:false,style:{fillColor:'#243848',fillOpacity:1,color:'#577083',weight:1}}).addTo(map);
  const pins = L.layerGroup().addTo(map);
  const raster = document.createElement('canvas');
  raster.className = 'density-layer';
  const pane = map.createPane('density');
  pane.style.zIndex = 460;
  pane.style.pointerEvents = 'none';
  pane.append(raster);
  const cityNames = document.createElement('div');
  cityNames.className = 'place-labels';
  map.createPane('cityNames').append(cityNames);
  map.getPane('cityNames').style.zIndex = 470;
  const status = $('#placesStatus'), gallery = $('#placeDays');
  const heatButton = $('#photoDensity'), pinButton = $('#photoPins'), streets = $('#streetTiles');
  let showHeat = true, showPins = true, tiles, tileError = false;
  const chips = $('#placeChips');
  for (const group of groups) {
    const chip = document.createElement('button'), img = new Image();
    img.src = group.photos[0].row.photo;
    img.alt = '';
    img.loading = 'lazy';
    chip.append(img,group.name + ' · ' + group.photos.length);
    chip.onclick = () => { focus(group.photos); box.scrollIntoView({block:'center'}); };
    chips.append(chip);
  }
  function draw() {
    const view = map.getBounds(), size = map.getSize();
    const project = p => map.latLngToContainerPoint(p);
    const origin = map.containerPointToLayerPoint([0,0]);
    const visible = photos.filter(p=>view.contains(p.coord));
    const points = visible.map(p=>project(p.coord));
    status.textContent = visible.length + ' in view · ' + photos.length + ' of ' + total + ' mapped' +
      (showHeat ? ' · Warmer areas have more photos.' : '') +
      (tileError ? ' Streets unavailable. Showing the offline map.' : '');
    raster.hidden = !showHeat;
    if (showHeat) {
      L.DomUtil.setPosition(raster,origin);
      raster.style.width = size.x+'px';
      raster.style.height = size.y+'px';
      photoHeat(raster,points,size.x,size.y);
    }
    cityNames.replaceChildren();
    L.DomUtil.setPosition(cityNames,origin);
    const occupied = [];
    if (!tiles) for (const [name,,lng,lat] of atlas.cities) {
      if (!view.contains([lat,lng])) continue;
      const {x,y} = project([lat,lng]);
      if (occupied.some(p=>Math.abs(p.x-x)<108 && Math.abs(p.y-y)<36)) continue;
      const label = document.createElement('span');
      label.style.left = x+'px';
      label.style.top = y+'px';
      label.textContent = name;
      cityNames.append(label);
      occupied.push({x,y});
      if (occupied.length >= 32) break;
    }
    pins.clearLayers();
    const clusters = new Map();
    if (showPins) points.forEach(({x,y},i)=>{
      const cell = Math.floor(x/78)+','+Math.floor(y/78);
      if (!clusters.has(cell)) clusters.set(cell,[]);
      clusters.get(cell).push(visible[i]);
    });
    for (const rows of clusters.values()) {
      const badge = document.createElement('span'), img = new Image();
      img.src = rows[0].row.photo;
      img.alt = '';
      badge.append(img);
      if (rows.length>1) {
        const count = document.createElement('b');
        count.textContent = rows.length;
        badge.append(count);
      }
      const icon = L.divIcon({html:badge,className:'place-pin',iconSize:[44,44],iconAnchor:[22,52]});
      const marker = L.marker(rows[0].coord,{icon,title:'View '+rows.length+' photos',riseOnHover:true}).addTo(pins);
      marker.on('click',()=>{
        if (rows.length>1 && map.getZoom()<14 && !bounds(rows).getNorthEast().equals(bounds(rows).getSouthWest())) focus(rows);
        else { showDays(rows); gallery.scrollIntoView({block:'center'}); }
      });
    }
    showDays(visible);
  }
  function showDays(rows) {
    gallery.replaceChildren();
    if (!rows.length) gallery.textContent = 'No photos in view. Tap Fit all to return.';
    let last, album;
    for (const {trip,row,day} of rows) {
      if (day !== last) {
        last = day;
        const heading = document.createElement('h3');
        heading.textContent = dateRange(day);
        album = document.createElement('div');
        album.className = 'album';
        gallery.append(heading,album);
      }
      album.append(photoButton(trip,row));
    }
  }
  heatButton.onclick = () => { showHeat = !showHeat; heatButton.setAttribute('aria-pressed',showHeat); draw(); };
  pinButton.onclick = () => { showPins = !showPins; pinButton.setAttribute('aria-pressed',showPins); draw(); };
  $('#allPlaces').onclick = () => { focus(photos); draw(); };
  function removeTiles() {
    tiles?.remove();
    tiles = null;
    streets.setAttribute('aria-pressed','false');
    draw();
  }
  streets.onclick = async () => {
    tileError = false;
    if (tiles) return removeTiles();
    if (!await ask('Load online streets?', 'OpenStreetMap will receive requests for the map areas you view. Your photos stay on this device.','Load streets') || version !== placesVersion) return;
    tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{
      maxZoom:18, updateWhenIdle:true, keepBuffer:0, noWrap:true,
      attribution:'© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>'
    });
    tiles.once('tileerror',e=>{
      if (tiles !== e.target || version !== placesVersion) return;
      tileError = true;
      removeTiles();
    });
    map.getPane('tilePane').style.zIndex = 420;
    tiles.addTo(map);
    streets.setAttribute('aria-pressed','true');
    draw();
  };
  map.on('moveend',draw);
  const resize = new ResizeObserver(()=> map.invalidateSize());
  resize.observe(box);
  closePlaces = () => { resize.disconnect(); map.off('moveend',draw); map.remove(); };
  draw();
}
