const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function runtime(env = {}) {
  const sandbox = vm.createContext({ nativeApp:null, window:{}, ...env });
  for (const file of ['cluster','location-history','album','storage']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname,'../js',file+'.js'),'utf8'),sandbox);
  }
  return sandbox;
}

test('album import associates Takeout companions by name, keeps distinct photos at a stop and leaves unknown GPS blank',async()=>{
  const app = runtime({selectedPhoto:f=>f,parsePhotoMetadata:()=>null});
  const image = {name:'one.jpg'};
  const json = {name:'one.jpg.json',text:async()=>JSON.stringify({
    title:image.name, photoTakenTime:{timestamp:'1754100000'},geoData:{latitude:35,longitude:135}
  })};
  const sidecars = await app.albumSidecars([json]);
  const first = await app.albumPoint(image,sidecars);
  const second = await app.albumPoint({name:'two.jpg'},sidecars);
  assert.equal(first.lat,35);
  assert.equal(+first.timestamp,1754100000000);
  assert.equal(second.lat,null);
  second.timestamp = new Date(+first.timestamp + 100);
  const drafts = app.albumDrafts(app.buildStops([second,first]),null);
  assert.equal(drafts.activityDrafts.length,2);
  assert.equal(drafts.activityDrafts[1].lat,null);
  assert.equal(drafts.activityDrafts[0].coverPhoto,image);
  assert.equal((await app.albumSidecars([json,json])).get(image.name),null);
});

function fixture() {
  let trip = {id:7,name:'My journey',syncMode:'cloud'};
  const log = [];
  const table = name => ({where:()=>({equals:()=>({
    delete:()=>log.push(name), toArray:()=>[]
  })})});
  const db = {
    trips:{get:()=>trip,delete:()=>log.push('trip'),update:(_id,data)=>log.push(data.syncMode)},
    backups:table('grants'),syncQueue:table('queue'),albumLinks:{get:()=>null,delete:()=>{}},
    transaction:(_mode,_tables,fn)=>fn()
  };
  const app = runtime({db,entryTables:[table('entries')],deleteSyncedCopy:()=>log.push('sync'),
    gatherTripBundle:async()=>({activities:[]})});
  return {app,trip,log};
}

test('local-only deletion removes pending uploads without sending a remote delete',async()=>{
  const {app,trip,log} = fixture();
  await app.removeTripCopies(trip,[],'local');
  assert.deepEqual(log,['queue','entries','grants','trip']);
});

test('cloud-only removal preserves entries and stops the uploader',async()=>{
  const {app,trip,log} = fixture();
  await app.removeTripCopies(trip,[],'remote');
  assert.deepEqual(log,['sync','queue','local']);
});

test('failed remote deletion and stale or missing backups always preserve local data',async()=>{
  const {app,trip,log} = fixture();
  app.deleteSyncedCopy=()=>{throw Error('offline')};
  await assert.rejects(app.removeTripCopies(trip,[],'all'),/offline/);
  await assert.rejects(app.removeTripCopies(trip,[],'backup'),/Verify/);
  await assert.rejects(app.removeTripCopies(trip,[],'backup','stale'),/changed/);
  assert.deepEqual(log,[]);
});

test('a changed linked file cannot be deleted',async()=>{
  const {app,trip,log} = fixture();
  const file = {digest:'original',handle:{
    requestPermission:async()=>'granted',getFile:async()=>({}), remove:()=>log.push('deleted')
  }};
  app.digestFile=async()=>'changed';
  await assert.rejects(app.removeTripCopies(trip,[file],'all'),/changed/);
  assert.deepEqual(log,[]);
});

test('visits only keep each photo without creating guessed journeys or nights', () => {
  const app = runtime();
  const points = [1,2,3].map((day,i)=>({timestamp:new Date(2026,3,day),file:{name:i+'.jpg'},lat:i===2?null:13,lng:i===2?null:77+i}));
  const stops = app.buildStops(points);
  const plain = app.albumDrafts(stops,null,true);
  assert.equal(plain.activityDrafts.length,3);
  assert.equal(plain.activityDrafts[2].lat,null);
  assert.equal(plain.stayDrafts.length,0);
  assert.equal(plain.transitDrafts.length,0);
  assert.ok(app.albumDrafts(stops,null,false).transitDrafts.length>0);
});

test('Takeout matching stays inside one album even for repeated names', async () => {
  const app = runtime({selectedPhoto:f=>f,parsePhotoMetadata:()=>null});
  const files = ['A','B'].map((dir,i)=>({name:'IMG.jpg.json',path:dir+'/IMG.jpg.json',text:async()=>JSON.stringify({
    title:'IMG.jpg',photoTakenTime:{timestamp:'1754100000'},geoDataExif:{latitude:13+i,longitude:77}
  })}));
  const data = await app.albumSidecars(files);
  const read = dir=>app.albumPoint({name:'IMG.jpg',path:dir+'/IMG.jpg'},data);
  assert.equal((await read('A')).lat,13);
  assert.equal((await read('B')).lat,14);
  assert.equal((await read('C')).lat,null);
});

test('Places rebuilds after edits, includes only photos, and keeps original coordinates',()=>{
  const app = runtime({localTime:t=>t});
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../js/places.js'),'utf8'),app);
  const rows = [{lat:13,lng:77,photo:'local',timestamp:'2026-01-03'}, {photo:'local',timestamp:'2026-01-05'}, {lat:0,lng:0}];
  const places = ()=>app.photoLocations([{trip:{},bundle:{activities:rows}}],{gpsPoint:()=>({city:'Bengaluru',code:'IN'})});
  assert.equal(places().total,2);
  assert.equal(places().photos.length,1);
  Object.assign(rows[1],{lat:13.02,lng:77.2});
  assert.equal(places().groups[0].photos.length,2);
  assert.deepEqual([...places().photos[0].coord],[13.02,77.2]);
  rows[0].photo=null;
  assert.equal(places().photos.length,1);
});

function linkedRuntime() {
  const entries = [];
  let link = {tripId:3,uid:'first',tree:'local',seen:[]};
  let files = [], reads = 0;
  const db = {
    trips:{get:id=>id===3},
    albumLinks:{get:()=>link,update:(_,data)=>{link={...link,...data};}},
    entries:{
      add:row=>entries.push(row),
      where:()=>({equals:([tripId,key])=>({count:()=>entries.filter(r=>r.tripId===tripId && r.photoKey===key).length})})
    },
    transaction:(_mode,_a,_b,_c,fn)=>fn()
  };
  const app = runtime({
    db, current:{trip:{id:1}}, document:{querySelector:()=>null},notify:()=>{}, syncAfterSave:()=>{},
    nativeApp:{getPlatform:()=>'android',Plugins:{TripPhotos:{scan:()=>({files})}}},
    selectedPhoto:async f=>f.readBlob ? f.readBlob() : f,
    parsePhotoMetadata:blob=>{reads++;return blob.meta;}, loadAtlas:async()=>null
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../js/album-links.js'),'utf8'),app);
  app.digestFile=async b=>b.bytes;
  app.albumImage=async b=>b.bytes;
  function add(name,bytes,meta={timestamp:new Date('2026-01-01'),lat:12,lng:77}) {
    files.push({name,uri:{bytes,meta},size:10,lastModified:5});
  }
  return {app,add,entries,check:manual=>app.checkAlbum(link,manual),remove:()=>{link=null;},
    get reads(){return reads;},get link(){return link;}};
}

test('linked album imports additions once per trip, handles renamed copies and keeps app deletions',async()=>{
  const f=linkedRuntime();
  f.add('one.jpg','first');
  await f.check();
  assert.equal(f.entries.length,1);
  assert.equal(f.entries[0].category,'visit');
  assert.equal(f.entries[0].lat,12);
  assert.equal(await f.app.tripHasPhoto(4,'first'),false);
  f.add('renamed.jpg','first');
  f.add('two.jpg','second',{timestamp:new Date('2026-02-01')});
  await f.check();
  assert.equal(f.entries.length,2);
  assert.equal(f.entries[1].lat,null);
  f.entries.pop();
  await f.check();
  assert.equal(f.entries.length,1);
  assert.equal(f.reads,3);
});

test('undated linked photos wait for a manual retry without inventing dates',async()=>{
  const f=linkedRuntime();
  f.add('unknown.jpg','unknown',null);
  await f.check();
  await f.check();
  assert.equal(f.reads,1);
  assert.equal(f.entries.length,0);
  await f.check(true);
  assert.equal(f.reads,2);
});

test('stale scans cannot write after a second scan or an unlink',async()=>{
  const f=linkedRuntime();
  const stale=f.link;
  f.add('one.jpg','first');
  await f.check();
  assert.equal(await f.app.saveAlbumBatch(stale,['second'],[{photoKey:'second'}],[]),null);
  const latest=f.link;
  f.remove();
  assert.equal(await f.app.saveAlbumBatch(latest,['second'],[{photoKey:'second'}],[]),null);
  assert.equal(f.entries.length,1);
});
