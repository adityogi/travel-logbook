// Only the direct Android build registers this plugin. The browser, Play and
// iOS builds keep their own update mechanisms and make no release requests.
(() => {
  if (nativeApp?.getPlatform() !== 'android') return;
  const plugin = nativeApp.Plugins.AndroidUpdates;
  if (!plugin) return;

  const element = id => document.getElementById(id);
  const dialog = element('updateDialog');
  const summary = element('updateSummary');
  const checkButton = element('checkUpdates');
  const later = element('updateLater');
  const update = element('updateNow');
  const status = element('updateStatus');
  const progress = element('updateProgress');
  const settings = element('settingsToggle');
  const hour = 3600000;
  const snoozeKey = 'logbook-update-later';
  let offer, checking = false, busy = false, downloaded = false;
  let lastCheck = 0, pending = false, retryCheck = false;

  function snoozed(build) {
    try {
      const saved = JSON.parse(localStorage.getItem(snoozeKey));
      return saved?.build === build && saved.until > Date.now();
    } catch { return false; }
  }

  function present(manual = false) {
    if (!pending || dialog.open || document.hidden) return;
    // Don't interrupt a draft, a photo picker, or a recap.
    if (!manual && document.querySelector('dialog[open]')) return;
    pending = false;
    downloaded = retryCheck = false;
    status.textContent = '';
    update.textContent = 'Update now';
    progress.hidden = true;
    element('updateVersion').textContent = offer.installed + ' → ' + offer.version +
      ' · ' + (offer.bytes / 1048576).toFixed(1) + ' MB';
    dialog.showModal();
  }

  async function check(manual = false) {
    if (checking || busy || dialog.open || document.hidden) return;
    if (!manual && Date.now() - lastCheck < 5 * 60000) return;
    checking = checkButton.disabled = true;
    pending = false;
    lastCheck = Date.now();
    summary.textContent = 'Checking for updates…';
    try {
      offer = await plugin.check();
      settings.toggleAttribute('data-update', !!offer.build);
      settings.setAttribute('aria-label', offer.build ? 'Settings, update available' : 'Settings');
      if (!offer.build) {
        summary.textContent = 'Version ' + offer.installed + ' is up to date.';
        return;
      }
      summary.textContent = 'Version ' + offer.installed + ' installed. Update to ' + offer.version + ' available.';
      pending = manual || !snoozed(offer.build);
      present(manual && element('settingsPanel').open);
    } catch {
      lastCheck = 0;
      summary.textContent = 'Unable to check for updates. Check your connection and try again.';
    } finally {
      checking = checkButton.disabled = false;
    }
  }

  plugin.addListener('progress', ({ percent }) => {
    if (!busy || progress.hidden) return;
    progress.value = percent;
    status.textContent = 'Downloading… ' + percent + '%';
  });

  update.onclick = async () => {
    if (busy || !dialog.open) return;
    if (retryCheck) {
      dialog.close();
      return check(true);
    }
    busy = update.disabled = checkButton.disabled = true;
    const request = { build: offer.build };
    try {
      if (!downloaded) {
        progress.value = 0;
        progress.hidden = false;
        status.textContent = 'Downloading…';
        await plugin.download(request);
        downloaded = true;
      }
      progress.hidden = true;
      if (!dialog.open) return;
      if (document.hidden) {
        status.textContent = 'Download complete. Tap Continue to install.';
        return;
      }
      status.textContent = 'Verifying update and opening the Android installer…';
      later.disabled = true;
      const result = await plugin.install(request);
      if (result.installed) {
        dialog.close();
        summary.textContent = 'Update installed. Reopen Travel Logbook.';
      } else {
        status.textContent = 'Installation didn’t finish. Tap Continue to try again.';
      }
    } catch (error) {
      retryCheck = error.code === 'VERIFY';
      if (retryCheck) {
        status.textContent = 'The download could not be verified. Check for a fresh copy.';
      } else if (error.code === 'PERMISSION') {
        status.textContent = 'Installation is still off. Tap Continue to open Android settings again.';
      } else {
        status.textContent = downloaded ? 'Could not start installation. Tap Continue to retry.' :
          'Download failed. Check your connection and available space.';
      }
    } finally {
      progress.hidden = true;
      update.textContent = retryCheck ? 'Check again' : downloaded ? 'Continue' : 'Retry download';
      busy = update.disabled = later.disabled = checkButton.disabled = false;
    }
  };

  later.onclick = () => dialog.close();
  dialog.addEventListener('close', () => {
    if (retryCheck) return;
    try {
      localStorage.setItem(snoozeKey, JSON.stringify({ build: offer.build, until: Date.now() + 24 * hour }));
    } catch { /* Manual checks remain available if storage is full. */ }
  });
  document.addEventListener('close', () => present(), true);
  element('appUpdates').hidden = false;
  checkButton.onclick = () => check(true);
  function resume() {
    if (!document.hidden) {
      present();
      return check();
    }
  }
  document.addEventListener('visibilitychange', resume);
  nativeApp.Plugins.App.addListener('resume', resume);
  window.addEventListener('online', resume);
  setInterval(resume, hour);
  resume();
})();
