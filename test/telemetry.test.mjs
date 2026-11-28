import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { AUTO_COMPACTION_TOKENS, getModelInfo } from '../lib/models.mjs';
import { DEFAULT_PREFS, loadPreferences, savePreferences } from '../lib/prefs.mjs';
import { TelemetryStore } from '../lib/telemetry.mjs';

function makeTempDir(prefix = 'token-monitor-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function writeTranscript(appDataDir, convId, lines) {
  const dir = path.join(appDataDir, 'brain', convId, '.system_generated', 'logs');
  fs.mkdirSync(dir, { recursive: true });
  const filePath = path.join(dir, 'transcript.jsonl');
  const content = lines
    .map((l) => (typeof l === 'string' ? l : JSON.stringify(l)))
    .join('\n') + '\n';
  fs.writeFileSync(filePath, content, 'utf-8');
  return filePath;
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
  return dbPath;
}

describe('lib/models.mjs', () => {
  it('resolves known Gemini 4 models with exact context limit and human display name', () => {
    assert.equal(AUTO_COMPACTION_TOKENS, 500_000);
    const info = getModelInfo('gemini-4-neon-xhigh');
    assert.equal(info.id, 'gemini-4-neon-xhigh');
    assert.equal(info.displayName, 'Gemini 4 Neon (XHigh)');
    assert.equal(info.contextLimit, 1_000_000);
    assert.equal(info.compactionThreshold, 500_000);
    assert.equal(info.inferredLimit, false);

    const tiered = getModelInfo('gemini-4-hydrogen-tiered-high');
    assert.equal(tiered.displayName, 'Gemini 4 Hydrogen Tiered (High)');
    assert.equal(tiered.contextLimit, 1_000_000);
    assert.equal(tiered.inferredLimit, false);
  });

  it('falls back cleanly for null, unknown, and unrecognized models', () => {
    for (const raw of [null, undefined, '', 'unknown', 'future-model-9']) {
      const info = getModelInfo(raw);
      assert.equal(info.contextLimit, 1_000_000);
      assert.equal(info.compactionThreshold, 500_000);
      assert.equal(info.inferredLimit, true);
      assert.ok(info.displayName.length > 0);
    }
  });
});

describe('lib/prefs.mjs', () => {
  let tmpDir;
  beforeEach(() => {
    tmpDir = makeTempDir('token-monitor-prefs-');
  });
  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('returns defaults when missing, persists partial patches, and sanitizes invalid values', () => {
    assert.deepEqual(loadPreferences(tmpDir), DEFAULT_PREFS);

    const saved = savePreferences({ metric: 'fresh', days: 90, lang: 'en' }, tmpDir);
    assert.deepEqual(saved, { metric: 'fresh', scope: 'all', days: 90, lang: 'en' });
    assert.deepEqual(loadPreferences(tmpDir), { metric: 'fresh', scope: 'all', days: 90, lang: 'en' });

    const sanitized = savePreferences({ metric: 'bogus', scope: 'main', days: 999, lang: 'xx' }, tmpDir);
    assert.deepEqual(sanitized, { metric: 'fresh', scope: 'main', days: 90, lang: 'en' });
  });
});

describe('lib/telemetry.mjs', () => {
  let appDataDir;
  beforeEach(() => {
    appDataDir = makeTempDir('token-monitor-app-');
  });
  afterEach(() => {
    fs.rmSync(appDataDir, { recursive: true, force: true });
  });

  it('computes exact session context (input + cache_read), compaction drops, and totals', () => {
    const cid = '11111111-1111-1111-1111-111111111111';
    createSummaryDb(appDataDir, [
      { conversation_id: cid, title: 'Test Session', parent_conversation_id: '' },
    ]);
    writeTranscript(appDataDir, cid, [
      { step_index: 0, type: 'USER_INPUT', created_at: '2026-11-28T10:00:00Z' },
      { step_index: 2, type: 'PLANNER_RESPONSE', model: 'gemini-4-neon-xhigh', input_tokens: 30000, cache_read_tokens: 0, output_tokens: 1000, created_at: '2026-11-28T10:00:05Z' },
      { step_index: 5, type: 'PLANNER_RESPONSE', model: 'gemini-4-neon-xhigh', input_tokens: 20000, cache_read_tokens: 490000, output_tokens: 5000, created_at: '2026-11-28T10:05:00Z' },
      { step_index: 6, type: 'CHECKPOINT', model: null, input_tokens: 10000, cache_read_tokens: 505000, output_tokens: 4000, created_at: '2026-11-28T10:06:00Z' },
      { step_index: 8, type: 'PLANNER_RESPONSE', model: 'gemini-4-neon-xhigh', input_tokens: 40000, cache_read_tokens: 0, output_tokens: 800, created_at: '2026-11-28T10:07:00Z' },
      { step_index: 10, type: 'PLANNER_RESPONSE', model: 'gemini-4-neon-xhigh', input_tokens: 10000, cache_read_tokens: 40000, output_tokens: 2000, created_at: '2026-11-28T10:08:00Z' },
    ]);

    const store = new TelemetryStore({ appDataDir });
    const s = store.getSessionMetrics(cid);
    assert.equal(s.found, true);
    assert.equal(s.title, 'Test Session');
    assert.equal(s.isSubagent, false);
    assert.equal(s.model.displayName, 'Gemini 4 Neon (XHigh)');
    assert.equal(s.currentContext, 50_000);
    assert.equal(s.contextLimit, 1_000_000);
    assert.equal(s.contextPct, 5);
    assert.equal(s.compactionThreshold, 500_000);
    assert.equal(s.cacheHitPctLatest, 80);
    assert.equal(s.stepCount, 5);
    assert.equal(s.checkpointCount, 1);
    assert.equal(s.totals.input, 110_000);
    assert.equal(s.totals.cacheRead, 1_035_000);
    assert.equal(s.totals.output, 12_800);
    assert.equal(s.totals.fresh, 122_800);
    assert.equal(s.totals.total, 1_157_800);
    assert.equal(s.trajectory.length, 5);
    assert.equal(s.trajectory[2].isCheckpoint, true);
    assert.equal(s.trajectory[2].context, 515_000);
    assert.equal(s.trajectory[3].context, 40_000);
    assert.ok(s.etag.length > 0);
  });

  it('ignores truncated trailing JSONL line without losing prior steps (Review Focus #1)', () => {
    const cid = '22222222-2222-2222-2222-222222222222';
    writeTranscript(appDataDir, cid, [
      { step_index: 1, type: 'PLANNER_RESPONSE', model: 'gemini-4-neon-high', input_tokens: 12000, cache_read_tokens: 48000, output_tokens: 500, created_at: '2026-11-28T11:00:00Z' },
      '{"step_index":2,"type":"PLANNER_RESPO',
    ]);

    const store = new TelemetryStore({ appDataDir });
    const s = store.getSessionMetrics(cid);
    assert.equal(s.found, true);
    assert.equal(s.currentContext, 60_000);
    assert.equal(s.stepCount, 1);
  });

  it('rolls up multi-level subagents and terminates cleanly on parent cycles (Review Focus #4)', () => {
    const rootId = 'aaaaaaaa-0000-0000-0000-000000000001';
    const childId = 'aaaaaaaa-0000-0000-0000-000000000002';
    const grandId = 'aaaaaaaa-0000-0000-0000-000000000003';
    const cycA = 'bbbbbbbb-0000-0000-0000-000000000001';
    const cycB = 'bbbbbbbb-0000-0000-0000-000000000002';

    createSummaryDb(appDataDir, [
      { conversation_id: rootId, title: 'Main', parent_conversation_id: '' },
      { conversation_id: childId, title: 'Child', parent_conversation_id: rootId },
      { conversation_id: grandId, title: 'Grandchild', parent_conversation_id: childId },
      { conversation_id: cycA, title: 'Cycle A', parent_conversation_id: cycB },
      { conversation_id: cycB, title: 'Cycle B', parent_conversation_id: cycA },
    ]);

    writeTranscript(appDataDir, rootId, [
      { step_index: 1, type: 'PLANNER_RESPONSE', model: 'gemini-4-neon-high', input_tokens: 1000, cache_read_tokens: 0, output_tokens: 200, created_at: '2026-11-28T10:00:00Z' },
    ]);
    writeTranscript(appDataDir, childId, [
      { step_index: 1, type: 'PLANNER_RESPONSE', model: 'gemini-4-neon-high', input_tokens: 2000, cache_read_tokens: 5000, output_tokens: 300, created_at: '2026-11-28T10:01:00Z' },
    ]);
    writeTranscript(appDataDir, grandId, [
      { step_index: 1, type: 'PLANNER_RESPONSE', model: 'gemini-4-neon-high', input_tokens: 4000, cache_read_tokens: 10000, output_tokens: 400, created_at: '2026-11-28T10:02:00Z' },
    ]);
    writeTranscript(appDataDir, cycA, [
      { step_index: 1, type: 'PLANNER_RESPONSE', model: 'gemini-4-neon-high', input_tokens: 500, cache_read_tokens: 0, output_tokens: 50, created_at: '2026-11-28T10:03:00Z' },
    ]);
    writeTranscript(appDataDir, cycB, [
      { step_index: 1, type: 'PLANNER_RESPONSE', model: 'gemini-4-neon-high', input_tokens: 600, cache_read_tokens: 0, output_tokens: 60, created_at: '2026-11-28T10:04:00Z' },
    ]);

    const store = new TelemetryStore({ appDataDir });
    const rootMetrics = store.getSessionMetrics(rootId);
    assert.equal(rootMetrics.subagents.count, 2);
    assert.equal(rootMetrics.subagents.input, 6000);
    assert.equal(rootMetrics.subagents.cacheRead, 15000);
    assert.equal(rootMetrics.subagents.output, 700);
    assert.equal(rootMetrics.subagents.fresh, 6700);
    assert.equal(rootMetrics.subagents.total, 21700);

    const cycMetrics = store.getSessionMetrics(cycA);
    assert.equal(cycMetrics.found, true);
    assert.equal(cycMetrics.currentContext, 500);
  });

  it('buckets UTC timestamps into local calendar dates accurately (Review Focus #2)', () => {
    const cid = '33333333-3333-3333-3333-333333333333';
    writeTranscript(appDataDir, cid, [
      { step_index: 1, type: 'PLANNER_RESPONSE', model: 'gemini-4-neon-xhigh', input_tokens: 1000, cache_read_tokens: 2000, output_tokens: 500, created_at: '2026-11-27T23:30:00Z' },
    ]);

    const store = new TelemetryStore({ appDataDir });
    const now = new Date('2026-11-28T12:00:00Z');

    const warsaw = store.getUsageDashboard({ metric: 'total', scope: 'all', days: 7, timeZone: 'Europe/Warsaw', now });
    assert.equal(warsaw.kpis.peakDay.date, '2026-11-28');
    assert.equal(warsaw.kpis.today.value, 3500);

    const utc = store.getUsageDashboard({ metric: 'total', scope: 'all', days: 7, timeZone: 'UTC', now });
    assert.equal(utc.kpis.peakDay.date, '2026-11-27');
    assert.equal(utc.kpis.today.value, 0);
  });

  it('works cleanly when conversation_summaries.db is missing (Review Focus #3)', () => {
    const cid = '44444444-4444-4444-4444-444444444444';
    writeTranscript(appDataDir, cid, [
      { step_index: 1, type: 'PLANNER_RESPONSE', model: 'gemini-4-argon-high', input_tokens: 5000, cache_read_tokens: 15000, output_tokens: 1000, created_at: '2026-11-28T09:00:00Z' },
    ]);

    const store = new TelemetryStore({ appDataDir });
    const s = store.getSessionMetrics(cid);
    assert.equal(s.found, true);
    assert.equal(s.title, '');
    assert.equal(s.isSubagent, false);
    assert.equal(s.currentContext, 20_000);
  });

  it('handles empty and sparse (< 4 active days) datasets without NaN and respects metric/scope filters (Review Focus #5)', () => {
    const store = new TelemetryStore({ appDataDir });
    const now = new Date('2026-11-28T12:00:00Z');

    const empty = store.getUsageDashboard({ metric: 'total', scope: 'all', days: 30, timeZone: 'Europe/Warsaw', now });
    assert.equal(empty.kpis.lifetime.value, 0);
    assert.equal(empty.kpis.peakDay, null);
    assert.equal(empty.kpis.dailyAvg.perActiveDay, 0);
    assert.equal(empty.kpis.dailyAvg.perCalendarDay, 0);
    assert.equal(empty.kpis.last7Days.deltaPct, null);
    assert.ok(empty.heatmap.cells.every((c) => c.level === 0));

    // Add 2 active days: one main session + one subagent
    const mainCid = '55555555-5555-5555-5555-555555555551';
    const subCid = '55555555-5555-5555-5555-555555555552';
    createSummaryDb(appDataDir, [
      { conversation_id: mainCid, title: 'Main Work', parent_conversation_id: '' },
      { conversation_id: subCid, title: 'Helper', parent_conversation_id: mainCid },
    ]);
    writeTranscript(appDataDir, mainCid, [
      { step_index: 1, type: 'PLANNER_RESPONSE', model: 'gemini-4-neon-xhigh', input_tokens: 1000, cache_read_tokens: 9000, output_tokens: 500, created_at: '2026-11-20T12:00:00Z' },
      { step_index: 2, type: 'PLANNER_RESPONSE', model: 'gemini-4-neon-xhigh', input_tokens: 2000, cache_read_tokens: 18000, output_tokens: 1000, created_at: '2026-11-28T12:00:00Z' },
    ]);
    writeTranscript(appDataDir, subCid, [
      { step_index: 1, type: 'PLANNER_RESPONSE', model: 'gemini-4-argon-medium', input_tokens: 4000, cache_read_tokens: 40000, output_tokens: 2000, created_at: '2026-11-28T12:05:00Z' },
    ]);

    const allTotal = store.getUsageDashboard({ metric: 'total', scope: 'all', days: 30, timeZone: 'Europe/Warsaw', now });
    assert.equal(allTotal.kpis.lifetime.value, 10500 + 21000 + 46000);
    assert.equal(allTotal.kpis.lifetime.activeDays, 2);
    assert.equal(allTotal.kpis.lifetime.spanCalendarDays, 9);
    assert.equal(allTotal.kpis.dailyAvg.perActiveDay, Math.round(77500 / 2));
    assert.equal(allTotal.kpis.dailyAvg.perCalendarDay, Math.round(77500 / 9));
    assert.equal(allTotal.kpis.last7Days.value, 67000);
    assert.equal(allTotal.kpis.last7Days.prev7DaysValue, 10500);
    assert.ok(typeof allTotal.kpis.last7Days.deltaPct === 'number');
    assert.equal(allTotal.kpis.peakDay.date, '2026-11-28');
    const nonZeroLevels = allTotal.heatmap.cells.filter((c) => c.value > 0).map((c) => c.level);
    assert.equal(nonZeroLevels.length, 2);
    assert.ok(nonZeroLevels.every((lv) => lv >= 1 && lv <= 4));

    const mainFresh = store.getUsageDashboard({ metric: 'fresh', scope: 'main', days: 30, timeZone: 'Europe/Warsaw', now });
    assert.equal(mainFresh.kpis.lifetime.value, 1500 + 3000);
    assert.equal(mainFresh.kpis.last7Days.value, 3000);

    const dayDetails = store.getDayDetails('2026-11-28', { metric: 'total', scope: 'all', timeZone: 'Europe/Warsaw' });
    assert.equal(dayDetails.sessions.length, 2);
    assert.equal(dayDetails.sessions[0].conversationId, subCid);
    assert.equal(dayDetails.sessions[0].isSubagent, true);
    assert.equal(dayDetails.models.length, 2);

    const recent = store.listRecentSessions(5);
    assert.equal(recent.length, 2);
    assert.equal(recent[0].conversationId, subCid);
  });

  it('invalidates cached transcript when file grows and updates etag', () => {
    const cid = '66666666-6666-6666-6666-666666666666';
    const filePath = writeTranscript(appDataDir, cid, [
      { step_index: 1, type: 'PLANNER_RESPONSE', model: 'gemini-4-neon-high', input_tokens: 10000, cache_read_tokens: 0, output_tokens: 500, created_at: '2026-11-28T10:00:00Z' },
    ]);

    const store = new TelemetryStore({ appDataDir });
    const first = store.getSessionMetrics(cid);
    assert.equal(first.currentContext, 10_000);

    fs.appendFileSync(
      filePath,
      JSON.stringify({ step_index: 2, type: 'PLANNER_RESPONSE', model: 'gemini-4-neon-high', input_tokens: 5000, cache_read_tokens: 10000, output_tokens: 700, created_at: '2026-11-28T10:01:00Z' }) + '\n',
      'utf-8',
    );
    const second = store.getSessionMetrics(cid);
    assert.equal(second.currentContext, 15_000);
    assert.notEqual(second.etag, first.etag);
  });
});
