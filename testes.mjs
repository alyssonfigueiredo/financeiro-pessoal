// Testes do pacote genérico: Modo Muse, classificação e privacidade.
// Rode com: node testes.mjs
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
// A regra de quanto um gasto conta no mês vem do próprio app, para todos os trechos avaliados abaixo.
globalThis.mesDe = m => String(m?.date || '').slice(0, 7);
globalThis.valorMes = eval('(' + fs.readFileSync('src/10-armazenamento.js', 'utf8').match(/const valorMes = ([\s\S]*?);\nfunction resumoMes/)[1] + ')');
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
const normDescTeste = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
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
const antes = dados;
dados = padrao;
const catDe = desc => classificar({ desc, amount: -50, account: 'c6' }).category;
confere('trecho curto dentro de outra palavra não classifica',
  ['CALCADOS SILVA', 'IMPOSTO MUNICIPAL', 'ESTIMA MODAS', 'PROFUNDO MERGULHO']
    .every(d => catDe(d) === 'outros'));
confere('palavra inteira, plural, número colado e autoposto continuam valendo',
  catDe('AUTOPOSTO SUL') === 'transporte' && catDe('POSTO123') === 'transporte' &&
  catDe('UBER *TRIP') === 'transporte' && catDe('LCA BANCO') === 'investimentos' &&
  catDe('APLIC CDB DI') === 'investimentos' && catDe('FUNDOS DI') === 'investimentos');
dados = antes;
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
globalThis.avisar = async () => {}; globalThis.confirmar = async () => true; globalThis.perguntar = async () => null; globalThis.copiarNaMao = async () => {};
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
confere('instalador cria três aplicações do Access com Modo Muse', appsAccess.length === 3);
const appWebhook = appsAccess.find(a => a.name === 'Financeiro Pessoal Compartilhado');
confere('bypass do webhook do Compartilhado em aplicação própria, só nesse caminho',
  appWebhook && appWebhook.policies.every(p => p.decision === 'bypass') &&
  appWebhook.destinations.length === 1 &&
  appWebhook.destinations[0].uri === 'app.pages.dev/api/muse/compartilhado/webhook');
const appsSemMuse = JSON.parse(execFileSync('python3', ['-c',
  "import instalar, json; print(json.dumps(instalar.montar_apps_access(" +
  "'dono@exemplo.com', 'app.pages.dev', False)))"], { encoding: 'utf8' }));
confere('sem Modo Muse o instalador ainda libera o webhook do Compartilhado',
  appsSemMuse.length === 2 && appsSemMuse[1].name === 'Financeiro Pessoal Compartilhado' &&
  appsSemMuse.every(a => a.name !== 'Financeiro Pessoal Modo Muse'));
confere('aplicação do app: só allow do dono, produção e previews, sem bypass',
  appsAccess[0].policies.every(p => p.decision === 'allow') &&
  appsAccess[0].destinations.map(d => d.uri).join(',') === 'app.pages.dev,*.app.pages.dev');
const appMuse = appsAccess.find(a => a.name === 'Financeiro Pessoal Modo Muse');
confere('bypass só na aplicação separada, destino só api/muse',
  appMuse.policies.every(p => p.decision === 'bypass') &&
  appMuse.destinations.length === 1 &&
  appMuse.destinations[0].uri === 'app.pages.dev/api/muse');

confere('layout: hero, curva SVG, carrossel, folha e botão de lançar na barra',
  ['class="hero"','graficoCurvaMes(mesAtual)','contas-carrossel','class="folha"','id="novo-lanc" aria-label="Novo lançamento"']
    .every(trecho => html.includes(trecho)));
confere('layout fintech: receitas, despesas, categorias e contas seguem clicáveis',
  ['hero-kpi clicavel','catrow clicavel','conta-card clicavel','mov-recente']
    .every(trecho => html.includes(trecho)));

// Atualização com um toque: GitHub e Cloudflare simulados.
const TOKEN_TESTE = 'token-cf-secreto-de-teste';
function cenarioAtualizacao({ tag = 'v2.1.0', cfErro = false, cfStatus = 403 } = {}) {
  const chamadas = [];
  const arquivos = {
    'index.html': "<html><script>const VERSAO_APP = '2.1.0';</script></html>",
    'manifest.webmanifest': '{}', 'sw.js': '// sw novo',
    'icons/icon-192.png': 'PNG192', 'icons/icon-512.png': 'PNG512',
    'icons/apple-touch-icon.png': 'PNG180',
    '_worker.js': "const VERSAO_ATUAL = '2.1.0'; export default {};",
    '_headers': '/*\n  X-Content-Type-Options: nosniff\n' };
  globalThis.fetch = async (url, opcoes = {}) => {
    const u = String(url);
    chamadas.push({ url: u, metodo: opcoes.method || 'GET',
      auth: opcoes.headers?.Authorization || '', corpo: opcoes.body });
    const jsonRes = (obj, status = 200) => new Response(JSON.stringify(obj),
      { status, headers: { 'content-type': 'application/json' } });
    if (u.includes('raw.githubusercontent.com/alyssonfigueiredo/financeiro-pessoal/main/versao.json'))
      return jsonRes({ versao: tag.slice(1), tag });
    if (u.includes('api.github.com/repos/alyssonfigueiredo/financeiro-pessoal/releases/latest'))
      return jsonRes({ tag_name: tag, html_url: 'https://github.com/x/releases/tag/' + tag });
    if (u.startsWith('https://raw.githubusercontent.com/alyssonfigueiredo/financeiro-pessoal/' + tag + '/')) {
      const caminho = u.split('/' + tag + '/')[1];
      if (!(caminho in arquivos)) return new Response('nao achei', { status: 404 });
      return new Response(arquivos[caminho]);
    }
    if (u.includes('api.cloudflare.com')) {
      if (cfErro) return jsonRes({ success: false,
        errors: [{ message: 'Authentication error com ' + TOKEN_TESTE }] }, cfStatus);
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
r = await worker.fetch(req('/api/atualizacao?forcar=1', { headers: cabecalhoDono }), env);
let infoAtualizacao = await r.json();
confere('sem token: confere versão, configurado=false, sem publicar',
  infoAtualizacao.temNova === true && infoAtualizacao.configurado === false &&
  infoAtualizacao.versaoAtual === '2.0.38' && infoAtualizacao.versaoDisponivel === '2.1.0');
r = await worker.fetch(req('/api/atualizar', { method: 'POST', headers: cabecalhoDono, body: '{}' }), env);
confere('sem token: atualizar recusa com instrução e sem expor segredo',
  r.status === 502 && (await r.text()).includes('CF_API_TOKEN'));
r = await worker.fetch(req('/api/atualizacao'), envAtualizacao);
confere('atualização sem Access recebe 403', r.status === 403);

const chamadasJa = cenarioAtualizacao({ tag: 'v2.0.1' });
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
  infoAtualizacao.atualizado === true && infoAtualizacao.para === '2.1.0' &&
  infoAtualizacao.ambiente === 'production' &&
  chamadasNova.filter(c => c.url.startsWith('https://raw.githubusercontent.com/'))
    .every(c => c.url.endsWith('/main/versao.json') || c.url.includes('/alyssonfigueiredo/financeiro-pessoal/v2.1.0/')));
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
confere('403 na leitura do projeto: diz a permissão que falta e a conta, não a lista genérica',
  /a leitura do projeto \(HTTP 403\)/.test(textoErro) && textoErro.includes('Account, Cloudflare Pages, Edit') &&
  textoErro.includes(envAtualizacao.CF_ACCOUNT_ID) &&
  !textoErro.includes('Confira o token e as variáveis CF_ACCOUNT_ID e CF_PAGES_PROJECT'));
cenarioAtualizacao({ cfErro: true, cfStatus: 404 });
r = await worker.fetch(req('/api/atualizar', { method: 'POST', headers: cabecalhoDono, body: '{}' }), envAtualizacao);
let textoErroCf = await r.text();
confere('404 na leitura do projeto: aponta o nome do projeto e a variável certa',
  textoErroCf.includes('não achou o projeto ' + envAtualizacao.CF_PAGES_PROJECT) &&
  textoErroCf.includes('CF_PAGES_PROJECT') && !textoErroCf.includes('Cloudflare Pages, Edit') &&
  !textoErroCf.includes(TOKEN_TESTE));
cenarioAtualizacao({ cfErro: true, cfStatus: 503 });
r = await worker.fetch(req('/api/atualizar', { method: 'POST', headers: cabecalhoDono, body: '{}' }), envAtualizacao);
textoErroCf = await r.text();
confere('503 do Cloudflare: diz que é instabilidade e não manda mexer em token',
  textoErroCf.includes('instável') && !/token|CF_ACCOUNT_ID/.test(JSON.parse(textoErroCf).erro.split('. ').slice(1).join('. ')));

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
    { id: 'pluggy-a1', date: '2026-12-20', desc: 'MERCADO X', amount: -90, account: 'c6', category: 'mercado', kind: 'expense', origem: 'banco' },
    { id: 'import-a2', date: '2026-12-21', desc: 'MERCADO X', amount: -90, account: 'c6', category: 'outros', kind: 'expense', origem: 'importacao' },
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
    desfazerRetroativo, criarCategoria, editarCategoria, excluirCategoria, pessoasPix, ehDuplicataProvavel };`);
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
` + script.match(/const raizDesc = [\s\S]*?;\n/)[0] + trechoAuto + trechoPlan + `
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
dadosPlan.movimentacoes.push({ id: 'p16', date: '2026-11-15', desc: 'LOJA PARCELADA', amount: -200,
  account: 'c6cc_1', category: 'outros', kind: 'expense', parc: '1/4' },
  { id: 'p17', date: '2026-12-15', desc: 'LOJA PARCELADA', amount: -200,
  account: 'c6cc_1', category: 'outros', kind: 'expense', parc: '2/4' });
confere('calendário não repete a mesma parcela',
  globalThis.plan.eventosCalendario('2027-01').filter(e => e.tipo === 'parcela').length === 1);
dadosPlan.movimentacoes.splice(-2);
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


// Correção urgente: caso Itaú simulado, 113 movimentações.
dados = dadosPadrao();
const movsItau = [];
for (let i = 0; i < 90; i++) movsItau.push({ desc: 'LOJA ANTIGA ' + i + ' PARC 0' + (2 + i % 8) + '/10',
  amount: -600, account: 'cartao_1234', account_name: 'GOLD', date: '2026-12-10' });
for (let i = 0; i < 10; i++) movsItau.push({ desc: 'COMPRA NOVA ' + i,
  amount: -100, account: 'cartao_1234', account_name: 'GOLD', date: '2026-12-10' });
for (let i = 0; i < 5; i++) movsItau.push({ desc: 'ELETRO PARCELA 1 DE 12',
  amount: -200, account: 'cartao_1234', account_name: 'GOLD', date: '2026-12-10' });
for (let i = 0; i < 5; i++) movsItau.push({ desc: 'MOVEIS 03/10',
  amount: -300, account: 'cartao_1234', account_name: 'GOLD', date: '2026-12-10' });
movsItau.push({ desc: 'PIX RECEBIDO DE CLIENTE', amount: 5000, account: 'conta_9999', date: '2026-12-05' });
movsItau.push({ desc: 'CREDITO EM CONTA', amount: 2500, account: 'conta_9999', date: '2026-12-06' });
movsItau.push({ desc: 'PAGAMENTO FATURA GOLD', amount: -7666.50, account: 'conta_9999', date: '2026-12-08' });
const classItau = movsItau.map(m => ({ ...m, ...classificar(m) }));
const despesasItau = -classItau.filter(m => m.kind === 'expense').reduce((s, m) => s + m.amount, 0);
const receitasItau = classItau.filter(m => m.kind === 'income').reduce((s, m) => s + m.amount, 0);
confere('Itaú simulado: 113 movimentações sem somar parcelas antigas',
  movsItau.length === 113 && despesasItau === 2000);
confere('Itaú simulado: crédito sem palavra salário vira receita',
  receitasItau === 7500);
confere('parcela antiga por paymentType e purchaseDate é neutra',
  classificar({ desc: 'LOJA X', amount: -400, account: 'cartao_1234', date: '2026-12-10',
    paymentType: 'INSTALLMENT', purchaseDate: '2026-08-15' }).kind === 'neutral');
confere('parcela 1 nova conta uma vez como despesa',
  classificar({ desc: 'LOJA X PARC 01/10', amount: -400, account: 'cartao_1234',
    date: '2026-12-10', paymentType: 'INSTALLMENT', purchaseDate: '2026-12-09' }).kind === 'expense');
confere('data na descrição não vira parcela',
  classificar({ desc: 'COMPRA 10/12 LOJA', amount: -400, account: 'cartao_1234',
    date: '2026-12-10' }).kind === 'expense');
confere('worker guarda paymentType, purchaseDate e billId do Pluggy',
  ['payment_type','purchase_date','bill_id','meta.paymentType','meta.purchaseDate','meta.billId',
   'INSERT OR IGNORE INTO movimentacoes'].every(t => fs.readFileSync('./_worker.js', 'utf8').includes(t)));
confere('conferência didática da composição do mês na tela',
  ['Como o mês é composto','Ver detalhes',
   'Menos estornos e créditos dentro das despesas','Entradas neutras','Saídas neutras',
   'Diferença dos neutros','Gastos de terceiros, fora das suas despesas','reclassificadas']
    .every(t => html.includes(t)));
const extratoItau = [
  { desc: 'TRANSFERENCIA ENTRE CONTAS', amount: -3000, account: 'conta_1', date: '2026-12-03' },
  { desc: 'TED MESMA TITULARIDADE', amount: 3000, account: 'conta_2', date: '2026-12-03' },
  { desc: 'DEBITO AUTOMATICO FATURA GOLD', amount: -7666.50, account: 'conta_1', date: '2026-12-08' },
  { desc: 'APLICACAO CDB', amount: -10000, account: 'conta_1', date: '2026-12-09' },
  { desc: 'RESGATE FUNDO', amount: 4000, account: 'conta_1', date: '2026-12-10' },
  { desc: 'LOJA ANTIGA PARC 05/10', amount: -500, account: 'cartao_1234', date: '2026-12-10' },
  { desc: 'ESTORNO COMPRA', amount: 250, account: 'cartao_1234', date: '2026-12-11' },
  { desc: 'SUPERMERCADO', amount: -800, account: 'cartao_1234', date: '2026-12-11' },
  { desc: 'PIX RECEBIDO DE CLIENTE', amount: 6000, account: 'conta_1', date: '2026-12-05' } ];
const movsAntesExtrato = dados.movimentacoes; dados.movimentacoes = extratoItau.map((m, i) => ({ id: 'ex' + i, ...m }));
const classExtrato = dados.movimentacoes.map(m => ({ ...m, ...classificar(m) }));
dados.movimentacoes = movsAntesExtrato;
confere('extrato Itaú: nem tudo vira gasto, neutros separados',
  classExtrato.filter(m => m.kind === 'expense').length === 1 &&
  classExtrato.filter(m => m.kind === 'neutral').length === 7 &&
  classExtrato.filter(m => m.kind === 'income').length === 1 &&
  -classExtrato.filter(m => m.kind === 'expense').reduce((s, m) => s + m.amount, 0) === 800);
confere('heurística de transferência própria entre contas e lista de neutros',
  html.includes('parTransferenciaPropria') && html.includes('id="neutros-lista"') &&
  html.includes('Conferir os ') && html.includes('mov-neutro'));


// v2.0.1: totais reconciliados e duplicata menos sensível.
const trechoComp = script.slice(script.indexOf('function composicaoMesDados'),
  script.indexOf('function classificar(m)'));
const movsComp = [
  { id: 'c1', date: '2026-12-05', desc: 'SALARIO', amount: 25771.24, account: 'c6', category: 'receita', kind: 'income' },
  { id: 'c2', date: '2026-12-06', desc: 'CARTAO', amount: -13161.48, account: 'c6cc_1', category: 'outros', kind: 'expense' },
  { id: 'c3', date: '2026-12-07', desc: 'OUTRAS', amount: -11869.49, account: 'c6', category: 'outros', kind: 'expense' },
  { id: 'c4', date: '2026-12-08', desc: 'ESTORNO DENTRO DA DESPESA', amount: 1401.84, account: 'c6', category: 'outros', kind: 'expense' },
  { id: 'c5', date: '2026-12-09', desc: 'GASTO DE TERCEIRO', amount: -2803.68, account: 'c6cc_1', category: 'a-receber', kind: 'neutral' },
  { id: 'c6', date: '2026-12-10', desc: 'APLICACAO', amount: -100000, account: 'c6', category: 'investimentos', kind: 'neutral' },
  { id: 'c7', date: '2026-12-11', desc: 'RESGATE', amount: 90000, account: 'c6', category: 'investimentos', kind: 'neutral' },
  { id: 'c8', date: '2026-12-12', desc: 'LOJA PARC 03/10', amount: -2231.58, account: 'c6cc_1', category: 'cartao', kind: 'neutral', parc: '3/10' } ];
globalThis.dadosCompTeste = { movimentacoes: movsComp };
eval(`
  var dados = globalThis.dadosCompTeste;
  const movs = () => dados.movimentacoes;
  const ehContaCartao = m => /cc/.test(m.account || '');
  const motivoNeutro = m => m.kind !== 'neutral' ? null : (m.parc && !/^1\\//.test(m.parc) ? 'parcela-antiga' : 'transferencia');
  let mesAtual = '2026-12';
` + trechoComp + ';globalThis.compTeste = composicaoMesDados;');
const comp = globalThis.compTeste('2026-12');
confere('composição reconcilia com o topo: saídas menos créditos igual despesas suas',
  Math.abs(comp.despesasSaidas - 25030.97) < 0.01 &&
  Math.abs(comp.creditosDespesa - 1401.84) < 0.01 &&
  Math.abs(comp.despesas - 23629.13) < 0.01 &&
  Math.abs(comp.receitas - 25771.24) < 0.01 &&
  Math.abs(comp.saldo - 2142.11) < 0.01 &&
  Math.abs(comp.comprasCartao + comp.outrasDespesas - comp.despesas) < 0.01);
confere('gasto de terceiro fica fora das despesas suas, em linha própria',
  Math.abs(comp.terceirosSaidas - 2803.68) < 0.01 && comp.qtdTerceiros === 1);
confere('neutros separados em entradas, saídas e diferença, sem soma bruta',
  Math.abs(comp.neutrosEntradas - 90000) < 0.01 &&
  Math.abs(comp.neutrosSaidas - 105035.26) < 0.01 &&
  Math.abs(comp.neutrosLiquido + 15035.26) < 0.01 &&
  Math.abs(comp.parcelasAntigasSaidas - 2231.58) < 0.01);
const dup = globalThis.auto.ehDuplicataProvavel;
confere('pedágios mesmo dia em horários diferentes não avisam',
  dup({ id: 't1', date: '2026-12-20', time: '08:10', desc: 'C6TAG PEDAGIO', amount: -12.5, account: 'c6' },
      { id: 't2', date: '2026-12-20', time: '18:40', desc: 'C6TAG PEDAGIO', amount: -12.5, account: 'c6' }) === false);
confere('Pix mesmo valor em horários diferentes não avisa',
  dup({ id: 'p1', date: '2026-12-20', time: '09:00', desc: 'PIX ENVIADO PARA MARIA', amount: -60, account: 'c6' },
      { id: 'p2', date: '2026-12-20', time: '15:30', desc: 'PIX ENVIADO PARA MARIA', amount: -60, account: 'c6' }) === false);
confere('pedágio e Pix sem horário do banco não avisam só por valor e data',
  dup({ id: 't3', date: '2026-12-20', desc: 'C6TAG PEDAGIO', amount: -12.5, account: 'c6' },
      { id: 't4', date: '2026-12-20', desc: 'C6TAG PEDAGIO', amount: -12.5, account: 'c6' }) === false &&
  dup({ id: 'p3', date: '2026-12-20', desc: 'PIX ENVIADO PARA MARIA', amount: -60, account: 'c6' },
      { id: 'p4', date: '2026-12-20', desc: 'PIX ENVIADO PARA MARIA', amount: -60, account: 'c6' }) === false);
confere('duplicata real de importação, fontes diferentes, ainda avisa',
  dup({ id: 'pluggy-1', date: '2026-12-20', desc: 'SUPERMERCADO X', amount: -120, account: 'c6', origem: 'banco' },
      { id: 'import-1', date: '2026-12-21', desc: 'SUPERMERCADO X LOJA', amount: -120, account: 'c6', origem: 'importacao' }) === true);
confere('mesma cobrança em minutos próximos avisa e ignorar guarda o padrão',
  dup({ id: 'm1', date: '2026-12-20', time: '10:00', desc: 'LOJA Y', amount: -80, account: 'c6' },
      { id: 'm2', date: '2026-12-20', time: '10:04', desc: 'LOJA Y', amount: -80, account: 'c6' }) === true &&
  html.includes("add('dup-padrao-' + padrao"));

// Compartilhado v2.0: dois lados pareando e dividindo, com mocks.
function bancoComp() {
  const t = { comp: null, estado: null };
  const prepare = sql => ({ args: [], bind(...a) { this.args = a; return this; },
    async run() {
      if (sql.includes('INSERT OR IGNORE INTO comp_estado')) {
        if (t.comp) return { meta: { changes: 0 } };
        t.comp = { json: this.args[0], updated_at: this.args[1] };
      } else if (sql.includes('UPDATE comp_estado SET json')) {
        if (!t.comp || t.comp.updated_at !== this.args[2]) return { meta: { changes: 0 } };
        t.comp = { json: this.args[0], updated_at: this.args[1] };
      }
      else if (sql.includes('INSERT OR REPLACE INTO estado')) t.estado = { json: this.args[0], updated_at: this.args[1] };
      return { meta: { changes: 1 } };
    },
    async first() {
      if (sql.includes('FROM comp_estado')) return t.comp;
      if (sql.includes('FROM estado')) return t.estado;
      if (sql.includes('COUNT(*)')) return { n: 0 };
      return null;
    },
    async all() { return { results: [] }; } });
  return { prepare, batch: async ss => Promise.all(ss.map(s => s.run())) };
}
const envAna = { DB: bancoComp(), EMAIL_PERMITIDO: 'ana@exemplo.com', MUSE_TOKEN: 'chave-teste-123',
  ASSETS: { fetch: async () => new Response('app') } };
const envBruno = { DB: bancoComp(), EMAIL_PERMITIDO: 'bruno@exemplo.com', MUSE_TOKEN: 'chave-teste-123',
  ASSETS: { fetch: async () => new Response('app') } };
let brunoOffline = false;
const avisosCapturados = [];
globalThis.fetch = async (url, opcoes = {}) => {
  const u = String(url);
  avisosCapturados.push({ url: u, corpo: opcoes.body, assinatura: opcoes.headers?.['x-comp-assinatura'] });
  if (brunoOffline && u.includes('bruno.exemplo.com')) throw new Error('rede fora');
  const destino = u.includes('bruno.exemplo.com') ? envBruno : envAna;
  return worker.fetch(new Request(u, opcoes), destino);
};
const donoAna = { 'cf-access-authenticated-user-email': 'ana@exemplo.com', 'content-type': 'application/json' };
const donoBruno = { 'cf-access-authenticated-user-email': 'bruno@exemplo.com', 'content-type': 'application/json' };
const reqAna = (p, o = {}) => new Request('https://ana.exemplo.com' + p, o);
const reqBruno = (p, o = {}) => new Request('https://bruno.exemplo.com' + p, o);
r = await worker.fetch(reqAna('/api/compartilhado/convite', { method: 'POST', headers: donoAna,
  body: JSON.stringify({ nome: 'Ana' }) }), envAna);
const conviteComp = await r.json();
confere('convite de pareamento gerado com instrução didática',
  r.status === 200 && conviteComp.codigo.length > 40 && /24 horas/.test(conviteComp.instrucao));
r = await worker.fetch(reqBruno('/api/compartilhado/aceitar', { method: 'POST', headers: donoBruno,
  body: JSON.stringify({ codigo: conviteComp.codigo, nome: 'Bruno' }) }), envBruno);
confere('pareamento aceito dos dois lados', r.status === 200 && (await r.json()).nome === 'Ana');
r = await worker.fetch(reqBruno('/api/compartilhado/aceitar', { method: 'POST', headers: donoBruno,
  body: JSON.stringify({ codigo: conviteComp.codigo, nome: 'Bruno' }) }), envBruno);
confere('código repetido não pareia de novo', (await r.json()).jaPareado === true);
let estadoAna = await (await worker.fetch(reqAna('/api/compartilhado/estado', { headers: donoAna }), envAna)).json();
const idBruno = estadoAna.parceiros[0].id;
confere('segredo do pareamento não aparece na resposta', !JSON.stringify(estadoAna).includes('segredo'));
r = await worker.fetch(reqAna('/api/compartilhado/dividir', { method: 'POST', headers: donoAna,
  body: JSON.stringify({ parceiroId: idBruno, descricao: 'Jantar', data: '2026-12-20',
    total: 300, parteMinha: 150 }) }), envAna);
estadoAna = (await r.json()).resumo;
let estadoBruno = await (await worker.fetch(reqBruno('/api/compartilhado/estado', { headers: donoBruno }), envBruno)).json();
confere('gasto dividido avisa o outro lado e saldo líquido bate',
  estadoAna.parceiros[0].saldo === 150 && estadoBruno.parceiros[0].saldo === -150 &&
  estadoBruno.eventos[0].descricao === 'Jantar' && estadoAna.fila.length === 0);
const avisoGasto = avisosCapturados.filter(a => a.url.includes('bruno') && a.corpo.includes('gasto-dividido')).pop();
r = await worker.fetch(new Request(avisoGasto.url, { method: 'POST',
  headers: { 'content-type': 'application/json', 'x-comp-assinatura': avisoGasto.assinatura },
  body: avisoGasto.corpo }), envBruno);
confere('aviso repetido é ignorado sem duplicar', (await r.json()).repetido === true);
r = await worker.fetch(new Request(avisoGasto.url, { method: 'POST',
  headers: { 'content-type': 'application/json', 'x-comp-assinatura': 'assinatura-errada' },
  body: avisoGasto.corpo }), envBruno);
confere('assinatura inválida é recusada', r.status === 401);
// Webhook público: formato, tamanho e valores.
const postarBruno = (texto, assinatura = 'x') => worker.fetch(new Request(avisoGasto.url, { method: 'POST',
  headers: { 'content-type': 'application/json', 'x-comp-assinatura': assinatura }, body: texto }), envBruno);
r = await postarBruno('isto não é json');
confere('webhook recusa corpo que não é JSON com 400 legível', r.status === 400 && /formato inválido/.test((await r.json()).erro));
r = await postarBruno('null');
confere('webhook recusa corpo nulo com 400 legível', r.status === 400);
r = await postarBruno(JSON.stringify({ lixo: 'x'.repeat(20000) }));
confere('webhook recusa corpo grande demais', r.status === 413);
const segredoPar = JSON.parse((await envBruno.DB.prepare('SELECT json FROM comp_estado WHERE id = 1').first()).json).parceiros[0].segredo;
const assinarTeste = async texto => { const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(segredoPar), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(texto)))].map(b => b.toString(16).padStart(2, '0')).join(''); };
const gastoForjado = async campos => { const t = JSON.stringify({ ...JSON.parse(avisoGasto.corpo), eventoId: 'forjado-' + Math.random(), ...campos });
  return postarBruno(t, await assinarTeste(t)); };
// Mesmo evento já registrado, reassinado aqui: se voltar "repetido", a assinatura de teste vale e nada muda no saldo.
r = await gastoForjado({ eventoId: JSON.parse(avisoGasto.corpo).eventoId, descricao: 'reassinado' });
const assinaturaTesteVale = r.status === 200 && (await r.json()).repetido === true;
r = await gastoForjado({ parteDestinatario: -5000 });
confere('aviso assinado com parte negativa é recusado', assinaturaTesteVale && r.status === 400);
r = await gastoForjado({ total: 100, parteDestinatario: 900, parteRemetente: 0 });
confere('aviso assinado com parte maior que o total é recusado', r.status === 400);
r = await gastoForjado({ total: 'abc' });
confere('aviso assinado com total que não é número é recusado', r.status === 400);
brunoOffline = true;
r = await worker.fetch(reqAna('/api/compartilhado/dividir', { method: 'POST', headers: donoAna,
  body: JSON.stringify({ parceiroId: idBruno, descricao: 'Ingresso', data: '2026-12-21',
    total: 100, parteMinha: 50 }) }), envAna);
estadoAna = (await r.json()).resumo;
confere('outro lado fora: aviso fica na fila com estado visível',
  estadoAna.fila.length === 1 && estadoAna.parceiros[0].saldo === 200);
brunoOffline = false;
r = await worker.fetch(reqAna('/api/compartilhado/reenviar', { method: 'POST', headers: donoAna, body: '{}' }), envAna);
estadoAna = (await r.json()).resumo;
estadoBruno = await (await worker.fetch(reqBruno('/api/compartilhado/estado', { headers: donoBruno }), envBruno)).json();
confere('reenvio entrega uma vez e limpa a fila',
  estadoAna.fila.length === 0 && estadoBruno.parceiros[0].saldo === -200 &&
  estadoBruno.eventos.filter(e => e.descricao === 'Ingresso').length === 1);
r = await worker.fetch(reqAna('/api/compartilhado/grupo', { method: 'POST', headers: donoAna,
  body: JSON.stringify({ nome: 'Viagem da galera', teto: 1000, parceiroIds: [idBruno] }) }), envAna);
const grupoComp = (await r.json()).grupo;
r = await worker.fetch(reqAna('/api/compartilhado/dividir', { method: 'POST', headers: donoAna,
  body: JSON.stringify({ grupoId: grupoComp.id, descricao: 'Mercado da viagem',
    data: '2026-12-22', total: 200 }) }), envAna);
estadoAna = (await r.json()).resumo;
confere('grupo de viagem: total, teto, média por dia e saldo',
  estadoAna.grupos[0].totalGasto === 200 && estadoAna.grupos[0].teto === 1000 &&
  estadoAna.grupos[0].mediaDia === 200 && estadoAna.grupos[0].saldo === 100 &&
  estadoAna.parceiros[0].saldo === 300);
r = await worker.fetch(reqAna('/api/compartilhado/acerto-pix', { method: 'POST', headers: donoAna,
  body: JSON.stringify({ parceiroId: idBruno, valor: 300, data: '2026-12-22',
    origemMovId: 'pix-bruno-1' }) }), envAna);
estadoAna = (await r.json()).resumo;
estadoBruno = await (await worker.fetch(reqBruno('/api/compartilhado/estado', { headers: donoBruno }), envBruno)).json();
confere('acerto por Pix baixa dos dois lados', estadoAna.parceiros[0].saldo === 0 &&
  estadoBruno.parceiros[0].saldo === 0);
r = await worker.fetch(reqAna('/api/compartilhado/acerto-pix', { method: 'POST', headers: donoAna,
  body: JSON.stringify({ parceiroId: idBruno, valor: 300, data: '2026-12-22',
    origemMovId: 'pix-bruno-1' }) }), envAna);
confere('mesmo Pix não baixa duas vezes', (await r.json()).repetido === true);
r = await worker.fetch(reqAna('/api/compartilhado/recursos', { method: 'POST', headers: donoAna,
  body: JSON.stringify({ parceiroId: idBruno }) }), envAna);
confere('recursos: o app do outro lado diz que entende quem pagou', (await r.json()).pagouOutro === true);
r = await worker.fetch(reqAna('/api/compartilhado/dividir', { method: 'POST', headers: donoAna,
  body: JSON.stringify({ parceiroId: idBruno, pagou: 'outro', descricao: 'Hotel que o Bruno pagou',
    data: '2027-01-01', total: 120, parteMinha: 120, chave: 'teste-hotel-1' }) }), envAna);
estadoAna = (await r.json()).resumo;
estadoBruno = await (await worker.fetch(reqBruno('/api/compartilhado/estado', { headers: donoBruno }), envBruno)).json();
confere('outro pagou: eu devo, e o outro lado vê que eu devo a ele',
  estadoAna.parceiros[0].saldo === -120 && estadoBruno.parceiros[0].saldo === 120 &&
  estadoBruno.eventos.find(e => e.descricao === 'Hotel que o Bruno pagou')?.pagador === 'eu' &&
  estadoAna.fila.length === 0);
r = await worker.fetch(reqAna('/api/compartilhado/dividir', { method: 'POST', headers: donoAna,
  body: JSON.stringify({ parceiroId: idBruno, pagou: 'outro', descricao: 'Hotel que o Bruno pagou',
    data: '2027-01-01', total: 120, parteMinha: 120, chave: 'teste-hotel-1' }) }), envAna);
confere('mesma chave não lança duas vezes', (await r.json()).repetido === true);
r = await worker.fetch(reqAna('/api/compartilhado/dividir', { method: 'POST', headers: donoAna,
  body: JSON.stringify({ grupoId: grupoComp.id, pagou: 'outro', descricao: 'X', total: 10 }) }), envAna);
confere('outro pagou com grupo é recusado', r.status === 400);
r = await worker.fetch(reqAna('/api/compartilhado/acerto', { method: 'POST', headers: donoAna,
  body: JSON.stringify({ parceiroId: idBruno, valor: 120, data: '2027-01-05' }) }), envAna);
confere('já paguei baixa o que eu devia', (await r.json()).resumo.parceiros[0].saldo === 0);
confere('atualização que falha mostra o motivo nos Ajustes',
  html.includes('Motivo: ') && html.includes('ultimoErroAtualizacao'));
confere('tela de dividir oferece quem pagou e confere a versão do outro app',
  html.includes('data-pagou') && html.includes('conferirOutroPagou') && html.includes('Devo tudo'));
r = await worker.fetch(reqAna('/api/muse/compartilhado',
  { headers: { authorization: 'Bearer ' + 'chave-teste-123' } }), envAna);
const museComp = await r.json();
confere('Modo Muse lê pendências compartilhadas', museComp.ok === true &&
  museComp.parceiros[0].nome === 'Bruno' && Array.isArray(museComp.pendencias));
r = await worker.fetch(reqBruno('/api/compartilhado/desparear', { method: 'POST', headers: donoBruno,
  body: JSON.stringify({ parceiroId: estadoBruno.parceiros[0].id }) }), envBruno);
confere('desparear mantém histórico e revoga avisos', r.status === 200);
r = await worker.fetch(reqAna('/api/compartilhado/dividir', { method: 'POST', headers: donoAna,
  body: JSON.stringify({ parceiroId: idBruno, descricao: 'Depois do desparear',
    data: '2026-12-22', total: 80, parteMinha: 40 }) }), envAna);
estadoAna = (await r.json()).resumo;
confere('após desparear, aviso não atravessa e fica na fila com erro',
  estadoAna.fila.length === 1 && /desfeito|não encontrado/.test(estadoAna.fila[0].erro || ''));
confere('interface compartilhada didática e tour atualizado',
  ['id="comp-card"','Gerar código para mandar','Cole o código inteiro','Dividir com',
   'Texto do acerto','Grupo de viagem','Histórico compartilhado','Compartilhado',
   'candidatos.length !== 1'].every(t => html.includes(t)));
confere('versão 2.0.38 no app e no worker',
  html.includes("VERSAO_APP = '2.0.38'") &&
  fs.readFileSync('./_worker.js', 'utf8').includes("VERSAO_ATUAL = '2.0.38'"));


// Regressão: sincronizar o mesmo lote duas vezes não quebra nem duplica.
const linhasMov = [];
function bancoSync() {
  const prepare = sql => ({ args: [], bind(...a) { this.args = a; return this; },
    async run() {
      if (sql.includes('INSERT OR IGNORE INTO movimentacoes')) {
        const [id, dedupe] = this.args;
        if (linhasMov.some(l => l.id === id || l.dedupe === dedupe))
          return { meta: { changes: 0 } };
        linhasMov.push({ id, dedupe, parc: this.args[9],
          payment_type: this.args[11], purchase_date: this.args[12], bill_id: this.args[13] });
        return { meta: { changes: 1 } };
      }
      if (sql.includes('UPDATE movimentacoes SET parc')) {
        const [parc, pt, pd, bill, id] = this.args;
        let n = 0;
        for (const l of linhasMov) if (l.id === id) {
          l.parc = parc ?? l.parc; l.payment_type = pt ?? l.payment_type;
          l.purchase_date = pd ?? l.purchase_date; l.bill_id = bill ?? l.bill_id; n++;
        }
        return { meta: { changes: n } };
      }
      if (/comp_estado/.test(sql)) return { meta: { changes: 1 } };
      return { meta: { changes: 1 } };
    },
    async first() {
      if (sql.includes('COUNT(*)')) return { n: linhasMov.length };
      return null;
    },
    async all() {
      if (sql.includes('FROM itens')) return { results: [{ item_id: 'item-sync', nome: 'Banco Exemplo' }] };
      if (sql.includes('FROM movimentacoes')) return { results: linhasMov };
      return { results: [] };
    } });
  return { prepare, batch: async ss => { const out = []; for (const s of ss) out.push(await s.run()); return out; } };
}
const envSync = { DB: bancoSync(), EMAIL_PERMITIDO: 'dono@exemplo.com',
  PLUGGY_CLIENT_ID: 'id', PLUGGY_CLIENT_SECRET: 'segredo',
  ASSETS: { fetch: async () => new Response('app') } };
globalThis.fetch = async (url) => {
  const u = String(url);
  const jsonRes = obj => new Response(JSON.stringify(obj), { headers: { 'content-type': 'application/json' } });
  if (u.endsWith('/auth')) return jsonRes({ apiKey: 'chave' });
  if (u.includes('/items/')) return jsonRes({ connector: { name: 'Banco Exemplo' } });
  if (u.includes('/accounts?')) return jsonRes({ results: [{ id: 'acc1', name: 'GOLD', type: 'CREDIT', number: '1234' }] });
  if (u.includes('/transactions')) return jsonRes({ results: [
    { id: 'tx1', date: new Date().toISOString(), type: 'DEBIT', amount: 500,
      description: 'LOJA ANTIGA PARC 05/10', category: 'Shopping',
      creditCardMetadata: { paymentType: 'INSTALLMENT', purchaseDate: '2026-08-01', billId: 'bill1' } },
    { id: 'tx2', date: new Date().toISOString(), type: 'DEBIT', amount: 500,
      description: 'LOJA ANTIGA PARC 05/10', category: 'Shopping',
      creditCardMetadata: { paymentType: 'INSTALLMENT', purchaseDate: '2026-08-01', billId: 'bill1' } },
    { id: 'tx3', date: new Date().toISOString(), type: 'DEBIT', amount: 100,
      description: 'SUPERMERCADO', category: 'Groceries' } ], next: null });
  return jsonRes({});
};
const donoSync = { 'cf-access-authenticated-user-email': 'dono@exemplo.com', 'content-type': 'application/json' };
r = await worker.fetch(req('/api/sync', { method: 'POST', headers: donoSync, body: '{"dias":60}' }), envSync);
const sync1 = await r.json();
confere('duas compras idênticas no mesmo dia contam as duas',
  r.status === 200 && sync1.novas === 3 && linhasMov.length === 3 &&
  linhasMov[0].payment_type === 'INSTALLMENT' && linhasMov[0].bill_id === 'bill1');
r = await worker.fetch(req('/api/sync', { method: 'POST', headers: donoSync, body: '{"dias":60}' }), envSync);
const sync2 = await r.json();
confere('sincronizar o mesmo lote de novo: zero novas, sem duplicar, sem erro cru',
  r.status === 200 && sync2.novas === 0 && linhasMov.length === 3 &&
  !/D1_ERROR|UNIQUE|SQLITE/.test(JSON.stringify(sync2)));
confere('erro de banco nunca aparece cru na tela',
  html.includes('movimentação repetida ao sincronizar') &&
  fs.readFileSync('./_worker.js', 'utf8').includes('erroLegivel'));


// Pareamento: botão nunca parece morto e código colado de qualquer jeito entra.
const trechoLimpar = script.slice(script.indexOf('function limparCodigoPareamento'),
  script.indexOf('async function ligarCompartilhado'));
eval(trechoLimpar + ';globalThis.limparCodigoPareamento=limparCodigoPareamento;');
const limparCodigoPareamento = globalThis.limparCodigoPareamento;
confere('código com espaços e quebras de linha é limpo',
  limparCodigoPareamento('  abc\n def\r\n ghi  ') === 'abcdefghi');
confere('link completo ?parear= tem o código extraído',
  limparCodigoPareamento('https://app.exemplo.com/?parear=abc%2Bdef&x=1') === 'abc+def');
confere('clicar sem nome destaca o campo, rola até ele e avisa visível',
  html.includes("avisarPareamento('Falta seu nome") &&
  html.includes("destacarCampo($('#comp-meu-nome'))") &&
  html.includes('scrollIntoView') && html.includes('mostrarToast(texto)'));
confere('botão muda na hora para Aguarde, pareando, antes de validar',
  html.indexOf("botao.textContent = 'Aguarde, pareando...'") <
  html.indexOf("avisarPareamento('Falta seu nome", html.indexOf("$('#comp-aceitar')")));
confere('erro de pareamento mostra próximo passo visível',
  html.includes('peça um código novo') && html.includes("avisar('Não consegui parear: '"));
r = await worker.fetch(reqAna('/api/compartilhado/convite', { method: 'POST', headers: donoAna,
  body: JSON.stringify({ nome: 'Ana' }) }), envAna);
const convite2 = await r.json();
const envCarla = { DB: bancoComp(), EMAIL_PERMITIDO: 'carla@exemplo.com',
  MUSE_TOKEN: 'chave-teste-123', ASSETS: { fetch: async () => new Response('app') } };
const donoCarla = { 'cf-access-authenticated-user-email': 'carla@exemplo.com',
  'content-type': 'application/json' };
const codigoQuebrado = convite2.link.replace(/(.{30})/g, '$1\n  ');
// O aviso de pareamento vai de verdade ao app da Ana: só conta como pareado
// quando o servidor dela responde.
const fetchAntesCarla = globalThis.fetch;
globalThis.fetch = async (url, opcoes = {}) => String(url).startsWith('https://ana.exemplo.com/')
  ? worker.fetch(new Request(String(url), opcoes), envAna) : fetchAntesCarla(url, opcoes);
r = await worker.fetch(new Request('https://carla.exemplo.com/api/compartilhado/aceitar',
  { method: 'POST', headers: donoCarla,
    body: JSON.stringify({ codigo: codigoQuebrado, nome: 'Carla' }) }), envCarla);
confere('pareamento válido com link colado e quebras de linha',
  r.status === 200 && (await r.json()).nome === 'Ana');
r = await worker.fetch(new Request('https://carla.exemplo.com/api/compartilhado/aceitar',
  { method: 'POST', headers: donoCarla,
    body: JSON.stringify({ codigo: 'nao-e-um-codigo', nome: 'Carla' }) }), envCarla);
const erroCodigo = await r.json();
confere('código inválido recusa com erro legível',
  r.status === 400 && /código inteiro/.test(erroCodigo.erro));


// Pareamento registra nos dois lados e reparo recria o lado que falta.
confere('estado compartilhado recarrega sem cache e service worker não cacheia API',
  html.includes("cache: 'no-store'") &&
  html.includes("'/api/compartilhado/estado?t=' + Date.now()") &&
  fs.readFileSync('./sw.js', 'utf8').includes("url.pathname.startsWith('/api/')"));
confere('botão Conferir pareamento visível com reparo automático ao abrir',
  html.includes('id="comp-conferir"') && html.includes('Conferir pareamento') &&
  html.includes('conferirPareamento(true)'));
const envDavi = { DB: bancoComp(), EMAIL_PERMITIDO: 'davi@exemplo.com',
  MUSE_TOKEN: 'chave-teste-123', ASSETS: { fetch: async () => new Response('app') } };
const envElisa = { DB: bancoComp(), EMAIL_PERMITIDO: 'elisa@exemplo.com',
  MUSE_TOKEN: 'chave-teste-123', ASSETS: { fetch: async () => new Response('app') } };
let perderAceite = true;
globalThis.fetch = async (url, opcoes = {}) => {
  const u = String(url);
  if (perderAceite && u.includes('davi.exemplo.com') &&
      String(opcoes.body || '').includes('pareamento-aceito'))
    return new Response(JSON.stringify({ ok: true, pareado: true }),
      { headers: { 'content-type': 'application/json' } });
  const destino = u.includes('davi.exemplo.com') ? envDavi : envElisa;
  return worker.fetch(new Request(u, opcoes), destino);
};
const donoDavi = { 'cf-access-authenticated-user-email': 'davi@exemplo.com',
  'content-type': 'application/json' };
const donoElisa = { 'cf-access-authenticated-user-email': 'elisa@exemplo.com',
  'content-type': 'application/json' };
r = await worker.fetch(new Request('https://davi.exemplo.com/api/compartilhado/convite',
  { method: 'POST', headers: donoDavi, body: JSON.stringify({ nome: 'Davi' }) }), envDavi);
const conviteDavi = await r.json();
r = await worker.fetch(new Request('https://elisa.exemplo.com/api/compartilhado/aceitar',
  { method: 'POST', headers: donoElisa,
    body: JSON.stringify({ codigo: conviteDavi.codigo, nome: 'Elisa' }) }), envElisa);
confere('aceite registra no lado de quem colou o código', r.status === 200);
let estadoDavi = await (await worker.fetch(
  new Request('https://davi.exemplo.com/api/compartilhado/estado', { headers: donoDavi }),
  envDavi)).json();
let estadoElisa = await (await worker.fetch(
  new Request('https://elisa.exemplo.com/api/compartilhado/estado', { headers: donoElisa }),
  envElisa)).json();
confere('cenário do relato: um lado tem parceiro e o outro não',
  estadoElisa.parceiros.length === 1 && estadoDavi.parceiros.length === 0);
perderAceite = false;
r = await worker.fetch(new Request('https://elisa.exemplo.com/api/compartilhado/conferir',
  { method: 'POST', headers: donoElisa, body: JSON.stringify({ nome: 'Elisa' }) }), envElisa);
const conferirRes = await r.json();
estadoDavi = await (await worker.fetch(
  new Request('https://davi.exemplo.com/api/compartilhado/estado', { headers: donoDavi }),
  envDavi)).json();
confere('Conferir pareamento repara sem código novo e registra nos dois',
  conferirRes.resultados[0].ok === true && conferirRes.resultados[0].reparado === true &&
  estadoDavi.parceiros.length === 1 && estadoDavi.parceiros[0].nome === 'Elisa' &&
  estadoDavi.parceiros[0].ativo === true);
r = await worker.fetch(new Request('https://elisa.exemplo.com/api/compartilhado/conferir',
  { method: 'POST', headers: donoElisa, body: JSON.stringify({ nome: 'Elisa' }) }), envElisa);
confere('conferir de novo confirma os dois lados sem duplicar',
  (await r.json()).resultados[0].reparado === false);
estadoDavi = await (await worker.fetch(
  new Request('https://davi.exemplo.com/api/compartilhado/estado', { headers: donoDavi }),
  envDavi)).json();
confere('reparo não duplica parceiro', estadoDavi.parceiros.length === 1);

// v2.0.12: o outro lado atrás da tela de login do Access não conta como
// pareado. Antes, o redirecionamento ou o HTML do login passavam como
// sucesso e só um lado ficava com o parceiro.
const envFabio = { DB: bancoComp(), EMAIL_PERMITIDO: 'fabio@exemplo.com',
  MUSE_TOKEN: 'chave-teste-123', ASSETS: { fetch: async () => new Response('app') } };
const envGabi = { DB: bancoComp(), EMAIL_PERMITIDO: 'gabi@exemplo.com',
  MUSE_TOKEN: 'chave-teste-123', ASSETS: { fetch: async () => new Response('app') } };
let gabiNoAccess = 'redirect';
globalThis.fetch = async (url, opcoes = {}) => {
  const u = String(url);
  if (u.includes('gabi.exemplo.com') && gabiNoAccess === 'redirect')
    return new Response('', { status: 302,
      headers: { location: 'https://gabi.cloudflareaccess.com/cdn-cgi/access/login/gabi.exemplo.com' } });
  if (u.includes('gabi.exemplo.com') && gabiNoAccess === 'html')
    return new Response('<html><form action="https://gabi.cloudflareaccess.com/cdn-cgi/access/login">Sign in</form></html>',
      { status: 200, headers: { 'content-type': 'text/html' } });
  const destino = u.includes('gabi.exemplo.com') ? envGabi : envFabio;
  return worker.fetch(new Request(u, opcoes), destino);
};
const donoFabio = { 'cf-access-authenticated-user-email': 'fabio@exemplo.com', 'content-type': 'application/json' };
const donoGabi = { 'cf-access-authenticated-user-email': 'gabi@exemplo.com', 'content-type': 'application/json' };
r = await worker.fetch(new Request('https://gabi.exemplo.com/api/compartilhado/convite',
  { method: 'POST', headers: donoGabi, body: JSON.stringify({ nome: 'Gabi' }) }), envGabi);
const conviteGabi = await r.json();
r = await worker.fetch(new Request('https://fabio.exemplo.com/api/compartilhado/aceitar',
  { method: 'POST', headers: donoFabio,
    body: JSON.stringify({ codigo: conviteGabi.codigo, nome: 'Fabio' }) }), envFabio);
let corpoAceite = await r.json();
let estadoFabio = await (await worker.fetch(new Request('https://fabio.exemplo.com/api/compartilhado/estado',
  { headers: donoFabio }), envFabio)).json();
confere('outro lado atrás do login do Access: aceite falha e não pareia só um lado',
  r.status === 502 && /Cloudflare Access/.test(corpoAceite.erro) &&
  corpoAceite.erro.includes('gabi.exemplo.com') && estadoFabio.parceiros.length === 0);
gabiNoAccess = 'html';
r = await worker.fetch(new Request('https://fabio.exemplo.com/api/compartilhado/aceitar',
  { method: 'POST', headers: donoFabio,
    body: JSON.stringify({ codigo: conviteGabi.codigo, nome: 'Fabio' }) }), envFabio);
confere('tela de login em HTML com 200 também não conta como pareado',
  r.status === 502 && /Cloudflare Access/.test((await r.json()).erro));
gabiNoAccess = 'livre';
r = await worker.fetch(new Request('https://fabio.exemplo.com/api/compartilhado/aceitar',
  { method: 'POST', headers: donoFabio,
    body: JSON.stringify({ codigo: conviteGabi.codigo, nome: 'Fabio' }) }), envFabio);
estadoFabio = await (await worker.fetch(new Request('https://fabio.exemplo.com/api/compartilhado/estado',
  { headers: donoFabio }), envFabio)).json();
let estadoGabi = await (await worker.fetch(new Request('https://gabi.exemplo.com/api/compartilhado/estado',
  { headers: donoGabi }), envGabi)).json();
confere('com o webhook liberado, o mesmo código pareia os dois lados',
  r.status === 200 && estadoFabio.parceiros.length === 1 && estadoGabi.parceiros.length === 1);
gabiNoAccess = 'redirect';
r = await worker.fetch(new Request('https://fabio.exemplo.com/api/compartilhado/conferir',
  { method: 'POST', headers: donoFabio, body: JSON.stringify({ nome: 'Fabio' }) }), envFabio);
const conferirBloq = (await r.json()).resultados[0];
confere('Conferir pareamento acusa o bloqueio do Access com o endereço',
  conferirBloq.ok === false && conferirBloq.bloqueadoAccess === true &&
  conferirBloq.endereco === 'gabi.exemplo.com');
r = await worker.fetch(new Request('https://fabio.exemplo.com/api/compartilhado/dividir',
  { method: 'POST', headers: donoFabio, body: JSON.stringify({ parceiroId: estadoFabio.parceiros[0].id,
    descricao: 'Mercado', data: '2026-12-21', total: 50 }) }), envFabio);
confere('gasto para lado bloqueado fica na fila com erro legível, não como enviado',
  (await r.json()).resumo.fila.some(f => f.status === 'pendente' && /Cloudflare Access/.test(f.erro)));
gabiNoAccess = 'livre';
r = await worker.fetch(new Request('https://fabio.exemplo.com/api/compartilhado/reenviar',
  { method: 'POST', headers: donoFabio, body: '{}' }), envFabio);
estadoGabi = await (await worker.fetch(new Request('https://gabi.exemplo.com/api/compartilhado/estado',
  { headers: donoGabi }), envGabi)).json();
confere('liberado o webhook, o reenvio entrega o gasto', (await r.json()).resumo.fila.length === 0 &&
  estadoGabi.eventos.some(ev => ev.descricao === 'Mercado'));
// v2.0.13: a atualização automática cria sozinha as liberações da lista
// fixa no Access, só pelo nome, sem nunca alterar ou apagar outra aplicação.
const envAccessAuto = { DB: bancoComp(), EMAIL_PERMITIDO: 'hana@exemplo.com', MUSE_TOKEN: 'chave-teste-123',
  CF_API_TOKEN: 'tok-auto-' + 'x'.repeat(30), CF_ACCOUNT_ID: 'conta9', CF_PAGES_PROJECT: 'meu-fin',
  ASSETS: { fetch: async () => new Response('app') } };
const donoHana = { 'cf-access-authenticated-user-email': 'hana@exemplo.com', 'content-type': 'application/json' };
const chamadasCf = [];
let appsCf = [{ id: 'app-principal', name: 'Financeiro Pessoal', domain: 'hana.exemplo.com' }];
let cfNega = false, cfTokenInvalido = false;
globalThis.fetch = async (url, opcoes = {}) => {
  const u = String(url);
  if (!u.startsWith('https://api.cloudflare.com/')) throw new Error('rede inesperada ' + u);
  chamadasCf.push({ metodo: opcoes.method || 'GET', u, corpo: opcoes.body });
  const resp = (obj, st = 200) => new Response(JSON.stringify(obj), { status: st, headers: { 'content-type': 'application/json' } });
  if (u.endsWith('/tokens/verify')) return cfTokenInvalido
    ? resp({ success: false, errors: [{ code: 1000, message: 'Invalid API Token' }] }, 401)
    : resp({ success: true, result: { status: 'active' } });
  if (cfNega) return resp({ success: false, errors: [{ code: 10000, message: 'Authentication error' }] }, 401);
  if ((opcoes.method || 'GET') === 'GET') return resp({ success: true, result: appsCf });
  const novo = JSON.parse(opcoes.body); appsCf.push({ id: 'n' + appsCf.length, ...novo });
  return resp({ success: true, result: { id: 'n' } });
};
r = await worker.fetch(new Request('https://hana.exemplo.com/api/compartilhado/liberar-access',
  { method: 'POST', headers: donoHana, body: '{}' }), envAccessAuto);
let regAccess = (await r.json()).access;
confere('cria só as liberações da lista fixa, no caminho certo',
  regAccess.criados.join(',') === 'hana.exemplo.com/api/muse/compartilhado/webhook,hana.exemplo.com/api/muse' &&
  chamadasCf.filter(c => c.metodo === 'POST').every(c => JSON.parse(c.corpo).policies.every(p => p.decision === 'bypass')));
confere('nunca altera nem apaga aplicação existente, a principal inclusive',
  chamadasCf.every(c => c.metodo === 'GET' || c.metodo === 'POST') &&
  chamadasCf.every(c => !c.u.includes('app-principal')));
chamadasCf.length = 0;
r = await worker.fetch(new Request('https://hana.exemplo.com/api/compartilhado/liberar-access',
  { method: 'POST', headers: donoHana, body: '{}' }), envAccessAuto);
regAccess = (await r.json()).access;
confere('rodar de novo não duplica: só confere e não cria',
  regAccess.criados.length === 0 && regAccess.jaExistiam.length === 2 &&
  !chamadasCf.some(c => c.metodo === 'POST'));
cfNega = true;
r = await worker.fetch(new Request('https://hana.exemplo.com/api/compartilhado/liberar-access',
  { method: 'POST', headers: donoHana, body: '{}' }), envAccessAuto);
regAccess = (await r.json()).access;
confere('401 com token válido: diz que falta a permissão, sem vazar o token',
  /válido, mas ainda não tem Account, Access: Apps and Policies/.test(regAccess.erro) &&
  !JSON.stringify(regAccess).includes(envAccessAuto.CF_API_TOKEN));
cfTokenInvalido = true;
r = await worker.fetch(new Request('https://hana.exemplo.com/api/compartilhado/liberar-access',
  { method: 'POST', headers: donoHana, body: '{}' }), envAccessAuto);
confere('401 com token não reconhecido: diz que o secret não é o token editado',
  /não reconhece o token guardado/.test((await r.json()).access.erro));
cfTokenInvalido = false; cfNega = false;
chamadasCf.length = 0;
const abrirApp = () => worker.fetch(new Request('https://hana.exemplo.com/api/atualizacao', { headers: donoHana }), envAccessAuto).catch(() => null);
const linhaHana = await envAccessAuto.DB.prepare('SELECT json, updated_at FROM comp_estado WHERE id = 1').first();
const mexerHana = f => { const est = JSON.parse(linhaHana.json); f(est); linhaHana.json = JSON.stringify(est); };
await abrirApp();
confere('sem ninguém pareado, abrir o app não chama o Access nem repete o erro',
  !chamadasCf.some(c => c.u.endsWith('/access/apps')));
mexerHana(est => { est.parceiros.push({ id: 'par_teste', nome: 'Ivo', url: 'https://ivo.exemplo.com', segredo: 's', ativo: true }); });
await abrirApp();
confere('pareado e com erro de agora há pouco: espera, não repete a cada abertura',
  !chamadasCf.some(c => c.u.endsWith('/access/apps')));
mexerHana(est => { est.accessAuto.em = new Date(Date.now() - 31 * 60000).toISOString(); });
await abrirApp();
confere('pareado e com erro de mais de 30 minutos: tenta de novo sozinho, sem esperar 6 horas',
  chamadasCf.some(c => c.u.endsWith('/access/apps')));
mexerHana(est => { est.parceiros = est.parceiros.filter(x => x.id !== 'par_teste'); });
cfNega = true;
let estadoHana = await (await worker.fetch(new Request('https://hana.exemplo.com/api/compartilhado/estado',
  { headers: donoHana }), envAccessAuto)).json();
confere('o que a liberação automática fez fica registrado nos Ajustes',
  estadoHana.accessAuto && estadoHana.accessAuto.em && html.includes('comp-access-auto') &&
  !JSON.stringify(estadoHana).includes(envAccessAuto.CF_API_TOKEN));
const envAccessSemToken = { ...envAccessAuto, DB: bancoComp(), CF_API_TOKEN: '' };
chamadasCf.length = 0;
r = await worker.fetch(new Request('https://hana.exemplo.com/api/compartilhado/liberar-access',
  { method: 'POST', headers: donoHana, body: '{}' }), envAccessSemToken);
confere('sem token de atualização, não chama o Cloudflare', chamadasCf.length === 0 &&
  (await r.json()).access === null);
confere('app mostra o passo pronto do Access e confere o próprio webhook',
  html.includes('id="comp-passo"') && html.includes('api/muse/compartilhado/webhook') &&
  html.includes('conferirMeuWebhook()') && html.includes("redirect: 'manual'"));

// v2.0.4: conferência de versão sem API do GitHub (403 não prende) e
// reparo de classificação sem tocar manual/importado, com extrato de
// outro banco: giro entre contas não vira receita nem despesa gigante.
globalThis.fetch = async (url) => {
  const u = String(url);
  if (u.includes('api.github.com')) return new Response('limite', { status: 403 });
  if (u.includes('raw.githubusercontent.com') && u.endsWith('/main/versao.json'))
    return new Response(JSON.stringify({ versao: '2.1.0', tag: 'v2.1.0' }),
      { headers: { 'content-type': 'application/json' } });
  return new Response('rota inesperada: ' + u, { status: 500 });
};
r = await worker.fetch(req('/api/atualizacao?forcar=1', { headers: cabecalhoDono }), env);
infoAtualizacao = await r.json();
confere('API do GitHub com 403: conferência pelo versao.json encontra versão maior',
  r.status === 200 && infoAtualizacao.temNova === true &&
  infoAtualizacao.versaoDisponivel === '2.1.0');
confere('erro de atualização sem HTTP cru na tela',
  !html.includes('Não consegui conferir a versão nova: ') &&
  html.includes('Tento de novo depois, sem você precisar fazer nada'));

const trechoReparo = script.slice(script.indexOf('const normDesc'),
  script.indexOf('function composicaoMesDados'));
globalThis.dadosReparoTeste = {
  config: { contas: [{ id: 'conta_1', name: 'Conta', type: 'Conta corrente' },
      { id: 'conta_2', name: 'Poupança', type: 'Conta corrente' },
      { id: 'cartao_9', name: 'Cartão', type: 'Cartão de crédito' }],
    categorias_e_orcamentos: [], catRules: {}, meuNome: 'Maria Silva' },
  regrasMuse: [],
  movimentacoes: [
    // Como a regra anterior deixou: giro virou receita e despesa gigante.
    { id: 'pluggy-1', date: '2026-11-05', desc: 'SALARIO EMPRESA X', amount: 8000, account: 'conta_1', category: 'receita', kind: 'income', _autoKind: true },
    { id: 'pluggy-2', date: '2026-11-06', desc: 'PIX RECEBIDO DE CLIENTE', amount: 500, account: 'conta_1', category: 'receita', kind: 'income', _autoKind: true },
    { id: 'pluggy-3', date: '2026-11-07', desc: 'PIX ENVIADO PARA MARIA SILVA', amount: -30000, account: 'conta_1', category: 'outros', kind: 'expense', _autoKind: true },
    { id: 'pluggy-4', date: '2026-11-07', desc: 'PIX RECEBIDO DE MARIA SILVA', amount: 30000, account: 'conta_2', category: 'receita', kind: 'income', _autoKind: true },
    { id: 'pluggy-5', date: '2026-11-08', desc: 'APLICACAO CDB BANCO Y', amount: -40000, account: 'conta_1', category: 'outros', kind: 'expense', _autoKind: true },
    { id: 'pluggy-6', date: '2026-11-20', desc: 'RESGATE CDB BANCO Y', amount: 41000, account: 'conta_1', category: 'receita', kind: 'income', _autoKind: true },
    { id: 'pluggy-7', date: '2026-11-10', desc: 'PAGAMENTO FATURA CARTAO', amount: -6000, account: 'conta_1', category: 'cartao', kind: 'neutral', _autoKind: true },
    { id: 'pluggy-8', date: '2026-11-11', desc: 'SUPERMERCADO', amount: -2000, account: 'cartao_9', category: 'mercado', kind: 'expense', _autoKind: true },
    { id: 'pluggy-9', date: '2026-11-11', desc: 'LOJA ANTIGA PARC 05/10', amount: -500, account: 'cartao_9', category: 'outros', kind: 'expense', _autoKind: true },
    // Correção manual e histórico importado: migração não toca.
    { id: 'manual-1', date: '2026-11-12', desc: 'PIX RECEBIDO DE MARIA SILVA', amount: 777, account: 'conta_1', category: 'lazer', kind: 'income', _manual: true },
    { id: 'imp-1', date: '2026-11-12', desc: 'RESGATE ANTIGO DO HISTORICO', amount: 999, account: 'conta_1', category: 'receita', kind: 'income', bid: 'x1', _autoKind: true }
  ] };
const totaisTeste = lista => ({
  receitas: lista.filter(m => m.kind === 'income').reduce((s, m) => s + m.amount, 0),
  despesas: -lista.filter(m => m.kind === 'expense').reduce((s, m) => s + m.amount, 0) });
const antesReparo = totaisTeste(globalThis.dadosReparoTeste.movimentacoes);
eval(`
  var dados = globalThis.dadosReparoTeste;
  const movs = () => dados.movimentacoes;
  const categorias = () => dados.config.categorias_e_orcamentos;
  const salvar = async () => {};
  const mostrarToast = () => {};
  const esconderToast = () => {};
` + trechoReparo + ';globalThis.reclassificarTeste = reclassificarAutomaticas;');
await globalThis.reclassificarTeste();
const depoisReparo = totaisTeste(globalThis.dadosReparoTeste.movimentacoes);
console.log('extrato simulado antes do reparo:', JSON.stringify(antesReparo),
  'depois:', JSON.stringify(depoisReparo));
confere('giro entre contas não vira receita nem despesa gigante no reparo',
  antesReparo.receitas === 81276 && antesReparo.despesas === 72500 &&
  depoisReparo.receitas === 10276 && depoisReparo.despesas === 2000);
confere('reparo não toca correção manual nem histórico importado',
  globalThis.dadosReparoTeste.movimentacoes.find(m => m.id === 'manual-1').category === 'lazer' &&
  globalThis.dadosReparoTeste.movimentacoes.find(m => m.id === 'imp-1').kind === 'income');
{
  // v2.0.30: salário por portabilidade chega do banco como "Same person transfer". Sem o débito
  // correspondente em outra conta da pessoa, é receita; com o par, continua giro neutro.
  const m = (id, date, desc, amount, account, cat, extra) => ({ id, date, desc, amount, account, category: 'outros', kind: 'neutral', _autoKind: true, _pluggyCat: cat, ...extra });
  globalThis.dadosPortTeste = {
    config: { contas: [{ id: 'conta_1', name: 'Conta', type: 'Conta corrente' }, { id: 'conta_2', name: 'Outra', type: 'Conta corrente' },
        { id: 'cartao_9', name: 'Cartão', type: 'Cartão de crédito' }], categorias_e_orcamentos: [], catRules: {}, meuNome: 'Ana Exemplo' },
    movimentacoes: [
      m('s1', '2026-12-04', 'PORTABILIDADE DE SALARIO', 5000, 'conta_1', 'Same person transfer'),
      m('s2', '2026-12-18', 'TED RECEBIDA 13 SALARIO', 2500, 'conta_1', 'Same person transfer'),
      m('s3', '2026-11-28', 'TRANSFERENCIA RECEBIDA MESMA TITULARIDADE', 1800.55, 'conta_1', null),
      m('g1', '2026-12-10', 'TRANSFERENCIA ENVIADA', -700, 'conta_1', 'Same person transfer'),
      m('g2', '2026-12-11', 'TRANSFERENCIA RECEBIDA', 700, 'conta_2', 'Same person transfer'),
      m('g3', '2026-12-12', 'PIX ENVIADO', -320, 'conta_2', null),
      m('g4', '2026-12-12', 'PIX RECEBIDO MESMA TITULARIDADE', 320, 'conta_1', null),
      m('d1', '2026-12-15', 'TRANSFERENCIA ENVIADA', -900, 'conta_1', 'Same person transfer'),
      m('f1', '2026-12-10', 'PAGAMENTO FATURA CARTAO', -1500, 'conta_1', 'Credit card payment'),
      m('f2', '2026-12-10', 'PAGAMENTO RECEBIDO', 1500, 'cartao_9', 'Credit card payment'),
      m('i1', '2026-12-08', 'APLICACAO CDB', -1000, 'conta_1', 'Investments'),
      m('i2', '2026-12-20', 'RESGATE CDB', 1010, 'conta_1', 'Same person transfer'),
      m('p1', '2026-12-21', 'PIX RECEBIDO DE ANA EXEMPLO', 400, 'conta_1', null),
      m('c1', '2026-12-22', 'CREDITO MESMA TITULARIDADE', 50, 'cartao_9', 'Same person transfer'),
      m('k1', '2026-12-05', 'PORTABILIDADE DE SALARIO', 5000, 'conta_1', 'Same person transfer', { _manual: true, _autoKind: false, kind: 'neutral', category: 'outros' }),
      // sem a marca do banco, o par é achado pela descrição de transferência (regra que já existia)
      m('h1', '2026-12-13', 'TED ENVIADA', -610, 'conta_1', null), m('h2', '2026-12-14', 'TED RECEBIDA', 610, 'conta_2', null)
    ] };
  // Contexto próprio, com o código de classificação inteiro lendo estes mesmos dados.
  const reclass = eval('(() => { var dados = globalThis.dadosPortTeste; const movs = () => dados.movimentacoes; const categorias = () => dados.config.categorias_e_orcamentos;' +
    'const salvar = async () => {}; const mostrarToast = () => {}; const esconderToast = () => {};' + trechoReparo +
    script.slice(script.indexOf('function classificar(m)'), script.indexOf('function dadosPadrao')) + '; return reclassificarAutomaticas; })()');
  await reclass();
  const v = Object.fromEntries(globalThis.dadosPortTeste.movimentacoes.map(x => [x.id, x.kind + '/' + x.category]));
  confere('portabilidade de salário e 13º marcados pelo banco como mesma titularidade, sem débito correspondente, entram como receita',
    v.s1 === 'income/receita' && v.s2 === 'income/receita' && v.s3 === 'income/receita', v);
  confere('transferência entre contas próprias com par (débito em outra conta, mesmo valor, até 2 dias) continua neutra dos dois lados',
    v.g1 === 'neutral/outros' && v.g2 === 'neutral/outros' && v.g3 === 'neutral/outros' && v.g4 === 'neutral/outros' && v.h1 === 'neutral/outros' && v.h2 === 'neutral/outros', v);
  confere('saída de mesma titularidade sem par não vira despesa; pagamento de fatura, aplicação, resgate, Pix do próprio nome e crédito no cartão seguem neutros; correção manual não é tocada',
    v.d1 === 'neutral/outros' && v.f1 === 'neutral/cartao' && v.f2 === 'neutral/cartao' && v.i1 === 'neutral/investimentos' && v.i2 === 'neutral/investimentos' &&
    v.p1 === 'neutral/outros' && v.c1 === 'neutral/outros' && v.k1 === 'neutral/outros', v);
  const dez = totaisTeste(globalThis.dadosPortTeste.movimentacoes.filter(x => x.date.startsWith('2026-12')));
  confere('o salário e o 13º aparecem no total de receitas de dezembro (7.500) e nada vira despesa', dez.receitas === 7500 && dez.despesas === 0, dez);
}
confere('composição simplificada: 4 linhas e detalhes fechados por padrão',
  html.includes("linha('Receitas', c.receitas") &&
  html.includes("linha('Despesas', c.despesas") &&
  html.includes("linha('Saldo do mês', c.saldo") &&
  html.includes('Neutros fora da conta (') &&
  html.includes('id="composicao-detalhes-btn">Ver detalhes</button>') &&
  html.includes('id="composicao-detalhes" hidden'));


confere('Ajustes em seções recolhíveis fechadas, uma aberta por vez, com busca',
  ['Bancos e sincronização','Compartilhado','Categorias','Planejamento',
   'Automações e alertas','Backup e exportação','Atualização do app','Tour e ajuda',
   'id="ajustes-busca"','secao-corpo','data-abrir-secao','organizarAjustes()']
    .every(x => html.includes(x)));

// Prova do Access: com as variáveis, cabeçalho forjado não entra.
const par = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048,
  publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const jwk = { ...await crypto.subtle.exportKey('jwk', par.publicKey), kid: 'k1' };
const b64 = v => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');
const token = async corpo => { const base = b64({ alg: 'RS256', kid: 'k1' }) + '.' + b64(corpo);
  return base + '.' + Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', par.privateKey, Buffer.from(base))).toString('base64url'); };
globalThis.fetch = async () => new Response(JSON.stringify({ keys: [jwk] }));
const envAccess = { ...env, ACCESS_DOMINIO: 'eq.cloudflareaccess.com', ACCESS_AUD: 'aud1' };
const pedir = async headers => (await worker.fetch(req('/api/regras', { headers }), envAccess)).status;
const valido = { iss: 'https://eq.cloudflareaccess.com', aud: ['aud1'], email: 'dono@exemplo.com', exp: Date.now() / 1000 + 60 };
confere('com Access configurado, cabeçalho de e-mail forjado não entra',
  await pedir({ 'cf-access-authenticated-user-email': 'dono@exemplo.com' }) === 403);
confere('token do Access válido entra', await pedir({ 'cf-access-jwt-assertion': await token(valido) }) === 200);
confere('token vencido ou de outra aplicação não entra',
  await pedir({ 'cf-access-jwt-assertion': await token({ ...valido, exp: 1 }) }) === 403 &&
  await pedir({ 'cf-access-jwt-assertion': await token({ ...valido, aud: ['outra'] }) }) === 403);

// Cálculos de verdade: o código de src/ rodando isolado, sem tela.
const { montar } = await import('./montar.mjs');
confere('index.html está em dia com src/ (rode: node montar.mjs)', montar() === html);
const vm = await import('node:vm');
function carregarApp(extra = {}) {
  const codigo = montar().match(/<script>([\s\S]*)<\/script>/)[1];
  const ctx = vm.createContext({ console, Intl, URL, URLSearchParams, setTimeout, clearTimeout, AbortController,
    document: { querySelector: () => null, querySelectorAll: () => [] },
    window: {}, navigator: { onLine: false }, localStorage: { getItem: () => null, setItem() {} },
    location: { origin: 'https://app.exemplo.com', protocol: 'https:' }, ...extra });
  vm.runInContext(codigo.slice(0, codigo.indexOf("document.querySelectorAll('#nav button').forEach(b =>\n  b.addEventListener")), ctx);
  return expr => vm.runInContext(expr, ctx);
}
const app = carregarApp();
app(`dados = dadosPadrao(); dados.config.contas.push({ id: 'cc', name: 'Cartão', type: 'Cartão de crédito', fechamentoDia: 31 });
  dados.movimentacoes = [
    { id: '1', date: '2026-12-02', amount: 1000, kind: 'income', category: 'receita', desc: 'SALARIO', account: 'manual' },
    { id: '2', date: '2026-12-03', amount: -300, kind: 'expense', category: 'mercado', desc: 'MERCADO', account: 'manual' }]`);
confere('resumo do mês: saldo 700', app(`resumoMes('2026-12').saldo`) === 700);
const fatura = app(`previsaoFatura('cc')`);
confere('fechamento no dia 31 gera ciclo com datas válidas',
  !Number.isNaN(Date.parse(fatura.inicioCiclo)) && !Number.isNaN(Date.parse(fatura.fimCiclo)) && Number.isFinite(fatura.projecao));
confere('"05/12" em conta corrente não é parcela',
  app(`extrairParcela({ desc: 'PIX TRANSF JOAO 05/12', account: 'manual' })`) === null &&
  app(`extrairParcela({ desc: 'LOJA 05/12', account: 'cc' })`) === '5/12');
confere('regra com acento casa', app(`dados.config.catRules = { 'padaria são joão': 'alimentacao' };
  autocat('PADARIA SÃO JOÃO')`) === 'alimentacao');
app('dados.config.catRules = {}');
confere('palavra mais longa vence: Mercado Livre é Compras, supermercado continua Mercado',
  app(`autocat('MERCADO LIVRE *PRODUTO')`) === 'compras' && app(`autocat('SUPERMERCADO EXEMPLO')`) === 'mercado' &&
  app(`autocat('MERCADO DA ESQUINA')`) === 'mercado');
confere('posto com "tim" no nome é Transporte, não Moradia', app(`autocat('POSTO TIM MAIA LTDA')`) === 'transporte');
const classe = (desc, amount, account = 'manual') => app(`JSON.stringify(classificarAuto({ desc: ${JSON.stringify(desc)}, amount: ${amount}, account: ${JSON.stringify(account)} }))`);
confere('DARF e INSS são despesa, não investimento',
  ['DARF TESOURO NACIONAL', 'INSS PREVIDENCIA SOCIAL'].every(x => JSON.parse(classe(x, -100)).kind === 'expense'));
confere('aplicação e resgate continuam neutros',
  JSON.parse(classe('APLICACAO CDB', -1500)).kind === 'neutral' && JSON.parse(classe('RESGATE TESOURO DIRETO', 800)).kind === 'neutral');
confere('adiantamento salarial é receita; empréstimo continua neutro',
  JSON.parse(classe('ADIANTAMENTO SALARIAL', 2000)).kind === 'income' && JSON.parse(classe('EMPRESTIMO PESSOAL CREDITADO', 5000)).kind === 'neutral');

// Dois aparelhos contra o servidor de verdade, com SQLite.
const { DatabaseSync } = await import('node:sqlite');
const sqlite = new DatabaseSync(':memory:');
const d1 = { prepare: sql => { const s = { args: [], bind(...a) { s.args = a; return s; },
    async run() { return { meta: { changes: Number(sqlite.prepare(sql).run(...s.args).changes) } }; },
    async all() { return { results: sqlite.prepare(sql).all(...s.args) }; },
    async first() { return sqlite.prepare(sql).get(...s.args) || null; } }; return s; },
  batch: async ss => { const out = []; for (const s of ss) out.push(await s.run()); return out; } };
const envNuvem = { DB: d1, EMAIL_PERMITIDO: 'dono@exemplo.com' };
const aparelho = () => carregarApp({ navigator: { onLine: true }, setTimeout: () => 0,
  fetch: (rota, o = {}) => worker.fetch(req(rota, { ...o,
    headers: { ...o.headers, 'cf-access-authenticated-user-email': 'dono@exemplo.com' } }), envNuvem) });
const cel = aparelho(), pc = aparelho();
cel(`dados = dadosPadrao(); dados.movimentacoes.push(
  { id: 'a', date: '2026-12-01', desc: 'X', amount: -10, account: 'manual', category: 'outros', kind: 'expense' },
  { id: 'b', date: '2026-12-02', desc: 'Y', amount: -20, account: 'manual', category: 'outros', kind: 'expense' })`);
pc('dados = dadosPadrao()');
await cel('sincronizarNuvem()'); await pc('sincronizarNuvem()');
confere('segundo aparelho recebe as movimentações', pc('movs().length') === 2);
pc(`Object.assign(movs()[0], { category: 'mercado', _manual: true }); planejamento().metas.push({ id: 'm1', nome: 'Reserva' })`);
cel(`dados.apagadas = ['b']; dados.movimentacoes = movs().filter(m => m.id !== 'b')`);
await pc('sincronizarNuvem()'); await cel('sincronizarNuvem()'); await pc('sincronizarNuvem()');
confere('correção, meta e exclusão valem nos dois',
  [cel, pc].every(a => a('movs().length') === 1 && a('movs()[0].category') === 'mercado' && a('planejamento().metas.length') === 1));

// v2.0.11: câmbio neutro, regra manual vence, conta de consumo como "fatura"
// e parcela herdando a classificação da anterior.
dados = dadosPadrao();
confere('câmbio e IOF de câmbio são neutros',
  classificar({ desc: 'CAMBIO COMPRA MOEDA', amount: -5000, account: 'c6' }).kind === 'neutral' &&
  classificar({ desc: 'IOF CAMBIO', amount: -55, account: 'c6' }).kind === 'neutral');
confere('conta de gás paga como fatura é despesa, não pagamento de cartão',
  classificar({ desc: 'PAGAMENTO FATURA DE GAS', amount: -120, account: 'c6' }).kind === 'expense' &&
  classificar({ desc: 'PAGAMENTO FATURA CARTAO', amount: -3000, account: 'c6' }).kind === 'neutral');
dados.config.catRules = { [normDescTeste('PAGAMENTO FATURA LOJA Q')]: 'compras', [normDescTeste('APLICACAO AMIGO')]: 'a-receber' };
confere('regra manual vence a classificação automática',
  classificar({ desc: 'PAGAMENTO FATURA LOJA Q', amount: -300, account: 'c6' }).category === 'compras' &&
  classificar({ desc: 'PAGAMENTO FATURA LOJA Q', amount: -300, account: 'c6' }).kind === 'expense' &&
  classificar({ desc: 'APLICACAO AMIGO', amount: -300, account: 'c6' }).kind === 'neutral');
dados.config.catRules = {};
dados.movimentacoes = [
  { id: 'p3', date: '2026-11-10', desc: 'LOJA PARCELADA 03/10', amount: -200, account: 'cartao_1', category: 'a-receber', kind: 'neutral', _manual: true, _autoKind: false },
  { id: 'q1', date: '2026-11-10', desc: 'OUTRA LOJA 01/05', amount: -90, account: 'cartao_1', category: 'compras', kind: 'expense', _autoKind: true }
];
confere('parcela herda a classificação da parcela anterior da mesma compra',
  classificar({ id: 'p4', date: '2026-12-10', desc: 'LOJA PARCELADA 04/10', amount: -200, account: 'cartao_1' }).category === 'a-receber');
confere('parcela 2 de compra automática segue neutra, sem herdar a despesa da 1',
  classificar({ id: 'q2', date: '2026-12-10', desc: 'OUTRA LOJA 02/05', amount: -90, account: 'cartao_1' }).kind === 'neutral');
dados.config.parcelasNoMes = true;
confere('opção ligada: parcela 2 em diante conta como despesa no mês, com a categoria da anterior',
  classificar({ id: 'q2', date: '2026-12-10', desc: 'OUTRA LOJA 02/05', amount: -90, account: 'cartao_1' }).kind === 'expense' &&
  classificar({ id: 'q2', date: '2026-12-10', desc: 'OUTRA LOJA 02/05', amount: -90, account: 'cartao_1' }).category === 'compras' &&
  classificar({ desc: 'LOJA Z', amount: -100, account: 'c6cc_1234', parc: '3/10' }).kind === 'expense');
confere('opção ligada: o que foi corrigido na mão continua valendo para as parcelas seguintes',
  classificar({ id: 'p4', date: '2026-12-10', desc: 'LOJA PARCELADA 04/10', amount: -200, account: 'cartao_1' }).category === 'a-receber');
confere('opção ligada: pagamento de fatura continua neutro',
  classificar({ desc: 'PGTO FAT CARTAO', amount: -3000, account: 'c6' }).kind === 'neutral');
dados.config.parcelasNoMes = false;
confere('parcela de outra compra ou outro cartão não herda',
  classificar({ id: 'x4', date: '2026-12-10', desc: 'LOJA PARCELADA 04/10', amount: -200, account: 'cartao_2' }).category === 'cartao' &&
  classificar({ id: 'y4', date: '2026-12-10', desc: 'MERCADO TAL 04/10', amount: -200, account: 'cartao_1' }).category === 'cartao');
dados = antes;

// Sem configurar nada: o primeiro token válido do dono liga a proteção.
const envAuto = { DB: d1, EMAIL_PERMITIDO: 'dono@exemplo.com' };
const pedirAuto = async headers => (await worker.fetch(req('/api/regras', { headers }), envAuto)).status;
const donoSemToken = { 'cf-access-authenticated-user-email': 'dono@exemplo.com' };
confere('antes do primeiro token vale o cabeçalho', await pedirAuto(donoSemToken) === 200);
confere('token válido do dono entra',
  await pedirAuto({ 'cf-access-jwt-assertion': await token(valido) }) === 200);
confere('depois disso, cabeçalho forjado não entra mais', await pedirAuto(donoSemToken) === 403);

// Leitor de cupom: o texto colado ou escaneado vira itens neste aparelho, sem serviço de fora.
const cupom = texto => JSON.parse(app(`JSON.stringify(lerCupom(${JSON.stringify(texto)}))`));
const valoresDe = c => c.itens.map(i => i.valor).join();
let lido = cupom(`SUPERMERCADO EXEMPLO LTDA
CNPJ: 12.345.678/0001-90  IE: 123.456.789.110
Código Descrição Qtde UN Vl Unit Vl Total
7891234560012 ARROZ BRANCO T1 5KG
1 UN X 28,90 28,90
7891234560029 CARNE MOIDA KG
1,032 KG X 41,18 42,50
7891234560036 CERVEJA LATA 350ML C/12
2 UN X 29,95 59,90
Qtde. total de itens 3
Valor total R$ 131,30
Desconto R$ 1,30
Valor a Pagar R$ 130,00
Cartão de Crédito 130,00
3523 1212 3456 7800 0190 6500 1000 0123 4510 0012 3456
Tributos Totais Incidentes (Lei Federal 12.741/2012): R$ 21,40`);
confere('cupom de mercado: item em duas linhas, peso e código não viram dinheiro, total é o valor pago',
  valoresDe(lido) === '28.9,42.5,59.9' && lido.total === 130 && lido.desconto === 1.3 && lido.totalLido && !lido.conferir &&
  lido.itens[0].nome === 'Arroz branco t1 5kg' && lido.itens[2].qtd === 2 && lido.loja === 'Supermercado exemplo ltda');
lido = cupom('RESTAURANTE EXEMPLO\nMESA 12\n2 CHOPP PILSEN 300ML 12,00 24,00\n1 PIZZA MARGUERITA G 62,00\n3 x REFRIGERANTE LATA 7,50 22,50\nSUBTOTAL 108,50\nSERVICO 10% 10,85\nTOTAL 119,35');
confere('conta de restaurante: quantidade na frente e os 10% entram como acréscimo, não como item',
  valoresDe(lido) === '24,62,22.5' && lido.itens[0].qtd === 2 && lido.itens[2].qtd === 3 && lido.acrescimo === 10.85 &&
  lido.total === 119.35 && !lido.conferir);
lido = cupom('PADARIA EXEMPLO\nPAO FRANCES KG\n8,40\nLEITE INTEGRAL 1L\n5,99\nTOTAL\n14,39');
confere('valor na linha de baixo do nome, e total na linha de baixo da palavra', valoresDe(lido) === '8.4,5.99' && lido.total === 14.39 &&
  lido.itens[1].nome === 'Leite integral 1l');
lido = cupom('MERCADINHO EXEMPLO\nSABAO EM PO 1KG\nDETERGENTE 500ML\nESPONJA C/3\nAMACIANTE 2L\nTOTAL\n15,90\n4,98\n6,50\n12,90\n40,28');
confere('texto lido em colunas (nomes num bloco, valores em outro) volta a casar nome com valor',
  valoresDe(lido) === '15.9,4.98,6.5,12.9' && lido.total === 40.28 && !lido.conferir &&
  lido.itens[0].nome === 'Sabao em po 1kg' && lido.itens[3].nome === 'Amaciante 2l');
lido = cupom('mercado exemplo\narroz branco 5kg R$ 28, 90\nfeijao 1kg RS 8,49\nQUEIJO KG 0,350 KG X 59,90 (2.94) 20.97\n“TOTAL 58,36');
confere('ruído de leitura por câmera: RS no lugar de R$, vírgula solta, ponto no lugar da vírgula, sujeira antes do total',
  valoresDe(lido) === '28.9,8.49,20.97' && lido.total === 58.36 && lido.totalLido && !lido.conferir);
lido = cupom('PAO 8,40\nLEITE 5,99\nCAFE 18,90');
const comTotalSolto = cupom('PAO 8,40\nLEITE 5,99\nCAFE 18,90\n33,29');
confere('sem linha de total a leitura avisa; valor solto igual à soma dos itens é o total',
  lido.itens.length === 3 && lido.totalLido === false && lido.total === 33.29 &&
  comTotalSolto.itens.length === 3 && comTotalSolto.totalLido === true && comTotalSolto.total === 33.29);
lido = cupom('PIZZA 62,00\nREFRIGERANTE 7,50\nTOTAL 125,95');
confere('soma dos itens que não fecha com o total pede conferência', lido.conferir === true && lido.diferenca === 56.45);
confere('texto que não é cupom não vira item', cupom('Reunião às 10 horas na sala 2').itens.length === 0 && cupom('').itens.length === 0 &&
  cupom('CNPJ 12.345.678/0001-90\nChave de acesso 3523 1212 3456').itens.length === 0);
const partes = (itens, total) => JSON.parse(app(`JSON.stringify(repartirCupom(${JSON.stringify(itens)}, ${total}))`));
const marcados = [{ valor: 28.9, quem: 'meio' }, { valor: 16.98, quem: 'meio' }, { valor: 59.9, quem: 'outro' }, { valor: 89.9, quem: 'eu' }, { valor: 18.4, quem: 'meio' }];
confere('divisão por item: o desconto entra na proporção e as partes fecham com o total pago',
  partes(marcados, 210).minha === 119.71 && partes(marcados, 210).outro === 90.29 &&
  partes(marcados, 214.08).minha === 122.04 && partes(marcados, 214.08).outro === 92.04 &&
  partes([{ valor: 50, quem: 'eu' }], 55).outro === 0 &&
  [10.01, 33.33, 0.03, 99.99].every(t => { const r = partes([{ valor: t, quem: 'meio' }], t); return Math.round((r.minha + r.outro) * 100) === Math.round(t * 100); }));
const paraEnvio = JSON.parse(app(`JSON.stringify(cupomParaEnvio(Array.from({ length: 60 }, (_, i) => ({ nome: 'Item ' + i, valor: 1 + i, quem: ['eu', 'outro', 'meio'][i % 3] }))))`));
confere('cupom comprido acompanha o gasto resumido em até 40 linhas, sem perder valor',
  paraEnvio.length === 40 && paraEnvio.reduce((t, x) => t + x.v, 0) === 1830 && paraEnvio.every(x => ['eu', 'outro', 'meio'].includes(x.q)));
app(`dados.compartilhadoResumo = { parceiros: [{ id: 'p1', nome: '<b>Bia</b>' }], eventos: [], fila: [] }`);
const linhaGasto = app(`htmlGastoLinha({ id: 'g1', tipo: 'gasto', parceiroId: 'p1', descricao: '<img src=x onerror=alert(1)>', data: '2026-12-20',
  total: 10, parteMinha: 5, parteOutro: 5, restante: 5, pagador: 'eu', status: 'pendente', envio: 'recebido', grupoNome: '<i>g</i>' })`);
confere('descrição, nome e grupo vindos do outro app saem como texto na lista de gastos',
  !/<img|<b>|<i>/.test(linhaGasto) && linhaGasto.includes('&lt;img'));
confere('sem lookbehind no código da tela (Safari antigo não abre o app inteiro)', !/\(\?<[=!]/.test(script));

// Pedido de ajuste, resposta, recusa e cancelamento: dois apps de verdade, com SQLite, falando pela rede simulada.
const bancoAjuste = () => { const sq = new DatabaseSync(':memory:');
  return { sq, prepare: sql => { const st = { args: [], bind(...a) { st.args = a; return st; },
      async run() { return { meta: { changes: Number(sq.prepare(sql).run(...st.args).changes) } }; },
      async all() { return { results: sq.prepare(sql).all(...st.args) }; },
      async first() { return sq.prepare(sql).get(...st.args) || null; } }; return st; },
    batch: async ss => { const out = []; for (const x of ss) out.push(await x.run()); return out; } }; };
const envsAj = Object.fromEntries(['iris', 'joao'].map(n => [n, { DB: bancoAjuste(), EMAIL_PERMITIDO: n + '@exemplo.com', ASSETS: { fetch: async () => new Response('app') } }]));
const donoAj = n => async (rota, corpo) => { const res = await worker.fetch(new Request('https://' + n + '.exemplo.com' + rota, {
    method: corpo ? 'POST' : 'GET', headers: { 'cf-access-authenticated-user-email': n + '@exemplo.com', 'content-type': 'application/json' },
    body: corpo ? JSON.stringify(corpo) : undefined }), envsAj[n]);
  return { status: res.status, ...(await res.json()) }; };
const iris = donoAj('iris'), joao = donoAj('joao');
const redeAj = { fora: new Set(), antigo: new Set(), passou: [] };
globalThis.fetch = async (url, o = {}) => {
  const n = String(url).match(/https:\/\/(\w+)\.exemplo\.com/)?.[1];
  const corpo = JSON.parse(o.body || '{}');
  if (!envsAj[n] || redeAj.fora.has(n)) throw new Error('rede fora');
  if (redeAj.antigo.has(n) && corpo.tipo === 'recursos')
    return new Response(JSON.stringify({ ok: true, recursos: ['pagou-outro'] }), { headers: { 'content-type': 'application/json' } });
  redeAj.passou.push(corpo.tipo);
  return worker.fetch(new Request(String(url), o), envsAj[n]);
};
const conviteAj = await iris('/api/compartilhado/convite', { nome: 'Íris' });
await joao('/api/compartilhado/aceitar', { codigo: conviteAj.codigo, nome: 'João' });
const idJoao = (await iris('/api/compartilhado/estado')).parceiros[0].id, idIris = (await joao('/api/compartilhado/estado')).parceiros[0].id;
const gastoAj = async (quem, desc) => (await quem('/api/compartilhado/estado')).eventos.find(ev => ev.descricao === desc);
const saldoAj = async quem => (await quem('/api/compartilhado/estado')).parceiros[0].saldo;
const lancarAj = (desc, total, parteMinha, extra = {}) => iris('/api/compartilhado/dividir', { parceiroId: idJoao, descricao: desc, data: '2026-12-20', total, parteMinha, ...extra });
const ajustar = (quem, eventoId, acao, extra = {}) => quem('/api/compartilhado/ajuste', { eventoId, acao, ...extra });

redeAj.antigo.add('joao');
await lancarAj('Teste', 10, 5);
let gI = await gastoAj(iris, 'Teste'), gJ, rAj = await ajustar(iris, gI.id, 'cancelar');
confere('app da outra pessoa sem o recurso de ajuste: a ação é negada com a explicação e nada muda',
  rAj.status === 409 && rAj.semRecurso === true && /Atualizar agora/.test(rAj.erro) && (await gastoAj(iris, 'Teste')).status === 'pendente');
redeAj.antigo.delete('joao'); redeAj.fora.add('joao');
rAj = await ajustar(iris, gI.id, 'cancelar');
confere('sem conseguir falar com o outro app na primeira vez: avisa e nada muda',
  rAj.status === 502 && /Nada foi mudado/.test(rAj.erro) && (await gastoAj(iris, 'Teste')).status === 'pendente');
redeAj.fora.delete('joao');
rAj = await ajustar(iris, gI.id, 'cancelar', { motivo: 'era teste' });
gI = await gastoAj(iris, 'Teste'); gJ = await gastoAj(joao, 'Teste');
confere('quem lançou cancela: sai do saldo dos dois e o motivo chega ao outro lado',
  rAj.ok && gI.status === 'cancelado' && gI.fim.por === 'eu' && gJ.status === 'cancelado' && gJ.fim.por === 'outro' &&
  gJ.fim.motivo === 'era teste' && await saldoAj(iris) === 0 && await saldoAj(joao) === 0 &&
  (await ajustar(iris, gI.id, 'cancelar')).repetido === true);

await lancarAj('Mercado', 300, 150, { itens: [{ n: 'Arroz', v: 100, q: 'meio' }, { n: 'Cerveja', v: 100, q: 'outro' }, { n: 'Fraldas', v: 100, q: 'eu' }] });
gJ = await gastoAj(joao, 'Mercado');
confere('itens do cupom chegam ao outro lado com o dono de cada um visto do lado de lá',
  gJ.itens.map(x => x.n + ':' + x.q).join() === 'Arroz:meio,Cerveja:eu,Fraldas:outro' &&
  (await gastoAj(iris, 'Mercado')).itens.map(x => x.q).join() === 'meio,outro,eu');
rAj = await ajustar(joao, gJ.id, 'pedir', { parteMinha: 100, motivo: 'Não bebi.' });
gI = await gastoAj(iris, 'Mercado'); gJ = await gastoAj(joao, 'Mercado');
confere('pedido de ajuste aparece nos dois lados e o saldo não muda enquanto está em discussão',
  rAj.ok && gJ.pedido.estado === 'aberto' && gJ.pedido.de === 'eu' && gJ.pedido.parteMinha === 100 &&
  gI.pedido.estado === 'aberto' && gI.pedido.de === 'outro' && gI.pedido.parteOutro === 100 && gI.pedido.motivo === 'Não bebi.' &&
  await saldoAj(iris) === 150 && await saldoAj(joao) === -150 && gI.envio === 'enviado' && gJ.envio === 'recebido');
rAj = await ajustar(iris, gI.id, 'responder', { aceito: true });
gI = await gastoAj(iris, 'Mercado'); gJ = await gastoAj(joao, 'Mercado');
confere('quem lançou aceita: valor e saldo novos nos dois lados, com o histórico do que aconteceu',
  rAj.ok && gI.parteOutro === 100 && gI.parteMinha === 200 && gJ.parteMinha === 100 && gJ.parteOutro === 200 &&
  gI.pedido.estado === 'aceito' && gJ.pedido.estado === 'aceito' && await saldoAj(iris) === 100 && await saldoAj(joao) === -100 &&
  gI.log.map(x => x.por + ':' + x.acao).join() === 'outro:pediu,eu:aceitou' && gJ.log.map(x => x.por + ':' + x.acao).join() === 'eu:pediu,outro:aceitou');
await ajustar(joao, gJ.id, 'pedir', { motivo: 'Acho que o total está errado.' });
rAj = await ajustar(iris, gI.id, 'responder', { aceito: false, motivo: 'Conferi a nota.' });
gJ = await gastoAj(joao, 'Mercado');
confere('contestação sem valor, e quem lançou mantém: nada muda e a resposta chega',
  rAj.ok && gJ.pedido.estado === 'negado' && gJ.pedido.resposta === 'Conferi a nota.' && gJ.parteMinha === 100 && await saldoAj(joao) === -100);
await ajustar(joao, gJ.id, 'pedir', { parteMinha: 50, motivo: 'Acho que é 50.' });
rAj = await ajustar(iris, gI.id, 'responder', { aceito: true, total: 280, parteOutro: 70, motivo: 'Fecho em 70.' });
gI = await gastoAj(iris, 'Mercado'); gJ = await gastoAj(joao, 'Mercado');
confere('resposta com valor diferente do pedido corrige os dois lados e não é contada como aceite',
  rAj.ok && gI.total === 280 && gI.parteOutro === 70 && gI.parteMinha === 210 && gJ.total === 280 && gJ.parteMinha === 70 &&
  gI.pedido.estado === 'corrigido' && gJ.pedido.estado === 'corrigido' && gJ.log.at(-1).acao === 'corrigiu' && await saldoAj(joao) === -70);
confere('correção com os mesmos valores e valores sem sentido são negados',
  (await ajustar(iris, gI.id, 'responder', { aceito: true, parteOutro: 70 })).status === 400 &&
  (await ajustar(joao, gJ.id, 'pedir', { parteMinha: 0, motivo: 'zero' })).status === 400 &&
  (await ajustar(joao, gJ.id, 'pedir', { parteMinha: 500, motivo: 'demais' })).status === 400 &&
  (await ajustar(joao, gJ.id, 'pedir', { parteMinha: -5, motivo: 'negativo' })).status === 400 && (await gastoAj(joao, 'Mercado')).parteMinha === 70);
confere('cada um só faz o que é do seu papel: quem recebeu não cancela nem responde, quem lançou não pede nem recusa',
  (await ajustar(joao, gJ.id, 'cancelar')).status === 400 && (await ajustar(joao, gJ.id, 'responder', { aceito: true, parteOutro: 10 })).status === 400 &&
  (await ajustar(iris, gI.id, 'recusar', { motivo: 'x' })).status === 400 && (await ajustar(iris, gI.id, 'pedir', { motivo: 'x' })).status === 400 &&
  (await gastoAj(iris, 'Mercado')).status === 'pendente');

await lancarAj('Uber', 80, 40);
gJ = await gastoAj(joao, 'Uber');
confere('recusar sem motivo não passa', (await ajustar(joao, gJ.id, 'recusar', { motivo: '' })).status === 400);
rAj = await ajustar(joao, gJ.id, 'recusar', { motivo: 'Não fui nesse Uber.' });
gI = await gastoAj(iris, 'Uber');
confere('quem recebeu recusa: o gasto sai do saldo dos dois e quem lançou lê o motivo',
  rAj.ok && gI.status === 'recusado' && gI.fim.por === 'outro' && gI.fim.motivo === 'Não fui nesse Uber.' &&
  (await gastoAj(joao, 'Uber')).fim.por === 'eu' && await saldoAj(iris) === 70 && await saldoAj(joao) === -70 &&
  (await ajustar(joao, gJ.id, 'recusar', { motivo: 'de novo' })).repetido === true);

const segredoAj = JSON.parse(envsAj.iris.DB.sq.prepare('SELECT json FROM comp_estado WHERE id = 1').get().json).parceiros[0].segredo;
const { createHmac } = await import('node:crypto');
const avisarIris = async (obj, chave = segredoAj) => { const corpo = JSON.stringify(obj);
  const res = await worker.fetch(new Request('https://iris.exemplo.com/api/muse/compartilhado/webhook', { method: 'POST',
    headers: { 'content-type': 'application/json', 'x-comp-assinatura': createHmac('sha256', chave).update(corpo).digest('hex') }, body: corpo }), envsAj.iris);
  return { status: res.status, ...(await res.json()) }; };
gI = await gastoAj(iris, 'Mercado');
confere('aviso de recusa sem a assinatura do pareamento não entra',
  (await avisarIris({ tipo: 'gasto-recusado', parId: idJoao, eventoId: gI.id, motivo: 'x' }, 'segredo-errado')).status === 401 &&
  (await gastoAj(iris, 'Mercado')).status === 'pendente');
confere('mesmo assinado, quem recebeu o gasto não cancela nem responde pelo webhook',
  (await avisarIris({ tipo: 'gasto-cancelado', parId: idJoao, eventoId: gI.id })).status === 400 &&
  (await avisarIris({ tipo: 'gasto-ajuste-resposta', parId: idJoao, eventoId: gI.id, ajusteId: 'aj-x', aceito: true,
    total: 280, parteRemetente: 279, parteDestinatario: 1 })).status === 400 && (await gastoAj(iris, 'Mercado')).parteOutro === 70);
const pedidoFixo = { tipo: 'gasto-ajuste-pedido', parId: idJoao, eventoId: gI.id, pedidoId: 'ped-fixo', motivo: 'repetido', parteRemetente: 60 };
const logAntes = gI.log.length;
confere('o mesmo pedido entregue duas vezes conta uma; aviso de gasto desconhecido não trava a fila de quem mandou',
  (await avisarIris(pedidoFixo)).registrado === true && (await avisarIris(pedidoFixo)).repetido === true &&
  (await gastoAj(iris, 'Mercado')).log.length === logAntes + 1 &&
  (await avisarIris({ tipo: 'gasto-recusado', parId: idJoao, eventoId: 'nao-existe', motivo: 'x' })).desconhecido === true);
await ajustar(iris, gI.id, 'responder', { aceito: false, motivo: 'fica como está' });

redeAj.fora.add('joao');
await lancarAj('Cinema', 50, 25);
gI = await gastoAj(iris, 'Cinema');
rAj = await ajustar(iris, gI.id, 'cancelar', { motivo: 'lancei errado' });
confere('com o outro app fora do ar a ação vale aqui e os avisos ficam na fila',
  rAj.ok && (await gastoAj(iris, 'Cinema')).status === 'cancelado' && rAj.resumo.fila.length === 2);
redeAj.fora.delete('joao'); redeAj.passou.length = 0;
await iris('/api/compartilhado/reenviar', {});
confere('quando a rede volta os avisos chegam na ordem e o outro lado termina com o gasto cancelado',
  redeAj.passou.join() === 'gasto-dividido,gasto-cancelado' && (await gastoAj(joao, 'Cinema')).status === 'cancelado' &&
  (await iris('/api/compartilhado/estado')).fila.length === 0 && await saldoAj(joao) === -70);

await iris('/api/compartilhado/acerto-pix', { parceiroId: idJoao, valor: 70, data: '2026-12-21' });
gJ = await gastoAj(joao, 'Mercado');
confere('gasto que já entrou em acerto não aceita ajuste, recusa nem cancelamento',
  gJ.status === 'pago' && await saldoAj(joao) === 0 &&
  (await ajustar(joao, gJ.id, 'pedir', { parteMinha: 10, motivo: 'tarde' })).status === 409 &&
  (await ajustar(joao, gJ.id, 'recusar', { motivo: 'tarde' })).status === 409 &&
  (await ajustar(iris, gJ.id, 'cancelar', { motivo: 'tarde' })).status === 409 && (await gastoAj(iris, 'Mercado')).status === 'pago');

// Tour: cada passo aponta para algo que existe nas telas de hoje e que não nasce escondido.
const passosDoTour = JSON.parse(app(`JSON.stringify(passosTour())`));
const alvosRuins = passosDoTour.filter(p => p.seletor).filter(p => {
  const ids = [...p.seletor.matchAll(/#([\w-]+)/g)].map(m => m[1]), classes = [...p.seletor.matchAll(/\.([\w-]+)/g)].map(m => m[1]);
  return ids.some(id => !html.includes('id="' + id + '"') || new RegExp('id="' + id + '"[^>]*\\shidden').test(html)) ||
    classes.some(c => !new RegExp('class="[^"]*\\b' + c + '\\b').test(html));
}).map(p => p.titulo + ' ' + p.seletor);
confere('tour: todo passo aponta para um elemento que existe e não nasce escondido (' + passosDoTour.length + ' passos)',
  passosDoTour.length >= 12 && alvosRuins.length === 0, alvosRuins);
confere('tour: passo de tela que ainda não abriu não destaca elemento da tela errada, e as telas do passo existem',
  html.includes('const seletor = view === passo.view || fixoNaBarra ? passo.seletor : null;') && !/posicionarTour\(passo\.seletor/.test(html) &&
  passosDoTour.every(p => ['inicio', 'movs', 'cartoes', 'planejar', 'dividir', 'ajustes'].includes(p.view)));

// ---------- Telas novas: tema, ícones, paleta de categorias, navegação e Dividir ----------
const vis = carregarApp({ location: { origin: 'https://app.exemplo.com', protocol: 'https:', host: 'app.exemplo.com' } });
confere('descrição que o banco manda em maiúsculas fica legível; a que já veio certa não muda',
  vis(`descBonita('SUPERMERCADO EXEMPLO FILIAL 0123')`) === 'Supermercado Exemplo Filial 0123' &&
  vis(`descBonita('PIX RECEBIDO DE JOAO')`) === 'PIX Recebido de Joao' && vis(`descBonita('Uber *Trip')`) === 'Uber *Trip' &&
  vis(`descBonita('')`) === '' && vis(`descBonita('<b>X')`) === '<b>X');
confere('valor grande separa os centavos; iniciais e primeiro nome saem do nome inteiro',
  vis(`dinheiro(5875.52)`) === 'R$\u00a05.875<small>,52</small>' && vis(`iniciais('Bruno Henrique')`) === 'BH' &&
  vis(`iniciais('carla')`) === 'C' && vis(`primeiroNome('Bruno Henrique')`) === 'Bruno');
confere('nome de pessoa com HTML não vira marcação no avatar', !/<img/.test(vis(`avatar('<img src=x onerror=1>')`)));
confere('tema padrão é o escuro, e o claro tem os mesmos nomes de cor',
  vis(`temaEscolhido()`) === 'escuro' && ['--bg', '--s1', '--ink', '--ink2', '--acc-text', '--pos', '--neg', '--warn', '--btn', '--inv'].every(v =>
    html.slice(html.indexOf(':root[data-tema=claro]{'), html.indexOf('}', html.indexOf(':root[data-tema=claro]{'))).includes(v + ':')));
// Ícone sem desenho apareceria como um quadrado vazio: todo nome usado tem de existir.
const nomesDeIcone = new Set([...html.matchAll(/data-ic="([a-z-]+)"/g)].map(m => m[1]));
for (const m of html.matchAll(/\b(?:ic|ladrilho)\(([^()]*)\)/g)) {
  const primeiro = m[1].split(',')[0];
  for (const n of primeiro.matchAll(/'([a-z-]+)'/g)) nomesDeIcone.add(n[1]);
}
const semDesenho = [...nomesDeIcone].filter(n => !vis(`Boolean(ICONES[${JSON.stringify(n)}])`));
confere('todo ícone usado nas telas existe no conjunto de ícones (' + nomesDeIcone.size + ' nomes)',
  nomesDeIcone.size >= 25 && semDesenho.length === 0 && vis(`Object.values(ICONE_CAT).every(n => ICONES[n])`), semDesenho);
const coresPadrao = JSON.parse(vis(`JSON.stringify(dadosPadrao().config.categorias_e_orcamentos.map(c => corVisual(c.color)))`));
const tons = [...new Set(JSON.parse(vis(`JSON.stringify(Object.values(TOM_PADRAO))`)))];
const cssEscuro = html.slice(html.indexOf(':root{'), html.indexOf(':root[data-tema=claro]{'));
const cssClaro = html.slice(html.indexOf(':root[data-tema=claro]{'), html.indexOf('}', html.indexOf(':root[data-tema=claro]{')));
confere('cor padrão de categoria vira um tom da paleta nova; cor escolhida à mão fica como está',
  coresPadrao.every(c => /^var\(--c-[a-z]+\)$/.test(c)) && vis(`corVisual('#123456')`) === '#123456' && vis(`corVisual('#5ECFB0')`) === 'var(--c-aqua)');
confere('cada tom da paleta de categorias tem um passo no tema escuro e outro no claro',
  tons.length >= 8 && tons.every(tom => cssEscuro.includes('--c-' + tom + ':') && cssClaro.includes('--c-' + tom + ':')), tons);
confere('barra de baixo com as cinco abas, um só script, e Gastos, Você, perfil e convite como páginas com Voltar',
  ['inicio', 'movs', 'cartoes', 'planejar', 'dividir'].every(v => html.includes('<button data-view="' + v + '"')) &&
  html.split('<script').length === 2 && vis(`PRINCIPAIS.join()`) === 'inicio,movs,cartoes,planejar,dividir' &&
  vis(`PAGINAS_DIVIDIR.join()`) === 'pessoa,dividir-novo,convidar');
confere('primeiro acesso mostra as boas-vindas, com Começar e o caminho de quem já usa em outro aparelho',
  vis(`jaComecou()`) === false && ['id="comecar-zero"', 'for="arquivo"', 'id="arquivo"', 'id="msg-import"', 'class="bv"'].every(x => vis(`telaVazia()`).includes(x)));
const comecou = carregarApp({ localStorage: { getItem: k => (k === 'fp:comecou' ? '1' : null), setItem() {} } });
comecou(`dados = dadosPadrao()`);
confere('depois de Começar, sem nada lançado, a tela oferece conectar bancos, lançar na mão e importar',
  ['id="comecar-zero"', 'id="lancar-primeiro"', 'for="arquivo"', 'id="arquivo"'].every(x => comecou(`telaVazia()`).includes(x)) && !comecou(`telaVazia()`).includes('class="bv"'));
vis(`dados = dadosPadrao(); dados.compartilhadoNome = 'Ana';
  dados.config.contas.push({ id: 'cc', name: 'Cartão Exemplo', type: 'Cartão de crédito', fechamentoDia: 24, vencimentoDia: 2, limit: 8000 });
  dados.movimentacoes = [
    { id: '1', date: '2026-12-02', amount: 1000, kind: 'income', category: 'receita', desc: 'SALARIO', account: 'manual' },
    { id: '2', date: '2026-12-03', amount: -300, kind: 'expense', category: 'mercado', desc: 'MERCADO <b>DA ESQUINA', account: 'cc' },
    { id: '3', date: '2026-12-04', amount: -50, kind: 'neutral', category: 'cartao', desc: 'PAGAMENTO FATURA', account: 'manual' }];
  mesAtual = '2026-12';`);
const telaDe = f => vis(f);
confere('Início: sobra do mês, três atalhos, entradas e saídas e os últimos lançamentos',
  ['id="olho"', 'id="atalho-lancar"', 'id="atalho-cupom"', 'ir-dividir', 'data-kind="income"', 'data-kind="expense"', 'id="mais-inicio"', 'data-ir="movs"'].every(x => telaDe('telaInicio()').includes(x)) &&
  /Sobrou em dezembro/.test(telaDe('telaInicio()')) && telaDe('telaInicio()').includes('R$\u00a0700<small>,00</small>'));
confere('descrição com HTML vinda do banco não vira marcação em Início, Extrato, Gastos e Cartões',
  ['telaInicio()', 'telaMovs()', 'telaGastos()', 'telaCartoes()'].every(f => !telaDe(f).includes('<b>DA') && !/<b>da esquina/i.test(telaDe(f))) &&
  /Mercado &lt;b&gt;da Esquina|Mercado &lt;b&gt;Da Esquina/i.test(telaDe('telaMovs()')));
confere('Extrato: conta, mês, busca, chips de tipo e Divididos, e o dia só soma o que conta como gasto',
  ['id="f-conta"', 'id="mes-sel"', 'id="f-busca"', 'data-kind="expense"', 'id="f-divididos"', 'id="f-kind"', 'id="f-cat"', 'id="lista-movs"'].every(x => telaDe('telaMovs()').includes(x)) &&
  !/4 dez<\/span><span aria-hidden="true">·/.test(telaDe('telaMovs()')));
confere('Gastos, Cartões e Planejar montam com as peças das telas novas',
  ['data-gastos-modo="rosca"', 'data-gastos-modo="evolucao"', 'class="rosca"', 'details class="cat"'].every(x => telaDe('telaGastos()').includes(x)) &&
  ['class="cc-trilho"', 'data-cartao="cc"', 'Compras de dezembro', '% do limite de R$'].every(x => telaDe('telaCartoes()').includes(x)) &&
  ['id="plan-orc"', 'id="plan-metas"', 'id="plan-contas"', 'data-rolar="plan-orc"', 'data-bloco="Fechamento do mês"'].every(x => telaDe('htmlResumoPlanejar()').includes(x)));
confere('Você: nome de quem usa, endereço do app e escolha de tema',
  ['class="perfil-topo"', 'data-tema-escolha="escuro"', 'data-tema-escolha="claro"', 'data-tema-escolha="auto"', 'app.exemplo.com'].every(x => telaDe('telaAjustes()').includes(x)));
// Dividir: topo com o líquido, pessoas, o que pede atenção e as três listas.
const gastoComp = (id, parceiroId, descricao, total, parteMinha, pagador, extra = {}) => ({ id, parceiroId, grupoId: null, grupoNome: null, tipo: 'gasto', descricao,
  data: '2026-12-20', total, parteMinha, parteOutro: total - parteMinha, pagador, status: 'pendente', envio: pagador === 'eu' ? 'enviado' : 'recebido',
  criadoEm: '2026-12-20T12:00:00Z', pedido: null, fim: null, log: [], itens: null, ...extra });
const resumoComp = (parceiros, eventos) => vis(`dados.compartilhadoResumo = ${JSON.stringify({ ok: true, parceiros, grupos: [], eventos, fila: [] })}; divAba = 'aberto'; null`);
confere('Dividir sem ninguém pareado mostra o pareamento em vez de saldos',
  (resumoComp([], []), telaDe('telaDividir()').includes('id="comp-card"') && !telaDe('telaDividir()').includes('id="div-novo"') && telaDe('telaDividir()').includes('id="comp-conteudo"')));
resumoComp([{ id: 'p1', nome: 'Bruno Henrique', ativo: true, saldo: 182.4, pendentes: 2 }, { id: 'p2', nome: 'Carla', ativo: true, saldo: -60, pendentes: 1 },
  { id: 'p3', nome: 'Davi', ativo: true, saldo: 0, pendentes: 0 }, { id: 'p4', nome: 'Eva', ativo: false, saldo: 0, pendentes: 0 }],
  [gastoComp('g1', 'p1', 'Supermercado', 274.9, 137.45, 'eu'),
   gastoComp('g2', 'p1', 'Farmácia <i>x', 89.9, 44.95, 'eu', { pedido: { estado: 'aberto', de: 'outro', motivo: 'Era só <u>seu', parteMinha: 59.9, parteOutro: 30, em: '2026-12-21T10:00:00Z' } }),
   gastoComp('g3', 'p2', 'Jantar', 120, 60, 'outro'),
   gastoComp('g4', 'p1', 'Cinema', 96, 48, 'outro', { status: 'pago' })]);
const semTags = h => h.replace(/<[^>]+>/g, ' ').replace(/&nbsp;|\u00a0/g, ' ').replace(/\s+/g, ' ');
confere('topo do Dividir: líquido de todas as pessoas, o que há a receber e a pagar e o gasto em discussão',
  /Você tem a receber R\$ 122 ,40 A receber R\$ 182,40 · a pagar R\$ 60,00 · 1 gasto em discussão/.test(semTags(telaDe('htmlSaldos()'))) &&
  ['id="div-novo"', 'id="div-cobrar"', 'id="div-acertar"'].every(x => telaDe('htmlSaldos()').includes(x)) && !/disabled/.test(telaDe('htmlSaldos()')));
confere('fileira de pessoas: só as pareadas, cada uma com o saldo, e Convidar no fim',
  (telaDe('htmlPessoas()').match(/data-perfil=/g) || []).length === 3 && /Bruno<\/b><small class="pos">\+R\$\s?182,40/.test(telaDe('htmlPessoas()').replace(/\u00a0/g, ' ')) &&
  /Carla<\/b><small class="neg">−R\$\s?60,00/.test(telaDe('htmlPessoas()').replace(/\u00a0/g, ' ')) && /Davi<\/b><small class="">em dia/.test(telaDe('htmlPessoas()')) &&
  telaDe('htmlPessoas()').includes('data-ir="convidar"'));
confere('Pede sua atenção traz quem pediu, o gasto e o motivo, com HTML do outro app como texto',
  /Bruno pediu ajuste/.test(telaDe('htmlGastosAtencao()')) && telaDe('htmlGastosAtencao()').includes('data-gasto="g2"') &&
  telaDe('htmlGastosAtencao()').includes('Farmácia &lt;i&gt;x') && telaDe('htmlGastosAtencao()').includes('Era só &lt;u&gt;seu') &&
  !/<i>x|<u>seu/.test(telaDe('htmlGastosAtencao()') + telaDe('htmlGastos()')));
confere('listas do Dividir: em aberto, por mês e histórico separam o que ainda vale do que já passou',
  ['g1', 'g2', 'g3'].every(id => telaDe('htmlGastos()').includes('data-gasto="' + id + '"')) && !telaDe('htmlGastos()').includes('data-gasto="g4"') &&
  (vis(`divAba = 'historico'; null`), telaDe('htmlGastos()').includes('data-gasto="g4"') && !telaDe('htmlGastos()').includes('data-gasto="g1"') && telaDe('htmlGastos()').includes('id="gastos-historico"')) &&
  (vis(`divAba = 'mes'; null`), /dezembro de 2026/i.test(telaDe('htmlGastos()')) && /4 gastos/.test(telaDe('htmlGastos()'))));
vis(`divAba = 'aberto'; pessoaSel = 'p2'; null`);
confere('perfil de quem eu devo: saldo só com a pessoa, Já paguei, e só os gastos com ela',
  /Você deve a Carla R\$ 60 ,00 1 gasto em aberto/.test(semTags(telaDe('telaPessoa()'))) && /Já paguei/.test(telaDe('telaPessoa()')) && /Copiar resumo/.test(telaDe('telaPessoa()')) &&
  telaDe('telaPessoa()').includes('data-gasto="g3"') && !telaDe('telaPessoa()').includes('data-gasto="g1"') && telaDe('telaPessoa()').includes('id="perfil-desparear"'));
vis(`pessoaSel = 'p3'; null`);
confere('perfil de quem está em dia: Cobrar e Recebi ficam parados, Dividir continua',
  /Tudo acertado com Davi/.test(telaDe('telaPessoa()')) && (telaDe('htmlSaldoPessoa(parceiroPorId("p3"))').match(/disabled/g) || []).length === 2);
vis(`pessoaSel = 'nao-existe'; null`);
confere('perfil de pessoa que saiu do compartilhado explica em vez de quebrar', /não aparece mais/.test(telaDe('telaPessoa()')));
resumoComp([{ id: 'p1', nome: 'Bruno Henrique', ativo: true, saldo: -45.5, pendentes: 1 }], [gastoComp('g9', 'p1', 'Táxi', 91, 45.5, 'outro')]);
confere('devendo para uma pessoa só, o topo diz quanto e para quem, e Cobrar fica parado',
  /Você deve R\$ 45 ,50 para Bruno Henrique/.test(semTags(telaDe('htmlSaldos()'))) && /id="div-cobrar" disabled/.test(telaDe('htmlSaldos()')) && !/id="div-acertar" disabled/.test(telaDe('htmlSaldos()')));
resumoComp([{ id: 'p1', nome: 'Bruno Henrique', ativo: true, saldo: 0, pendentes: 0 }], []);
confere('sem nada em aberto o topo diz que está tudo acertado e a lista explica como começar',
  /Tudo acertado R\$ 0 ,00 Ninguém deve nada\./.test(semTags(telaDe('htmlSaldos()'))) && /id="div-acertar" disabled/.test(telaDe('htmlSaldos()')) &&
  /Nenhum gasto dividido ainda/.test(telaDe('htmlGastos()')) && telaDe('htmlGastosAtencao()') === '');

confere('tour e avisos chamam a página pelo nome de hoje (Você), sem mandar a pessoa a uma aba que não existe mais',
  passosDoTour.every(p => !/\b(em|nos|Em|Nos) Ajustes\b/.test(p.texto)) && !html.includes('Dá para desfazer nos Ajustes') &&
  !html.includes('Começar abre os Ajustes') && !/Nas outras abas, o mesmo botão/.test(html));
// Tela direto da release: chega sem token, cai na instalada quando precisa.
{
  const fetchAntes = globalThis.fetch;
  const cfg = {};
  const dbTela = { prepare(sql) { return { args: [], bind(...a) { this.args = a; return this; },
    async run() {
      if (sql.includes('INSERT OR REPLACE INTO config_tela')) cfg.fixar = this.args[0];
      if (sql.includes('DELETE FROM config_tela')) delete cfg.fixar;
      return { meta: { changes: 1 } };
    },
    async first() { return sql.includes('config_tela') && cfg.fixar ? { valor: cfg.fixar } : null; },
    async all() { return { results: [] }; } }; } };
  const envTela = { DB: dbTela, EMAIL_PERMITIDO: 'dono@exemplo.com',
    ASSETS: { fetch: async () => new Response("<script>const VERSAO_APP = '2.0.23';</script>",
      { headers: { 'x-origem': 'instalada' } }) } };
  let oficial = { versao: '2.0.24', tag: 'v2.0.24', servidor_minimo: '2.0.23' };
  let githubFora = false, indexErrado = false;
  globalThis.fetch = async (u) => {
    u = String(u);
    if (githubFora) throw new Error('sem rede');
    if (u.endsWith('/main/versao.json')) return new Response(JSON.stringify(oficial));
    const m = u.match(/\/(v[\d.]+)\/index\.html$/);
    if (m) return new Response("<script>const VERSAO_APP = '" +
      (indexErrado ? '9.9.9' : m[1].slice(1)) + "';</script>");
    if (/\/v[\d.]+\/(sw\.js|manifest\.webmanifest|icons\/)/.test(u)) return new Response('arquivo');
    return new Response('nao achei', { status: 404 });
  };
  const dono = { 'cf-access-authenticated-user-email': 'dono@exemplo.com' };
  const reconferir = async () => (await worker.fetch(req('/api/atualizacao?forcar=1', { headers: dono }), envTela)).json();
  const abrirTela = (c = '/') => worker.fetch(req(c), envTela);

  let info = await reconferir();
  let r = await abrirTela();
  confere('tela nova chega da release, sem token',
    r.headers.get('X-Financeiro-Tela') === 'v2.0.24' && (await r.text()).includes("'2.0.24'"));
  confere('tela da release mantém os cabeçalhos de segurança',
    r.headers.get('X-Frame-Options') === 'DENY' && r.headers.get('X-Content-Type-Options') === 'nosniff');
  confere('versão só de tela não pede publicação', info.precisaServidor === false && info.temNova === false);
  r = await abrirTela('/sw.js');
  confere('sw.js também vem da release, sem cache longo',
    r.headers.get('X-Financeiro-Tela') === 'v2.0.24' && r.headers.get('Cache-Control') === 'no-cache');
  r = await abrirTela('/outro.txt');
  confere('arquivo fora da lista vem da cópia instalada', r.headers.get('x-origem') === 'instalada');

  oficial = { versao: '2.0.40', tag: 'v2.0.40', servidor_minimo: '2.0.40' };
  info = await reconferir();
  r = await abrirTela();
  confere('versão que mexe no servidor: tela instalada e pede publicação',
    r.headers.get('x-origem') === 'instalada' && info.precisaServidor === true && info.temNova === true);

  oficial = { versao: '2.0.24', tag: 'v2.0.24', servidor_minimo: '2.0.23' };
  await reconferir();
  indexErrado = true;
  r = await abrirTela();
  confere('index.html que não confere com a tag não é servido', r.headers.get('x-origem') === 'instalada');
  indexErrado = false;

  r = await worker.fetch(req('/api/tela/fixar', { method: 'POST', headers: dono,
    body: JSON.stringify({ versao: '2.0.23' }) }), envTela);
  confere('dono trava a tela numa versão', (await r.json()).fixada === 'v2.0.23');
  r = await abrirTela();
  confere('tela travada vence a mais nova', r.headers.get('X-Financeiro-Tela') === 'v2.0.23');
  r = await worker.fetch(req('/api/tela/fixar', { method: 'POST', body: JSON.stringify({ versao: '2.0.1' }) }), envTela);
  confere('travar a tela sem Access recebe 403', r.status === 403);
  r = await worker.fetch(req('/api/tela/fixar', { method: 'POST', headers: dono,
    body: JSON.stringify({ versao: '../evil' }) }), envTela);
  confere('travar recusa versão inválida', r.status === 502 && cfg.fixar === 'v2.0.23');
  r = await worker.fetch(req('/api/tela/fixar', { method: 'POST', headers: dono, body: JSON.stringify({}) }), envTela);
  confere('soltar a trava volta a seguir a mais nova',
    (await r.json()).fixada === null && (await abrirTela()).headers.get('X-Financeiro-Tela') === 'v2.0.24');

  githubFora = true;
  await reconferir().catch(() => null);
  r = await abrirTela();
  confere('GitHub fora: abre a tela instalada', r.headers.get('x-origem') === 'instalada');
  r = await worker.fetch(req('/api/muse/resumo'), envTela);
  confere('rotas da API seguem no servidor instalado', r.status === 401);
  globalThis.fetch = fetchAntes;
}

// Trava contra release que mexe no servidor sem subir servidor_minimo: o
// servidor desta versão tem que ser igual ao da tag do servidor mínimo.
{
  const v = JSON.parse(fs.readFileSync('./versao.json', 'utf8'));
  const minimo = String(v.servidor_minimo || v.versao);
  confere('versao.json tem servidor_minimo válido e não maior que a versão',
    /^\d+\.\d+\.\d+$/.test(minimo) && compVersao(minimo, v.versao) <= 0);
  if (minimo !== v.versao) {
    let antigo = null;
    try { antigo = execFileSync('git', ['show', 'v' + minimo + ':_worker.js'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch {}
    const tirarVersao = t => t.replace(/const VERSAO_ATUAL = '[^']*';/, '');
    if (antigo === null) {
      console.log('AVISO sem a tag v' + minimo + ' no git: não deu para conferir o servidor_minimo');
    } else {
      confere('servidor igual ao da v' + minimo + ' (senão, suba servidor_minimo para ' + v.versao + ')',
        tirarVersao(antigo) === tirarVersao(fs.readFileSync('./_worker.js', 'utf8')));
    }
  }
  function compVersao(a, b) {
    const pa = a.split('.').map(Number), pb = b.split('.').map(Number);
    for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] - pb[i];
    return 0;
  }
}


// v2.0.27: saldos de cada conta, no servidor real com o banco simulado.
{
  let saida = '';
  try { saida = execFileSync(process.execPath, ['testes-saldos.mjs', '_worker.js'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); }
  catch (e) { saida = String(e.stdout || ''); }
  confere('Saldos no servidor de verdade: soma por conta, cartão à parte, troca sem duplicar, só com login (' +
    (saida.match(/^OK/gm) || []).length + ' verificações)', /Tudo passou\s*$/.test(saida) && !/^FALHOU/m.test(saida));
}
// v2.0.23: acerto dos dois lados, crédito, grupo de três, gasto dividido contando só a parte da pessoa.
{
  let saida = '';
  try { saida = execFileSync(process.execPath, ['testes-dividir.mjs', '_worker.js'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); }
  catch (e) { saida = String(e.stdout || ''); }
  confere('Dividir entre apps de verdade: acerto avisa o outro lado, crédito, fila e grupo de três (' +
    (saida.match(/^OK/gm) || []).length + ' verificações)', /Tudo passou\s*$/.test(saida) && !/^FALHOU/m.test(saida));
  if (/^FALHOU/m.test(saida)) console.log(saida.split('\n').filter(l => l.startsWith('FALHOU')).join('\n'));
  confere('gasto dividido conta só a parte da pessoa; sem marca, conta cheio; receita e neutro não mudam',
    valorMes({ kind: 'expense', amount: -200, _parteMinha: 100 }) === -100 &&
    valorMes({ kind: 'expense', amount: -200, _parteMinha: 0 }) === 0 &&
    valorMes({ kind: 'expense', amount: -200 }) === -200 &&
    valorMes({ kind: 'expense', amount: -200, _parteMinha: 999 }) === -200 &&
    valorMes({ kind: 'income', amount: 300, _parteMinha: 1 }) === 300 &&
    valorMes({ kind: 'neutral', amount: -50, _parteMinha: 1 }) === -50);
  const fDiv = fs.readFileSync('src/35-dividir.js', 'utf8');
  const trecho = fDiv.slice(fDiv.indexOf('function parteDividida'), fDiv.indexOf('// Envia a divisão.'));
  const movsT = [{ id: 'm1', kind: 'expense', amount: -200 }, { id: 'm2', kind: 'expense', amount: -90 }];
  const api = eval('(() => { const centavos = v => Math.round(v * 100) / 100; const movs = () => movsT;' +
    'const partesDivisao = (total, e) => ({ n: e.n, cada: e.cada });' + trecho + '; return { parteDividida, marcarDividida, sincronizarPartesDivididas }; })()');
  let marca = api.parteDividida(movsT[0], { pagou: 'eu', chave: 'k1', n: 1, cada: 100 }, 200);
  api.marcarDividida(movsT[0], 'Bruno', marca);
  confere('dividir meio a meio marca a parte da pessoa na movimentação', movsT[0]._parteMinha === 100 && movsT[0]._divChaves.join() === 'k1');
  confere('quando a outra pessoa pagou, a movimentação não é marcada', api.parteDividida(movsT[1], { pagou: 'outro', chave: 'k2', n: 1, cada: 45 }, 90) === null);
  marca = api.parteDividida(movsT[1], { pagou: 'eu', chave: 'k3', n: 2, cada: 30 }, 90);
  api.marcarDividida(movsT[1], 'grupo', marca);
  confere('grupo de três: a parte da pessoa é o total menos as duas partes', movsT[1]._parteMinha === 30);
  api.sincronizarPartesDivididas({ eventos: [{ chave: 'k1', tipo: 'gasto', pagador: 'eu', status: 'pendente', parteOutro: 60 }] });
  confere('ajuste aceito no Dividir refaz a parte da pessoa', movsT[0]._parteMinha === 140 && movsT[1]._parteMinha === 30);
  api.sincronizarPartesDivididas({ eventos: [{ chave: 'k1', tipo: 'gasto', pagador: 'eu', status: 'recusado', parteOutro: 60 }] });
  confere('gasto recusado ou cancelado volta a contar cheio', movsT[0]._parteMinha === 200);
  {
    // Importação: o que o banco manda de novo não some por coincidência de palavra genérica nem de parcela.
    const fB = fs.readFileSync('src/50-bancos.js', 'utf8');
    const corpo = fB.slice(fB.indexOf('async function mesclarSincronizadas'), fB.indexOf('let sincronizando = false;'));
    const parcT = fB.slice(fB.indexOf('function extrairParcela'), fB.indexOf('// Raiz da descrição sem o número da parcela'));
    const mesclar = async (historico, novas) => {
      const dadosT = { config: { contas: [{ id: 'conta_1' }, { id: 'cartao_1' }] }, movimentacoes: historico.map(m => ({ ...m })) };
      const fn = eval('(async (dados, lista) => { const movs = () => dados.movimentacoes, contas = () => dados.config.contas;' +
        'const normDesc = s => String(s || "").toLowerCase().normalize("NFD").replace(/[\\u0300-\\u036f]/g, "").trim();' +
        'const ehImportada = m => !!(m && (m._importado || m.bid || m._doc)), ehManualMov = m => !!(m && m._manual);' +
        'const classificar = () => ({ category: "outros", kind: "expense" }); const salvar = async () => {}; const ehContaCartao = m => /cartao/.test(m.account || "");' + parcT + corpo +
        '; return mesclarSincronizadas(lista); })');
      return fn(dadosT, novas);
    };
    const hist = [{ id: 'h1', _importado: true, date: '2026-12-10', desc: 'PIX ENVIADO PARA MARIA SOUZA', amount: -100, account: 'conta_1' },
      { id: 'h2', _importado: true, date: '2026-12-20', desc: 'ULTIMA DO HISTORICO', amount: -1, account: 'conta_1' }];
    confere('Pix de mesmo valor para outra pessoa entra; o mesmo Pix com descrição parecida não duplica',
      await mesclar(hist, [{ id: 'n1', date: '2026-12-11', desc: 'PIX ENVIADO PARA JOAO LIMA', amount: -100, account: 'conta_1' }]) === 1 &&
      await mesclar(hist, [{ id: 'n2', date: '2026-12-11', desc: 'PIX ENVIADO MARIA SOUZA', amount: -100, account: 'conta_1' }]) === 0);
    const histP = [{ id: 'p3', _importado: true, date: '2026-12-10', desc: 'LOJA EXEMPLO 03/10', amount: -200, account: 'cartao_1' },
      { id: 'h2', _importado: true, date: '2026-12-20', desc: 'ULTIMA DO HISTORICO', amount: -1, account: 'cartao_1' }];
    confere('parcela 4/10 não é tomada pela 3/10 de mesmo valor; a mesma 3/10 não duplica',
      await mesclar(histP, [{ id: 'p4', date: '2026-12-12', desc: 'LOJA EXEMPLO 04/10', amount: -200, account: 'cartao_1' }]) === 1 &&
      await mesclar(histP, [{ id: 'p3b', date: '2026-12-11', desc: 'LOJA EXEMPLO PARC 03/10', amount: -200, account: 'cartao_1' }]) === 0);
    confere('rendimento automático da conta é neutro, como aplicação e resgate',
      classificar({ desc: 'RENDIMENTO AUTOMATICO', amount: 3.2, account: 'conta_1' }).kind === 'neutral');
  }
  confere('preferência de ocultar parcelas futuras: interruptor em Você, linha de Cartões condicionada e gráfico mantido',
    /id="ocultar-parcelas-futuras"/.test(fs.readFileSync('src/50-bancos.js', 'utf8')) &&
    /ocultarParcelasFuturas \? '' : `<div class="linha"><span class="rot">Parcelas futuras estimadas/.test(fs.readFileSync('src/30-telas.js', 'utf8')) &&
    /dados\.config\.ocultarParcelasFuturas = ev\.currentTarget\.checked/.test(fs.readFileSync('src/99-render.js', 'utf8')));
  {
    // Mês de competência: avalia o código real de src/10-armazenamento.js.
    const arm = fs.readFileSync('src/10-armazenamento.js', 'utf8');
    const trecho = arm.slice(arm.indexOf('const ehSalarioMov'), arm.indexOf('function mesesDisponiveis'));
    const somar = arm.slice(arm.indexOf('function somarMes'), arm.indexOf('}', arm.indexOf('function somarMes')) + 1);
    const fazer = cfg => new Function('dados', somar + trecho + '; return { mesDe, quintoDiaUtil, diasFatura };')({ config: cfg });
    const contasT = [{ id: 'cc', vencimentoDia: 10, fechamentoDia: 3 }, { id: 'cc2', vencimentoDia: 5 }, { id: 'cc3' }];
    const desl = fazer({ contas: contasT });
    const lig = fazer({ contas: contasT, cartaoNoVencimento: true, salarioQuintoDiaUtil: true });
    confere('opções desligadas: tudo conta no mês da data',
      desl.mesDe({ date: '2026-12-02', account: 'cc', kind: 'expense' }) === '2026-12' &&
      desl.mesDe({ date: '2026-12-03', kind: 'income', desc: 'SALARIO' }) === '2026-12');
    confere('cartão no vencimento: compra até o fechamento conta no mês em que a fatura vence; depois, no seguinte',
      lig.mesDe({ date: '2026-12-03', account: 'cc' }) === '2026-12' &&
      lig.mesDe({ date: '2026-12-04', account: 'cc' }) === '2027-01' &&
      lig.mesDe({ date: '2026-11-20', account: 'cc' }) === '2026-12');
    confere('cartão só com vencimento usa fechamento 7 dias antes; cartão sem vencimento segue a data da compra',
      lig.diasFatura(contasT[1]).fecha === 28 &&
      lig.mesDe({ date: '2026-11-28', account: 'cc2' }) === '2026-12' &&
      lig.mesDe({ date: '2026-11-29', account: 'cc2' }) === '2027-01' &&
      lig.mesDe({ date: '2026-11-29', account: 'cc3' }) === '2026-11');
    confere('quinto dia útil pula fim de semana e feriado fixo',
      lig.quintoDiaUtil('2026-12') === 7 && lig.quintoDiaUtil('2027-01') === 8 && lig.quintoDiaUtil('2026-05') === 8);
    confere('salário até o 5º dia útil conta no mês anterior; depois dele e outras receitas ficam na data',
      lig.mesDe({ date: '2026-12-07', kind: 'income', desc: 'Pagamento de Salário' }) === '2026-11' &&
      lig.mesDe({ date: '2026-12-08', kind: 'income', desc: 'Pagamento de Salário' }) === '2026-12' &&
      lig.mesDe({ date: '2027-01-05', kind: 'income', desc: 'PROVENTOS' }) === '2026-12' &&
      lig.mesDe({ date: '2026-12-02', kind: 'income', desc: 'Pix recebido Ana' }) === '2026-12' &&
      lig.mesDe({ date: '2026-12-02', kind: 'expense', desc: 'salario da diarista' }) === '2026-12');
    const aut = fs.readFileSync('src/60-automacoes.js', 'utf8');
    const diasDaFatura = new Function(aut.slice(aut.indexOf('function diasDaFatura'), aut.indexOf('// Fatura em PDF')) + '; return diasDaFatura;')();
    const d1 = diasDaFatura('FATURA\nData de vencimento: 10/12/2026\nFechamento da fatura 03/12/2026\nTotal R$ 1.234,56');
    const d2 = diasDaFatura('Vencimento 05 DEZ 2026  Melhor dia de compra: 29');
    const d3 = diasDaFatura('Esta fatura vence em 15/01. Limite total R$ 5.000,00');
    confere('leitura da fatura: acha vencimento e fechamento, usa o melhor dia de compra, e não inventa quando não tem',
      d1.vencimentoDia === 10 && d1.fechamentoDia === 3 && d2.vencimentoDia === 5 && d2.fechamentoDia === 28 &&
      d3.vencimentoDia === 15 && d3.fechamentoDia === 0 && diasDaFatura('nada aqui').vencimentoDia === 0);
    const w = fs.readFileSync('./_worker.js', 'utf8');
    confere('saldos: servidor guarda o saldo de cada conta do banco e entrega em /api/saldos; app mostra o total sem somar cartão',
      /CREATE TABLE IF NOT EXISTS saldos/.test(w) && /url\.pathname === '\/api\/saldos'/.test(w) && /INSERT OR REPLACE INTO saldos/.test(w) &&
      /c\.saldoTipo !== 'CREDIT'/.test(fs.readFileSync('src/30-telas.js', 'utf8')) && /await baixarSaldos\(\);/.test(fs.readFileSync('src/50-bancos.js', 'utf8')));
  }
  {
    const cup = fs.readFileSync('src/36-cupom.js', 'utf8');
    const lerCupomT = new Function('esc', cup + '; return lerCupom;')(x => x);
    const nota = lerCupomT(['Restaurante Exemplo', 'CNPJ: 00.000.000/0001-00', 'Item Código Descrição Qtde Un. Vl.Unit Vl.Total',
      '001 999 BUFFET 1 Un 49,90', '(Vlr.Aprox.Impostos R$ 16,19)', '002 75 REFRIGERANTE LATA 1 UN 9,90', '(Vlr.Aprox.Impostos R$ 3,42)',
      '003 75 REFRIGERANTE LATA 2 UN 19,80', '(Vlr.Aprox.Impostos R$ 6,84)', '004 0.1 TAXA DE SERVICO 1 Un 7,96', '(Vlr.Aprox.Impostos R$ 2,58)',
      'QTD.TOTAL DE ITENS 004', 'Valor Total R$ 87,56', 'FORMA DE PAGAMENTO Valor Pago', 'Cartão de Crédito 87,56'].join('\n'));
    confere('cupom de nota fiscal com ordem e código: linha de imposto não vira item, o código não vira quantidade e a conta fecha',
      nota.itens.map(i => i.nome + '|' + i.qtd + '|' + i.valor).join(';') === 'Buffet|1|49.9;Refrigerante lata|1|9.9;Refrigerante lata|2|19.8;Taxa de servico|1|7.96' &&
      nota.total === 87.56 && nota.totalLido && !nota.conferir && nota.loja === 'Restaurante exemplo', nota);
    const sujo = lerCupomT('É 004 999 BUFFET 1: Un 49,90\n2 x 4,99 LEITE INTEGRAL 9,98\nLEITE 1L 4,99\nTOTAL 64,87');
    confere('cupom: sujeira da câmera na frente sai, nome entre quantidade e total fica, e tamanho da embalagem não vira quantidade',
      sujo.itens.map(i => i.nome + '|' + i.qtd).join(';') === 'Buffet|1;Leite integral|2;Leite 1l|1' && !sujo.conferir, sujo.itens);
    confere('leitor de cupom: Limpar tudo e Apagar tudo zeram o que estava guardado; foto é preparada e lida de mais de um jeito',
      /id="cp-limpar">Limpar tudo</.test(cup) && /id="cp-apagar"/.test(cup) && (cup.match(/Object\.assign\(c, cupomNovo\(\)\)/g) || []).length === 2 &&
      /function cupomPrepararFoto/.test(cup) && /\{ cupom: true \}/.test(cup));
  }
  {
    // v2.0.28 (vistoria): gráfico por dia, olho fechado, saldo velho e resposta incompleta do servidor.
    const arm = fs.readFileSync('src/10-armazenamento.js', 'utf8');
    const somar = arm.slice(arm.indexOf('function somarMes'), arm.indexOf('}', arm.indexOf('function somarMes')) + 1);
    const trecho = arm.slice(arm.indexOf('const ehSalarioMov'), arm.indexOf('function mesesDisponiveis'));
    const f = new Function('dados', somar + trecho + '; return { mesDe, diaNoMes };')(
      { config: { cartaoNoVencimento: true, salarioQuintoDiaUtil: true, contas: [{ id: 'cc', vencimentoDia: 10, fechamentoDia: 3 }] } });
    confere('gráfico por dia: compra contada em outro mês cai no dia do vencimento; salário puxado para trás cai no último dia; o resto fica no próprio dia',
      f.diaNoMes({ date: '2026-11-20', account: 'cc' }, '2026-12') === 10 && f.diaNoMes({ date: '2026-12-02', kind: 'income', desc: 'SALARIO' }, '2026-11') === 30 &&
      f.diaNoMes({ date: '2026-12-15', account: 'x' }, '2026-12') === 15);
    const telas = fs.readFileSync('src/30-telas.js', 'utf8');
    confere('gráficos por dia e previsão de parcelas usam o mês em que a movimentação conta, e a parte dividida',
      (telas.match(/const dia = diaNoMes\(m, ym\);/g) || []).length === 2 && /porDia\[dia\] -= valorMes\(m\);/.test(telas) &&
      !/String\(m\.date\)\.startsWith\(ym\)\) continue;/.test(telas) && /const mesMov = mesDe\(m\);/.test(telas) &&
      /const mesMov = mesDe\(m\);/.test(fs.readFileSync('src/70-planejamento.js', 'utf8')));
    confere('o app abre no mês mais recente que já chegou, não num mês futuro',
      /chegaram = meses\.filter\(m => m <= hojeYm\)/.test(fs.readFileSync('src/99-render.js', 'utf8')));
    confere('olho fechado cobre todo valor do Início; saldo sem confirmação do banco há mais de 10 dias sai do painel; resposta incompleta do servidor de divisão não derruba telas',
      /if \(view === 'inicio' && valoresOcultos\(\)\) mascararValores\(app\);/.test(fs.readFileSync('src/99-render.js', 'utf8')) &&
      /function mascararValores/.test(fs.readFileSync('src/25-visual.js', 'utf8')) &&
      /10 \* 86400000/.test(fs.readFileSync('src/50-bancos.js', 'utf8')) &&
      /if \(!Array\.isArray\(r\[k\]\)\) r\[k\] = \[\];/.test(fs.readFileSync('src/80-compartilhado.js', 'utf8')));
  }
  confere('investimentos: cartão próprio no painel de saldos, fora do total em contas e com o olho fechado cobrindo o valor',
    /id="card-invest"/.test(fs.readFileSync('src/30-telas.js', 'utf8')) && /dados\.investimentos = /.test(fs.readFileSync('src/50-bancos.js', 'utf8')) &&
    /\.conta-card\.clicavel\[data-conta\]/.test(fs.readFileSync('src/99-render.js', 'utf8')) && /\/investments\?itemId=/.test(fs.readFileSync('./_worker.js', 'utf8')));
  confere('foto do perfil: o app manda a miniatura sozinho, mostra a foto de quem está pareado e só aceita imagem',
    /function sincronizarFotoPerfil/.test(fs.readFileSync('src/30-telas.js', 'utf8')) && /sincronizarFotoPerfil\(r\);/.test(fs.readFileSync('src/80-compartilhado.js', 'utf8')) &&
    /FOTO_VALIDA\.test\(p\.foto\)/.test(fs.readFileSync('src/25-visual.js', 'utf8')) && /COMP_FOTO_MAX = 11000/.test(fs.readFileSync('./_worker.js', 'utf8')));
  confere('painel de saldos: lido ao abrir o app, aceita conta sem movimentação, no visual dos cartões (saldo de cada conta e total investido)',
    /baixarSaldos\(\)\.then\(/.test(fs.readFileSync('src/99-render.js', 'utf8')) && /dados\.saldosInfo = /.test(fs.readFileSync('src/50-bancos.js', 'utf8')) &&
    /class="cc" data-conta=/.test(fs.readFileSync('src/30-telas.js', 'utf8')) && /class="cc\$\{investVirado/.test(fs.readFileSync('src/30-telas.js', 'utf8')) && /class="cc-verso"/.test(fs.readFileSync('src/30-telas.js', 'utf8')) &&
    /investVirado = !investVirado/.test(fs.readFileSync('src/99-render.js', 'utf8')));
  confere('acerto só do grupo: botão na tela da pessoa e rota que fecha só o grupo',
    /saldo-quitar-grupo/.test(fs.readFileSync('src/35-dividir.js', 'utf8')) && /async function acertarGrupo/.test(fs.readFileSync('src/35-dividir.js', 'utf8')) &&
    /function compQuitarGrupo/.test(fs.readFileSync('./_worker.js', 'utf8')));
  confere('sem saldo do banco ao abrir: o app sincroniza sozinho, com intervalo de 6 horas',
    /fp:saldo-sinc/.test(fs.readFileSync('src/99-render.js', 'utf8')) && /await sincronizarAgora\(true\); render\(\);/.test(fs.readFileSync('src/99-render.js', 'utf8')));
  confere('banco conectado e sem saldo: cartão no visual novo com toque para buscar, em vez dos cartões antigos',
    /id="card-sem-saldo"/.test(fs.readFileSync('src/30-telas.js', 'utf8')) && /#card-sem-saldo/.test(fs.readFileSync('src/99-render.js', 'utf8')));
  { const w = fs.readFileSync('./_worker.js', 'utf8');
    const tk = new Function(w.match(/const tokenCf = [^\n]+/)[0] + '; return tokenCf;')();
    confere('token do Cloudflare: espaço e quebra de linha nas pontas não contam, e nenhum uso lê o secret cru',
      tk({ CF_API_TOKEN: '  abc123\n' }) === 'abc123' && tk({}) === '' && (w.match(/env\.CF_API_TOKEN/g) || []).length === 1 &&
      /só passa a valer depois de publicar o projeto de novo/.test(w)); }
  { // v2.0.35: foto amassada. Sujeira de borda, desconto por item, dígito trocado e total lido em outra leitura.
    const cup = fs.readFileSync('src/36-cupom.js', 'utf8');
    const [ler, cruzar] = new Function('esc', cup + '; return [lerCupom, cupomCruzarLeituras];')(x => x);
    const itensSujos = ['Farmacia Exemplo', 'à Codigo Descricao Otde UN VI Unit VI Total D',
      'Mo 105755 ESPONJA BANHO PED CO 1 UN 11,9 11,99 É', 'Í 39156 FIO DENTAL FLOSSERS 1 UN aeeç9,99 29,99 É',
      ': 471400 XAROPE 75MG/ML 1 1 UN 13,48 E', 'j Desconto: 40.774 DI 7.99 E', '| 115160 PASTILHA 10 1UN 11,84 11.84 É',
      '” 110031 SPRAY NASAL 50ML | UN 1729) 17,99 à', 'MAS LIMPADOR DE LINGUA E — 1 UN 24,49 24,49 E', 'q Qtde. total de itens "a 6 |',
      'ma Valor total R$ 109,79 B&', 'a Desconto R$ 5,50'];
    const r1 = ler(itensSujos.concat('à Valor a Pagar R$ 104,29', 'FORMA PAGAMENTO VALOR PAGO R$ |').join('\n'));
    confere('cupom de foto amassada: 6 itens certos, desconto do item sem contar duas vezes, nomes sem "1 UN" nem sujeira, fecha com o total',
      r1.itens.length === 6 && r1.itens.map(i => i.valor).join() === '11.99,29.99,7.99,11.84,17.99,24.49' && r1.itens.every(i => i.qtd === 1) &&
      r1.total === 104.29 && r1.exato && !r1.conferir && r1.loja === 'Farmacia exemplo' &&
      r1.itens.map(i => i.nome).join('|') === 'Esponja banho ped co|Fio dental flossers|Xarope 75mg/ml 1|Pastilha 10|Spray nasal 50ml|Mas limpador de lingua e');
    const r2 = ler('Loja Exemplo\nCodigo Descricao Qtde UN Vl Unit Vl Total\n1001 SABONETE 1 UN 11,84 11,04 É\n1002 ESCOVA 1 UN 29,99 729,99\nAo Valor total R$ 41,83');
    confere('cupom: dígito trocado no total do item é corrigido pelo unitário quando fecha exato com o total',
      r2.itens.map(i => i.valor).join() === '11.84,29.99' && r2.exato && !r2.conferir);
    const r3 = ler('Loja Exemplo\n1001 SABONETE 1 UN 11,84 11,04\n1002 ESCOVA 1 UN 29,99 29,99\nTOTAL 99,00');
    confere('cupom: sem combinação que feche, nada é trocado e a tela pede conferência', r3.itens.map(i => i.valor).join() === '11.04,29.99' && r3.conferir);
    { // v2.0.36: item com linha de desconto, do jeito que a câmera costuma estragar.
      const cab = 'Farmacia Exemplo\nCodigo Descricao Qtde UN Vl Unit Vl Total\n105755 ESPONJA 1 UN 11,99 11,99\n99156 FIO DENTAL 1 UN 29,99 29,99\n';
      const fim = '\n115760 PASTILHA 10 1 UN 11,84 11,84\nQtde. total de itens 6\nValor total R$ 67,31\nDesconto R$ 5,50\nValor a Pagar R$ 61,81';
      const casos = ['471400 XAROPE 75MG/ML 1 1 UN 13,49\nDesconto: 40.77% 5,50 7,99', '471400 XAROPE 75MG/ML 1 1 UN\nDesconto: 40.77% 5,50 7,99',
        '471400 XAROPE 75MG/ML 1 1 UN\nDesconto: 40.77% 7,99', '471400 XAROPE 75MG/ML 1 1 UN 13,49\nDesconto: 40.77%',
        '471400 XAROPE 75MG/ML 1 1 UN 13,49\nDesconto: 40.77%\n5,50 7,99', '471400 XAROPE 75MG/ML 1 1 UN\nDesconto: 40.77%\n5,50 7,99',
        '471400 XAROPE 75MG/ML 1 1 UN 13,49\nDesconto: 40.77 5,50 7,99', '471400 XAROPE 75MG/ML 1 1 UN 13,49\nDescanto: 40.77% 5,50 7,99'];
      const ruins = casos.filter(c => { const r = ler(cab + c + fim);
        return !(r.itens.length === 4 && r.itens[2].valor === 7.99 && /xarope/i.test(r.itens[2].nome) && r.itens[1].valor === 29.99 && !r.conferir && r.total === 61.81); });
      confere('cupom: item com linha de desconto sai com o preço final em 8 jeitos de leitura, sem mexer no item de cima', ruins.length === 0, ruins);
      const semDesc = ler(cab.replace('Farmacia', 'Mercado') + '1003 ARROZ 5KG 1 UN 28,90 28,90\nVALOR A PAGAR 70,88');
      confere('cupom sem desconto continua igual', semDesc.itens.length === 3 && semDesc.exato); }
    const tA = 'Loja Exemplo\n1001 SABONETE 1 UN 11,84 11,84\n1002 ESCOVA 1 UN 29,99 29,99\nVALOR A PAGAR 41,23';
    const tB = 'Loja Exemplo\n1001 SABONETE 1 UN 11,84\n1002 ESC0VA\nVALOR A PAGAR 41,83';
    const cruz = cruzar([tA, tB].map(texto => ({ texto, r: ler(texto) })));
    confere('cupom: os itens de uma leitura fecham com o total lido na outra; sem isso, não inventa',
      cruz && ler(cruz).exato && ler(cruz).total === 41.83 && ler(cruz).itens.length === 2 &&
      cruzar([tA, 'Loja\nVALOR A PAGAR 50,00'].map(texto => ({ texto, r: ler(texto) }))) === null); }
  { const d = fs.readFileSync('src/35-dividir.js', 'utf8');
    confere('dividir: valor digitado pode ser vinculado a uma movimentação, que fica marcada como dividida',
      /function escolherMovimentacao/.test(d) && /id="div-vincular"/.test(d) && /const v = vinculado\(\), m = gasto\(\) \|\| v;/.test(d) &&
      /maior que a movimentação vinculada/.test(d)); }
  confere('nome do app: Racha Fácil no título, no cabeçalho e no manifesto',
    /<title>Racha Fácil<\/title>/.test(html) && /id="titulo">Racha Fácil</.test(html) &&
    JSON.parse(fs.readFileSync('manifest.webmanifest', 'utf8')).name === 'Racha Fácil');
  const fontes = fs.readdirSync('src').filter(f => f.endsWith('.js')).map(f => fs.readFileSync('src/' + f, 'utf8')).join('\n');
  confere('nenhuma caixa do sistema: aviso, confirmação e pergunta usam a janela do app',
    !/(^|[^\w.])(alert|confirm|prompt)\(/m.test(fontes) && /<dialog id="dlg2"/.test(html) && /const confirmar = /.test(fontes));
  const fComp = fs.readFileSync('src/80-compartilhado.js', 'utf8');
  {
    // Roda a baixa automática de verdade: Pix igual ao saldo baixa; o mesmo Pix, recusado antes, não.
    const trechoPix = fComp.slice(fComp.indexOf('async function conferirPixCompartilhado'), fComp.indexOf('// Pix de uma pessoa pareada'));
    const rodar = async ignorados => { const chamadas = [];
      const dadosT = { compartilhadoPixIgnorados: ignorados, movimentacoes: [{ id: 'px1', date: '2026-12-20', desc: 'PIX RECEBIDO DE BRUNO HENRIQUE', amount: 60 }] };
      const fn = eval('(async (dados, chamadas) => { const movs = () => dados.movimentacoes; const normDesc = s => String(s || "").toLowerCase();' +
        'const apiSync = async (p, o) => { chamadas.push(p); return { resumo: {} }; }; const salvar = async () => {}; const mostrarToast = () => {}, esconderToast = () => {};' +
        'const fmt = v => String(v); const pixAcertoNeutro = () => {}; const setTimeout = () => {};' + trechoPix +
        '; await conferirPixCompartilhado({ parceiros: [{ id: "p1", nome: "Bruno Henrique", ativo: true, saldo: 60 }], eventos: [{ parceiroId: "p1", tipo: "gasto", status: "pendente", data: "2026-12-01" }] }); })');
      await fn(dadosT, chamadas); return chamadas.length; };
    confere('Pix igual ao saldo baixa sozinho; Pix que a pessoa marcou como "Não é" nunca baixa', await rodar([]) === 1 && await rodar(['px1']) === 0);
  }
  confere('Pix parcial pergunta antes de baixar e o acerto ligado a gasto dividido vira neutro',
    /function pixSugestoesCompartilhado/.test(fComp) && /function pixAcertoNeutro/.test(fComp) &&
    /data-pix-sim/.test(fs.readFileSync('src/37-gasto.js', 'utf8')));
}
console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo passou');
process.exit(falhas ? 1 : 0);
