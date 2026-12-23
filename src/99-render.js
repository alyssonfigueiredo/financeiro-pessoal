/* ---------- renderização ---------- */
function render() {
  document.querySelectorAll('#nav button').forEach(b =>
    b.classList.toggle('ativo', b.dataset.view === view));
  const app = $('#app');
  if ((!dados || !movs().length) && view !== 'ajustes' && !((view === 'planejar' || view === 'dividir') && dados)) {
    app.innerHTML = telaVazia();
    ligarImportacao();
    $('#comecar-zero')?.addEventListener('click', async () => {
      if (!dados || !dados.config) dados = dadosPadrao();
      await salvar(); view = 'ajustes'; render();
    });
    return;
  }
  if (!mesAtual) {
    const meses = mesesDisponiveis();
    mesAtual = meses[meses.length-1] || hojeISO().slice(0,7);
  }
  cabecalho();
  app.innerHTML =
    view === 'inicio' ? telaInicio() :
    view === 'movs' ? telaMovs() :
    view === 'cartoes' ? telaCartoes() :
    view === 'planejar' ? barraMes() + htmlResumoPlanejar() + htmlPlanejamentoAjustes() :
    view === 'dividir' ? telaDividir() :
    telaAjustes();
  ligarBarraMes();
  ligarAutomacoes();
  if (view === 'dividir') ligarTelaDividir();
  document.querySelectorAll('.ir-dividir').forEach(el =>
    el.addEventListener('click', () => { view = 'dividir'; render(); }));
  document.querySelectorAll('.mov-recente, #app .grupo-dia .mov').forEach(el => {
    if (view !== 'movs') el.addEventListener('click', () => editarMov(el.dataset.id));
  });
  $('#mais-inicio')?.addEventListener('toggle', ev => { maisAberto = ev.target.open; });
  if (view === 'inicio') {
    const abrirDetalhe = (kind, category) => {
      filtros = { busca:'', kind: kind || '', category: category || '', account:'' };
      limiteMovs = 80; view = 'movs'; render();
      window.scrollTo({ top: 0 });
    };
    document.querySelectorAll('.kpi.clicavel').forEach(el =>
      el.addEventListener('click', () => abrirDetalhe(el.dataset.kind, '')));
    document.querySelectorAll('.catrow.clicavel').forEach(el =>
      el.addEventListener('click', () => abrirDetalhe('expense', el.dataset.cat)));
    document.querySelectorAll('.conta-card.clicavel').forEach(el =>
      el.addEventListener('click', () => {
        filtros = { busca:'', kind:'', category:'', account: el.dataset.conta };
        limiteMovs = 80; view = 'movs'; render(); window.scrollTo({ top: 0 });
      }));
  }
  if (view === 'movs') {
    document.querySelectorAll('.chip.kind').forEach(b => b.addEventListener('click', () => {
      filtros = { ...filtros, kind: b.dataset.kind }; limiteMovs = 80; render();
    }));
    $('#f-mais')?.addEventListener('click', () => {
      filtrosAbertos = $('#f-extra').hidden; $('#f-extra').hidden = !filtrosAbertos;
    });
    const aplicar = () => {
      filtros = {
        busca: $('#f-busca').value, kind: $('#f-kind').value,
        category: $('#f-cat').value, account: $('#f-conta').value
      };
      limiteMovs = 80; render();
      const b = $('#f-busca'); b.focus(); b.setSelectionRange(b.value.length, b.value.length);
    };
    $('#f-busca').addEventListener('input', aplicar);
    ['#f-kind','#f-cat','#f-conta'].forEach(s => $(s).addEventListener('change', aplicar));
    $('#mais-movs')?.addEventListener('click', () => { limiteMovs += 120; render(); });
    document.querySelectorAll('.mov').forEach(el =>
      el.addEventListener('click', () => editarMov(el.dataset.id)));
  }
  if (view === 'ajustes') {
    ligarImportacao();
    $('#backup')?.addEventListener('click', exportarBackup);
    mostrarStatusSync();
    verificarAtualizacao();
    $('#atualizar-app')?.addEventListener('click', (ev) => {
      if (ev.currentTarget.textContent.startsWith('Recarregar')) location.reload();
      else atualizarAgoraApp();
    });
    $('#tela-fixar')?.addEventListener('click', alternarTravaTela);
    $('#sync-agora')?.addEventListener('click', () => sincronizarAgora());
    $('#sync-conectar')?.addEventListener('click', conectarMeuPluggy);
    $('#sync-item-salvar')?.addEventListener('click', async () => {
      const itemId = $('#sync-item').value.trim();
      const msg = $('#sync-msg');
      if (!itemId) { if (msg) msg.textContent = 'Informe o ID da conexão.'; return; }
      try {
        await apiSync('/api/itens', { method: 'POST', body: JSON.stringify({ itemId }) });
        if (msg) msg.textContent = 'Conexão vinculada. Sincronizando...';
        await sincronizarAgora();
        mostrarStatusSync();
      } catch (e) { if (msg) msg.textContent = 'Não consegui vincular: ' + e.message; }
    });
  }
  window.scrollTo({ top: 0 });
}
function cabecalho() {
  const mes = MESES[+mesAtual.slice(5) - 1];
  const [titulo, sub] = {
    inicio: [mes, mesAtual.slice(0, 4) + ' · ' + resumoMes(mesAtual).qtd + ' lançamentos'],
    movs: ['Extrato', movs().length + ' movimentações neste aparelho'],
    cartoes: ['Cartões', 'Faturas e parcelas'],
    planejar: ['Planejar', 'Metas, contas e divisão'],
    dividir: ['Dividir', 'Quem deve para quem'],
    ajustes: ['Ajustes', 'Bancos, categorias e backup']
  }[view] || [document.querySelector('#nav button[data-view="' + view + '"]')?.lastChild?.textContent || 'Financeiro', ''];
  const h = $('#titulo'); if (h) h.textContent = titulo;
  $('#cabecalho-sub').textContent = sub;
}
function htmlResumoPlanejar() {
  const metas = planejamento().metas.slice(0, 3);
  const hoje = hojeISO();
  const vencem = eventosCalendario(mesAtual).filter(e => e.valor < 0 && e.data >= hoje).slice(0, 3);
  return (metas.length ? '<div class="card"><h2>Metas</h2>' + metas.map(m => {
      const pr = progressoMeta(m);
      return '<div class="linha"><span>' + esc(m.nome) + '</span><span>' + fmt(pr.guardado) + ' de ' + fmt(m.alvo) +
        '</span></div><div class="bar"><i style="width:' + Math.min(100, pr.pct) + '%"></i></div>';
    }).join('') + '</div>' : '') +
    (vencem.length ? '<div class="card"><h2>A vencer</h2>' + vencem.map(e =>
      '<div class="linha"><span>' + esc(e.titulo) + ' <span class="small">' + dataBR(e.data).slice(0, 5) +
      '</span></span><span>' + fmt(-e.valor) + '</span></div>').join('') + '</div>' : '') +
    '<div id="comp-card">' + htmlCompartilhadoInicio() + '</div>';
}
function ligarImportacao() {
  const input = $('#arquivo');
  if (!input) return;
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    if (!file) return;
    const msg = $('#msg-import');
    try {
      const resultado = await importarArquivo(file);
      mesAtual = null; view = 'inicio';
      render();
      alert(resultado);
      // Depois de importar, busca o que já sincronizou dos bancos.
      sincronizarAgora(true);
    } catch (e) {
      if (msg) msg.textContent = 'Não consegui importar: ' + e.message;
    }
  });
}

document.querySelectorAll('#nav button').forEach(b =>
  b.addEventListener('click', () => {
    if (b.dataset.view) { view = b.dataset.view; limiteMovs = 80; render(); }
    else if (dados) novoLancamento();
  }));
$('#ir-ajustes')?.addEventListener('click', () => { view = 'ajustes'; render(); });

(async function iniciar() {
  await store.open();
  dados = await store.get('dados');
  // Aparelho novo: se o dono já usa o app em outro, traz tudo direto.
  if (!dados && navigator.onLine) {
    const r = await apiSync('/api/nuvem?desde=0').catch(() => null);
    if (r?.itens?.length) { dados = dadosPadrao(); await sincronizarNuvem(); }
  }
  render();
  setTimeout(() => iniciarTour(false), 600);
  // Primeiro o que veio dos outros aparelhos, depois o que mexe nos dados.
  await nuvemERedesenhar();
  baixarRegrasMuse().then(mudou => { if (mudou) render(); enviarEstado(); });
  atualizacaoAutomaticaAoAbrir();
  atualizarCompartilhado(true);
  reclassificarAutomaticas().then(n => { if (n) render(); });
  document.addEventListener?.('visibilitychange', () => { if (!document.hidden) nuvemERedesenhar(); });
  window.addEventListener?.('online', nuvemERedesenhar);
  // Atualização automática ao abrir, no máximo a cada 12 horas.
  if (navigator.onLine) {
    const ultima = dados?.ultimaSync ? new Date(dados.ultimaSync).getTime() : 0;
    if (Date.now() - ultima > 12 * 3600000) sincronizarAgora(true);
  }
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
