// The first five colours are the swatches. The last two are high-contrast
// action colours for light and dark surfaces.
const PALETTES = {
  'Mallard':       '6AC9DE 436FE2 0F8F7D 236298 0A3740 11675F 66DDC5',
  'Sky Silk':      'DDE4EF C4D4EF ADC5ED 99B6EC 85A8E9 2756AB A9CBFF',
  'Chameleon':     'EACC9F E38404 CA9021 E35721 668847 B5401C FFAB6C',
  'Petrichor':     'EFE4D9 E8838C D7578A A33778 42144E 982C72 FF97C2',
  'Goldenrod':     'E8CF21 C2B104 9A9504 747D09 324F05 516300 DEEB59',
  'Odyssey':       'FAB3AE E9635B 736FCA A74757 36263B 5E47AC CDC1FF',
  'Cantaloupe':    'D9E3CF B2C998 EEAE86 87BE81 DE8F52 36704A A7E49E',
  'Sandstone':     'F49FA4 DE4428 D74429 982138 3D0B3C B52633 FF998B',
  'Headlight':     'F8F0AC B2AF86 6B3155 580C29 070000 75294A F8F0AC',
  'Gold Engraving':'E1C98C C08F35 9D7329 724813 2A1705 84500F EBC875'
};

const appearance = (() => {
  const root = document.documentElement;
  const system = matchMedia('(prefers-color-scheme: dark)');
  const settings = { palette: 'Mallard', mode: 'system', dots: false, glass: true };
  try {
    const saved = JSON.parse(localStorage.getItem('logbook-look'));
    if (saved && Object.hasOwn(PALETTES, saved.palette)) settings.palette = saved.palette;
    if (['light','dark','system'].includes(saved?.mode)) settings.mode = saved.mode;
    if (saved?.dots === true) settings.dots = true;
    if (saved?.glass === false) settings.glass = false;
  } catch { /* Preferences are optional. */ }

  function colours(name) { return PALETTES[name].split(' ').map(x => '#' + x); }
  function apply() {
    const dark = settings.mode === 'system' ? system.matches : settings.mode === 'dark';
    const palette = colours(settings.palette);
    root.dataset.tone = dark ? 'dark' : 'light';
    root.dataset.dots = settings.dots;
    root.dataset.glass = settings.glass;
    root.style.colorScheme = root.dataset.tone;
    palette.slice(0,5).forEach((color, i) => root.style.setProperty('--sw'+i, color));
    root.style.setProperty('--accent', palette[dark ? 6 : 5]);
    document.querySelector('meta[name=theme-color]').content = dark ? '#10161c' : '#faf9f5';
    for (const el of document.querySelectorAll('[data-look]')) {
      el.setAttribute('aria-pressed', el.value === String(settings[el.dataset.look]));
    }
  }
  apply();
  system.addEventListener('change', apply);
  function wire() {
    const dialog = document.getElementById('appearance');
    const grid = document.getElementById('paletteGrid');
    for (const name of Object.keys(PALETTES)) {
      const button = document.createElement('button');
      button.dataset.look = 'palette';
      button.value = name;
      const sample = document.createElement('span');
      const [a,b,c,d,e] = colours(name);
      sample.style.background = `radial-gradient(ellipse at 10% 10%, ${a}, transparent 62%), radial-gradient(ellipse at 92% 100%, ${e}, transparent 65%), linear-gradient(145deg,${b} 15%,${c},${d} 80%)`;
      button.append(sample, name);
      grid.append(button);
    }
    dialog.addEventListener('click', event => {
      const option = event.target.closest('[data-look]');
      if (!option) return;
      const key = option.dataset.look;
      settings[key] = typeof settings[key] === 'boolean' ? !settings[key] : option.value;
      apply();
      try { localStorage.setItem('logbook-look', JSON.stringify(settings)); } catch { /* session only */ }
    });
    document.getElementById('appearanceToggle').onclick = () => dialog.showModal();
    apply();
  }
  document.addEventListener('DOMContentLoaded', wire);
  return settings;
})();
