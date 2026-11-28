import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const DEFAULT_PREFS = Object.freeze({
  metric: 'total',
  scope: 'all',
  days: 365,
  lang: 'auto',
});

const VALID_METRICS = new Set(['total', 'fresh']);
const VALID_SCOPES = new Set(['all', 'main']);
const VALID_DAYS = new Set([90, 180, 365]);
const VALID_LANGS = new Set(['auto', 'en', 'pl']);
const UNEXPANDED_PLACEHOLDER_RE = /^\$\{[^}]+\}$/;

export function resolveDataDir(explicitDir) {
  if (
    explicitDir &&
    typeof explicitDir === 'string' &&
    explicitDir.trim() &&
    !UNEXPANDED_PLACEHOLDER_RE.test(explicitDir.trim())
  ) {
    return explicitDir.trim();
  }
  if (
    process.env.PLUGIN_DATA &&
    process.env.PLUGIN_DATA.trim() &&
    !UNEXPANDED_PLACEHOLDER_RE.test(process.env.PLUGIN_DATA.trim())
  ) {
    return process.env.PLUGIN_DATA.trim();
  }
  const appData =
    process.env.ANTIGRAVITY_APP_DATA_DIR ||
    path.join(os.homedir(), '.gemini', 'antigravity');
  return path.join(appData, 'plugin_data', 'token-monitor');
}

function sanitizePatch(raw, base) {
  const next = { ...base };
  if (!raw || typeof raw !== 'object') return next;
  if (typeof raw.metric === 'string' && VALID_METRICS.has(raw.metric)) {
    next.metric = raw.metric;
  }
  if (typeof raw.scope === 'string' && VALID_SCOPES.has(raw.scope)) {
    next.scope = raw.scope;
  }
  const numericDays = Number(raw.days);
  if (Number.isInteger(numericDays) && VALID_DAYS.has(numericDays)) {
    next.days = numericDays;
  }
  if (typeof raw.lang === 'string' && VALID_LANGS.has(raw.lang)) {
    next.lang = raw.lang;
  }
  return next;
}

export function loadPreferences(dataDir) {
  const dir = resolveDataDir(dataDir);
  const filePath = path.join(dir, 'prefs.json');
  try {
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    return sanitizePatch(raw, DEFAULT_PREFS);
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function savePreferences(patch, dataDir) {
  const dir = resolveDataDir(dataDir);
  const current = loadPreferences(dir);
  const updated = sanitizePatch(patch, current);
  const filePath = path.join(dir, 'prefs.json');
  fs.mkdirSync(dir, { recursive: true });
  const payload = JSON.stringify(updated, null, 2) + '\n';
  const tmpPath = path.join(dir, `.prefs.${process.pid}.${Date.now()}.tmp`);
  try {
    fs.writeFileSync(tmpPath, payload, 'utf-8');
    fs.renameSync(tmpPath, filePath);
  } catch {
    try { fs.unlinkSync(tmpPath); } catch {}
    fs.writeFileSync(filePath, payload, 'utf-8');
  }
  return updated;
}
