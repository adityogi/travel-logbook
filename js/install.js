// Capture the one-use browser prompt before the rest of the journal starts up.
const showInstallGuide = (() => {
  const button = document.getElementById('installApp');
  const dialog = document.getElementById('installDialog');
  const native = document.getElementById('installNative');
  const message = document.getElementById('installMessage');
  const download = document.getElementById('downloadApk');
  const version = document.getElementById('apkVersion');
  const standalone = window.matchMedia('(display-mode: standalone), (display-mode: window-controls-overlay)');
  const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const android = /Android/i.test(navigator.userAgent);
  const mobile = apple || android;
  const link = new URL('./#install', location.href).href;
  const packaged = !!window.Capacitor?.isNativePlatform();
  document.getElementById('androidDownload').hidden = apple || packaged;
  let prompt, installed = false;

  // Pages caches static paths. Use a fresh URL on every tap, even if the
  // dialog has been open since before a deployment.
  function refreshDownload() {
    download.href = new URL('./downloads/Travel-Logbook.apk?t=' + Date.now(), location.href).href;
  }
  download.onclick = refreshDownload;

  async function showAndroidVersion() {
    refreshDownload();
    version.textContent = 'Latest signed Android release';
    try {
      const response = await fetch('./downloads/android.json?t=' + Date.now(), { cache: 'no-store' });
      if (!response.ok) return;
      const meta = await response.json();
      if (meta.version && meta.bytes > 0) {
        version.textContent = 'Version ' + meta.version + ' · ' + (meta.bytes / 1048576).toFixed(1) + ' MB';
      }
    } catch { /* The download link still works without metadata. */ }
  }

  function update() {
    const webInstalled = installed || standalone.matches || navigator.standalone === true;
    button.hidden = packaged || (!android && webInstalled);
    native.hidden = !prompt || button.hidden || webInstalled;
    if (button.hidden && dialog.open) dialog.close();
  }

  function guide(text = '') {
    if (button.hidden) return;
    message.textContent = text;
    document.getElementById('appleGuide').open = apple;
    document.getElementById('androidGuide').open = false;
    if (!apple) showAndroidVersion();
    if (dialog.open) return;
    // The bundled QR encodes only the public app URL, never a journal route.
    document.getElementById('installPhone').hidden = mobile ||
      link !== 'https://adityogi.github.io/travel-logbook/#install';
    dialog.showModal();
    dialog.scrollTop = 0;
  }

  async function install() {
    if (!prompt) return guide();
    const request = prompt;
    prompt = null;
    button.disabled = native.disabled = true;
    message.textContent = '';
    try {
      await request.prompt();
      const choice = await request.userChoice;
      if (choice.outcome === 'accepted') {
        if (dialog.open) dialog.close();
      } else if (dialog.open) guide();
    } catch {
      guide('Use the browser menu to finish installing.');
    } finally {
      button.disabled = native.disabled = false;
      update();
    }
  }

  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    prompt = event;
    update();
  });
  window.addEventListener('appinstalled', () => {
    installed = true;
    prompt = null;
    update();
  });
  standalone.addEventListener('change', update);
  button.onclick = () => guide();
  native.onclick = install;
  document.getElementById('copyInstallLink').onclick = async () => {
    try {
      await navigator.clipboard.writeText(link);
      message.textContent = 'Install link copied';
    } catch {
      message.textContent = link;
    }
  };
  update();
  return guide;
})();
