// /api/media — Uploaded Media index (Firebase admin auth required).
//   GET    -> { ok, media: [{ name, size, mtime }] }  (newest first)
//   DELETE ?name=example.png -> removes the entry from the index ONLY.
// Data lives in Firestore collection "admin_media" (one doc per file).
// The actual media files still live on the old InfinityFree PHP host
// (M/uploads/media). Deleting here does NOT delete the file there.
'use strict';

const { listDocs, getDoc, deleteDoc } = require('../lib/firestore');
const { requireAuth } = require('../lib/auth');
const { send, getQuery, handleError } = require('../lib/http');

const COLLECTION = 'admin_media';

module.exports = async (req, res) => {
  try {
    const auth = await requireAuth(req);
    const idToken = auth.idToken;

    if (req.method === 'GET') {
      const docs = await listDocs(idToken, COLLECTION);
      const media = docs.map(({ _id, ...rest }) => rest).sort((a, b) => (b.mtime || 0) - (a.mtime || 0));
      return send(res, 200, { ok: true, media });
    }

    if (req.method === 'DELETE') {
      const name = String(getQuery(req).get('name') || '').trim();
      if (!name || name.includes('/') || name.includes('\\') || name === '.' || name === '..') {
        return send(res, 400, { ok: false, error: 'Valid file name required.' });
      }
      const existing = await getDoc(idToken, COLLECTION, name);
      if (!existing) return send(res, 404, { ok: false, error: 'File not found in the media index.' });
      await deleteDoc(idToken, COLLECTION, name);
      return send(res, 200, { ok: true, deleted: name });
    }

    return send(res, 405, { ok: false, error: 'Method not allowed' });
  } catch (err) {
    return handleError(res, err);
  }
};
