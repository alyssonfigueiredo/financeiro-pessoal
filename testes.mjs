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

// Atualização com um toque: GitHub e Cloudflare simulados.
const TOKEN_TESTE = 'token-cf-secreto-de-teste';
function cenarioAtualizacao({ tag = 'v1.10.0', cfErro = false } = {}) {
  const chamadas = [];
  const arquivos = {
    'index.html': "<html><script>const VERSAO_APP = '1.10.0';</script></html>",
    'manifest.webmanifest': '{}', 'sw.js': '// sw novo',
    'icons/icon-192.png': 'PNG192', 'icons/icon-512.png': 'PNG512',
    'icons/apple-touch-icon.png': 'PNG180',
    '_worker.js': "const VERSAO_ATUAL = '1.10.0'; export default {};",
    '_headers': '/*\n  X-Content-Type-Options: nosniff\n' };
  globalThis.fetch = async (url, opcoes = {}) => {
    const u = String(url);
    chamadas.push({ url: u, metodo: opcoes.method || 'GET',
      auth: opcoes.headers?.Authorization || '', corpo: opcoes.body });
    const jsonRes = (obj, status = 200) => new Response(JSON.stringify(obj),
      { status, headers: { 'content-type': 'application/json' } });
    if (u.includes('api.github.com/repos/alyssonfigueiredo/financeiro-pessoal/releases/latest'))
      return jsonRes({ tag_name: tag, html_url: 'https://github.com/x/releases/tag/' + tag });
    if (u.startsWith('https://raw.githubusercontent.com/alyssonfigueiredo/financeiro-pessoal/' + tag + '/')) {
      const caminho = u.split('/' + tag + '/')[1];
      if (!(caminho in arquivos)) return new Response('nao achei', { status: 404 });
      return new Response(arquivos[caminho]);
    }
    if (u.includes('api.cloudflare.com')) {
      if (cfErro) return jsonRes({ success: false,
        errors: [{ message: 'Authentication error com ' + TOKEN_TESTE }] }, 403);
      if (u.endsWith('/upload-token')) return jsonRes({ success: true, result: { jwt: 'jwt-upload' } });
      if (u.endsWith('/pages/assets/check-missing')) {
        const hashes = JSON.parse(opcoes.body).hashes;
        return jsonRes({ success: true, result: hashes.slice(0, 2) });
      }
      if (u.endsWith('/pages/assets/upload') || u.endsWith('/pages/assets/upsert-hashes'))
        return jsonRes({ success: true, result: {} });
      if (u.endsWith('/deployments'))
        return jsonRes({ success: true, result: { id: 'dep-1', environment: 'production', url: 'https://x.pages.dev' } });
      if (u.includes('/pages/projects/'))
        return jsonRes({ success: true, result: { name: 'meu-financeiro', production_branch: 'main' } });
    }
    return new Response('rota inesperada: ' + u, { status: 500 });
  };
  return chamadas;
}
const envAtualizacao = { ...env, CF_API_TOKEN: TOKEN_TESTE,
  CF_ACCOUNT_ID: 'conta123', CF_PAGES_PROJECT: 'meu-financeiro' };
const cabecalhoDono = { 'cf-access-authenticated-user-email': 'dono@exemplo.com' };

cenarioAtualizacao();
r = await worker.fetch(req('/api/atualizacao', { headers: cabecalhoDono }), env);
let infoAtualizacao = await r.json();
confere('sem token: confere versão, configurado=false, sem publicar',
  infoAtualizacao.temNova === true && infoAtualizacao.configurado === false &&
  infoAtualizacao.versaoAtual === '1.9.0' && infoAtualizacao.versaoDisponivel === '1.10.0');
r = await worker.fetch(req('/api/atualizar', { method: 'POST', headers: cabecalhoDono, body: '{}' }), env);
confere('sem token: atualizar recusa com instrução e sem expor segredo',
  r.status === 502 && (await r.text()).includes('CF_API_TOKEN'));
r = await worker.fetch(req('/api/atualizacao'), envAtualizacao);
confere('atualização sem Access recebe 403', r.status === 403);

const chamadasJa = cenarioAtualizacao({ tag: 'v1.9.0' });
r = await worker.fetch(req('/api/atualizar', { method: 'POST', headers: cabecalhoDono, body: '{}' }), envAtualizacao);
infoAtualizacao = await r.json();
confere('já atualizado: não chama o Cloudflare',
  infoAtualizacao.jaAtualizado === true &&
  !chamadasJa.some(c => c.url.includes('api.cloudflare.com')));

const chamadasNova = cenarioAtualizacao();
r = await worker.fetch(req('/api/atualizar', { method: 'POST', headers: cabecalhoDono, body: '{}' }), envAtualizacao);
const textoNova = await r.text();
infoAtualizacao = JSON.parse(textoNova);
const depChamada = chamadasNova.find(c => c.url.endsWith('/deployments'));
const manifestDep = depChamada ? JSON.parse(depChamada.corpo.get('manifest')) : {};
confere('versão nova: deploy publicado em produção a partir da tag oficial',
  infoAtualizacao.atualizado === true && infoAtualizacao.para === '1.10.0' &&
  infoAtualizacao.ambiente === 'production' &&
  chamadasNova.filter(c => c.url.startsWith('https://raw.githubusercontent.com/'))
    .every(c => c.url.includes('/alyssonfigueiredo/financeiro-pessoal/v1.10.0/')));
confere('deploy leva manifest com hash blake3 certo, _worker.js e _headers',
  /^[0-9a-f]{32}$/.test(manifestDep['/index.html'] || '') &&
  Object.keys(manifestDep).length === 6 &&
  depChamada.corpo.get('_worker.js') !== null &&
  depChamada.corpo.get('_headers') !== null &&
  depChamada.corpo.get('branch') === 'main');
confere('só os arquivos que faltavam sobem, com JWT de upload',
  infoAtualizacao.arquivosEnviados === 2 &&
  chamadasNova.find(c => c.url.endsWith('/pages/assets/upload')).auth === 'Bearer jwt-upload' &&
  depChamada.auth === 'Bearer ' + TOKEN_TESTE);
confere('token não aparece na resposta da atualização', !textoNova.includes(TOKEN_TESTE));

cenarioAtualizacao({ cfErro: true });
r = await worker.fetch(req('/api/atualizar', { method: 'POST', headers: cabecalhoDono, body: '{}' }), envAtualizacao);
const textoErro = await r.text();
confere('erro do Cloudflare vira mensagem legível sem o token',
  r.status === 502 && textoErro.includes('Cloudflare recusou') && !textoErro.includes(TOKEN_TESTE));

const envInstalador = JSON.parse(execFileSync('python3', ['-c',
  "import instalar, json; print(json.dumps(instalar.montar_env_atualizacao(" +
  "{'production': {'env_vars': {'EMAIL_PERMITIDO': {'type': 'plain_text', 'value': 'dono@exemplo.com'}}, " +
  "'d1_databases': {'DB': {'id': 'banco1'}}}, 'preview': {}}, 'conta123', 'meu-financeiro')))"],
  { encoding: 'utf8' }));
confere('instalador mescla variáveis de atualização preservando o resto',
  envInstalador.production.env_vars.CF_ACCOUNT_ID.value === 'conta123' &&
  envInstalador.production.env_vars.CF_PAGES_PROJECT.value === 'meu-financeiro' &&
  envInstalador.production.env_vars.EMAIL_PERMITIDO.value === 'dono@exemplo.com' &&
  envInstalador.production.d1_databases.DB.id === 'banco1' &&
  envInstalador.preview.env_vars.CF_ACCOUNT_ID.value === 'conta123');
confere('interface de atualização com estados visíveis nos Ajustes',
  ['id="atualizar-app"','Atualizar agora','Conferindo se tem versão nova',
   'Não feche o app','Feche e reabra o app','CF_API_TOKEN']
    .every(trecho => html.includes(trecho)));

// Automações v1.8: webhook, backup, resumo semanal, parser, previsão,
// duplicatas, retroativo/desfazer, categorias e atualização opt-in.
tabelas.backups = []; tabelas.syncLog = []; tabelas.itens = [];
const stmtOriginal = db.prepare;
db.prepare = (sql) => {
  const base = stmtOriginal(sql);
  const runOriginal = base.run.bind(base);
  base.run = async () => {
    if (sql.includes('INSERT INTO backups')) {
      tabelas.backups.push({ id: tabelas.backups.length + 1, json: base.args[0],
        movimentacoes: base.args[1], created_at: base.args[2] });
      return { meta: { changes: 1 } };
    }
    if (sql.includes('DELETE FROM backups')) return { meta: { changes: 0 } };
    if (sql.includes('INSERT INTO sync_log')) {
      tabelas.syncLog.push({ at: base.args[0], novas: base.args[1], detalhe: base.args[2] });
      return { meta: { changes: 1 } };
    }
    return runOriginal();
  };
  const firstOriginal = base.first.bind(base);
  base.first = async () => {
    if (sql.includes('FROM backups WHERE id')) return tabelas.backups.find(b => b.id === base.args[0]) || null;
    if (sql.includes("detalhe LIKE 'webhook%'")) {
      const w = tabelas.syncLog.filter(x => x.detalhe.startsWith('webhook'));
      return w.length ? { at: w[w.length - 1].at, novas: w[w.length - 1].novas } : null;
    }
    return firstOriginal();
  };
  const allOriginal = base.all.bind(base);
  base.all = async () => {
    if (sql.includes('FROM backups')) return { results: [...tabelas.backups].reverse() };
    if (sql.includes('FROM itens')) return { results: tabelas.itens };
    return allOriginal();
  };
  return base;
};
const cabecalhoDonoAuto = { 'cf-access-authenticated-user-email': 'dono@exemplo.com', 'content-type': 'application/json' };
r = await worker.fetch(req('/api/backups', { method: 'POST', headers: cabecalhoDonoAuto,
  body: JSON.stringify({ dados: estado }) }), env);
confere('backup guardado no servidor', r.status === 200 && tabelas.backups.length === 1);
r = await worker.fetch(req('/api/backups', { headers: cabecalhoDonoAuto }), env);
const listaBackups = await r.json();
confere('backups listados com contagem', listaBackups.backups.length === 1 && listaBackups.backups[0].movimentacoes === 4);
r = await worker.fetch(req('/api/backups/1', { headers: cabecalhoDonoAuto }), env);
const backupLido = await r.json();
confere('backup restaurável traz os dados', backupLido.dados.movimentacoes.length === 4);
r = await worker.fetch(req('/api/backups', { method: 'POST', body: '{}' }), env);
confere('backup sem Access recebe 403', r.status === 403);
r = await worker.fetch(req('/api/muse/resumo-semanal',
  { headers: { authorization: 'Bearer chave-teste-123' } }), env);
const semanal = await r.json();
confere('resumo semanal do Modo Muse responde com previsão',
  semanal.ok === true && typeof semanal.previsaoFimDoMes.saldoPrevisto === 'number' &&
  Array.isArray(semanal.maioresGastos) && Array.isArray(semanal.alertas));
// Webhook: sem secret configurado, sincroniza conexões vinculadas (Pluggy simulado).
globalThis.fetch = async (url) => {
  const u = String(url);
  const jsonRes = (obj) => new Response(JSON.stringify(obj), { headers: { 'content-type': 'application/json' } });
  if (u.endsWith('/auth')) return jsonRes({ apiKey: 'chave-pluggy' });
  if (u.includes('/items/')) return jsonRes({ connector: { name: 'Banco Exemplo' } });
  if (u.includes('/accounts?')) return jsonRes({ results: [{ id: 'acc1', name: 'Conta', type: 'BANK' }] });
  if (u.includes('/transactions')) return jsonRes({ results: [
    { id: 'tx-webhook-1', date: new Date().toISOString(), type: 'DEBIT', amount: 42,
      description: 'COMPRA WEBHOOK', category: 'Shopping' }], next: null });
  return jsonRes({});
};
tabelas.itens = [{ item_id: 'item1', nome: 'Banco Exemplo' }];
const envWebhook = { ...env, PLUGGY_CLIENT_ID: 'id-teste', PLUGGY_CLIENT_SECRET: 'segredo-teste' };
r = await worker.fetch(req('/api/webhook/pluggy', { method: 'POST',
  headers: { 'content-type': 'application/json' }, body: JSON.stringify({ event: 'transactions/created' }) }), envWebhook);
const webhookResposta = await r.json();
confere('webhook dispara sincronização das conexões vinculadas',
  webhookResposta.ok === true && webhookResposta.sincronizado === true &&
  tabelas.syncLog.some(x => x.detalhe.startsWith('webhook')));
r = await worker.fetch(req('/api/webhook/pluggy', { method: 'POST',
  headers: { 'content-type': 'application/json' }, body: '{}' }), envWebhook);
confere('webhook repetido em menos de 2 minutos é ignorado',
  (await r.json()).ignorado !== undefined);
r = await worker.fetch(req('/api/webhook/pluggy', { method: 'POST', body: '{}' }),
  { ...envWebhook, PLUGGY_WEBHOOK_SECRET: 'segredo-webhook' });
confere('webhook com secret configurado exige o segredo', r.status === 401);

// Funções do app: parser de boleto, avisos, previsão, retroativo, categorias.
const trechoAuto = script.slice(script.indexOf('/* ---------- automações'),
  script.indexOf('function htmlAutomacoesAjustes'));
const fmtTeste = v => 'R$ ' + v.toFixed(2);
let dadosAuto = { config: { contas: [{ id: 'c6', name: 'C6', type: 'Conta corrente' }],
    categorias_e_orcamentos: [
      { id: 'mercado', name: 'Mercado', color: '#111', budget: 100, kw: ['mercado'] },
      { id: 'outros', name: 'Outros', color: '#999', budget: 0, kw: [] } ], catRules: {} },
  movimentacoes: [
    { id: 'a1', date: '2026-12-20', desc: 'MERCADO X', amount: -90, account: 'c6', category: 'mercado', kind: 'expense' },
    { id: 'a2', date: '2026-12-21', desc: 'MERCADO X', amount: -90, account: 'c6', category: 'outros', kind: 'expense' },
    { id: 'a3', date: '2026-12-10', desc: 'STREAMING Y', amount: -30, account: 'c6', category: 'outros', kind: 'expense' },
    { id: 'a4', date: '2026-11-10', desc: 'STREAMING Y', amount: -20, account: 'c6', category: 'outros', kind: 'expense' },
    { id: 'a5', date: '2026-10-10', desc: 'STREAMING Y', amount: -20, account: 'c6', category: 'outros', kind: 'expense' } ] };
globalThis.dados = dadosAuto;
const contextoAuto = `
  const dadosRef = () => globalThis.dados;
  var dados = globalThis.dados;
  const movs = () => dados.movimentacoes;
  const contas = () => dados.config.contas;
  const categorias = () => dados.config.categorias_e_orcamentos;
  const catPorId = id => categorias().find(c => c.id === id);
  const nomeCat = id => catPorId(id)?.name || id;
  const fmt = ${fmtTeste.toString()};
  const esc = s => String(s ?? '');
  const normDesc = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').trim();
  const MESES = ['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
  const rotuloMes = ym => MESES[+ym.slice(5) - 1] + ' de ' + ym.slice(0, 4);
  let mesAtual = '2026-12';
  const resumoMes = ym => { const doMes = movs().filter(m => String(m.date).startsWith(ym));
    const receitas = doMes.filter(m => m.kind === 'income').reduce((s, m) => s + (+m.amount || 0), 0);
    const despesas = -doMes.filter(m => m.kind === 'expense').reduce((s, m) => s + (+m.amount || 0), 0);
    return { receitas, despesas, saldo: receitas - despesas, qtd: doMes.length, doMes }; };
  const salvar = async () => {};
`;
eval(contextoAuto + trechoAuto + `
  ;globalThis.auto = { extrairBoleto, detectarAvisos, previsaoMes, aplicarRetroativo,
    desfazerRetroativo, criarCategoria, editarCategoria, excluirCategoria, pessoasPix };`);
const boleto = globalThis.auto.extrairBoleto(
  'Energia Elétrica Exemplo\nValor do documento: R$ 1.234,56\nVencimento: 10/01/2027\nPague pelo Pix');
confere('parser de boleto acha valor, vencimento e descrição',
  boleto.valor === 1234.56 && boleto.vencimento === '2027-01-10' && /Energia/.test(boleto.descricao));
const avisosAuto = globalThis.auto.detectarAvisos();
confere('avisos detectam duplicata provável e assinatura que aumentou',
  avisosAuto.some(a => a.titulo === 'Duplicata provável') &&
  avisosAuto.some(a => a.titulo === 'Cobrança recorrente aumentou'));
confere('avisos detectam orçamento acima de 80%',
  avisosAuto.some(a => /Orçamento/.test(a.titulo)));
const previsaoAuto = globalThis.auto.previsaoMes('2026-12');
confere('previsão calcula ritmo e faixa sem inventar receita',
  previsaoAuto.ritmo > 0 && previsaoAuto.faixaBaixa <= previsaoAuto.previsto &&
  previsaoAuto.faixaAlta >= previsaoAuto.previsto);
const mudaramAuto = await globalThis.auto.aplicarRetroativo(dadosAuto.movimentacoes[0], 'mercado', 'expense');
confere('correção retroativa muda as parecidas', mudaramAuto === 1 &&
  dadosAuto.movimentacoes[1].category === 'mercado');
const desfeitasAuto = await globalThis.auto.desfazerRetroativo();
confere('desfazer volta a classificação anterior', desfeitasAuto === 1 &&
  dadosAuto.movimentacoes[1].category === 'outros');
const categoriaNova = globalThis.auto.criarCategoria('Pets', '#ff8800', 300);
confere('categoria nova criada com cor e orçamento e aparece nos seletores',
  categoriaNova.id === 'pets' && categoriaNova.budget === 300 &&
  dadosAuto.config.categorias_e_orcamentos.some(c => c.id === 'pets'));
dadosAuto.movimentacoes[1].category = 'pets';
globalThis.auto.editarCategoria('pets', 'Animais', '#00ff88', 450);
confere('categoria renomeada com nova cor e orçamento',
  dadosAuto.config.categorias_e_orcamentos.find(c => c.id === 'pets').name === 'Animais' &&
  dadosAuto.config.categorias_e_orcamentos.find(c => c.id === 'pets').budget === 450);
const movidasAuto = globalThis.auto.excluirCategoria('pets');
confere('excluir categoria move movimentações para Outros', movidasAuto === 1 &&
  dadosAuto.movimentacoes[1].category === 'outros' &&
  !dadosAuto.config.categorias_e_orcamentos.some(c => c.id === 'pets'));
confere('interface de categorias e automações nos Ajustes',
  ['id="cat-criar"','Nova categoria','id="auto-atualizacao"','id="boleto-ler"',
   'id="backup-agora"','/api/webhook/pluggy','Previsão até o fim do mês','Resumo da semana']
    .every(trecho => html.includes(trecho)));
confere('atualização automática ligada por padrão, com trava contra loop',
  html.includes('atualizacaoAutomatica = true') &&
  html.includes('24 * 3600000') &&
  html.includes('tentativaAtualizacao === r.versaoDisponivel') &&
  html.includes('/api/voltar'));


confere('tour guiado: passos cobrem bancos, categorias, backup e Modo Muse',
  ['Conecte seus bancos','Sincronizar','Saldo e gráfico do mês','Receitas e despesas tocáveis',
   'Corrigir classificação','Suas categorias','Cartões','Backup','Atualização do app','Modo Muse',
   'Pular tour','Avançar','Voltar','Concluir','Ver tour de novo']
    .every(trecho => html.includes(trecho)));
confere('tour guiado: marca de concluído no aparelho e não bloqueia navegação',
  html.includes("localStorage.setItem(TOUR_MARCA") &&
  html.includes('tourConcluido = true') &&
  html.includes('pointer-events:none') &&
  html.includes('iniciarTour(false)'));

// Planejamento v1.9: metas, simulador, calendário, relatório, fora do
// padrão, fatura, orçamento sugerido, fechamento, exportação, viagem, divisão.
r = await worker.fetch(req('/api/muse/relatorio-mensal?mes=2026-12',
  { headers: { authorization: 'Bearer ' + 'chave-teste-123' } }), env);
const relatorioWorker = await r.json();
confere('Modo Muse: relatório mensal com comparativo e sugestões',
  relatorioWorker.saldo === 9300 && relatorioWorker.anterior.saldo === -999 &&
  relatorioWorker.mudancas.length >= 1 && relatorioWorker.sugestoes.length >= 1);
r = await worker.fetch(req('/api/muse/relatorio-mensal?mes=2026-12'), env);
confere('relatório mensal sem token recebe 401', r.status === 401);

const trechoPlan = script.slice(script.indexOf('/* ---------- planejamento'),
  script.indexOf('/* ---------- tour guiado'));
let dadosPlan = { config: { contas: [
      { id: 'c6', name: 'C6', type: 'Conta corrente' },
      { id: 'c6cc_1', name: 'Cartão C6', type: 'Cartão de crédito', fechamentoDia: 28, vencimentoDia: 5 } ],
    categorias_e_orcamentos: [
      { id: 'mercado', name: 'Mercado', color: '#111', budget: 100, kw: [] },
      { id: 'outros', name: 'Outros', color: '#999', budget: 0, kw: [] } ], catRules: {} },
  movimentacoes: [
    { id: 'p1', date: '2026-09-05', desc: 'SALARIO', amount: 8000, account: 'c6', category: 'outros', kind: 'income' },
    { id: 'p2', date: '2026-10-05', desc: 'SALARIO', amount: 8000, account: 'c6', category: 'outros', kind: 'income' },
    { id: 'p3', date: '2026-11-05', desc: 'SALARIO', amount: 8000, account: 'c6', category: 'outros', kind: 'income' },
    { id: 'p4', date: '2026-12-05', desc: 'SALARIO', amount: 8000, account: 'c6', category: 'outros', kind: 'income' },
    { id: 'p5', date: '2026-09-10', desc: 'MERCADO A', amount: -400, account: 'c6', category: 'mercado', kind: 'expense' },
    { id: 'p6', date: '2026-10-10', desc: 'MERCADO A', amount: -500, account: 'c6', category: 'mercado', kind: 'expense' },
    { id: 'p7', date: '2026-11-10', desc: 'MERCADO A', amount: -600, account: 'c6', category: 'mercado', kind: 'expense' },
    { id: 'p8', date: '2026-12-10', desc: 'MERCADO A', amount: -450, account: 'c6', category: 'mercado', kind: 'expense' },
    { id: 'p9', date: '2026-12-11', desc: 'MERCADO B', amount: -420, account: 'c6', category: 'mercado', kind: 'expense' },
    { id: 'p10', date: '2026-12-12', desc: 'MERCADO C', amount: -480, account: 'c6', category: 'mercado', kind: 'expense' },
    { id: 'p11', date: '2026-12-13', desc: 'MERCADO D', amount: -440, account: 'c6', category: 'mercado', kind: 'expense' },
    { id: 'p12', date: '2026-12-14', desc: 'COMPRA GRANDE', amount: -3000, account: 'c6', category: 'mercado', kind: 'expense' },
    { id: 'p13', date: '2026-12-15', desc: 'LOJA PARCELADA', amount: -200, account: 'c6cc_1', category: 'outros', kind: 'expense', parc: '1/4' },
    { id: 'p14', date: '2026-12-20', desc: 'RESTAURANTE VIAGEM', amount: -300, account: 'c6', category: 'outros', kind: 'expense' },
    { id: 'p15', date: '2026-12-21', desc: 'PIX RECEBIDO DE MARIA', amount: 150, account: 'c6', category: 'outros', kind: 'income' } ],
  automacoes: { contasPagar: [{ id: 'cp1', descricao: 'Aluguel', valor: 1800,
    vencimento: '2027-01-10', paga: false }], avisosIgnorados: [] } };
globalThis.dados = dadosPlan;
eval(contextoAuto + `
  const nomeConta = id => contas().find(c => c.id === id)?.name || id;
  const somarMes = (ym, delta) => { const [a, m] = ym.split('-').map(Number);
    const d = new Date(a, m - 1 + delta, 1);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };
` + trechoAuto + trechoPlan + `
  ;globalThis.plan = { criarMeta, progressoMeta, aportarMeta, simularParcelada,
    eventosCalendario, relatorioMensal, detectarForaPadrao, previsaoFatura,
    sugerirOrcamentos, fechamentoMes, gerarCSV, resumoViagem, converterCambio,
    dividirDespesa, textoCobrancaDivisao, baixarDivisoesPix, planejamento };`);
const metaTeste = globalThis.plan.criarMeta('Reserva', 12000, '2027-12-31', 2000);
const progressoTeste = globalThis.plan.progressoMeta(metaTeste);
confere('meta calcula aporte mensal e progresso',
  progressoTeste.falta === 10000 && progressoTeste.aporteMensal > 0 &&
  Math.round(progressoTeste.pct) === 17);
globalThis.plan.aportarMeta(metaTeste.id, 1000);
confere('aporte manual entra no progresso da meta',
  globalThis.plan.progressoMeta(metaTeste).guardado === 3000);
const simTeste = globalThis.plan.simularParcelada(
  { valor: 5000, parcelas: 10, entrada: 1000, mesInicial: '2027-01' });
confere('simulador parcelado mostra impacto mês a mês sem lançar',
  simTeste.mensal === 400 && simTeste.lista.length === 11 &&
  simTeste.lista[10].mes === '2027-10' && dadosPlan.automacoes.contasPagar.length === 1);
const eventosTeste = globalThis.plan.eventosCalendario('2027-01');
confere('calendário traz conta, fatura, parcela e salário previsto',
  eventosTeste.some(e => /Aluguel/.test(e.titulo)) &&
  eventosTeste.some(e => /Fecha a fatura/.test(e.titulo)) &&
  eventosTeste.some(e => /Parcela 2\/4/.test(e.titulo)) &&
  eventosTeste.some(e => /Salário previsto/.test(e.titulo) && e.valor === 8000));
const relatorioTeste = globalThis.plan.relatorioMensal('2026-12');
confere('relatório mensal compara, aponta mudança e sugere por regra',
  relatorioTeste.saldo > 0 && relatorioTeste.mudancas[0].categoria === 'mercado' &&
  relatorioTeste.sugestoes.length >= 1 && relatorioTeste.sugestoes.length <= 3);
confere('gasto fora do padrão detectado com mediana da categoria',
  globalThis.plan.detectarForaPadrao().some(a => a.movId === 'p12'));
dadosPlan.planejamento.limiteFatura = 100;
const faturaTeste = globalThis.plan.previsaoFatura('c6cc_1');
confere('previsão de fatura soma ciclo, projeta e alerta limite',
  faturaTeste.somaAtual === 200 && faturaTeste.projecao >= 200 &&
  faturaTeste.acimaDoLimite === true);
const sugestoesTeste = globalThis.plan.sugerirOrcamentos();
confere('orçamento sugerido usa média dos últimos 3 meses + 10%',
  sugestoesTeste.some(s => s.categoria === 'mercado' && s.sugerido === 550));
const fechamentoTeste = globalThis.plan.fechamentoMes('2026-12');
confere('fechamento confere pendências sem travar edição',
  fechamentoTeste.movimentacoes >= 9 && fechamentoTeste.semCategoria >= 1 &&
  fechamentoTeste.pendencias.length >= 1);
const csvTeste = globalThis.plan.gerarCSV('2026-12');
confere('exportação CSV compatível com Excel traz totais',
  csvTeste.includes('TOTAL RECEITAS') && csvTeste.includes('SALDO DO MÊS') &&
  csvTeste.includes('COMPRA GRANDE'));
const viagemTeste = { destino: 'Teste', inicio: '2026-12-20', fim: '2026-12-22',
  tetoTotal: 250, tetoDiario: 100, cambio: 5.5, ativa: true };
const resumoViagemTeste = globalThis.plan.resumoViagem(viagemTeste);
confere('modo viagem soma gasto, média diária e teto',
  resumoViagemTeste.gasto === 300 && resumoViagemTeste.acimaDoTeto === true &&
  resumoViagemTeste.diasAcima.length === 1);
confere('câmbio manual converte sem cotação externa',
  globalThis.plan.converterCambio(100, 5.5) === 550);
const divisaoTeste = globalThis.plan.dividirDespesa(
  { id: 'p14', desc: 'RESTAURANTE VIAGEM', date: '2026-12-20', amount: -300 }, ['Maria']);
const cobrancaTeste = globalThis.plan.textoCobrancaDivisao(divisaoTeste, divisaoTeste.pessoas[0]);
confere('divisão gera cota, texto e link de cobrança',
  divisaoTeste.cota === 150 && cobrancaTeste.texto.includes('Maria') &&
  cobrancaTeste.link.startsWith('https://wa.me/?text='));
const baixaTeste = globalThis.plan.baixarDivisoesPix();
confere('Pix recebido compatível baixa a divisão',
  baixaTeste.baixadas.length === 1 && divisaoTeste.pessoas[0].paga === true);
confere('interface do planejamento e tour atualizado',
  ['id="meta-criar"','Simular compra parcelada','Calendário financeiro','Relatório mensal',
   'Previsão de fatura','Orçamento sugerido','Fechamento do mês','Baixar planilha do mês',
   'Modo viagem','Divisões de despesa','Planejamento'].every(t => html.includes(t)));
confere('versão 1.9.0 no app e no worker',
  html.includes("VERSAO_APP = '1.9.0'") &&
  fs.readFileSync('./_worker.js', 'utf8').includes("VERSAO_ATUAL = '1.9.0'"));


console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo passou');
process.exit(falhas ? 1 : 0);
