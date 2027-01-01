const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');

const read = path => readFileSync(join(__dirname, '..', path), 'utf8');
const root = 'https://adityogi.github.io/travel-logbook/';

function browser(userAgent, overrides = {}, options = {}) {
  const nodes = Object.fromEntries([...read('index.html').matchAll(/ id="([^"]+)"/g)].map(([, id]) => [id, {}]));
  const events = {};
  const mode = { matches: false, addEventListener: (name, handler) => { events[name] = handler; } };
  const dialog = nodes.installDialog;
  dialog.showModal = () => { dialog.open = true; };
  dialog.close = () => { dialog.open = false; };
  const guide = vm.runInNewContext(read('js/install.js') + '\nshowInstallGuide', {
    document: { getElementById: id => nodes[id] },
    window: {
      Capacitor: options.capacitor,
      matchMedia: () => mode,
      addEventListener: (name, handler) => { events[name] = handler; }
    },
    navigator: { userAgent, ...overrides },
    location: { href: root + 'index.html?action=new-trip#trip/private' },
    URL, fetch: options.fetch, Date: options.Date || Date
  });
  return { ...nodes, dialog, guide, events, mode };
}

test('iPhone and desktop-mode iPad show Safari steps, installed apps hide installation', () => {
  for (const b of [browser('iPhone'), browser('Macintosh', { platform: 'MacIntel', maxTouchPoints: 5 })]) {
    b.installApp.onclick();
    assert.ok(b.dialog.open && b.appleGuide.open);
    assert.ok(b.installPhone.hidden && b.installNative.hidden && b.androidDownload.hidden);
    b.mode.matches = true;
    b.events.change();
    assert.ok(!b.dialog.open && b.installApp.hidden);
  }
  const installed = browser('iPhone', { standalone: true });
  installed.guide();
  assert.ok(installed.installApp.hidden && !installed.dialog.open);
});

test('Android consumes a native prompt once, supports dismissal and late install availability', async () => {
  const b = browser('Android');
  let prompts = 0;
  const offer = outcome => b.events.beforeinstallprompt({
    preventDefault() {},
    prompt() { prompts++; },
    userChoice: Promise.resolve({ outcome })
  });
  offer('dismissed');
  assert.equal(prompts, 0);
  b.installApp.onclick();
  assert.equal(prompts, 0);
  assert.ok(b.dialog.open && !b.androidDownload.hidden && !b.installNative.hidden);
  await b.installNative.onclick();
  assert.equal(prompts, 1);
  assert.ok(b.dialog.open && !b.androidDownload.hidden && b.installNative.hidden);
  offer('accepted');
  assert.equal(b.installNative.hidden, false);
  await b.installNative.onclick();
  assert.equal(prompts, 2);
  assert.equal(b.dialog.open, false);
  b.events.appinstalled();
  assert.equal(b.installApp.hidden, false);
  b.installApp.onclick();
  assert.ok(!b.androidDownload.hidden && b.installNative.hidden);
});

test('a failed prompt leaves the browser instructions available', async () => {
  const b = browser('Android');
  b.events.beforeinstallprompt({ preventDefault() {}, prompt() { throw new Error('unavailable'); } });
  b.installApp.onclick();
  await b.installNative.onclick();
  assert.ok(b.dialog.open && !b.androidDownload.hidden && b.installNative.hidden);
  assert.equal(b.installApp.disabled, false);
});

test('the desktop handoff excludes current trip IDs, query parameters and actions', async () => {
  let copied;
  const b = browser('Desktop', { clipboard: { writeText: value => { copied = value; } } });
  b.installApp.onclick();
  assert.equal(b.installPhone.hidden, false);
  await b.copyInstallLink.onclick();
  assert.equal(copied, root + '#install');
});

test('the standalone start URL, home-screen icons and install guide are cached within the Pages scope', () => {
  const manifest = JSON.parse(read('manifest.json'));
  const assets = vm.runInNewContext(read('sw.js') + '\nASSETS', { self: { addEventListener() {} } });
  const urls = assets.map(asset => new URL(asset, root).href);
  assert.equal(manifest.display, 'standalone');
  assert.equal(new URL(manifest.scope, root).href, root);
  for (const file of [manifest.start_url, 'assets/install-qr.png', 'js/install.js', ...manifest.icons.map(icon => icon.src)]) {
    const url = new URL(file, root).href;
    assert.ok(url.startsWith(root) && urls.includes(url), file);
  }
});

test('APK uses a fresh public URL even in an Android PWA, with no private route or credentials', async () => {
  let now = 100, release = '1.0.13';
  const requests = [];
  const b = browser('Android', {}, {
    Date: { now: () => now },
    fetch: async (url, options) => {
      requests.push([url,options.cache]);
      return {ok:true, json:async () => ({version:release,bytes:5242880})};
    }
  });
  b.mode.matches = true;
  b.events.change();
  b.installApp.onclick();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(b.downloadApk.href,root + 'downloads/Travel-Logbook.apk?t=100');
  assert.equal(b.apkVersion.textContent,'Version 1.0.13 · 5.0 MB');
  now++;
  b.downloadApk.onclick();
  assert.equal(b.downloadApk.href,root + 'downloads/Travel-Logbook.apk?t=101');
  release = '1.0.14';
  b.dialog.close();
  b.guide();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(b.apkVersion.textContent,'Version 1.0.14 · 5.0 MB');
  assert.deepEqual(requests,[['./downloads/android.json?t=100','no-store'],['./downloads/android.json?t=101','no-store']]);
});

test('download survives unavailable metadata and is hidden in native apps', async () => {
  const b = browser('Desktop', {}, {fetch:async () => { throw Error('offline'); }});
  b.guide();
  await new Promise(resolve => setImmediate(resolve));
  assert.match(b.downloadApk.href,/\/downloads\/Travel-Logbook\.apk\?t=/);
  assert.equal(b.apkVersion.textContent,'Latest signed Android release');
  const native = browser('Android', {}, {capacitor:{isNativePlatform:()=>true}});
  native.guide();
  assert.ok(native.installApp.hidden && native.androidDownload.hidden && !native.dialog.open);
});

test('the offline worker never intercepts Android downloads or metadata', () => {
  const events = {};
  const assets = vm.runInNewContext(read('sw.js') + '\nASSETS', {self:{
    registration:{scope:root},addEventListener:(key,cb)=>{ events[key]=cb; }
  }});
  assert.ok(!assets.some(name=>name.includes('downloads/')));
  for (const file of ['Travel-Logbook.apk','android.json']) {
    events.fetch({request:{method:'GET', url:root+'downloads/'+file+'?t=124'},
      respondWith(){assert.fail('should bypass the worker');}});
  }
});
