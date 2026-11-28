import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { TelemetryStore } from '../lib/telemetry.mjs';
import { loadPreferences, savePreferences } from '../lib/prefs.mjs';

function resolveServerDir() {
  if (typeof __dirname === 'string') return __dirname;
  return path.dirname(fileURLToPath(import.meta.url));
}

function resolveDefaultHtmlPath() {
  const dir = resolveServerDir();
  const sibling = path.join(dir, 'sidebar-app.html');
  if (fs.existsSync(sibling)) return sibling;
  return path.resolve(dir, '..', 'dist', 'sidebar-app.html');
}

const APP_URI = 'ui://token-monitor/dashboard.html';
const APP_MIME = 'text/html;profile=mcp-app';

const store = new TelemetryStore();

function readAppHtml() {
  const target = process.env.TOKEN_MONITOR_APP_HTML || resolveDefaultHtmlPath();
  return fs.readFileSync(target, 'utf-8');
}

function formatCompactSummary(dash) {
  const { kpis } = dash;
  const fmt = (n) =>
    n >= 1_000_000
      ? `${(n / 1_000_000).toFixed(2)}M`
      : n >= 1_000
        ? `${(n / 1_000).toFixed(1)}k`
        : String(n);
  const peak = kpis.peakDay
    ? `${kpis.peakDay.date} (${fmt(kpis.peakDay.value)})`
    : 'none';
  return `Token Monitor: last 7d ${fmt(kpis.last7Days.value)}, lifetime ${fmt(kpis.lifetime.value)} (${kpis.lifetime.activeDays} active days), peak day ${peak}, daily avg ${fmt(kpis.dailyAvg.perActiveDay)}.`;
}

const TOOLS = [
  {
    name: 'open_token_monitor',
    title: 'Token Monitor',
    description:
      'Open the Token Monitor usage analytics & daily heatmap dashboard.',
    inputSchema: {
      type: 'object',
      properties: {
        metric: { type: 'string', enum: ['total', 'fresh'] },
        scope: { type: 'string', enum: ['all', 'main'] },
        days: { type: 'integer', enum: [90, 180, 365] },
        timeZone: { type: 'string' },
      },
      additionalProperties: false,
    },
    _meta: {
      ui: {
        resourceUri: APP_URI,
      },
      'com.google.antigravity/ui': {
        entrypoints: [{ type: 'global', title: 'Token Monitor' }],
      },
    },
  },
  {
    name: 'get_usage_dashboard',
    title: 'Get usage dashboard data',
    description: 'Fetch daily token heatmap, KPIs, and model breakdown.',
    inputSchema: {
      type: 'object',
      properties: {
        metric: { type: 'string', enum: ['total', 'fresh'] },
        scope: { type: 'string', enum: ['all', 'main'] },
        days: { type: 'integer', enum: [90, 180, 365] },
        timeZone: { type: 'string' },
      },
      additionalProperties: false,
    },
    _meta: {
      ui: {
        visibility: ['app'],
      },
    },
  },
  {
    name: 'get_day_details',
    title: 'Get day details',
    description: 'Fetch per-session and per-model breakdown for a single local calendar day.',
    inputSchema: {
      type: 'object',
      properties: {
        date: { type: 'string' },
        metric: { type: 'string', enum: ['total', 'fresh'] },
        scope: { type: 'string', enum: ['all', 'main'] },
        timeZone: { type: 'string' },
      },
      required: ['date'],
      additionalProperties: false,
    },
    _meta: {
      ui: {
        visibility: ['app'],
      },
    },
  },
  {
    name: 'save_preferences',
    title: 'Save Token Monitor preferences',
    description: 'Persist metric, scope, range, and language preferences to PLUGIN_DATA.',
    inputSchema: {
      type: 'object',
      properties: {
        metric: { type: 'string', enum: ['total', 'fresh'] },
        scope: { type: 'string', enum: ['all', 'main'] },
        days: { type: 'integer', enum: [90, 180, 365] },
        lang: { type: 'string', enum: ['auto', 'en', 'pl'] },
      },
      additionalProperties: false,
    },
    _meta: {
      ui: {
        visibility: ['app'],
      },
    },
  },
];

const server = new Server(
  { name: 'token-monitor', version: '1.0.0' },
  { capabilities: { tools: {}, resources: {} } },
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: TOOLS,
}));

server.setRequestHandler(ListResourcesRequestSchema, async () => ({
  resources: [
    {
      uri: APP_URI,
      name: 'Token Monitor Dashboard',
      description: 'Full-page daily token usage heatmap and analytics dashboard.',
      mimeType: APP_MIME,
      _meta: {
        ui: {
          prefersBorder: false,
        },
      },
    },
  ],
}));

server.setRequestHandler(ReadResourceRequestSchema, async (req) => {
  if (req.params.uri !== APP_URI) {
    throw new Error(`Unknown resource URI: ${req.params.uri}`);
  }
  return {
    contents: [
      {
        uri: APP_URI,
        mimeType: APP_MIME,
        text: readAppHtml(),
        _meta: {
          ui: {
            prefersBorder: false,
          },
        },
      },
    ],
  };
});

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  const name = req.params.name;
  const args = req.params.arguments ?? {};

  if (name === 'open_token_monitor' || name === 'get_usage_dashboard') {
    const prefs = loadPreferences();
    const metric = args.metric === 'fresh' || args.metric === 'total' ? args.metric : prefs.metric;
    const scope = args.scope === 'main' || args.scope === 'all' ? args.scope : prefs.scope;
    const days = Number(args.days) > 0 ? Number(args.days) : prefs.days;
    const timeZone = typeof args.timeZone === 'string' ? args.timeZone : undefined;
    const dashboard = store.getUsageDashboard({ metric, scope, days, timeZone });
    return {
      content: [{ type: 'text', text: formatCompactSummary(dashboard) }],
      structuredContent: { prefs, dashboard },
    };
  }

  if (name === 'get_day_details') {
    const prefs = loadPreferences();
    const date = typeof args.date === 'string' ? args.date : '';
    const metric = args.metric === 'fresh' || args.metric === 'total' ? args.metric : prefs.metric;
    const scope = args.scope === 'main' || args.scope === 'all' ? args.scope : prefs.scope;
    const timeZone = typeof args.timeZone === 'string' ? args.timeZone : undefined;
    const details = store.getDayDetails(date, { metric, scope, timeZone });
    return {
      content: [{ type: 'text', text: `Day ${details.date}: ${details.totals.sessions} sessions.` }],
      structuredContent: details,
    };
  }

  if (name === 'save_preferences') {
    const prefs = savePreferences(args);
    return {
      content: [{ type: 'text', text: `Saved preferences: ${JSON.stringify(prefs)}` }],
      structuredContent: { prefs },
    };
  }

  throw new Error(`Unknown tool: ${name}`);
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
