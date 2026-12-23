/* ---------- importação e backup ---------- */
function normalizarImportado(json) {
  // Formato do export completo (Claude/Muse) e do backup deste app.
  if (json && Array.isArray(json.movimentacoes) && json.config) {
    return {
      config: json.config,
      movimentacoes: json.movimentacoes.map(m => (m.bid || m._doc || m._importado)
        ? { ...m, _importado: true, _autoKind: false } : m),
      terceiros: json.terceiros || {},
      ...(json.planejamento ? { planejamento: json.planejamento } : {}),
      ...(json.automacoes ? { automacoes: json.automacoes } : {}),
      apagadas: json.apagadas || [],
      ...(json.fotoPerfil ? { fotoPerfil: json.fotoPerfil } : {}),
      importadoEm: new Date().toISOString(),
      origem: json.origem?.artefato || 'backup do Financeiro Pessoal'
    };
  }
  throw new Error('Arquivo não reconhecido. Use o financeiro_export_completo.json ou um backup exportado deste app.');
}
async function importarArquivo(file) {
  const texto = await file.text();
  const novo = normalizarImportado(JSON.parse(texto));
  // Mescla com o que já existe, deduplicando por data+descrição+valor+conta.
  if (dados && movs().length) {
    const chave = m => [m.date, String(m.desc||'').toLowerCase().trim(), (+m.amount||0).toFixed(2), m.account].join('|');
    const existentes = new Map();
    for (const m of movs()) existentes.set(chave(m), (existentes.get(chave(m)) || 0) + 1);
    const ids = new Set(movs().map(m => String(m.id)));
    let novas = 0;
    for (const m of novo.movimentacoes) {
      const k = chave(m), resta = existentes.get(k) || 0;
      if (resta) existentes.set(k, resta - 1);
      if (resta || (m.id && ids.has(String(m.id)))) continue;
      dados.movimentacoes.push(m); novas++;
    }
    const unir = (a = [], b = []) => [...new Map([...a, ...b].map(x => [x.id, x])).values()];
    dados.config = { ...dados.config, ...novo.config,
      contas: unir(contas(), novo.config.contas),
      categorias_e_orcamentos: unir(categorias(), novo.config.categorias_e_orcamentos),
      catRules: { ...dados.config.catRules, ...novo.config.catRules } };
    if (novo.planejamento && !dados.planejamento) dados.planejamento = novo.planejamento;
    if (novo.automacoes && !dados.automacoes) dados.automacoes = novo.automacoes;
    if (Object.keys(novo.terceiros||{}).length) dados.terceiros = novo.terceiros;
    if (novo.fotoPerfil && !dados.fotoPerfil) dados.fotoPerfil = novo.fotoPerfil;
    dados.importadoEm = novo.importadoEm;
    await salvar();
    return novas + ' movimentações novas acrescentadas, sem duplicar as que já estavam.';
  }
  dados = novo;
  await salvar();
  return novo.movimentacoes.length + ' movimentações importadas.';
}
async function salvar() { await store.set('dados', dados); agendarNuvem(); }
function exportarBackup() {
  const blob = new Blob([JSON.stringify({
    exportado_em: new Date().toISOString(),
    origem: { artefato: 'Financeiro Pessoal (PWA)' },
    config: dados.config, movimentacoes: dados.movimentacoes, terceiros: dados.terceiros,
    planejamento: dados.planejamento, automacoes: dados.automacoes, apagadas: dados.apagadas, fotoPerfil: dados.fotoPerfil
  }, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'financeiro-backup-' + new Date().toISOString().slice(0,10) + '.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

