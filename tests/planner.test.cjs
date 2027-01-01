const {test} = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {readFileSync} = require('node:fs');
const app = vm.createContext({TextEncoder});
for (const script of ['journal', 'planner']) {
  vm.runInContext(readFileSync(__dirname + '/../js/' + script + '.js', 'utf8'), app);
}
const stop = {uid:'ab-1', kind:'stop', text:'Temple, Kyoto', day:'2026-04-08', done:false};
const idea = {...stop, uid:'ab-2', day:'', text:'Tea'};
const task = {...idea, uid:'ab-3', kind:'task', text:'Passport', done:true};
function restore(plan) {
  return app.readBackup(JSON.stringify({
    format:'travel-logbook-v1', trip:{name:'Kyoto',plan},
    bundle:{activities:[],legs:[],rides:[],stays:[]}
  }));
}

test('plans restore separately from journal entries and old backups still work', () => {
  const items = [stop,idea,task];
  const result = restore(items);
  assert.equal(JSON.stringify(result.trip.plan),JSON.stringify(items));
  assert.equal(app.timeline(result.bundle).length,0);
  assert.equal(restore().trip.plan,undefined);
  for (const plan of [[stop,stop],[{...stop,day:'2026-02-30'}],[{...task,done:'yes'}]]) {
    assert.throws(()=>restore(plan),/Invalid backup/);
  }
});

test('calendar is date-only, escapes text, folds Unicode and excludes tasks and ideas', () => {
  const text = 'Temple, Kyoto; '+ '桜'.repeat(45);
  const ics = app.planCalendar([{...stop,text},idea,task]);
  assert.equal(ics.match(/BEGIN:VEVENT/g).length,1);
  assert.match(ics,/DTSTART;VALUE=DATE:20260408/);
  assert.ok(ics.replaceAll('\r\n ','').includes('SUMMARY:Temple\\, Kyoto\\; '+ '桜'.repeat(45)));
  assert.ok(ics.split('\r\n').every(line=>Buffer.byteLength(line)<=75));
});

test('editing one item preserves other changes and rejects stale edits', async () => {
  const trip = {plan:[stop,idea]};
  app.db = {trips:{get:async()=>structuredClone(trip),update:async(_,data)=>Object.assign(trip,data)}};
  await app.changePlan(1,stop,{...stop,day:'2026-04-09'});
  await app.changePlan(1,idea,null);
  assert.equal(trip.plan[0].day,'2026-04-09');
  await assert.rejects(app.changePlan(1,stop,null),/changed/);
});
