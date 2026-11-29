// GET /api/stats — dashboard counters (Firebase admin auth required):
//   { ok, activeTools, totalClicks, reportsCount, mediaCount }
'use strict';

const { listDocs } = require('../lib/firestore');
const { requireAuth } = require('../lib/auth');
const { send, handleError } = require('../lib/http');

module.exports = async (req, res) => {
  try {
    const auth = await requireAuth(req);
    if (req.method !== 'GET') return send(res, 405, { ok: false, error: 'Method not allowed' });
    const [tools, reports, media] = await Promise.all([
      listDocs(auth.idToken, 'admin_tools'),
      listDocs(auth.idToken, 'admin_reports'),
      listDocs(auth.idToken, 'admin_media'),
    ]);
    const activeTools = tools.filter((t) => Number(t.status) === 1).length;
    const totalClicks = tools.reduce((sum, t) => sum + (Number(t.clicks) || 0), 0);
    return send(res, 200, {
      ok: true,
      activeTools,
      totalClicks,
      reportsCount: reports.length,
      mediaCount: media.length,
    });
  } catch (err) {
    return handleError(res, err);
  }
};
