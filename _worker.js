// Financeiro Pessoal: API de sincronização (Cloudflare Pages, modo avançado).
// Fica atrás do Cloudflare Access; além disso, só aceita o e-mail configurado
// na variável EMAIL_PERMITIDO do Pages (o e-mail do dono desta cópia).
// Credenciais do Pluggy moram em variáveis secretas do Pages
// (PLUGGY_CLIENT_ID e PLUGGY_CLIENT_SECRET), nunca neste código nem no app.
const PLUGGY = 'https://api.pluggy.ai';

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  });
}
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();

async function garantirTabelas(db) {
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS movimentacoes (
      id TEXT PRIMARY KEY, dedupe TEXT UNIQUE, date TEXT, desc TEXT, amount REAL,
      account TEXT, account_name TEXT, category TEXT, kind TEXT, parc TEXT,
      origem TEXT, created_at TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS itens (
      item_id TEXT PRIMARY KEY, nome TEXT, created_at TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS sync_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT, novas INTEGER, detalhe TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS estado (
      id INTEGER PRIMARY KEY CHECK (id = 1), json TEXT, updated_at TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS regras_muse (
      id INTEGER PRIMARY KEY AUTOINCREMENT, padrao TEXT, category TEXT,
      kind TEXT, created_at TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS backups (
      id INTEGER PRIMARY KEY AUTOINCREMENT, json TEXT, movimentacoes INTEGER,
      created_at TEXT)`)
  ]);
}

async function pluggyAuth(env) {
  if (!env.PLUGGY_CLIENT_ID || !env.PLUGGY_CLIENT_SECRET) {
    throw new Error('credenciais do Pluggy ainda não configuradas no Cloudflare');
  }
  const res = await fetch(PLUGGY + '/auth', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clientId: env.PLUGGY_CLIENT_ID, clientSecret: env.PLUGGY_CLIENT_SECRET })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.apiKey) throw new Error('Pluggy recusou as credenciais (HTTP ' + res.status + ')');
  return data.apiKey;
}
async function pluggyGet(apiKey, path) {
  const res = await fetch(PLUGGY + path, { headers: { 'X-API-KEY': apiKey } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error('Pluggy HTTP ' + res.status + ' em ' + path.split('?')[0]);
  return data;
}

// Conta do Pluggy -> conta do painel.
function mapearConta(conta, instituicao) {
  const nome = norm((instituicao || '') + ' ' + (conta.name || '') + ' ' + (conta.marketingName || ''));
  const numero = String(conta.number || '');
  const ultimos4 = (numero.match(/(\d{4})\D*$/) || [])[1] || '';
  const cartao = conta.type === 'CREDIT';
  if (/c6/.test(nome)) return cartao ? ('c6cc' + (ultimos4 ? '_' + ultimos4 : '')) : 'c6';
  if (/brasil|ourocard/.test(nome)) return cartao ? ('bbcc' + (ultimos4 ? '_' + ultimos4 : '')) : 'bb';
  if (/santander|unique/.test(nome)) return cartao ? ('santcc' + (ultimos4 ? '_' + ultimos4 : '')) : 'sant';
  if (/rico|\\bxp\\b/.test(nome)) return 'rico';
  if (/mercado pago/.test(nome)) return 'mpcc';
  return (cartao ? 'cartao_' : 'conta_') + (ultimos4 || String(conta.id).slice(0, 6));
}

function dataSP(iso) {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
  } catch { return String(iso).slice(0, 10); }
}

async function sincronizar(env, dias, origem = 'app') {
  const db = env.DB;
  await garantirTabelas(db);
  const apiKey = await pluggyAuth(env);
  const { results: itens } = await db.prepare('SELECT item_id, nome FROM itens').all();
  if (!itens.length) {
    throw new Error('nenhuma conexão Meu Pluggy vinculada ainda: use o botão Conectar nos Ajustes do app');
  }
  const hoje = dataSP(new Date().toISOString());
  const desde = new Date(Date.now() - dias * 86400000).toISOString().slice(0, 10);
  let novas = 0, lidas = 0;
  const contasVistas = [];
  await Promise.all(itens.map(async (item) => {
    const itemInfo = await pluggyGet(apiKey, '/items/' + encodeURIComponent(item.item_id)).catch(() => ({}));
    const instituicao = itemInfo.connector?.name || item.nome || '';
    const contas = await pluggyGet(apiKey, '/accounts?itemId=' + encodeURIComponent(item.item_id));
    for (const conta of (contas.results || [])) {
      const contaId = mapearConta(conta, instituicao);
      contasVistas.push(contaId);
      let cursor = null;
      for (let pagina = 0; pagina < 10; pagina++) {
        const qs = new URLSearchParams({ accountId: conta.id, dateFrom: desde, dateTo: hoje });
        if (cursor) qs.set('cursor', cursor);
        const lote = await pluggyGet(apiKey, '/v2/transactions?' + qs.toString()).catch(async () => {
          const qs2 = new URLSearchParams({ accountId: conta.id, from: desde, to: hoje, pageSize: '500', page: String(pagina + 1) });
          return pluggyGet(apiKey, '/transactions?' + qs2.toString());
        });
        const txs = lote.results || [];
        const comandos = [];
        for (const t of txs) {
          lidas++;
          const data = dataSP(t.date);
          if (data > hoje) continue; // parcela futura entra quando vencer
          const valor = t.type === 'DEBIT' ? -Math.abs(+t.amount || 0) : Math.abs(+t.amount || 0);
          const desc = String(t.description || t.descriptionRaw || '(sem descrição)').trim();
          const meta = t.creditCardMetadata || {};
          const parc = meta.installmentNumber && meta.totalInstallments && meta.totalInstallments > 1
            ? meta.installmentNumber + '/' + meta.totalInstallments : null;
          const dedupe = [data, norm(desc), valor.toFixed(2), contaId].join('|');
          comandos.push(db.prepare(
            `INSERT OR IGNORE INTO movimentacoes
             (id, dedupe, date, desc, amount, account, account_name, category, kind, parc, origem, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pluggy', ?)`
          ).bind(
            'pluggy-' + t.id, dedupe, data, desc, valor, contaId,
            conta.name || instituicao || contaId,
            t.category || null, t.type || null, parc, new Date().toISOString()
          ));
        }
        // Grava em lotes: um insert por vez deixava a sincronização lenta.
        for (let i = 0; i < comandos.length; i += 100) {
          const resultados = await db.batch(comandos.slice(i, i + 100));
          for (const r of resultados) if (r.meta && r.meta.changes) novas++;
        }
        cursor = lote.next || null;
        if (!cursor || !txs.length) break;
      }
    }
  }));
  await db.prepare('INSERT INTO sync_log (at, novas, detalhe) VALUES (?, ?, ?)')
    .bind(new Date().toISOString(), novas, origem + ': ' + contasVistas.join(',')).run();
  return { novas, lidas, contas: [...new Set(contasVistas)], desde, ate: hoje };
}

/* ---------- Atualização com um toque ----------
   O app confere a última release do repositório oficial e, com o toque do
   dono, este worker baixa os arquivos da tag oficial e publica um deploy
   direto no projeto Pages do próprio dono, usando o token que ele guardou
   como secret CF_API_TOKEN (permissão Account > Cloudflare Pages > Edit,
   só na conta dele), com CF_ACCOUNT_ID e CF_PAGES_PROJECT como variáveis.
   O token nunca vai ao navegador nem aparece em resposta ou log. O deploy
   não mexe em variáveis, secrets, bindings nem no banco D1: só troca os
   arquivos do app. Nada atualiza sem o toque: conferir é leitura, publicar
   é só pelo botão nos Ajustes, atrás do Access e do e-mail permitido. */
const VERSAO_ATUAL = '1.9.0';
const REPO_OFICIAL = 'alyssonfigueiredo/financeiro-pessoal';
const ARQUIVOS_APP = [
  ['index.html', 'text/html; charset=utf-8'],
  ['manifest.webmanifest', 'application/manifest+json'],
  ['sw.js', 'application/javascript'],
  ['icons/icon-192.png', 'image/png'],
  ['icons/icon-512.png', 'image/png'],
  ['icons/apple-touch-icon.png', 'image/png']
];

function compararVersoes(a, b) {
  const pa = String(a).split('.').map(n => parseInt(n, 10) || 0);
  const pb = String(b).split('.').map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  }
  return 0;
}
function atualizacaoConfigurada(env) {
  return Boolean(env.CF_API_TOKEN && env.CF_ACCOUNT_ID && env.CF_PAGES_PROJECT);
}
async function ultimaRelease() {
  const res = await fetch('https://api.github.com/repos/' + REPO_OFICIAL + '/releases/latest', {
    headers: { 'Accept': 'application/vnd.github+json', 'User-Agent': 'financeiro-pessoal' }
  });
  const rel = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error('não consegui conferir a versão nova no GitHub (HTTP ' + res.status + ')');
  const tag = String(rel.tag_name || '');
  if (!/^v\d+\.\d+(\.\d+)?$/.test(tag)) throw new Error('a última release do GitHub veio com tag inesperada: ' + tag);
  return { tag, versao: tag.slice(1), url: rel.html_url || ('https://github.com/' + REPO_OFICIAL + '/releases/tag/' + tag) };
}
async function conferirAtualizacao(env) {
  const rel = await ultimaRelease();
  return {
    ok: true, versaoAtual: VERSAO_ATUAL, versaoDisponivel: rel.versao, tag: rel.tag,
    temNova: compararVersoes(rel.versao, VERSAO_ATUAL) > 0,
    configurado: atualizacaoConfigurada(env), releaseUrl: rel.url
  };
}

/* BLAKE3 em JS puro: o hash de asset do Pages é
   blake3(base64 do arquivo + extensão) em hex, primeiros 32 caracteres,
   o mesmo que o Wrangler calcula. Sem biblioteca externa no worker. */
const B3_IV = [0x6A09E667, 0xBB67AE85, 0x3C6EF372, 0xA54FF53A, 0x510E527F, 0x9B05688C, 0x1F83D9AB, 0x5BE0CD19];
const B3_PERM = [2, 6, 3, 10, 7, 0, 4, 13, 1, 11, 12, 5, 9, 14, 15, 8];
const B3_CHUNK_START = 1, B3_CHUNK_END = 2, B3_PARENT = 4, B3_ROOT = 8;
function b3G(s, a, b, c, d, mx, my) {
  s[a] = (s[a] + s[b] + mx) >>> 0; s[d] = ((s[d] ^ s[a]) >>> 16) | ((s[d] ^ s[a]) << 16); s[d] >>>= 0;
  s[c] = (s[c] + s[d]) >>> 0; s[b] = ((s[b] ^ s[c]) >>> 12) | ((s[b] ^ s[c]) << 20); s[b] >>>= 0;
  s[a] = (s[a] + s[b] + my) >>> 0; s[d] = ((s[d] ^ s[a]) >>> 8) | ((s[d] ^ s[a]) << 24); s[d] >>>= 0;
  s[c] = (s[c] + s[d]) >>> 0; s[b] = ((s[b] ^ s[c]) >>> 7) | ((s[b] ^ s[c]) << 25); s[b] >>>= 0;
}
function b3Compress(cv, block, counter, blockLen, flags) {
  let msg = block.slice();
  const s = [cv[0], cv[1], cv[2], cv[3], cv[4], cv[5], cv[6], cv[7],
    B3_IV[0], B3_IV[1], B3_IV[2], B3_IV[3],
    counter >>> 0, Math.floor(counter / 4294967296) >>> 0, blockLen, flags];
  for (let rodada = 0; rodada < 7; rodada++) {
    b3G(s, 0, 4, 8, 12, msg[0], msg[1]); b3G(s, 1, 5, 9, 13, msg[2], msg[3]);
    b3G(s, 2, 6, 10, 14, msg[4], msg[5]); b3G(s, 3, 7, 11, 15, msg[6], msg[7]);
    b3G(s, 0, 5, 10, 15, msg[8], msg[9]); b3G(s, 1, 6, 11, 12, msg[10], msg[11]);
    b3G(s, 2, 7, 8, 13, msg[12], msg[13]); b3G(s, 3, 4, 9, 14, msg[14], msg[15]);
    if (rodada < 6) msg = B3_PERM.map(i => msg[i]);
  }
  const saida = new Array(16);
  for (let i = 0; i < 8; i++) { saida[i] = (s[i] ^ s[i + 8]) >>> 0; saida[i + 8] = (s[i + 8] ^ cv[i]) >>> 0; }
  return saida;
}
function b3Palavras(bytes) {
  const palavras = new Array(16).fill(0);
  for (let i = 0; i < bytes.length; i++) palavras[i >> 2] |= bytes[i] << (8 * (i & 3));
  return palavras.map(p => p >>> 0);
}
function b3Saida(cv, block, counter, blockLen, flags) {
  return {
    cv: () => b3Compress(cv, block, counter, blockLen, flags).slice(0, 8),
    raiz: () => {
      const palavras = b3Compress(cv, block, counter, blockLen, flags | B3_ROOT);
      const bytes = new Uint8Array(32);
      palavras.slice(0, 8).forEach((p, i) => {
        bytes[i * 4] = p & 255; bytes[i * 4 + 1] = (p >>> 8) & 255;
        bytes[i * 4 + 2] = (p >>> 16) & 255; bytes[i * 4 + 3] = (p >>> 24) & 255;
      });
      return bytes;
    }
  };
}
function blake3Hex(bytes) {
  let chunkCv = B3_IV.slice(), chunkCounter = 0, buf = new Uint8Array(0), blocos = 0, chunkLen = 0;
  const pilha = [];
  const saidaChunk = () => b3Saida(chunkCv, b3Palavras(buf), chunkCounter, buf.length,
    (blocos === 0 ? B3_CHUNK_START : 0) | B3_CHUNK_END);
  const pai = (esq, dir) => b3Saida(B3_IV.slice(), esq.concat(dir), 0, 64, B3_PARENT);
  let pos = 0;
  while (pos < bytes.length) {
    if (chunkLen === 1024) {
      let cv = saidaChunk().cv();
      chunkCounter++;
      let total = chunkCounter;
      while ((total & 1) === 0) { cv = pai(pilha.pop(), cv).cv(); total >>= 1; }
      pilha.push(cv);
      chunkCv = B3_IV.slice(); buf = new Uint8Array(0); blocos = 0; chunkLen = 0;
    }
    if (buf.length === 64) {
      chunkCv = b3Compress(chunkCv, b3Palavras(buf), chunkCounter, 64,
        blocos === 0 ? B3_CHUNK_START : 0).slice(0, 8);
      blocos++; buf = new Uint8Array(0);
    }
    const quer = Math.min(64 - buf.length, bytes.length - pos);
    const novo = new Uint8Array(buf.length + quer);
    novo.set(buf); novo.set(bytes.subarray(pos, pos + quer), buf.length);
    buf = novo; pos += quer; chunkLen += quer;
  }
  let saida = saidaChunk();
  while (pilha.length) saida = pai(pilha.pop(), saida.cv());
  return [...saida.raiz()].map(b => b.toString(16).padStart(2, '0')).join('');
}
function base64De(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 32768) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 32768));
  }
  return btoa(bin);
}
function hashAsset(bytes, caminho) {
  const ext = caminho.includes('.') ? caminho.split('.').pop() : '';
  const entrada = new TextEncoder().encode(base64De(bytes) + ext);
  return blake3Hex(entrada).slice(0, 32);
}

function erroCf(etapa, status, dados, env) {
  let detalhe = (dados?.errors && dados.errors[0] && dados.errors[0].message) || '';
  if (env.CF_API_TOKEN) detalhe = detalhe.split(env.CF_API_TOKEN).join('[token]');
  return new Error('Cloudflare recusou ' + etapa + ' (HTTP ' + status + ')' +
    (detalhe ? ': ' + String(detalhe).slice(0, 200) : '') +
    '. Confira o token e as variáveis CF_ACCOUNT_ID e CF_PAGES_PROJECT.');
}
async function cfJson(env, etapa, caminho, opcoes = {}, token) {
  const cabecalhos = { 'Authorization': 'Bearer ' + (token || env.CF_API_TOKEN),
    ...(opcoes.headers || {}) };
  // FormData define o próprio Content-Type com a fronteira do multipart.
  if (!(opcoes.body instanceof FormData)) cabecalhos['Content-Type'] = 'application/json';
  const res = await fetch('https://api.cloudflare.com/client/v4' + caminho, {
    ...opcoes, headers: cabecalhos
  });
  const dados = await res.json().catch(() => ({}));
  if (!res.ok || dados.success === false) throw erroCf(etapa, res.status, dados, env);
  return dados.result;
}

async function baixarArquivoDaTag(tag, caminho) {
  const res = await fetch('https://raw.githubusercontent.com/' + REPO_OFICIAL + '/' +
    encodeURIComponent(tag) + '/' + caminho,
    { headers: { 'User-Agent': 'financeiro-pessoal' } });
  if (!res.ok) throw new Error('não consegui baixar ' + caminho + ' da versão ' + tag + ' (HTTP ' + res.status + ')');
  return new Uint8Array(await res.arrayBuffer());
}

async function atualizarApp(env, tagAlvo = null) {
  if (!atualizacaoConfigurada(env)) {
    throw new Error('atualização com um toque ainda não ativada nesta cópia: falta o token do Cloudflare guardado como secret CF_API_TOKEN, com CF_ACCOUNT_ID e CF_PAGES_PROJECT. Veja a instrução nos Ajustes.');
  }
  let rel;
  if (tagAlvo) {
    if (!/^v\d+\.\d+(\.\d+)?$/.test(tagAlvo)) throw new Error('versão de retorno inválida');
    rel = { tag: tagAlvo, versao: tagAlvo.slice(1) };
    if (compararVersoes(rel.versao, VERSAO_ATUAL) >= 0) {
      throw new Error('só dá para voltar para uma versão anterior à atual (' + VERSAO_ATUAL + ')');
    }
  } else {
    rel = await ultimaRelease();
    if (compararVersoes(rel.versao, VERSAO_ATUAL) <= 0) {
      return { ok: true, jaAtualizado: true, versaoAtual: VERSAO_ATUAL, versaoDisponivel: rel.versao };
    }
  }
  // Baixa só da tag oficial e confere que os arquivos são mesmo dessa versão.
  const assets = [], manifest = {};
  let indexTexto = '';
  for (const [caminho, tipo] of ARQUIVOS_APP) {
    const bytes = await baixarArquivoDaTag(rel.tag, caminho);
    if (caminho === 'index.html') indexTexto = new TextDecoder().decode(bytes);
    const hash = hashAsset(bytes, caminho);
    manifest['/' + caminho] = hash;
    assets.push({ key: hash, value: base64De(bytes), metadata: { contentType: tipo }, base64: true });
  }
  const versaoNoIndex = (indexTexto.match(/VERSAO_APP\s*=\s*'([^']+)'/) || [])[1] || '';
  if (compararVersoes(versaoNoIndex, rel.versao) !== 0) {
    throw new Error('os arquivos da versão ' + rel.tag + ' não conferem (app diz ' +
      (versaoNoIndex || 'sem versão') + '); atualização cancelada sem publicar nada');
  }
  const workerBytes = await baixarArquivoDaTag(rel.tag, '_worker.js');
  const workerTexto = new TextDecoder().decode(workerBytes);
  const versaoNoWorker = (workerTexto.match(/VERSAO_ATUAL\s*=\s*'([^']+)'/) || [])[1] || '';
  if (compararVersoes(versaoNoWorker, rel.versao) !== 0) {
    throw new Error('o servidor da versão ' + rel.tag + ' não confere; atualização cancelada sem publicar nada');
  }
  const headersBytes = await baixarArquivoDaTag(rel.tag, '_headers');

  const conta = encodeURIComponent(env.CF_ACCOUNT_ID);
  const projeto = encodeURIComponent(env.CF_PAGES_PROJECT);
  const base = '/accounts/' + conta + '/pages/projects/' + projeto;
  const infoProjeto = await cfJson(env, 'a leitura do projeto', base);
  const branch = infoProjeto?.production_branch || 'main';
  const tokenUpload = await cfJson(env, 'o token de upload', base + '/upload-token');
  const jwt = tokenUpload?.jwt;
  if (!jwt) throw new Error('Cloudflare não devolveu o token de upload dos arquivos');
  const hashes = assets.map(a => a.key);
  const faltantes = new Set(await cfJson(env, 'a conferência dos arquivos',
    '/pages/assets/check-missing', { method: 'POST', body: JSON.stringify({ hashes }) }, jwt) || []);
  const enviar = assets.filter(a => faltantes.has(a.key));
  if (enviar.length) {
    await cfJson(env, 'o envio dos arquivos novos', '/pages/assets/upload',
      { method: 'POST', body: JSON.stringify(enviar) }, jwt);
  }
  await cfJson(env, 'o registro dos arquivos', '/pages/assets/upsert-hashes',
    { method: 'POST', body: JSON.stringify({ hashes }) }, jwt);
  const form = new FormData();
  form.append('manifest', JSON.stringify(manifest));
  form.append('branch', branch);
  form.append('commit_message', 'Atualização Financeiro ' + rel.tag + ' (um toque)');
  form.append('_headers', new Blob([headersBytes], { type: 'text/plain' }), '_headers');
  form.append('_worker.js', new Blob([workerBytes], { type: 'application/javascript+module' }), '_worker.js');
  const dep = await cfJson(env, 'a publicação da versão nova', base + '/deployments',
    { method: 'POST', body: form, headers: {} });
  return {
    ok: true, atualizado: true, de: VERSAO_ATUAL, para: rel.versao, tag: rel.tag,
    arquivosEnviados: enviar.length, deploymentId: dep?.id || null,
    ambiente: dep?.environment || null, url: dep?.url || null
  };
}

/* ---------- Modo Muse ----------
   Porta para o Muse do dono ler o painel e propor regras, protegida pela
   variável secreta MUSE_TOKEN. No Cloudflare Access, crie uma política
   Bypass só para o caminho api/muse; quem protege aqui é o token.
   O app envia o estado classificado para /api/estado e baixa as regras
   criadas pelo Muse em /api/regras, aplicando nas movimentações. */
async function rotaMuse(request, env, url) {
  if (!env.DB) return json({ ok: false, erro: 'banco D1 não vinculado ao projeto' }, 500);
  const token = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!env.MUSE_TOKEN || token !== env.MUSE_TOKEN) {
    return json({ ok: false, erro: 'token do Muse ausente ou inválido' }, 401);
  }
  try {
    await garantirTabelas(env.DB);
    const linha = await env.DB.prepare('SELECT json, updated_at FROM estado WHERE id = 1').first();
    const estado = linha ? JSON.parse(linha.json) : null;
    const movs = estado?.movimentacoes || [];
    if (url.pathname === '/api/muse/resumo' && request.method === 'GET') {
      const mes = url.searchParams.get('mes') || new Date().toISOString().slice(0, 7);
      const doMes = movs.filter(m => String(m.date).startsWith(mes));
      const receitas = doMes.filter(m => m.kind === 'income').reduce((s, m) => s + (+m.amount || 0), 0);
      const despesas = -doMes.filter(m => m.kind === 'expense').reduce((s, m) => s + (+m.amount || 0), 0);
      const porCategoria = {};
      for (const m of doMes) {
        if (m.kind !== 'expense') continue;
        porCategoria[m.category] = (porCategoria[m.category] || 0) - (+m.amount || 0);
      }
      const orcamentos = {};
      for (const c of estado?.config?.categorias_e_orcamentos || []) {
        if (c.budget) orcamentos[c.id] = c.budget;
      }
      return json({ ok: true, mes, receitas, despesas, saldo: receitas - despesas,
        movimentacoes: doMes.length, porCategoria, orcamentos,
        estadoAtualizadoEm: linha?.updated_at || null });
    }
    if (url.pathname === '/api/muse/movimentacoes' && request.method === 'GET') {
      const mes = url.searchParams.get('mes') || '';
      const categoria = url.searchParams.get('categoria') || '';
      const tipo = url.searchParams.get('tipo') || '';
      const lista = movs
        .filter(m => !mes || String(m.date).startsWith(mes))
        .filter(m => !categoria || m.category === categoria)
        .filter(m => !tipo || m.kind === tipo)
        .sort((a, b) => String(b.date).localeCompare(String(a.date)))
        .slice(0, 500);
      return json({ ok: true, movimentacoes: lista });
    }
    if (url.pathname === '/api/muse/resumo-semanal' && request.method === 'GET') {
      const ate = new Date().toISOString().slice(0, 10);
      const desde = new Date(Date.now() - 6 * 86400000).toISOString().slice(0, 10);
      const semana = movs.filter(m => m.date >= desde && m.date <= ate);
      const receitas = semana.filter(m => m.kind === 'income').reduce((x, m) => x + (+m.amount || 0), 0);
      const despesas = -semana.filter(m => m.kind === 'expense').reduce((x, m) => x + (+m.amount || 0), 0);
      const maioresGastos = semana.filter(m => m.kind === 'expense')
        .sort((a, b) => (+a.amount || 0) - (+b.amount || 0)).slice(0, 5)
        .map(m => ({ date: m.date, desc: m.desc, amount: m.amount, category: m.category }));
      const mes = ate.slice(0, 7);
      const doMes = movs.filter(m => String(m.date).startsWith(mes));
      const saldoMes = doMes.reduce((x, m) => x + (m.kind === 'income' || m.kind === 'expense' ? (+m.amount || 0) : 0), 0);
      const despesasMes = -doMes.filter(m => m.kind === 'expense').reduce((x, m) => x + (+m.amount || 0), 0);
      const dia = +ate.slice(8, 10);
      const ultimoDia = new Date(+ate.slice(0, 4), +ate.slice(5, 7), 0).getDate();
      const ritmo = dia > 0 ? despesasMes / dia : 0;
      const porCategoria = {};
      for (const m of doMes) if (m.kind === 'expense') porCategoria[m.category] = (porCategoria[m.category] || 0) - (+m.amount || 0);
      const alertas = [];
      for (const c of estado?.config?.categorias_e_orcamentos || []) {
        if (c.budget && (porCategoria[c.id] || 0) >= c.budget * 0.8) {
          alertas.push({ tipo: 'orcamento', categoria: c.id, gasto: porCategoria[c.id], orcamento: c.budget });
        }
      }
      return json({ ok: true, desde, ate, receitas, despesas, saldo: receitas - despesas,
        movimentacoes: semana.length, maioresGastos, alertas,
        previsaoFimDoMes: { saldoAtualMes: saldoMes, ritmoDiario: ritmo,
          saldoPrevisto: saldoMes - ritmo * Math.max(0, ultimoDia - dia) },
        estadoAtualizadoEm: linha?.updated_at || null });
    }

    if (url.pathname === '/api/muse/relatorio-mensal' && request.method === 'GET') {
      const mes = url.searchParams.get('mes') || new Date().toISOString().slice(0, 7);
      const anteriorMes = (() => { const [a, m] = mes.split('-').map(Number);
        const d = new Date(a, m - 2, 1);
        return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); })();
      const resumoDe = ym => {
        const doMes = movs.filter(m => String(m.date).startsWith(ym));
        const receitas = doMes.filter(m => m.kind === 'income').reduce((x, m) => x + (+m.amount || 0), 0);
        const despesas = -doMes.filter(m => m.kind === 'expense').reduce((x, m) => x + (+m.amount || 0), 0);
        const porCategoria = {};
        for (const m of doMes) if (m.kind === 'expense')
          porCategoria[m.category] = (porCategoria[m.category] || 0) - (+m.amount || 0);
        return { receitas, despesas, saldo: receitas - despesas, qtd: doMes.length, doMes, porCategoria };
      };
      const atual = resumoDe(mes), anterior = resumoDe(anteriorMes);
      const mudancas = [...new Set([...Object.keys(atual.porCategoria), ...Object.keys(anterior.porCategoria)])]
        .map(id => ({ categoria: id, atual: atual.porCategoria[id] || 0,
          anterior: anterior.porCategoria[id] || 0,
          diferenca: (atual.porCategoria[id] || 0) - (anterior.porCategoria[id] || 0) }))
        .sort((a, b) => Math.abs(b.diferenca) - Math.abs(a.diferenca)).slice(0, 5);
      const maioresGastos = atual.doMes.filter(m => m.kind === 'expense')
        .sort((a, b) => (+a.amount || 0) - (+b.amount || 0)).slice(0, 5)
        .map(m => ({ date: m.date, desc: m.desc, amount: m.amount, category: m.category }));
      const sugestoes = [];
      const subiu = mudancas.find(c => c.anterior > 0 && c.diferenca > 100 && c.diferenca > c.anterior * 0.3);
      if (subiu) sugestoes.push('Categoria ' + subiu.categoria + ' subiu ' +
        subiu.diferenca.toFixed(2) + ' vs mês anterior; vale olhar o detalhe.');
      if (atual.despesas > atual.receitas && atual.receitas > 0)
        sugestoes.push('Despesas passaram das receitas em ' +
          (atual.despesas - atual.receitas).toFixed(2) + '; cortar esse valor fecha o mês no zero.');
      if (atual.saldo > 0 && sugestoes.length < 3)
        sugestoes.push('Saldo positivo de ' + atual.saldo.toFixed(2) +
          '; guardar 20% numa meta mantém o mês seguinte folgado.');
      if (!sugestoes.length) sugestoes.push('Sem mudança grande detectada neste mês.');
      return json({ ok: true, mes, receitas: atual.receitas, despesas: atual.despesas,
        saldo: atual.saldo, movimentacoes: atual.qtd,
        anterior: { mes: anteriorMes, receitas: anterior.receitas,
          despesas: anterior.despesas, saldo: anterior.saldo },
        mudancas, maioresGastos, sugestoes: sugestoes.slice(0, 3),
        estadoAtualizadoEm: linha?.updated_at || null });
    }
    if (url.pathname === '/api/muse/regras' && request.method === 'GET') {
      const { results } = await env.DB.prepare(
        'SELECT id, padrao, category, kind, created_at FROM regras_muse ORDER BY id').all();
      return json({ ok: true, regras: results || [] });
    }
    if (url.pathname === '/api/muse/regras' && request.method === 'POST') {
      const corpo = await request.json().catch(() => ({}));
      if (!corpo.padrao || !corpo.category) {
        return json({ ok: false, erro: 'informe padrao (trecho da descrição) e category' }, 400);
      }
      const kind = ['expense', 'income', 'neutral'].includes(corpo.kind) ? corpo.kind : 'expense';
      await env.DB.prepare(
        'INSERT INTO regras_muse (padrao, category, kind, created_at) VALUES (?, ?, ?, ?)')
        .bind(String(corpo.padrao).toLowerCase(), String(corpo.category), kind,
          new Date().toISOString()).run();
      return json({ ok: true, aviso: 'regra salva; o app aplica na próxima abertura ou sincronização' });
    }
    return json({ ok: false, erro: 'rota do Muse não encontrada' }, 404);
  } catch (e) {
    return json({ ok: false, erro: String(e.message || e) }, 502);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) {
      return env.ASSETS.fetch(request);
    }
    if (url.pathname.startsWith('/api/muse/')) {
      return rotaMuse(request, env, url);
    }
    if (url.pathname === '/api/webhook/pluggy' && request.method === 'POST') {
      // Webhook do Pluggy: ele não passa pelo Access. Se o dono guardar o
      // secret PLUGGY_WEBHOOK_SECRET, exigimos o mesmo valor no cabeçalho
      // x-webhook-secret ou em ?segredo=. Sem secret, aceitamos só o gatilho
      // de sincronizar as conexões já vinculadas, com trava de 2 minutos,
      // sem ler nem confiar em campo nenhum do corpo.
      if (!env.DB) return json({ ok: false, erro: 'banco D1 não vinculado ao projeto' }, 500);
      if (env.PLUGGY_WEBHOOK_SECRET) {
        const enviado = request.headers.get('x-webhook-secret') || url.searchParams.get('segredo') || '';
        if (enviado !== env.PLUGGY_WEBHOOK_SECRET) {
          return json({ ok: false, erro: 'segredo do webhook inválido' }, 401);
        }
      }
      try {
        await garantirTabelas(env.DB);
        const ultimo = await env.DB.prepare(
          "SELECT at FROM sync_log WHERE detalhe LIKE 'webhook%' ORDER BY id DESC LIMIT 1").first();
        if (ultimo && Date.now() - new Date(ultimo.at).getTime() < 120000) {
          return json({ ok: true, ignorado: 'webhook recente, sincronização já disparada' });
        }
        const corpo = await request.json().catch(() => ({}));
        const evento = String(corpo.event || corpo.type || 'evento').slice(0, 60);
        const r = await sincronizar(env, 60, 'webhook ' + evento);
        return json({ ok: true, sincronizado: true, novas: r.novas });
      } catch (e) {
        return json({ ok: false, erro: String(e.message || e) }, 502);
      }
    }
    const email = request.headers.get('cf-access-authenticated-user-email') || '';
    if (!env.EMAIL_PERMITIDO || email.toLowerCase() !== String(env.EMAIL_PERMITIDO).toLowerCase()) {
      return json({ ok: false, erro: 'acesso restrito' }, 403);
    }
    try {
      if (url.pathname === '/api/atualizacao' && request.method === 'GET') {
        return json(await conferirAtualizacao(env));
      }
      if (url.pathname === '/api/atualizar' && request.method === 'POST') {
        return json(await atualizarApp(env));
      }
      if (url.pathname === '/api/voltar' && request.method === 'POST') {
        const corpo = await request.json().catch(() => ({}));
        const versao = String(corpo.versao || '');
        return json(await atualizarApp(env, versao.startsWith('v') ? versao : 'v' + versao));
      }
    } catch (e) {
      return json({ ok: false, erro: String(e.message || e) }, 502);
    }
    if (!env.DB) return json({ ok: false, erro: 'banco D1 não vinculado ao projeto' }, 500);
    try {
      await garantirTabelas(env.DB);
      if (url.pathname === '/api/status' && request.method === 'GET') {
        const itens = await env.DB.prepare('SELECT COUNT(*) AS n FROM itens').first();
        const movs = await env.DB.prepare('SELECT COUNT(*) AS n FROM movimentacoes').first();
        const ultimo = await env.DB.prepare('SELECT at, novas FROM sync_log ORDER BY id DESC LIMIT 1').first();
        return json({
          ok: true,
          pluggyConfigurado: Boolean(env.PLUGGY_CLIENT_ID && env.PLUGGY_CLIENT_SECRET),
          conexoes: itens?.n || 0,
          movimentacoesSincronizadas: movs?.n || 0,
          ultimaSync: ultimo || null,
          ultimoWebhook: await env.DB.prepare(
            "SELECT at, novas FROM sync_log WHERE detalhe LIKE 'webhook%' ORDER BY id DESC LIMIT 1").first() || null
        });
      }
      if (url.pathname === '/api/connect-token' && request.method === 'POST') {
        const apiKey = await pluggyAuth(env);
        const res = await fetch(PLUGGY + '/connect_token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-API-KEY': apiKey },
          body: JSON.stringify({ options: { clientUserId: 'usuario' } })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.accessToken) return json({ ok: false, erro: 'não consegui gerar o token de conexão (HTTP ' + res.status + ')' }, 502);
        return json({ ok: true, accessToken: data.accessToken });
      }
      if (url.pathname === '/api/itens' && request.method === 'POST') {
        const corpo = await request.json().catch(() => ({}));
        if (!corpo.itemId) return json({ ok: false, erro: 'itemId ausente' }, 400);
        await env.DB.prepare('INSERT OR REPLACE INTO itens (item_id, nome, created_at) VALUES (?, ?, ?)')
          .bind(String(corpo.itemId), String(corpo.nome || ''), new Date().toISOString()).run();
        return json({ ok: true });
      }
      if (url.pathname === '/api/sync' && request.method === 'POST') {
        const corpo = await request.json().catch(() => ({}));
        const dias = Math.min(365, Math.max(7, +corpo.dias || 60));
        const r = await sincronizar(env, dias);
        return json({ ok: true, ...r });
      }
      if (url.pathname === '/api/movimentacoes' && request.method === 'GET') {
        const desde = url.searchParams.get('desde') || '2000-01-01';
        const { results } = await env.DB.prepare(
          'SELECT id, date, desc, amount, account, account_name, category, kind, parc FROM movimentacoes WHERE date >= ? ORDER BY date'
        ).bind(desde).all();
        return json({ ok: true, movimentacoes: results || [] });
      }
      if (url.pathname === '/api/estado' && request.method === 'POST') {
        const corpo = await request.json().catch(() => null);
        if (!corpo || !Array.isArray(corpo.movimentacoes)) {
          return json({ ok: false, erro: 'estado inválido' }, 400);
        }
        await env.DB.prepare('INSERT OR REPLACE INTO estado (id, json, updated_at) VALUES (1, ?, ?)')
          .bind(JSON.stringify(corpo), new Date().toISOString()).run();
        return json({ ok: true });
      }
      if (url.pathname === '/api/backups' && request.method === 'POST') {
        const corpo = await request.json().catch(() => null);
        if (!corpo?.dados || !Array.isArray(corpo.dados.movimentacoes)) {
          return json({ ok: false, erro: 'backup inválido' }, 400);
        }
        const criadoEm = new Date().toISOString();
        await env.DB.prepare('INSERT INTO backups (json, movimentacoes, created_at) VALUES (?, ?, ?)')
          .bind(JSON.stringify(corpo.dados), corpo.dados.movimentacoes.length, criadoEm).run();
        await env.DB.prepare(
          'DELETE FROM backups WHERE id NOT IN (SELECT id FROM backups ORDER BY id DESC LIMIT 8)').run();
        return json({ ok: true, criadoEm, movimentacoes: corpo.dados.movimentacoes.length });
      }
      if (url.pathname === '/api/backups' && request.method === 'GET') {
        const { results } = await env.DB.prepare(
          'SELECT id, movimentacoes, created_at FROM backups ORDER BY id DESC LIMIT 8').all();
        return json({ ok: true, backups: (results || []).map(b =>
          ({ id: b.id, movimentacoes: b.movimentacoes, criadoEm: b.created_at })) });
      }
      const backupId = url.pathname.match(/^\/api\/backups\/(\d+)$/);
      if (backupId && request.method === 'GET') {
        const linha = await env.DB.prepare('SELECT json, created_at FROM backups WHERE id = ?')
          .bind(+backupId[1]).first();
        if (!linha) return json({ ok: false, erro: 'backup não encontrado' }, 404);
        return json({ ok: true, criadoEm: linha.created_at, dados: JSON.parse(linha.json) });
      }
      if (url.pathname === '/api/regras' && request.method === 'GET') {
        const { results } = await env.DB.prepare(
          'SELECT id, padrao, category, kind FROM regras_muse ORDER BY id').all();
        return json({ ok: true, regras: results || [] });
      }
      return json({ ok: false, erro: 'rota não encontrada' }, 404);
    } catch (e) {
      return json({ ok: false, erro: String(e.message || e) }, 502);
    }
  }
};
