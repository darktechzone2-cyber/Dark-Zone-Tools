// Firebase Authentication for the admin panel — zero dependencies.
// Login = Firebase Auth email/password (Identity Toolkit REST).
// Every API call carries the admin's Firebase ID token; verifyIdToken asks
// Google to validate it (accounts:lookup), then Firestore rules check the
// admins/{uid} membership doc. No passwords or session secrets live here.
'use strict';

const { WEB_KEY, getDoc } = require('./firestore');

const IDENTITY = 'https://identitytoolkit.googleapis.com/v1/accounts';
const SECURETOKEN = 'https://securetoken.googleapis.com/v1/token';

function authError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

async function signIn(email, password) {
  const res = await fetch(`${IDENTITY}:signInWithPassword?key=${WEB_KEY}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data || !data.idToken) {
    throw authError(401, 'Invalid credentials.');
  }
  return {
    idToken: data.idToken,
    refreshToken: data.refreshToken,
    expiresIn: Number(data.expiresIn) || 3600,
    uid: data.localId,
    email: data.email || email,
  };
}

async function refreshSession(refreshToken) {
  const res = await fetch(`${SECURETOKEN}?key=${WEB_KEY}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ grant_type: 'refresh_token', refresh_token: refreshToken }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data || !data.id_token) {
    throw authError(401, 'Session expired. Please log in again.');
  }
  return {
    idToken: data.id_token,
    refreshToken: data.refresh_token,
    expiresIn: Number(data.expires_in) || 3600,
    uid: data.user_id,
  };
}

// Validates the ID token with Google and confirms admins/{uid} exists.
// Returns { uid, email, idToken } or throws 401/403.
async function verifyIdToken(idToken) {
  if (!idToken) throw authError(401, 'Unauthorized');
  const res = await fetch(`${IDENTITY}:lookup?key=${WEB_KEY}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken }),
  });
  const data = await res.json().catch(() => null);
  const user = data && data.users && data.users[0];
  if (!res.ok || !user || !user.localId) {
    throw authError(401, 'Unauthorized');
  }
  const adminDoc = await getDoc(idToken, 'admins', user.localId);
  if (!adminDoc) {
    throw authError(403, 'This account is not an admin.');
  }
  return { uid: user.localId, email: user.email || '', idToken, admin: adminDoc };
}

// Throws 401/403 unless the request carries a valid admin Bearer token.
async function requireAuth(req) {
  const header = req.headers.authorization || '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) throw authError(401, 'Unauthorized');
  return verifyIdToken(match[1]);
}

module.exports = { signIn, refreshSession, verifyIdToken, requireAuth };
