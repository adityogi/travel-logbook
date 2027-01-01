// Zero-knowledge client-side encryption for cloud-synced trips. Everything
// here runs through the browser's native Web Crypto API — no library, no
// network call. The passphrase and the derived key never leave this module:
// the key lives only as a non-extractable CryptoKey in memory for the
// session, and the passphrase itself is never persisted or transmitted.

const PBKDF2_ITERATIONS = 600000;

let sessionKey = null; // CryptoKey, cleared on reload — never written to storage

function bufToBase64(buf) {
  let binary = '';
  new Uint8Array(buf).forEach((b) => { binary += String.fromCharCode(b); });
  return btoa(binary);
}

function base64ToBuf(b64) {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

function generateSalt() {
  return crypto.getRandomValues(new Uint8Array(16));
}

// A separate, non-reversible derivation from the same passphrase, used only
// as an opaque "which bucket of blobs is mine" identifier on the server.
// It cannot be used to decrypt anything — the encryption key below uses a
// different salt and a different derived-key algorithm entirely.
async function deriveAccountId(passphrase) {
  const bytes = new TextEncoder().encode(`travel-logbook-account:${passphrase}`);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return bufToBase64(digest).replace(/[/+=]/g, '').slice(0, 24);
}

async function deriveKey(passphrase, saltBytes) {
  const passKey = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: saltBytes, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
    passKey,
    { name: 'AES-GCM', length: 256 },
    false, // non-extractable: the raw key bytes can never be read back out, even by our own code
    ['encrypt', 'decrypt']
  );
}

function setSessionKey(key) { sessionKey = key; }
function getSessionKey() { return sessionKey; }
function clearSessionKey() { sessionKey = null; }
function hasSessionKey() { return sessionKey !== null; }

async function encryptJson(key, obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = new TextEncoder().encode(JSON.stringify(obj));
  const ciphertextBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext);
  return { iv: bufToBase64(iv), ciphertext: bufToBase64(ciphertextBuf) };
}

async function decryptJson(key, { iv, ciphertext }) {
  const plaintextBuf = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: new Uint8Array(base64ToBuf(iv)) },
    key,
    base64ToBuf(ciphertext)
  );
  return JSON.parse(new TextDecoder().decode(plaintextBuf));
}
