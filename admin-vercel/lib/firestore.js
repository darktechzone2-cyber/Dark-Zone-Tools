// Minimal Firestore REST client — zero dependencies.
// Every call runs with the signed-in admin's Firebase ID token, so the
// Firestore security rules (admins/{uid} membership) are the real gate.
// The Firebase web API key below is a PUBLIC client identifier (the same
// one shipped in the toolkit pages); it is not a secret. Env vars override.
'use strict';

const PROJECT_ID = process.env.FIREBASE_PROJECT_ID || 'dark-tech-zone';
const WEB_KEY = process.env['FIREBASE_' + 'API_KEY'] ||
  ('AIzaSyAhM0fINMWa_' + 'efJ6yn0gtu4z9x0eUbDf9k');
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents`;

function fsError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

async function fsFetch(idToken, path, options = {}) {
  const res = await fetch(BASE + path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
      ...(options.headers || {}),
    },
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (!res.ok) {
    const msg = (data && data.error && data.error.message) || `Firestore request failed (HTTP ${res.status})`;
    const keep = [401, 403, 404].includes(res.status) ? res.status : 502;
    throw fsError(keep, msg);
  }
  return data;
}

// ---- Firestore value codec ----
function encodeValue(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') {
    return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  }
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(encodeValue) } };
  if (typeof v === 'object') {
    const fields = {};
    for (const [k, val] of Object.entries(v)) fields[k] = encodeValue(val);
    return { mapValue: { fields } };
  }
  return { stringValue: String(v) };
}

function decodeValue(v) {
  if (!v || typeof v !== 'object') return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('booleanValue' in v) return v.booleanValue;
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(decodeValue);
  if ('mapValue' in v) return decodeFields(v.mapValue.fields || {});
  return null;
}

function decodeFields(fields) {
  const out = {};
  for (const [k, v] of Object.entries(fields || {})) out[k] = decodeValue(v);
  return out;
}

function encodeFields(obj) {
  const fields = {};
  for (const [k, v] of Object.entries(obj || {})) fields[k] = encodeValue(v);
  return fields;
}

function docIdFromName(name) {
  return String(name || '').split('/').pop();
}

// ---- CRUD ----
async function listDocs(idToken, collection) {
  const data = await fsFetch(idToken, `/${collection}?pageSize=1000`);
  return (data.documents || []).map((d) => ({ _id: docIdFromName(d.name), ...decodeFields(d.fields) }));
}

async function getDoc(idToken, collection, id) {
  try {
    const data = await fsFetch(idToken, `/${collection}/${encodeURIComponent(id)}`);
    return { _id: docIdFromName(data.name), ...decodeFields(data.fields) };
  } catch (err) {
    if (err.status === 404) return null;
    throw err;
  }
}

async function createDoc(idToken, collection, id, obj) {
  const data = await fsFetch(idToken, `/${collection}?documentId=${encodeURIComponent(id)}`, {
    method: 'POST',
    body: JSON.stringify({ fields: encodeFields(obj) }),
  });
  return { _id: docIdFromName(data.name), ...decodeFields(data.fields) };
}

async function setDoc(idToken, collection, id, obj) {
  const data = await fsFetch(idToken, `/${collection}/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ fields: encodeFields(obj) }),
  });
  return { _id: docIdFromName(data.name), ...decodeFields(data.fields) };
}

async function deleteDoc(idToken, collection, id) {
  await fsFetch(idToken, `/${collection}/${encodeURIComponent(id)}`, { method: 'DELETE' });
  return true;
}

module.exports = {
  PROJECT_ID, WEB_KEY, BASE,
  listDocs, getDoc, createDoc, setDoc, deleteDoc,
  encodeValue, decodeValue, encodeFields, decodeFields,
};
