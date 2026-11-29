// /api/reports — User Reports (Firebase admin auth required).
//   GET    -> { ok, reports: [...] }   (newest first)
//   DELETE ?id=123 -> clears a report
// Data lives in Firestore collection "admin_reports" (one doc per report).
'use strict';

const { listDocs, getDoc, deleteDoc } = require('../lib/firestore');
const { requireAuth } = require('../lib/auth');
const { send, getQuery, handleError } = require('../lib/http');

const COLLECTION = 'admin_reports';

module.exports = async (req, res) => {
  try {
    const auth = await requireAuth(req);
    const idToken = auth.idToken;

    if (req.method === 'GET') {
      const docs = await listDocs(idToken, COLLECTION);
      const reports = docs.map(({ _id, ...rest }) => rest).sort((a, b) => (b.id || 0) - (a.id || 0));
      return send(res, 200, { ok: true, reports });
    }

    if (req.method === 'DELETE') {
      const id = Number(getQuery(req).get('id'));
      if (!id) return send(res, 400, { ok: false, error: 'Report id required.' });
      const existing = await getDoc(idToken, COLLECTION, String(id));
      if (!existing) return send(res, 404, { ok: false, error: 'Report not found.' });
      await deleteDoc(idToken, COLLECTION, String(id));
      return send(res, 200, { ok: true, deleted: id });
    }

    return send(res, 405, { ok: false, error: 'Method not allowed' });
  } catch (err) {
    return handleError(res, err);
  }
};
