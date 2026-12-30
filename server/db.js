import fs from 'fs/promises';
import path from 'path';
import crypto from 'crypto';
import { DATA_DIR, UPLOADS_DIR } from './config.js';

const DB_FILE = path.join(DATA_DIR, 'db.json');
const CACHE_FILE = path.join(DATA_DIR, 'students-cache.json');

const DEFAULT_DB = {
  assignments: [],
  submissions: [],
};

const DEFAULT_CACHE = {
  lastSyncedAt: null,
  sheets: {},
};

let writeQueue = Promise.resolve();

export async function ensureDirs() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.mkdir(UPLOADS_DIR, { recursive: true });
}

async function readJsonSafe(filePath, fallback) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw);
  } catch (err) {
    if (err.code === 'ENOENT') {
      return structuredClone(fallback);
    }
    throw err;
  }
}

async function atomicWriteJson(filePath, data) {
  await ensureDirs();
  const tmpPath = `${filePath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  await fs.writeFile(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  await fs.rename(tmpPath, filePath);
}

function enqueue(fn) {
  const next = writeQueue.then(fn, fn);
  writeQueue = next.catch(() => {});
  return next;
}

export async function getDb() {
  await ensureDirs();
  const db = await readJsonSafe(DB_FILE, DEFAULT_DB);
  if (!Array.isArray(db.assignments)) db.assignments = [];
  if (!Array.isArray(db.submissions)) db.submissions = [];
  return db;
}

export function updateDb(mutator) {
  return enqueue(async () => {
    const db = await getDb();
    const result = await mutator(db);
    await atomicWriteJson(DB_FILE, db);
    return result;
  });
}

export async function getStudentsCache() {
  await ensureDirs();
  const cache = await readJsonSafe(CACHE_FILE, DEFAULT_CACHE);
  if (!cache.sheets || typeof cache.sheets !== 'object') cache.sheets = {};
  return cache;
}

export function updateStudentsCache(mutator) {
  return enqueue(async () => {
    const cache = await getStudentsCache();
    const result = await mutator(cache);
    await atomicWriteJson(CACHE_FILE, cache);
    return result;
  });
}

export function generateId(prefix = '') {
  const rand = crypto.randomBytes(6).toString('hex');
  return prefix ? `${prefix}_${rand}` : rand;
}
