import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = path.resolve(__dirname, '..');
const MAIN_PATH = path.join(PLUGIN_ROOT, 'sidecars', 'token-monitor', 'main.mjs');

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

function writeTranscript(appDataDir, convId, lines) {
  const dir = path.join(appDataDir, 'brain', convId, '.system_generated', 'logs');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'transcript.jsonl'),
    lines.map((l) => JSON.stringify(l)).join('\n') + '\n',
    'utf-8',
  );
}

function createSummaryDb(appDataDir, rows) {
  const dbPath = path.join(appDataDir, 'conversation_summaries.db');
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE conversation_summaries (
      conversation_id TEXT PRIMARY KEY,
      title TEXT NOT NULL DEFAULT "",
      parent_conversation_id TEXT NOT NULL DEFAULT "",
      project_id TEXT NOT NULL DEFAULT "",
      status TEXT NOT NULL DEFAULT "",
      last_modified_time DATETIME NOT NULL DEFAULT ""
    );
  `);
  const stmt = db.prepare(`
    INSERT INTO conversation_summaries (
      conversation_id, title, parent_conversation_id, project_id, status, last_modified_time
    ) VALUES (?, ?, ?, ?, ?, ?)
  `);
  for (const r of rows) {
    stmt.run(
      r.conversation_id,
      r.title ?? '',
      r.parent_conversation_id ?? '',
      r.project_id ?? '',
      r.status ?? 'CASCADE_RUN_STATUS_IDLE',
      r.last_modified_time ?? '2026-11-28 12:00:00+00:00',
    );
  }
  db.close();
}

async function waitForListening(child, port) {
  return new Promise((resolve, reject) => {
    let stderr = '';
    const timer = setTimeout(() => {
      reject(new Error(`Sidecar did not listen on port ${port} in time. stderr: ${stderr}`));
    }, 8000);
    child.stdout.on('data', (chunk) => {
      if (chunk.toString().includes('listening')) {
        clearTimeout(timer);
        resolve();
      }
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Sidecar exited early (${code}). stderr: ${stderr}`));
    });
  });
}

describe('sidecars/token-monitor/main.mjs', () => {
  let tmpRoot;
  let appDataDir;
  let dataDir;
  let port;
  let child;
  const token = 'tok123';
  const cid = 'aaaaaaaa-1111-2222-3333-444444444444';

  before(async () => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'token-monitor-sidecar-'));
    appDataDir = path.join(tmpRoot, 'appdata');
    dataDir = path.join(tmpRoot, 'plugindata');
    fs.mkdirSync(appDataDir, { recursive: true });
    fs.mkdirSync(dataDir, { recursive: true });

    createSummaryDb(appDataDir, [
      { conversation_id: cid, title: 'Live Sidecar Test', parent_conversation_id: '' },
    ]);
    writeTranscript(appDataDir, cid, [
      {
        step_index: 2,
        type: 'PLANNER_RESPONSE',
        model: 'gemini-4-neon-xhigh',
        input_tokens: 25000,
        cache_read_tokens: 175000,
        output_tokens: 1500,
        created_at: '2026-11-28T11:30:00Z',
      },
    ]);

    port = await getFreePort();
    const antigravityLib = path.join(os.homedir(), '.gemini', 'antigravity', 'lib', 'node_modules');
    const configMods = path.join(os.homedir(), '.gemini', 'config', 'node_modules');
    const nodePath = [configMods, antigravityLib, process.env.NODE_PATH].filter(Boolean).join(path.delimiter);

    child = spawn(process.execPath, [MAIN_PATH], {
      env: {
        ...process.env,
        NODE_PATH: nodePath,
        ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:1',
        ANTIGRAVITY_CSRF_TOKEN: 'test-csrf',
        ANTIGRAVITY_SIDECAR_WEB_PORT: String(port),
        ANTIGRAVITY_SIDECAR_UI_TOKEN: token,
        ANTIGRAVITY_APP_DATA_DIR: appDataDir,
        PLUGIN_DATA: dataDir,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    await waitForListening(child, port);
  });

  after(() => {
    if (child && !child.killed) {
      child.kill();
    }
    if (tmpRoot) {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('serves self-contained HTML with inlined CSS/JS and token-aware preload/API calls (gateway-safe)', async () => {
    const htmlRes = await fetch(`http://127.0.0.1:${port}/?token=${token}&conversationId=${cid}`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    // Must NOT depend on unauthenticated external /styles.css or /app.js tags that the Antigravity gateway blocks
    assert.doesNotMatch(html, /<link[^>]+href=["']\/styles\.css["']/i);
    assert.doesNotMatch(html, /<script[^>]+src=["']\/app\.js["']/i);
    assert.doesNotMatch(html, /<script[^>]+src=["']\/preload\.js["']/i);
    assert.match(html, /<style[\s>]/i);
    assert.match(html, /<script[\s>]/i);
    assert.match(html, /preload\.js/);
    assert.match(html, /X-Sidecar-Token/i);

    // Static routes remain available for direct/standalone inspection
    const cssRes = await fetch(`http://127.0.0.1:${port}/styles.css`);
    assert.equal(cssRes.status, 200);
    assert.match(cssRes.headers.get('content-type') || '', /text\/css/);

    const jsRes = await fetch(`http://127.0.0.1:${port}/app.js`);
    assert.equal(jsRes.status, 200);
    assert.match(jsRes.headers.get('content-type') || '', /javascript/);
  });

  it('returns session metrics with etag short-circuit and fallback recentSessions', async () => {
    const res1 = await fetch(`http://127.0.0.1:${port}/api/session?conversationId=${cid}`);
    assert.equal(res1.status, 200);
    const body1 = await res1.json();
    assert.equal(body1.found, true);
    assert.equal(body1.currentContext, 200_000);
    assert.equal(body1.contextPct, 20);
    assert.equal(body1.compactionThreshold, 500_000);
    assert.equal(body1.trajectory.length, 1);
    assert.ok(body1.etag);

    const res2 = await fetch(
      `http://127.0.0.1:${port}/api/session?conversationId=${cid}&etag=${encodeURIComponent(body1.etag)}`,
    );
    const body2 = await res2.json();
    assert.equal(body2.unchanged, true);
    assert.equal(body2.etag, body1.etag);

    const emptyRes = await fetch(`http://127.0.0.1:${port}/api/session`);
    const emptyBody = await emptyRes.json();
    assert.equal(emptyBody.found, false);
    assert.equal(emptyBody.recentSessions.length, 1);
    assert.equal(emptyBody.recentSessions[0].conversationId, cid);
  });

  it('returns usage dashboard, day details, and persists preferences via POST /api/prefs', async () => {
    const usageRes = await fetch(`http://127.0.0.1:${port}/api/usage?timeZone=Europe/Warsaw`);
    assert.equal(usageRes.status, 200);
    const usage = await usageRes.json();
    assert.equal(usage.kpis.lifetime.value, 201_500);
    assert.equal(usage.kpis.peakDay.date, '2026-11-28');
    assert.ok(Array.isArray(usage.heatmap.cells));

    const dayRes = await fetch(
      `http://127.0.0.1:${port}/api/day?date=2026-11-28&timeZone=Europe/Warsaw`,
    );
    assert.equal(dayRes.status, 200);
    const day = await dayRes.json();
    assert.equal(day.sessions.length, 1);
    assert.equal(day.sessions[0].title, 'Live Sidecar Test');

    const prefRes = await fetch(`http://127.0.0.1:${port}/api/prefs`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Sidecar-Token': token,
      },
      body: JSON.stringify({ metric: 'fresh', scope: 'main', days: 90, lang: 'en' }),
    });
    assert.equal(prefRes.status, 200);
    const prefs = await prefRes.json();
    assert.deepEqual(prefs, { metric: 'fresh', scope: 'main', days: 90, lang: 'en' });

    const usageAfter = await (
      await fetch(`http://127.0.0.1:${port}/api/usage?timeZone=Europe/Warsaw`)
    ).json();
    assert.equal(usageAfter.metric, 'fresh');
    assert.equal(usageAfter.kpis.lifetime.value, 26_500);
  });
});
