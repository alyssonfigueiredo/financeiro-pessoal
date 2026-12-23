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

// Mês em que a movimentação conta. Sem as opções de Você ligadas, é o mês da data.
// - Cartão no vencimento: a compra conta no mês em que a fatura dela vence
//   (precisa do dia de vencimento do cartão).
// - Salário até o 5º dia útil: conta no mês anterior, que é o mês trabalhado.
const ehSalarioMov = m => m.kind === 'income' && /salario|remuner|proventos|folha de pag/.test(
  String(m.desc || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''));
// Quinto dia útil: segunda a sexta, sem os feriados nacionais de data fixa.
const FERIADOS_FIXOS = ['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '11-20', '12-25'];
function quintoDiaUtil(ym) {
  const [a, n] = ym.split('-').map(Number);
  let uteis = 0;
  for (let d = 1; d <= 15; d++) {
    const semana = new Date(Date.UTC(a, n - 1, d)).getUTCDay();
    if (semana === 0 || semana === 6 || FERIADOS_FIXOS.includes(ym.slice(5) + '-' + String(d).padStart(2, '0'))) continue;
    if (++uteis === 5) return d;
  }
  return 7;
}
// Dias da fatura de um cartão. Sem o fechamento, vale 7 dias antes do vencimento.
function diasFatura(c) {
  const vence = +c?.vencimentoDia || 0;
  if (!vence) return null;
  let fecha = +c.fechamentoDia || 0;
  if (!fecha) { fecha = vence - 7; if (fecha < 1) fecha += 30; }
  return { fecha, vence, fechamentoInformado: Boolean(+c.fechamentoDia) };
}
function mesDe(m) {
  const data = String(m?.date || ''), ym = data.slice(0, 7), dia = +data.slice(8, 10);
  const cfg = dados?.config;
  if (!cfg || !/^\d{4}-\d{2}$/.test(ym) || !dia) return ym;
  if (cfg.cartaoNoVencimento) {
    const f = diasFatura((cfg.contas || []).find(x => x.id === m.account));
    if (f) {
      const mesFecha = dia <= f.fecha ? ym : somarMes(ym, 1);
      return f.vence > f.fecha ? mesFecha : somarMes(mesFecha, 1);
    }
  }
  if (cfg.salarioQuintoDiaUtil && ehSalarioMov(m) && dia <= quintoDiaUtil(ym)) return somarMes(ym, -1);
  return ym;
}
// Dia em que a movimentação aparece nos gráficos por dia do mês em que conta.
// Compra de cartão contada em outro mês cai no dia do vencimento; salário
// puxado para o mês anterior cai no último dia dele.
function diaNoMes(m, ym) {
  const data = String(m?.date || '');
  if (data.startsWith(ym)) return +data.slice(8, 10);
  const [a, n] = ym.split('-').map(Number), ultimo = new Date(a, n, 0).getDate();
  const f = diasFatura((dados?.config?.contas || []).find(x => x.id === m.account));
  return f && dados?.config?.cartaoNoVencimento ? Math.min(ultimo, f.vence) : ultimo;
}
function mesesDisponiveis() {
  const s = new Set(movs().map(m => mesDe(m)));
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
  const doMes = movs().filter(m => mesDe(m) === ym);
  const receitas = doMes.filter(m => m.kind === 'income').reduce((s,m) => s + (+m.amount||0), 0);
  const despesas = -doMes.filter(m => m.kind === 'expense').reduce((s,m) => s + valorMes(m), 0);
  return { receitas, despesas, saldo: receitas - despesas, qtd: doMes.length, doMes };
}

