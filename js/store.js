// ============================================================
// MotoCaixa SP — Store Offline-First (LocalStorage + Fila de Sync)
// ============================================================

const STORAGE_KEY = 'motocaixa_sp_state_v2';
const CLOUD_CREDS_KEY = 'motocaixa_sp_cloud_creds_v1';

export const INCOME_CATEGORIES = [
  { id: '99 Moto', label: '🏍️ 99 Moto' },
  { id: 'Particular SP', label: '🤝 Particular SP' },
  { id: 'Entrega / Frete', label: '📦 Entrega / Frete' },
  { id: 'Outro App', label: '📱 Outro App' },
  { id: 'Jogos', label: '🎲 Jogos' }
];

export const EXPENSE_CATEGORIES = [
  { id: 'Gasolina', label: '⛽ Gasolina / Etanol' },
  { id: 'Alimentação', label: '🍽️ Almoço / Café' },
  { id: 'Manutenção', label: '🔧 Óleo / Peças' },
  { id: 'Parcela da Moto', label: '📄 Parcela da Moto' },
  { id: 'Celular / Taxas', label: '📶 Celular / Taxas' },
  { id: 'Conta de Casa', label: '🏠 Conta de Casa' },
  { id: 'Outros', label: '💸 Outros' }
];

// Pix e Dinheiro em destaque conforme rotina do motorista
export const PAYMENT_METHODS = ['Pix', 'Dinheiro', 'App 99'];

export const QUICK_AMOUNTS = {
  in: [20, 30, 50, 80, 100, 150],
  out: [10, 20, 30, 40, 50, 80]
};

export function isoDateOffset(daysAgo = 0) {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() - daysAgo);
  return d.toISOString().slice(0, 10);
}

export function todayISO() {
  return isoDateOffset(0);
}

export function currentMonthKey() {
  return todayISO().slice(0, 7);
}

export function currentTimeBR() {
  return new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

export function brl(val) {
  return Number(val || 0).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL'
  });
}

export function defaultSettings() {
  return {
    dailyGoal: 150,
    reservePct: 12, // Cobre óleo, pneu, relação, freio e documentos
    installmentMonthly: 900, // Parcela mensal da moto
    workDaysMonth: 24, // Dias trabalhados no mês para dividir a parcela por dia
    installmentDueDay: 10, // Dia do vencimento da parcela
    installmentPaidMonths: [], // Ex: ['2026-11']
    odometer: 42850,
    driverName: 'Galvão Express'
  };
}

export function getDailyInstallment(settings) {
  const monthly = Number(settings?.installmentMonthly) || 0;
  if (monthly <= 0) return 0;
  const days = Math.max(1, Number(settings?.workDaysMonth) || 24);
  return monthly / days;
}

export function defaultMaintenance(odo = 42850) {
  return [
    { id: 'oleo', name: 'Troca de Óleo', intervalKm: 1000, lastKm: Math.max(0, odo - 850) },
    { id: 'freio', name: 'Pastilha / Lona de Freio', intervalKm: 5000, lastKm: Math.max(0, odo - 3800) },
    { id: 'relacao', name: 'Kit Relação (Corrente/Coroa)', intervalKm: 12000, lastKm: Math.max(0, odo - 9200) },
    { id: 'pneu', name: 'Pneu Traseiro', intervalKm: 15000, lastKm: Math.max(0, odo - 11000) }
  ];
}

export function buildDemoState() {
  return {
    settings: defaultSettings(),
    maintenance: defaultMaintenance(42850),
    receivables: [
      {
        id: 'rec_demo_1',
        clientName: 'Auto Peças Paulista (João)',
        amount: 95.0,
        workDate: isoDateOffset(1),
        dueDate: isoDateOffset(-2),
        category: 'Entrega / Frete',
        note: '3 entregas na Zona Sul • paga sexta',
        status: 'pending',
        paidMethod: null,
        paidAt: null
      },
      {
        id: 'rec_demo_2',
        clientName: 'Dona Maria (Particular)',
        amount: 45.0,
        workDate: isoDateOffset(0),
        dueDate: isoDateOffset(-1),
        category: 'Particular SP',
        note: 'Corrida Mooca -> Centro • combinou Pix amanhã',
        status: 'pending',
        paidMethod: null,
        paidAt: null
      }
    ],
    transactions: [
      // Hoje
      { id: 'tx_1', date: isoDateOffset(0), time: '09:40', type: 'in', amount: 85.0, category: '99 Moto', method: 'Pix', note: 'Corridas manhã • Centro/Paulista' },
      { id: 'tx_2', date: isoDateOffset(0), time: '11:15', type: 'in', amount: 40.0, category: 'Particular SP', method: 'Dinheiro', note: 'Entrega documento Pinheiros' },
      { id: 'tx_3', date: isoDateOffset(0), time: '12:20', type: 'out', amount: 35.0, category: 'Gasolina', method: 'Pix', note: 'Posto Ipiranga' },
      { id: 'tx_4', date: isoDateOffset(0), time: '13:05', type: 'out', amount: 22.0, category: 'Alimentação', method: 'Dinheiro', note: 'Almoço marmitex + água' },
      { id: 'tx_5', date: isoDateOffset(0), time: '16:50', type: 'in', amount: 118.5, category: '99 Moto', method: 'App 99', note: 'Tarde • Vila Mariana / Itaim' },
      // Ontem
      { id: 'tx_6', date: isoDateOffset(1), time: '18:45', type: 'in', amount: 155.0, category: '99 Moto', method: 'Pix', note: 'Corridas do dia' },
      { id: 'tx_7', date: isoDateOffset(1), time: '17:20', type: 'in', amount: 65.0, category: 'Particular SP', method: 'Dinheiro', note: 'Frete zona leste' },
      { id: 'tx_8', date: isoDateOffset(1), time: '12:30', type: 'out', amount: 40.0, category: 'Gasolina', method: 'Pix', note: 'Tanque cheio' },
      { id: 'tx_9', date: isoDateOffset(1), time: '13:10', type: 'out', amount: 20.0, category: 'Alimentação', method: 'Dinheiro', note: 'PF' },
      // 2 dias atrás
      { id: 'tx_10', date: isoDateOffset(2), time: '19:10', type: 'in', amount: 180.0, category: '99 Moto', method: 'App 99', note: 'Dia de chuva em SP' },
      { id: 'tx_11', date: isoDateOffset(2), time: '15:00', type: 'in', amount: 55.0, category: 'Entrega / Frete', method: 'Pix', note: 'Entrega peça moto' },
      { id: 'tx_12', date: isoDateOffset(2), time: '10:30', type: 'out', amount: 42.0, category: 'Manutenção', method: 'Dinheiro', note: 'Troca de óleo + esticar corrente' },
      { id: 'tx_13', date: isoDateOffset(2), time: '13:00', type: 'out', amount: 30.0, category: 'Gasolina', method: 'Pix', note: 'Abastecimento' },
      // 3 dias atrás
      { id: 'tx_14', date: isoDateOffset(3), time: '18:30', type: 'in', amount: 210.0, category: '99 Moto', method: 'Pix', note: 'Dia cheio' },
      { id: 'tx_15', date: isoDateOffset(3), time: '13:15', type: 'out', amount: 52.0, category: 'Gasolina', method: 'Pix', note: 'Gasolina + café' },
      // 4 dias atrás
      { id: 'tx_16', date: isoDateOffset(4), time: '19:20', type: 'in', amount: 245.0, category: '99 Moto', method: 'Dinheiro', note: 'Sexta movimentada' },
      { id: 'tx_17', date: isoDateOffset(4), time: '12:50', type: 'out', amount: 58.0, category: 'Gasolina', method: 'Dinheiro', note: 'Gasolina + almoço' },
      // 5 dias atrás
      { id: 'tx_18', date: isoDateOffset(5), time: '17:30', type: 'in', amount: 165.0, category: '99 Moto', method: 'Pix', note: 'Meio período' },
      { id: 'tx_19', date: isoDateOffset(5), time: '12:15', type: 'out', amount: 35.0, category: 'Gasolina', method: 'Pix', note: 'Abastecimento' },
      // 6 dias atrás
      { id: 'tx_20', date: isoDateOffset(6), time: '19:00', type: 'in', amount: 225.0, category: '99 Moto', method: 'Pix', note: 'Corridas SP' },
      { id: 'tx_21', date: isoDateOffset(6), time: '13:00', type: 'out', amount: 48.0, category: 'Alimentação', method: 'Dinheiro', note: 'Almoço e lanche' }
    ],
    pendingSyncOps: []
  };
}

export function buildEmptyState() {
  return {
    settings: { ...defaultSettings(), odometer: 0 },
    maintenance: defaultMaintenance(0),
    receivables: [],
    transactions: [],
    pendingSyncOps: []
  };
}

export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        settings: { ...defaultSettings(), ...(parsed.settings || {}) },
        maintenance: Array.isArray(parsed.maintenance) && parsed.maintenance.length ? parsed.maintenance : defaultMaintenance(parsed.settings?.odometer || 0),
        receivables: Array.isArray(parsed.receivables) ? parsed.receivables : [],
        transactions: Array.isArray(parsed.transactions) ? parsed.transactions : [],
        pendingSyncOps: Array.isArray(parsed.pendingSyncOps) ? parsed.pendingSyncOps : []
      };
    }
  } catch (e) {
    console.warn('Falha ao ler localStorage:', e);
  }
  const demo = buildDemoState();
  saveState(demo);
  return demo;
}

export function saveState(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (e) {
    console.warn('Falha ao salvar localStorage:', e);
  }
}

export function getCloudCredentials() {
  const fromConfig = window.MOTOCAIXA_CONFIG || {};
  if (fromConfig.supabaseUrl && fromConfig.supabaseAnonKey) {
    return {
      url: fromConfig.supabaseUrl.trim(),
      anonKey: fromConfig.supabaseAnonKey.trim(),
      source: 'config'
    };
  }
  try {
    const raw = localStorage.getItem(CLOUD_CREDS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed.url && parsed.anonKey) {
        return { url: parsed.url.trim(), anonKey: parsed.anonKey.trim(), source: 'local' };
      }
    }
  } catch (e) {}
  return { url: '', anonKey: '', source: 'none' };
}

export function saveCloudCredentials(url, anonKey) {
  localStorage.setItem(CLOUD_CREDS_KEY, JSON.stringify({ url: url.trim(), anonKey: anonKey.trim() }));
}

export function clearCloudCredentials() {
  localStorage.removeItem(CLOUD_CREDS_KEY);
}

// Calculations
export function computeStatsForTransactions(items, settings) {
  const reservePct = typeof settings === 'number' ? settings : Number(settings?.reservePct) || 0;
  const dailyInstallment = typeof settings === 'object' ? getDailyInstallment(settings) : 0;

  let grossIn = 0;
  let totalOut = 0;
  const byMethod = { Pix: 0, Dinheiro: 0, 'App 99': 0 };
  const inByCategory = {};
  const outByCategory = {};
  const workedDaysSet = new Set();

  for (const t of items) {
    const amt = Number(t.amount) || 0;
    if (t.type === 'in') {
      grossIn += amt;
      if (t.date) workedDaysSet.add(t.date);
      const inCat = t.category || 'Outros';
      inByCategory[inCat] = (inByCategory[inCat] || 0) + amt;
      if (byMethod[t.method] !== undefined) {
        byMethod[t.method] += amt;
      }
    } else {
      totalOut += amt;
      const outCat = t.category || 'Outros';
      outByCategory[outCat] = (outByCategory[outCat] || 0) + amt;
    }
  }

  const workedDays = workedDaysSet.size;
  const reserve = grossIn * (reservePct / 100);
  const installmentSaved = workedDays * dailyInstallment;
  const net = grossIn - totalOut - reserve - installmentSaved;
  return { items, grossIn, totalOut, reserve, installmentSaved, workedDays, net, byMethod, inByCategory, outByCategory };
}

export function computeDayStats(state, dateStr) {
  const items = state.transactions.filter((t) => t.date === dateStr);
  return computeStatsForTransactions(items, state.settings);
}

export function computeMonthStats(state, yyyyMm) {
  const items = state.transactions.filter((t) => (t.date || '').startsWith(yyyyMm));
  return computeStatsForTransactions(items, state.settings);
}

export function computeInstallmentStatus(state, yyyyMm = currentMonthKey()) {
  const monthly = Number(state.settings?.installmentMonthly) || 0;
  const workDaysMonth = Math.max(1, Number(state.settings?.workDaysMonth) || 24);
  const dailyShare = monthly > 0 ? monthly / workDaysMonth : 0;
  const dueDay = Math.max(1, Math.min(31, Number(state.settings?.installmentDueDay) || 10));
  const paidMonths = Array.isArray(state.settings?.installmentPaidMonths) ? state.settings.installmentPaidMonths : [];
  const isPaid = paidMonths.includes(yyyyMm);

  const monthStats = computeMonthStats(state, yyyyMm);
  const savedSoFar = isPaid ? monthly : Math.min(monthly, monthStats.workedDays * dailyShare);
  const remaining = Math.max(0, monthly - savedSoFar);
  const pct = monthly > 0 ? Math.min(100, Math.round((savedSoFar / monthly) * 100)) : 100;

  return {
    monthKey: yyyyMm,
    monthly,
    workDaysMonth,
    dailyShare,
    dueDay,
    isPaid,
    workedDays: monthStats.workedDays,
    savedSoFar,
    remaining,
    pct
  };
}

export function getPendingReceivables(state) {
  return state.receivables.filter((r) => r.status === 'pending');
}
