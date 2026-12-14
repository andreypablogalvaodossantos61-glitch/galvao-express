// ============================================================
// MotoCaixa SP — Lógica da Interface, PWA e Sincronização
// ============================================================

import {
  INCOME_CATEGORIES,
  EXPENSE_CATEGORIES,
  PAYMENT_METHODS,
  QUICK_AMOUNTS,
  isoDateOffset,
  todayISO,
  currentMonthKey,
  currentTimeBR,
  brl,
  loadState,
  saveState,
  buildDemoState,
  buildEmptyState,
  computeDayStats,
  computeMonthStats,
  computeStatsForTransactions,
  computeInstallmentStatus,
  getPendingReceivables,
  getCloudCredentials,
  saveCloudCredentials,
  clearCloudCredentials
} from './store.js';

import {
  setSyncCallbacks,
  initCloud,
  isCloudConnected,
  signInEmail,
  signUpEmail,
  signOutCloud,
  pullCloudState,
  subscribeRealtime,
  pushTransaction,
  deleteCloudTransaction,
  pushReceivable,
  deleteCloudReceivable,
  pushSettings,
  pushMaintenanceItem,
  flushSyncQueue
} from './sync.js';

let state = loadState();
let activeTab = 'hoje';
let txFilter = 'all';
let summaryPeriod = 'week';
let summaryOffset = 0;
let reportTxFilter = 'all';
let reportShowAllTx = false;
let selectedCategory = '99 Moto';
let selectedMethod = 'Pix';
let selectedMaintMethod = 'Pix';
let deferredInstallPrompt = null;
let cloudState = { configured: false, user: null, status: 'local', detail: 'Local' };

// ---------- Helpers ----------
function escapeHtml(str) {
  return String(str || '').replace(/[&<>"']/g, (s) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[s]));
}

function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => el.classList.add('hidden'), 2800);
}

function formatDateShort(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}`;
}

// ---------- Cloud Operation Helper (Offline-First Queue) ----------
async function syncOp(kind, payload) {
  if (!isCloudConnected()) {
    if (cloudState.configured && cloudState.user) {
      state.pendingSyncOps.push({ kind, payload });
      saveState(state);
      updateSyncBadge();
    }
    return;
  }
  try {
    if (kind === 'tx_upsert') await pushTransaction(payload);
    else if (kind === 'tx_delete') await deleteCloudTransaction(payload);
    else if (kind === 'rec_upsert') await pushReceivable(payload);
    else if (kind === 'rec_delete') await deleteCloudReceivable(payload);
    else if (kind === 'settings') await pushSettings(payload);
    else if (kind === 'maint') await pushMaintenanceItem(payload);
  } catch (err) {
    console.warn('Operação enfileirada para sincronizar depois:', err);
    state.pendingSyncOps.push({ kind, payload });
    saveState(state);
    updateSyncBadge();
  }
}

function updateSyncBadge() {
  const pill = document.getElementById('sync-status-btn');
  const txt = document.getElementById('sync-status-text');
  pill.classList.remove('online', 'pending');

  if (isCloudConnected()) {
    if (state.pendingSyncOps.length > 0) {
      pill.classList.add('pending');
      txt.textContent = `Pendente (${state.pendingSyncOps.length})`;
    } else {
      pill.classList.add('online');
      txt.textContent = 'Nuvem Online';
    }
  } else if (cloudState.configured) {
    pill.classList.add('pending');
    txt.textContent = 'Entrar Nuvem';
  } else {
    txt.textContent = 'Só no aparelho';
  }
}

// ---------- Theme (Dia / Noite) ----------
function initTheme() {
  const saved = localStorage.getItem('motocaixa_theme') || 'light';
  applyTheme(saved);
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem('motocaixa_theme', theme);
  const btn = document.getElementById('btn-theme');
  btn.textContent = theme === 'dark' ? '☀️ Dia' : '🌙 Noite';
}

// ---------- Render Header ----------
function renderHeader() {
  const name = state.settings.driverName?.trim() || 'MotoCaixa SP';
  document.getElementById('brand-title').textContent = name;
  const now = new Date();
  const formatted = now.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'short' });
  const cap = formatted.charAt(0).toUpperCase() + formatted.slice(1);
  document.getElementById('header-date').textContent = `${cap} • 99 Moto & Particulares SP`;
}

// ---------- Render Tab: HOJE ----------
function renderHoje() {
  const st = computeDayStats(state, todayISO());
  const netEl = document.getElementById('kpi-net');
  netEl.textContent = brl(st.net);
  netEl.classList.toggle('c-red', st.net < 0);

  document.getElementById('kpi-in').textContent = brl(st.grossIn);
  document.getElementById('kpi-out').textContent = brl(st.totalOut);
  document.getElementById('kpi-installment').textContent = brl(st.installmentSaved);
  document.getElementById('kpi-reserve').textContent = brl(st.reserve);
  document.getElementById('kpi-reserve-label').textContent = `Reserva (${state.settings.reservePct}%)`;

  // Pix & Dinheiro em primeiro
  document.getElementById('pay-pix').textContent = brl(st.byMethod['Pix']);
  document.getElementById('pay-cash').textContent = brl(st.byMethod['Dinheiro']);
  document.getElementById('pay-99').textContent = brl(st.byMethod['App 99']);

  // Cofrinho da Parcela da Moto (Mês)
  const inst = computeInstallmentStatus(state, currentMonthKey());
  const instCard = document.getElementById('installment-card');
  instCard.classList.toggle('hidden', inst.monthly <= 0);
  if (inst.monthly > 0) {
    document.getElementById('inst-sub').textContent = `Vence dia ${inst.dueDay} • ${brl(inst.dailyShare)} por dia (${inst.workDaysMonth} dias/mês)`;
    const badge = document.getElementById('inst-badge');
    badge.textContent = inst.isPaid ? 'PAGA ✓' : `${inst.pct}%`;
    badge.className = `badge num ${inst.isPaid ? 'in' : 'pending'}`;
    document.getElementById('inst-saved-text').textContent = `Separado: ${brl(inst.savedSoFar)} de ${brl(inst.monthly)}`;
    document.getElementById('inst-left-text').textContent = inst.isPaid
      ? 'Parcela quitada!'
      : inst.remaining <= 0
      ? 'Valor completo!'
      : `Faltam ${brl(inst.remaining)}`;
    const instBar = document.getElementById('inst-bar');
    instBar.style.width = `${inst.pct}%`;
    instBar.style.background = inst.isPaid || inst.remaining <= 0 ? 'var(--green)' : 'var(--blue)';
    document.getElementById('inst-days-info').textContent = `${inst.workedDays} ${inst.workedDays === 1 ? 'dia trabalhado' : 'dias trabalhados'} no mês`;
    document.getElementById('btn-toggle-inst-paid').textContent = inst.isPaid ? '↺ Desmarcar paga' : '✓ Marcar parcela paga';
  }

  // Goal bar
  const goal = Math.max(1, Number(state.settings.dailyGoal) || 150);
  const pct = Math.max(0, Math.min(100, Math.round((st.net / goal) * 100)));
  document.getElementById('goal-pill').textContent = `Meta: ${brl(goal)}`;
  document.getElementById('goal-pct').textContent = `${pct}%`;
  const bar = document.getElementById('goal-bar');
  bar.style.width = `${pct}%`;
  if (st.net >= goal) {
    bar.style.background = 'var(--green)';
    document.getElementById('goal-status').textContent = `Meta batida! +${brl(st.net - goal)} acima do objetivo`;
  } else {
    bar.style.background = 'var(--accent)';
    document.getElementById('goal-status').textContent = `Faltam ${brl(Math.max(0, goal - st.net))} de lucro livre para a meta`;
  }

  // Pending receivables banner on Hoje
  const pending = getPendingReceivables(state);
  const totalPend = pending.reduce((acc, r) => acc + Number(r.amount || 0), 0);
  const banner = document.getElementById('hoje-pending-banner');
  banner.classList.toggle('hidden', pending.length === 0);
  if (pending.length > 0) {
    document.getElementById('hoje-pending-text').textContent =
      `${brl(totalPend)} (${pending.length} ${pending.length === 1 ? 'cliente' : 'clientes'})`;
  }

  // Transaction list
  const listEl = document.getElementById('tx-list');
  const filtered = st.items
    .filter((t) => (txFilter === 'all' ? true : t.type === txFilter))
    .slice()
    .reverse();

  if (filtered.length === 0) {
    listEl.innerHTML = `
      <div class="empty-state">
        Nenhum lançamento hoje ainda.<br />
        Toque em <strong>＋ Lançar Ganho</strong> ou <strong>－ Lançar Gasto</strong> lá em cima.
      </div>`;
    return;
  }

  listEl.innerHTML = filtered
    .map((t) => {
      const isIn = t.type === 'in';
      const sign = isIn ? '+' : '-';
      const noteText = t.note ? escapeHtml(t.note) : escapeHtml(t.category);
      return `
        <div class="tx-row">
          <div class="tx-main">
            <div class="tx-meta">
              <span class="badge ${isIn ? 'in' : 'out'}">${escapeHtml(t.category)}</span>
              <span class="c-muted" style="font-size:12px;">${escapeHtml(t.method)} • ${escapeHtml(t.time || '')}</span>
            </div>
            <p class="tx-note">${noteText}</p>
          </div>
          <div class="tx-right">
            <span class="tx-amount num ${isIn ? 'c-green' : 'c-red'}">${sign} ${brl(t.amount)}</span>
            <button type="button" class="del-btn" data-del-tx="${t.id}" title="Apagar lançamento">✕</button>
          </div>
        </div>`;
    })
    .join('');

  listEl.querySelectorAll('[data-del-tx]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-del-tx');
      state.transactions = state.transactions.filter((x) => x.id !== id);
      saveState(state);
      renderAll();
      showToast('Lançamento removido');
      await syncOp('tx_delete', id);
    });
  });
}

// ---------- Render Tab: A RECEBER ----------
function renderReceber() {
  const pending = state.receivables.filter((r) => r.status === 'pending');
  const paid = state.receivables.filter((r) => r.status === 'paid').slice(0, 12);

  const badge = document.getElementById('badge-receber');
  badge.textContent = String(pending.length);
  badge.classList.toggle('hidden', pending.length === 0);

  const totalPending = pending.reduce((acc, r) => acc + Number(r.amount || 0), 0);
  document.getElementById('rec-total-pending').textContent = brl(totalPending);

  const pendEl = document.getElementById('rec-pending-list');
  if (pending.length === 0) {
    pendEl.innerHTML = `<div class="empty-state">Nenhum cliente pendente! Tudo certinho por aqui.</div>`;
  } else {
    pendEl.innerHTML = pending
      .map((r) => {
        const dueLabel = r.dueDate ? ` • Previsto: ${formatDateShort(r.dueDate)}` : '';
        return `
          <div class="rec-card">
            <div style="min-width:0; flex:1;">
              <div class="tx-meta">
                <span class="badge pending">${escapeHtml(r.category || 'Particular SP')}</span>
                <span class="c-muted" style="font-size:12px;">Feito em ${formatDateShort(r.workDate)}${dueLabel}</span>
              </div>
              <div style="font-size:15px; font-weight:800; margin-top:4px;">${escapeHtml(r.clientName)}</div>
              ${r.note ? `<div class="c-muted" style="font-size:13px; margin-top:2px;">${escapeHtml(r.note)}</div>` : ''}
            </div>
            <div style="display:flex; flex-direction:column; align-items:flex-end; gap:8px;">
              <strong class="num c-blue" style="font-size:18px;">${brl(r.amount)}</strong>
              <div class="rec-actions">
                <button type="button" class="btn-receive" data-pay-id="${r.id}" data-pay-method="Pix">✓ Recebi Pix</button>
                <button type="button" class="btn-receive" data-pay-id="${r.id}" data-pay-method="Dinheiro">✓ Dinheiro</button>
                <button type="button" class="del-btn" data-del-rec="${r.id}" title="Excluir">✕</button>
              </div>
            </div>
          </div>`;
      })
      .join('');
  }

  pendEl.querySelectorAll('[data-pay-id]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-pay-id');
      const method = btn.getAttribute('data-pay-method');
      const rec = state.receivables.find((x) => x.id === id);
      if (!rec) return;

      rec.status = 'paid';
      rec.paidMethod = method;
      rec.paidAt = new Date().toISOString();

      const tx = {
        id: 'tx_' + Date.now(),
        date: todayISO(),
        time: currentTimeBR(),
        type: 'in',
        amount: Number(rec.amount),
        category: rec.category || 'Particular SP',
        method,
        note: `Recebido: ${rec.clientName}${rec.note ? ' — ' + rec.note : ''}`
      };
      state.transactions.push(tx);
      saveState(state);
      renderAll();
      showToast(`${brl(rec.amount)} de ${rec.clientName} lançado no ${method}!`);

      await syncOp('rec_upsert', rec);
      await syncOp('tx_upsert', tx);
    });
  });

  pendEl.querySelectorAll('[data-del-rec]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-del-rec');
      state.receivables = state.receivables.filter((x) => x.id !== id);
      saveState(state);
      renderAll();
      showToast('Registro removido');
      await syncOp('rec_delete', id);
    });
  });

  const paidEl = document.getElementById('rec-paid-list');
  if (paid.length === 0) {
    paidEl.innerHTML = `<div class="empty-state" style="padding:16px;">Ainda não há recebimentos quitados.</div>`;
  } else {
    paidEl.innerHTML = paid
      .map(
        (r) => `
        <div class="tx-row">
          <div class="tx-main">
            <div class="tx-meta">
              <span class="badge in">Pago • ${escapeHtml(r.paidMethod || 'Pix')}</span>
              <span class="c-muted" style="font-size:12px;">${formatDateShort(r.workDate)}</span>
            </div>
            <p class="tx-note">${escapeHtml(r.clientName)}${r.note ? ' — ' + escapeHtml(r.note) : ''}</p>
          </div>
          <span class="tx-amount num c-green">${brl(r.amount)}</span>
        </div>`
      )
      .join('');
  }
}

// ---------- Render Tab: RESUMO (Relatório Elaborado) ----------
const MONTH_NAMES_SHORT = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
const MONTH_NAMES_FULL = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
];

function toLocalISO(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatCompactVal(val) {
  if (!val || val <= 0) return '-';
  if (val >= 1000) {
    const k = (val / 1000).toFixed(1).replace('.', ',').replace(',0', '');
    return `${k}k`;
  }
  return String(Math.round(val));
}

function formatBRDate(iso) {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

function getMondayOfDate(d) {
  const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12, 0, 0);
  const day = copy.getDay(); // 0=Dom, 1=Seg...
  const diff = day === 0 ? -6 : 1 - day;
  copy.setDate(copy.getDate() + diff);
  return copy;
}

function buildReportContext(period, offset) {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0);
  const todayStr = toLocalISO(today);

  if (period === 'day') {
    const target = new Date(today);
    target.setDate(target.getDate() + offset);
    const targetStr = toLocalISO(target);

    const prev = new Date(target);
    prev.setDate(prev.getDate() - 1);
    const prevStr = toLocalISO(prev);

    const items = state.transactions.filter((t) => t.date === targetStr);
    const prevItems = state.transactions.filter((t) => t.date === prevStr);

    let label = target.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'short' });
    label = label.charAt(0).toUpperCase() + label.slice(1);
    if (offset === 0) label = 'Hoje';
    else if (offset === -1) label = 'Ontem';

    const shifts = [
      { label: 'Madrug.', sub: '00–06h', min: 0, max: 5, grossIn: 0, totalOut: 0 },
      { label: 'Manhã', sub: '06–12h', min: 6, max: 11, grossIn: 0, totalOut: 0 },
      { label: 'Tarde', sub: '12–18h', min: 12, max: 17, grossIn: 0, totalOut: 0 },
      { label: 'Noite', sub: '18–24h', min: 18, max: 23, grossIn: 0, totalOut: 0 }
    ];
    const curHour = now.getHours();
    for (const t of items) {
      const hr = parseInt((t.time || '12:00').split(':')[0], 10);
      const safeHr = Number.isFinite(hr) ? Math.max(0, Math.min(23, hr)) : 12;
      const bucket = shifts.find((s) => safeHr >= s.min && safeHr <= s.max) || shifts[1];
      if (t.type === 'in') bucket.grossIn += Number(t.amount) || 0;
      else bucket.totalOut += Number(t.amount) || 0;
    }
    const buckets = shifts.map((s) => ({
      label: s.label,
      sub: s.sub,
      isHighlight: offset === 0 && curHour >= s.min && curHour <= s.max,
      grossIn: s.grossIn,
      totalOut: s.totalOut
    }));

    const bestShift = [...buckets].sort((a, b) => b.grossIn - a.grossIn)[0];
    const bestValue = bestShift && bestShift.grossIn > 0 ? `${bestShift.label} (${brl(bestShift.grossIn)})` : '—';

    return {
      period,
      label,
      rangeText: formatBRDate(targetStr),
      compareLabel: 'vs. dia anterior',
      chartTitle: 'Ganhos x Gastos por Turno',
      chartSub: 'Distribuição ao longo do dia',
      bestTitle: 'Melhor Turno',
      bestValue,
      items,
      prevItems,
      buckets
    };
  }

  if (period === 'week') {
    const start = getMondayOfDate(today);
    start.setDate(start.getDate() + offset * 7);
    const end = new Date(start);
    end.setDate(end.getDate() + 6);

    const prevStart = new Date(start);
    prevStart.setDate(prevStart.getDate() - 7);
    const prevEnd = new Date(start);
    prevEnd.setDate(prevEnd.getDate() - 1);

    const startStr = toLocalISO(start);
    const endStr = toLocalISO(end);
    const prevStartStr = toLocalISO(prevStart);
    const prevEndStr = toLocalISO(prevEnd);

    const items = state.transactions.filter((t) => t.date >= startStr && t.date <= endStr);
    const prevItems = state.transactions.filter((t) => t.date >= prevStartStr && t.date <= prevEndStr);

    let label = `Semana de ${formatDateShort(startStr)}`;
    if (offset === 0) label = 'Semana Atual';
    else if (offset === -1) label = 'Semana Passada';

    const buckets = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      const iso = toLocalISO(d);
      const dayItems = items.filter((t) => t.date === iso);
      const st = computeStatsForTransactions(dayItems, state.settings);
      const wd = d.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '');
      buckets.push({
        label: iso === todayStr ? 'Hoje' : wd,
        sub: `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`,
        isHighlight: iso === todayStr,
        grossIn: st.grossIn,
        totalOut: st.totalOut
      });
    }

    const bestDay = [...buckets].sort((a, b) => b.grossIn - a.grossIn)[0];
    const bestValue = bestDay && bestDay.grossIn > 0 ? `${bestDay.label} (${brl(bestDay.grossIn)})` : '—';

    return {
      period,
      label,
      rangeText: `${formatDateShort(startStr)} a ${formatBRDate(endStr)}`,
      compareLabel: 'vs. semana anterior',
      chartTitle: 'Semana (Ganhos x Gastos)',
      chartSub: 'Segunda a Domingo',
      bestTitle: 'Melhor Dia',
      bestValue,
      items,
      prevItems,
      buckets
    };
  }

  if (period === 'month') {
    const target = new Date(today.getFullYear(), today.getMonth() + offset, 1, 12, 0, 0);
    const year = target.getFullYear();
    const month = target.getMonth();
    const yyyyMm = `${year}-${String(month + 1).padStart(2, '0')}`;
    const lastDay = new Date(year, month + 1, 0).getDate();

    const prevDate = new Date(year, month - 1, 1, 12, 0, 0);
    const prevYyyyMm = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;

    const items = state.transactions.filter((t) => (t.date || '').startsWith(yyyyMm));
    const prevItems = state.transactions.filter((t) => (t.date || '').startsWith(prevYyyyMm));

    const ranges = [
      [1, 7],
      [8, 14],
      [15, 21],
      [22, 28]
    ];
    if (lastDay > 28) ranges.push([29, lastDay]);

    const isCurrentMonth = year === today.getFullYear() && month === today.getMonth();
    const curDayNum = today.getDate();

    const buckets = ranges.map(([d1, d2], idx) => {
      const from = `${yyyyMm}-${String(d1).padStart(2, '0')}`;
      const to = `${yyyyMm}-${String(d2).padStart(2, '0')}`;
      const subItems = items.filter((t) => t.date >= from && t.date <= to);
      const st = computeStatsForTransactions(subItems, state.settings);
      return {
        label: `Sem ${idx + 1}`,
        sub: `${d1}–${d2}`,
        isHighlight: isCurrentMonth && curDayNum >= d1 && curDayNum <= d2,
        grossIn: st.grossIn,
        totalOut: st.totalOut
      };
    });

    // Best single day in month
    const byDay = {};
    for (const t of items) {
      if (t.type === 'in' && t.date) {
        byDay[t.date] = (byDay[t.date] || 0) + (Number(t.amount) || 0);
      }
    }
    const bestDayEntry = Object.entries(byDay).sort((a, b) => b[1] - a[1])[0];
    const bestValue = bestDayEntry ? `${formatDateShort(bestDayEntry[0])} (${brl(bestDayEntry[1])})` : '—';

    return {
      period,
      label: `${MONTH_NAMES_FULL[month]} de ${year}`,
      rangeText: `01/${String(month + 1).padStart(2, '0')} a ${String(lastDay).padStart(2, '0')}/${String(month + 1).padStart(2, '0')}/${year}`,
      compareLabel: 'vs. mês anterior',
      chartTitle: 'Semanas do Mês (Ganhos x Gastos)',
      chartSub: `Evolução semanal de ${MONTH_NAMES_FULL[month]}`,
      bestTitle: 'Melhor Dia',
      bestValue,
      items,
      prevItems,
      buckets
    };
  }

  // Year
  const year = today.getFullYear() + offset;
  const yyyy = String(year);
  const prevYyyy = String(year - 1);

  const items = state.transactions.filter((t) => (t.date || '').startsWith(yyyy));
  const prevItems = state.transactions.filter((t) => (t.date || '').startsWith(prevYyyy));

  const buckets = MONTH_NAMES_SHORT.map((name, idx) => {
    const key = `${yyyy}-${String(idx + 1).padStart(2, '0')}`;
    const subItems = items.filter((t) => (t.date || '').startsWith(key));
    const st = computeStatsForTransactions(subItems, state.settings);
    return {
      label: name,
      sub: '',
      isHighlight: year === today.getFullYear() && idx === today.getMonth(),
      grossIn: st.grossIn,
      totalOut: st.totalOut
    };
  });

  const bestMonth = [...buckets].sort((a, b) => b.grossIn - a.grossIn)[0];
  const bestValue = bestMonth && bestMonth.grossIn > 0 ? `${bestMonth.label} (${brl(bestMonth.grossIn)})` : '—';

  return {
    period,
    label: `Ano de ${year}`,
    rangeText: `Jan a Dez de ${year}`,
    compareLabel: 'vs. ano anterior',
    chartTitle: `Meses de ${year} (Ganhos x Gastos)`,
    chartSub: 'Deslize na horizontal para ver todos os meses',
    bestTitle: 'Melhor Mês',
    bestValue,
    items,
    prevItems,
    buckets
  };
}

function renderBreakdownBars(containerEl, mapObj, totalVal, barColor, emptyText) {
  const entries = Object.entries(mapObj || {}).sort((a, b) => b[1] - a[1]);
  if (entries.length === 0) {
    containerEl.innerHTML = `<div class="empty-state" style="padding:18px;">${emptyText}</div>`;
    return;
  }
  containerEl.innerHTML = entries
    .map(([cat, val]) => {
      const pct = totalVal > 0 ? Math.round((val / totalVal) * 100) : 0;
      return `
        <div class="cat-row">
          <div class="cat-head">
            <strong>${escapeHtml(cat)}</strong>
            <span class="num">${brl(val)} <span class="c-muted">(${pct}%)</span></span>
          </div>
          <div class="progress-track" style="height:8px;">
            <div class="progress-fill" style="width:${pct}%; background:${barColor};"></div>
          </div>
        </div>`;
    })
    .join('');
}

function renderResumo() {
  const ctx = buildReportContext(summaryPeriod, summaryOffset);
  const stats = computeStatsForTransactions(ctx.items, state.settings);
  const prevStats = computeStatsForTransactions(ctx.prevItems, state.settings);

  // Header & Period Nav
  document.getElementById('report-period-label').textContent = ctx.label;
  document.getElementById('report-period-range').textContent = ctx.rangeText;
  document.getElementById('btn-period-next').disabled = summaryOffset >= 0;
  document.getElementById('btn-period-current').classList.toggle('hidden', summaryOffset === 0);

  // Delta comparison (based on grossIn, or net if both have data)
  const deltaEl = document.getElementById('sum-delta');
  if (prevStats.grossIn <= 0 && stats.grossIn <= 0) {
    deltaEl.textContent = 'Sem movimento';
    deltaEl.className = 'delta-badge flat';
  } else if (prevStats.grossIn <= 0 && stats.grossIn > 0) {
    deltaEl.textContent = `Novo ${ctx.compareLabel}`;
    deltaEl.className = 'delta-badge up';
  } else {
    const diffPct = Math.round(((stats.grossIn - prevStats.grossIn) / prevStats.grossIn) * 100);
    if (diffPct > 0) {
      deltaEl.textContent = `▲ +${diffPct}% ${ctx.compareLabel}`;
      deltaEl.className = 'delta-badge up';
    } else if (diffPct < 0) {
      deltaEl.textContent = `▼ ${diffPct}% ${ctx.compareLabel}`;
      deltaEl.className = 'delta-badge down';
    } else {
      deltaEl.textContent = `0% ${ctx.compareLabel}`;
      deltaEl.className = 'delta-badge flat';
    }
  }

  // Highlights
  const marginPct = stats.grossIn > 0 ? Math.round((stats.net / stats.grossIn) * 100) : 0;
  const marginEl = document.getElementById('sum-margin');
  marginEl.textContent = `${marginPct}%`;
  marginEl.className = `num ${marginPct < 0 ? 'c-red' : marginPct > 0 ? 'c-green' : ''}`;

  const inCount = ctx.items.filter((t) => t.type === 'in').length;
  const daysLabelEl = document.getElementById('sum-days-label');
  const daysValEl = document.getElementById('sum-days');
  if (summaryPeriod === 'day') {
    daysLabelEl.textContent = 'Lançamentos';
    daysValEl.textContent = `${ctx.items.length} (${inCount} ganho${inCount === 1 ? '' : 's'})`;
  } else {
    daysLabelEl.textContent = 'Dias Trabalhados';
    daysValEl.textContent = `${stats.workedDays} dia${stats.workedDays === 1 ? '' : 's'} • ${ctx.items.length} reg.`;
  }

  document.getElementById('sum-best-label').textContent = ctx.bestTitle;
  document.getElementById('sum-best').textContent = ctx.bestValue;

  // Main KPI tiles
  document.getElementById('sum-in').textContent = brl(stats.grossIn);
  document.getElementById('sum-out').textContent = brl(stats.totalOut);
  const netEl = document.getElementById('sum-net');
  netEl.textContent = brl(stats.net);
  netEl.classList.toggle('c-red', stats.net < 0);
  netEl.classList.toggle('c-green', stats.net > 0);
  document.getElementById('sum-installment').textContent = brl(stats.installmentSaved);
  document.getElementById('sum-reserve').textContent = brl(stats.reserve);

  const avgLabelEl = document.getElementById('sum-avg-label');
  const avgValEl = document.getElementById('sum-avg');
  if (summaryPeriod === 'day') {
    avgLabelEl.textContent = 'Ticket médio (ganho)';
    avgValEl.textContent = inCount > 0 ? brl(stats.grossIn / inCount) : brl(0);
  } else {
    avgLabelEl.textContent = 'Média livre / dia';
    avgValEl.textContent = stats.workedDays > 0 ? brl(stats.net / stats.workedDays) : brl(0);
  }

  // Dynamic bar chart
  document.getElementById('report-chart-title').textContent = ctx.chartTitle;
  document.getElementById('report-chart-sub').textContent = ctx.chartSub;

  const chartEl = document.getElementById('week-chart');
  chartEl.style.setProperty('--cols', String(ctx.buckets.length));
  const maxVal = Math.max(50, ...ctx.buckets.map((b) => Math.max(b.grossIn, b.totalOut)));
  chartEl.innerHTML = ctx.buckets
    .map((b) => {
      const hIn = b.grossIn > 0 ? Math.max(6, Math.round((b.grossIn / maxVal) * 100)) : 3;
      const hOut = b.totalOut > 0 ? Math.max(6, Math.round((b.totalOut / maxVal) * 100)) : 3;
      return `
        <div class="bar-col">
          <div class="bar-top-val num">${formatCompactVal(b.grossIn)}</div>
          <div class="bar-pair">
            <div class="bar in ${b.grossIn <= 0 ? 'empty' : ''}" style="height:${hIn}%" title="${escapeHtml(b.label)} — Ganhos: ${brl(b.grossIn)}"></div>
            <div class="bar out ${b.totalOut <= 0 ? 'empty' : ''}" style="height:${hOut}%" title="${escapeHtml(b.label)} — Gastos: ${brl(b.totalOut)}"></div>
          </div>
          <div class="bar-day ${b.isHighlight ? 'today' : ''}">${escapeHtml(b.label)}</div>
          ${b.sub ? `<div class="bar-sub">${escapeHtml(b.sub)}</div>` : ''}
        </div>`;
    })
    .join('');

  // Income & Expense Breakdowns
  document.getElementById('income-cat-total').textContent = brl(stats.grossIn);
  document.getElementById('expense-cat-total').textContent = brl(stats.totalOut);
  renderBreakdownBars(
    document.getElementById('income-breakdown'),
    stats.inByCategory,
    stats.grossIn,
    'var(--green)',
    'Nenhum ganho registrado neste período.'
  );
  renderBreakdownBars(
    document.getElementById('expense-breakdown'),
    stats.outByCategory,
    stats.totalOut,
    'var(--red)',
    'Nenhum gasto registrado neste período.'
  );

  // Payment Methods
  const pix = stats.byMethod['Pix'] || 0;
  const cash = stats.byMethod['Dinheiro'] || 0;
  const app99 = stats.byMethod['App 99'] || 0;
  const pctOf = (v) => (stats.grossIn > 0 ? `(${Math.round((v / stats.grossIn) * 100)}%)` : '');
  document.getElementById('sum-pix').textContent = brl(pix);
  document.getElementById('sum-cash').textContent = brl(cash);
  document.getElementById('sum-99').textContent = brl(app99);
  document.getElementById('sum-pix-pct').textContent = pctOf(pix);
  document.getElementById('sum-cash-pct').textContent = pctOf(cash);
  document.getElementById('sum-99-pct').textContent = pctOf(app99);

  // Period Transactions Statement
  const filteredTx = ctx.items
    .filter((t) => (reportTxFilter === 'all' ? true : t.type === reportTxFilter))
    .slice()
    .sort((a, b) => (b.date + ' ' + (b.time || '')).localeCompare(a.date + ' ' + (a.time || '')));

  document.getElementById('report-tx-count').textContent =
    `${filteredTx.length} lançamento${filteredTx.length === 1 ? '' : 's'} neste período`;

  const listEl = document.getElementById('report-tx-list');
  const moreWrap = document.getElementById('report-tx-more-wrap');

  if (filteredTx.length === 0) {
    listEl.innerHTML = `<div class="empty-state">Nenhum lançamento encontrado para este filtro.</div>`;
    moreWrap.classList.add('hidden');
  } else {
    const limit = reportShowAllTx ? filteredTx.length : 15;
    const visible = filteredTx.slice(0, limit);
    listEl.innerHTML = visible
      .map(
        (t) => `
        <div class="tx-row">
          <div class="tx-main">
            <div class="tx-meta">
              <span class="badge ${t.type === 'in' ? 'in' : 'out'}">${escapeHtml(t.category)}</span>
              <span class="c-muted" style="font-size:12px;">${formatDateShort(t.date)} ${t.time ? '• ' + escapeHtml(t.time) : ''} • ${escapeHtml(t.method)}</span>
            </div>
            ${t.note ? `<p class="tx-note">${escapeHtml(t.note)}</p>` : ''}
          </div>
          <div class="tx-right">
            <span class="tx-amount num ${t.type === 'in' ? 'c-green' : 'c-red'}">
              ${t.type === 'in' ? '+' : '-'}${brl(t.amount)}
            </span>
          </div>
        </div>`
      )
      .join('');

    if (filteredTx.length > 15 && !reportShowAllTx) {
      moreWrap.classList.remove('hidden');
      document.getElementById('btn-report-show-all').textContent = `Ver todos os ${filteredTx.length} lançamentos`;
    } else {
      moreWrap.classList.add('hidden');
    }
  }
}

async function copyPeriodReportWhatsApp() {
  const ctx = buildReportContext(summaryPeriod, summaryOffset);
  const st = computeStatsForTransactions(ctx.items, state.settings);
  const marginPct = st.grossIn > 0 ? Math.round((st.net / st.grossIn) * 100) : 0;

  const topIn = Object.entries(st.inByCategory)
    .sort((a, b) => b[1] - a[1])
    .map(([c, v]) => `  • ${c}: ${brl(v)}`);
  const topOut = Object.entries(st.outByCategory)
    .sort((a, b) => b[1] - a[1])
    .map(([c, v]) => `  • ${c}: ${brl(v)}`);

  const lines = [
    `📊 *Relatório ${state.settings.driverName || 'Galvão Express'} — ${ctx.label}*`,
    `📅 Período: ${ctx.rangeText}`,
    ``,
    `✅ Entrou (Bruto): ${brl(st.grossIn)}`,
    `🔻 Gastos: ${brl(st.totalOut)}`,
    `📄 Parcela separada: ${brl(st.installmentSaved)}`,
    `🔧 Reserva moto (${state.settings.reservePct}%): ${brl(st.reserve)}`,
    `💰 *Lucro Livre: ${brl(st.net)}* (${marginPct}%)`,
    summaryPeriod !== 'day' ? `📆 Dias trabalhados: ${st.workedDays} | Média/dia: ${st.workedDays > 0 ? brl(st.net / st.workedDays) : brl(0)}` : '',
    ``,
    `⚡ Pix: ${brl(st.byMethod['Pix'])} | 💵 Dinheiro: ${brl(st.byMethod['Dinheiro'])} | 📱 99: ${brl(st.byMethod['App 99'])}`
  ];

  if (topIn.length) {
    lines.push('', '🟢 *Ganhos por categoria:*', ...topIn);
  }
  if (topOut.length) {
    lines.push('', '🔴 *Gastos por categoria:*', ...topOut);
  }

  const msg = lines.filter((l) => l !== '').join('\n');
  try {
    await navigator.clipboard.writeText(msg);
    showToast('Relatório copiado! Cole no WhatsApp.');
  } catch (e) {
    window.prompt('Copie o relatório abaixo:', msg);
  }
}

// ---------- Render Tab: MOTO & ÓLEO ----------
function renderMoto() {
  const odo = Number(state.settings.odometer) || 0;
  document.getElementById('odo-input').value = odo;

  let alerts = 0;
  const listEl = document.getElementById('maint-list');
  listEl.innerHTML = state.maintenance
    .map((m) => {
      const used = Math.max(0, odo - Number(m.lastKm || 0));
      const left = Number(m.intervalKm) - used;
      const pct = Math.min(100, Math.round((used / Number(m.intervalKm)) * 100));

      let badgeCls = 'in';
      let statusTxt = `Faltam ${left.toLocaleString('pt-BR')} km`;
      let barColor = 'var(--green)';

      if (left <= 0) {
        alerts++;
        badgeCls = 'out';
        statusTxt = `Atrasado ${Math.abs(left).toLocaleString('pt-BR')} km!`;
        barColor = 'var(--red)';
      } else if (pct >= 80) {
        alerts++;
        badgeCls = 'warn';
        statusTxt = `Atenção: faltam ${left.toLocaleString('pt-BR')} km`;
        barColor = 'var(--amber)';
      }

      return `
        <div class="maint-card">
          <div class="maint-top">
            <div>
              <h3>${escapeHtml(m.name)}</h3>
              <p class="hero-sub">A cada ${Number(m.intervalKm).toLocaleString('pt-BR')} km • Última: ${Number(m.lastKm).toLocaleString('pt-BR')} km</p>
            </div>
            <span class="badge ${badgeCls}">${statusTxt}</span>
          </div>
          <div class="progress-track" style="height:8px;">
            <div class="progress-fill" style="width:${pct}%; background:${barColor};"></div>
          </div>
          <div class="maint-foot">
            <span class="c-muted num" style="font-size:12px;">Rodado: ${used.toLocaleString('pt-BR')} / ${Number(m.intervalKm).toLocaleString('pt-BR')} km</span>
            <button type="button" class="btn-secondary" style="padding:7px 12px; font-size:12px;" data-maint-reset="${m.id}">
              ✓ Troquei hoje
            </button>
          </div>
        </div>`;
    })
    .join('');

  document.getElementById('badge-moto').classList.toggle('hidden', alerts === 0);

  listEl.querySelectorAll('[data-maint-reset]').forEach((btn) => {
    btn.addEventListener('click', () => openMaintModal(btn.getAttribute('data-maint-reset')));
  });
}

// ---------- Render Tab: NUVEM ----------
function renderNuvem() {
  const setupBox = document.getElementById('cloud-setup-box');
  const authBox = document.getElementById('cloud-auth-box');
  const connBox = document.getElementById('cloud-connected-box');

  setupBox.classList.add('hidden');
  authBox.classList.add('hidden');
  connBox.classList.add('hidden');

  if (!cloudState.configured) {
    setupBox.classList.remove('hidden');
  } else if (!cloudState.user) {
    authBox.classList.remove('hidden');
  } else {
    connBox.classList.remove('hidden');
    document.getElementById('cloud-user-email').textContent = cloudState.user.email;
  }
  updateSyncBadge();
}

function renderAll() {
  renderHeader();
  renderHoje();
  renderReceber();
  renderResumo();
  renderMoto();
  renderNuvem();
}

// ---------- Modals ----------
function openTxModal(type, defaultIncomeMode = 'now') {
  document.getElementById('tx-type').value = type;
  document.getElementById('tx-income-mode').value = defaultIncomeMode;
  document.getElementById('tx-amount').value = '';
  document.getElementById('tx-note').value = '';
  document.getElementById('tx-client').value = '';
  document.getElementById('tx-due-date').value = '';

  const isIn = type === 'in';
  document.getElementById('income-mode-toggle').classList.toggle('hidden', !isIn);

  // Quick amount chips
  const qEl = document.getElementById('quick-amounts');
  qEl.innerHTML = QUICK_AMOUNTS[type]
    .map((v) => `<button type="button" class="chip sm num" data-q="${v}">+ R$ ${v}</button>`)
    .join('');
  qEl.querySelectorAll('[data-q]').forEach((b) => {
    b.addEventListener('click', () => {
      const cur = parseFloat(document.getElementById('tx-amount').value) || 0;
      document.getElementById('tx-amount').value = (cur + Number(b.getAttribute('data-q'))).toFixed(2);
    });
  });

  // Categories
  const cats = isIn ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  selectedCategory = defaultIncomeMode === 'later' ? 'Particular SP' : cats[0].id;
  renderCategoryChips(cats);

  // Methods (Pix first!)
  selectedMethod = 'Pix';
  renderMethodChips('method-chips', selectedMethod, (m) => {
    selectedMethod = m;
  });

  applyIncomeModeUI(isIn ? defaultIncomeMode : 'now', isIn);
  document.getElementById('tx-modal').classList.remove('hidden');
  setTimeout(() => document.getElementById('tx-amount').focus(), 50);
}

function applyIncomeModeUI(mode, isIn) {
  document.getElementById('tx-income-mode').value = mode;
  document.querySelectorAll('#income-mode-toggle .seg-btn').forEach((b) => {
    b.classList.toggle('active', b.getAttribute('data-mode') === mode);
  });

  const isLater = isIn && mode === 'later';
  document.getElementById('client-fields').classList.toggle('hidden', !isLater);
  document.getElementById('method-field').classList.toggle('hidden', isLater);
  document.getElementById('tx-client').required = isLater;

  const titleEl = document.getElementById('tx-modal-title');
  const submitBtn = document.getElementById('tx-submit-btn');

  if (!isIn) {
    titleEl.textContent = 'Lançar Gasto (-)';
    submitBtn.className = 'btn-cta expense';
    submitBtn.style.width = '100%';
    submitBtn.textContent = 'Salvar Gasto';
  } else if (isLater) {
    titleEl.textContent = 'Anotar Valor a Receber';
    submitBtn.className = 'btn-primary';
    submitBtn.style.width = '100%';
    submitBtn.textContent = 'Salvar em A Receber';
  } else {
    titleEl.textContent = 'Lançar Ganho (+)';
    submitBtn.className = 'btn-cta gain';
    submitBtn.style.width = '100%';
    submitBtn.textContent = 'Salvar Ganho';
  }
}

function renderCategoryChips(cats) {
  const el = document.getElementById('category-chips');
  el.innerHTML = cats
    .map((c) => `<button type="button" class="chip ${c.id === selectedCategory ? 'selected' : ''}" data-cat="${c.id}">${c.label}</button>`)
    .join('');
  el.querySelectorAll('[data-cat]').forEach((b) => {
    b.addEventListener('click', () => {
      selectedCategory = b.getAttribute('data-cat');
      renderCategoryChips(cats);
    });
  });
}

function renderMethodChips(containerId, current, onPick) {
  const el = document.getElementById(containerId);
  el.innerHTML = PAYMENT_METHODS.map(
    (m) => `<button type="button" class="chip center ${m === current ? 'selected' : ''}" data-m="${m}">${m}</button>`
  ).join('');
  el.querySelectorAll('[data-m]').forEach((b) => {
    b.addEventListener('click', () => {
      const val = b.getAttribute('data-m');
      onPick(val);
      renderMethodChips(containerId, val, onPick);
    });
  });
}

function openMaintModal(maintId) {
  const item = state.maintenance.find((m) => m.id === maintId);
  if (!item) return;
  document.getElementById('maint-id').value = item.id;
  document.getElementById('maint-modal-title').textContent = `Confirmar: ${item.name}`;
  document.getElementById('maint-modal-desc').textContent = `O contador será zerado no odômetro atual (${Number(state.settings.odometer).toLocaleString('pt-BR')} km).`;
  document.getElementById('maint-cost').value = '';
  selectedMaintMethod = 'Pix';
  renderMethodChips('maint-method-chips', selectedMaintMethod, (m) => {
    selectedMaintMethod = m;
  });
  document.getElementById('maint-modal').classList.remove('hidden');
}

function switchTab(tabName) {
  activeTab = tabName;
  document.querySelectorAll('.tab-btn').forEach((b) => {
    b.classList.toggle('active', b.getAttribute('data-tab') === tabName);
  });
  ['hoje', 'receber', 'resumo', 'moto', 'nuvem'].forEach((t) => {
    document.getElementById('tab-' + t).classList.toggle('hidden', t !== tabName);
  });
}

// ---------- Cloud Bootstrap ----------
async function bootCloudAndPull() {
  const res = await initCloud();
  cloudState.configured = res.configured;
  cloudState.user = res.user;
  renderNuvem();

  if (res.user) {
    try {
      await flushSyncQueue(state, saveState);
      const remote = await pullCloudState(state);
      if (remote) {
        state = remote;
        saveState(state);
        renderAll();
      }
      subscribeRealtime(async () => {
        try {
          const fresh = await pullCloudState(state);
          if (fresh) {
            state = fresh;
            saveState(state);
            renderAll();
          }
        } catch (e) {}
      });
    } catch (e) {
      console.warn('Falha ao puxar dados da nuvem:', e);
    }
  }
}

// ---------- Event Listeners ----------
function bindEvents() {
  document.getElementById('btn-open-income').addEventListener('click', () => openTxModal('in', 'now'));
  document.getElementById('btn-open-expense').addEventListener('click', () => openTxModal('out', 'now'));
  document.getElementById('btn-new-receivable').addEventListener('click', () => openTxModal('in', 'later'));
  document.getElementById('btn-go-receber').addEventListener('click', () => switchTab('receber'));
  document.getElementById('sync-status-btn').addEventListener('click', () => switchTab('nuvem'));

  document.getElementById('close-tx-modal').addEventListener('click', () => {
    document.getElementById('tx-modal').classList.add('hidden');
  });

  document.querySelectorAll('#income-mode-toggle .seg-btn').forEach((b) => {
    b.addEventListener('click', () => {
      const mode = b.getAttribute('data-mode');
      if (mode === 'later') {
        selectedCategory = 'Particular SP';
        renderCategoryChips(INCOME_CATEGORIES);
      }
      applyIncomeModeUI(mode, true);
    });
  });

  document.getElementById('tx-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const amount = parseFloat(document.getElementById('tx-amount').value);
    if (!amount || amount <= 0) return;

    const type = document.getElementById('tx-type').value;
    const mode = document.getElementById('tx-income-mode').value;
    const note = document.getElementById('tx-note').value.trim();

    if (type === 'in' && mode === 'later') {
      const clientName = document.getElementById('tx-client').value.trim();
      if (!clientName) return;
      const dueDate = document.getElementById('tx-due-date').value;
      const rec = {
        id: 'rec_' + Date.now(),
        clientName,
        amount,
        workDate: todayISO(),
        dueDate: dueDate || '',
        category: selectedCategory,
        note,
        status: 'pending',
        paidMethod: null,
        paidAt: null
      };
      state.receivables.unshift(rec);
      saveState(state);
      document.getElementById('tx-modal').classList.add('hidden');
      renderAll();
      showToast(`Anotado: ${brl(amount)} a receber de ${clientName}`);
      await syncOp('rec_upsert', rec);
      return;
    }

    const tx = {
      id: 'tx_' + Date.now(),
      date: todayISO(),
      time: currentTimeBR(),
      type,
      amount,
      category: selectedCategory,
      method: selectedMethod,
      note
    };
    state.transactions.push(tx);
    saveState(state);
    document.getElementById('tx-modal').classList.add('hidden');
    renderAll();
    showToast(type === 'in' ? `Ganho de ${brl(amount)} salvo!` : `Gasto de ${brl(amount)} salvo!`);
    await syncOp('tx_upsert', tx);
  });

  // Tabs
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.getAttribute('data-tab')));
  });

  // Hoje filters
  document.querySelectorAll('[data-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      txFilter = btn.getAttribute('data-filter');
      document.querySelectorAll('[data-filter]').forEach((b) => {
        b.classList.toggle('active', b.getAttribute('data-filter') === txFilter);
      });
      renderHoje();
    });
  });

  // Summary period toggle (Dia, Semana, Mês, Ano)
  document.querySelectorAll('.period-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      summaryPeriod = btn.getAttribute('data-period');
      summaryOffset = 0;
      reportShowAllTx = false;
      document.querySelectorAll('.period-btn').forEach((b) => {
        b.classList.toggle('active', b.getAttribute('data-period') === summaryPeriod);
      });
      renderResumo();
    });
  });

  document.getElementById('btn-period-prev').addEventListener('click', () => {
    summaryOffset -= 1;
    reportShowAllTx = false;
    renderResumo();
  });

  document.getElementById('btn-period-next').addEventListener('click', () => {
    if (summaryOffset < 0) {
      summaryOffset += 1;
      reportShowAllTx = false;
      renderResumo();
    }
  });

  document.getElementById('btn-period-current').addEventListener('click', () => {
    summaryOffset = 0;
    reportShowAllTx = false;
    renderResumo();
  });

  document.querySelectorAll('.report-filter-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      reportTxFilter = btn.getAttribute('data-report-filter');
      reportShowAllTx = false;
      document.querySelectorAll('.report-filter-btn').forEach((b) => {
        b.classList.toggle('active', b.getAttribute('data-report-filter') === reportTxFilter);
      });
      renderResumo();
    });
  });

  document.getElementById('btn-report-show-all').addEventListener('click', () => {
    reportShowAllTx = true;
    renderResumo();
  });

  document.getElementById('btn-copy-report').addEventListener('click', () => {
    copyPeriodReportWhatsApp();
  });

  // Theme toggle
  document.getElementById('btn-theme').addEventListener('click', () => {
    const cur = document.documentElement.getAttribute('data-theme') || 'light';
    applyTheme(cur === 'dark' ? 'light' : 'dark');
  });

  // Odometer controls
  const bumpOdo = async (delta) => {
    const cur = parseInt(document.getElementById('odo-input').value, 10) || 0;
    const next = Math.max(0, cur + delta);
    state.settings.odometer = next;
    saveState(state);
    renderMoto();
    showToast(`Odômetro: ${next.toLocaleString('pt-BR')} km`);
    await syncOp('settings', state.settings);
  };
  document.getElementById('odo-plus-50').addEventListener('click', () => bumpOdo(50));
  document.getElementById('odo-plus-100').addEventListener('click', () => bumpOdo(100));
  document.getElementById('odo-save').addEventListener('click', async () => {
    const val = parseInt(document.getElementById('odo-input').value, 10);
    if (isNaN(val) || val < 0) return;
    state.settings.odometer = val;
    saveState(state);
    renderMoto();
    showToast(`Odômetro salvo: ${val.toLocaleString('pt-BR')} km`);
    await syncOp('settings', state.settings);
  });

  // Maintenance reset modal
  document.getElementById('close-maint-modal').addEventListener('click', () => {
    document.getElementById('maint-modal').classList.add('hidden');
  });
  document.getElementById('maint-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('maint-id').value;
    const item = state.maintenance.find((m) => m.id === id);
    if (!item) return;

    item.lastKm = Number(state.settings.odometer) || 0;
    const cost = parseFloat(document.getElementById('maint-cost').value);
    let newTx = null;
    if (cost && cost > 0) {
      newTx = {
        id: 'tx_' + Date.now(),
        date: todayISO(),
        time: currentTimeBR(),
        type: 'out',
        amount: cost,
        category: 'Manutenção',
        method: selectedMaintMethod,
        note: `${item.name} (${item.lastKm.toLocaleString('pt-BR')} km)`
      };
      state.transactions.push(newTx);
    }

    saveState(state);
    document.getElementById('maint-modal').classList.add('hidden');
    renderAll();
    showToast(newTx ? `${item.name} atualizada e gasto de ${brl(cost)} lançado!` : `${item.name} atualizada!`);

    await syncOp('maint', item);
    if (newTx) await syncOp('tx_upsert', newTx);
  });

  // Toggle parcela paga no mês atual
  document.getElementById('btn-toggle-inst-paid').addEventListener('click', async () => {
    const mk = currentMonthKey();
    const paid = new Set(Array.isArray(state.settings.installmentPaidMonths) ? state.settings.installmentPaidMonths : []);
    if (paid.has(mk)) {
      paid.delete(mk);
      showToast('Parcela desmarcada para este mês');
    } else {
      paid.add(mk);
      showToast('Parcela deste mês marcada como paga!');
    }
    state.settings.installmentPaidMonths = Array.from(paid);
    saveState(state);
    renderAll();
    await syncOp('settings', state.settings);
  });

  // Settings modal
  const updateInstPreview = () => {
    const m = Math.max(0, parseFloat(document.getElementById('cfg-installment').value) || 0);
    const d = Math.max(1, parseInt(document.getElementById('cfg-workdays').value, 10) || 24);
    const el = document.getElementById('cfg-installment-preview');
    el.textContent = m > 0 ? `→ Separa ${brl(m / d)} por dia trabalhado para garantir a parcela de ${brl(m)}` : '→ Moto quitada (R$ 0,00 por dia de parcela)';
  };
  document.getElementById('cfg-installment').addEventListener('input', updateInstPreview);
  document.getElementById('cfg-workdays').addEventListener('input', updateInstPreview);

  document.getElementById('btn-settings').addEventListener('click', () => {
    document.getElementById('cfg-name').value = state.settings.driverName || 'MotoCaixa SP';
    document.getElementById('cfg-goal').value = state.settings.dailyGoal;
    document.getElementById('cfg-installment').value = state.settings.installmentMonthly ?? 900;
    document.getElementById('cfg-workdays').value = state.settings.workDaysMonth ?? 24;
    document.getElementById('cfg-dueday').value = state.settings.installmentDueDay ?? 10;
    document.getElementById('cfg-reserve').value = state.settings.reservePct;
    updateInstPreview();
    document.getElementById('settings-modal').classList.remove('hidden');
  });
  document.getElementById('close-settings-modal').addEventListener('click', () => {
    document.getElementById('settings-modal').classList.add('hidden');
  });
  document.getElementById('settings-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    state.settings.driverName = document.getElementById('cfg-name').value.trim() || 'MotoCaixa SP';
    state.settings.dailyGoal = Math.max(10, parseFloat(document.getElementById('cfg-goal').value) || 150);
    state.settings.installmentMonthly = Math.max(0, parseFloat(document.getElementById('cfg-installment').value) || 0);
    state.settings.workDaysMonth = Math.max(1, Math.min(31, parseInt(document.getElementById('cfg-workdays').value, 10) || 24));
    state.settings.installmentDueDay = Math.max(1, Math.min(31, parseInt(document.getElementById('cfg-dueday').value, 10) || 10));
    state.settings.reservePct = Math.max(0, Math.min(40, parseFloat(document.getElementById('cfg-reserve').value) || 0));
    saveState(state);
    document.getElementById('settings-modal').classList.add('hidden');
    renderAll();
    showToast('Configurações salvas!');
    await syncOp('settings', state.settings);
  });

  // WhatsApp Closing Summary
  document.getElementById('btn-whatsapp').addEventListener('click', async () => {
    const st = computeDayStats(state, todayISO());
    const inst = computeInstallmentStatus(state, currentMonthKey());
    const pending = getPendingReceivables(state);
    const totalPend = pending.reduce((acc, r) => acc + Number(r.amount || 0), 0);
    const dt = new Date().toLocaleDateString('pt-BR');

    const lines = [
      `🏍️ *Fechamento ${state.settings.driverName || 'MotoCaixa SP'} — ${dt}*`,
      `✅ Entrou (Bruto): ${brl(st.grossIn)}`,
      `   • Pix: ${brl(st.byMethod['Pix'])} | Dinheiro: ${brl(st.byMethod['Dinheiro'])} | App 99: ${brl(st.byMethod['App 99'])}`,
      `⛽ Gastos do dia: ${brl(st.totalOut)}`
    ];
    if (st.installmentSaved > 0) {
      lines.push(`📄 Parcela moto (dia): ${brl(st.installmentSaved)} (mês: ${brl(inst.savedSoFar)} / ${brl(inst.monthly)})`);
    }
    lines.push(
      `🔧 Reserva manutenção (${state.settings.reservePct}%): ${brl(st.reserve)}`,
      `💰 *Livre no bolso: ${brl(st.net)}*`,
      `🎯 Meta: ${brl(state.settings.dailyGoal)} (${st.net >= state.settings.dailyGoal ? 'BATIDA!' : 'faltam ' + brl(state.settings.dailyGoal - st.net)})`
    );
    if (pending.length > 0) {
      lines.push(`📌 A receber de clientes: ${brl(totalPend)} (${pending.length} pendente${pending.length > 1 ? 's' : ''})`);
    }
    const text = lines.join('\n');

    try {
      await navigator.clipboard.writeText(text);
      showToast('Resumo copiado! Agora cole no WhatsApp');
    } catch (e) {
      prompt('Copie o resumo abaixo para enviar no WhatsApp:', text);
    }
  });

  // Cloud forms
  document.getElementById('cloud-creds-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const url = document.getElementById('supa-url').value.trim();
    const key = document.getElementById('supa-key').value.trim();
    if (!url || !key) return;
    saveCloudCredentials(url, key);
    showToast('Servidor salvo! Conectando...');
    await bootCloudAndPull();
  });

  document.getElementById('btn-change-creds').addEventListener('click', () => {
    clearCloudCredentials();
    cloudState.configured = false;
    cloudState.user = null;
    renderNuvem();
  });

  document.getElementById('cloud-login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = document.getElementById('auth-email').value.trim();
    const pass = document.getElementById('auth-pass').value;
    try {
      const user = await signInEmail(email, pass);
      cloudState.user = user;
      showToast('Conectado na nuvem! Sincronizando...');
      await bootCloudAndPull();
    } catch (err) {
      showToast('Erro ao entrar: ' + (err.message || 'verifique e-mail e senha'));
    }
  });

  document.getElementById('btn-signup').addEventListener('click', async () => {
    const email = document.getElementById('auth-email').value.trim();
    const pass = document.getElementById('auth-pass').value;
    if (!email || pass.length < 6) {
      showToast('Digite um e-mail válido e senha com 6+ caracteres');
      return;
    }
    try {
      const data = await signUpEmail(email, pass);
      if (data.session?.user) {
        cloudState.user = data.session.user;
        showToast('Conta criada e conectada!');
        await bootCloudAndPull();
      } else {
        showToast('Conta criada! Verifique seu e-mail para confirmar.');
      }
    } catch (err) {
      showToast('Erro ao criar conta: ' + (err.message || 'tente novamente'));
    }
  });

  document.getElementById('btn-sync-now').addEventListener('click', async () => {
    try {
      await flushSyncQueue(state, saveState);
      const remote = await pullCloudState(state);
      if (remote) {
        state = remote;
        saveState(state);
        renderAll();
      }
      showToast('Tudo sincronizado!');
    } catch (err) {
      showToast('Sem conexão no momento.');
    }
  });

  document.getElementById('btn-logout').addEventListener('click', async () => {
    await signOutCloud();
    cloudState.user = null;
    renderNuvem();
    showToast('Você saiu da conta na nuvem');
  });

  // Exports & Demo resets
  document.getElementById('btn-export-csv').addEventListener('click', () => {
    const header = ['Data', 'Hora', 'Tipo', 'Categoria', 'Forma', 'Valor', 'Observacao'];
    const rows = state.transactions.map((t) => [
      t.date,
      t.time || '',
      t.type === 'in' ? 'Ganho' : 'Gasto',
      t.category,
      t.method,
      Number(t.amount).toFixed(2).replace('.', ','),
      `"${(t.note || '').replace(/"/g, '""')}"`
    ]);
    const csv = '\uFEFF' + [header.join(';'), ...rows.map((r) => r.join(';'))].join('\n');
    downloadFile(csv, `motocaixa_sp_${todayISO()}.csv`, 'text/csv;charset=utf-8;');
    showToast('Planilha CSV baixada!');
  });

  document.getElementById('btn-export-json').addEventListener('click', () => {
    downloadFile(JSON.stringify(state, null, 2), `backup_motocaixa_${todayISO()}.json`, 'application/json');
    showToast('Backup JSON baixado!');
  });

  document.getElementById('btn-clear-all').addEventListener('click', () => {
    if (!confirm('Apagar todos os lançamentos locais para começar do zero?')) return;
    state = buildEmptyState();
    saveState(state);
    renderAll();
    showToast('Tudo zerado! Pronto para começar.');
  });

  document.getElementById('btn-restore-demo').addEventListener('click', () => {
    state = buildDemoState();
    saveState(state);
    renderAll();
    showToast('Dados de exemplo SP carregados');
  });

  // Close modals on backdrop click
  ['tx-modal', 'settings-modal', 'maint-modal'].forEach((id) => {
    document.getElementById(id).addEventListener('click', (e) => {
      if (e.target.id === id) document.getElementById(id).classList.add('hidden');
    });
  });

  // Online event -> flush offline queue automatically
  window.addEventListener('online', async () => {
    if (isCloudConnected()) {
      const count = await flushSyncQueue(state, saveState);
      if (count > 0) showToast(`${count} lançamento(s) sincronizado(s) com a nuvem!`);
      updateSyncBadge();
    }
  });

  // PWA install prompt
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    document.getElementById('btn-install').classList.remove('hidden');
  });

  document.getElementById('btn-install').addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    const { outcome } = await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    document.getElementById('btn-install').classList.add('hidden');
    if (outcome === 'accepted') showToast('MotoCaixa instalado na tela inicial!');
  });
}

function downloadFile(content, filename, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

// ---------- Service Worker Registration ----------
function registerSW() {
  if (!('serviceWorker' in navigator)) return;

  let refreshing = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (refreshing) return;
    refreshing = true;
    window.location.reload();
  });

  navigator.serviceWorker
    .register('./sw.js', { updateViaCache: 'none' })
    .then((reg) => {
      reg.update().catch(() => {});
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          reg.update().catch(() => {});
        }
      });
    })
    .catch(() => {});
}

// ---------- Splash Screen ----------
function dismissSplash() {
  const splash = document.getElementById('splash-screen');
  if (!splash || splash.classList.contains('splash-hide')) return;
  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const elapsed = performance.now() - (window.__splashStart || 0);
  const welcomeAt = reduced ? 0 : 2050;
  const hideAt = reduced ? 1400 : 3950;

  setTimeout(() => {
    splash.classList.add('splash-welcome-active');
    const welcomeEl = splash.querySelector('.splash-welcome');
    if (welcomeEl) welcomeEl.setAttribute('aria-hidden', 'false');
  }, Math.max(0, welcomeAt - elapsed));

  setTimeout(() => {
    splash.classList.add('splash-hide');
    setTimeout(() => splash.remove(), 550);
  }, Math.max(0, hideAt - elapsed));
}

// ---------- Init ----------
setSyncCallbacks({
  onStatusChange: ({ status, detail, user }) => {
    cloudState.status = status;
    cloudState.detail = detail;
    cloudState.user = user;
    renderNuvem();
  },
  onRemoteUpdate: (merged) => {
    state = merged;
    saveState(state);
    renderAll();
  }
});

initTheme();
bindEvents();
renderAll();
registerSW();
bootCloudAndPull();
dismissSplash();
