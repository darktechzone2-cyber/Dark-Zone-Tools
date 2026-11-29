// /api/settings — Site Settings (Firebase admin auth required).
//   GET -> { ok, settings: { toolkit_name, channel_link } }
//   PUT { toolkit_name, channel_link } -> saves them
// Data lives in Firestore doc admin_settings/main.
'use strict';

const { getDoc, setDoc } = require('../lib/firestore');
const { requireAuth } = require('../lib/auth');
const { send, getBody, handleError } = require('../lib/http');

const COLLECTION = 'admin_settings';
const DOC_ID = 'main';
const DEFAULTS = {
  toolkit_name: 'Dark Zone Toolkit',
  channel_link: 'https://whatsapp.com/channel/0029Vb9oK008V0txIkc3oj3z',
};

module.exports = async (req, res) => {
  try {
    const auth = await requireAuth(req);
    const idToken = auth.idToken;

    if (req.method === 'GET') {
      const stored = await getDoc(idToken, COLLECTION, DOC_ID);
      const settings = stored ? { ...DEFAULTS, toolkit_name: stored.toolkit_name, channel_link: stored.channel_link } : DEFAULTS;
      return send(res, 200, { ok: true, settings });
    }

    if (req.method === 'PUT') {
      const body = await getBody(req);
      const toolkitName = String(body.toolkit_name || '').trim();
      const channelLink = String(body.channel_link || '').trim();
      if (!toolkitName || !channelLink) {
        return send(res, 400, { ok: false, error: 'Toolkit name and channel link are required.' });
      }
      await setDoc(idToken, COLLECTION, DOC_ID, { toolkit_name: toolkitName, channel_link: channelLink });
      return send(res, 200, { ok: true, settings: { toolkit_name: toolkitName, channel_link: channelLink } });
    }

    return send(res, 405, { ok: false, error: 'Method not allowed' });
  } catch (err) {
    return handleError(res, err);
  }
};
