import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { AUTO_COMPACTION_TOKENS, getModelInfo } from './models.mjs';

const VALID_CONV_RE = /^[0-9a-f-]{8,}$/i;

function resolveTimeZone(tz) {
  const candidate =
    (typeof tz === 'string' && tz.trim()) ||
    Intl.DateTimeFormat().resolvedOptions().timeZone ||
    'UTC';
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: candidate });
    return candidate;
  } catch {
    return 'UTC';
  }
}

function addUtcDays(dateStr, deltaDays) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function diffCalendarDaysInclusive(firstDate, lastDate) {
  if (!firstDate || !lastDate) return 0;
  const [y1, m1, d1] = firstDate.split('-').map(Number);
  const [y2, m2, d2] = lastDate.split('-').map(Number);
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  if (t2 < t1) return 1;
  return Math.floor((t2 - t1) / 86_400_000) + 1;
}

function quantile(sorted, p) {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

function computeLevel(value, nonZeroCount, quantiles) {
  if (value <= 0) return 0;
  if (nonZeroCount <= 1) return 4;
  const [q25, q50, q75] = quantiles;
  if (value <= q25) return 1;
  if (value <= q50) return 2;
  if (value <= q75) return 3;
  return 4;
}

function hashTag(input) {
  return createHash('sha1').update(input).digest('hex').slice(0, 16);
}

function safeStat(filePath) {
  try {
    return fs.statSync(filePath);
  } catch {
    return null;
  }
}

function round1(num) {
  return Math.round(num * 10) / 10;
}

function parseTranscriptText(text) {
  const lines = text.split(/\r?\n/);
  const steps = [];
  let totalInput = 0;
  let totalCacheRead = 0;
  let totalOutput = 0;
  let checkpointCount = 0;
  let peakContext = 0;
  let lastModel = 'unknown';
  let lastPlannerStep = null;
  let lastTokenStep = null;
  let lastUpdatedAt = null;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].trim();
    if (!raw) continue;
    let obj;
    try {
      obj = JSON.parse(raw);
    } catch {
      // Skip malformed/partially written trailing JSON lines gracefully.
      continue;
    }
    if (!obj || typeof obj !== 'object') continue;

    const ts = typeof obj.created_at === 'string' && obj.created_at ? obj.created_at : '';
    if (ts && (!lastUpdatedAt || ts > lastUpdatedAt)) {
      lastUpdatedAt = ts;
    }

    const hasTokens =
      obj.input_tokens != null ||
      obj.cache_read_tokens != null ||
      obj.output_tokens != null;
    if (!hasTokens) continue;

    const input = Math.max(0, Number(obj.input_tokens) || 0);
    const cacheRead = Math.max(0, Number(obj.cache_read_tokens) || 0);
    const output = Math.max(0, Number(obj.output_tokens) || 0);
    const context = input + cacheRead;
    const fresh = input + output;
    const total = context + output;
    const type = typeof obj.type === 'string' ? obj.type : 'UNKNOWN';
    const isCheckpoint = type === 'CHECKPOINT';

    const rawModel =
      typeof obj.model === 'string' && obj.model.trim() && obj.model.trim().toLowerCase() !== 'unknown'
        ? obj.model.trim()
        : null;
    if (rawModel) {
      lastModel = rawModel;
    }
    const stepModel = rawModel || lastModel || 'unknown';

    const step = {
      stepIndex: Number.isFinite(Number(obj.step_index)) ? Number(obj.step_index) : i,
      type,
      model: stepModel,
      input,
      cacheRead,
      output,
      fresh,
      total,
      context,
      createdAt: ts,
      isCheckpoint,
    };

    steps.push(step);
    totalInput += input;
    totalCacheRead += cacheRead;
    totalOutput += output;
    if (isCheckpoint) checkpointCount += 1;
    if (context > peakContext) peakContext = context;
    if (type === 'PLANNER_RESPONSE') lastPlannerStep = step;
    lastTokenStep = step;
  }

  return {
    steps,
    stepCount: steps.length,
    checkpointCount,
    peakContext,
    lastModel,
    lastPlannerStep,
    lastTokenStep,
    lastUpdatedAt,
    totals: {
      input: totalInput,
      cacheRead: totalCacheRead,
      output: totalOutput,
      fresh: totalInput + totalOutput,
      total: totalInput + totalCacheRead + totalOutput,
    },
  };
}

export class TelemetryStore {
  #appDataDir;
  #transcriptCache = new Map();
  #dbCache = { sig: '', map: new Map() };
  #dateFmtCache = new Map();

  constructor({ appDataDir } = {}) {
    this.#appDataDir =
      appDataDir ||
      process.env.ANTIGRAVITY_APP_DATA_DIR ||
      path.join(os.homedir(), '.gemini', 'antigravity');
  }

  get appDataDir() {
    return this.#appDataDir;
  }

  #getDateFormatter(timeZone) {
    const tz = resolveTimeZone(timeZone);
    let fmt = this.#dateFmtCache.get(tz);
    if (!fmt) {
      fmt = new Intl.DateTimeFormat('en-CA', {
        timeZone: tz,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      });
      this.#dateFmtCache.set(tz, fmt);
    }
    return { tz, fmt };
  }

  #toLocalDate(isoOrDate, fmt) {
    if (!isoOrDate) return '';
    const dt = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
    if (Number.isNaN(dt.getTime())) return '';
    return fmt.format(dt);
  }

  #loadMetadataMap() {
    const dbPath = path.join(this.#appDataDir, 'conversation_summaries.db');
    const dbStat = safeStat(dbPath);
    if (!dbStat) {
      this.#dbCache = { sig: 'missing', map: new Map() };
      return this.#dbCache.map;
    }
    const walStat = safeStat(`${dbPath}-wal`);
    const sig = `${dbStat.mtimeMs}:${dbStat.size}|${walStat ? `${walStat.mtimeMs}:${walStat.size}` : 'nowal'}`;
    if (sig === this.#dbCache.sig) {
      return this.#dbCache.map;
    }

    let db;
    try {
      db = new DatabaseSync(dbPath, { readOnly: true });
      try {
        db.exec('PRAGMA busy_timeout = 200');
      } catch {
        // Ignore if read-only database rejects pragma.
      }
      const rows = db
        .prepare(
          `SELECT conversation_id, title, parent_conversation_id, project_id, status, last_modified_time
           FROM conversation_summaries`,
        )
        .all();
      const map = new Map();
      for (const row of rows) {
        map.set(row.conversation_id, {
          conversationId: row.conversation_id,
          title: typeof row.title === 'string' ? row.title : '',
          parentConversationId:
            typeof row.parent_conversation_id === 'string'
              ? row.parent_conversation_id
              : '',
          projectId: typeof row.project_id === 'string' ? row.project_id : '',
          status: typeof row.status === 'string' ? row.status : '',
          lastModifiedTime:
            typeof row.last_modified_time === 'string'
              ? row.last_modified_time
              : '',
        });
      }
      this.#dbCache = { sig, map };
      return map;
    } catch {
      // Fall back to last good metadata cache if DB is locked/unavailable.
      return this.#dbCache.map;
    } finally {
      try {
        db?.close();
      } catch {}
    }
  }

  #readTranscript(conversationId, filePath) {
    const st = safeStat(filePath);
    if (!st) {
      this.#transcriptCache.delete(conversationId);
      return null;
    }
    const cached = this.#transcriptCache.get(conversationId);
    if (
      cached &&
      cached.filePath === filePath &&
      cached.mtimeMs === st.mtimeMs &&
      cached.size === st.size
    ) {
      return cached;
    }
    try {
      const text = fs.readFileSync(filePath, 'utf-8');
      const parsed = parseTranscriptText(text);
      const entry = {
        conversationId,
        filePath,
        mtimeMs: st.mtimeMs,
        size: st.size,
        parsed,
      };
      this.#transcriptCache.set(conversationId, entry);
      return entry;
    } catch {
      return cached || null;
    }
  }

  #scanAllTranscripts() {
    const brainDir = path.join(this.#appDataDir, 'brain');
    let dirents;
    try {
      dirents = fs.readdirSync(brainDir, { withFileTypes: true });
    } catch {
      this.#transcriptCache.clear();
      return { entries: [], sig: 'empty' };
    }

    const activeIds = new Set();
    const entries = [];
    const sigParts = [];

    for (const dirent of dirents) {
      if (!dirent.isDirectory()) continue;
      const cid = dirent.name;
      if (!VALID_CONV_RE.test(cid)) continue;
      const filePath = path.join(
        brainDir,
        cid,
        '.system_generated',
        'logs',
        'transcript.jsonl',
      );
      const entry = this.#readTranscript(cid, filePath);
      if (!entry) continue;
      activeIds.add(cid);
      entries.push(entry);
      sigParts.push(`${cid}:${entry.mtimeMs}:${entry.size}`);
    }

    for (const cachedId of this.#transcriptCache.keys()) {
      if (!activeIds.has(cachedId)) {
        this.#transcriptCache.delete(cachedId);
      }
    }

    sigParts.sort();
    return { entries, sig: hashTag(sigParts.join('|')) };
  }

  #collectDescendants(rootId, metaMap) {
    const childrenByParent = new Map();
    for (const [cid, meta] of metaMap.entries()) {
      const parent = meta.parentConversationId;
      if (!parent) continue;
      let set = childrenByParent.get(parent);
      if (!set) {
        set = new Set();
        childrenByParent.set(parent, set);
      }
      set.add(cid);
    }

    const visited = new Set([rootId]);
    const descendants = [];
    const queue = [rootId];
    while (queue.length > 0) {
      const current = queue.shift();
      const children = childrenByParent.get(current);
      if (!children) continue;
      for (const childId of children) {
        if (visited.has(childId)) continue;
        visited.add(childId);
        descendants.push(childId);
        queue.push(childId);
      }
    }
    return descendants;
  }

  getSessionMetrics(conversationId) {
    const cid = typeof conversationId === 'string' ? conversationId.trim() : '';
    const metaMap = this.#loadMetadataMap();
    const meta = cid ? metaMap.get(cid) : null;
    const defaultModel = getModelInfo('unknown');

    if (!cid || !VALID_CONV_RE.test(cid)) {
      return {
        found: false,
        conversationId: cid,
        title: '',
        isSubagent: false,
        parentConversationId: '',
        model: defaultModel,
        currentContext: 0,
        contextLimit: defaultModel.contextLimit,
        contextPct: 0,
        compactionThreshold: AUTO_COMPACTION_TOKENS,
        cacheHitPctLatest: 0,
        cacheHitPctSession: 0,
        stepCount: 0,
        checkpointCount: 0,
        totals: { input: 0, cacheRead: 0, output: 0, fresh: 0, total: 0 },
        trajectory: [],
        subagents: { count: 0, fresh: 0, total: 0, input: 0, cacheRead: 0, output: 0 },
        lastUpdatedAt: null,
        etag: hashTag(`notfound:${cid}`),
      };
    }

    const filePath = path.join(
      this.#appDataDir,
      'brain',
      cid,
      '.system_generated',
      'logs',
      'transcript.jsonl',
    );
    const entry = this.#readTranscript(cid, filePath);
    if (!entry) {
      return {
        found: false,
        conversationId: cid,
        title: meta?.title || '',
        isSubagent: Boolean(meta?.parentConversationId),
        parentConversationId: meta?.parentConversationId || '',
        model: defaultModel,
        currentContext: 0,
        contextLimit: defaultModel.contextLimit,
        contextPct: 0,
        compactionThreshold: AUTO_COMPACTION_TOKENS,
        cacheHitPctLatest: 0,
        cacheHitPctSession: 0,
        stepCount: 0,
        checkpointCount: 0,
        totals: { input: 0, cacheRead: 0, output: 0, fresh: 0, total: 0 },
        trajectory: [],
        subagents: { count: 0, fresh: 0, total: 0, input: 0, cacheRead: 0, output: 0 },
        lastUpdatedAt: null,
        etag: hashTag(`missing:${cid}:${this.#dbCache.sig}`),
      };
    }

    const { parsed } = entry;
    const activeStep = parsed.lastPlannerStep || parsed.lastTokenStep;
    const modelInfo = getModelInfo(activeStep?.model || parsed.lastModel);
    const currentContext = activeStep ? activeStep.context : 0;
    const contextPct =
      modelInfo.contextLimit > 0
        ? round1((currentContext / modelInfo.contextLimit) * 100)
        : 0;
    const cacheHitPctLatest =
      activeStep && activeStep.context > 0
        ? round1((activeStep.cacheRead / activeStep.context) * 100)
        : 0;
    const sessionPromptTotal = parsed.totals.input + parsed.totals.cacheRead;
    const cacheHitPctSession =
      sessionPromptTotal > 0
        ? round1((parsed.totals.cacheRead / sessionPromptTotal) * 100)
        : 0;

    // Roll up descendant subagents
    const descendantIds = this.#collectDescendants(cid, metaMap);
    let subInput = 0;
    let subCache = 0;
    let subOutput = 0;
    let subCount = 0;
    const subSigParts = [];
    for (const subId of descendantIds) {
      if (!VALID_CONV_RE.test(subId)) continue;
      const subPath = path.join(
        this.#appDataDir,
        'brain',
        subId,
        '.system_generated',
        'logs',
        'transcript.jsonl',
      );
      const subEntry = this.#readTranscript(subId, subPath);
      if (!subEntry || subEntry.parsed.stepCount === 0) continue;
      subCount += 1;
      subInput += subEntry.parsed.totals.input;
      subCache += subEntry.parsed.totals.cacheRead;
      subOutput += subEntry.parsed.totals.output;
      subSigParts.push(`${subId}:${subEntry.mtimeMs}:${subEntry.size}`);
    }

    const etag = hashTag(
      `${cid}:${entry.mtimeMs}:${entry.size}|${meta?.title || ''}|${subSigParts.join(',')}`,
    );

    return {
      found: true,
      conversationId: cid,
      title: meta?.title || '',
      isSubagent: Boolean(meta?.parentConversationId),
      parentConversationId: meta?.parentConversationId || '',
      model: modelInfo,
      currentContext,
      contextLimit: modelInfo.contextLimit,
      contextPct,
      compactionThreshold: modelInfo.compactionThreshold,
      cacheHitPctLatest,
      cacheHitPctSession,
      stepCount: parsed.stepCount,
      checkpointCount: parsed.checkpointCount,
      totals: { ...parsed.totals },
      trajectory: parsed.steps.map((s) => ({
        stepIndex: s.stepIndex,
        type: s.type,
        context: s.context,
        output: s.output,
        cacheRead: s.cacheRead,
        input: s.input,
        createdAt: s.createdAt,
        isCheckpoint: s.isCheckpoint,
      })),
      subagents: {
        count: subCount,
        input: subInput,
        cacheRead: subCache,
        output: subOutput,
        fresh: subInput + subOutput,
        total: subInput + subCache + subOutput,
      },
      lastUpdatedAt: parsed.lastUpdatedAt,
      etag,
    };
  }

  getUsageDashboard({
    metric = 'total',
    scope = 'all',
    days = 365,
    timeZone,
    now = new Date(),
  } = {}) {
    const activeMetric = metric === 'fresh' ? 'fresh' : 'total';
    const activeScope = scope === 'main' ? 'main' : 'all';
    const windowDays = Math.max(1, Math.min(3650, Math.floor(Number(days) || 365)));
    const { tz, fmt } = this.#getDateFormatter(timeZone);
    const metaMap = this.#loadMetadataMap();
    const { entries, sig } = this.#scanAllTranscripts();

    const todayStr = this.#toLocalDate(now, fmt);
    const startDate = addUtcDays(todayStr, -(windowDays - 1));
    const last7Start = addUtcDays(todayStr, -6);
    const prev7Start = addUtcDays(todayStr, -13);
    const prev7End = addUtcDays(todayStr, -7);

    const byDay = new Map();
    const byModel = new Map();
    const lifetimeSessions = new Set();
    let mainSessions = 0;
    let subagentSessions = 0;

    let lifeInput = 0;
    let lifeCache = 0;
    let lifeOutput = 0;
    let lifeSteps = 0;

    let l7Input = 0;
    let l7Cache = 0;
    let l7Output = 0;
    let l7Steps = 0;
    const l7Sessions = new Set();

    let prev7Value = 0;

    for (const entry of entries) {
      const meta = metaMap.get(entry.conversationId);
      const isSubagent = Boolean(meta?.parentConversationId);
      if (activeScope === 'main' && isSubagent) continue;

      if (entry.parsed.stepCount > 0) {
        lifetimeSessions.add(entry.conversationId);
        if (isSubagent) subagentSessions += 1;
        else mainSessions += 1;
      }

      for (const step of entry.parsed.steps) {
        const dayStr = this.#toLocalDate(step.createdAt, fmt);
        if (!dayStr) continue;
        const val = activeMetric === 'fresh' ? step.fresh : step.total;

        lifeInput += step.input;
        lifeCache += step.cacheRead;
        lifeOutput += step.output;
        lifeSteps += 1;

        let dayBucket = byDay.get(dayStr);
        if (!dayBucket) {
          dayBucket = {
            date: dayStr,
            input: 0,
            cacheRead: 0,
            output: 0,
            fresh: 0,
            total: 0,
            value: 0,
            steps: 0,
            sessionSet: new Set(),
          };
          byDay.set(dayStr, dayBucket);
        }
        dayBucket.input += step.input;
        dayBucket.cacheRead += step.cacheRead;
        dayBucket.output += step.output;
        dayBucket.fresh += step.fresh;
        dayBucket.total += step.total;
        dayBucket.value += val;
        dayBucket.steps += 1;
        dayBucket.sessionSet.add(entry.conversationId);

        if (dayStr >= last7Start && dayStr <= todayStr) {
          l7Input += step.input;
          l7Cache += step.cacheRead;
          l7Output += step.output;
          l7Steps += 1;
          l7Sessions.add(entry.conversationId);
        } else if (dayStr >= prev7Start && dayStr <= prev7End) {
          prev7Value += val;
        }

        const modelId = step.model || 'unknown';
        let mBucket = byModel.get(modelId);
        if (!mBucket) {
          const info = getModelInfo(modelId);
          mBucket = {
            id: info.id,
            displayName: info.displayName,
            input: 0,
            cacheRead: 0,
            output: 0,
            fresh: 0,
            total: 0,
            value: 0,
            steps: 0,
          };
          byModel.set(modelId, mBucket);
        }
        mBucket.input += step.input;
        mBucket.cacheRead += step.cacheRead;
        mBucket.output += step.output;
        mBucket.fresh += step.fresh;
        mBucket.total += step.total;
        mBucket.value += val;
        mBucket.steps += 1;
      }
    }

    const activeDayKeys = [...byDay.keys()]
      .filter((d) => byDay.get(d).value > 0)
      .sort();
    const activeDays = activeDayKeys.length;
    const firstDate = activeDays > 0 ? activeDayKeys[0] : null;
    const lastDate = activeDays > 0 ? activeDayKeys[activeDays - 1] : null;
    const spanCalendarDays = firstDate
      ? Math.max(activeDays, diffCalendarDaysInclusive(firstDate, todayStr))
      : 0;

    let peakDay = null;
    for (const d of activeDayKeys) {
      const b = byDay.get(d);
      if (!peakDay || b.value >= peakDay.value) {
        peakDay = {
          date: b.date,
          value: b.value,
          input: b.input,
          cacheRead: b.cacheRead,
          output: b.output,
          fresh: b.fresh,
          total: b.total,
          steps: b.steps,
          sessions: b.sessionSet.size,
        };
      }
    }

    const lifeFresh = lifeInput + lifeOutput;
    const lifeTotal = lifeInput + lifeCache + lifeOutput;
    const lifeValue = activeMetric === 'fresh' ? lifeFresh : lifeTotal;

    const l7Fresh = l7Input + l7Output;
    const l7Total = l7Input + l7Cache + l7Output;
    const l7Value = activeMetric === 'fresh' ? l7Fresh : l7Total;
    const deltaPct =
      prev7Value > 0 ? round1(((l7Value - prev7Value) / prev7Value) * 100) : null;

    const todayBucket = byDay.get(todayStr);
    const today = todayBucket
      ? {
          date: todayStr,
          value: todayBucket.value,
          input: todayBucket.input,
          cacheRead: todayBucket.cacheRead,
          output: todayBucket.output,
          fresh: todayBucket.fresh,
          total: todayBucket.total,
          steps: todayBucket.steps,
          sessions: todayBucket.sessionSet.size,
        }
      : {
          date: todayStr,
          value: 0,
          input: 0,
          cacheRead: 0,
          output: 0,
          fresh: 0,
          total: 0,
          steps: 0,
          sessions: 0,
        };

    // Build contiguous heatmap cells and compute quartiles over non-zero cells in window
    const rawCells = [];
    const nonZeroVals = [];
    for (let i = 0; i < windowDays; i++) {
      const d = addUtcDays(startDate, i);
      const b = byDay.get(d);
      if (b && b.value > 0) {
        nonZeroVals.push(b.value);
        rawCells.push({
          date: d,
          value: b.value,
          input: b.input,
          cacheRead: b.cacheRead,
          output: b.output,
          fresh: b.fresh,
          total: b.total,
          steps: b.steps,
          sessions: b.sessionSet.size,
        });
      } else {
        rawCells.push({
          date: d,
          value: 0,
          input: 0,
          cacheRead: 0,
          output: 0,
          fresh: 0,
          total: 0,
          steps: 0,
          sessions: 0,
        });
      }
    }

    nonZeroVals.sort((a, b) => a - b);
    const quantiles = [
      quantile(nonZeroVals, 0.25),
      quantile(nonZeroVals, 0.5),
      quantile(nonZeroVals, 0.75),
    ];
    const cells = rawCells.map((cell) => ({
      ...cell,
      level: computeLevel(cell.value, nonZeroVals.length, quantiles),
    }));

    const models = [...byModel.values()]
      .sort((a, b) => b.value - a.value)
      .map((m) => ({
        ...m,
        sharePct: lifeValue > 0 ? round1((m.value / lifeValue) * 100) : 0,
      }));

    const etag = hashTag(
      `${sig}|${this.#dbCache.sig}|${activeMetric}|${activeScope}|${windowDays}|${tz}|${todayStr}`,
    );

    return {
      metric: activeMetric,
      scope: activeScope,
      days: windowDays,
      timeZone: tz,
      etag,
      kpis: {
        today,
        last7Days: {
          value: l7Value,
          input: l7Input,
          cacheRead: l7Cache,
          output: l7Output,
          fresh: l7Fresh,
          total: l7Total,
          steps: l7Steps,
          sessions: l7Sessions.size,
          prev7DaysValue: prev7Value,
          deltaPct,
        },
        lifetime: {
          value: lifeValue,
          input: lifeInput,
          cacheRead: lifeCache,
          output: lifeOutput,
          fresh: lifeFresh,
          total: lifeTotal,
          steps: lifeSteps,
          sessions: lifetimeSessions.size,
          mainSessions,
          subagentSessions,
          activeDays,
          spanCalendarDays,
          firstDate,
          lastDate,
        },
        peakDay,
        dailyAvg: {
          perActiveDay: activeDays > 0 ? Math.round(lifeValue / activeDays) : 0,
          perCalendarDay:
            spanCalendarDays > 0 ? Math.round(lifeValue / spanCalendarDays) : 0,
        },
      },
      heatmap: {
        startDate,
        endDate: todayStr,
        quantiles,
        cells,
      },
      models,
    };
  }

  getDayDetails(dateStr, { metric = 'total', scope = 'all', timeZone } = {}) {
    const targetDate = typeof dateStr === 'string' ? dateStr.trim() : '';
    const activeMetric = metric === 'fresh' ? 'fresh' : 'total';
    const activeScope = scope === 'main' ? 'main' : 'all';
    const { fmt } = this.#getDateFormatter(timeZone);
    const metaMap = this.#loadMetadataMap();
    const { entries } = this.#scanAllTranscripts();

    const byModel = new Map();
    const sessions = [];
    let totInput = 0;
    let totCache = 0;
    let totOutput = 0;
    let totSteps = 0;

    for (const entry of entries) {
      const meta = metaMap.get(entry.conversationId);
      const isSubagent = Boolean(meta?.parentConversationId);
      if (activeScope === 'main' && isSubagent) continue;

      let sInput = 0;
      let sCache = 0;
      let sOutput = 0;
      let sSteps = 0;
      let sPeakCtx = 0;
      let sLastAt = '';
      let sLastModel = 'unknown';

      for (const step of entry.parsed.steps) {
        if (this.#toLocalDate(step.createdAt, fmt) !== targetDate) continue;
        sInput += step.input;
        sCache += step.cacheRead;
        sOutput += step.output;
        sSteps += 1;
        if (step.context > sPeakCtx) sPeakCtx = step.context;
        if (step.createdAt && (!sLastAt || step.createdAt > sLastAt)) {
          sLastAt = step.createdAt;
        }
        if (step.model && step.model !== 'unknown') sLastModel = step.model;

        const mKey = step.model || 'unknown';
        let mBucket = byModel.get(mKey);
        if (!mBucket) {
          const info = getModelInfo(mKey);
          mBucket = {
            id: info.id,
            displayName: info.displayName,
            input: 0,
            cacheRead: 0,
            output: 0,
            fresh: 0,
            total: 0,
            value: 0,
            steps: 0,
          };
          byModel.set(mKey, mBucket);
        }
        const sval = activeMetric === 'fresh' ? step.fresh : step.total;
        mBucket.input += step.input;
        mBucket.cacheRead += step.cacheRead;
        mBucket.output += step.output;
        mBucket.fresh += step.fresh;
        mBucket.total += step.total;
        mBucket.value += sval;
        mBucket.steps += 1;
      }

      if (sSteps === 0) continue;
      totInput += sInput;
      totCache += sCache;
      totOutput += sOutput;
      totSteps += sSteps;

      const sFresh = sInput + sOutput;
      const sTotal = sInput + sCache + sOutput;
      const modelInfo = getModelInfo(sLastModel);
      sessions.push({
        conversationId: entry.conversationId,
        title: meta?.title || '',
        isSubagent,
        parentConversationId: meta?.parentConversationId || '',
        model: modelInfo.id,
        modelDisplayName: modelInfo.displayName,
        peakContext: sPeakCtx,
        value: activeMetric === 'fresh' ? sFresh : sTotal,
        fresh: sFresh,
        total: sTotal,
        input: sInput,
        cacheRead: sCache,
        output: sOutput,
        steps: sSteps,
        lastAt: sLastAt,
      });
    }

    sessions.sort((a, b) => b.value - a.value);
    const totFresh = totInput + totOutput;
    const totAll = totInput + totCache + totOutput;
    const totValue = activeMetric === 'fresh' ? totFresh : totAll;
    const models = [...byModel.values()]
      .sort((a, b) => b.value - a.value)
      .map((m) => ({
        ...m,
        sharePct: totValue > 0 ? round1((m.value / totValue) * 100) : 0,
      }));

    return {
      date: targetDate,
      metric: activeMetric,
      scope: activeScope,
      totals: {
        value: totValue,
        input: totInput,
        cacheRead: totCache,
        output: totOutput,
        fresh: totFresh,
        total: totAll,
        steps: totSteps,
        sessions: sessions.length,
      },
      models,
      sessions,
    };
  }

  listRecentSessions(limit = 20) {
    const maxItems = Math.max(1, Math.min(200, Math.floor(Number(limit) || 20)));
    const metaMap = this.#loadMetadataMap();
    const { entries } = this.#scanAllTranscripts();

    return entries
      .filter((e) => e.parsed.stepCount > 0)
      .sort((a, b) => {
        const ta = a.parsed.lastUpdatedAt || '';
        const tb = b.parsed.lastUpdatedAt || '';
        if (ta !== tb) return tb.localeCompare(ta);
        return b.mtimeMs - a.mtimeMs;
      })
      .slice(0, maxItems)
      .map((entry) => {
        const meta = metaMap.get(entry.conversationId);
        const activeStep =
          entry.parsed.lastPlannerStep || entry.parsed.lastTokenStep;
        const modelInfo = getModelInfo(
          activeStep?.model || entry.parsed.lastModel,
        );
        const currentContext = activeStep ? activeStep.context : 0;
        const contextPct =
          modelInfo.contextLimit > 0
            ? round1((currentContext / modelInfo.contextLimit) * 100)
            : 0;
        return {
          conversationId: entry.conversationId,
          title: meta?.title || '',
          isSubagent: Boolean(meta?.parentConversationId),
          modelDisplayName: modelInfo.displayName,
          currentContext,
          contextPct,
          lastUpdatedAt: entry.parsed.lastUpdatedAt,
        };
      });
  }
}
