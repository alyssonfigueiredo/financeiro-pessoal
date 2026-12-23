// Saldos: o _worker.js real com SQLite por baixo e o banco simulado.
// Uso: node testes-saldos.mjs <caminho do _worker.js>
import { pathToFileURL } from 'node:url';
const { DatabaseSync } = await import('node:sqlite');
const worker = (await import(pathToFileURL(process.argv[2]).href)).default;
const sqlite = new DatabaseSync(':memory:');
const DB = {
  prepare: sql => { const s = { args: [], bind(...a) { s.args = a; return s; },
    async run() { const r = sqlite.prepare(sql).run(...s.args); return { meta: { changes: Number(r.changes) } }; },
    async all() { return { results: sqlite.prepare(sql).all(...s.args) }; },
    async first() { return sqlite.prepare(sql).get(...s.args) || null; } }; return s; },
  batch: async ss => { const out = []; for (const s of ss) out.push(await s.run()); return out; } };
const env = { DB, EMAIL_PERMITIDO: 'dono@exemplo.com', PLUGGY_CLIENT_ID: 'id', PLUGGY_CLIENT_SECRET: 'segredo',
  ASSETS: { fetch: async () => new Response('app') } };
let contasDoBanco = [], investimentos = [];
globalThis.fetch = async url => {
  const u = String(url), j = o => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });
  if (u.endsWith('/auth')) return j({ apiKey: 'chave' });
  if (u.includes('/items/')) return j({ connector: { name: 'Banco Exemplo' } });
  if (u.includes('/accounts?')) return j({ results: contasDoBanco });
  if (u.includes('/investments?')) { if (investimentos === 'erro') return new Response('{}', { status: 500 }); return j({ results: investimentos, page: 1, total: investimentos.length, totalPages: 1 }); }
  if (u.includes('/transactions')) return j({ results: [], next: null });
  return j({});
};
const chamar = async (p, corpo) => {
  const r = await worker.fetch(new Request('https://app.exemplo.com' + p, { method: corpo ? 'POST' : 'GET',
    headers: { 'cf-access-authenticated-user-email': 'dono@exemplo.com', 'content-type': 'application/json' },
    body: corpo ? JSON.stringify(corpo) : undefined }), env);
  return { status: r.status, ...(await r.json().catch(() => ({}))) };
};
let falhas = 0;
const confere = (n, ok, d) => { console.log((ok ? 'OK ' : 'FALHOU ') + n + (ok || d === undefined ? '' : ' -> ' + JSON.stringify(d))); if (!ok) falhas++; };
let r = await chamar('/api/saldos');
confere('sem sincronizar ainda, /api/saldos responde lista vazia', r.status === 200 && r.ok && r.saldos.length === 0, r);
sqlite.prepare("INSERT INTO itens (item_id, nome, created_at) VALUES ('item1', 'Banco Exemplo', '2026-12-01')").run();
contasDoBanco = [
  { id: 'a1', name: 'Conta Corrente', type: 'BANK', subtype: 'CHECKING_ACCOUNT', number: '0001', balance: 1500.5 },
  { id: 'a2', name: 'Poupança', type: 'BANK', subtype: 'SAVINGS_ACCOUNT', number: '0001', balance: 300 },
  { id: 'a3', name: 'GOLD', type: 'CREDIT', number: '1234', balance: 820.1,
    creditData: { availableCreditLimit: 4000, balanceDueDate: '2026-12-10T03:00:00.000Z', balanceCloseDate: '2026-12-03T03:00:00.000Z' } },
  { id: 'a4', name: 'Sem saldo', type: 'CREDIT', number: '9999', balance: null }];
r = await chamar('/api/sync', { dias: 60 });
confere('sincronização com saldos termina sem erro', r.status === 200 && r.ok, r);
r = await chamar('/api/saldos');
const banco = r.saldos.filter(s => s.tipo === 'BANK'), cartao = r.saldos.filter(s => s.tipo === 'CREDIT');
confere('contas do banco que caem na mesma conta do painel somam; cartão vem à parte com limite e datas; conta sem saldo não entra',
  banco.length === 1 && banco[0].saldo === 1800.5 && cartao.length === 1 && cartao[0].saldo === 820.1 &&
  cartao[0].limite === 4000 && cartao[0].vence === '2026-12-10T03:00:00.000Z' && cartao[0].fecha === '2026-12-03T03:00:00.000Z' && Boolean(cartao[0].at), r.saldos);
contasDoBanco[0].balance = 1000;
await chamar('/api/sync', { dias: 60 });
r = await chamar('/api/saldos');
confere('nova sincronização troca o saldo, sem duplicar a conta',
  r.saldos.length === 2 && r.saldos.find(s => s.tipo === 'BANK').saldo === 1300, r.saldos);
investimentos = [{ id: 'i1', name: 'CDB', type: 'FIXED_INCOME', balance: 5000.25, status: 'ACTIVE' }, { id: 'i2', name: 'Fundo', type: 'MUTUAL_FUND', balance: 1200, status: null },
  { id: 'i3', name: 'Resgatado', type: 'FIXED_INCOME', balance: 999, status: 'TOTAL_WITHDRAWAL' }, { id: 'i4', name: 'Sem saldo', type: 'OTHER', balance: null }];
await chamar('/api/sync', { dias: 60 });
r = await chamar('/api/saldos');
const inv = r.saldos.filter(s => s.tipo === 'INVEST');
confere('investimentos: um total por instituição (6.200,25), sem o resgatado e sem o que não tem saldo; contas e cartão continuam iguais',
  inv.length === 1 && inv[0].saldo === 6200.25 && inv[0].nome === 'Banco Exemplo' && r.saldos.length === 3 && r.saldos.find(s => s.tipo === 'BANK').saldo === 1300, r.saldos);
investimentos = 'erro';
r = await chamar('/api/sync', { dias: 60 });
confere('banco que recusa a consulta de investimentos não derruba a sincronização', r.status === 200 && r.ok, r);
const anon = await worker.fetch(new Request('https://app.exemplo.com/api/saldos'), env);
confere('sem login, /api/saldos não entrega nada', anon.status !== 200, anon.status);
console.log(falhas ? falhas + ' falha(s)' : 'Tudo passou');
process.exit(falhas ? 1 : 0);
