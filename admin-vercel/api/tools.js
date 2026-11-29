// /api/tools — Manage Tools (Firebase admin auth required).
//   GET    -> { ok, tools: [...] }            (newest first)
//   POST   { name, category, filename, icon, status } -> creates a tool
//   PUT    { id, name, category, filename, icon, status } -> edits a tool
//   DELETE ?id=123 -> deletes a tool
// Data lives in Firestore collection "admin_tools" (one doc per tool).
// First GET on an empty collection auto-imports tools.json (one-time seed).
'use strict';

const { listDocs, getDoc, createDoc, setDoc, deleteDoc } = require('../lib/firestore');
const { requireAuth } = require('../lib/auth');
const { send, getBody, getQuery, handleError } = require('../lib/http');

const COLLECTION = 'admin_tools';
const COUNTERS_COLLECTION = 'admin_settings';
const COUNTERS_ID = 'counters';

function sortDesc(tools) {
  return [...tools].sort((a, b) => (b.id || 0) - (a.id || 0));
}

function cleanToolInput(body) {
  return {
    name: String(body.name || '').trim(),
    category: String(body.category || '').trim(),
    filename: String(body.filename || body.file_url || '').trim(),
    icon: String(body.icon || body.icon_url || 'fas fa-cube').trim() || 'fas fa-cube',
    status: Number(body.status) === 0 ? 0 : 1,
  };
}

function publicTool(doc) {
  const { _id, ...rest } = doc;
  return rest;
}

const SEED_VERSION = 3;

async function loadTools(idToken) {
  const seedDoc = await getDoc(idToken, COUNTERS_COLLECTION, 'seed');
  const seededVersion = seedDoc ? Number(seedDoc.version) || 0 : 0;
  if (seededVersion < SEED_VERSION) {
    // (Re)import the bundled tools.json. Upsert every seed tool (safe to
    // run twice / concurrently), then remove stale docs not in the seed.
    const seedTools = require('../tools.json');
    const seedIds = new Set(seedTools.map((t) => String(t.id)));
    for (const t of seedTools) {
      await setDoc(idToken, COLLECTION, String(t.id), t);
    }
    const existing = await listDocs(idToken, COLLECTION);
    for (const d of existing) {
      if (!seedIds.has(d._id)) {
        await deleteDoc(idToken, COLLECTION, d._id);
      }
    }
    const maxId = seedTools.reduce((m, t) => Math.max(m, Number(t.id) || 0), 0);
    const counters = (await getDoc(idToken, COUNTERS_COLLECTION, COUNTERS_ID)) || {};
    await setDoc(idToken, COUNTERS_COLLECTION, COUNTERS_ID, { ...counters, toolSeq: maxId });
    await setDoc(idToken, COUNTERS_COLLECTION, 'seed', { version: SEED_VERSION });
  }
  const docs = await listDocs(idToken, COLLECTION);
  return docs.map(publicTool);
}

async function nextToolId(idToken) {
  const counters = (await getDoc(idToken, COUNTERS_COLLECTION, COUNTERS_ID)) || { toolSeq: 0, reportSeq: 0 };
  const next = (Number(counters.toolSeq) || 0) + 1;
  await setDoc(idToken, COUNTERS_COLLECTION, COUNTERS_ID, { ...counters, toolSeq: next });
  return next;
}

module.exports = async (req, res) => {
  try {
    const auth = await requireAuth(req);
    const idToken = auth.idToken;
    const method = req.method;

    if (method === 'GET') {
      const tools = await loadTools(idToken);
      return send(res, 200, { ok: true, tools: sortDesc(tools) });
    }

    if (method === 'POST') {
      const body = await getBody(req);
      const input = cleanToolInput(body);
      if (!input.name || !input.filename) {
        return send(res, 400, { ok: false, error: 'Name and File URL required.' });
      }
      const id = await nextToolId(idToken);
      const tool = { id, ...input, clicks: 0 };
      await createDoc(idToken, COLLECTION, String(id), tool);
      return send(res, 201, { ok: true, tool });
    }

    if (method === 'PUT') {
      const body = await getBody(req);
      const id = Number(body.id);
      const input = cleanToolInput(body);
      if (!id || !input.name || !input.filename) {
        return send(res, 400, { ok: false, error: 'Valid id, name and File URL required.' });
      }
      const existing = await getDoc(idToken, COLLECTION, String(id));
      if (!existing) return send(res, 404, { ok: false, error: 'Tool not found.' });
      const tool = { ...publicTool(existing), ...input };
      await setDoc(idToken, COLLECTION, String(id), tool);
      return send(res, 200, { ok: true, tool });
    }

    if (method === 'DELETE') {
      const id = Number(getQuery(req).get('id'));
      if (!id) return send(res, 400, { ok: false, error: 'Tool id required.' });
      const existing = await getDoc(idToken, COLLECTION, String(id));
      if (!existing) return send(res, 404, { ok: false, error: 'Tool not found.' });
      await deleteDoc(idToken, COLLECTION, String(id));
      return send(res, 200, { ok: true, deleted: id });
    }

    return send(res, 405, { ok: false, error: 'Method not allowed' });
  } catch (err) {
    return handleError(res, err);
  }
};
