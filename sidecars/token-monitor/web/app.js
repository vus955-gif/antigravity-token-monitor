(() => {
  const POLL_MS = 1500;
  const USAGE_POLL_MS = 5000;
  const RING_CIRC = 2 * Math.PI * 38;
  const $ = (id) => document.getElementById(id);

  const I18N = {
    en: {
      tabSession: 'Session',
      tabUsage: 'Usage',
      live: 'LIVE',
      paused: 'PAUSED',
      loadingSession: 'Loading session…',
      switchBtn: 'Switch',
      subagent: 'Subagent',
      viewingOther: 'Viewing another session',
      backCurrent: 'Back to current',
      emptyTitle: 'No active telemetry for this session',
      emptySub: 'Send your first message in chat or pick a recent conversation below:',
      ringSub: 'used',
      ctxFill: 'Context window',
      cacheHit: 'Cache hit',
      modelSteps: 'Model steps',
      freshTokens: 'Fresh (in + out)',
      sessionTotal: 'Session total',
      subagentsTitle: 'Session subagents / swarm',
      trajectoryTitle: 'Context trajectory',
      withCache: 'With cache',
      freshOnly: 'Fresh',
      withSubs: 'With subagents',
      mainOnly: 'Main only',
      kpi7d: 'Last 7 days',
      kpiLife: 'Lifetime',
      kpiPeak: 'Peak day',
      kpiAvg: 'Daily average',
      kpiToday: 'Today',
      heatmap16w: 'Heatmap (16 wks)',
      less: 'less',
      more: 'more',
      modelsLife: 'Models (lifetime)',
      dows: ['Mon', '', 'Wed', '', 'Fri', '', ''],
      pickSession: 'Select a session…',
      noSessions: 'No recorded sessions',
      noBoundSession: 'No active conversation',
      sessionPrefix: 'Session',
      unknownModel: 'Unknown model',
      est: ' (est.)',
      autoCompaction: 'auto-compaction',
      toCompaction: 'Until compaction',
      aboveCompaction: 'Above threshold',
      considerCompact: 'consider /compact',
      lastStep: 'Last step',
      freshWord: 'fresh',
      sessionAvg: 'Session avg',
      compactions: 'Compactions',
      totalWord: 'total',
      noModelSteps: 'No model steps yet',
      stepWord: 'Step',
      loadingDay: 'Loading day…',
      noActivityDay: 'No activity on this day.',
      dayError: 'Could not load day details.',
      sessionsWord: 'sessions',
      stepsWord: 'steps',
      activeDays: 'active days',
      vsPrev7d: 'vs prev 7d',
      noData: 'No data',
      calShort: 'cal.',
      perDay: '/ d',
      noModels: 'No model data yet.',
      errSession: 'Failed to refresh session',
      errUsage: 'Failed to refresh stats',
      errList: 'Failed to load sessions',
      netErr: 'network error',
      totalLabel: 'Total',
      freshLabel: 'Fresh',
      cacheLabel: 'Cache',
    },
    pl: {
      tabSession: 'Sesja',
      tabUsage: 'Statystyki',
      live: 'LIVE',
      paused: 'PAUZA',
      loadingSession: 'Ładowanie sesji…',
      switchBtn: 'Zmień',
      subagent: 'Subagent',
      viewingOther: 'Podgląd innej sesji',
      backCurrent: 'Wróć do bieżącej',
      emptyTitle: 'Brak aktywnej telemetrii dla tej sesji',
      emptySub: 'Wyślij pierwszą wiadomość w czacie albo wybierz jedną z ostatnich rozmów:',
      ringSub: 'okna',
      ctxFill: 'Zapchanie kontekstu',
      cacheHit: 'Cache hit',
      modelSteps: 'Kroki modelu',
      freshTokens: 'Świeże (in + out)',
      sessionTotal: 'Łącznie w sesji',
      subagentsTitle: 'Subagenci / Swarm tej sesji',
      trajectoryTitle: 'Przebieg kontekstu',
      withCache: 'Z cache',
      freshOnly: 'Świeże',
      withSubs: 'Z subagentami',
      mainOnly: 'Główne',
      kpi7d: 'Ostatnie 7 dni',
      kpiLife: 'Life-time',
      kpiPeak: 'Najintensywniejszy dzień',
      kpiAvg: 'Średnia dzienna',
      kpiToday: 'Dziś',
      heatmap16w: 'Heatmapa (16 tyg.)',
      less: 'mniej',
      more: 'więcej',
      modelsLife: 'Modele (life-time)',
      dows: ['Pn', '', 'Śr', '', 'Pt', '', ''],
      pickSession: 'Wybierz sesję…',
      noSessions: 'Brak zapisanych sesji',
      noBoundSession: 'Brak podpiętej sesji',
      sessionPrefix: 'Sesja',
      unknownModel: 'Nieznany model',
      est: ' (szac.)',
      autoCompaction: 'auto-kompakcja',
      toCompaction: 'Do kompakcji',
      aboveCompaction: 'Powyżej progu',
      considerCompact: 'rozważ /compact',
      lastStep: 'Ostatni krok',
      freshWord: 'świeże',
      sessionAvg: 'Śr. sesji',
      compactions: 'Kompakcje',
      totalWord: 'łącznie',
      noModelSteps: 'Brak kroków modelu',
      stepWord: 'Krok',
      loadingDay: 'Ładowanie dnia…',
      noActivityDay: 'Brak aktywności tego dnia.',
      dayError: 'Nie udało się pobrać szczegółów dnia.',
      sessionsWord: 'sesji',
      stepsWord: 'kroków',
      activeDays: 'akt. dni',
      vsPrev7d: 'vs poprz. 7d',
      noData: 'Brak danych',
      calShort: 'kalend.',
      perDay: '/ d',
      noModels: 'Brak danych modeli.',
      errSession: 'Nie udało się odświeżyć sesji',
      errUsage: 'Nie udało się odświeżyć statystyk',
      errList: 'Nie udało się pobrać listy sesji',
      netErr: 'błąd sieci',
      totalLabel: 'Łącznie',
      freshLabel: 'Świeże',
      cacheLabel: 'Cache',
    },
  };

  const urlParams = new URLSearchParams(window.location?.search || '');
  const authToken = urlParams.get('token') || urlParams.get('_sidecar_token') || '';
  const hostConvId = window.sidecar?.conversationId || urlParams.get('conversationId') || '';
  const localTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const navLang = (typeof navigator !== 'undefined' && navigator.language || '').toLowerCase();
  const autoLang = navLang.startsWith('pl') ? 'pl' : 'en';

  const state = {
    tab: 'session',
    activeConvId: hostConvId,
    overridden: false,
    sessionEtag: '',
    usageEtag: '',
    prefs: { metric: 'total', scope: 'all', days: 365, lang: 'auto' },
    prefsLoaded: false,
    selectedDay: null,
    lastUsage: null,
    lastSession: null,
    pollTimer: null,
    sessionInFlight: 0,
    usageInFlight: 0,
    sessionReqSeq: 0,
    usageReqSeq: 0,
    dayReqSeq: 0,
  };

  function activeLang() {
    if (state.prefs.lang === 'pl' || state.prefs.lang === 'en') return state.prefs.lang;
    return autoLang;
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
    const langBtn = $('lang-btn');
    if (langBtn) langBtn.textContent = lang.toUpperCase();
    const dowCol = $('dow-col');
    if (dowCol) {
      const dows = I18N[lang].dows;
      dowCol.innerHTML = dows.map((d) => `<span>${d}</span>`).join('');
    }
    const liveLbl = $('live-label');
    if (liveLbl) liveLbl.textContent = document.hidden ? t('paused') : t('live');
  }

  function syncScheme() {
    try {
      const probe = document.createElement('span');
      if (!probe.style || typeof window.getComputedStyle !== 'function') return;
      probe.style.cssText = 'position:absolute;visibility:hidden;color:var(--background, #111318)';
      document.documentElement.appendChild?.(probe);
      const c = window.getComputedStyle(probe).color || '';
      probe.remove?.();
      const nums = (c.match(/[\d.]+/g) || []).map(Number);
      if (nums.length < 3) return;
      const scale = c.startsWith('color(') ? 1 : 255;
      const [r, g, b] = nums.slice(0, 3).map((v) => v / scale);
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      document.documentElement.setAttribute('data-theme', lum < 0.5 ? 'dark' : 'light');
    } catch {}
  }

  window.addEventListener?.('message', (event) => {
    if (event?.data?.type === 'theme-change') {
      const vars = event.data.payload?.cssVariables;
      if (vars && typeof vars === 'object') {
        for (const [k, v] of Object.entries(vars)) {
          document.documentElement.style?.setProperty?.(k, v);
        }
      }
      syncScheme();
    }
  });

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

  function fmtModelDisplay(model) {
    const name = model?.displayName || '';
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

  function zoneClass(pct) {
    if (pct >= 75) return 'zone-danger';
    if (pct >= 45) return 'zone-warn';
    return 'zone-ok';
  }

  function setError(msg) {
    const el = $('error-banner');
    if (!el) return;
    if (!msg) {
      el.classList.add('hidden');
      el.textContent = '';
    } else {
      el.classList.remove('hidden');
      el.textContent = msg;
    }
  }

  function withAuthToken(rawUrl) {
    if (!authToken) return rawUrl;
    if (rawUrl.includes('token=')) return rawUrl;
    const sep = rawUrl.includes('?') ? '&' : '?';
    return `${rawUrl}${sep}token=${encodeURIComponent(authToken)}`;
  }

  async function apiFetch(url, options = {}) {
    const target = withAuthToken(url);
    const headers = { ...(options.headers || {}) };
    if (authToken && !headers['X-Sidecar-Token']) {
      headers['X-Sidecar-Token'] = authToken;
    }
    if (options.body && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }
    const runner = window.sidecar?.fetch ? window.sidecar.fetch.bind(window.sidecar) : fetch;
    const res = await runner(target, { ...options, headers });
    if (res && res.ok === false) {
      throw new Error(`HTTP ${res.status}`);
    }
    return res;
  }

  function populatePicker(selectEl, sessions, selectedId) {
    if (!selectEl) return;
    if (document.activeElement && document.activeElement === selectEl) return;
    const sig = `${activeLang()}|` + sessions.map((s) => `${s.conversationId}:${s.currentContext}`).join('|') + `@${selectedId}`;
    if (selectEl.dataset?.sig === sig) return;
    if (selectEl.dataset) selectEl.dataset.sig = sig;
    selectEl.innerHTML = '';
    const ph = document.createElement('option');
    ph.value = '';
    ph.textContent = sessions.length ? t('pickSession') : t('noSessions');
    selectEl.appendChild(ph);
    for (const s of sessions) {
      const opt = document.createElement('option');
      opt.value = s.conversationId;
      const prefix = s.isSubagent ? '[Sub] ' : '';
      const label = s.title ? `${prefix}${s.title}` : `${prefix}${s.conversationId.slice(0, 8)}…`;
      opt.textContent = `${label} (${fmtTokens(s.currentContext)} · ${s.contextPct}%)`;
      if (s.conversationId === selectedId) opt.selected = true;
      selectEl.appendChild(opt);
    }
  }

  function renderTrajectory(trajectory, compactionThreshold) {
    const wrap = $('trajectory-wrap');
    const hoverEl = $('chart-hover');
    if (!trajectory || trajectory.length === 0) {
      wrap.innerHTML = `<div class="empty-sub" style="padding:40px 0;text-align:center;margin:0 auto;">${escHtml(t('noModelSteps'))}</div>`;
      hoverEl.textContent = '—';
      return;
    }

    const W = Math.max(260, Math.round(wrap.clientWidth || wrap.getBoundingClientRect?.().width || 340));
    const H = 128;
    const padL = 38;
    const padR = 12;
    const padT = 14;
    const padB = 18;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const peakVal = Math.max(...trajectory.map((pt) => pt.context), 1);
    const maxCtx = Math.max(compactionThreshold * 1.25, peakVal * 1.15, 80_000);

    const xOf = (i) =>
      trajectory.length === 1
        ? padL + plotW / 2
        : padL + (i / (trajectory.length - 1)) * plotW;
    const yOf = (val) => padT + plotH - Math.min(1, val / maxCtx) * plotH;

    const pts = trajectory.map((pt, i) => `${xOf(i).toFixed(1)},${yOf(pt.context).toFixed(1)}`);
    const linePath = `M ${pts.join(' L ')}`;
    const areaPath =
      trajectory.length > 1
        ? `${linePath} L ${xOf(trajectory.length - 1).toFixed(1)},${(padT + plotH).toFixed(1)} L ${xOf(0).toFixed(1)},${(padT + plotH).toFixed(1)} Z`
        : '';

    const compY = yOf(compactionThreshold);
    const showTopLabel = compY - padT >= 15;
    const last = trajectory[trajectory.length - 1];
    const lastX = xOf(trajectory.length - 1);
    const lastY = yOf(last.context);

    const checkpointsSvg = trajectory
      .map((pt, i) => {
        if (!pt.isCheckpoint) return '';
        const cx = xOf(i);
        const cy = yOf(pt.context);
        return `<line x1="${cx.toFixed(1)}" y1="${padT}" x2="${cx.toFixed(1)}" y2="${(padT + plotH).toFixed(1)}" stroke="var(--warn)" stroke-width="1" stroke-dasharray="2.5,2.5" opacity="0.7" />
          <polygon points="${cx.toFixed(1)},${(cy - 4).toFixed(1)} ${(cx + 4).toFixed(1)},${cy.toFixed(1)} ${cx.toFixed(1)},${(cy + 4).toFixed(1)} ${(cx - 4).toFixed(1)},${cy.toFixed(1)}" fill="var(--warn)" stroke="var(--tm-card)" stroke-width="1" />`;
      })
      .join('');

    const hitTargets = trajectory
      .map((pt, i) => {
        const cx = xOf(i).toFixed(1);
        const cy = yOf(pt.context).toFixed(1);
        return `<circle class="traj-pt" data-idx="${i}" cx="${cx}" cy="${cy}" r="7" fill="transparent" style="cursor:pointer" />`;
      })
      .join('');

    wrap.innerHTML = `
      <svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" aria-label="${escHtml(t('trajectoryTitle'))}">
        <defs>
          <linearGradient id="tmCtxGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="var(--ok)" stop-opacity="0.28" />
            <stop offset="100%" stop-color="var(--ok)" stop-opacity="0.01" />
          </linearGradient>
        </defs>
        <line x1="${padL}" y1="${(padT + plotH).toFixed(1)}" x2="${W - padR}" y2="${(padT + plotH).toFixed(1)}" stroke="var(--tm-border)" stroke-width="1" />
        <line x1="${padL}" y1="${compY.toFixed(1)}" x2="${W - padR}" y2="${compY.toFixed(1)}" stroke="var(--warn)" stroke-width="1" stroke-dasharray="3,3" opacity="0.6" />
        ${showTopLabel ? `<text x="${padL - 6}" y="${(padT + 3).toFixed(1)}" text-anchor="end" fill="var(--tm-fg-faint)" font-size="9.5" font-family="var(--tm-mono)">${fmtTokens(maxCtx)}</text>` : ''}
        <text x="${padL - 6}" y="${(compY + 3).toFixed(1)}" text-anchor="end" fill="var(--warn)" font-size="9.5" font-family="var(--tm-mono)">${fmtTokens(compactionThreshold)}</text>
        <text x="${padL - 6}" y="${(padT + plotH + 3).toFixed(1)}" text-anchor="end" fill="var(--tm-fg-faint)" font-size="9.5" font-family="var(--tm-mono)">0</text>
        ${areaPath ? `<path d="${areaPath}" fill="url(#tmCtxGrad)" />` : ''}
        <path d="${linePath}" fill="none" stroke="var(--ok)" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" />
        ${checkpointsSvg}
        <circle cx="${lastX.toFixed(1)}" cy="${lastY.toFixed(1)}" r="3.6" fill="var(--ok)" stroke="var(--tm-card)" stroke-width="1.5" />
        ${hitTargets}
      </svg>
    `;

    hoverEl.textContent = `${t('stepWord')} #${last.stepIndex}: ${fmtTokens(last.context)}`;
    wrap.querySelectorAll('.traj-pt').forEach((el) => {
      el.addEventListener('mouseenter', () => {
        const pt = trajectory[Number(el.dataset.idx)];
        if (!pt) return;
        const tag = pt.isCheckpoint ? ' · CHECKPOINT' : '';
        hoverEl.textContent = `#${pt.stepIndex}${tag}: ${fmtTokens(pt.context)} (out ${fmtTokens(pt.output)})`;
      });
      el.addEventListener('mouseleave', () => {
        hoverEl.textContent = `${t('stepWord')} #${last.stepIndex}: ${fmtTokens(last.context)}`;
      });
    });
  }

  function renderSession(data) {
    state.lastSession = data;
    setError('');
    if (data.recentSessions) {
      populatePicker($('session-picker'), data.recentSessions, state.activeConvId);
      populatePicker($('empty-picker'), data.recentSessions, state.activeConvId);
    }

    $('override-banner').classList.toggle('hidden', !state.overridden || !hostConvId);

    if (!data.found) {
      $('session-title').textContent = hostConvId
        ? `${t('sessionPrefix')} ${hostConvId.slice(0, 8)}…`
        : t('noBoundSession');
      $('model-badge').textContent = '—';
      $('subagent-tag').classList.add('hidden');
      $('empty-session').classList.remove('hidden');
      $('session-content').classList.add('hidden');
      return;
    }

    $('empty-session').classList.add('hidden');
    $('session-content').classList.remove('hidden');

    $('session-title').textContent = data.title || `${t('sessionPrefix')} ${data.conversationId.slice(0, 8)}…`;
    $('model-badge').textContent = fmtModelDisplay(data.model);
    $('subagent-tag').classList.toggle('hidden', !data.isSubagent);

    const limit = data.contextLimit || 1_000_000;
    const comp = data.compactionThreshold || 500_000;
    const pct = Math.min(100, Math.max(0, Number(data.contextPct) || 0));
    const zc = zoneClass(pct);

    $('ctx-current').textContent = fmtTokens(data.currentContext);
    $('ctx-limit').textContent = `/ ${fmtTokens(limit)}${data.model?.inferredLimit ? t('est') : ''}`;
    $('scale-max').textContent = fmtTokens(limit);

    const pctEl = $('ctx-pct-badge');
    pctEl.textContent = `${pct.toFixed(pct >= 10 ? 0 : 1)}%`;
    pctEl.className = `ring-pct ${zc}`;

    const ringEl = $('ring-fill');
    if (ringEl) {
      const offset = RING_CIRC * (1 - pct / 100);
      ringEl.style.strokeDashoffset = offset.toFixed(2);
      ringEl.setAttribute('class', `ring-fill ${zc}`);
    }

    const barEl = $('ctx-bar');
    barEl.style.width = `${Math.max(pct, data.currentContext > 0 ? 1.5 : 0)}%`;
    barEl.className = `meter-fill ${zc}`;

    const tickPct = Math.min(95, Math.max(5, (comp / limit) * 100));
    $('compaction-tick').style.left = `${tickPct}%`;
    $('compaction-label').textContent = `▲ ~${fmtTokens(comp)} ${t('autoCompaction')}`;

    const compPill = $('compaction-pill');
    const toComp = comp - data.currentContext;
    if (toComp > 0) {
      compPill.textContent = `${t('toCompaction')}: ~${fmtTokens(toComp)}`;
      compPill.className = `comp-pill ${pct >= 40 ? 'zone-warn' : 'zone-ok'}`;
    } else {
      compPill.textContent = `${t('aboveCompaction')} ~${fmtTokens(comp)} · ${t('considerCompact')}`;
      compPill.className = 'comp-pill zone-danger';
    }

    const lastStep = data.trajectory?.[data.trajectory.length - 1];
    if (lastStep) {
      $('latest-breakdown').textContent = `${t('lastStep')}: ${t('freshWord')} ${fmtTokens(lastStep.input)} + cache ${fmtTokens(lastStep.cacheRead)} · out ${fmtTokens(lastStep.output)}`;
    } else {
      $('latest-breakdown').textContent = `${t('lastStep')}: —`;
    }

    $('stat-cache-latest').textContent = `${data.cacheHitPctLatest}%`;
    $('stat-cache-session').textContent = `${t('sessionAvg')}: ${data.cacheHitPctSession}%`;
    $('stat-steps').textContent = String(data.stepCount);
    $('stat-checkpoints').textContent = `${t('compactions')}: ${data.checkpointCount}`;
    $('stat-fresh').textContent = fmtTokens(data.totals.fresh);
    $('stat-fresh-split').textContent = `in ${fmtTokens(data.totals.input)} · out ${fmtTokens(data.totals.output)}`;
    $('stat-total').textContent = fmtTokens(data.totals.total);
    $('stat-cache-total').textContent = `cache ${fmtTokens(data.totals.cacheRead)}`;

    const subCard = $('subagents-card');
    if (data.subagents && data.subagents.count > 0) {
      subCard.classList.remove('hidden');
      $('subagents-count').textContent = String(data.subagents.count);
      $('subagents-main').textContent = `+${fmtTokens(data.subagents.total)} ${t('totalWord')} · +${fmtTokens(data.subagents.fresh)} ${t('freshWord')}`;
    } else {
      subCard.classList.add('hidden');
    }

    renderTrajectory(data.trajectory, comp);
  }

  function syncPrefButtons() {
    document.querySelectorAll('.seg-btn').forEach((btn) => {
      const key = btn.dataset.pref;
      const val = btn.dataset.val;
      btn.classList.toggle('active', String(state.prefs[key]) === val);
    });
  }

  function showTooltip(ev, html) {
    const tip = $('tooltip');
    tip.innerHTML = html;
    tip.classList.remove('hidden');
    const pad = 12;
    const rect = tip.getBoundingClientRect();
    let x = ev.clientX + 10;
    let y = ev.clientY - rect.height - 10;
    if (x + rect.width > window.innerWidth - pad) x = window.innerWidth - rect.width - pad;
    if (y < pad) y = ev.clientY + 14;
    tip.style.left = `${Math.max(pad, x)}px`;
    tip.style.top = `${Math.max(pad, y)}px`;
  }

  function hideTooltip() {
    $('tooltip').classList.add('hidden');
  }

  async function selectDay(dateStr) {
    state.selectedDay = dateStr;
    const reqSeq = ++state.dayReqSeq;
    document.querySelectorAll('.hm-cell').forEach((el) => {
      el.classList.toggle('selected', el.dataset.date === dateStr);
    });
    const box = $('day-preview');
    box.classList.remove('hidden');
    box.innerHTML = `<div class="tile-sub">${escHtml(t('loadingDay'))}</div>`;
    try {
      const q = new URLSearchParams({
        date: dateStr,
        timeZone: localTz,
      });
      if (state.prefsLoaded) {
        q.set('metric', state.prefs.metric);
        q.set('scope', state.prefs.scope);
      }
      const res = await apiFetch(`/api/day?${q.toString()}`);
      const d = await res.json();
      if (reqSeq !== state.dayReqSeq) return;
      const topSessions = (d.sessions || []).slice(0, 6);
      const rowsHtml = topSessions.length
        ? topSessions
            .map(
              (s) => `<div class="day-session-row">
                <span class="day-session-title">${s.isSubagent ? '[Sub] ' : ''}${escHtml(s.title || s.conversationId.slice(0, 8))}</span>
                <span class="day-session-val">${fmtTokens(s.value)}</span>
              </div>`,
            )
            .join('')
        : `<div class="tile-sub">${escHtml(t('noActivityDay'))}</div>`;

      box.innerHTML = `
        <div class="day-preview-head">
          <span>${fmtDate(d.date)}</span>
          <span>${fmtTokens(d.totals.value)}</span>
        </div>
        <div class="tile-sub" style="margin-bottom:6px;">
          ${escHtml(t('freshLabel'))} ${fmtTokens(d.totals.fresh)} · ${escHtml(t('cacheLabel'))} ${fmtTokens(d.totals.cacheRead)} · Out ${fmtTokens(d.totals.output)} · ${d.totals.sessions} ${escHtml(t('sessionsWord'))}
        </div>
        ${rowsHtml}
      `;
    } catch {
      if (reqSeq !== state.dayReqSeq) return;
      box.innerHTML = `<div class="tile-sub">${escHtml(t('dayError'))}</div>`;
    }
  }

  function renderUsage(data) {
    state.lastUsage = data;
    setError('');
    if (data.prefs) {
      state.prefs = { ...state.prefs, ...data.prefs };
      state.prefsLoaded = true;
      syncPrefButtons();
      applyStaticI18n();
    }

    const { kpis, heatmap, models } = data;
    $('kpi-7d').textContent = fmtTokens(kpis.last7Days.value);
    const deltaHtml =
      kpis.last7Days.deltaPct === null
        ? `${kpis.last7Days.sessions} ${escHtml(t('sessionsWord'))}`
        : `<span class="${kpis.last7Days.deltaPct >= 0 ? 'delta-up' : 'delta-down'}">${kpis.last7Days.deltaPct >= 0 ? '+' : ''}${kpis.last7Days.deltaPct}%</span> ${escHtml(t('vsPrev7d'))}`;
    $('kpi-7d-sub').innerHTML = `${deltaHtml} · ${kpis.last7Days.steps} ${escHtml(t('stepsWord'))}`;

    $('kpi-life').textContent = fmtTokens(kpis.lifetime.value);
    $('kpi-life-sub').textContent = `${kpis.lifetime.activeDays} ${t('activeDays')} · ${kpis.lifetime.sessions} ${t('sessionsWord')}`;

    if (kpis.peakDay) {
      $('kpi-peak').textContent = fmtTokens(kpis.peakDay.value);
      $('kpi-peak-sub').textContent = `${fmtDate(kpis.peakDay.date)} · ${kpis.peakDay.sessions} ${t('sessionsWord')}`;
    } else {
      $('kpi-peak').textContent = '—';
      $('kpi-peak-sub').textContent = t('noData');
    }

    $('kpi-avg').textContent = fmtTokens(kpis.dailyAvg.perActiveDay);
    $('kpi-avg-sub').textContent = `${t('calShort')}: ${fmtTokens(kpis.dailyAvg.perCalendarDay)} ${t('perDay')}`;

    $('kpi-today').textContent = fmtTokens(kpis.today.value);
    $('kpi-today-sub').textContent = `${kpis.today.sessions} ${t('sessionsWord')} · ${t('freshWord')} ${fmtTokens(kpis.today.fresh)}`;

    const cells = (heatmap?.cells || []).slice(-112);
    const grid = $('mini-heatmap');
    grid.innerHTML = '';
    if (cells.length > 0) {
      const [y, m, d] = cells[0].date.split('-').map(Number);
      const firstDow = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
      for (let p = 0; p < firstDow; p++) {
        const pad = document.createElement('span');
        pad.className = 'hm-cell pad';
        grid.appendChild(pad);
      }
      for (const c of cells) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `hm-cell lv-${c.level}${state.selectedDay === c.date ? ' selected' : ''}`;
        btn.dataset.date = c.date;
        btn.setAttribute('aria-label', `${c.date}: ${fmtTokens(c.value)}`);
        const tipHtml = `<strong>${fmtDate(c.date)}</strong><br/>${escHtml(t('totalLabel'))}: <strong>${fmtTokens(c.total)}</strong><br/>${escHtml(t('freshLabel'))}: ${fmtTokens(c.fresh)} (out ${fmtTokens(c.output)})<br/>${escHtml(t('cacheLabel'))}: ${fmtTokens(c.cacheRead)} · ${c.sessions} ${escHtml(t('sessionsWord'))}`;
        btn.addEventListener('mouseenter', (ev) => showTooltip(ev, tipHtml));
        btn.addEventListener('mousemove', (ev) => showTooltip(ev, tipHtml));
        btn.addEventListener('mouseleave', hideTooltip);
        btn.addEventListener('click', () => selectDay(c.date));
        grid.appendChild(btn);
      }
      const scroller = $('mini-heatmap-scroll');
      scroller.scrollLeft = scroller.scrollWidth;
    }

    const modelsWrap = $('usage-models');
    if (!models || models.length === 0) {
      modelsWrap.innerHTML = `<div class="tile-sub">${escHtml(t('noModels'))}</div>`;
    } else {
      modelsWrap.innerHTML = models
        .slice(0, 6)
        .map(
          (m) => `<div class="model-row">
            <div class="model-row-top">
              <span>${escHtml(fmtModelDisplay(m))}</span>
              <span class="model-row-val">${fmtTokens(m.value)} (${m.sharePct}%)</span>
            </div>
            <div class="model-bar-track">
              <div class="model-bar-fill" style="width:${Math.max(2, m.sharePct)}%"></div>
            </div>
          </div>`,
        )
        .join('');
    }
  }

  async function pollOnce(force = false) {
    if (state.tab === 'session') {
      if (!force && state.sessionInFlight > 0) return;
      const reqSeq = ++state.sessionReqSeq;
      state.sessionInFlight += 1;
      try {
        const q = new URLSearchParams();
        if (state.activeConvId) q.set('conversationId', state.activeConvId);
        if (!force && state.sessionEtag) q.set('etag', state.sessionEtag);
        const res = await apiFetch(`/api/session?${q.toString()}`);
        const data = await res.json();
        if (reqSeq !== state.sessionReqSeq) return;
        if (!data.unchanged) {
          state.sessionEtag = data.etag || '';
          renderSession(data);
        }
      } catch (err) {
        if (reqSeq === state.sessionReqSeq) {
          setError(`${t('errSession')} (${err?.message || t('netErr')}).`);
        }
      } finally {
        state.sessionInFlight = Math.max(0, state.sessionInFlight - 1);
      }
      return;
    }

    if (!force && state.usageInFlight > 0) return;
    const reqSeq = ++state.usageReqSeq;
    state.usageInFlight += 1;
    try {
      const q = new URLSearchParams({
        days: String(Math.max(112, Number(state.prefs.days) || 112)),
        timeZone: localTz,
      });
      if (state.prefsLoaded) {
        q.set('metric', state.prefs.metric);
        q.set('scope', state.prefs.scope);
      }
      if (!force && state.usageEtag) q.set('etag', state.usageEtag);
      const res = await apiFetch(`/api/usage?${q.toString()}`);
      const data = await res.json();
      if (reqSeq !== state.usageReqSeq) return;
      if (!data.unchanged) {
        state.usageEtag = data.etag || '';
        renderUsage(data);
      }
    } catch (err) {
      if (reqSeq === state.usageReqSeq) {
        setError(`${t('errUsage')} (${err?.message || t('netErr')}).`);
      }
    } finally {
      state.usageInFlight = Math.max(0, state.usageInFlight - 1);
    }
  }

  function schedulePoll() {
    if (state.pollTimer) clearTimeout(state.pollTimer);
    if (document.hidden) {
      $('live-pill').classList.add('paused');
      $('live-label').textContent = t('paused');
      return;
    }
    $('live-pill').classList.remove('paused');
    $('live-label').textContent = t('live');
    const interval = state.tab === 'session' ? POLL_MS : USAGE_POLL_MS;
    state.pollTimer = setTimeout(async () => {
      await pollOnce(false);
      schedulePoll();
    }, interval);
  }

  document.querySelectorAll('.tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.tab = btn.dataset.tab;
      document.querySelectorAll('.tab').forEach((b) => {
        const active = b.dataset.tab === state.tab;
        b.classList.toggle('active', active);
        b.setAttribute('aria-selected', String(active));
      });
      $('view-session').classList.toggle('active', state.tab === 'session');
      $('view-usage').classList.toggle('active', state.tab === 'usage');
      pollOnce(true).then(schedulePoll);
    });
  });

  $('lang-btn')?.addEventListener('click', async () => {
    const nextLang = activeLang() === 'pl' ? 'en' : 'pl';
    state.prefs = { ...state.prefs, lang: nextLang };
    state.prefsLoaded = true;
    applyStaticI18n();
    if (state.lastSession) renderSession(state.lastSession);
    if (state.lastUsage) renderUsage(state.lastUsage);
    if (state.selectedDay) selectDay(state.selectedDay);
    try {
      await apiFetch('/api/prefs', {
        method: 'POST',
        body: JSON.stringify({ lang: nextLang }),
      });
    } catch {}
  });

  $('refresh-btn').addEventListener('click', () => {
    pollOnce(true);
    if (state.tab === 'usage' && state.selectedDay) {
      selectDay(state.selectedDay);
    }
  });

  $('picker-toggle').addEventListener('click', async () => {
    const wrap = $('session-picker-wrap');
    const opening = wrap.classList.contains('hidden');
    wrap.classList.toggle('hidden', !opening);
    if (opening) {
      try {
        const q = new URLSearchParams({ includeRecent: '1' });
        if (state.activeConvId) q.set('conversationId', state.activeConvId);
        const res = await apiFetch(`/api/session?${q.toString()}`);
        const data = await res.json();
        if (data.recentSessions) {
          populatePicker($('session-picker'), data.recentSessions, state.activeConvId);
        }
      } catch (err) {
        setError(`${t('errList')} (${err?.message || t('netErr')}).`);
      }
    }
  });

  function onPickSession(val) {
    if (!val) return;
    state.activeConvId = val;
    state.overridden = Boolean(hostConvId && val !== hostConvId);
    state.sessionEtag = '';
    $('session-picker-wrap').classList.add('hidden');
    pollOnce(true);
  }

  $('session-picker').addEventListener('change', (e) => onPickSession(e.target.value));
  $('empty-picker').addEventListener('change', (e) => onPickSession(e.target.value));
  $('reset-conv-btn').addEventListener('click', () => {
    state.activeConvId = hostConvId;
    state.overridden = false;
    state.sessionEtag = '';
    pollOnce(true);
  });

  $('kpi-peak-tile')?.addEventListener('click', () => {
    const d = state.lastUsage?.kpis?.peakDay?.date;
    if (d) selectDay(d);
  });
  $('kpi-today-tile')?.addEventListener('click', () => {
    const d = state.lastUsage?.kpis?.today?.date;
    if (d) selectDay(d);
  });

  document.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const key = btn.dataset.pref;
      const val = btn.dataset.val;
      const patch = { [key]: key === 'days' ? Number(val) : val };
      state.prefs = { ...state.prefs, ...patch };
      state.prefsLoaded = true;
      state.usageReqSeq += 1;
      syncPrefButtons();
      state.usageEtag = '';
      try {
        await apiFetch('/api/prefs', {
          method: 'POST',
          body: JSON.stringify(patch),
        });
      } catch (err) {
        console.error('Failed to persist prefs:', err);
      }
      await pollOnce(true);
      if (state.selectedDay) selectDay(state.selectedDay);
    });
  });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      pollOnce(false).then(schedulePoll);
    } else {
      schedulePoll();
    }
  });

  function rerenderTrajectoryIfVisible() {
    if (state.tab === 'session' && state.lastSession?.found) {
      renderTrajectory(state.lastSession.trajectory, state.lastSession.compactionThreshold || 500_000);
    }
  }

  window.addEventListener?.('resize', rerenderTrajectoryIfVisible);
  if (typeof ResizeObserver === 'function') {
    const trajEl = $('trajectory-wrap');
    if (trajEl) {
      let lastW = 0;
      const ro = new ResizeObserver((entries) => {
        const w = Math.round(entries[0]?.contentRect?.width || 0);
        if (w > 0 && w !== lastW) {
          lastW = w;
          rerenderTrajectoryIfVisible();
        }
      });
      ro.observe(trajEl);
    }
  }

  syncScheme();
  applyStaticI18n();
  syncPrefButtons();
  pollOnce(true).then(schedulePoll);
})();
