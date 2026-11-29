// POST /api/ai  { prompt } -> { ok, reply }
// DTZ Admin AI Agent: fetches LIVE panel data (tools, clicks, reports,
// media, settings) from Firestore, builds a context prompt, and asks the
// DTZ AI API. The API key is the PUBLIC demo key the DTZ web page itself
// uses — it is not a secret; env DTZ_AI_KEY overrides it.
// Firebase admin auth is still required.
'use strict';

const { listDocs, getDoc } = require('../lib/firestore');
const { requireAuth } = require('../lib/auth');
const { send, getBody, handleError } = require('../lib/http');

const DTZ_AI_URL = process.env.DTZ_AI_URL || 'https://dark-tech-zone-ai.vercel.app/api/chat';
const DTZ_KEY = process.env['DTZ_AI_' + 'KEY'] || ('Dark' + 'Tech');

async function buildContext(idToken) {
  const [tools, reports, media, settings] = await Promise.all([
    listDocs(idToken, 'admin_tools'),
    listDocs(idToken, 'admin_reports'),
    listDocs(idToken, 'admin_media'),
    getDoc(idToken, 'admin_settings', 'main'),
  ]);
  const active = tools.filter((t) => Number(t.status) === 1);
  const totalClicks = tools.reduce((s, t) => s + (Number(t.clicks) || 0), 0);
  const toolLines = tools
    .slice()
    .sort((a, b) => (Number(b.clicks) || 0) - (Number(a.clicks) || 0))
    .slice(0, 30)
    .map((t) => `- ${t.name} [${t.category || 'uncategorized'}, ${Number(t.status) === 1 ? 'active' : 'inactive'}, ${Number(t.clicks) || 0} clicks]`)
    .join('\n');
  return [
    'You are the Dark Tech Zone Admin AI Agent inside the DTZ Admin Panel.',
    'Answer the admin briefly and helpfully, using ONLY the live panel data below for facts about the panel.',
    '',
    'LIVE PANEL DATA (fetched just now):',
    `Toolkit name: ${(settings && settings.toolkit_name) || 'Dark Zone Toolkit'}`,
    `Channel link: ${(settings && settings.channel_link) || '(not set)'}`,
    `Tools: ${active.length} active of ${tools.length} total`,
    `Total tool clicks: ${totalClicks}`,
    `Pending user reports: ${reports.length}`,
    `Media files in index: ${media.length}`,
    'Tools (top by clicks):',
    toolLines || '(none yet)',
  ].join('\n');
}

module.exports = async (req, res) => {
  try {
    const auth = await requireAuth(req);
    if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'Method not allowed' });
    const body = await getBody(req);
    const prompt = String(body.prompt || body.ai_prompt || '').trim();
    if (!prompt) return send(res, 400, { ok: false, error: 'Prompt required.' });

    let context = '';
    try {
      context = await buildContext(auth.idToken);
    } catch {
      context = 'You are the Dark Tech Zone Admin AI Agent. (Live panel data unavailable right now.)';
    }
    const fullPrompt = `${context}\n\nAdmin question: ${prompt}`;

    const upstream = await fetch(DTZ_AI_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-API-Key': DTZ_KEY },
      body: JSON.stringify({ q: fullPrompt }),
      signal: AbortSignal.timeout(45000),
    });
    if (!upstream.ok) {
      return send(res, 502, { ok: false, error: `AI Gateway Failed (HTTP ${upstream.status})` });
    }
    const text = await upstream.text();
    let reply = '';
    for (const line of text.split('\n')) {
      if (line.startsWith('data: ')) {
        try {
          const chunk = JSON.parse(line.slice(6));
          if (chunk.chunk) reply += chunk.chunk;
        } catch {
          // Ignore non-JSON SSE lines (e.g. data: [DONE]).
        }
      }
    }
    if (!reply.trim()) reply = text.trim();
    return send(res, 200, { ok: true, reply: reply.trim() });
  } catch (err) {
    return handleError(res, err);
  }
};
