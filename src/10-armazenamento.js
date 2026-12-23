/* ---------- armazenamento (IndexedDB, com reserva em localStorage) ---------- */
const store = {
  db: null,
  open() {
    return new Promise((resolve) => {
      if (!('indexedDB' in window)) return resolve(false);
      const req = indexedDB.open('financeiro-pessoal', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('kv');
      req.onsuccess = () => { store.db = req.result; resolve(true); };
      req.onerror = () => resolve(false);
    });
  },
  get(key) {
    if (!store.db) {
      try { const v = localStorage.getItem('fp:'+key); return Promise.resolve(v ? JSON.parse(v) : null); }
      catch { return Promise.resolve(null); }
    }
    return new Promise((resolve) => {
      const tx = store.db.transaction('kv').objectStore('kv').get(key);
      tx.onsuccess = () => resolve(tx.result ?? null);
      tx.onerror = () => resolve(null);
    });
  },
  set(key, value) {
    if (!store.db) {
      try { localStorage.setItem('fp:'+key, JSON.stringify(value)); } catch {}
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const tx = store.db.transaction('kv','readwrite').objectStore('kv').put(value, key);
      tx.onsuccess = () => resolve();
      tx.onerror = () => resolve();
    });
  }
};

/* ---------- estado ---------- */
let dados = null;          // {config, movimentacoes, terceiros, importadoEm}
let view = 'inicio';
let mesAtual = null;       // 'YYYY-MM'
let filtros = { busca:'', kind:'', category:'', account:'' };
let limiteMovs = 80;

const contas = () => dados?.config?.contas || [];
const categorias = () => dados?.config?.categorias_e_orcamentos || [];
const movs = () => dados?.movimentacoes || [];
const nomeConta = id => contas().find(c => c.id === id)?.name || id || '';
const catPorId = id => categorias().find(c => c.id === id);
const nomeCat = id => catPorId(id)?.name || id || 'sem categoria';
const corCat = id => catPorId(id)?.color || '#5ecfb0';

function mesesDisponiveis() {
  const s = new Set(movs().map(m => String(m.date).slice(0,7)));
  return [...s].filter(m => /^\d{4}-\d{2}$/.test(m)).sort();
}
function rotuloMes(ym) {
  const [a,m] = ym.split('-').map(Number);
  return MESES[m-1] + ' de ' + a;
}
function somarMes(ym, delta) {
  const [a,m] = ym.split('-').map(Number);
  const d = new Date(a, m-1+delta, 1);
  return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0');
}
// Gasto dividido conta só a minha parte nos totais do mês; o Extrato e o saldo
// da conta seguem com o valor cheio, que é o que saiu do banco.
const valorMes = m => m.kind === 'expense' && m._parteMinha != null && (+m.amount || 0) < 0
  ? -Math.min(Math.abs(+m.amount || 0), Math.max(0, +m._parteMinha || 0)) : (+m.amount || 0);
function resumoMes(ym) {
  const doMes = movs().filter(m => String(m.date).startsWith(ym));
  const receitas = doMes.filter(m => m.kind === 'income').reduce((s,m) => s + (+m.amount||0), 0);
  const despesas = -doMes.filter(m => m.kind === 'expense').reduce((s,m) => s + valorMes(m), 0);
  return { receitas, despesas, saldo: receitas - despesas, qtd: doMes.length, doMes };
}

