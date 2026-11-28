import {
  App,
  applyDocumentTheme,
  applyHostFonts,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';

const I18N = {
  en: {
    months: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
    dows: ['Mon', '', 'Wed', '', 'Fri', '', 'Sun'],
    loadingTelemetry: 'Loading local telemetry…',
    allWithCache: 'All (with cache)',
    freshOnly: 'Fresh (in+out)',
    withSubs: 'With subagents',
    mainOnly: 'Main only',
    refreshBtn: '↻ Refresh',
    kpi7d: 'Last 7 days',
    kpiLife: 'Lifetime usage',
    kpiPeak: 'Peak day',
    kpiAvg: 'Daily average',
    kpiToday: 'Today',
    heatmapTitle: 'Daily token usage heatmap',
    heatmapHint: 'Click any day to inspect sessions and models',
    less: 'Less',
    more: 'More',
    dayDetails: 'Day details',
    selectDayHint: 'Select a day from the heatmap',
    colSession: 'Session',
    colModel: 'Model',
    colPeakCtx: 'Peak context',
    colTokens: 'Tokens',
    colSteps: 'Steps',
    noDaySelected: 'No day selected',
    modelsTitle: 'Model breakdown',
    modelsSub: 'Lifetime share across all recorded sessions',
    zoneLabel: 'TZ',
    refreshedLabel: 'Refreshed',
    vsPrev7d: 'vs prior 7 days',
    sessionsWord: 'sessions',
    stepsWord: 'steps',
    activeDaysWord: 'active days',
    mainShort: 'main',
    subShort: 'sub',
    freshLabel: 'Fresh',
    cacheLabel: 'Cache',
    totalLabel: 'Total',
    noData: 'No data',
    perActiveDay: 'per active day',
    daysWord: 'days',
    calendarLabel: 'calendar',
    perDay: '/ day',
    clickDaySuffix: 'click a day to inspect sessions',
    noModels: 'No model data for the current filters.',
    noActivityDay: 'No activity on this day for the current filters.',
    mainTag: 'Main',
    subTag: 'Sub',
    freshShort: 'fresh',
    unknownModel: 'Unknown model',
    connectError: 'Failed to connect to MCP App host.',
  },
  pl: {
    months: ['Sty', 'Lut', 'Mar', 'Kwi', 'Maj', 'Cze', 'Lip', 'Sie', 'Wrz', 'Paź', 'Lis', 'Gru'],
    dows: ['Pn', '', 'Śr', '', 'Pt', '', 'Nd'],
    loadingTelemetry: 'Ładowanie lokalnej telemetrii…',
    allWithCache: 'Wszystkie (z cache)',
    freshOnly: 'Świeże (in+out)',
    withSubs: 'Z subagentami',
    mainOnly: 'Tylko główne',
    refreshBtn: '↻ Odśwież',
    kpi7d: 'Ostatnie 7 dni',
    kpiLife: 'Life-time usage',
    kpiPeak: 'Najintensywniejszy dzień',
    kpiAvg: 'Średnia dzienna',
    kpiToday: 'Dziś',
    heatmapTitle: 'Heatmapa użycia tokenów per dzień',
    heatmapHint: 'Kliknij dowolny dzień, aby podejrzeć sesje i modele',
    less: 'Mniej',
    more: 'Więcej',
    dayDetails: 'Szczegóły dnia',
    selectDayHint: 'Wybierz dzień z heatmapy',
    colSession: 'Sesja',
    colModel: 'Model',
    colPeakCtx: 'Szczyt kontekstu',
    colTokens: 'Tokeny',
    colSteps: 'Kroki',
    noDaySelected: 'Brak wybranego dnia',
    modelsTitle: 'Rozbicie po modelach',
    modelsSub: 'Udział w całym okresie (life-time)',
    zoneLabel: 'Strefa',
    refreshedLabel: 'Odświeżono',
    vsPrev7d: 'vs poprzednie 7 dni',
    sessionsWord: 'sesji',
    stepsWord: 'kroków',
    activeDaysWord: 'akt. dni',
    mainShort: 'gł.',
    subShort: 'sub',
    freshLabel: 'Świeże',
    cacheLabel: 'Cache',
    totalLabel: 'Łącznie',
    noData: 'Brak danych',
    perActiveDay: 'na aktywny dzień',
    daysWord: 'dni',
    calendarLabel: 'kalendarzowo',
    perDay: '/ dzień',
    clickDaySuffix: 'kliknij dzień, aby zobaczyć sesje',
    noModels: 'Brak danych o modelach dla wybranych filtrów.',
    noActivityDay: 'Brak aktywności tego dnia dla bieżących filtrów.',
    mainTag: 'Główna',
    subTag: 'Sub',
    freshShort: 'św.',
    unknownModel: 'Nieznany model',
    connectError: 'Błąd połączenia z hostem MCP App.',
  },
};

const REFRESH_MS = 10_000;
const $ = (id) => document.getElementById(id);

const navLocale = (typeof navigator !== 'undefined' && navigator.language || '').toLowerCase();

const state = {
  prefs: { metric: 'total', scope: 'all', days: 365, lang: 'auto' },
  hostLocale: navLocale,
  timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  dashboard: null,
  selectedDay: null,
  dayDetails: null,
  dashInFlight: 0,
  dayInFlight: 0,
  dashReqSeq: 0,
  dayReqSeq: 0,
  refreshTimer: null,
};

function activeLang() {
  if (state.prefs.lang === 'pl' || state.prefs.lang === 'en') return state.prefs.lang;
  return (state.hostLocale || '').toLowerCase().startsWith('pl') ? 'pl' : 'en';
}

function t(key) {
  return (I18N[activeLang()] || I18N.en)[key] ?? I18N.en[key] ?? key;
}

function applyStaticI18n() {
  const lang = activeLang();
  document.documentElement.setAttribute('lang', lang);
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const k = el.dataset.i18n;
    if (k) el.textContent = t(k);
  });
  const dowCol = $('dow-col');
  if (dowCol) {
    dowCol.innerHTML = I18N[lang].dows.map((d) => `<span>${d}</span>`).join('');
  }
  document.querySelectorAll('.lang-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.lang === lang);
  });
}

function fmtTokens(n) {
  const v = Number(n) || 0;
  if (v >= 1_000_000_000) return `${(v / 1_000_000_000).toFixed(2)}B`;
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(v >= 100_000_000 ? 1 : 2)}M`;
  if (v >= 1_000) return `${(v / 1_000).toFixed(v >= 100_000 ? 0 : 1)}k`;
  return String(Math.round(v));
}

function fmtDate(isoDate) {
  if (!isoDate) return '—';
  const [y, m, d] = isoDate.split('-');
  if (!y || !m || !d) return isoDate;
  return activeLang() === 'pl' ? `${d}.${m}.${y}` : `${y}-${m}-${d}`;
}

function fmtModelName(name) {
  if (!name || name === 'Unknown model' || name === 'Nieznany model') return t('unknownModel');
  return name;
}

function escHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function applyThemeContext(ctx) {
  if (!ctx) return;
  if (ctx.theme) {
    applyDocumentTheme(ctx.theme);
    document.documentElement.setAttribute('data-theme', ctx.theme);
  }
  if (ctx.styles?.variables) {
    applyHostStyleVariables(ctx.styles.variables);
  }
  if (ctx.styles?.css?.fonts) {
    applyHostFonts(ctx.styles.css.fonts);
  }
  if (ctx.timeZone) {
    state.timeZone = ctx.timeZone;
  }
  if (ctx.locale) {
    state.hostLocale = ctx.locale;
    applyStaticI18n();
  }
}

function syncPrefButtons() {
  document.querySelectorAll('.seg-btn[data-pref]').forEach((btn) => {
    const key = btn.dataset.pref;
    const val = btn.dataset.val;
    btn.classList.toggle('active', String(state.prefs[key]) === val);
  });
  const lang = activeLang();
  document.querySelectorAll('.lang-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.lang === lang);
  });
}

function showTooltip(ev, html) {
  const tip = $('tooltip');
  tip.innerHTML = html;
  tip.classList.remove('hidden');
  const pad = 12;
  const rect = tip.getBoundingClientRect();
  let x = ev.clientX + 12;
  let y = ev.clientY - rect.height - 10;
  if (x + rect.width > window.innerWidth - pad) x = window.innerWidth - rect.width - pad;
  if (y < pad) y = ev.clientY + 14;
  tip.style.left = `${Math.max(pad, x)}px`;
  tip.style.top = `${Math.max(pad, y)}px`;
}

function hideTooltip() {
  $('tooltip').classList.add('hidden');
}

function renderDashboard(dash) {
  state.dashboard = dash;
  const { kpis, heatmap, models } = dash;
  const lang = activeLang();
  const months = I18N[lang].months;

  const nowStr = new Date().toLocaleTimeString(lang === 'pl' ? 'pl-PL' : 'en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  $('subtitle').textContent = `${t('zoneLabel')}: ${dash.timeZone} · ${t('refreshedLabel')} ${nowStr}`;

  // 1. Last 7 days
  $('kpi-7d-val').textContent = fmtTokens(kpis.last7Days.value);
  if (kpis.last7Days.deltaPct !== null) {
    const cls = kpis.last7Days.deltaPct >= 0 ? 'delta-up' : 'delta-down';
    const sign = kpis.last7Days.deltaPct >= 0 ? '+' : '';
    $('kpi-7d-delta').innerHTML = `<span class="${cls}">${sign}${kpis.last7Days.deltaPct}%</span> ${escHtml(t('vsPrev7d'))}`;
  } else {
    $('kpi-7d-delta').textContent = `${kpis.last7Days.sessions} ${t('sessionsWord')} · ${kpis.last7Days.steps} ${t('stepsWord')}`;
  }
  $('kpi-7d-split').textContent = `${t('freshLabel')} ${fmtTokens(kpis.last7Days.fresh)} · ${t('cacheLabel')} ${fmtTokens(kpis.last7Days.cacheRead)} · Out ${fmtTokens(kpis.last7Days.output)}`;

  // 2. Lifetime
  $('kpi-life-val').textContent = fmtTokens(kpis.lifetime.value);
  $('kpi-life-sub').textContent = `${kpis.lifetime.activeDays} ${t('activeDaysWord')} · ${kpis.lifetime.sessions} ${t('sessionsWord')} (${kpis.lifetime.mainSessions} ${t('mainShort')} / ${kpis.lifetime.subagentSessions} ${t('subShort')})`;
  $('kpi-life-split').textContent = `${t('freshLabel')} ${fmtTokens(kpis.lifetime.fresh)} · ${t('cacheLabel')} ${fmtTokens(kpis.lifetime.cacheRead)} · ${kpis.lifetime.steps} ${t('stepsWord')}`;

  // 3. Peak day
  if (kpis.peakDay) {
    $('kpi-peak-val').textContent = fmtTokens(kpis.peakDay.value);
    $('kpi-peak-date').textContent = `${fmtDate(kpis.peakDay.date)} · ${kpis.peakDay.sessions} ${t('sessionsWord')}`;
    $('kpi-peak-split').textContent = `${t('freshLabel')} ${fmtTokens(kpis.peakDay.fresh)} · ${t('cacheLabel')} ${fmtTokens(kpis.peakDay.cacheRead)} · Out ${fmtTokens(kpis.peakDay.output)}`;
  } else {
    $('kpi-peak-val').textContent = '—';
    $('kpi-peak-date').textContent = t('noData');
    $('kpi-peak-split').textContent = '—';
  }

  // 4. Daily avg
  $('kpi-avg-val').textContent = fmtTokens(kpis.dailyAvg.perActiveDay);
  $('kpi-avg-sub').textContent = `${t('perActiveDay')} (${kpis.lifetime.activeDays} ${t('daysWord')})`;
  $('kpi-avg-cal').textContent = `${t('calendarLabel')}: ${fmtTokens(kpis.dailyAvg.perCalendarDay)} ${t('perDay')} (${kpis.lifetime.spanCalendarDays} ${t('daysWord')})`;

  // 5. Today
  $('kpi-today-val').textContent = fmtTokens(kpis.today.value);
  $('kpi-today-sub').textContent = `${fmtDate(kpis.today.date)} · ${kpis.today.sessions} ${t('sessionsWord')}`;
  $('kpi-today-split').textContent = `${t('freshLabel')} ${fmtTokens(kpis.today.fresh)} · ${t('cacheLabel')} ${fmtTokens(kpis.today.cacheRead)} · Out ${fmtTokens(kpis.today.output)}`;

  // Heatmap
  $('heatmap-range-label').textContent = `${fmtDate(heatmap.startDate)} — ${fmtDate(heatmap.endDate)} · ${t('clickDaySuffix')}`;
  const grid = $('heatmap-grid');
  const monthRow = $('month-row');
  grid.innerHTML = '';
  monthRow.innerHTML = '';

  const cells = heatmap.cells || [];
  if (cells.length > 0) {
    const [y0, m0, d0] = cells[0].date.split('-').map(Number);
    const firstDow = (new Date(Date.UTC(y0, m0 - 1, d0)).getUTCDay() + 6) % 7;
    const padded = [];
    for (let p = 0; p < firstDow; p++) padded.push(null);
    for (const c of cells) padded.push(c);

    const totalCols = Math.ceil(padded.length / 7);
    let lastMonth = -1;
    for (let col = 0; col < totalCols; col++) {
      const span = document.createElement('span');
      span.className = 'month-label';
      let labelText = '';
      for (let row = 0; row < 7; row++) {
        const cell = padded[col * 7 + row];
        if (!cell) continue;
        const monthIdx = Number(cell.date.slice(5, 7)) - 1;
        const dayNum = Number(cell.date.slice(8, 10));
        if (monthIdx !== lastMonth && ((col === 0 && dayNum <= 21) || (col > 0 && dayNum <= 7))) {
          labelText = months[monthIdx] || '';
          lastMonth = monthIdx;
        }
        break;
      }
      span.textContent = labelText;
      monthRow.appendChild(span);
    }

    for (const c of padded) {
      if (!c) {
        const pad = document.createElement('span');
        pad.className = 'hm-cell pad';
        grid.appendChild(pad);
        continue;
      }
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `hm-cell lv-${c.level}${state.selectedDay === c.date ? ' selected' : ''}`;
      btn.dataset.date = c.date;
      btn.setAttribute('aria-label', `${c.date}: ${fmtTokens(c.value)}`);
      const tipHtml = `<strong>${fmtDate(c.date)}</strong><br/>${escHtml(t('totalLabel'))}: <strong>${fmtTokens(c.total)}</strong><br/>${escHtml(t('freshLabel'))}: ${fmtTokens(c.fresh)} (in ${fmtTokens(c.input)} · out ${fmtTokens(c.output)})<br/>${escHtml(t('cacheLabel'))}: ${fmtTokens(c.cacheRead)}<br/>${c.sessions} ${escHtml(t('sessionsWord'))} · ${c.steps} ${escHtml(t('stepsWord'))}`;
      btn.addEventListener('mouseenter', (ev) => showTooltip(ev, tipHtml));
      btn.addEventListener('mousemove', (ev) => showTooltip(ev, tipHtml));
      btn.addEventListener('mouseleave', hideTooltip);
      btn.addEventListener('click', () => loadDayDetails(c.date));
      grid.appendChild(btn);
    }

    const scroller = $('heatmap-scroll');
    scroller.scrollLeft = scroller.scrollWidth;
  }

  // Models breakdown
  const modelsWrap = $('models-list');
  if (!models || models.length === 0) {
    modelsWrap.innerHTML = `<div class="section-sub">${escHtml(t('noModels'))}</div>`;
  } else {
    modelsWrap.innerHTML = models
      .map(
        (m) => `<div class="model-item">
          <div class="model-top">
            <span class="model-name">${escHtml(fmtModelName(m.displayName))}</span>
            <span class="model-val">${fmtTokens(m.value)} (${m.sharePct}%)</span>
          </div>
          <div class="model-track">
            <div class="model-fill" style="width:${Math.max(2, m.sharePct)}%"></div>
          </div>
          <div class="model-foot">${escHtml(t('freshLabel'))} ${fmtTokens(m.fresh)} · ${escHtml(t('cacheLabel'))} ${fmtTokens(m.cacheRead)} · Out ${fmtTokens(m.output)} · ${m.steps} ${escHtml(t('stepsWord'))}</div>
        </div>`,
      )
      .join('');
  }

  if (!state.selectedDay) {
    const defaultDate = kpis.today.value > 0 ? kpis.today.date : kpis.peakDay?.date || kpis.today.date;
    if (defaultDate) {
      loadDayDetails(defaultDate);
    }
  }
}

function renderDayDetails(day) {
  state.dayDetails = day;
  $('day-title').textContent = `${t('dayDetails')}: ${fmtDate(day.date)}`;
  $('day-subtitle').textContent = `${t('freshLabel')} ${fmtTokens(day.totals.fresh)} · ${t('cacheLabel')} ${fmtTokens(day.totals.cacheRead)} · Out ${fmtTokens(day.totals.output)} · ${day.totals.sessions} ${t('sessionsWord')} · ${day.totals.steps} ${t('stepsWord')}`;
  $('day-total-badge').textContent = fmtTokens(day.totals.value);

  const modelsEl = $('day-models');
  modelsEl.innerHTML = (day.models || [])
    .map(
      (m) => `<span class="chip"><strong>${escHtml(fmtModelName(m.displayName))}</strong> ${fmtTokens(m.value)} (${m.sharePct}%)</span>`,
    )
    .join('');

  const tbody = $('day-sessions-body');
  if (!day.sessions || day.sessions.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" class="empty-cell">${escHtml(t('noActivityDay'))}</td></tr>`;
    return;
  }

  tbody.innerHTML = day.sessions
    .map((s) => {
      const badge = s.isSubagent
        ? `<span class="tag tag-sub">${escHtml(t('subTag'))}</span>`
        : `<span class="tag tag-main">${escHtml(t('mainTag'))}</span>`;
      const title = escHtml(s.title || `${s.conversationId.slice(0, 8)}…`);
      const peakPct = Math.min(100, Math.round(((s.peakContext || 0) / 1_000_000) * 100));
      const warnCls = (s.peakContext || 0) >= 450_000 ? ' warn' : '';
      return `<tr>
        <td><div class="sess-cell" title="${title}">${badge}<span class="sess-name">${title}</span></div></td>
        <td>${escHtml(fmtModelName(s.modelDisplayName))}</td>
        <td class="num"><div class="ctx-cell"><span>${fmtTokens(s.peakContext)}</span><span class="ctx-mini-bar"><span class="ctx-mini-fill${warnCls}" style="width:${Math.max(3, peakPct)}%"></span></span></div></td>
        <td class="num"><strong>${fmtTokens(s.value)}</strong><span class="sub-val">${escHtml(t('freshShort'))} ${fmtTokens(s.fresh)}</span></td>
        <td class="num">${s.steps}</td>
      </tr>`;
    })
    .join('');
}

const app = new App({ name: 'Token Monitor', version: '1.0.0' }, {});

async function fetchDashboard(force = false) {
  if (!force && state.dashInFlight > 0) return;
  const reqSeq = ++state.dashReqSeq;
  state.dashInFlight += 1;
  try {
    const res = await app.callServerTool({
      name: 'get_usage_dashboard',
      arguments: {
        metric: state.prefs.metric,
        scope: state.prefs.scope,
        days: state.prefs.days,
        timeZone: state.timeZone,
      },
    });
    if (reqSeq !== state.dashReqSeq) return;
    const sc = res?.structuredContent;
    if (sc?.prefs) {
      state.prefs = { ...state.prefs, ...sc.prefs };
      applyStaticI18n();
      syncPrefButtons();
    }
    if (sc?.dashboard) {
      renderDashboard(sc.dashboard);
    }
  } catch (err) {
    console.error('get_usage_dashboard failed:', err);
  } finally {
    state.dashInFlight = Math.max(0, state.dashInFlight - 1);
  }
}

async function loadDayDetails(dateStr, force = true) {
  if (!dateStr) return;
  if (!force && state.dayInFlight > 0) return;
  state.selectedDay = dateStr;
  const reqSeq = ++state.dayReqSeq;
  document.querySelectorAll('.hm-cell').forEach((el) => {
    el.classList.toggle('selected', el.dataset.date === dateStr);
  });
  state.dayInFlight += 1;
  try {
    const res = await app.callServerTool({
      name: 'get_day_details',
      arguments: {
        date: dateStr,
        metric: state.prefs.metric,
        scope: state.prefs.scope,
        timeZone: state.timeZone,
      },
    });
    if (reqSeq !== state.dayReqSeq) return;
    if (res?.structuredContent) {
      renderDayDetails(res.structuredContent);
    }
  } catch (err) {
    console.error('get_day_details failed:', err);
  } finally {
    state.dayInFlight = Math.max(0, state.dayInFlight - 1);
  }
}

app.ontoolresult = (result) => {
  const sc = result?.structuredContent;
  if (!sc) return;
  if (sc.prefs) {
    state.prefs = { ...state.prefs, ...sc.prefs };
    applyStaticI18n();
    syncPrefButtons();
  }
  if (sc.dashboard) {
    renderDashboard(sc.dashboard);
    if (sc.dashboard.timeZone !== state.timeZone) {
      fetchDashboard(true);
    }
  }
};

app.onhostcontextchanged = (ctx) => {
  const prevTz = state.timeZone;
  applyThemeContext(ctx);
  if (ctx?.timeZone && ctx.timeZone !== prevTz) {
    fetchDashboard(true);
    if (state.selectedDay) loadDayDetails(state.selectedDay, true);
  }
};

function scheduleAutoRefresh() {
  if (state.refreshTimer) clearInterval(state.refreshTimer);
  state.refreshTimer = setInterval(() => {
    if (document.visibilityState === 'visible') {
      fetchDashboard(false);
      if (state.selectedDay && state.dashboard?.kpis?.today?.date === state.selectedDay) {
        loadDayDetails(state.selectedDay, false);
      }
    }
  }, REFRESH_MS);
}

document.querySelectorAll('.seg-btn[data-pref]').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const key = btn.dataset.pref;
    const val = btn.dataset.val;
    const patch = { [key]: key === 'days' ? Number(val) : val };
    state.prefs = { ...state.prefs, ...patch };
    state.dashReqSeq += 1;
    syncPrefButtons();
    try {
      await app.callServerTool({ name: 'save_preferences', arguments: patch });
    } catch (err) {
      console.error('save_preferences failed:', err);
    }
    await fetchDashboard(true);
    if (state.selectedDay) await loadDayDetails(state.selectedDay, true);
  });
});

document.querySelectorAll('.lang-btn').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const lang = btn.dataset.lang;
    state.prefs = { ...state.prefs, lang };
    applyStaticI18n();
    syncPrefButtons();
    if (state.dashboard) renderDashboard(state.dashboard);
    if (state.dayDetails) renderDayDetails(state.dayDetails);
    try {
      await app.callServerTool({ name: 'save_preferences', arguments: { lang } });
    } catch (err) {
      console.error('save_preferences lang failed:', err);
    }
  });
});

$('refresh-btn').addEventListener('click', async () => {
  await fetchDashboard(true);
  if (state.selectedDay) await loadDayDetails(state.selectedDay, true);
});

$('kpi-peak-card').addEventListener('click', () => {
  const d = state.dashboard?.kpis?.peakDay?.date;
  if (d) loadDayDetails(d);
});

$('kpi-today-card').addEventListener('click', () => {
  const d = state.dashboard?.kpis?.today?.date;
  if (d) loadDayDetails(d);
});

applyStaticI18n();
syncPrefButtons();

(async () => {
  try {
    await app.connect();
    applyThemeContext(app.getHostContext());
    scheduleAutoRefresh();

    setTimeout(() => {
      if (!state.dashboard) {
        fetchDashboard(true);
      }
    }, 250);
  } catch (err) {
    console.error('Token Monitor MCP App connect failed:', err);
    $('subtitle').textContent = t('connectError');
  }
})();
