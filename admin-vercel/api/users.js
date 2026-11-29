// GET /api/users — Admin Users list (Firebase admin auth required).
// Firestore rules let an admin read only their own admins/{uid} doc, so
// this returns the signed-in admin's own profile. No secrets are returned.
'use strict';

const { requireAuth } = require('../lib/auth');
const { send, handleError } = require('../lib/http');

module.exports = async (req, res) => {
  try {
    const auth = await requireAuth(req);
    if (req.method !== 'GET') return send(res, 405, { ok: false, error: 'Method not allowed' });
    const admin = auth.admin || {};
    const users = [{
      id: auth.uid,
      username: admin.email || auth.email,
      role: admin.role || 'admin',
      created_at: admin.created_at || '',
    }];
    return send(res, 200, { ok: true, users });
  } catch (err) {
    return handleError(res, err);
  }
};
