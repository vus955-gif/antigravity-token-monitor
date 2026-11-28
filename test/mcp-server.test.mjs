import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = path.resolve(__dirname, '..');
const SERVER_PATH = path.join(PLUGIN_ROOT, 'dist', 'mcp-server.cjs');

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

class StdioRpcClient {
  #proc;
  #nextId = 1;
  #pending = new Map();
  #stderr = '';

  constructor(proc) {
    this.#proc = proc;
    const rl = readline.createInterface({ input: proc.stdout });
    rl.on('line', (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      let msg;
      try {
        msg = JSON.parse(trimmed);
      } catch {
        return;
      }
      if (msg.id != null && this.#pending.has(msg.id)) {
        const { resolve, reject } = this.#pending.get(msg.id);
        this.#pending.delete(msg.id);
        if (msg.error) reject(new Error(JSON.stringify(msg.error)));
        else resolve(msg.result);
      }
    });
    proc.stderr.on('data', (chunk) => {
      this.#stderr += chunk.toString();
    });
    proc.on('exit', (code) => {
      for (const { reject } of this.#pending.values()) {
        reject(new Error(`MCP server exited (${code}). stderr: ${this.#stderr}`));
      }
      this.#pending.clear();
    });
  }

  request(method, params = {}) {
    const id = this.#nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        reject(new Error(`RPC timeout for ${method}. stderr: ${this.#stderr}`));
      }, 6000);
      this.#pending.set(id, {
        resolve: (v) => {
          clearTimeout(timer);
          resolve(v);
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      });
      this.#proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });
  }

  notify(method, params = {}) {
    this.#proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n');
  }
}

describe('mcp/server.mjs (Sidebar MCP App)', () => {
  let tmpRoot;
  let appDataDir;
  let dataDir;
  let proc;
  let client;

  const mainCid = 'cccccccc-1111-2222-3333-444444444441';
  const subCid = 'cccccccc-1111-2222-3333-444444444442';

  before(async () => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'token-monitor-mcp-'));
    appDataDir = path.join(tmpRoot, 'appdata');
    dataDir = path.join(tmpRoot, 'plugindata');
    fs.mkdirSync(appDataDir, { recursive: true });
    fs.mkdirSync(dataDir, { recursive: true });

    createSummaryDb(appDataDir, [
      { conversation_id: mainCid, title: 'Sidebar Main Session', parent_conversation_id: '' },
      { conversation_id: subCid, title: 'Sidebar Subagent', parent_conversation_id: mainCid },
    ]);
    writeTranscript(appDataDir, mainCid, [
      {
        step_index: 1,
        type: 'PLANNER_RESPONSE',
        model: 'gemini-4-neon-xhigh',
        input_tokens: 15000,
        cache_read_tokens: 85000,
        output_tokens: 2000,
        created_at: '2026-11-28T10:00:00Z',
      },
    ]);
    writeTranscript(appDataDir, subCid, [
      {
        step_index: 1,
        type: 'PLANNER_RESPONSE',
        model: 'gemini-4-argon-high',
        input_tokens: 5000,
        cache_read_tokens: 25000,
        output_tokens: 1000,
        created_at: '2026-11-28T10:05:00Z',
      },
    ]);

    proc = spawn(process.execPath, [SERVER_PATH], {
      env: {
        ...process.env,
        ANTIGRAVITY_APP_DATA_DIR: appDataDir,
        PLUGIN_DATA: dataDir,
      },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    client = new StdioRpcClient(proc);

    const init = await client.request('initialize', {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'test-client', version: '1.0.0' },
    });
    assert.ok(init.capabilities?.tools);
    assert.ok(init.capabilities?.resources);
    client.notify('notifications/initialized', {});
  });

  after(() => {
    if (proc && !proc.killed) proc.kill();
    if (tmpRoot) fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('registers open_token_monitor global entrypoint and app-only helper tools with proper _meta', async () => {
    const res = await client.request('tools/list', {});
    const byName = new Map(res.tools.map((t) => [t.name, t]));
    assert.ok(byName.has('open_token_monitor'));
    assert.ok(byName.has('get_usage_dashboard'));
    assert.ok(byName.has('get_day_details'));
    assert.ok(byName.has('save_preferences'));

    const openTool = byName.get('open_token_monitor');
    assert.equal(openTool._meta?.ui?.resourceUri, 'ui://token-monitor/dashboard.html');
    assert.deepEqual(openTool._meta?.['com.google.antigravity/ui']?.entrypoints, [
      { type: 'global', title: 'Token Monitor' },
    ]);

    for (const appOnly of ['get_usage_dashboard', 'get_day_details', 'save_preferences']) {
      assert.deepEqual(byName.get(appOnly)._meta?.ui?.visibility, ['app']);
    }
  });

  it('serves self-contained single-file HTML resource under 10 MiB with mcp-app MIME type', async () => {
    const res = await client.request('resources/read', {
      uri: 'ui://token-monitor/dashboard.html',
    });
    assert.equal(res.contents.length, 1);
    const item = res.contents[0];
    assert.equal(item.mimeType, 'text/html;profile=mcp-app');
    assert.ok(item.text.length > 500);
    assert.ok(Buffer.byteLength(item.text, 'utf-8') < 10 * 1024 * 1024);
    assert.doesNotMatch(item.text, /<script[^>]+src=["']https?:/i);
    assert.doesNotMatch(item.text, /<link[^>]+href=["']https?:/i);
  });

  it('handles open_token_monitor({}), save_preferences, get_usage_dashboard, and get_day_details', async () => {
    const openRes = await client.request('tools/call', {
      name: 'open_token_monitor',
      arguments: {},
    });
    assert.ok(Buffer.byteLength(JSON.stringify(openRes), 'utf-8') < 1024 * 1024);
    assert.equal(openRes.structuredContent.dashboard.kpis.lifetime.value, 133_000);
    assert.equal(openRes.structuredContent.prefs.metric, 'total');

    const prefRes = await client.request('tools/call', {
      name: 'save_preferences',
      arguments: { metric: 'fresh', scope: 'main', days: 180, lang: 'en' },
    });
    assert.deepEqual(prefRes.structuredContent.prefs, {
      metric: 'fresh',
      scope: 'main',
      days: 180,
      lang: 'en',
    });

    const dashRes = await client.request('tools/call', {
      name: 'get_usage_dashboard',
      arguments: { timeZone: 'Europe/Warsaw' },
    });
    assert.equal(dashRes.structuredContent.dashboard.metric, 'fresh');
    assert.equal(dashRes.structuredContent.dashboard.scope, 'main');
    assert.equal(dashRes.structuredContent.dashboard.kpis.lifetime.value, 17_000);

    const dayRes = await client.request('tools/call', {
      name: 'get_day_details',
      arguments: { date: '2026-11-28', metric: 'total', scope: 'all', timeZone: 'Europe/Warsaw' },
    });
    assert.equal(dayRes.structuredContent.sessions.length, 2);
    assert.equal(dayRes.structuredContent.models.length, 2);
  });
});
