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
      kind TEXT, created_at TEXT)`)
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

async function sincronizar(env, dias) {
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
    .bind(new Date().toISOString(), novas, contasVistas.join(',')).run();
  return { novas, lidas, contas: [...new Set(contasVistas)], desde, ate: hoje };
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
    const email = request.headers.get('cf-access-authenticated-user-email') || '';
    if (!env.EMAIL_PERMITIDO || email.toLowerCase() !== String(env.EMAIL_PERMITIDO).toLowerCase()) {
      return json({ ok: false, erro: 'acesso restrito' }, 403);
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
          ultimaSync: ultimo || null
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
