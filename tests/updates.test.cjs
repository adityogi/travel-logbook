const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');

const read = path => readFileSync(join(__dirname, '..', path), 'utf8');
const script = read('js/updates.js');
const hour = 3600000;
const release = { installed: '1.0.15', version: '1.0.16', build: 16, bytes: 5242880 };
const tick = () => new Promise(resolve => setImmediate(resolve));

async function phone(overrides = {}, storage = new Map()) {
  const nodes = Object.fromEntries([...read('index.html').matchAll(/ id="([^"]+)"/g)].map(([, id]) => [id, {}]));
  const events = {}, calls = [];
  let now = 100 * hour;
  const listen = (event, fn) => { events[event] = fn; };
  const document = {
    hidden: false, getElementById: id => nodes[id], addEventListener: listen,
    querySelector: () => Object.values(nodes).find(node => node.open)
  };
  const dialog = nodes.updateDialog;
  dialog.addEventListener = (name, fn) => { dialog[name + 'Handler'] = fn; };
  dialog.showModal = () => { dialog.open = true; };
  dialog.close = () => { dialog.open = false; events.close(); dialog.closeHandler(); };
  nodes.settingsToggle.toggleAttribute = (key, value) => { nodes.settingsToggle[key] = value; };
  nodes.settingsToggle.setAttribute = nodes.settingsToggle.toggleAttribute;
  const plugin = {
    addListener: listen,
    async check() { calls.push('check'); return release; },
    async download({build}) { calls.push('download ' + build); },
    async install({build}) { calls.push('install ' + build); return { installed: false }; },
    ...overrides
  };
  vm.runInNewContext(script, {
    Date: { now: () => now }, window: { addEventListener: listen }, document,
    localStorage: { getItem: k => storage.get(k), setItem: (k,v) => storage.set(k,v) },
    setInterval(fn, ms) { assert.equal(ms, hour); listen('timer', fn); },
    nativeApp: { getPlatform: () => 'android', Plugins: { AndroidUpdates: plugin, App: { addListener: listen } } }
  });
  await tick();
  return { ...nodes, dialog, document, events, calls, plugin, advance: ms => { now += ms; } };
}

test('browser, iOS and Android without the direct plugin do nothing', () => {
  for (const nativeApp of [null, {getPlatform: () => 'ios'}, {getPlatform: () => 'android', Plugins: {}}]) {
    vm.runInNewContext(script, {nativeApp});
  }
});

test('checks on launch, throttles resume, waits while hidden, and stays quiet on current builds', async () => {
  const b = await phone({check: async () => ({installed: release.installed})});
  assert.match(b.updateSummary.textContent, /1\.0\.15 is up to date/);
  b.plugin.check = async () => release;
  await b.events.resume();
  assert.ok(!b.dialog.open);
  b.advance(hour);
  b.document.hidden = true;
  await b.events.timer();
  assert.ok(!b.dialog.open);
  b.document.hidden = false;
  await b.events.visibilitychange();
  assert.ok(b.dialog.open);
  assert.match(b.updateVersion.textContent, /1\.0\.15 → 1\.0\.16 · 5.0 MB/);
  assert.ok(b.settingsToggle['data-update']);
});

test('Later snoozes just this build for one day and Settings can override it', async () => {
  const storage = new Map();
  const first = await phone({}, storage);
  assert.deepEqual(first.calls, ['check']);
  first.updateLater.onclick();
  const b = await phone({}, storage);
  assert.ok(!b.dialog.open);
  b.settingsPanel.open = true;
  await b.checkUpdates.onclick();
  assert.ok(b.dialog.open);
  b.dialog.close();
  b.settingsPanel.open = false;
  b.advance(24 * hour);
  await b.events.timer();
  assert.ok(b.dialog.open);
  const next = await phone({check: async () => ({...release, build: 17, version: '1.0.17'})}, storage);
  assert.ok(next.dialog.open);
});

test('failed checks are silent, reconnect retries and the prompt waits for an editor to close', async () => {
  const b = await phone({check: async () => { throw Error('Offline'); }});
  assert.ok(!b.dialog.open);
  assert.match(b.updateSummary.textContent, /Unable/);
  b.tripEditor.open = true;
  b.plugin.check = async () => release;
  await b.events.online();
  assert.ok(!b.dialog.open);
  b.tripEditor.open = false;
  b.events.close();
  assert.ok(b.dialog.open);
});

test('only a tap downloads the offered build and cancellation leaves a retry without downloading twice', async () => {
  const b = await phone();
  const task = b.updateNow.onclick();
  b.events.progress({percent: 60});
  assert.equal(b.updateProgress.value, 60);
  await task;
  assert.deepEqual(b.calls, ['check','download 16','install 16']);
  assert.ok(b.dialog.open && !b.updateNow.disabled);
  b.plugin.install = async () => { throw {code: 'PERMISSION'}; };
  await b.updateNow.onclick();
  assert.match(b.updateStatus.textContent, /Android settings/);
  b.plugin.install = async () => ({installed: true});
  await b.updateNow.onclick();
  assert.ok(!b.dialog.open);
  assert.equal(b.calls.filter(c => c.startsWith('download')).length, 1);
});

test('dismissing or leaving mid-download prevents surprise installer launches', async () => {
  for (const hide of [false, true]) {
    let done;
    const b = await phone({download: () => new Promise(resolve => { done = resolve; })});
    const task = b.updateNow.onclick();
    if (hide) b.document.hidden = true;
    else b.dialog.close();
    done();
    await task;
    assert.deepEqual(b.calls, ['check']);
    assert.ok(!b.updateNow.disabled);
  }
});

test('changed APK prompts for a fresh check and never starts installation', async () => {
  const b = await phone({download: async () => { throw {code: 'VERIFY'}; }});
  await b.updateNow.onclick();
  assert.match(b.updateStatus.textContent, /could not be verified/);
  await b.updateNow.onclick();
  assert.deepEqual(b.calls, ['check', 'check']);
  assert.ok(b.dialog.open);
});
