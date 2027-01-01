// Music preferences are local and separate from journal data and sync keys.
const SOUNDTRACKS = {
  coast: { title: 'Coast Road', genre: 'Acoustic', bpm: 100 },
  pulse: { title: 'Open Sky', genre: 'Electronic', bpm: 120 },
  metro: { title: 'Last Train', genre: 'Lo-fi', bpm: 80 },
  silent: { title: 'No music', genre: 'Silent' }
};

function chooseSound(profile, modes) {
  if (Object.hasOwn(SOUNDTRACKS, profile.style)) return { id: profile.style, reason: 'Your profile preference' };
  const scores = { coast: 0, pulse: 0, metro: 0 };
  for (const id of profile.picks || []) if (Object.hasOwn(scores, id)) scores[id]++;
  const top = modes[0]?.[0];
  const match = ['flight','motorbike','scooter'].includes(top) ? 'pulse' :
    ['train','bus','taxi','metro'].includes(top) ? 'metro' : 'coast';
  scores[match] += 0.5;
  const id = Object.keys(scores).sort((a,b) => scores[b] - scores[a])[0];
  const reason = scores[id] >= 1 ? 'Based on your recent soundtrack picks' :
    top ? 'Picked for your ' + transport(top).label.toLowerCase() + ' journeys' : 'A gentle first mix for your travels';
  return { id, reason };
}

const travelProfile = (() => {
  let user = null;
  const key = () => 'travel-music:' + (user ? user.uid : 'guest');
  function current() {
    let saved;
    try { saved = user?.local ? user.preferences : JSON.parse(localStorage.getItem(key())); } catch { /* Storage is optional. */ }
    return {
      name: String(saved?.name ?? user?.name ?? '').slice(0,24),
      style: saved?.style || 'auto',
      picks: Array.isArray(saved?.picks) ? saved.picks.slice(-6) : []
    };
  }
  async function store(profile) {
    try {
      if (user?.local) {
        const account = user;
        await account.save(profile);
        account.preferences = profile;
      } else localStorage.setItem(key(), JSON.stringify(profile));
      return true;
    } catch { return false; }
  }
  function hydrate() {
    const profile = current();
    $('#accountToggle').className = user ? 'icon-btn signed' : 'icon-btn';
    $('#accountToggle').title = user ? 'Account · ' + user.email : 'Account and sign-in';
    $('#profileIdentity').textContent = user ? user.email : 'Local profile on this device';
    $('#profileLabel').textContent = profile.name || 'Travel profile';
    $('#profileInitial').textContent = Array.from(profile.name)[0]?.toUpperCase() || '♪';
    $('#tasteName').value = profile.name;
    $('#tasteStyle').value = profile.style;
    $('#resetTaste').hidden = !profile.picks.length;
    $('#tasteStatus').textContent = '';
  }
  function open() {
    hydrate();
    $('#profileDialog').showModal();
  }
  $('#accountToggle').onclick = () => {
    open();
    $('#signInOptions').open = !user;
    $('#profileDialog').scrollTop = 0;
  };
  $('#profileToggle').onclick = $('#openTaste').onclick = open;
  $('#tasteForm').onsubmit = async e => {
    e.preventDefault();
    const profile = { ...current(), name: $('#tasteName').value.trim(), style: $('#tasteStyle').value };
    if (!await store(profile)) {
      $('#tasteStatus').textContent = 'Storage is unavailable. Free some space to save your profile.';
      return;
    }
    hydrate();
    $('#profileDialog').close();
  };
  $('#resetTaste').onclick = async () => {
    const ok = await store({ ...current(), picks: [] });
    $('#tasteStatus').textContent = ok ? 'Forgot your recent music choices.' : 'Storage unavailable.';
    $('#resetTaste').hidden = ok;
  };
  hydrate();
  return {
    current, open,
    identify(account) { user = account; hydrate(); },
    picked(id) {
      if (!SOUNDTRACKS[id]?.bpm) return;
      const profile = current();
      profile.picks = [...profile.picks, id].slice(-6);
      return store(profile);
    }
  };
})();
