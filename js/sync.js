// ============================================================
// MotoCaixa SP — Sincronização em Tempo Real com Supabase
// Funciona offline-first e sincroniza automaticamente PC <-> Celular
// ============================================================

import { getCloudCredentials, defaultMaintenance } from './store.js';

let supabase = null;
let currentUser = null;
let realtimeChannel = null;
let onRemoteUpdateCb = null;
let onStatusChangeCb = null;

export function setSyncCallbacks({ onRemoteUpdate, onStatusChange }) {
  onRemoteUpdateCb = onRemoteUpdate;
  onStatusChangeCb = onStatusChange;
}

function notifyStatus(status, detail = '') {
  if (onStatusChangeCb) onStatusChangeCb({ status, detail, user: currentUser });
}

export function isCloudConnected() {
  return Boolean(supabase && currentUser);
}

export function getCurrentUser() {
  return currentUser;
}

export async function initCloud() {
  const creds = getCloudCredentials();
  if (!creds.url || !creds.anonKey) {
    supabase = null;
    currentUser = null;
    notifyStatus('local', 'Salvo neste aparelho');
    return { configured: false, user: null };
  }

  try {
    notifyStatus('connecting', 'Conectando...');
    const mod = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
    supabase = mod.createClient(creds.url, creds.anonKey, {
      auth: { persistSession: true, autoRefreshToken: true }
    });

    const { data } = await supabase.auth.getSession();
    currentUser = data?.session?.user || null;

    supabase.auth.onAuthStateChange((_event, session) => {
      currentUser = session?.user || null;
      if (currentUser) {
        notifyStatus('online', currentUser.email);
      } else {
        unsubscribeRealtime();
        notifyStatus('logged_out', 'Faça login para sincronizar');
      }
    });

    if (currentUser) {
      notifyStatus('online', currentUser.email);
      return { configured: true, user: currentUser };
    } else {
      notifyStatus('logged_out', 'Faça login para sincronizar');
      return { configured: true, user: null };
    }
  } catch (err) {
    console.warn('Erro ao inicializar Supabase:', err);
    notifyStatus('offline', 'Sem conexão (modo offline)');
    return { configured: true, user: null, error: err.message };
  }
}

export async function signInEmail(email, password) {
  if (!supabase) throw new Error('Configure o Supabase primeiro.');
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
  currentUser = data.user;
  notifyStatus('online', currentUser.email);
  return currentUser;
}

export async function signUpEmail(email, password) {
  if (!supabase) throw new Error('Configure o Supabase primeiro.');
  const { data, error } = await supabase.auth.signUp({ email, password });
  if (error) throw error;
  if (data.session?.user) {
    currentUser = data.session.user;
    notifyStatus('online', currentUser.email);
  }
  return data;
}

export async function signOutCloud() {
  unsubscribeRealtime();
  if (supabase) {
    await supabase.auth.signOut();
  }
  currentUser = null;
  notifyStatus('logged_out', 'Desconectado');
}

export function unsubscribeRealtime() {
  if (supabase && realtimeChannel) {
    supabase.removeChannel(realtimeChannel);
    realtimeChannel = null;
  }
}

export function subscribeRealtime(onChange) {
  if (!supabase || !currentUser) return;
  unsubscribeRealtime();
  const uid = currentUser.id;
  realtimeChannel = supabase
    .channel(`motocaixa-sync-${uid}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'transactions', filter: `user_id=eq.${uid}` }, () => onChange())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'receivables', filter: `user_id=eq.${uid}` }, () => onChange())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'user_settings', filter: `user_id=eq.${uid}` }, () => onChange())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'maintenance_items', filter: `user_id=eq.${uid}` }, () => onChange())
    .subscribe();
}

// Pull full state from Supabase
export async function pullCloudState(localState) {
  if (!supabase || !currentUser) return null;
  const uid = currentUser.id;

  const [setRes, txRes, recRes, maintRes] = await Promise.all([
    supabase.from('user_settings').select('*').eq('user_id', uid).maybeSingle(),
    supabase.from('transactions').select('*').eq('user_id', uid).order('tx_date', { ascending: true }).order('created_at', { ascending: true }),
    supabase.from('receivables').select('*').eq('user_id', uid).order('work_date', { ascending: false }),
    supabase.from('maintenance_items').select('*').eq('user_id', uid)
  ]);

  if (setRes.error) throw setRes.error;
  if (txRes.error) throw txRes.error;
  if (recRes.error) throw recRes.error;
  if (maintRes.error) throw maintRes.error;

  const isBrandNewCloud = !setRes.data && txRes.data.length === 0 && recRes.data.length === 0;
  if (isBrandNewCloud) {
    // Primeiro login na nuvem: salva settings, manutenção e eventuais lançamentos reais já feitos no aparelho
    await pushSettings(localState.settings);
    for (const m of localState.maintenance) {
      await pushMaintenanceItem(m);
    }
    const realTxs = (localState.transactions || []).filter((t) => !/^tx_\d{1,2}$/.test(t.id));
    for (const tx of realTxs) {
      await pushTransaction(tx);
    }
    const realRecs = (localState.receivables || []).filter((r) => !String(r.id).startsWith('rec_demo_'));
    for (const rec of realRecs) {
      await pushReceivable(rec);
    }
    return {
      settings: localState.settings,
      maintenance: localState.maintenance,
      transactions: realTxs,
      receivables: realRecs,
      pendingSyncOps: []
    };
  }

  const settings = setRes.data
    ? {
        dailyGoal: Number(setRes.data.daily_goal),
        reservePct: Number(setRes.data.reserve_pct),
        installmentMonthly: setRes.data.installment_monthly !== undefined ? Number(setRes.data.installment_monthly) : 900,
        workDaysMonth: setRes.data.work_days_month !== undefined ? Number(setRes.data.work_days_month) : 24,
        installmentDueDay: setRes.data.installment_due_day !== undefined ? Number(setRes.data.installment_due_day) : 10,
        installmentPaidMonths: Array.isArray(setRes.data.installment_paid_months) ? setRes.data.installment_paid_months : [],
        odometer: Number(setRes.data.odometer),
        driverName: setRes.data.driver_name || 'Caixa do Pai'
      }
    : localState.settings;

  const transactions = (txRes.data || []).map((r) => ({
    id: r.id,
    date: r.tx_date,
    time: r.tx_time || '',
    type: r.tx_type,
    amount: Number(r.amount),
    category: r.category,
    method: r.method,
    note: r.note || ''
  }));

  const receivables = (recRes.data || []).map((r) => ({
    id: r.id,
    clientName: r.client_name,
    amount: Number(r.amount),
    workDate: r.work_date,
    dueDate: r.due_date || '',
    category: r.category || 'Particular SP',
    note: r.note || '',
    status: r.status,
    paidMethod: r.paid_method,
    paidAt: r.paid_at
  }));

  const maintenance =
    maintRes.data && maintRes.data.length > 0
      ? maintRes.data.map((m) => ({
          id: m.id,
          name: m.name,
          intervalKm: Number(m.interval_km),
          lastKm: Number(m.last_km)
        }))
      : defaultMaintenance(settings.odometer);

  const merged = {
    settings,
    transactions,
    receivables,
    maintenance,
    pendingSyncOps: []
  };

  if (onRemoteUpdateCb) onRemoteUpdateCb(merged);
  return merged;
}

// Individual Upsert / Delete helpers
export async function pushTransaction(tx) {
  if (!supabase || !currentUser) return false;
  const { error } = await supabase.from('transactions').upsert({
    id: tx.id,
    user_id: currentUser.id,
    tx_date: tx.date,
    tx_time: tx.time || '',
    tx_type: tx.type,
    amount: tx.amount,
    category: tx.category,
    method: tx.method,
    note: tx.note || ''
  });
  if (error) throw error;
  return true;
}

export async function deleteCloudTransaction(id) {
  if (!supabase || !currentUser) return false;
  const { error } = await supabase.from('transactions').delete().eq('id', id).eq('user_id', currentUser.id);
  if (error) throw error;
  return true;
}

export async function pushReceivable(rec) {
  if (!supabase || !currentUser) return false;
  const { error } = await supabase.from('receivables').upsert({
    id: rec.id,
    user_id: currentUser.id,
    client_name: rec.clientName,
    amount: rec.amount,
    work_date: rec.workDate,
    due_date: rec.dueDate || null,
    category: rec.category || 'Particular SP',
    note: rec.note || '',
    status: rec.status,
    paid_method: rec.paidMethod || null,
    paid_at: rec.paidAt || null
  });
  if (error) throw error;
  return true;
}

export async function deleteCloudReceivable(id) {
  if (!supabase || !currentUser) return false;
  const { error } = await supabase.from('receivables').delete().eq('id', id).eq('user_id', currentUser.id);
  if (error) throw error;
  return true;
}

export async function pushSettings(settings) {
  if (!supabase || !currentUser) return false;
  const { error } = await supabase.from('user_settings').upsert({
    user_id: currentUser.id,
    daily_goal: settings.dailyGoal,
    reserve_pct: settings.reservePct,
    installment_monthly: Number(settings.installmentMonthly) || 0,
    work_days_month: Number(settings.workDaysMonth) || 24,
    installment_due_day: Number(settings.installmentDueDay) || 10,
    installment_paid_months: Array.isArray(settings.installmentPaidMonths) ? settings.installmentPaidMonths : [],
    odometer: settings.odometer,
    driver_name: settings.driverName || 'Caixa do Pai',
    updated_at: new Date().toISOString()
  });
  if (error) throw error;
  return true;
}

export async function pushMaintenanceItem(item) {
  if (!supabase || !currentUser) return false;
  const { error } = await supabase.from('maintenance_items').upsert({
    id: item.id,
    user_id: currentUser.id,
    name: item.name,
    interval_km: item.intervalKm,
    last_km: item.lastKm,
    updated_at: new Date().toISOString()
  });
  if (error) throw error;
  return true;
}

// Replay queued offline operations when internet returns
export async function flushSyncQueue(state, saveFn) {
  if (!supabase || !currentUser || !state.pendingSyncOps.length) return 0;
  let flushed = 0;
  const remaining = [];
  for (const op of state.pendingSyncOps) {
    try {
      if (op.kind === 'tx_upsert') await pushTransaction(op.payload);
      else if (op.kind === 'tx_delete') await deleteCloudTransaction(op.payload);
      else if (op.kind === 'rec_upsert') await pushReceivable(op.payload);
      else if (op.kind === 'rec_delete') await deleteCloudReceivable(op.payload);
      else if (op.kind === 'settings') await pushSettings(op.payload);
      else if (op.kind === 'maint') await pushMaintenanceItem(op.payload);
      flushed++;
    } catch (e) {
      remaining.push(op);
    }
  }
  state.pendingSyncOps = remaining;
  saveFn(state);
  return flushed;
}
