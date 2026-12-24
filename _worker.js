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
function erroLegivel(e) {
  const msg = String(e?.message || e || '');
  if (/D1_ERROR|UNIQUE constraint|SQLITE|constraint failed/i.test(msg))
    return 'o servidor encontrou uma movimentação repetida ao sincronizar. Tente de novo; nada foi duplicado.';
  return msg;
}
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();

async function garantirTabelas(db) {
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS movimentacoes (
      id TEXT PRIMARY KEY, dedupe TEXT UNIQUE, date TEXT, desc TEXT, amount REAL,
      account TEXT, account_name TEXT, category TEXT, kind TEXT, parc TEXT,
      origem TEXT, created_at TEXT, payment_type TEXT, purchase_date TEXT, bill_id TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS itens (
      item_id TEXT PRIMARY KEY, nome TEXT, created_at TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS sync_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT, novas INTEGER, detalhe TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS estado (
      id INTEGER PRIMARY KEY CHECK (id = 1), json TEXT, updated_at TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS regras_muse (
      id INTEGER PRIMARY KEY AUTOINCREMENT, padrao TEXT, category TEXT,
      kind TEXT, created_at TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS comp_estado (
      id INTEGER PRIMARY KEY CHECK (id = 1), json TEXT, updated_at TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS nuvem (
      id TEXT PRIMARY KEY, json TEXT, alt INTEGER, seq INTEGER)`),
    db.prepare('CREATE INDEX IF NOT EXISTS nuvem_seq ON nuvem (seq)'),
    db.prepare(`CREATE TABLE IF NOT EXISTS saldos (
      conta TEXT PRIMARY KEY, nome TEXT, tipo TEXT, saldo REAL, limite REAL,
      vence TEXT, fecha TEXT, at TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS backups (
      id INTEGER PRIMARY KEY AUTOINCREMENT, json TEXT, movimentacoes INTEGER,
      created_at TEXT)`)
  ]);
  for (const coluna of ['payment_type TEXT', 'purchase_date TEXT', 'bill_id TEXT']) {
    try { await db.prepare('ALTER TABLE movimentacoes ADD COLUMN ' + coluna).run(); } catch {}
  }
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
  if (/rico|\bxp\b/.test(nome)) return 'rico';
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
    throw new Error('nenhuma conexão Meu Pluggy vinculada ainda: use o botão Conectar Meu Pluggy em Você, Bancos e sincronização');
  }
  const hoje = dataSP(new Date().toISOString());
  const desde = new Date(Date.now() - dias * 86400000).toISOString().slice(0, 10);
  let novas = 0, lidas = 0;
  const contasVistas = [];
  const saldosLidos = []; // saldo que o banco informa em cada conta
  const lidasPorConta = new Map(); // conta do painel -> contas do Pluggy lidas
  const buscas = await Promise.allSettled(itens.map(async (item) => {
    const itemInfo = await pluggyGet(apiKey, '/items/' + encodeURIComponent(item.item_id)).catch(() => ({}));
    const instituicao = itemInfo.connector?.name || item.nome || '';
    const contas = await pluggyGet(apiKey, '/accounts?itemId=' + encodeURIComponent(item.item_id));
    // Investimentos da mesma conexão: um total por instituição. Banco sem esse produto só não entra.
    try {
      const inv = await pluggyGet(apiKey, '/investments?itemId=' + encodeURIComponent(item.item_id) + '&pageSize=500');
      for (const i of (inv.results || [])) {
        if (i.status === 'TOTAL_WITHDRAWAL' || i.balance === null || !Number.isFinite(+i.balance)) continue;
        saldosLidos.push({ conta: 'inv_' + String(item.item_id).replace(/[^a-zA-Z0-9]/g, '').slice(0, 12),
          nome: instituicao || 'Investimentos', tipo: 'INVEST', saldo: +i.balance, limite: null, vence: null, fecha: null });
      }
    } catch {}
    for (const conta of (contas.results || [])) {
      const contaId = mapearConta(conta, instituicao);
      contasVistas.push(contaId);
      if (Number.isFinite(+conta.balance) && conta.balance !== null) {
        const cd = conta.creditData || {};
        saldosLidos.push({ conta: contaId, nome: conta.name || instituicao || contaId,
          tipo: conta.type === 'CREDIT' ? 'CREDIT' : 'BANK', saldo: +conta.balance,
          limite: Number.isFinite(+cd.availableCreditLimit) && cd.availableCreditLimit !== null ? +cd.availableCreditLimit : null,
          vence: cd.balanceDueDate || null, fecha: cd.balanceCloseDate || null });
      }
      const txsDaConta = [];
      let cursor = null;
      for (let pagina = 0; pagina < 10; pagina++) {
        const qs = new URLSearchParams({ accountId: conta.id, dateFrom: desde, dateTo: hoje });
        if (cursor) qs.set('cursor', cursor);
        const lote = await pluggyGet(apiKey, '/v2/transactions?' + qs.toString()).catch(async () => {
          const qs2 = new URLSearchParams({ accountId: conta.id, from: desde, to: hoje, pageSize: '500', page: String(pagina + 1) });
          return pluggyGet(apiKey, '/transactions?' + qs2.toString());
        });
        const txs = lote.results || [];
        txsDaConta.push(...txs);
        cursor = lote.next || null;
        if (!cursor || !txs.length) break;
      }
      if (!lidasPorConta.has(contaId)) lidasPorConta.set(contaId, []);
      lidasPorConta.get(contaId).push({ nome: conta.name || instituicao || contaId, txs: txsDaConta });
    }
  }));
  // Contas do banco que caem na mesma conta do painel somam o saldo.
  const saldoPorConta = new Map();
  for (const s of saldosLidos) {
    const a = saldoPorConta.get(s.conta);
    if (a) { a.saldo += s.saldo; if (s.limite !== null) a.limite = (a.limite || 0) + s.limite; }
    else saldoPorConta.set(s.conta, { ...s });
  }
  const agoraSaldo = new Date().toISOString();
  for (const s of saldoPorConta.values()) {
    await db.prepare('INSERT OR REPLACE INTO saldos (conta, nome, tipo, saldo, limite, vence, fecha, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(s.conta, s.nome, s.tipo, Math.round(s.saldo * 100) / 100, s.limite, s.vence, s.fecha, agoraSaldo).run();
  }
  // Folga de 2 dias: a data em São Paulo pode cair antes do corte em UTC.
  const corte = new Date(Date.parse(desde) - 2 * 86400000).toISOString().slice(0, 10);
  for (const [contaId, fontes] of lidasPorConta) {
    const { results: gravadas } = await db.prepare(
      'SELECT id, dedupe FROM movimentacoes WHERE account = ? AND date >= ?').bind(contaId, corte).all();
    const idsGravados = new Set((gravadas || []).map(g => g.id));
    const chaves = new Set((gravadas || []).map(g => g.dedupe));
    const porChave = new Map();
    for (const g of (gravadas || [])) {
      const base = String(g.dedupe).replace(/\|#\d+$/, '');
      porChave.set(base, (porChave.get(base) || 0) + 1);
    }
    const comandos = [], insercoes = new Set();
    for (const { nome, txs } of fontes) {
      // Compras iguais no mesmo dia contam todas. A mesma conexão vinculada
      // duas vezes (ou id trocado pelo banco) não duplica: cada fonte só
      // acrescenta o que passa do que já está gravado.
      const vistos = new Map();
      for (const t of txs) {
        lidas++;
        const data = dataSP(t.date);
        if (data > hoje) continue; // parcela futura entra quando vencer
        const valor = t.type === 'DEBIT' ? -Math.abs(+t.amount || 0) : Math.abs(+t.amount || 0);
        const desc = String(t.description || t.descriptionRaw || '(sem descrição)').trim();
        const meta = t.creditCardMetadata || {};
        const parc = meta.installmentNumber && meta.totalInstallments && meta.totalInstallments > 1
          ? meta.installmentNumber + '/' + meta.totalInstallments : null;
        const paymentType = meta.paymentType || t.paymentType || null;
        const purchaseDate = meta.purchaseDate || t.purchaseDate || null;
        const billId = meta.billId || t.billId || null;
        const id = 'pluggy-' + t.id;
        const base = [data, norm(desc), valor.toFixed(2), contaId].join('|');
        vistos.set(base, (vistos.get(base) || 0) + 1);
        if (!idsGravados.has(id) && vistos.get(base) > (porChave.get(base) || 0)) {
          let dedupe = base;
          for (let n = 2; chaves.has(dedupe); n++) dedupe = base + '|#' + n;
          chaves.add(dedupe); idsGravados.add(id);
          porChave.set(base, (porChave.get(base) || 0) + 1);
          insercoes.add(comandos.length);
          comandos.push(db.prepare(
            `INSERT OR IGNORE INTO movimentacoes
             (id, dedupe, date, desc, amount, account, account_name, category, kind, parc, origem, created_at, payment_type, purchase_date, bill_id)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pluggy', ?, ?, ?, ?)`
          ).bind(
            id, dedupe, data, desc, valor, contaId, nome,
            t.category || null, t.type || null, parc, new Date().toISOString(),
            paymentType, purchaseDate, billId
          ));
        }
        comandos.push(db.prepare(
          `UPDATE movimentacoes SET parc = COALESCE(?, parc),
           payment_type = COALESCE(?, payment_type),
           purchase_date = COALESCE(?, purchase_date),
           bill_id = COALESCE(?, bill_id)
           WHERE id = ?`
        ).bind(parc, paymentType, purchaseDate, billId, id));
      }
    }
    // Grava em lotes: um insert por vez deixava a sincronização lenta.
    for (let i = 0; i < comandos.length; i += 100) {
      const resultados = await db.batch(comandos.slice(i, i + 100));
      resultados.forEach((r, idx) => { if (insercoes.has(i + idx) && r.meta && r.meta.changes) novas++; });
    }
  }
  // O que deu para ler já foi gravado; o erro de uma conexão aparece depois.
  const falhou = buscas.find(b => b.status === 'rejected');
  if (falhou) throw falhou.reason;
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
   arquivos do app. Conferir é leitura; publicar é pelo botão nos Ajustes ou
   pela atualização automática, atrás do Access e do e-mail permitido.
   Desde a v2.0.23 isto só é preciso quando a versão nova mexe no servidor
   (servidor_minimo no versao.json): a tela vem sozinha da release. */
const VERSAO_ATUAL = '2.0.36';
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
  return Boolean(tokenCf(env) && env.CF_ACCOUNT_ID && env.CF_PAGES_PROJECT);
}
let cacheUltimaRelease = null;
async function buscarUltimaRelease() {
  const cabecalhos = { 'User-Agent': 'financeiro-pessoal' };
  // Caminho principal: arquivo de versão no repositório, via raw. Não usa a
  // API pública do GitHub, cujo limite sem autenticação devolvia HTTP 403 e
  // prendia a atualização automática.
  try {
    const res = await fetch('https://raw.githubusercontent.com/' + REPO_OFICIAL +
      '/main/versao.json', { headers: cabecalhos });
    if (res.ok) {
      const dados = await res.json().catch(() => ({}));
      const tag = String(dados.tag || ('v' + (dados.versao || '')));
      if (/^v\d+\.\d+(\.\d+)?$/.test(tag)) {
        return { tag, versao: tag.slice(1),
          url: 'https://github.com/' + REPO_OFICIAL + '/releases/tag/' + tag };
      }
    }
  } catch {}
  // Reserva: redirecionamento da release latest, também sem API.
  const res = await fetch('https://github.com/' + REPO_OFICIAL + '/releases/latest',
    { headers: cabecalhos, redirect: 'manual' });
  const destino = res.headers.get('location') || res.url || '';
  const achado = destino.match(/\/releases\/tag\/(v\d+\.\d+(?:\.\d+)?)/);
  if (!achado) throw new Error('não consegui conferir a versão nova agora. Tento de novo depois.');
  return { tag: achado[1], versao: achado[1].slice(1),
    url: 'https://github.com/' + REPO_OFICIAL + '/releases/tag/' + achado[1] };
}
async function ultimaRelease(forcar = false) {
  if (!forcar && cacheUltimaRelease &&
      Date.now() - cacheUltimaRelease.quando < 10 * 60 * 1000) {
    return cacheUltimaRelease.rel;
  }
  let rel;
  try { rel = await buscarUltimaRelease(); }
  catch {
    await new Promise(r => setTimeout(r, 800));
    rel = await buscarUltimaRelease();
  }
  cacheUltimaRelease = { rel, quando: Date.now() };
  return rel;
}
async function conferirAtualizacao(env, forcar = false) {
  const rel = await ultimaRelease(forcar);
  if (forcar) cacheVersaoOficial = null;
  let oficial = null;
  try { oficial = await versaoOficial(); } catch {}
  const servidorMinimo = oficial && oficial.tag === rel.tag ? oficial.servidorMinimo : rel.versao;
  // temNova = precisa publicar o servidor. Versão que só muda a tela chega
  // sozinha ao abrir, sem token, e não dispara publicação.
  const precisaServidor = compararVersoes(servidorMinimo, VERSAO_ATUAL) > 0;
  return {
    ok: true, versaoAtual: VERSAO_ATUAL, versaoServidor: VERSAO_ATUAL,
    versaoDisponivel: rel.versao, tag: rel.tag, servidorMinimo,
    temNova: precisaServidor, precisaServidor,
    telaFixada: await telaFixada(env),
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

// O que conferir depende da etapa que falhou e do status que voltou; uma dica
// só para tudo mandava a pessoa olhar três coisas quando o problema era uma.
// Token colado com espaço ou quebra de linha nas pontas é recusado pelo Cloudflare (HTTP 401): vale o miolo.
const tokenCf = env => String(env.CF_API_TOKEN || '').trim();
function dicaCf(etapa, status, env) {
  const access = /Access|liberação/.test(etapa);
  const permissao = access ? 'Account, Access: Apps and Policies, Edit' : 'Account, Cloudflare Pages, Edit';
  if (status === 401 || status === 403)
    return 'O Cloudflare não aceitou o token nesta etapa. Confira, nesta ordem: o secret CF_API_TOKEN é o ' +
      'token que você criou; o token tem ' + permissao + '; e ele vale para a conta ' +
      env.CF_ACCOUNT_ID + ' (CF_ACCOUNT_ID). Secret trocado só passa a valer depois de publicar o projeto de novo.';
  if (status === 404)
    return access ? 'O Cloudflare não achou a conta ' + env.CF_ACCOUNT_ID + '. Confira a variável CF_ACCOUNT_ID.'
      : 'O Cloudflare não achou o projeto ' + env.CF_PAGES_PROJECT + ' na conta ' + env.CF_ACCOUNT_ID +
        '. Confira as variáveis CF_PAGES_PROJECT (nome exato do projeto Pages) e CF_ACCOUNT_ID.';
  if (status === 429) return 'O Cloudflare pediu para esperar. Tente de novo em alguns minutos.';
  if (status >= 500) return 'O Cloudflare está instável agora. Tente de novo mais tarde.';
  return 'Confira o token e as variáveis CF_ACCOUNT_ID e CF_PAGES_PROJECT.';
}
function erroCf(etapa, status, dados, env) {
  let detalhe = (dados?.errors && dados.errors[0] && dados.errors[0].message) || '';
  if (tokenCf(env)) detalhe = detalhe.split(tokenCf(env)).join('[token]');
  const fato = 'Cloudflare recusou ' + etapa + ' (HTTP ' + status + ')' +
    (detalhe ? ': ' + String(detalhe).slice(0, 200) : '');
  const erro = new Error(fato + '. ' + dicaCf(etapa, status, env));
  erro.fato = fato; erro.etapa = etapa; erro.statusCf = status;
  return erro;
}
async function cfJson(env, etapa, caminho, opcoes = {}, token) {
  const cabecalhos = { 'Authorization': 'Bearer ' + (token || tokenCf(env)),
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

/* ---------- liberações do Access criadas pela atualização automática ----------
   Com o token da atualização (CF_API_TOKEN) com a permissão Account, Access:
   Apps and Policies, Edit, o servidor cria sozinho as aplicações separadas de
   Bypass que faltarem, de uma lista fixa de caminhos. Só cria pelo nome
   dessa lista: nunca altera nem apaga outra aplicação, e nunca toca na
   aplicação principal do app nem nas políticas dela. Resultado registrado e
   mostrado nos Ajustes. Roda ao conferir a versão, no máximo a cada 6 horas. */
function liberacoesAccess(env, dominio) {
  const lista = [{ nome: 'Financeiro Pessoal Compartilhado',
    caminho: dominio + '/api/muse/compartilhado/webhook', politica: 'Compartilhado (assinatura)' }];
  if (env.MUSE_TOKEN) lista.push({ nome: 'Financeiro Pessoal Modo Muse',
    caminho: dominio + '/api/muse', politica: 'Modo Muse (token)' });
  return lista.map(l => ({ name: l.nome, type: 'self_hosted', domain: l.caminho,
    destinations: [{ type: 'public', uri: l.caminho }],
    session_duration: '720h', auto_redirect_to_identity: false,
    policies: [{ name: l.politica, decision: 'bypass', include: [{ everyone: {} }] }] }));
}
const ACCESS_CAMINHOS_PERMITIDOS = /\/api\/muse(\/compartilhado\/webhook)?$/;
// Separa token inválido de token sem a permissão: 401 e 403 do Cloudflare
// aparecem nos dois casos. Lê só o estado do próprio token, nada mais.
async function diagnosticoTokenAccess(env) {
  const verificar = async caminho => {
    try {
      const res = await fetch('https://api.cloudflare.com/client/v4' + caminho,
        { headers: { 'Authorization': 'Bearer ' + tokenCf(env) } });
      const d = await res.json().catch(() => ({}));
      return res.ok && d.success !== false ? (d.result && d.result.status) || 'active' : null;
    } catch { return null; }
  };
  const status = await verificar('/user/tokens/verify') ||
    await verificar('/accounts/' + encodeURIComponent(env.CF_ACCOUNT_ID) + '/tokens/verify');
  if (!status)
    return 'O Cloudflare não reconhece o token guardado como CF_API_TOKEN neste projeto. ' +
      'Confira se o token que você editou é o mesmo do secret e, se trocou, publique de novo.';
  if (status !== 'active') return 'O token guardado está ' + status + ' no Cloudflare.';
  return 'O token é válido, mas ainda não tem Account, Access: Apps and Policies, Edit ' +
    'na conta ' + env.CF_ACCOUNT_ID + ' (CF_ACCOUNT_ID). Confira a conta escolhida em ' +
    'Account Resources ao editar o token. Depois de corrigir, abra a aba Dividir: tento de novo na hora.';
}
async function garantirLiberacoesAccess(env, dominio, forcar) {
  if (!env.DB || !atualizacaoConfigurada(env)) return null;
  const e = await compEstado(env.DB);
  const ultimo = e.accessAuto || null;
  if (!forcar) {
    // Sem ninguém pareado e sem convite aberto não há aviso para atravessar:
    // não chama o Cloudflare nem guarda erro de uma liberação que ninguém pediu.
    const agora = new Date().toISOString();
    const emUso = e.parceiros.some(p => p.ativo) ||
      e.convites.some(c => !c.usado && !c.revogado && c.expiraEm > agora);
    if (!emUso) return ultimo && !ultimo.erro ? ultimo : null;
    // Deu certo: confere de novo só depois de 6 horas. Deu erro: espera 30
    // minutos em vez de repetir a cada abertura. Quem acabou de corrigir o
    // token não espera: a aba Dividir, ao ver o webhook barrado, força na hora.
    const idade = ultimo && ultimo.em ? Date.now() - new Date(ultimo.em).getTime() : Infinity;
    if (idade < (ultimo.erro ? 30 * 60000 : 6 * 3600000)) return ultimo;
  }
  const registro = { em: new Date().toISOString(), criados: [], jaExistiam: [], erro: null };
  try {
    const base = '/accounts/' + encodeURIComponent(env.CF_ACCOUNT_ID) + '/access/apps';
    const apps = await cfJson(env, 'listar as aplicações do Access', base);
    const nomes = new Set((Array.isArray(apps) ? apps : []).map(a => a.name));
    for (const corpo of liberacoesAccess(env, dominio)) {
      if (!ACCESS_CAMINHOS_PERMITIDOS.test(corpo.domain)) continue;
      if (nomes.has(corpo.name)) { registro.jaExistiam.push(corpo.domain); continue; }
      await cfJson(env, 'criar a liberação ' + corpo.domain, base,
        { method: 'POST', body: JSON.stringify(corpo) });
      registro.criados.push(corpo.domain);
    }
  } catch (err) {
    registro.erro = String(err.fato || err.message || err).slice(0, 200) + '. ' +
      (err.statusCf === 401 || err.statusCf === 403 || !err.statusCf
        ? await diagnosticoTokenAccess(env) : dicaCf(err.etapa, err.statusCf, env));
  }
  const atual = await compEstado(env.DB);
  atual.accessAuto = registro;
  atual.accessHistorico = [registro, ...(atual.accessHistorico || [])]
    .filter(r => r.criados.length || r.erro).slice(0, 10);
  await compSalvar(env.DB, atual);
  return registro;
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
    throw new Error('atualização com um toque ainda não ativada nesta cópia: falta o token do Cloudflare guardado como secret CF_API_TOKEN, com CF_ACCOUNT_ID e CF_PAGES_PROJECT. Veja a instrução em Você, Atualização do app.');
  }
  let rel;
  if (tagAlvo) {
    if (!/^v\d+\.\d+(\.\d+)?$/.test(tagAlvo)) throw new Error('versão de retorno inválida');
    rel = { tag: tagAlvo, versao: tagAlvo.slice(1) };
    if (compararVersoes(rel.versao, VERSAO_ATUAL) >= 0) {
      throw new Error('só dá para voltar para uma versão anterior à atual (' + VERSAO_ATUAL + ')');
    }
  } else {
    rel = await ultimaRelease(true);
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
      const mes = url.searchParams.get('mes') || dataSP(new Date().toISOString()).slice(0, 7);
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
      const ate = dataSP(new Date().toISOString());
      const desde = dataSP(new Date(Date.now() - 6 * 86400000).toISOString());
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
        compartilhado: compResumo(await compEstado(env.DB)).pendencias,
        estadoAtualizadoEm: linha?.updated_at || null });
    }

    if (url.pathname === '/api/muse/relatorio-mensal' && request.method === 'GET') {
      const mes = url.searchParams.get('mes') || dataSP(new Date().toISOString()).slice(0, 7);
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
    if (url.pathname === '/api/muse/compartilhado' && request.method === 'GET') {
      const comp = compResumo(await compEstado(env.DB));
      return json({ ok: true, parceiros: comp.parceiros, grupos: comp.grupos,
        pendencias: comp.pendencias, eventos: comp.eventos.slice(0, 20), fila: comp.fila });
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
    return json({ ok: false, erro: erroLegivel(e) }, 502);
  }
}

/* ---------- compartilhado tipo Splitwise (v2.0) ----------
   Pareamento por código de uso único. Só atravessa o gasto marcado:
   descrição, valor, data e partes. Nada de extrato, conta ou cartão.
   O aviso vai de servidor a servidor, assinado com o segredo do
   pareamento, que fica só no banco D1 de cada um, nunca no código
   publicado nem em resposta para o navegador. O caminho do webhook usa
   /api/muse/compartilhado/ para aproveitar o bypass já existente do
   Access; quem protege é a assinatura. Fila com reenvio sem duplicar. */
// O estado é um JSON só. Cada leitura guarda o que leu e a marca da linha;
// a gravação só entra se ninguém gravou no meio. Se gravou (duas abas, o
// webhook do parceiro chegando durante um envio lento), junta as duas
// versões item a item em vez de uma apagar o que a outra fez.
const COMP_BASE = new WeakMap();
const COMP_LISTAS = { parceiros: 'id', convites: 'codigo', grupos: 'id', eventos: 'id', fila: 'id' };
function compNormalizar(e) {
  e.parceiros = e.parceiros || []; e.convites = e.convites || [];
  e.grupos = e.grupos || []; e.eventos = e.eventos || []; e.fila = e.fila || [];
  return e;
}
async function compEstado(db) {
  await garantirTabelas(db);
  const linha = await db.prepare('SELECT json, updated_at FROM comp_estado WHERE id = 1').first();
  const e = compNormalizar(linha ? JSON.parse(linha.json) : {});
  COMP_BASE.set(e, { json: linha ? linha.json : null, marca: linha ? linha.updated_at : null });
  return e;
}
// Junta em três vias: base (o que eu li), meu (como deixei) e deles (o que
// está gravado agora). Item novo de qualquer lado fica; item que um lado
// apagou continua apagado; item que só um lado mexeu vale o desse lado; se
// os dois mexeram no mesmo item, junta campo a campo: o que eu mudei vale o
// meu, o resto vale o deles (um marcou o envio, o outro registrou um pedido).
function compJuntar(meu, base, deles) {
  for (const [campo, chave] of Object.entries(COMP_LISTAS)) {
    const b = new Map((base[campo] || []).map(x => [x[chave], JSON.stringify(x)]));
    const m = new Map((meu[campo] || []).map(x => [x[chave], x]));
    const saida = [];
    for (const x of deles[campo] || []) {
      const k = x[chave];
      if (m.has(k)) {
        const meuItem = m.get(k);
        if (JSON.stringify(meuItem) === b.get(k)) saida.push(x);
        else if (!b.has(k) || JSON.stringify(x) === b.get(k)) saida.push(meuItem);
        else {
          const antes = JSON.parse(b.get(k)), junto = { ...x };
          for (const c of new Set([...Object.keys(antes), ...Object.keys(meuItem)])) {
            if (JSON.stringify(meuItem[c]) === JSON.stringify(antes[c])) continue;
            if (c in meuItem) junto[c] = meuItem[c]; else delete junto[c];
          }
          saida.push(junto);
        }
        m.delete(k);
      } else if (!b.has(k)) saida.push(x);
    }
    for (const [k, x] of m) if (!b.has(k)) saida.push(x);
    meu[campo] = saida;
  }
  for (const campo of new Set([...Object.keys(deles), ...Object.keys(meu)])) {
    if (campo in COMP_LISTAS) continue;
    if (JSON.stringify(meu[campo]) !== JSON.stringify(base[campo])) continue;
    if (campo in deles) meu[campo] = deles[campo]; else delete meu[campo];
  }
}
// estrito: em vez de juntar, devolve false quando alguém gravou no meio.
async function compSalvar(db, e, estrito) {
  for (let tentativa = 0; tentativa < 6; tentativa++) {
    const base = COMP_BASE.get(e) || { json: null, marca: null };
    const texto = JSON.stringify(e);
    if (base.json === texto) return true;
    const marca = new Date().toISOString() + '#' + compId('r');
    const r = base.marca == null
      ? await db.prepare('INSERT OR IGNORE INTO comp_estado (id, json, updated_at) VALUES (1, ?, ?)')
          .bind(texto, marca).run()
      : await db.prepare('UPDATE comp_estado SET json = ?, updated_at = ? WHERE id = 1 AND updated_at = ?')
          .bind(texto, marca, base.marca).run();
    if (r?.meta?.changes) { COMP_BASE.set(e, { json: texto, marca }); return true; }
    if (estrito) return false;
    const linha = await db.prepare('SELECT json, updated_at FROM comp_estado WHERE id = 1').first();
    compJuntar(e, compNormalizar(base.json ? JSON.parse(base.json) : {}),
      compNormalizar(linha ? JSON.parse(linha.json) : {}));
    COMP_BASE.set(e, { json: linha ? linha.json : null, marca: linha ? linha.updated_at : null });
  }
  throw new Error('não consegui gravar o Compartilhado agora. Tente de novo em instantes.');
}
// Mudança que decide olhando o estado (recusar, cancelar, ajustar): se alguém
// gravou no meio, lê de novo e decide outra vez, em vez de juntar. Assim um
// acerto que chegou no mesmo instante não é desfeito por uma recusa.
async function compMudar(db, fn) {
  for (let tentativa = 0; tentativa < 6; tentativa++) {
    const e = await compEstado(db);
    const r = fn(e) || {};
    if (r.parar || await compSalvar(db, e, true)) return { e, r };
  }
  throw new Error('não consegui gravar o Compartilhado agora. Tente de novo em instantes.');
}
const compId = p => p + '-' + Date.now().toString(36) + '-' +
  [...crypto.getRandomValues(new Uint8Array(6))].map(b => b.toString(16).padStart(2, '0')).join('');
const compSegredo = () =>
  [...crypto.getRandomValues(new Uint8Array(24))].map(b => b.toString(16).padStart(2, '0')).join('');
const compB64 = s => btoa(String.fromCharCode(...new TextEncoder().encode(s)))
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const compDesB64 = s => new TextDecoder().decode(
  Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)));
async function compAssinar(segredo, texto) {
  const chave = await crypto.subtle.importKey('raw', new TextEncoder().encode(segredo),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', chave, new TextEncoder().encode(texto));
  return [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, '0')).join('');
}
// Fala com o webhook do outro app. Só conta como certo quando o servidor
// dele responde em JSON com ok verdadeiro. Sem isso, a tela de login do
// Cloudflare Access do outro lado (redirecionamento ou HTML) passava como
// sucesso e um lado ficava pareado sozinho.
const COMP_PRAZO_MS = 10000;
async function compPostar(base, segredo, payload) {
  const alvo = String(base || '').replace(/\/$/, '');
  let host = '';
  try { host = new URL(alvo).host; } catch {}
  const corpo = typeof payload === 'string' ? payload : JSON.stringify(payload);
  let res;
  // Sem prazo, um app parado do outro lado segurava a fila inteira e a tela de quem enviou.
  const corte = new AbortController();
  const relogio = setTimeout(() => corte.abort(), COMP_PRAZO_MS);
  try {
    res = await fetch(alvo + '/api/muse/compartilhado/webhook', {
      method: 'POST', redirect: 'manual', signal: corte.signal,
      headers: { 'Content-Type': 'application/json',
        'x-comp-assinatura': await compAssinar(segredo, corpo) },
      body: corpo });
  } catch (err) {
    return { ok: false, host, status: 0, data: {},
      erro: 'não consegui falar com o app da outra pessoa em ' + host + ' (' +
        (corte.signal.aborted ? 'sem resposta em ' + COMP_PRAZO_MS / 1000 + ' segundos'
          : String(err.message || err).slice(0, 80)) + ')' };
  } finally { clearTimeout(relogio); }
  const local = res.headers.get('location') || '';
  const tipo = res.headers.get('content-type') || '';
  const texto = await res.text().catch(() => '');
  let data = null;
  if (tipo.includes('json')) { try { data = JSON.parse(texto); } catch {} }
  const acesso = (res.status >= 300 && res.status < 400 && /cloudflareaccess\.com|cdn-cgi\/access/.test(local))
    || /cloudflareaccess\.com|cdn-cgi\/access/.test(texto.slice(0, 4000));
  if (acesso || (res.status >= 300 && res.status < 400))
    return { ok: false, host, status: res.status, data: {}, bloqueadoAccess: true,
      erro: 'o app da outra pessoa (' + host + ') respondeu com a tela de login do Cloudflare Access, ' +
        'então o aviso não chegou. Ela precisa liberar o caminho api/muse no Access dela ' +
        '(aplicação separada com política Bypass). Depois, toque em Conferir pareamento aqui' };
  if (!data)
    return { ok: false, host, status: res.status, data: {},
      erro: 'o app da outra pessoa (' + host + ') não respondeu como o Financeiro (HTTP ' +
        res.status + '). Confira se o endereço dela é o do app e se ele está atualizado' };
  if (!res.ok || data.ok !== true)
    return { ok: false, host, status: res.status, data,
      erro: data.erro || ('o app da outra pessoa recusou (HTTP ' + res.status + ')') };
  return { ok: true, host, status: res.status, data };
}
function compSaldoParceiro(e, parceiroId, grupoId) {
  let saldo = 0;
  for (const ev of e.eventos) {
    if (ev.parceiroId !== parceiroId || ev.tipo !== 'gasto' || ev.status !== 'pendente') continue;
    if (grupoId && ev.grupoId !== grupoId) continue;
    saldo += ev.pagador === 'eu' ? (ev.restanteOutro ?? ev.parteOutro) : -(ev.restanteMinha ?? ev.parteMinha);
  }
  // Pagamento a mais fica como crédito: positivo, a pessoa me deve; negativo, eu devo.
  if (!grupoId) saldo += +(e.parceiros.find(p => p.id === parceiroId)?.credito) || 0;
  return Math.round(saldo * 100) / 100;
}
// Grupo que chegou de outra pessoa diz quantas pessoas tem e o nome das outras.
// Quem tem o mesmo nome entre os meus pareados entra sozinho; o resto falta parear.
const compNomeChave = s => String(s || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
// Grupo que chegou num aviso (gasto ou criação): cria deste lado, ou completa o que já existe com o mesmo nome.
function compGrupoRecebido(e, parceiro, corpo) {
  const nome = String(corpo.grupoNome).trim().slice(0, 60);
  let g = e.grupos.find(x => x.nome === nome);
  if (!g) { g = { id: compId('grupo'), nome, teto: Math.max(0, +corpo.grupoTeto || 0), parceiroIds: [parceiro.id] }; e.grupos.push(g); }
  if (!g.parceiroIds.includes(parceiro.id)) g.parceiroIds.push(parceiro.id);
  const n = Math.floor(+corpo.grupoPessoas);
  if (n >= 2 && n <= 30) {
    g.pessoas = Math.max(g.pessoas || 0, n);
    g.outros = [...new Set([...(g.outros || []), ...(Array.isArray(corpo.grupoOutros) ? corpo.grupoOutros : [])
      .filter(x => typeof x === 'string' && x.trim()).map(x => x.trim().slice(0, 40))])].slice(0, 29);
  }
  return g;
}
// Foto do perfil: miniatura pequena (cabe num aviso) que vai sozinha para cada pessoa pareada,
// no pareamento e a cada troca. Vazia quer dizer que a foto foi removida.
const COMP_FOTO = /^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/;
const COMP_FOTO_MAX = 11000;
function compFotoMarca(foto) {
  let h = 5381;
  for (let i = 0; i < foto.length; i++) h = ((h * 33) ^ foto.charCodeAt(i)) >>> 0;
  return foto ? foto.length + '-' + h.toString(36) : 'sem';
}
function compAvisarFoto(e) {
  if (typeof e.minhaFoto !== 'string') return;
  const marca = compFotoMarca(e.minhaFoto), agora = new Date().toISOString();
  for (const p of e.parceiros) {
    if (!p.ativo || !p.segredo || p.fotoEnviada === marca || p.fotoTentarDe > agora) continue;
    // Quem nunca recebeu foto não precisa saber que não há foto.
    if (!e.minhaFoto && !p.fotoEnviada) { p.fotoEnviada = marca; continue; }
    e.fila = e.fila.filter(f => !(f.parceiroId === p.id && f.payload?.tipo === 'foto-perfil' && f.status !== 'enviado'));
    compEnfileirar(e, p.id, { tipo: 'foto-perfil', parId: p.id, eventoId: 'foto:' + marca, foto: e.minhaFoto }, agora);
    p.fotoEnviada = marca; p.fotoTentarDe = null;
  }
}
// Avisa cada pessoa do grupo de que ele existe (na criação e quando entra alguém).
function compAvisarGrupo(e, g) {
  const membros = g.parceiroIds.map(id => e.parceiros.find(p => p.id === id && p.ativo && p.segredo)).filter(Boolean);
  const vez = Date.now().toString(36);
  for (const p of membros)
    compEnfileirar(e, p.id, { tipo: 'grupo-criado', parId: p.id, eventoId: 'grupo:' + g.id, grupoNome: g.nome, grupoTeto: g.teto || 0,
      grupoPessoas: membros.length + 1, grupoOutros: membros.filter(a => a.id !== p.id).map(a => a.nome) }, vez);
  g.avisadoEm = new Date().toISOString();
}
function compMembrosGrupo(e, g) {
  const ids = [...g.parceiroIds];
  const sobram = [];
  for (const nome of g.outros || []) {
    const p = e.parceiros.find(x => x.ativo && compNomeChave(x.nome) === compNomeChave(nome));
    if (p) { if (!ids.includes(p.id)) ids.push(p.id); } else sobram.push(nome);
  }
  const ativos = ids.filter(id => e.parceiros.some(p => p.id === id && p.ativo)).length;
  const faltam = g.pessoas ? Math.max(0, g.pessoas - 1 - ativos) : 0;
  return { ids, faltam, faltamNomes: faltam ? sobram.slice(0, faltam) : [] };
}
function compResumo(e) {
  const parceiros = e.parceiros.map(p => ({ id: p.id, nome: p.nome, ativo: p.ativo,
    ...(p.ativo && COMP_FOTO.test(p.foto || '') ? { foto: p.foto } : {}),
    saldo: compSaldoParceiro(e, p.id),
    pendentes: e.eventos.filter(ev => ev.parceiroId === p.id && ev.tipo === 'gasto' && ev.status === 'pendente').length }));
  const grupos = e.grupos.map(g => {
    const evs = e.eventos.filter(ev => ev.grupoId === g.id && ev.tipo === 'gasto');
    const unicos = [...new Map(evs.map(ev => [ev.gastoId || ev.id, ev])).values()];
    const soma = unicos.reduce((s, ev) => s + ev.total, 0);
    const porDia = {};
    for (const ev of unicos) porDia[ev.data] = (porDia[ev.data] || 0) + ev.total;
    const mg = compMembrosGrupo(e, g);
    return { ...g, parceiroIds: mg.ids, faltam: mg.faltam, faltamNomes: mg.faltamNomes, totalGasto: soma,
      porDia, dias: Object.keys(porDia).length,
      mediaDia: Object.keys(porDia).length ? soma / Object.keys(porDia).length : 0,
      saldo: mg.ids.reduce((s, id) => s + compSaldoParceiro(e, id, g.id), 0),
      saldos: mg.ids.map(id => ({ parceiroId: id, saldo: compSaldoParceiro(e, id, g.id) })).filter(x => x.saldo !== 0),
      eventos: unicos.length };
  });
  // Todo gasto em aberto vai para a tela, para a lista fechar com o saldo; do
  // que já foi baixado, recusado ou cancelado, só os mais recentes.
  const recentes = [...e.eventos].sort((a, b) => String(b.criadoEm).localeCompare(String(a.criadoEm)));
  const emAberto = recentes.filter(ev => ev.tipo === 'gasto' && ev.status === 'pendente');
  const fechados = recentes.filter(ev => !(ev.tipo === 'gasto' && ev.status === 'pendente'));
  const naTela = new Set([...emAberto, ...fechados.slice(0, Math.max(20, 80 - emAberto.length))]);
  return { ok: true, parceiros, grupos, fotoMinha: typeof e.minhaFoto === 'string' ? (e.minhaFotoOrigem || compFotoMarca(e.minhaFoto)) : null,
    eventos: recentes.filter(ev => naTela.has(ev))
      .map(ev => ({ id: ev.id, parceiroId: ev.parceiroId, grupoId: ev.grupoId || null,
        grupoNome: ev.grupoNome || null, tipo: ev.tipo, descricao: ev.descricao, data: ev.data,
        total: ev.total, parteMinha: ev.parteMinha, parteOutro: ev.parteOutro,
        pagador: ev.pagador, status: ev.status, envio: ev.envio || null, criadoEm: ev.criadoEm,
        chave: ev.chave || null,
        // O que falta acertar neste gasto, o pedido de ajuste e o desfecho.
        restante: ev.pagador === 'eu' ? (ev.restanteOutro ?? ev.parteOutro) : (ev.restanteMinha ?? ev.parteMinha),
        intacto: compIntacto(ev), pedido: ev.pedido || null, fim: ev.fim || null, log: ev.log || [],
        itens: ev.status === 'pendente' && ev.itens ? ev.itens : null })),
    // Aviso de grupo e de foto anda sozinho por trás: não conta como aviso de gasto esperando envio.
    fila: e.fila.filter(f => f.status !== 'enviado' && !['grupo-criado', 'foto-perfil'].includes(f.payload?.tipo)).map(f =>
      ({ id: f.id, parceiroId: f.parceiroId, status: f.status, tentativas: f.tentativas, erro: f.erro || null })),
    pendencias: parceiros.filter(p => p.saldo !== 0),
    accessAuto: e.accessAuto || null };
}
async function compEnviar(env, e, item) {
  const parceiro = e.parceiros.find(p => p.id === item.parceiroId && p.ativo);
  if (!parceiro) { item.status = 'falhou'; item.erro = 'parceiro despareado'; return false; }
  try {
    const r = await compPostar(parceiro.url, parceiro.segredo, item.payload);
    if (!r.ok) throw new Error(r.erro);
    item.status = 'enviado'; item.erro = null; item.enviadoEm = new Date().toISOString();
    if (item.payload.tipo === 'foto-perfil') delete item.payload.foto;
    const ev = compEventoDoAviso(e, item);
    if (ev) ev.envio = 'enviado';
    return true;
  } catch (err) {
    item.status = 'pendente'; item.tentativas = (item.tentativas || 0) + 1;
    item.erro = String(err.message || err).slice(0, 160);
    // Versão antiga do outro lado não conhece o aviso de grupo: ela fica sabendo no primeiro gasto, como antes.
    // O mesmo vale para a foto do perfil. Nada fica preso na fila; tenta de novo depois de 6 horas, para quando o outro lado atualizar.
    if (['grupo-criado', 'foto-perfil'].includes(item.payload.tipo) && (/não reconhecido/.test(item.erro) || item.tentativas >= 5)) {
      item.status = 'enviado'; item.enviadoEm = new Date().toISOString();
      const depois = new Date(Date.now() + 6 * 3600000).toISOString();
      if (item.payload.tipo === 'grupo-criado') {
        const g = e.grupos.find(x => 'grupo:' + x.id === item.payload.eventoId);
        if (g) { g.avisadoEm = null; g.tentarDe = depois; }
      } else { parceiro.fotoEnviada = null; parceiro.fotoTentarDe = depois; }
      delete item.payload.foto;
      return true;
    }
    item.proximaTentativa = new Date(Date.now() + Math.min(3600000, 60000 * item.tentativas)).toISOString();
    const ev = compEventoDoAviso(e, item);
    if (ev) ev.envio = item.tentativas >= 5 ? 'falhou' : 'pendente';
    return false;
  }
}
// O campo envio do gasto diz quem lançou ('recebido' = a outra pessoa). Aviso
// de ajuste, recusa ou cancelamento sobre o mesmo gasto não pode mexer nele.
function compEventoDoAviso(e, item) {
  if (!/^(gasto-dividido|acerto)/.test(item.payload.tipo || '')) return null;
  return e.eventos.find(x => x.id === item.payload.eventoId);
}
async function compProcessarFila(env, e, forcar) {
  // Avisos do mesmo gasto chegam na ordem: o cancelamento nunca antes do gasto.
  const travados = new Set();
  for (const item of e.fila) {
    if (item.status === 'enviado') continue;
    const chave = item.parceiroId + ':' + item.payload.eventoId;
    if (travados.has(chave)) continue;
    if (!forcar && item.proximaTentativa && item.proximaTentativa > new Date().toISOString()) { travados.add(chave); continue; }
    if (!await compEnviar(env, e, item)) travados.add(chave);
  }
  e.fila = e.fila.filter(f => f.status !== 'enviado' ||
    (f.enviadoEm && Date.now() - new Date(f.enviadoEm).getTime() < 86400000));
}
function compEnfileirar(e, parceiroId, payload, sufixo) {
  const id = payload.eventoId + ':' + parceiroId + (sufixo ? ':' + sufixo : '');
  if (e.fila.some(f => f.id === id)) return;
  e.fila.push({ id, parceiroId, payload,
    status: 'pendente', tentativas: 0, criadoEm: new Date().toISOString() });
}
/* ---------- ajuste, recusa e cancelamento de um gasto dividido ----------
   Quem recebeu o gasto pode pedir ajuste (com ou sem valor novo) ou recusar.
   Quem lançou responde ao pedido, corrige os valores ou cancela. Enquanto o
   pedido está aberto o gasto continua no saldo com o valor original; recusado
   e cancelado saem do saldo dos dois e ficam no histórico. Só vale para gasto
   em aberto que ainda não entrou em acerto. */
const compR2 = v => Math.round(v * 100) / 100;
const compIntacto = ev => (ev.restanteMinha ?? ev.parteMinha) === ev.parteMinha &&
  (ev.restanteOutro ?? ev.parteOutro) === ev.parteOutro;
function compAnotar(ev, por, acao, texto) {
  ev.log = [...(ev.log || []), { em: new Date().toISOString(), por, acao,
    texto: String(texto || '').slice(0, 200) }].slice(-8);
}
// Valores do ponto de vista deste app. Quem deve precisa ter parte maior que zero.
function compValoresOk(total, parteMinha, parteOutro, pagador) {
  if (![total, parteMinha, parteOutro].every(v => Number.isFinite(v) && v >= 0) || !(total > 0)) return false;
  if (parteMinha + parteOutro > total + 0.05) return false;
  return (pagador === 'eu' ? parteOutro : parteMinha) > 0;
}
function compAplicarValores(ev, total, parteMinha, parteOutro) {
  const pagoMinha = ev.parteMinha - (ev.restanteMinha ?? ev.parteMinha);
  const pagoOutro = ev.parteOutro - (ev.restanteOutro ?? ev.parteOutro);
  ev.total = total; ev.parteMinha = parteMinha; ev.parteOutro = parteOutro;
  ev.restanteMinha = Math.max(0, compR2(parteMinha - pagoMinha));
  ev.restanteOutro = Math.max(0, compR2(parteOutro - pagoOutro));
}
// Itens do cupom que acompanham o gasto: lista curta e saneada. Lista que
// não serve é descartada sem recusar o gasto.
function compItens(lista, mapa) {
  if (!Array.isArray(lista) || !lista.length || lista.length > 40) return null;
  const saida = [];
  for (const it of lista) {
    const v = compR2(+(it && it.v)), q = it && typeof it.q === 'string' && Object.hasOwn(mapa, it.q) ? mapa[it.q] : null;
    if (!q || !Number.isFinite(v) || v < 0 || v > 1e7) return null;
    saida.push({ n: String(it.n || 'Item').slice(0, 40), v, q });
  }
  return saida;
}
// Ação do dono deste app sobre um gasto. Devolve { erro, status } ou
// { aviso, sufixo } com o que avisar para a outra pessoa.
function compAjustar(est, corpo) {
  const ev = est.eventos.find(x => x.id === corpo.eventoId && x.tipo === 'gasto');
  if (!ev) return { parar: true, erro: 'gasto não encontrado', status: 404 };
  const meu = ev.envio !== 'recebido', acao = String(corpo.acao || '');
  const motivo = String(corpo.motivo || '').trim().slice(0, 300);
  const recusar = (erro, status) => ({ parar: true, erro, status: status || 400 });
  if (ev.status === 'recusado' || ev.status === 'cancelado') return { parar: true, repetido: true };
  // Manter o valor (negar o pedido) vale sempre; mudar o gasto, só enquanto ele não entrou em acerto.
  const negando = acao === 'responder' && corpo.aceito !== true;
  if (!negando && (ev.status !== 'pendente' || !compIntacto(ev)))
    return recusar('este gasto já entrou em um acerto. Para corrigir, lance a diferença como um gasto novo', 409);
  const agora = new Date().toISOString();
  const emGrupo = Boolean(ev.grupoId || ev.grupoNome);
  const base = { parId: ev.parceiroId, eventoId: ev.id };
  if (acao === 'pedir') {
    if (meu) return recusar('quem lançou o gasto corrige direto, sem pedir');
    if (motivo.length < 3) return recusar('escreva o motivo; a outra pessoa vai ler');
    const pedido = { id: compId('ped'), de: 'eu', motivo, em: agora, estado: 'aberto' };
    if (corpo.parteMinha != null && corpo.parteMinha !== '') {
      const minha = compR2(+corpo.parteMinha), outro = emGrupo ? ev.parteOutro : compR2(ev.total - minha);
      if (!compValoresOk(ev.total, minha, outro, ev.pagador))
        return recusar(ev.pagador === 'outro'
          ? 'a sua parte precisa ser maior que zero e não passar do total. Se você não deve nada, use Recusar'
          : 'a sua parte não pode passar do total nem zerar a parte da outra pessoa');
      if (minha !== ev.parteMinha) { pedido.parteMinha = minha; pedido.parteOutro = outro; }
    }
    ev.pedido = pedido;
    compAnotar(ev, 'eu', 'pediu', motivo);
    return { aviso: { tipo: 'gasto-ajuste-pedido', ...base, pedidoId: pedido.id, motivo,
      ...(pedido.parteMinha != null ? { parteRemetente: pedido.parteMinha } : {}) }, sufixo: pedido.id };
  }
  if (acao === 'responder') {
    if (!meu) return recusar('só quem lançou o gasto responde ou corrige os valores');
    const aberto = ev.pedido && ev.pedido.estado === 'aberto' && ev.pedido.de === 'outro' ? ev.pedido : null;
    const ajusteId = compId('aj');
    if (corpo.aceito !== true) {
      if (!aberto) return recusar('não há pedido aberto neste gasto', 409);
      aberto.estado = 'negado'; aberto.resposta = motivo; aberto.respondidoEm = agora;
      compAnotar(ev, 'eu', 'manteve', motivo);
      return { aviso: { tipo: 'gasto-ajuste-resposta', ...base, pedidoId: aberto.id, ajusteId, aceito: false, motivo,
        total: ev.total, parteRemetente: ev.parteMinha, parteDestinatario: ev.parteOutro }, sufixo: ajusteId };
    }
    // Valores finais: os digitados agora; sem eles, os que a pessoa pediu.
    let total = ev.total, minha, outro;
    if (corpo.parteOutro != null && corpo.parteOutro !== '') {
      if (!emGrupo && corpo.total != null && corpo.total !== '') total = compR2(Math.abs(+corpo.total));
      outro = compR2(+corpo.parteOutro); minha = emGrupo ? ev.parteMinha : compR2(total - outro);
    } else if (aberto && aberto.parteOutro != null) { minha = aberto.parteMinha; outro = aberto.parteOutro; }
    else return recusar('diga o valor corrigido');
    if (!compValoresOk(total, minha, outro, ev.pagador))
      return recusar('valores inválidos: a parte de quem deve precisa ser maior que zero e as partes não podem passar do total');
    if (!aberto && total === ev.total && minha === ev.parteMinha && outro === ev.parteOutro)
      return recusar('os valores são os mesmos de antes');
    // Aceitou o que foi pedido, ou respondeu com outro valor (a palavra final é de quem lançou).
    const comoPedido = Boolean(aberto) && aberto.parteOutro != null && total === ev.total &&
      minha === aberto.parteMinha && outro === aberto.parteOutro;
    compAplicarValores(ev, total, minha, outro);
    if (aberto) { aberto.estado = comoPedido ? 'aceito' : 'corrigido'; aberto.resposta = motivo; aberto.respondidoEm = agora; }
    compAnotar(ev, 'eu', comoPedido ? 'aceitou' : 'corrigiu', motivo);
    return { aviso: { tipo: 'gasto-ajuste-resposta', ...base, pedidoId: aberto ? aberto.id : null, ajusteId, aceito: true,
      motivo, total, parteRemetente: minha, parteDestinatario: outro }, sufixo: ajusteId };
  }
  if (acao === 'recusar' || acao === 'cancelar') {
    if (acao === 'recusar' && meu) return recusar('quem lançou o gasto cancela, não recusa');
    if (acao === 'cancelar' && !meu) return recusar('só quem lançou o gasto pode cancelar. Você pode recusar');
    if (acao === 'recusar' && motivo.length < 3) return recusar('escreva o motivo; a outra pessoa vai ler');
    ev.status = acao === 'recusar' ? 'recusado' : 'cancelado';
    ev.fim = { por: 'eu', motivo, em: agora };
    if (ev.pedido && ev.pedido.estado === 'aberto') ev.pedido.estado = 'sem-efeito';
    compAnotar(ev, 'eu', acao === 'recusar' ? 'recusou' : 'cancelou', motivo);
    return { aviso: { tipo: acao === 'recusar' ? 'gasto-recusado' : 'gasto-cancelado', ...base, motivo },
      sufixo: acao === 'recusar' ? 'recusa' : 'cancela' };
  }
  return recusar('ação não reconhecida');
}
// O mesmo, do lado de quem recebe o aviso. Repetição não muda nada.
function compReceberAjuste(est, parceiroId, corpo) {
  const sair = (dados, status) => ({ parar: true, status: status || 200, corpo: dados });
  const ev = est.eventos.find(x => x.id === String(corpo.eventoId) && x.parceiroId === parceiroId && x.tipo === 'gasto');
  if (!ev) return sair({ ok: true, desconhecido: true });
  const meu = ev.envio !== 'recebido', agora = new Date().toISOString();
  const motivo = String(corpo.motivo || '').trim().slice(0, 300);
  const emGrupo = Boolean(ev.grupoId || ev.grupoNome);
  if (corpo.tipo === 'gasto-ajuste-pedido') {
    if (!meu) return sair({ ok: false, erro: 'só quem recebeu o gasto pede ajuste' }, 400);
    const id = String(corpo.pedidoId || '').slice(0, 60);
    if (!id) return sair({ ok: false, erro: 'pedido sem identificação' }, 400);
    if (ev.pedido && ev.pedido.id === id) return sair({ ok: true, repetido: true });
    if (ev.status !== 'pendente') return sair({ ok: true, ignorado: ev.status });
    const pedido = { id, de: 'outro', motivo, em: agora, estado: 'aberto' };
    if (corpo.parteRemetente != null) {
      const outro = compR2(+corpo.parteRemetente), minha = emGrupo ? ev.parteMinha : compR2(ev.total - outro);
      if (!compValoresOk(ev.total, minha, outro, ev.pagador))
        return sair({ ok: false, erro: 'valores do pedido inválidos' }, 400);
      pedido.parteMinha = minha; pedido.parteOutro = outro;
    }
    ev.pedido = pedido;
    compAnotar(ev, 'outro', 'pediu', motivo);
    return { corpo: { ok: true, registrado: true } };
  }
  if (corpo.tipo === 'gasto-ajuste-resposta') {
    if (meu) return sair({ ok: false, erro: 'só quem lançou o gasto responde' }, 400);
    const ajusteId = String(corpo.ajusteId || '').slice(0, 60);
    if (!ajusteId) return sair({ ok: false, erro: 'resposta sem identificação' }, 400);
    if ((ev.ajustesVistos || []).includes(ajusteId)) return sair({ ok: true, repetido: true });
    if (ev.status === 'recusado' || ev.status === 'cancelado') return sair({ ok: true, ignorado: ev.status });
    const aceito = corpo.aceito === true;
    const doPedido = ev.pedido && ev.pedido.estado === 'aberto' && ev.pedido.id === String(corpo.pedidoId || '');
    let comoPedido = false;
    if (aceito) {
      const [total, minha, outro] = [corpo.total, corpo.parteDestinatario, corpo.parteRemetente].map(v => compR2(+v));
      if (!compValoresOk(total, minha, outro, ev.pagador))
        return sair({ ok: false, erro: 'valores do ajuste inválidos' }, 400);
      comoPedido = Boolean(doPedido) && ev.pedido.parteMinha != null && total === ev.total &&
        minha === ev.pedido.parteMinha && outro === ev.pedido.parteOutro;
      // Quem lançou já mudou o valor do lado dele: este lado acompanha, e o
      // que já tinha sido baixado aqui continua baixado.
      compAplicarValores(ev, total, minha, outro);
      ev.status = (ev.pagador === 'eu' ? ev.restanteOutro : ev.restanteMinha) > 0 ? 'pendente' : 'pago';
    }
    if (doPedido) {
      ev.pedido.estado = !aceito ? 'negado' : comoPedido ? 'aceito' : 'corrigido';
      ev.pedido.resposta = motivo; ev.pedido.respondidoEm = agora;
    }
    ev.ajustesVistos = [...(ev.ajustesVistos || []), ajusteId].slice(-5);
    compAnotar(ev, 'outro', !aceito ? 'manteve' : comoPedido ? 'aceitou' : 'corrigiu', motivo);
    return { corpo: { ok: true, registrado: true } };
  }
  const recusa = corpo.tipo === 'gasto-recusado';
  if (recusa !== meu) return sair({ ok: false, erro: recusa ? 'só quem recebeu o gasto recusa' : 'só quem lançou o gasto cancela' }, 400);
  if (ev.status === 'recusado' || ev.status === 'cancelado') return sair({ ok: true, repetido: true });
  if (ev.status !== 'pendente') return sair({ ok: true, ignorado: ev.status });
  ev.status = recusa ? 'recusado' : 'cancelado';
  ev.fim = { por: 'outro', motivo, em: agora };
  if (ev.pedido && ev.pedido.estado === 'aberto') ev.pedido.estado = 'sem-efeito';
  compAnotar(ev, 'outro', recusa ? 'recusou' : 'cancelou', motivo);
  return { corpo: { ok: true, registrado: true } };
}
// Acerto só de um grupo (a viagem, por exemplo): fecha tudo o que está em aberto entre os dois
// dentro dele, nos dois sentidos, e não mexe nos outros gastos nem no crédito.
function compQuitarGrupo(e, parceiroId, grupoId) {
  for (const ev of e.eventos) {
    if (ev.parceiroId !== parceiroId || ev.tipo !== 'gasto' || ev.status !== 'pendente' || ev.grupoId !== grupoId) continue;
    ev.restanteOutro = 0; ev.restanteMinha = 0; ev.status = 'pago';
  }
}
// Acerto de grupo que chegou do outro lado: se o valor bate com o que este lado tem em aberto no grupo, fecha o grupo;
// se não bate (os dois lados divergiram), baixa o valor nos gastos do grupo, do mais antigo para o mais novo.
function compReceberAcertoGrupo(e, parceiro, corpo, valor, pagadorAcerto) {
  const g = corpo.grupoNome ? e.grupos.find(x => x.nome === String(corpo.grupoNome).trim().slice(0, 60)) : null;
  if (!g) { compAlocarAcerto(e, parceiro.id, valor, pagadorAcerto); return null; }
  const saldo = compSaldoParceiro(e, parceiro.id, g.id);
  const esperado = pagadorAcerto === 'outro' ? saldo : -saldo;
  if (Math.abs(esperado - valor) <= 0.05) compQuitarGrupo(e, parceiro.id, g.id);
  else compAlocarAcerto(e, parceiro.id, valor, pagadorAcerto, g.id);
  return g;
}
function compAlocarAcerto(e, parceiroId, valor, pagadorAcerto, grupoId) {
  // pagadorAcerto 'outro': ele me pagou, baixa o que ele me devia.
  // 'eu': eu paguei, baixa o que eu devia.
  let restante = Math.round(valor * 100) / 100;
  const par = e.parceiros.find(p => p.id === parceiroId);
  const r2 = v => Math.round(v * 100) / 100;
  // Primeiro abate o crédito que já existia no sentido deste pagamento.
  if (par && !grupoId) {
    const c = +par.credito || 0;
    const usa = pagadorAcerto === 'eu' ? Math.min(Math.max(-c, 0), restante) : Math.min(Math.max(c, 0), restante);
    if (usa > 0) { par.credito = r2(c + (pagadorAcerto === 'eu' ? usa : -usa)); restante = r2(restante - usa); }
  }
  const alvos = e.eventos.filter(ev => ev.parceiroId === parceiroId && ev.tipo === 'gasto' && (!grupoId || ev.grupoId === grupoId)
    && ev.status === 'pendente' && ev.pagador === (pagadorAcerto === 'outro' ? 'eu' : 'outro'))
    .sort((a, b) => String(a.data).localeCompare(String(b.data)));
  for (const ev of alvos) {
    if (restante <= 0) break;
    const campo = pagadorAcerto === 'outro' ? 'restanteOutro' : 'restanteMinha';
    const devido = ev[campo] ?? (pagadorAcerto === 'outro' ? ev.parteOutro : ev.parteMinha);
    const baixa = Math.min(devido, restante);
    ev[campo] = Math.round((devido - baixa) * 100) / 100;
    restante = Math.round((restante - baixa) * 100) / 100;
    if (ev[campo] <= 0) ev.status = 'pago';
  }
  // O que passou do devido não some: vira crédito a favor de quem pagou.
  if (par && restante > 0) par.credito = r2((+par.credito || 0) + (pagadorAcerto === 'eu' ? restante : -restante));
  return restante;
}
const COMP_CORPO_MAX = 16384;
async function rotaCompartilhadoPeer(request, env, url) {
  if (!env.DB) return json({ ok: false, erro: 'banco D1 não vinculado' }, 500);
  // Rota pública: antes de tocar no banco, recusa o que é grande demais ou não é JSON.
  if (+request.headers.get('content-length') > COMP_CORPO_MAX)
    return json({ ok: false, erro: 'aviso grande demais' }, 413);
  const texto = await request.text();
  if (texto.length > COMP_CORPO_MAX) return json({ ok: false, erro: 'aviso grande demais' }, 413);
  let corpo = null;
  try { corpo = JSON.parse(texto || '{}'); } catch {}
  if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo))
    return json({ ok: false, erro: 'aviso em formato inválido' }, 400);
  const assinatura = request.headers.get('x-comp-assinatura') || '';
  const e = await compEstado(env.DB);
  // Pareamento: valida contra o convite de uso único ainda válido.
  if (corpo.tipo === 'pareamento-aceito') {
    const convite = e.convites.find(c => c.codigo === corpo.codigo && !c.usado
      && c.expiraEm > new Date().toISOString());
    if (!convite) return json({ ok: false, erro: 'código de pareamento inválido, usado ou vencido. Gere um novo.' }, 401);
    if (assinatura !== await compAssinar(convite.segredo, texto))
      return json({ ok: false, erro: 'assinatura inválida' }, 401);
    if (!/^https:\/\//.test(corpo.url || '')) return json({ ok: false, erro: 'endereço do parceiro inválido' }, 400);
    convite.usado = true;
    if (!e.parceiros.some(p => p.id === convite.parId)) {
      e.parceiros.push({ id: convite.parId, nome: String(corpo.nome || 'Parceiro').slice(0, 60),
        url: String(corpo.url).replace(/\/$/, ''), segredo: convite.segredo, ativo: true,
        criadoEm: new Date().toISOString() });
    }
    await compSalvar(env.DB, e);
    return json({ ok: true, pareado: true });
  }
  if (corpo.tipo === 'pareamento-conferir') {
    const existente = e.parceiros.find(p => p.id === corpo.parId);
    if (existente && !existente.ativo)
      return json({ ok: false, erro: 'pareamento desfeito neste app' }, 401);
    const convite = e.convites.find(c => c.parId === corpo.parId && !c.revogado
      && (c.usado || c.expiraEm > new Date().toISOString()));
    const segredo = existente?.segredo || convite?.segredo;
    if (!segredo)
      return json({ ok: false, erro: 'pareamento não encontrado neste app' }, 401);
    if (assinatura !== await compAssinar(segredo, texto))
      return json({ ok: false, erro: 'assinatura inválida' }, 401);
    if (!/^https:\/\//.test(corpo.url || ''))
      return json({ ok: false, erro: 'endereço do parceiro inválido' }, 400);
    if (existente) {
      if (corpo.nome) existente.nome = String(corpo.nome).slice(0, 60);
      existente.url = String(corpo.url).replace(/\/$/, '');
      await compSalvar(env.DB, e);
      return json({ ok: true, registrado: true, jaExistia: true });
    }
    e.parceiros.push({ id: corpo.parId,
      nome: String(corpo.nome || 'Parceiro').slice(0, 60),
      url: String(corpo.url).replace(/\/$/, ''), segredo, ativo: true,
      criadoEm: new Date().toISOString() });
    if (convite) convite.usado = true;
    await compSalvar(env.DB, e);
    return json({ ok: true, registrado: true, reparado: true });
  }
  const parceiro = e.parceiros.find(p => p.id === corpo.parId && p.ativo);
  if (!parceiro) return json({ ok: false, erro: 'pareamento não encontrado ou desfeito' }, 401);
  if (assinatura !== await compAssinar(parceiro.segredo, texto))
    return json({ ok: false, erro: 'assinatura inválida' }, 401);
  // Pergunta do outro app: o que esta versão sabe receber.
  if (corpo.tipo === 'recursos') return json({ ok: true, recursos: ['pagou-outro', 'ajuste', 'acerto-pago', 'grupo', 'foto', 'acerto-grupo'] });
  if (['gasto-ajuste-pedido', 'gasto-ajuste-resposta', 'gasto-recusado', 'gasto-cancelado'].includes(corpo.tipo)) {
    const { r } = await compMudar(env.DB, est => compReceberAjuste(est, parceiro.id, corpo));
    return json(r.corpo, r.status || 200);
  }
  // Foto do perfil da outra pessoa (ou a retirada dela).
  if (corpo.tipo === 'foto-perfil') {
    const foto = String(corpo.foto || '');
    if (foto && (foto.length > COMP_FOTO_MAX || !COMP_FOTO.test(foto))) return json({ ok: false, erro: 'foto inválida' }, 400);
    if (foto) parceiro.foto = foto; else delete parceiro.foto;
    await compSalvar(env.DB, e);
    return json({ ok: true, registrado: true });
  }
  // Grupo criado do outro lado: aparece aqui antes do primeiro gasto.
  if (corpo.tipo === 'grupo-criado') {
    if (!String(corpo.grupoNome || '').trim()) return json({ ok: false, erro: 'grupo sem nome' }, 400);
    compGrupoRecebido(e, parceiro, corpo);
    await compSalvar(env.DB, e);
    return json({ ok: true, registrado: true });
  }
  // v2 diz quem pagou. 'destinatario' = quem recebe o aviso pagou e o
  // remetente deve a parte dele. Versão antiga recusa o tipo e o aviso
  // fica na fila, sem gravar saldo invertido.
  if (corpo.tipo === 'gasto-dividido' || corpo.tipo === 'gasto-dividido-v2') {
    const euPaguei = corpo.tipo === 'gasto-dividido-v2' && corpo.pagou === 'destinatario';
    if (e.eventos.some(ev => ev.id === corpo.eventoId))
      return json({ ok: true, repetido: true });
    // A assinatura prova quem mandou, não que a conta faz sentido: valor
    // negativo ou parte maior que o total inverteria o saldo deste lado.
    const [vTotal, vMinha, vOutro] = [corpo.total, corpo.parteDestinatario, corpo.parteRemetente].map(Number);
    if (![vTotal, vMinha, vOutro].every(v => Number.isFinite(v) && v >= 0) || !(vTotal > 0) ||
        vMinha + vOutro > vTotal + 0.05)
      return json({ ok: false, erro: 'valores do gasto inválidos' }, 400);
    const grupoId = corpo.grupoNome ? compGrupoRecebido(e, parceiro, corpo).id : null;
    // Itens do cupom, do ponto de vista de quem recebe: 'r' é de quem mandou.
    const itensRecebidos = grupoId ? null : compItens(corpo.itens, { r: 'outro', d: 'eu', m: 'meio' });
    e.eventos.push({ id: String(corpo.eventoId), parceiroId: parceiro.id, grupoId,
      ...(itensRecebidos ? { itens: itensRecebidos } : {}),
      grupoNome: corpo.grupoNome || null, tipo: 'gasto',
      descricao: String(corpo.descricao || 'Gasto dividido').slice(0, 120),
      data: String(corpo.data || '').slice(0, 10), total: +corpo.total || 0,
      parteMinha: +corpo.parteDestinatario || 0, parteOutro: +corpo.parteRemetente || 0,
      restanteMinha: +corpo.parteDestinatario || 0, restanteOutro: +corpo.parteRemetente || 0,
      pagador: euPaguei ? 'eu' : 'outro', status: 'pendente', envio: 'recebido', criadoEm: new Date().toISOString() });
    await compSalvar(env.DB, e);
    return json({ ok: true, registrado: true });
  }
  if (corpo.tipo === 'acerto') {
    if (e.eventos.some(ev => ev.id === corpo.eventoId))
      return json({ ok: true, repetido: true });
    const valor = +corpo.valor;
    if (!Number.isFinite(valor) || !(valor > 0))
      return json({ ok: false, erro: 'valor do acerto inválido' }, 400);
    const gA = compReceberAcertoGrupo(e, parceiro, corpo, valor, 'eu');
    e.eventos.push({ id: String(corpo.eventoId), parceiroId: parceiro.id, tipo: 'acerto', ...(gA ? { grupoId: gA.id, grupoNome: gA.nome } : {}),
      descricao: 'Acerto pago para ' + parceiro.nome + (gA ? ' (só ' + gA.nome + ')' : ''), data: String(corpo.data || '').slice(0, 10),
      total: valor, parteMinha: valor, parteOutro: 0, pagador: 'eu',
      status: 'pago', envio: 'recebido', criadoEm: new Date().toISOString() });
    await compSalvar(env.DB, e);
    return json({ ok: true, registrado: true });
  }
  // "Já paguei" do outro lado: baixa aqui o que a pessoa me devia.
  if (corpo.tipo === 'acerto-pago') {
    if (e.eventos.some(ev => ev.id === corpo.eventoId))
      return json({ ok: true, repetido: true });
    const valor = +corpo.valor;
    if (!Number.isFinite(valor) || !(valor > 0))
      return json({ ok: false, erro: 'valor do acerto inválido' }, 400);
    const gP = compReceberAcertoGrupo(e, parceiro, corpo, valor, 'outro');
    e.eventos.push({ id: String(corpo.eventoId), parceiroId: parceiro.id, tipo: 'acerto', ...(gP ? { grupoId: gP.id, grupoNome: gP.nome } : {}),
      descricao: parceiro.nome + ' avisou que pagou' + (gP ? ' (só ' + gP.nome + ')' : ''), data: String(corpo.data || '').slice(0, 10),
      total: valor, parteMinha: 0, parteOutro: valor, pagador: 'outro',
      status: 'pago', envio: 'recebido', criadoEm: new Date().toISOString() });
    await compSalvar(env.DB, e);
    return json({ ok: true, registrado: true });
  }
  return json({ ok: false, erro: 'tipo de aviso não reconhecido' }, 400);
}
async function rotaCompartilhadoDono(request, env, url) {
  const e = await compEstado(env.DB);
  const corpo = request.method === 'POST' ? await request.json().catch(() => ({})) : {};
  if (url.pathname === '/api/compartilhado/estado' && request.method === 'GET') {
    // Foto ou grupo esperando o outro lado atualizar: pergunta (no máximo a cada 10 minutos) se ele já entende
    // o aviso, e manda na hora em vez de esperar as 6 horas.
    const agoraIso = new Date().toISOString();
    for (const p of e.parceiros) {
      if (!p.ativo || !p.segredo) continue;
      const gruposDele = e.grupos.filter(g => g.tentarDe > agoraIso && g.parceiroIds.includes(p.id));
      if (!(p.fotoTentarDe > agoraIso) && !gruposDele.length) continue;
      if (p.sondadoEm && Date.now() - Date.parse(p.sondadoEm) < 600000) continue;
      p.sondadoEm = agoraIso;
      const rr = await compPostar(p.url, p.segredo, { tipo: 'recursos', parId: p.id }).catch(() => ({ ok: false }));
      if (!rr.ok) continue;
      p.recursos = (rr.data.recursos || []).filter(x => typeof x === 'string').slice(0, 20);
      if (p.recursos.includes('foto')) p.fotoTentarDe = null;
      if (p.recursos.includes('grupo')) for (const g of gruposDele) g.tentarDe = null;
    }
    // Grupo criado aqui antes de existir o aviso de criação, e ainda sem gasto: avisa agora, uma vez.
    for (const g of e.grupos)
      if (g.criadoEm && !g.avisadoEm && !(g.tentarDe > new Date().toISOString()) && !e.eventos.some(ev => ev.grupoId === g.id)) compAvisarGrupo(e, g);
    compAvisarFoto(e);
    await compProcessarFila(env, e, false);
    await compSalvar(env.DB, e);
    return json(compResumo(e));
  }
  if (url.pathname === '/api/compartilhado/convite' && request.method === 'POST') {
    const nome = String(corpo.nome || '').trim().slice(0, 60);
    if (!nome) return json({ ok: false, erro: 'diga seu nome para a outra pessoa saber quem está pareando' }, 400);
    const convite = { codigo: compId('conv'), parId: compId('par'), segredo: compSegredo(),
      nome, usado: false, expiraEm: new Date(Date.now() + 24 * 3600000).toISOString() };
    e.convites = e.convites.filter(c => !c.usado && c.expiraEm > new Date().toISOString());
    e.convites.push(convite);
    await compSalvar(env.DB, e);
    const codigo = compB64(JSON.stringify({ v: 1, url: url.origin, nome,
      codigo: convite.codigo, parId: convite.parId, segredo: convite.segredo }));
    return json({ ok: true, codigo, link: url.origin + '/?parear=' + codigo,
      expiraEm: convite.expiraEm,
      instrucao: 'Mande este código para a outra pessoa colar em Dividir, Pessoas. Vale por 24 horas e uma vez só.' });
  }
  if (url.pathname === '/api/compartilhado/aceitar' && request.method === 'POST') {
    const nome = String(corpo.nome || '').trim().slice(0, 60);
    if (!nome) return json({ ok: false, erro: 'diga seu nome para a outra pessoa saber quem pareou' }, 400);
    let dadosCodigo;
    let codigoLimpo = String(corpo.codigo || '').replace(/\s+/g, '');
    const linkParear = codigoLimpo.match(/[?&]parear=([^&]+)/);
    if (linkParear) {
      try { codigoLimpo = decodeURIComponent(linkParear[1]); }
      catch { codigoLimpo = linkParear[1]; }
    }
    try { dadosCodigo = JSON.parse(compDesB64(codigoLimpo)); }
    catch { return json({ ok: false, erro: 'código não reconhecido. Cole o código inteiro que a outra pessoa mandou.' }, 400); }
    if (!dadosCodigo.url || !dadosCodigo.codigo || !dadosCodigo.segredo || !/^https:\/\//.test(dadosCodigo.url))
      return json({ ok: false, erro: 'código incompleto. Peça um código novo.' }, 400);
    if (e.parceiros.some(p => p.id === dadosCodigo.parId && p.ativo)) {
      const rConf = await compPostar(dadosCodigo.url, dadosCodigo.segredo,
        { tipo: 'pareamento-conferir', parId: dadosCodigo.parId, nome, url: url.origin });
      if (!rConf.ok) return json({ ok: false, erro: rConf.erro }, 502);
      return json({ ok: true, jaPareado: true, reparado: Boolean(rConf.data.reparado),
        nome: dadosCodigo.nome });
    }
    const rAceito = await compPostar(dadosCodigo.url, dadosCodigo.segredo,
      { tipo: 'pareamento-aceito', codigo: dadosCodigo.codigo, nome, url: url.origin });
    if (!rAceito.ok) return json({ ok: false, erro: rAceito.erro }, 502);
    // Mesmo app pareado de novo com código novo: o registro antigo sai de
    // cena para não aparecer a mesma pessoa duas vezes.
    const urlNova = String(dadosCodigo.url).replace(/\/$/, '');
    for (const antigo of e.parceiros) if (antigo.ativo && antigo.url === urlNova && antigo.id !== dadosCodigo.parId) {
      antigo.ativo = false; antigo.segredo = '';
      e.fila = e.fila.filter(f => f.parceiroId !== antigo.id);
    }
    e.parceiros.push({ id: dadosCodigo.parId, nome: String(dadosCodigo.nome || 'Parceiro').slice(0, 60),
      url: String(dadosCodigo.url).replace(/\/$/, ''), segredo: dadosCodigo.segredo,
      ativo: true, criadoEm: new Date().toISOString() });
    await compSalvar(env.DB, e);
    return json({ ok: true, pareado: true, nome: dadosCodigo.nome });
  }
  if (url.pathname === '/api/compartilhado/conferir' && request.method === 'POST') {
    const meuNomeConf = String(corpo.nome || '').trim().slice(0, 60);
    const alvos = e.parceiros.filter(p => p.ativo && p.segredo &&
      (!corpo.parceiroId || p.id === corpo.parceiroId));
    const resultados = [];
    for (const parceiro of alvos) {
      const r = await compPostar(parceiro.url, parceiro.segredo,
        { tipo: 'pareamento-conferir', parId: parceiro.id, nome: meuNomeConf, url: url.origin });
      resultados.push(r.ok
        ? { nome: parceiro.nome, ok: true, reparado: Boolean(r.data.reparado), endereco: r.host }
        : { nome: parceiro.nome, ok: false, erro: r.erro, endereco: r.host,
            bloqueadoAccess: Boolean(r.bloqueadoAccess) });
    }
    return json({ ok: true, resultados, resumo: compResumo(e) });
  }
  if (url.pathname === '/api/compartilhado/foto' && request.method === 'POST') {
    const foto = String(corpo.foto || '');
    if (foto && (foto.length > COMP_FOTO_MAX || !COMP_FOTO.test(foto))) return json({ ok: false, erro: 'foto inválida ou grande demais' }, 400);
    // 'origem' identifica a foto inteira que está no app; a miniatura pode sair diferente em cada aparelho.
    const origem = String(corpo.origem || compFotoMarca(foto)).slice(0, 40);
    if (e.minhaFotoOrigem !== origem || typeof e.minhaFoto !== 'string') { e.minhaFoto = foto; e.minhaFotoOrigem = origem; }
    compAvisarFoto(e);
    await compProcessarFila(env, e, true);
    await compSalvar(env.DB, e);
    return json({ ok: true, fotoMinha: e.minhaFotoOrigem });
  }
  if (url.pathname === '/api/compartilhado/grupo' && request.method === 'POST' && corpo.grupoId) {
    // Incluir no grupo alguém já pareado (o nome daqui pode ser diferente do que veio no aviso).
    const grupo = e.grupos.find(g => g.id === corpo.grupoId);
    const p = e.parceiros.find(x => x.id === corpo.incluirId && x.ativo);
    if (!grupo || !p) return json({ ok: false, erro: 'grupo ou pessoa não encontrada' }, 404);
    if (!grupo.parceiroIds.includes(p.id)) grupo.parceiroIds.push(p.id);
    if (corpo.noLugarDe) grupo.outros = (grupo.outros || []).filter(n => n !== corpo.noLugarDe);
    compAvisarGrupo(e, grupo);
    await compProcessarFila(env, e, true);
    await compSalvar(env.DB, e);
    return json({ ok: true, resumo: compResumo(e) });
  }
  if (url.pathname === '/api/compartilhado/grupo' && request.method === 'POST') {
    const nome = String(corpo.nome || '').trim().slice(0, 60);
    const ids = (corpo.parceiroIds || []).filter(id => e.parceiros.some(p => p.id === id && p.ativo));
    if (!nome || !ids.length)
      return json({ ok: false, erro: 'dê um nome ao grupo e escolha pelo menos uma pessoa pareada' }, 400);
    const grupo = { id: compId('grupo'), nome, teto: Math.max(0, +corpo.teto || 0),
      parceiroIds: ids, criadoEm: new Date().toISOString() };
    e.grupos.push(grupo);
    compAvisarGrupo(e, grupo);
    await compProcessarFila(env, e, true);
    await compSalvar(env.DB, e);
    return json({ ok: true, grupo: { id: grupo.id, nome, teto: grupo.teto, parceiroIds: ids } });
  }
  if (url.pathname === '/api/compartilhado/recursos' && request.method === 'POST') {
    const parceiro = e.parceiros.find(p => p.id === corpo.parceiroId && p.ativo && p.segredo);
    if (!parceiro) return json({ ok: false, erro: 'pessoa pareada não encontrada' }, 404);
    const rr = await compPostar(parceiro.url, parceiro.segredo, { tipo: 'recursos', parId: parceiro.id });
    const recursos = rr.ok ? (rr.data.recursos || []) : [];
    if (rr.ok && JSON.stringify(parceiro.recursos || []) !== JSON.stringify(recursos)) {
      parceiro.recursos = recursos.filter(x => typeof x === 'string').slice(0, 20);
      await compSalvar(env.DB, e);
    }
    return json({ ok: true, nome: parceiro.nome, pagouOutro: recursos.includes('pagou-outro'),
      ajuste: recursos.includes('ajuste'),
      alcancou: rr.ok || /não reconhecido/.test(rr.erro || ''), erro: rr.ok ? null : rr.erro });
  }
  if (url.pathname === '/api/compartilhado/dividir' && request.method === 'POST') {
    const total = Math.round(Math.abs(+corpo.total || 0) * 100) / 100;
    if (!(total > 0)) return json({ ok: false, erro: 'valor do gasto inválido' }, 400);
    // pagou 'outro': a outra pessoa pagou e parteMinha é o que eu devo.
    const outroPagou = corpo.pagou === 'outro';
    if (outroPagou && corpo.grupoId)
      return json({ ok: false, erro: 'quando a outra pessoa pagou, escolha só uma pessoa, sem grupo' }, 400);
    const chave = corpo.chave ? String(corpo.chave).slice(0, 80) : null;
    if (chave && e.eventos.some(ev => ev.chave === chave))
      return json({ ok: true, repetido: true, resumo: compResumo(e) });
    let alvos = [], grupo = null;
    if (corpo.grupoId) {
      grupo = e.grupos.find(g => g.id === corpo.grupoId);
      if (!grupo) return json({ ok: false, erro: 'grupo não encontrado' }, 404);
      const mg = compMembrosGrupo(e, grupo);
      grupo.parceiroIds = mg.ids;
      alvos = grupo.parceiroIds.map(id => e.parceiros.find(p => p.id === id && p.ativo)).filter(Boolean);
      // Grupo incompleto deste lado repartiria por menos gente: não divide até parear com todos.
      if (mg.faltam)
        return json({ ok: false, grupoIncompleto: true, erro: 'O grupo ' + grupo.nome + ' tem ' + grupo.pessoas +
          ' pessoas e falta você parear com ' + (mg.faltamNomes.length === mg.faltam ? mg.faltamNomes.join(', ') : mg.faltam + ' delas') +
          '. Pareie em Dividir, Pessoas e grupos, e inclua no grupo. Nada foi lançado.' }, 409);
    } else {
      const p = e.parceiros.find(x => x.id === corpo.parceiroId && x.ativo);
      if (p) alvos = [p];
    }
    if (!alvos.length) return json({ ok: false, erro: 'pareie com a pessoa antes, em Dividir, Pessoas' }, 400);
    const pessoas = alvos.length + 1;
    const parteIgual = Math.round(total / pessoas * 100) / 100;
    // No grupo, o centavo que sobra do arredondamento fica com quem pagou.
    const parteMinha = corpo.parteMinha != null && !grupo
      ? Math.round(+corpo.parteMinha * 100) / 100
      : grupo && !outroPagou ? Math.round((total - parteIgual * alvos.length) * 100) / 100 : parteIgual;
    const criados = [];
    const itens = grupo ? null : compItens(corpo.itens, { eu: 'eu', outro: 'outro', meio: 'meio' });
    const gastoId = compId('rateio');
    for (const parceiro of alvos) {
      const parteOutro = grupo ? parteIgual
        : Math.round((total - parteMinha) * 100) / 100;
      if (outroPagou ? !(parteMinha > 0 && parteOutro >= 0) : !(parteOutro > 0 && parteMinha >= 0))
        return json({ ok: false, erro: outroPagou ? 'a sua parte precisa ser maior que zero e não passar do total'
          : 'a parte da outra pessoa precisa ser maior que zero e não passar do total' }, 400);
      const ev = { id: compId('gasto'), gastoId, parceiroId: parceiro.id,
        grupoId: grupo?.id || null, grupoNome: grupo?.nome || null, tipo: 'gasto',
        descricao: String(corpo.descricao || 'Gasto dividido').slice(0, 120),
        data: String(corpo.data || new Date().toISOString().slice(0, 10)).slice(0, 10),
        total, parteMinha, parteOutro, restanteMinha: parteMinha, restanteOutro: parteOutro,
        pagador: outroPagou ? 'outro' : 'eu', status: 'pendente', envio: 'pendente',
        ...(itens ? { itens } : {}),
        chave, criadoEm: new Date().toISOString() };
      e.eventos.push(ev); criados.push(ev.id);
      compEnfileirar(e, parceiro.id, { tipo: outroPagou ? 'gasto-dividido-v2' : 'gasto-dividido',
        pagou: outroPagou ? 'destinatario' : 'remetente', parId: parceiro.id,
        eventoId: ev.id, descricao: ev.descricao, data: ev.data, total,
        parteRemetente: parteMinha, parteDestinatario: parteOutro,
        ...(itens ? { itens: itens.map(it => ({ n: it.n, v: it.v, q: { eu: 'r', outro: 'd', meio: 'm' }[it.q] })) } : {}),
        grupoNome: grupo?.nome || null, grupoTeto: grupo?.teto || 0,
        ...(grupo ? { grupoPessoas: alvos.length + 1, grupoOutros: alvos.filter(a => a.id !== parceiro.id).map(a => a.nome) } : {}) });
    }
    await compProcessarFila(env, e, true);
    await compSalvar(env.DB, e);
    return json({ ok: true, eventos: criados, resumo: compResumo(e) });
  }
  if (url.pathname === '/api/compartilhado/ajuste' && request.method === 'POST') {
    const alvo = e.eventos.find(x => x.id === corpo.eventoId && x.tipo === 'gasto');
    if (!alvo) return json({ ok: false, erro: 'gasto não encontrado' }, 404);
    const parceiro = e.parceiros.find(p => p.id === alvo.parceiroId && p.ativo && p.segredo);
    if (!parceiro) return json({ ok: false, erro: 'o pareamento com essa pessoa foi desfeito; não há para quem avisar' }, 400);
    // A outra ponta precisa entender o aviso, senão um lado muda e o outro não.
    let recursos = parceiro.recursos || [];
    if (!recursos.includes('ajuste')) {
      const rr = await compPostar(parceiro.url, parceiro.segredo, { tipo: 'recursos', parId: parceiro.id });
      if (!rr.ok && !/não reconhecido/.test(rr.erro || ''))
        return json({ ok: false, erro: 'Não consegui falar com o app de ' + parceiro.nome + ' agora: ' + rr.erro +
          '. Nada foi mudado; tente de novo.' }, 502);
      recursos = rr.ok ? (rr.data.recursos || []).filter(x => typeof x === 'string').slice(0, 20) : [];
      if (!recursos.includes('ajuste'))
        return json({ ok: false, semRecurso: true, erro: 'O app de ' + parceiro.nome + ' ainda não sabe receber pedido de ajuste, ' +
          'recusa ou cancelamento. Peça para abrir o app, ir em Ajustes e tocar em Atualizar agora. Nada foi mudado.' }, 409);
    }
    const { e: novo, r } = await compMudar(env.DB, est => {
      const p = est.parceiros.find(x => x.id === parceiro.id);
      if (p && JSON.stringify(p.recursos || []) !== JSON.stringify(recursos)) p.recursos = recursos;
      const feito = compAjustar(est, corpo);
      if (feito.aviso) compEnfileirar(est, parceiro.id, feito.aviso, feito.sufixo);
      return feito;
    });
    if (r.erro) return json({ ok: false, erro: r.erro }, r.status || 400);
    if (!r.repetido) { await compProcessarFila(env, novo, true); await compSalvar(env.DB, novo); }
    return json({ ok: true, repetido: Boolean(r.repetido), resumo: compResumo(novo) });
  }
  if ((url.pathname === '/api/compartilhado/acerto' || url.pathname === '/api/compartilhado/acerto-pix')
      && request.method === 'POST') {
    const parceiro = e.parceiros.find(p => p.id === corpo.parceiroId && p.ativo);
    let valor = Math.round(Math.abs(+corpo.valor || 0) * 100) / 100;
    const pagadorAcerto = url.pathname.endsWith('acerto-pix') ? 'outro' : 'eu';
    // Acerto só de um grupo: o valor é o que está em aberto entre os dois dentro dele.
    const grupoAcerto = corpo.grupoId ? e.grupos.find(g => g.id === corpo.grupoId) : null;
    if (corpo.grupoId && (!grupoAcerto || !parceiro)) return json({ ok: false, erro: 'grupo ou pessoa não encontrada' }, 404);
    if (grupoAcerto) {
      const sg = compSaldoParceiro(e, parceiro.id, grupoAcerto.id);
      if (!(pagadorAcerto === 'outro' ? sg > 0 : sg < 0))
        return json({ ok: false, erro: sg === 0 ? 'não há nada em aberto com ' + parceiro.nome + ' no grupo ' + grupoAcerto.nome
          : pagadorAcerto === 'eu' ? 'no grupo ' + grupoAcerto.nome + ' é ' + parceiro.nome + ' quem deve a você' : 'no grupo ' + grupoAcerto.nome + ' é você quem deve a ' + parceiro.nome }, 400);
      // Os dois lados precisam fechar o mesmo grupo: app antigo do outro lado baixaria os gastos mais antigos, de fora do grupo.
      let rec = parceiro.recursos || [];
      if (!rec.includes('acerto-grupo')) {
        const rr = await compPostar(parceiro.url, parceiro.segredo, { tipo: 'recursos', parId: parceiro.id }).catch(() => ({ ok: false }));
        if (rr.ok) { rec = (rr.data.recursos || []).filter(x => typeof x === 'string').slice(0, 20); parceiro.recursos = rec; }
      }
      if (!rec.includes('acerto-grupo')) {
        await compSalvar(env.DB, e);
        return json({ ok: false, erro: 'Para acertar só o grupo, o app de ' + parceiro.nome + ' precisa estar atualizado (e no ar). Nada foi registrado.' }, 409);
      }
      valor = Math.abs(sg);
    }
    if (!parceiro || !(valor > 0)) return json({ ok: false, erro: 'parceiro ou valor inválido' }, 400);
    if (corpo.origemMovId && e.eventos.some(ev => ev.origemMovId === corpo.origemMovId))
      return json({ ok: true, repetido: true, resumo: compResumo(e) });
    if (grupoAcerto) compQuitarGrupo(e, parceiro.id, grupoAcerto.id); else compAlocarAcerto(e, parceiro.id, valor, pagadorAcerto);
    const gExtra = grupoAcerto ? { grupoNome: grupoAcerto.nome } : {};
    const ev = { id: compId('acerto'), parceiroId: parceiro.id, tipo: 'acerto', ...(grupoAcerto ? { grupoId: grupoAcerto.id, grupoNome: grupoAcerto.nome } : {}),
      descricao: (pagadorAcerto === 'outro' ? 'Acerto recebido de ' + parceiro.nome : 'Acerto pago para ' + parceiro.nome) + (grupoAcerto ? ' (só ' + grupoAcerto.nome + ')' : ''),
      data: String(corpo.data || new Date().toISOString().slice(0, 10)).slice(0, 10),
      total: valor, parteMinha: pagadorAcerto === 'eu' ? valor : 0,
      parteOutro: pagadorAcerto === 'outro' ? valor : 0, pagador: pagadorAcerto,
      status: 'pago', envio: pagadorAcerto === 'outro' ? 'pendente' : 'local',
      origemMovId: corpo.origemMovId || null, criadoEm: new Date().toISOString() };
    e.eventos.push(ev);
    if (pagadorAcerto === 'outro') {
      compEnfileirar(e, parceiro.id, { tipo: 'acerto', parId: parceiro.id,
        eventoId: ev.id, valor, data: ev.data, ...gExtra });
      await compProcessarFila(env, e, true);
    } else {
      // "Já paguei" também avisa o outro lado, se o app de lá entende o aviso;
      // em app antigo fica só aqui, como antes, e a outra pessoa toca em Recebi.
      let recursos = parceiro.recursos || [];
      if (!recursos.includes('acerto-pago')) {
        const rr = await compPostar(parceiro.url, parceiro.segredo, { tipo: 'recursos', parId: parceiro.id });
        if (rr.ok) { recursos = (rr.data.recursos || []).filter(x => typeof x === 'string').slice(0, 20); parceiro.recursos = recursos; }
      }
      if (recursos.includes('acerto-pago')) {
        ev.envio = 'pendente';
        compEnfileirar(e, parceiro.id, { tipo: 'acerto-pago', parId: parceiro.id,
          eventoId: ev.id, valor, data: ev.data, ...gExtra });
        await compProcessarFila(env, e, true);
      }
    }
    await compSalvar(env.DB, e);
    return json({ ok: true, resumo: compResumo(e) });
  }
  if (url.pathname === '/api/compartilhado/liberar-access' && request.method === 'POST') {
    const reg = await garantirLiberacoesAccess(env, url.host, true);
    return json({ ok: true, access: reg, configurado: atualizacaoConfigurada(env) });
  }
  if (url.pathname === '/api/compartilhado/reenviar' && request.method === 'POST') {
    for (const f of e.fila) f.proximaTentativa = null;
    await compProcessarFila(env, e, true);
    await compSalvar(env.DB, e);
    return json({ ok: true, resumo: compResumo(e) });
  }
  if (url.pathname === '/api/compartilhado/desparear' && request.method === 'POST') {
    const parceiro = e.parceiros.find(p => p.id === corpo.parceiroId);
    if (!parceiro) return json({ ok: false, erro: 'parceiro não encontrado' }, 404);
    parceiro.ativo = false; parceiro.segredo = '';
    for (const c of e.convites) if (c.parId === parceiro.id) {
      c.revogado = true; c.segredo = ''; c.usado = true;
    }
    e.fila = e.fila.filter(f => f.parceiroId !== parceiro.id);
    await compSalvar(env.DB, e);
    return json({ ok: true, resumo: compResumo(e),
      aviso: 'Pareamento desfeito. O histórico continua aqui, mas nenhum aviso novo atravessa.' });
  }
  return json({ ok: false, erro: 'rota compartilhada não encontrada' }, 404);
}

/* ---------- prova do Cloudflare Access ----------
   O cabeçalho de e-mail sozinho pode ser forjado se o Access estiver
   desligado. No primeiro acesso com token válido do Access e o e-mail do
   dono, o servidor guarda no D1 a equipe (nome.cloudflareaccess.com) que
   assinou e passa a exigir o token dela. Nada para configurar. As variáveis
   ACCESS_DOMINIO e ACCESS_AUD, se existirem, mandam (é a saída para quem
   trocar de equipe no Cloudflare). */
let cacheCerts = null;
async function chavesAccess(dominio, forcar) {
  if (!forcar && cacheCerts?.dominio === dominio && Date.now() - cacheCerts.quando < 3600000) return cacheCerts.keys;
  const res = await fetch('https://' + dominio + '/cdn-cgi/access/certs');
  const dados = await res.json();
  cacheCerts = { dominio, keys: dados.keys || [], quando: Date.now() };
  return cacheCerts.keys;
}
function lerToken(request) {
  const partes = (request.headers.get('cf-access-jwt-assertion') || '').split('.');
  if (partes.length !== 3) return null;
  const bytes = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  try {
    const [cab, corpo] = partes.slice(0, 2).map(p => JSON.parse(new TextDecoder().decode(bytes(p))));
    return { cab, corpo, assinado: partes[0] + '.' + partes[1], assinatura: bytes(partes[2]) };
  } catch { return null; }
}
async function emailDoAccess(token, dominio, auds) {
  if (!token) return '';
  const { cab, corpo } = token;
  if (cab.alg !== 'RS256' || corpo.iss !== 'https://' + dominio || !(corpo.exp * 1000 > Date.now())) return '';
  if (auds && ![].concat(corpo.aud || []).some(a => auds.includes(a))) return '';
  try {
    let jwk = (await chavesAccess(dominio)).find(k => k.kid === cab.kid);
    if (!jwk) jwk = (await chavesAccess(dominio, true)).find(k => k.kid === cab.kid);
    if (!jwk) return '';
    const chave = await crypto.subtle.importKey('jwk', jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', chave, token.assinatura,
      new TextEncoder().encode(token.assinado));
    return ok ? String(corpo.email || '') : '';
  } catch { return ''; }
}
const equipeGuardada = new WeakMap();
async function conferirAcesso(request, env) {
  const cabecalho = request.headers.get('cf-access-authenticated-user-email') || '';
  const token = lerToken(request);
  if (env.ACCESS_DOMINIO && env.ACCESS_AUD) {
    const dominio = String(env.ACCESS_DOMINIO).replace(/^https:\/\//, '').replace(/\/.*$/, '');
    const auds = String(env.ACCESS_AUD).split(',').map(s => s.trim()).filter(Boolean);
    return { email: await emailDoAccess(token, dominio, auds), protegido: true };
  }
  if (!env.DB) return { email: cabecalho, protegido: false };
  let dominio = equipeGuardada.get(env.DB);
  if (!dominio) {
    // Erro de leitura que não seja tabela ausente não pode abrir a porta.
    await env.DB.prepare('CREATE TABLE IF NOT EXISTS protecao (id INTEGER PRIMARY KEY, dominio TEXT)').run();
    dominio = (await env.DB.prepare('SELECT dominio FROM protecao WHERE id = 1').first())?.dominio;
    if (dominio) equipeGuardada.set(env.DB, dominio);
  }
  if (dominio) return { email: await emailDoAccess(token, dominio), protegido: true };
  const emissor = String(token?.corpo?.iss || '').match(/^https:\/\/([a-z0-9-]+\.cloudflareaccess\.com)$/)?.[1];
  if (emissor) {
    const email = await emailDoAccess(token, emissor);
    if (email && email.toLowerCase() === String(env.EMAIL_PERMITIDO || '').toLowerCase()) {
      await env.DB.prepare('INSERT OR IGNORE INTO protecao (id, dominio) VALUES (1, ?)').bind(emissor).run();
      equipeGuardada.set(env.DB, emissor);
      return { email, protegido: true };
    }
  }
  return { email: cabecalho, protegido: false };
}

/* ---------- Tela servida direto da release ----------
   A tela (index.html, sw.js, manifest, ícones) vem da release oficial do
   repositório público, sem deploy e sem token. O servidor (este arquivo)
   continua sendo o instalado: mudança nele ainda pede uma publicação.
   versao.json da main diz qual tag servir e o servidor mínimo que a tela
   dessa tag pede (servidor_minimo). Se o GitHub falhar, o arquivo não
   conferir ou a tela pedir um servidor mais novo, vale a tela instalada
   (env.ASSETS), igual à de antes. O dono pode travar a tela numa versão. */
const TELA_ARQUIVOS = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/sw.js': ['sw.js', 'application/javascript'],
  '/manifest.webmanifest': ['manifest.webmanifest', 'application/manifest+json'],
  '/icons/icon-192.png': ['icons/icon-192.png', 'image/png'],
  '/icons/icon-512.png': ['icons/icon-512.png', 'image/png'],
  '/icons/apple-touch-icon.png': ['icons/apple-touch-icon.png', 'image/png']
};
// O _headers não vale para resposta montada aqui, então repete os mesmos.
const TELA_CABECALHOS = {
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()'
};
const TAG_VALIDA = /^v\d+\.\d+\.\d+$/;
let cacheVersaoOficial = null;
async function versaoOficial() {
  if (cacheVersaoOficial && Date.now() - cacheVersaoOficial.quando < 5 * 60 * 1000) {
    return cacheVersaoOficial.dados;
  }
  const res = await fetch('https://raw.githubusercontent.com/' + REPO_OFICIAL + '/main/versao.json',
    { headers: { 'User-Agent': 'financeiro-pessoal' }, cf: { cacheTtl: 300 } });
  if (!res.ok) throw new Error('versao.json HTTP ' + res.status);
  const d = await res.json();
  if (!TAG_VALIDA.test(d.tag || '')) throw new Error('versao.json sem tag válida');
  const dados = { tag: d.tag, versao: d.tag.slice(1),
    servidorMinimo: String(d.servidor_minimo || d.tag.slice(1)) };
  cacheVersaoOficial = { dados, quando: Date.now() };
  return dados;
}
async function telaFixada(env) {
  if (!env.DB) return null;
  const linha = await env.DB.prepare(
    "SELECT valor FROM config_tela WHERE chave = 'fixar'").first().catch(() => null);
  return linha && TAG_VALIDA.test(linha.valor) ? linha.valor : null;
}
// Qual tela esta cópia mostra agora e por quê.
async function telaAlvo(env) {
  const fixada = await telaFixada(env);
  let oficial = null;
  try { oficial = await versaoOficial(); } catch {}
  if (fixada) return { tag: fixada, fixada: true, oficial };
  if (!oficial) return { tag: null, motivo: 'sem-github', oficial };
  if (compararVersoes(VERSAO_ATUAL, oficial.servidorMinimo) < 0) {
    return { tag: null, motivo: 'precisa-servidor', oficial };
  }
  return { tag: oficial.tag, oficial };
}
async function servirTela(request, env, url) {
  const arq = TELA_ARQUIVOS[url.pathname];
  if (!arq || request.method !== 'GET') return env.ASSETS.fetch(request);
  try {
    const alvo = await telaAlvo(env);
    if (!alvo.tag) return env.ASSETS.fetch(request);
    // Endereço de tag não muda: cache longo no Cloudflare, poucas idas ao GitHub.
    const res = await fetch('https://raw.githubusercontent.com/' + REPO_OFICIAL + '/' +
      alvo.tag + '/' + arq[0], { headers: { 'User-Agent': 'financeiro-pessoal' },
      cf: { cacheTtl: 86400, cacheEverything: true } });
    if (!res.ok) return env.ASSETS.fetch(request);
    const corpo = await res.arrayBuffer();
    if (arq[0] === 'index.html') {
      const v = (new TextDecoder().decode(corpo).match(/VERSAO_APP\s*=\s*'([^']+)'/) || [])[1];
      if ('v' + v !== alvo.tag) return env.ASSETS.fetch(request); // arquivo não confere
    }
    const h = new Headers(TELA_CABECALHOS);
    h.set('Content-Type', arq[1]);
    h.set('Cache-Control', 'no-cache');
    h.set('X-Financeiro-Tela', alvo.tag);
    return new Response(corpo, { status: 200, headers: h });
  } catch {
    return env.ASSETS.fetch(request); // GitHub fora: tela instalada
  }
}
async function fixarTela(env, tag) {
  if (!env.DB) throw new Error('banco D1 não vinculado ao projeto');
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS config_tela (chave TEXT PRIMARY KEY, valor TEXT)').run();
  if (!tag) {
    await env.DB.prepare("DELETE FROM config_tela WHERE chave = 'fixar'").run();
    return { ok: true, fixada: null };
  }
  if (!TAG_VALIDA.test(tag)) throw new Error('versão inválida');
  // A tela fixada também precisa existir e conferir na tag oficial.
  const bytes = await baixarArquivoDaTag(tag, 'index.html');
  const v = (new TextDecoder().decode(bytes).match(/VERSAO_APP\s*=\s*'([^']+)'/) || [])[1];
  if ('v' + v !== tag) throw new Error('a versão ' + tag + ' não confere no repositório oficial');
  await env.DB.prepare("INSERT OR REPLACE INTO config_tela (chave, valor) VALUES ('fixar', ?)").bind(tag).run();
  return { ok: true, fixada: tag };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) {
      return servirTela(request, env, url);
    }
    if (url.pathname === '/api/muse/compartilhado/webhook' && request.method === 'POST') {
      try { return await rotaCompartilhadoPeer(request, env, url); }
      catch (e) { return json({ ok: false, erro: erroLegivel(e) }, 502); }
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
        return json({ ok: false, erro: erroLegivel(e) }, 502);
      }
    }
    const { email, protegido } = await conferirAcesso(request, env);
    if (!env.EMAIL_PERMITIDO || email.toLowerCase() !== String(env.EMAIL_PERMITIDO).toLowerCase()) {
      return json({ ok: false, erro: 'acesso restrito' }, 403);
    }
    try {
      if (url.pathname === '/api/atualizacao' && request.method === 'GET') {
        const infoVersao = await conferirAtualizacao(env, url.searchParams.get('forcar') === '1');
        infoVersao.access = await garantirLiberacoesAccess(env, url.host,
          url.searchParams.get('forcar') === '1').catch(() => null);
        return json(infoVersao);
      }
      if (url.pathname === '/api/atualizar' && request.method === 'POST') {
        return json(await atualizarApp(env));
      }
      if (url.pathname === '/api/tela/fixar' && request.method === 'POST') {
        const corpo = await request.json().catch(() => ({}));
        let tag = corpo.versao ? String(corpo.versao) : null;
        if (tag && !tag.startsWith('v')) tag = 'v' + tag;
        return json(await fixarTela(env, tag));
      }
      if (url.pathname === '/api/voltar' && request.method === 'POST') {
        const corpo = await request.json().catch(() => ({}));
        const versao = String(corpo.versao || '');
        return json(await atualizarApp(env, versao.startsWith('v') ? versao : 'v' + versao));
      }
    } catch (e) {
      return json({ ok: false, erro: erroLegivel(e) }, 502);
    }
    if (!env.DB) return json({ ok: false, erro: 'banco D1 não vinculado ao projeto' }, 500);
    try {
      await garantirTabelas(env.DB);
      if (url.pathname.startsWith('/api/compartilhado/')) {
        return await rotaCompartilhadoDono(request, env, url);
      }
      if (url.pathname === '/api/status' && request.method === 'GET') {
        const itens = await env.DB.prepare('SELECT COUNT(*) AS n FROM itens').first();
        const movs = await env.DB.prepare('SELECT COUNT(*) AS n FROM movimentacoes').first();
        const ultimo = await env.DB.prepare('SELECT at, novas FROM sync_log ORDER BY id DESC LIMIT 1').first();
        return json({
          ok: true,
          protecaoAccess: protegido,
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
          'SELECT id, date, desc, amount, account, account_name, category, kind, parc, payment_type, purchase_date, bill_id FROM movimentacoes WHERE date >= ? ORDER BY date'
        ).bind(desde).all();
        return json({ ok: true, movimentacoes: results || [] });
      }
      if (url.pathname === '/api/saldos' && request.method === 'GET') {
        await garantirTabelas(env.DB);
        const { results } = await env.DB.prepare('SELECT conta, nome, tipo, saldo, limite, vence, fecha, at FROM saldos').all();
        return json({ ok: true, saldos: results || [] });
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
      if (url.pathname === '/api/nuvem' && request.method === 'GET') {
        const desde = Math.max(0, +url.searchParams.get('desde') || 0);
        const { results } = await env.DB.prepare(
          'SELECT id, json, alt, seq FROM nuvem WHERE seq > ? ORDER BY seq LIMIT 500').bind(desde).all();
        const linhas = results || [];
        return json({ ok: true, seq: linhas.length ? linhas[linhas.length - 1].seq : desde,
          mais: linhas.length === 500,
          itens: linhas.map(l => ({ id: l.id, alt: l.alt, valor: JSON.parse(l.json) })) });
      }
      if (url.pathname === '/api/nuvem' && request.method === 'POST') {
        const corpo = await request.json().catch(() => null);
        if (!Array.isArray(corpo?.itens) || corpo.itens.length > 500)
          return json({ ok: false, erro: 'sincronização inválida' }, 400);
        const comandos = corpo.itens.filter(i => i && typeof i.id === 'string').map(i =>
          env.DB.prepare(`INSERT INTO nuvem (id, json, alt, seq)
            VALUES (?, ?, ?, (SELECT COALESCE(MAX(seq), 0) + 1 FROM nuvem))
            ON CONFLICT(id) DO UPDATE SET json = excluded.json, alt = excluded.alt, seq = excluded.seq
            WHERE excluded.alt > nuvem.alt`)
            .bind(i.id, JSON.stringify(i.valor ?? null), +i.alt || 0));
        if (comandos.length) await env.DB.batch(comandos);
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
      return json({ ok: false, erro: erroLegivel(e) }, 502);
    }
  }
};
