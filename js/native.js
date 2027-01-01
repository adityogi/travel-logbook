// Native builds bundle the same local journal. Browser installs still use the
// service worker, file inputs and regular browser downloads.
const nativeApp = window.Capacitor?.isNativePlatform() ? window.Capacitor : null;
if (nativeApp) {
  document.documentElement.dataset.native = nativeApp.getPlatform();
  if (nativeApp.getPlatform() === 'android') {
    nativeApp.Plugins.App.addListener('backButton', ({ canGoBack }) => {
      const dialog = document.activeElement?.closest('dialog[open]') || [...document.querySelectorAll('dialog[open]')].at(-1);
      if (dialog) dialog.close();
      else if (canGoBack) history.back();
      else if (location.hash && location.hash !== '#trips') location.hash = 'trips';
      else nativeApp.Plugins.App.minimizeApp();
    });
  }
}

async function saveFile(blob, filename) {
  if (!blob) return notify('Could not create this file.');
  if (!nativeApp) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
    return;
  }
  const { Filesystem, Share } = nativeApp.Plugins;
  const path = 'exports/' + Date.now() + '-' + filename.replace(/[^A-Za-z0-9_.-]/g, '_');
  const options = { path, directory: 'CACHE' };
  try {
    // Encode in bounded chunks so long recaps don't cross the bridge in one call.
    let uri;
    for (let i = 0; i < blob.size; i += 393216) {
      const data = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result.split(',')[1]);
        reader.onerror = reject;
        reader.readAsDataURL(blob.slice(i, i + 393216));
      });
      if (i === 0) ({uri} = await Filesystem.writeFile({ ...options, recursive: true, data }));
      else await Filesystem.appendFile({ ...options, data });
    }
    await Share.share({ files: [uri], title: filename });
  } catch {
    notify('File sharing was cancelled or unavailable.');
  }
}
