const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');

const read = path => readFileSync(join(__dirname, '..', path), 'utf8');
function app(extra = {}) {
  const nodes = {}, store = new Map();
  const runtime = vm.createContext({
    $: selector => nodes[selector] ||= {}, transport: id => ({label:id}),
    localStorage: { getItem: k => store.get(k), setItem: (k,v) => store.set(k,v) }, ...extra
  });
  for (const file of ['journal','profile','moments']) vm.runInContext(read('js/' + file + '.js'),runtime);
  runtime.profile = vm.runInContext('travelProfile',runtime);
  return runtime;
}

test('taste comes from travel, recent selections or an explicit favorite, including silence', () => {
  const {chooseSound, profile} = app();
  const flight = [['flight',3]];
  assert.equal(chooseSound(profile.current(),flight).id,'pulse');
  assert.equal(chooseSound({},[['train',2]]).id,'metro');
  assert.equal(chooseSound({style:'silent'},flight).id,'silent');
  for (let i=0; i<8; i++) profile.picked('coast');
  assert.equal(profile.current().picks.length,6);
  assert.equal(chooseSound(profile.current(),flight).id,'coast');
  assert.equal(chooseSound({...profile.current(),style:'metro'},flight).id,'metro');
  profile.identify({uid:'another', name:'Alex'});
  assert.equal(profile.current().picks.length,0);
  assert.equal(profile.current().name,'Alex');
  profile.identify(null);
  assert.equal(profile.current().picks.length,6);
});

test('highlights spread across trips and days, then sort chronologically', () => {
  const rows = [[1,'02',2],[1,'01',5],[1,'01',4],[2,'03',1],[1,'02',3]]
    .map(([tripId,day,rating],id) => ({tripId,date:'2026-01-'+day,rating,id}));
  assert.deepEqual(Array.from(app().selectHighlights(rows,3),r => r.id),[1,4,3]);
});

test('photo scan excludes other years, unrelated trips, duplicate images and missing photos', async () => {
  const entries = [
    {tripId:1, timestamp:'2023-03-16T12:00',photo:'old'},
    {tripId:1, timestamp:'2024-03-16T12:00',photo:'keep'},
    {tripId:1, timestamp:'2024-03-17T12:00',photo:'keep'},
    {tripId:2, timestamp:'2024-03-17T12:00',photo:'wrong mode'},
    {tripId:1, timestamp:'2024-03-17T12:00'}
  ].map((e,id) => ({...e,id}));
  const trips = [1,2,3].map(id=>({id, name:'Trip '+id,startDate:'2024-01-02',cover:'cover'+id}));
  const table = rows => ({each: fn => rows.forEach(fn), get: id => rows.find(r => r.id === id)});
  const {momentPhotos} = app({
    db: {entries:table(entries), trips:table(trips)},
    mapSession: {mapped:trips.map(trip=>({trip,events:[{year:'2024',mode:trip.id===2?'bus':'car'}]}))}
  });
  const highlights = await momentPhotos({year:'2024',mode:'car'});
  assert.deepEqual(Array.from(highlights,p=>p.src),['cover3','keep']);
});

test('a real journal with no photos gets a stats-only story and never uses samples', () => {
  const {momentFrames} = app();
  const stats = {trips:1,legs:[],countries:new Map()};
  const data = {days:new Map(), modes:[], streak:0};
  const frames = momentFrames({stats, data, year:'2025', mode:'all'}, [], 'River');
  assert.equal(frames[0].label,'River’s travels');
  assert.ok(frames.every(f => !f.photo && f.value));
  assert.equal(frames.at(-1).value,'1 trip');
});

test('soundtrack seeks on the same clock and sends the mix to both playback and export', async () => {
  const events = [];
  class AudioContext {
    currentTime = 12;
    destination = 'speaker';
    resume() {}
    decodeAudioData() { return {}; }
    createBufferSource() { return {
      connect(to) { events.push(to); }, start(_,time) { events.push(time); },
      stop() { events.push('stop'); }, disconnect() {}
    }; }
    createMediaStreamDestination() { return {stream:{ getAudioTracks:()=>['audio'] }}; }
    close() { events.push('closed'); }
  }
  const music = await app({AudioContext,fetch:async()=>({ok:true,arrayBuffer:()=>new ArrayBuffer(4)})}).loadSoundtrack('pulse');
  music.play(4);
  assert.equal(music.elapsed(),4);
  assert.equal(music.record(),'audio');
  music.play(0);
  music.close();
  assert.deepEqual(events.map(v=>typeof v === 'object'?'encoder':v),['speaker',4,'stop','speaker','encoder',0,'stop','closed']);
});

test('all three offline tracks and scripts ship with the web and native app shell', () => {
  const sw = read('sw.js');
  for (const f of ['js/profile.js','js/moments.js','assets/music/pulse.mp3','assets/music/metro.mp3','assets/music/coast.mp3']) {
    assert.ok(sw.includes("  './"+f+"',"));
    assert.ok(readFileSync(join(__dirname,'..',f)).length>1000);
  }
});

test('playing a photo recap after a map resets inherited canvas text alignment', () => {
  const context = {textAlign:'center',save(){},restore(){},setTransform(){},translate(){},fillRect(){},
    fillText(){ assert.equal(this.textAlign,'left'); },beginPath(){},ellipse(){},stroke(){}};
  const canvas = {width:900,height:1600,getContext:()=>context};
  app({matchMedia:()=>({matches:true})}).paintMoment(canvas,[{label:'My travels',value:'2026'}],0,false);
});
