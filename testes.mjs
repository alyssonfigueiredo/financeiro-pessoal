// Testes do pacote genérico: Modo Muse, classificação e privacidade.
// Rode com: node testes.mjs
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
const worker = (await import('./_worker.js')).default;

const tabelas = { estado: null, regras: [] };
function stmt(sql) {
  return { args: [], bind(...a) { this.args = a; return this; },
    async run() {
      if (sql.includes('INSERT OR REPLACE INTO estado')) tabelas.estado = { json: this.args[0], updated_at: this.args[1] };
      else if (sql.includes('INSERT INTO regras_muse')) tabelas.regras.push({ id: tabelas.regras.length + 1, padrao: this.args[0], category: this.args[1], kind: this.args[2], created_at: this.args[3] });
      return { meta: { changes: 1 } };
    },
    async first() {
      if (sql.includes('FROM estado')) return tabelas.estado;
      if (sql.includes('COUNT(*)')) return { n: 0 };
      return null;
    },
    async all() {
      if (sql.includes('FROM regras_muse')) return { results: tabelas.regras };
      return { results: [] };
    } };
}
const db = { prepare: stmt, batch: async (ss) => Promise.all(ss.map(s => s.run())) };
const env = { DB: db, EMAIL_PERMITIDO: 'dono@exemplo.com', MUSE_TOKEN: 'chave-teste-123',
  ASSETS: { fetch: async () => new Response('app') } };
const req = (path, opts = {}) => new Request('https://app.exemplo.com' + path, opts);
let falhas = 0;
const confere = (nome, ok) => { console.log((ok ? 'OK  ' : 'FALHOU ') + nome); if (!ok) falhas++; };

let r = await worker.fetch(req('/api/muse/resumo'), env);
confere('Muse sem token recebe 401', r.status === 401);
r = await worker.fetch(req('/api/muse/resumo', { headers: { authorization: 'Bearer errada' } }), env);
confere('Muse com token errado recebe 401', r.status === 401);
const estado = { config: { categorias_e_orcamentos: [{ id: 'mercado', budget: 1200 }] },
  movimentacoes: [
    { date: '2026-12-05', desc: 'SALARIO', amount: 10000, kind: 'income', category: 'receita' },
    { date: '2026-12-06', desc: 'SUPERMERCADO X', amount: -500, kind: 'expense', category: 'mercado' },
    { date: '2026-12-07', desc: 'LOJA Y', amount: -200, kind: 'expense', category: 'outros' },
    { date: '2026-11-07', desc: 'LOJA Y', amount: -999, kind: 'expense', category: 'outros' } ] };
r = await worker.fetch(req('/api/estado', { method: 'POST',
  headers: { 'cf-access-authenticated-user-email': 'dono@exemplo.com', 'content-type': 'application/json' },
  body: JSON.stringify(estado) }), env);
confere('app envia estado classificado', r.status === 200);
r = await worker.fetch(req('/api/estado', { method: 'POST', body: '{}' }), env);
confere('estado sem Access recebe 403', r.status === 403);
r = await worker.fetch(req('/api/muse/resumo?mes=2026-12', { headers: { authorization: 'Bearer chave-teste-123' } }), env);
const resumo = await r.json();
confere('resumo: receitas 10000, despesas 700, saldo 9300',
  resumo.receitas === 10000 && resumo.despesas === 700 && resumo.saldo === 9300);
confere('resumo: mercado 500 e orçamento 1200',
  resumo.porCategoria.mercado === 500 && resumo.orcamentos.mercado === 1200);
r = await worker.fetch(req('/api/muse/movimentacoes?mes=2026-12&categoria=outros',
  { headers: { authorization: 'Bearer chave-teste-123' } }), env);
const lista = await r.json();
confere('movimentações de Outros em dezembro: 1', lista.movimentacoes.length === 1);
r = await worker.fetch(req('/api/muse/regras', { method: 'POST',
  headers: { authorization: 'Bearer chave-teste-123', 'content-type': 'application/json' },
  body: JSON.stringify({ padrao: 'loja y', category: 'compras', kind: 'expense' }) }), env);
confere('Muse cria regra', r.status === 200);
r = await worker.fetch(req('/api/regras', { headers: { 'cf-access-authenticated-user-email': 'dono@exemplo.com' } }), env);
const regras = await r.json();
confere('app baixa a regra criada', regras.regras.length === 1 && regras.regras[0].category === 'compras');
r = await worker.fetch(req('/api/muse/regras', { method: 'POST',
  headers: { authorization: 'Bearer chave-teste-123', 'content-type': 'application/json' },
  body: JSON.stringify({ padrao: 'x' }) }), env);
confere('regra sem categoria recebe 400', r.status === 400);

const html = fs.readFileSync('./index.html', 'utf8');
const script = html.match(/<script>([\s\S]*)<\/script>/)[1];
const trecho = script.slice(script.indexOf('const normDesc'), script.indexOf('async function apiSync'));
let dados = { config: { categorias_e_orcamentos: [], catRules: {} }, regrasMuse: [{ padrao: 'loja y', category: 'compras', kind: 'expense' }] };
const categorias = () => dados.config.categorias_e_orcamentos;
eval(trecho + ';globalThis.classificar=classificar;globalThis.dadosPadrao=dadosPadrao;');
const { classificar, dadosPadrao } = globalThis;
confere('regra do Muse classifica LOJA Y como compras',
  classificar({ desc: 'LOJA Y CENTRO', amount: -50, account: 'c6' }).category === 'compras');
confere('pagamento de fatura é neutro',
  classificar({ desc: 'PGTO FAT CARTAO', amount: -3000, account: 'c6' }).kind === 'neutral');
confere('parcela antiga no cartão é neutra',
  classificar({ desc: 'LOJA Z', amount: -100, account: 'c6cc_1234', parc: '3/10' }).kind === 'neutral');
confere('compra nova no cartão é despesa',
  classificar({ desc: 'LOJA Z', amount: -100, account: 'c6cc_1234', parc: '1/10' }).kind === 'expense');
const padrao = dadosPadrao();
confere('dados padrão têm categorias e conta manual',
  padrao.config.categorias_e_orcamentos.length >= 15 && padrao.config.contas[0].id === 'manual');
confere('sem nomes pessoais no pacote',
  !/janser|xana|6407|leandro/i.test(html + fs.readFileSync('./_worker.js', 'utf8')) &&
  !/alysson/i.test((html + fs.readFileSync('./_worker.js', 'utf8')).replaceAll('alyssonfigueiredo/financeiro-pessoal', '')));
confere('todas as telas existem',
  ['telaVazia','telaInicio','telaMovs','telaCartoes','telaAjustes']
    .every(f => script.includes('function ' + f)));
// Regressão: aparelho vazio (usuário novo, sem histórico para importar)
// sincroniza e recebe as movimentações que já estão no servidor. Executa
// o sincronizarAgora de verdade, com DOM e rede simulados.
const trechoSync = script.slice(script.indexOf('const normDesc'),
  script.indexOf('async function mostrarStatusSync'));
const $ = () => null;
const movs = () => dados?.movimentacoes || [];
const contas = () => dados.config.contas;
const salvar = async () => {};
const render = () => {};
globalThis.alert = () => {};
const noServidor = [
  { id: 'srv-1', date: '2026-12-20', desc: 'SUPERMERCADO X', amount: -120.5,
    account: 'conta_639a20', account_name: 'Conta', category: null, parc: null },
  { id: 'srv-2', date: '2026-12-21', desc: 'SALARIO', amount: 5000,
    account: 'c6', account_name: 'C6', category: null, parc: null } ];
globalThis.fetch = async (rota) => new Response(JSON.stringify(
  rota.startsWith('/api/movimentacoes') ? { ok: true, movimentacoes: noServidor } :
  rota === '/api/sync' ? { ok: true, novas: 0, contas: ['conta_639a20', 'c6'] } :
  rota === '/api/regras' ? { ok: true, regras: [] } : { ok: true }),
  { headers: { 'content-type': 'application/json' } });
dados = null;
eval(trechoSync + ';globalThis.sincronizarAgora = sincronizarAgora;');
const entraram = await globalThis.sincronizarAgora(true);
confere('aparelho vazio recebe as movimentações do servidor',
  entraram === 2 && dados.movimentacoes.length === 2 &&
  dados.config.contas.some(c => c.id === 'conta_639a20'));
const repetidas = await globalThis.sincronizarAgora(true);
confere('sincronizar de novo não duplica', repetidas === 0 && dados.movimentacoes.length === 2);
confere('sem mensagem de importar histórico no caminho da sincronização',
  !html.includes('Importe o histórico neste aparelho'));

// Regressão: o bypass do Modo Muse fica numa aplicação do Access separada,
// nunca na aplicação do app (onde liberaria a raiz sem login). Prova a
// estrutura que o instalador monta, sem chamar a API do Cloudflare.
const appsAccess = JSON.parse(execFileSync('python3', ['-c',
  "import instalar, json; print(json.dumps(instalar.montar_apps_access(" +
  "'dono@exemplo.com', 'app.pages.dev', True)))"],
  { encoding: 'utf8' }));
confere('instalador cria duas aplicações do Access', appsAccess.length === 2);
confere('aplicação do app: só allow do dono, produção e previews, sem bypass',
  appsAccess[0].policies.every(p => p.decision === 'allow') &&
  appsAccess[0].destinations.map(d => d.uri).join(',') === 'app.pages.dev,*.app.pages.dev');
confere('bypass só na aplicação separada, destino só api/muse',
  appsAccess[1].policies.every(p => p.decision === 'bypass') &&
  appsAccess[1].destinations.length === 1 &&
  appsAccess[1].destinations[0].uri === 'app.pages.dev/api/muse');

confere('layout fintech: hero, curva SVG, carrossel, folha e navegação em pílula',
  ['class="hero"','graficoCurvaMes(mesAtual)','contas-carrossel','class="folha"','border-radius:99px;background:rgba(18,41,58,.97)']
    .every(trecho => html.includes(trecho)));
confere('layout fintech: receitas, despesas, categorias e contas seguem clicáveis',
  ['hero-kpi clicavel','catrow clicavel','conta-card clicavel','mov-recente']
    .every(trecho => html.includes(trecho)));

console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo passou');
process.exit(falhas ? 1 : 0);
