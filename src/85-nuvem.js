/* ---------- sincronização entre aparelhos ----------
   Cada coisa do app vira um item (movimentação, conta, categoria, regra,
   bloco do planejamento) guardado no D1 do próprio dono. O aparelho percebe o
   que mudou comparando com a última marca, puxa o que veio de fora e manda o
   que é seu. Vale a alteração mais recente por item; correção manual nunca
   perde para classificação automática. */
function marcaDe(texto) {
  let h = 2166136261;
  for (let i = 0; i < texto.length; i++) h = Math.imul(h ^ texto.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36) + '.' + texto.length;
}
const GRUPOS_NUVEM = {
  p: { campo: 'planejamento', chaves: ['metas', 'viagens', 'divisoes', 'fechamentos', 'salario', 'limiteFatura'] },
  a: { campo: 'automacoes', chaves: ['contasPagar', 'avisosIgnorados'] },
  g: { campo: null, chaves: ['terceiros', 'compartilhadoNome', 'fotoPerfil'] }
};
function itensLocais() {
  // Importada sem id ganha um id que sai igual em qualquer aparelho.
  const vezes = new Map();
  for (const m of movs()) {
    if (m.id) continue;
    const k = marcaDe([m.date, normDesc(m.desc), (+m.amount || 0).toFixed(2), m.account].join('|'));
    vezes.set(k, (vezes.get(k) || 0) + 1);
    m.id = 'imp-' + k + '-' + vezes.get(k);
  }
  const itens = new Map();
  for (const m of movs()) itens.set('m:' + m.id, m);
  for (const c of contas()) itens.set('c:' + c.id, c);
  for (const c of categorias()) itens.set('k:' + c.id, c);
  for (const [k, v] of Object.entries(dados.config?.catRules || {})) itens.set('r:' + k, v);
  for (const [tipo, g] of Object.entries(GRUPOS_NUVEM)) {
    const origem = g.campo ? dados[g.campo] : dados;
    for (const chave of g.chaves)
      if (origem?.[chave] !== undefined) itens.set(tipo + ':' + chave, origem[chave]);
  }
  return itens;
}
function marcarMudancas() {
  dados.nuvem = dados.nuvem || { seq: 0, marcas: {}, iniciada: false };
  const marcas = dados.nuvem.marcas;
  // No primeiro contato tudo vale 1: o que já está no servidor prevalece.
  const agora = dados.nuvem.iniciada ? Date.now() : 1;
  const itens = itensLocais();
  for (const [id, valor] of itens) {
    const h = marcaDe(JSON.stringify(valor));
    if (marcas[id]?.h !== h) marcas[id] = { h, alt: Math.max(agora, (marcas[id]?.alt || 0) + 1), novo: true };
  }
  for (const id of Object.keys(marcas))
    if (!itens.has(id) && marcas[id].h) marcas[id] = { h: '', alt: Math.max(agora, marcas[id].alt + 1), novo: true };
  return itens;
}
function aplicarItem(id, valor) {
  const tipo = id.slice(0, 1), chave = id.slice(2);
  const porId = lista => {
    const i = lista.findIndex(x => String(x.id) === chave);
    if (valor === null) { if (i >= 0) lista.splice(i, 1); }
    else if (i >= 0) lista[i] = valor;
    else lista.push(valor);
  };
  if (tipo === 'm') {
    const apagadas = new Set(dados.apagadas || []);
    if (valor === null) apagadas.add(chave); else apagadas.delete(chave);
    dados.apagadas = [...apagadas];
    porId(dados.movimentacoes);
  } else if (tipo === 'c') porId(dados.config.contas);
  else if (tipo === 'k') porId(dados.config.categorias_e_orcamentos);
  else if (tipo === 'r') {
    dados.config.catRules = dados.config.catRules || {};
    if (valor === null) delete dados.config.catRules[chave]; else dados.config.catRules[chave] = valor;
  } else if (GRUPOS_NUVEM[tipo]) {
    const campo = GRUPOS_NUVEM[tipo].campo;
    const destino = campo ? (dados[campo] = dados[campo] || {}) : dados;
    if (valor === null) delete destino[chave]; else destino[chave] = valor;
  }
}
let nuvemOcupada = false, nuvemDeNovo = false, nuvemRelogio = null;
function agendarNuvem() {
  if (!navigator.onLine) return;
  clearTimeout(nuvemRelogio);
  nuvemRelogio = setTimeout(sincronizarNuvem, 3000);
}
async function sincronizarNuvem() {
  if (!dados || !dados.config || !navigator.onLine) return 0;
  if (nuvemOcupada) { nuvemDeNovo = true; return 0; }
  nuvemOcupada = true;
  let recebidos = 0;
  try {
    dados.movimentacoes = dados.movimentacoes || [];
    let locais = marcarMudancas();
    const nuvem = dados.nuvem;
    for (;;) {
      const r = await apiSync('/api/nuvem?desde=' + nuvem.seq);
      if (!Array.isArray(r.itens)) throw new Error('resposta inválida');
      for (const item of r.itens) {
        const meu = nuvem.marcas[item.id];
        const h = item.valor === null ? '' : marcaDe(JSON.stringify(item.valor));
        const atual = locais.get(item.id);
        const manualDeFora = item.id.startsWith('m:') && item.valor?._manual && atual && !atual._manual;
        if (meu && item.alt < meu.alt && !manualDeFora) continue;
        if (!meu || meu.h !== h) { aplicarItem(item.id, item.valor); recebidos++; }
        nuvem.marcas[item.id] = { h, alt: item.alt, novo: false };
      }
      nuvem.seq = r.seq;
      if (!r.mais) break;
    }
    nuvem.iniciada = true;
    locais = itensLocais();
    const fila = Object.entries(nuvem.marcas).filter(([, v]) => v.novo);
    for (let i = 0; i < fila.length; i += 100) {
      const lote = fila.slice(i, i + 100);
      await apiSync('/api/nuvem', { method: 'POST', body: JSON.stringify({ itens:
        lote.map(([id, v]) => ({ id, alt: v.alt, valor: v.h ? locais.get(id) ?? null : null })) }) });
      for (const [, v] of lote) v.novo = false;
    }
    nuvem.em = new Date().toISOString();
    await store.set('dados', dados);
  } catch (e) {
    console.warn('sincronização entre aparelhos:', e.message);
  } finally {
    nuvemOcupada = false;
    if (nuvemDeNovo) { nuvemDeNovo = false; agendarNuvem(); }
  }
  return recebidos;
}
async function nuvemERedesenhar() {
  const n = await sincronizarNuvem();
  // Não redesenha por cima de formulário ou diálogo aberto.
  if (n && view !== 'ajustes' && view !== 'planejar' && view !== 'convidar' && !$('#dlg')?.open) render();
}

