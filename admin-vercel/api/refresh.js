// POST /api/refresh  { refreshToken } -> { ok, token, refreshToken, expiresIn }
'use strict';

const { refreshSession } = require('../lib/auth');
const { send, getBody, handleError } = require('../lib/http');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'Method not allowed' });
  try {
    const body = await getBody(req);
    const refreshToken = String(body.refreshToken || '');
    if (!refreshToken) return send(res, 400, { ok: false, error: 'Refresh token required.' });
    const session = await refreshSession(refreshToken);
    return send(res, 200, {
      ok: true,
      token: session.idToken,
      refreshToken: session.refreshToken,
      expiresIn: session.expiresIn,
    });
  } catch (err) {
    return handleError(res, err);
  }
};
