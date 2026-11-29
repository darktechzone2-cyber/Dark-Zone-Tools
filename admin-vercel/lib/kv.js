// DEPRECATED (2026-11-29): the admin panel moved from Upstash KV to
// Firebase (Firestore + Firebase Auth). See lib/firestore.js and
// lib/auth.js. This file is kept only so old imports fail loudly.
'use strict';

function gone() {
  const err = new Error('KV backend removed: panel now uses Firebase (lib/firestore.js).');
  err.status = 500;
  throw err;
}

module.exports = { kv: gone, kvGetJson: gone, kvSetJson: gone, hashToObject: () => ({}) };
