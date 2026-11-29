// POST /api/login  { email, password } -> { ok, token, refreshToken, expiresIn, username, uid }
// Firebase Auth sign-in + admins/{uid} membership check.
'use strict';

const { signIn, verifyIdToken } = require('../lib/auth');
const { send, getBody, handleError } = require('../lib/http');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'Method not allowed' });
  try {
    const body = await getBody(req);
    const email = String(body.email || body.username || '').trim();
    const password = String(body.password || '');
    if (!email || !password) {
      return send(res, 400, { ok: false, error: 'Email and password required.' });
    }
    const session = await signIn(email, password);
    // Throws 403 when the account is not in the admins collection.
    await verifyIdToken(session.idToken);
    return send(res, 200, {
      ok: true,
      token: session.idToken,
      refreshToken: session.refreshToken,
      expiresIn: session.expiresIn,
      username: session.email,
      uid: session.uid,
    });
  } catch (err) {
    return handleError(res, err);
  }
};
