import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = path.resolve(__dirname, '..');
const UI_DIR = path.join(PLUGIN_ROOT, 'mcp', 'ui');
const DIST_DIR = path.join(PLUGIN_ROOT, 'dist');
const OUT_SIDEBAR = path.join(DIST_DIR, 'sidebar-app.html');
const OUT_MCP_SERVER = path.join(DIST_DIR, 'mcp-server.cjs');
const SIDECAR_WEB_DIR = path.join(PLUGIN_ROOT, 'sidecars', 'token-monitor', 'web');
const OUT_SIDECAR = path.join(SIDECAR_WEB_DIR, 'index.html');

const MAX_BYTES = 10 * 1024 * 1024;

async function buildSidebar() {
  const result = await esbuild.build({
    entryPoints: [path.join(UI_DIR, 'app.js')],
    bundle: true,
    format: 'iife',
    target: 'es2022',
    minify: true,
    write: false,
    platform: 'browser',
  });

  const bundledJs = result.outputFiles[0].text;
  const cssText = fs.readFileSync(path.join(UI_DIR, 'styles.css'), 'utf-8');
  const htmlTemplate = fs.readFileSync(path.join(UI_DIR, 'index.html'), 'utf-8');

  const finalHtml = htmlTemplate
    .replace('/*__INLINE_CSS__*/', () => cssText)
    .replace('/*__INLINE_JS__*/', () => bundledJs);

  const bytes = Buffer.byteLength(finalHtml, 'utf-8');
  if (bytes >= MAX_BYTES) {
    throw new Error(`Bundled sidebar HTML exceeds 10 MiB limit (${bytes} bytes)`);
  }

  fs.mkdirSync(DIST_DIR, { recursive: true });
  fs.writeFileSync(OUT_SIDEBAR, finalHtml, 'utf-8');
  console.log(`Built ${OUT_SIDEBAR} (${(bytes / 1024).toFixed(1)} KiB)`);
}

async function buildMcpServer() {
  fs.mkdirSync(DIST_DIR, { recursive: true });
  await esbuild.build({
    entryPoints: [path.join(PLUGIN_ROOT, 'mcp', 'server.mjs')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    external: ['node:*'],
    define: { 'import.meta.url': '""' },
    outfile: OUT_MCP_SERVER,
    minify: false,
    banner: {
      js: '// Bundled zero-dependency MCP server for Antigravity Token Monitor (MIT)',
    },
  });
  const bytes = fs.statSync(OUT_MCP_SERVER).size;
  console.log(`Built ${OUT_MCP_SERVER} (${(bytes / 1024).toFixed(1)} KiB)`);
}

function buildSidecar() {
  const template = fs.readFileSync(path.join(SIDECAR_WEB_DIR, 'template.html'), 'utf-8');
  const cssText = fs.readFileSync(path.join(SIDECAR_WEB_DIR, 'styles.css'), 'utf-8');
  const jsText = fs.readFileSync(path.join(SIDECAR_WEB_DIR, 'app.js'), 'utf-8');

  const finalHtml = template
    .replace('/*__SIDECAR_CSS__*/', () => cssText)
    .replace('/*__SIDECAR_JS__*/', () => jsText);

  const bytes = Buffer.byteLength(finalHtml, 'utf-8');
  fs.writeFileSync(OUT_SIDECAR, finalHtml, 'utf-8');
  console.log(`Built ${OUT_SIDECAR} (${(bytes / 1024).toFixed(1)} KiB)`);
}

async function build() {
  await buildSidebar();
  await buildMcpServer();
  buildSidecar();
}

build().catch((err) => {
  console.error(err);
  process.exit(1);
});
