// Firebase public app identifiers. Credentials stay in memory for this session.
const accountConfig = { apiKey: 'AIzaSyAKzQ9TxyEjE4Klr4dEV67FVGVmcvQeZxs', googleClient: '946639993023-8jjkd7i6t3nf1p9p9659rg2ls5i696h8.apps.googleusercontent.com' };

async function deviceProfile(email, password, create) {
  const id = 'travel-profile:' + await deriveAccountId('profile:' + email);
  const stored = localStorage.getItem(id);
  if (create && stored) throw Error('A profile for this email already exists on this device.');
  if (!create && !stored) throw Error('No local profile found for this email on this device.');
  const salt = create ? generateSalt() : base64ToBuf(JSON.parse(stored).salt);
  const key = await deriveKey(password, salt);
  let revision = stored;
  async function save(preferences) {
    const encrypted = await encryptJson(key, preferences);
    if (localStorage.getItem(id) !== revision) throw Error('Profile changed. Sign in again.');
    revision = JSON.stringify({ ...encrypted, salt: bufToBase64(salt) });
    localStorage.setItem(id, revision);
  }
  let preferences;
  if (create) {
    preferences = { name: '', style: 'auto', picks: [] };
    await save(preferences);
  } else {
    try { preferences = await decryptJson(key, JSON.parse(stored)); }
    catch { throw Error('Could not unlock this profile. Check your password.'); }
  }
  return { local: true, uid: id, email, preferences, save, remove: () => localStorage.removeItem(id) };
}

async function firebaseAccount(action, fields) {
  const response = await fetch('https://identitytoolkit.googleapis.com/v1/accounts:' + action +
    '?key=' + encodeURIComponent(accountConfig.apiKey), {
      method: 'POST', headers: {'Content-Type':'application/json'},
      body: JSON.stringify(fields), cache: 'no-store', referrerPolicy: 'no-referrer'
    });
  const result = await response.json();
  if (!response.ok) {
    const message = result.error?.message || '';
    if (message.startsWith('WEAK_PASSWORD')) throw Error('Choose a stronger password.');
    if (message === 'TOO_MANY_ATTEMPTS_TRY_LATER') throw Error('Too many attempts. Try again later.');
    if (action === 'delete') throw Error('Sign out and sign in again before deleting your profile.');
    throw Error('Account request failed. Check your sign-in details and connection.');
  }
  return result;
}

(() => {
  let account, pending = false;
  const source = $('#profileSource');
  const configured = !!accountConfig.apiKey;
  const cloud = () => configured && source.value === 'cloud';
  const options = $('#signInOptions'), form = $('#loginForm'), status = $('#accountError');
  const email = $('#profileEmail'), password = $('#profilePassword'), google = $('#googleLogin');
  $('#profileSourceLabel').hidden = !configured;
  source.onchange = () => {
    form.reset();
    status.textContent = '';
    $('#accountScope').textContent = cloud() ? 'Use your account to switch music profiles. Preferences are saved on this device.' :
      'Device-only sign-in. Use an email as a label and a new password with at least 10 characters. No email is sent. There is no password recovery.';
    $('#resetPassword').hidden = !cloud();
    google.hidden = !cloud() || !google.childElementCount;

  };
  source.onchange();
  function identify(user) {
    account = user;
    options.open = false;
    options.hidden = !!user;
    $('#signedInActions').hidden = !user;
    form.reset();
    status.textContent = '';
    travelProfile.identify(user);
  }
  async function run(task) {
    if (pending) return;
    pending = true;
    source.disabled = form.inert = google.inert = $('#signedInActions').inert = true;
    status.textContent = 'Please wait…';
    try { await task(); }
    catch (error) {
      status.textContent = error.name === 'Error' ? error.message : 'Could not complete that request. Check your connection and device storage.';
    } finally {
      pending = false;
      password.value = '';
      source.disabled = form.inert = google.inert = $('#signedInActions').inert = false;
    }
  }
  async function connect(action, payload) {
    const result = await firebaseAccount(action, {...payload, returnSecureToken:true});
    selectFirebaseProfile(result);
  }
  function selectFirebaseProfile(result) {
    if (!result.localId || !result.idToken) throw Error('Sign-in could not be verified.');
    identify({uid:'firebase:' + result.localId, email:result.email, name:'',
      remove: async () => {
        await firebaseAccount('delete', {idToken:result.idToken});
        localStorage.removeItem('travel-music:firebase:' + result.localId);
      }
    });
  }
  form.onsubmit = event => {
    event.preventDefault();
    const create = event.submitter?.value === 'create';
    run(async () => {
      const address = email.value.trim().toLowerCase();
      if (create && password.value.length < 10) throw Error('Choose a password with at least 10 characters.');
      if (cloud()) await connect(create ? 'signUp' : 'signInWithPassword', {email:address,password:password.value});
      else identify(await deviceProfile(address, password.value, create));
      $('#tasteName').focus();
    });
  };
  $('#profileSignOut').onclick = () => {
    identify(null);
  };
  $('#deleteProfile').onclick = async () => {
    const message = account.local ? 'Remove this device profile and its music preferences. Your trips stay here.' :
      'Delete your online Travel Logbook account and its music preferences on this device. Your trips stay here.';
    if (!await ask('Delete your profile?', message, 'Delete profile')) return;
    run(async () => { await account.remove(); identify(null); });
  };
  $('#resetPassword').onclick = () => {
    if (!email.reportValidity()) return;
    run(async () => {
      await firebaseAccount('sendOobCode', {requestType:'PASSWORD_RESET', email:email.value.trim()});
      status.textContent = 'If this email is registered, check your inbox for a reset link.';
    });
  };
  if (!configured || !accountConfig.googleClient) return;
  const signIn = token => connect('signInWithIdp', {
    requestUri: 'https://adityogi.github.io/travel-logbook/',
    postBody: new URLSearchParams({id_token:token,providerId:'google.com'}).toString()
  });
  const button = document.createElement('button');
  button.textContent = 'Sign in with Google';
  if (nativeApp?.getPlatform() === 'android') {
    button.onclick = () => run(async () => {
      const { credential } = await nativeApp.Plugins.LogbookIdentity.choose();
      await signIn(credential);
    });
  } else if (!nativeApp) {
    // Use the Firebase-hosted OAuth handler. The Pages origin is authorized
    // in Firebase. Do not persist the provider credential in this browser.
    let load;
    function prepare() {
      if (load) return;
      button.disabled = true;
      button.textContent = 'Loading Google sign-in…';
      load = Promise.all([
        import('https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js'),
        import('https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js')
      ]).then(([app, auth]) => {
        const projectId = 'adityogi-travel-logbook';
        const client = app.initializeApp({apiKey:accountConfig.apiKey, projectId, authDomain:projectId + '.firebaseapp.com'});
        const instance = auth.initializeAuth(client, {
          persistence:auth.inMemoryPersistence, popupRedirectResolver:auth.browserPopupRedirectResolver
        });
        button.onclick = () => run(async () => {
          try {
            const {user} = await auth.signInWithPopup(instance, new auth.GoogleAuthProvider());
            selectFirebaseProfile({localId:user.uid, email:user.email, idToken:await user.getIdToken()});
          } catch (err) {
            if (err.code === 'auth/popup-closed-by-user') throw Error('Google sign-in cancelled.');
            throw Error('Could not open Google sign-in. Allow pop-ups and try again, or use email.');
          } finally {
            await auth.signOut(instance);
          }
        });
      }).catch(() => {
        load = null;
        button.onclick = prepare;
        status.textContent = 'Google sign-in is unavailable. Reconnect and retry, or use email.';
      }).finally(() => {
        button.disabled = false;
        button.textContent = 'Sign in with Google';
      });
    }
    button.onclick = prepare;
    options.addEventListener('toggle', () => { if (options.open && cloud()) prepare(); });
    source.addEventListener('change', () => { if (cloud()) prepare(); });
  } else return;
  google.hidden = !cloud();
  google.append(button);
})();
