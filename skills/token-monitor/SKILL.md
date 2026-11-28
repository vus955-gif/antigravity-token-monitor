---
name: token-monitor
description: Open or inspect the live Token Monitor plugin showing current session context window utilization in the Side Pane and historical daily token usage heatmap & KPIs in the Left Sidebar. Use when the user asks about context fill, compaction threshold, token usage, daily heatmap, or weekly/lifetime stats.
---

# Token Monitor

This plugin provides two local, read-only UI surfaces powered by Antigravity's local `transcript.jsonl` files and `conversation_summaries.db`:

1. **Auxiliary Side Pane (Sidecar)**: Live context window fill for the currently active conversation (gauge, `~500k` auto-compaction marker, cache hit rate, step trajectory chart with `CHECKPOINT` markers, subagent rollup, and compact statistics tab).
   - Surface a one-click pill to open or toggle it in the Side Pane:
     `[Token Monitor](sidecar://token-monitor/token-monitor/)`
2. **Left Sidebar Full-Page View (MCP App)**: Open `"Token Monitor"` from the left sidebar (or invoke `open_token_monitor`) for the full-width 52-week daily heatmap, last 7 days, lifetime usage, peak day, daily average, model breakdown, and per-day session drill-down.

## When to use

- When the user asks to open Token Monitor, check context occupancy, or view token usage statistics, emit `[Token Monitor](sidecar://token-monitor/token-monitor/)` so they can toggle the Side Pane directly, or mention the **Token Monitor** entry in the left sidebar for the full-page heatmap.
