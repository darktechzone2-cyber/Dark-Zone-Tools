// Firestore seed helper for the DTZ admin panel (Firebase edition).
// The panel auto-imports tools.json on first /api/tools load, so this
// script is OPTIONAL — only for re-importing tools.json manually.
// Run locally:  ADMIN_EMAIL=... ADMIN_PASSWORD=... npm run seed
// Signs in with Firebase Auth (the admin account), then writes tools.json
// into Firestore collection "admin_tools" + settings defaults + counters.
// Never commit credentials; env vars only.
'use strict';

const fs = require('fs');
const path = require('path');
const { signIn } = require('./lib/auth');
const { createDoc, setDoc } = require('./lib/firestore');

const EMAIL = (process.env.ADMIN_EMAIL || '').trim();
const PASSWORD = process.env.ADMIN_PASSWORD || '';

if (!EMAIL || !PASSWORD) {
  console.error('ERROR: set ADMIN_EMAIL and ADMIN_PASSWORD first.');
  process.exit(1);
}

async function main() {
  const session = await signIn(EMAIL, PASSWORD);
  const tools = JSON.parse(fs.readFileSync(path.join(__dirname, 'tools.json'), 'utf8'));
  for (const t of tools) {
    await createDoc(session.idToken, 'admin_tools', String(t.id), t);
  }
  const maxId = tools.reduce((m, t) => Math.max(m, Number(t.id) || 0), 0);
  await setDoc(session.idToken, 'admin_settings', 'counters', { toolSeq: maxId, reportSeq: 0 });
  await setDoc(session.idToken, 'admin_settings', 'main', {
    toolkit_name: 'Dark Zone Toolkit',
    channel_link: 'https://whatsapp.com/channel/0029Vb9oK008V0txIkc3oj3z',
  });
  console.log(`Seed complete: ${tools.length} tools imported into Firestore.`);
}

main().catch((err) => {
  console.error('Seed failed:', err.message);
  process.exit(1);
});
