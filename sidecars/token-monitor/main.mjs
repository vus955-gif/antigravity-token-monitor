import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SidecarApp, Response } from 'sidecar_sdk';
import { TelemetryStore } from '../../lib/telemetry.mjs';
import { loadPreferences, savePreferences } from '../../lib/prefs.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const WEB_DIR = join(__dirname, 'web');

const STATIC_ASSETS = {
  '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
  '/app.js': ['app.js', 'application/javascript; charset=utf-8'],
};

const app = new SidecarApp();
const store = new TelemetryStore();

app.page('/', () =>
  new Response(readFileSync(join(WEB_DIR, 'index.html'), 'utf-8'), {
    contentType: 'text/html; charset=utf-8',
    headers: { 'Cache-Control': 'no-store' },
  }),
);

for (const [route, [file, contentType]] of Object.entries(STATIC_ASSETS)) {
  app.api(
    route,
    () =>
      new Response(readFileSync(join(WEB_DIR, file), 'utf-8'), {
        contentType,
        headers: { 'Cache-Control': 'no-cache' },
      }),
    'GET',
  );
}

app.api(
  '/api/session',
  (data) => {
    const conv =
      (typeof data.conversationId === 'string' && data.conversationId.trim()) ||
      app.config.conversationId ||
      '';
    const metrics = store.getSessionMetrics(conv);
    const includeRecent =
      data.includeRecent === '1' || data.includeRecent === 'true' || !metrics.found;
    if (!includeRecent && data.etag && data.etag === metrics.etag) {
      return { unchanged: true, etag: metrics.etag };
    }
    return {
      ...metrics,
      ...(includeRecent ? { recentSessions: store.listRecentSessions(20) } : {}),
    };
  },
  'GET',
);

app.api(
  '/api/usage',
  (data) => {
    const prefs = loadPreferences();
    const metric = data.metric === 'fresh' || data.metric === 'total' ? data.metric : prefs.metric;
    const scope = data.scope === 'main' || data.scope === 'all' ? data.scope : prefs.scope;
    const days = Number(data.days) > 0 ? Number(data.days) : prefs.days;
    const timeZone = typeof data.timeZone === 'string' ? data.timeZone : undefined;

    const dashboard = store.getUsageDashboard({ metric, scope, days, timeZone });
    if (data.etag && data.etag === dashboard.etag) {
      return { unchanged: true, etag: dashboard.etag, prefs };
    }
    return { ...dashboard, prefs };
  },
  'GET',
);

app.api(
  '/api/day',
  (data) => {
    const prefs = loadPreferences();
    const date = typeof data.date === 'string' ? data.date : '';
    const metric = data.metric === 'fresh' || data.metric === 'total' ? data.metric : prefs.metric;
    const scope = data.scope === 'main' || data.scope === 'all' ? data.scope : prefs.scope;
    const timeZone = typeof data.timeZone === 'string' ? data.timeZone : undefined;
    return store.getDayDetails(date, { metric, scope, timeZone });
  },
  'GET',
);

app.api(
  '/api/prefs',
  (data) => {
    return savePreferences(data || {});
  },
  'POST',
);

app.run();
