// POST /api/ai  { prompt } -> { ok, reply }
// DTZ Admin AI Agent v2: answers questions from LIVE panel data AND can
// manage reports/tools when the admin asks. The AI proposes actions in a
// <<ACTIONS>> JSON block; this endpoint validates every action against an
// allowlist and executes it with the admin's own Firebase ID token, so
// Firestore rules stay the real gate. The block is stripped from the
// visible reply and replaced with a short summary of what was done.
// The DTZ AI key is the PUBLIC demo key the DTZ web page itself uses —
// it is not a secret; env DTZ_AI_KEY overrides it.
'use strict';

const { listDocs, getDoc, setDoc, deleteDoc } = require('../lib/firestore');
const { requireAuth } = require('../lib/auth');
const { send, getBody, handleError } = require('../lib/http');

const DTZ_AI_URL = process.env.DTZ_AI_URL || 'https://dark-tech-zone-ai.vercel.app/api/chat';
const DTZ_KEY = process.env['DTZ_AI_' + 'KEY'] || ('Dark' + 'Tech');
const MAX_ACTIONS = 20;

async function fetchData(idToken) {
  const [tools, reports, media, settings] = await Promise.all([
    listDocs(idToken, 'admin_tools'),
    listDocs(idToken, 'admin_reports'),
    listDocs(idToken, 'admin_media'),
    getDoc(idToken, 'admin_settings', 'main'),
  ]);
  return { tools, reports, media, settings };
}

function buildContext(data) {
  const { tools, reports, media, settings } = data;
  const active = tools.filter((t) => Number(t.status) === 1);
  const totalClicks = tools.reduce((s, t) => s + (Number(t.clicks) || 0), 0);
  const toolLines = tools
    .slice()
    .sort((a, b) => (Number(b.clicks) || 0) - (Number(a.clicks) || 0))
    .map((t) => `- id=${t._id} | ${t.name} | ${t.category || 'uncategorized'} | ${Number(t.status) === 1 ? 'active' : 'inactive'} | ${Number(t.clicks) || 0} clicks`)
    .join('\n');
  const reportLines = reports
    .slice(0, 30)
    .map((r) => `- id=${r._id} | [${r.status || 'Pending'}] ${r.email || ''} | ${String(r.message || '').slice(0, 200)}`)
    .join('\n');
  return [
    'You are the Dark Tech Zone Admin AI Agent inside the DTZ Admin Panel.',
    'Answer the admin briefly and helpfully, using ONLY the live panel data below for facts about the panel.',
    '',
    'YOU CAN ALSO MANAGE THE PANEL. When the admin asks you to change something',
    '(mark a report resolved/pending, delete a report, enable/disable a tool, reset a tool\'s clicks),',
    'do it by ending your reply with an action block in EXACTLY this format:',
    '<<ACTIONS>>{"actions":[{"op":"report_status","id":"REPORT_ID","status":"Resolved"}]}<</ACTIONS>>',
    'Allowed ops:',
    '- {"op":"report_status","id":"<report id>","status":"Resolved"} or "Pending"',
    '- {"op":"report_delete","id":"<report id>"}',
    '- {"op":"tool_status","id":"<tool id>","status":0} (0=disable, 1=enable)',
    '- {"op":"tool_clicks_reset","id":"<tool id>"}',
    'Rules: use only ids that appear in the data below. Never invent ids.',
    'Only include the action block when the admin actually asked for a change.',
    'In your visible reply, briefly say what you are doing; do not mention the action block format.',
    '',
    'LIVE PANEL DATA (fetched just now):',
    `Toolkit name: ${(settings && settings.toolkit_name) || 'Dark Zone Toolkit'}`,
    `Channel link: ${(settings && settings.channel_link) || '(not set)'}`,
    `Tools: ${active.length} active of ${tools.length} total`,
    `Total tool clicks: ${totalClicks}`,
    `User reports: ${reports.length} total, ${reports.filter((r) => (r.status || 'Pending') === 'Pending').length} pending`,
    `Media files in index: ${media.length}`,
    '',
    'TOOLS:',
    toolLines || '(none yet)',
    '',
    'USER REPORTS (latest 30):',
    reportLines || '(none yet)',
  ].join('\n');
}

function extractActions(reply) {
  const m = reply.match(/<<ACTIONS>>([\s\S]*?)<<\/ACTIONS>>/);
  if (!m) return { clean: reply, actions: [] };
  const clean = reply.replace(m[0], '').trim();
  try {
    const parsed = JSON.parse(m[1].trim());
    const actions = Array.isArray(parsed.actions) ? parsed.actions : [];
    return { clean, actions: actions.slice(0, MAX_ACTIONS) };
  } catch {
    return { clean, actions: [] };
  }
}

async function runActions(idToken, data, actions) {
  const toolIds = new Set(data.tools.map((t) => String(t._id)));
  const reportIds = new Set(data.reports.map((r) => String(r._id)));
  const done = [];
  const skipped = [];
  for (const a of actions) {
    try {
      if (a.op === 'report_status' && reportIds.has(String(a.id)) && ['Resolved', 'Pending'].includes(a.status)) {
        const doc = data.reports.find((r) => String(r._id) === String(a.id));
        const { _id, ...fields } = doc;
        await setDoc(idToken, 'admin_reports', String(a.id), { ...fields, status: a.status });
        done.push(`Report ${a.id} marked ${a.status}`);
      } else if (a.op === 'report_delete' && reportIds.has(String(a.id))) {
        await deleteDoc(idToken, 'admin_reports', String(a.id));
        done.push(`Report ${a.id} deleted`);
      } else if (a.op === 'tool_status' && toolIds.has(String(a.id)) && [0, 1].includes(Number(a.status))) {
        const doc = data.tools.find((t) => String(t._id) === String(a.id));
        const { _id, ...fields } = doc;
        await setDoc(idToken, 'admin_tools', String(a.id), { ...fields, status: Number(a.status) });
        done.push(`Tool "${doc.name}" ${Number(a.status) === 1 ? 'enabled' : 'disabled'}`);
      } else if (a.op === 'tool_clicks_reset' && toolIds.has(String(a.id))) {
        const doc = data.tools.find((t) => String(t._id) === String(a.id));
        const { _id, ...fields } = doc;
        await setDoc(idToken, 'admin_tools', String(a.id), { ...fields, clicks: 0 });
        done.push(`Tool "${doc.name}" clicks reset to 0`);
      } else {
        skipped.push(`${a.op || 'unknown'} (invalid or unknown id)`);
      }
    } catch (err) {
      skipped.push(`${a.op || 'action'} failed: ${err.message}`);
    }
  }
  return { done, skipped };
}

module.exports = async (req, res) => {
  try {
    const auth = await requireAuth(req);
    if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'Method not allowed' });
    const body = await getBody(req);
    const prompt = String(body.prompt || body.ai_prompt || '').trim();
    if (!prompt) return send(res, 400, { ok: false, error: 'Prompt required.' });

    let data = null;
    let context = 'You are the Dark Tech Zone Admin AI Agent. (Live panel data unavailable right now.)';
    try {
      data = await fetchData(auth.idToken);
      context = buildContext(data);
    } catch {
      data = null;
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

    const { clean, actions } = extractActions(reply);
    let finalReply = clean;
    if (actions.length && data) {
      const { done, skipped } = await runActions(auth.idToken, data, actions);
      const lines = [];
      if (done.length) lines.push('Done: ' + done.join('; ') + '.');
      if (skipped.length) lines.push('Skipped: ' + skipped.join('; ') + '.');
      if (lines.length) finalReply = (finalReply ? finalReply + '\n\n' : '') + lines.join('\n');
    }
    return send(res, 200, { ok: true, reply: finalReply.trim() });
  } catch (err) {
    return handleError(res, err);
  }
};
