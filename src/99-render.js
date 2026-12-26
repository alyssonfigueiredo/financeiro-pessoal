/* ---------- renderização ---------- */
const PRINCIPAIS = ['inicio', 'movs', 'cartoes', 'planejar', 'dividir'];
const PAGINAS_DIVIDIR = ['pessoa', 'dividir-novo', 'convidar'];
// Página aberta por cima de uma aba (Gastos, Você, perfil): a seta volta para onde estava.
let pilhaVoltar = [];
function abrirPagina(v) {
  if (view !== v) pilhaVoltar.push(view);
  view = v; render();
}
function voltarPagina() {
  view = pilhaVoltar.pop() || 'inicio';
  render();
}
function abrirSecaoAjustes(id) {
  const botao = document.querySelector('[data-abrir-secao="' + id + '"]');
  if (!botao) return;
  if ($('#secao-' + id)?.hidden) botao.click();
  botao.scrollIntoView({ block: 'start' });
}
function irPara(v, secao) {
  if (PRINCIPAIS.includes(v)) { pilhaVoltar = []; view = v; limiteMovs = 80; render(); }
  else abrirPagina(v);
  if (secao) abrirSecaoAjustes(secao);
}
// Bloco recolhido das ferramentas do Planejar: abre e leva a tela até ele.
function abrirBlocoPlanejar(titulo) {
  const bloco = [...document.querySelectorAll('#app details.bloco')]
    .find(d => (d.querySelector('summary')?.textContent || '').trim().startsWith(titulo));
  if (!bloco) return;
  bloco.open = true;
  bloco.scrollIntoView({ block: 'start' });
}
function render() {
  document.querySelectorAll('#nav button').forEach(b =>
    b.classList.toggle('ativo', b.dataset.view === view));
  const app = $('#app');
  if (!mesAtual) {
    const meses = mesesDisponiveis();
    // Abre no mês mais recente que já chegou: compra que só conta numa fatura futura não leva o app para o futuro.
    const hojeYm = hojeISO().slice(0, 7), chegaram = meses.filter(m => m <= hojeYm);
    mesAtual = chegaram[chegaram.length - 1] || meses[meses.length - 1] || hojeYm;
  }
  const semMovs = !dados || !movs().length;
  const funcionaSemMovs = view === 'ajustes' || (dados && (view === 'planejar' || view === 'dividir' || PAGINAS_DIVIDIR.includes(view)));
  document.body.dataset.view = view;
  document.body.classList.toggle('pagina', !PRINCIPAIS.includes(view));
  // Primeiro acesso de verdade: só as boas-vindas, sem cabeçalho nem barra.
  document.body.classList.toggle('sem-dados', semMovs && !funcionaSemMovs && !(dados?.config && jaComecou()));
  if (semMovs && !funcionaSemMovs) {
    cabecalho(true);
    app.className = '';
    app.innerHTML = telaVazia();
    ligarImportacao();
    ligarCabecalho();
    $('#comecar-zero')?.addEventListener('click', async () => {
      if (!dados || !dados.config) dados = dadosPadrao();
      try { localStorage.setItem('fp:comecou', '1'); } catch {}
      await salvar(); pilhaVoltar = []; abrirPagina('ajustes'); abrirSecaoAjustes('bancos');
      // O tour começa aqui, e não por cima das boas-vindas.
      setTimeout(() => iniciarTour(false), 400);
    });
    $('#lancar-primeiro')?.addEventListener('click', () => novoLancamento());
    return;
  }
  cabecalho(false);
  app.className = view === 'inicio' && valoresOcultos() ? 'ocultar' : '';
  app.innerHTML =
    view === 'inicio' ? telaInicio() :
    view === 'gastos' ? telaGastos() :
    view === 'movs' ? telaMovs() :
    view === 'cartoes' ? telaCartoes() :
    view === 'planejar' ? htmlResumoPlanejar() + htmlPlanejamentoAjustes() :
    view === 'dividir' ? telaDividir() :
    view === 'pessoa' ? telaPessoa() :
    view === 'dividir-novo' ? telaDividirNovo() :
    view === 'convidar' ? telaConvidar() :
    telaAjustes();
  if (view === 'inicio' && valoresOcultos()) mascararValores(app);
  ligarBarraMes();
  ligarAutomacoes();
  ligarCabecalho();
  if (view === 'dividir' || PAGINAS_DIVIDIR.includes(view)) ligarTelaDividir();
  document.querySelectorAll('.ir-dividir').forEach(el =>
    el.addEventListener('click', () => irPara('dividir')));
  document.querySelectorAll('.mov-recente, #app .grupo-dia .mov, #app .lista .mov').forEach(el => {
    if (view !== 'movs') el.addEventListener('click', () => editarMov(el.dataset.id));
  });
  $('#mais-inicio')?.addEventListener('toggle', ev => { maisAberto = ev.target.open; });
  const abrirDetalhe = (kind, category) => {
    filtros = { busca:'', kind: kind || '', category: category || '', account:'' };
    irPara('movs');
  };
  if (view === 'inicio') {
    document.querySelectorAll('.kpi.clicavel').forEach(el =>
      el.addEventListener('click', () => el.dataset.kind === 'expense' ? abrirPagina('gastos') : abrirDetalhe(el.dataset.kind, '')));
    $('#card-sem-saldo')?.addEventListener('click', async () => {
      await sincronizarAgora();
      if (!contas().some(c => Number.isFinite(c.saldoBanco)) && !(dados.investimentos || []).length)
        avisar('A sincronização terminou, mas o banco não informou saldo de nenhuma conta. Veja o detalhe em Você, Bancos e sincronização.');
      render();
    });
    // Toque vira o cartão: frente com o total, verso com o valor em cada instituição.
    $('#card-invest')?.addEventListener('click', ev => {
      const c = ev.currentTarget;
      investVirado = !investVirado;
      c.classList.remove('girando'); void c.offsetWidth; c.classList.add('girando');
      setTimeout(() => { c.classList.toggle('virado', investVirado); c.setAttribute('aria-expanded', investVirado);
        c.setAttribute('aria-label', 'Investimentos: toque para ' + (investVirado ? 'ver o total' : 'ver onde está cada valor')); },
        matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 160);
    });
    document.querySelectorAll('.conta-card.clicavel[data-conta], .cc[data-conta]').forEach(el =>
      el.addEventListener('click', () => {
        filtros = { busca:'', kind:'', category:'', account: el.dataset.conta };
        irPara('movs');
      }));
    $('#olho')?.addEventListener('click', () => { alternarValores(); render(); });
    $('#atalho-lancar')?.addEventListener('click', () => novoLancamento());
    $('#atalho-cupom')?.addEventListener('click', () => abrirDividirNovo({ cupom: true }));
    $('#avisos-todos')?.addEventListener('click', abrirAvisos);
    document.querySelectorAll('.aviso-ir[data-mov]').forEach(b =>
      b.addEventListener('click', () => editarMov(b.dataset.mov)));
  }
  if (view === 'gastos') {
    document.querySelectorAll('[data-gastos-modo]').forEach(b =>
      b.addEventListener('click', () => { gastosModo = b.dataset.gastosModo; render(); }));
    document.querySelectorAll('.catrow.clicavel').forEach(el =>
      el.addEventListener('click', () => abrirDetalhe('expense', el.dataset.cat)));
  }
  if (view === 'cartoes') {
    document.querySelectorAll('.cc[data-cartao]').forEach(b =>
      b.addEventListener('click', () => { cartaoSel = b.dataset.cartao; render(); }));
    $('.cc.on')?.scrollIntoView({ inline: 'center', block: 'nearest' });
    $('[data-conta-extrato]')?.addEventListener('click', ev => {
      filtros = { busca:'', kind:'', category:'', account: ev.currentTarget.dataset.contaExtrato };
      irPara('movs');
    });
  }
  if (view === 'movs') {
    document.querySelectorAll('.chip.kind').forEach(b => b.addEventListener('click', () => {
      filtros = { ...filtros, kind: b.dataset.kind, dividido: false }; limiteMovs = 80; render();
    }));
    $('#f-divididos')?.addEventListener('click', () => {
      filtros = { ...filtros, kind: '', dividido: !filtros.dividido }; limiteMovs = 80; render();
    });
    $('#f-mais')?.addEventListener('click', ev => {
      filtrosAbertos = $('#f-extra').hidden; $('#f-extra').hidden = !filtrosAbertos;
      ev.currentTarget.classList.toggle('on', filtrosAbertos);
      ev.currentTarget.setAttribute('aria-pressed', filtrosAbertos);
    });
    $('#f-lupa')?.addEventListener('click', () => {
      buscaAberta = !buscaAberta;
      if (!buscaAberta) filtros = { ...filtros, busca: '' };
      render();
      if (buscaAberta) $('#f-busca')?.focus();
    });
    const aplicar = () => {
      filtros = {
        busca: $('#f-busca').value, kind: $('#f-kind').value,
        category: $('#f-cat').value, account: $('#f-conta').value,
        dividido: filtros.dividido && !$('#f-kind').value
      };
      limiteMovs = 80; render();
      const b = $('#f-busca');
      if (!b.hidden) { b.focus(); b.setSelectionRange(b.value.length, b.value.length); }
    };
    $('#f-busca').addEventListener('input', aplicar);
    ['#f-kind','#f-cat','#f-conta'].forEach(s => $(s).addEventListener('change', aplicar));
    $('#mais-movs')?.addEventListener('click', () => { limiteMovs += 120; render(); });
    document.querySelectorAll('.mov').forEach(el =>
      el.addEventListener('click', () => editarMov(el.dataset.id)));
  }
  if (view === 'ajustes') {
    ligarImportacao();
    $('#foto-perfil')?.addEventListener('change', ev => { const f = ev.target.files[0]; if (f) escolherFoto(f); });
    $('#foto-remover')?.addEventListener('click', async () => { delete dados.fotoPerfil; await salvar(); render(); sincronizarFotoPerfil(); });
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
    $('#ocultar-parcelas-futuras')?.addEventListener('change', async ev => {
      if (!dados?.config) return;
      dados.config.ocultarParcelasFuturas = ev.currentTarget.checked;
      await salvar();
    });
    document.querySelectorAll('[data-tema-escolha]').forEach(b =>
      b.addEventListener('click', () => {
        aplicarTema(b.dataset.temaEscolha);
        document.querySelectorAll('[data-tema-escolha]').forEach(x => x.setAttribute('aria-pressed', x === b));
      }));
  }
  window.scrollTo({ top: 0 });
}
// O cabeçalho muda com a tela: saudação no Início, título nas abas e seta de
// voltar nas páginas abertas por cima.
function cabecalho(vazio) {
  const cab = $('#cabecalho');
  if (!cab) return;
  const texto = (titulo, sub) => '<div class="cab-texto"><h1 id="titulo">' + esc(titulo) + '</h1>' +
    (sub ? '<div class="sub" id="cabecalho-sub">' + esc(sub) + '</div>' : '') + '</div>';
  const rb = (id, icone, rotulo, extra) => '<button type="button" class="rb' + (extra?.on ? ' on' : '') + '" id="' + id + '" aria-label="' + rotulo + '"' +
    (extra?.on !== undefined ? ' aria-pressed="' + Boolean(extra.on) + '"' : '') + '>' + ic(icone) + (extra?.conta ? '<span class="conta">' + extra.conta + '</span>' : '') + '</button>';
  const pagina = !PRINCIPAIS.includes(view);
  cab.className = pagina ? 'pagina' : (view === 'inicio' && !vazio ? 'ola' : '');
  if (!dados) {
    cab.innerHTML = texto('', '') + '<div class="cab-acoes">' + (view === 'ajustes' ? '' : rb('ir-ajustes', 'ajustes', 'Você')) + '</div>';
    if (view !== 'ajustes') return;
  }
  const voltar = rb('voltar', 'seta-e', 'Voltar');
  const vago = '<span class="rb vazio" aria-hidden="true"></span>';
  if (view === 'inicio') {
    const nome = primeiroNome(dados.compartilhadoNome || dados.config?.meuNome);
    const hoje = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'America/Sao_Paulo' });
    const avisos = vazio ? 0 : detectarAvisos().length + detectarForaPadrao().length;
    cab.innerHTML = '<button type="button" class="av eu" id="ir-ajustes" aria-label="Você: perfil e ajustes">' +
      miolPerfil(nome) + '</button>' + texto(nome ? 'Olá, ' + nome : 'Olá', hoje) +
      '<div class="cab-acoes">' + rb('sino', 'sino', avisos ? avisos + (avisos === 1 ? ' aviso' : ' avisos') : 'Nenhum aviso', { conta: avisos || '' }) + '</div>';
  } else if (view === 'movs') {
    const n = vazio ? 0 : movsFiltradas().length;
    cab.innerHTML = texto('Extrato', vazio ? 'Nenhuma movimentação' : n + (n === 1 ? ' movimentação' : ' movimentações')) +
      (vazio ? '' : '<div class="cab-acoes">' + rb('f-lupa', 'busca', 'Buscar', { on: buscaAberta || Boolean(filtros.busca) }) +
        rb('f-mais', 'filtro', 'Mais filtros', { on: Boolean(filtrosAbertos || filtros.category || filtros.kind === 'neutral') }) + '</div>');
  } else if (view === 'cartoes') {
    cab.innerHTML = texto('Cartões', 'Faturas e parcelas') + (vazio ? '' : barraMes());
  } else if (view === 'planejar') {
    cab.innerHTML = texto('Planejar', 'Orçamento, metas e contas') + barraMes();
  } else if (view === 'dividir') {
    cab.innerHTML = texto('Dividir', 'Contas com outras pessoas') +
      '<div class="cab-acoes">' + rb('cab-pessoas', 'convidar', 'Pessoas e grupos') + '</div>';
  } else {
    const [titulo, acao] = {
      gastos: ['Gastos', vago],
      pessoa: ['Perfil', vago],
      'dividir-novo': ['Dividir um gasto', rb('div-cupom-topo', 'cupom', 'Ler cupom ou nota fiscal')],
      convidar: ['Pessoas e grupos', vago],
      ajustes: ['Você', dados ? rb('ver-tour-topo', 'ajuda', 'Ver o tour de novo') : vago]
    }[view] || ['Racha Fácil', vago];
    cab.innerHTML = voltar + texto(titulo, '') + acao;
  }
}
function ligarCabecalho() {
  $('#voltar')?.addEventListener('click', voltarPagina);
  $('#ir-ajustes')?.addEventListener('click', () => abrirPagina('ajustes'));
  $('#ver-tour-topo')?.addEventListener('click', () => iniciarTour(true));
  $('#cab-pessoas')?.addEventListener('click', () => abrirPagina('convidar'));
  $('#sino')?.addEventListener('click', () => {
    const avisos = $('#avisos-inicio');
    if (avisos) avisos.scrollIntoView({ block: 'center', behavior: 'smooth' });
    else mostrarToast('Nenhum aviso por agora.');
  });
}
// Topo do Planejar: quanto ainda cabe no mês, o orçamento por categoria, as
// metas e o que vence. As ferramentas completas ficam logo abaixo, recolhidas.
function htmlResumoPlanejar() {
  const r = resumoMes(mesAtual), mes = MESES[+mesAtual.slice(5) - 1];
  const comOrc = categorias().filter(c => (+c.budget || 0) > 0);
  const orc = comOrc.reduce((s, c) => s + (+c.budget || 0), 0);
  const porCat = Object.fromEntries(gastosPorCategoria(r.doMes));
  const hoje = hojeISO();
  const diasMes = new Date(+mesAtual.slice(0, 4), +mesAtual.slice(5), 0).getDate();
  const faltam = mesAtual === hoje.slice(0, 7) ? diasMes - +hoje.slice(8, 10) + 1 : 0;
  const cabe = orc - r.despesas;
  const hero = orc <= 0
    ? ['Saiu em ' + mes, r.despesas, 'Defina o orçamento das categorias para acompanhar']
    : cabe >= 0
      ? ['Ainda cabe em ' + mes, cabe, faltam > 0
        ? fmt(cabe / faltam) + ' por dia ' + (faltam === 1 ? 'no dia que falta' : 'nos ' + faltam + ' dias que faltam')
        : 'do orçamento de ' + fmt(orc)]
      : ['Passou do orçamento em ' + mes, -cabe, 'Orçamento de ' + fmt(orc) + ', gasto de ' + fmt(r.despesas)];
  const linhasOrc = comOrc.map(c => ({ c, v: porCat[c.id] || 0 })).sort((a, b) => b.v / b.c.budget - a.v / a.c.budget)
    .map(({ c, v }) => `<div class="orc-linha"><div class="linha"><strong>${esc(c.name)}</strong><span class="small">${fmt(v)} de ${fmt(c.budget)}</span></div>
      <div class="bar"><i class="${v > c.budget ? 'over' : ''}" style="width:${Math.min(100, v / c.budget * 100)}%"></i></div>
      ${v > c.budget ? `<div class="small amb">Passou ${fmt(v - c.budget)}</div>` : ''}</div>`);
  const metas = planejamento().metas;
  const metasHtml = metas.map(m => {
    const pr = progressoMeta(m);
    return `<button type="button" class="card meta-card" data-bloco="Metas">
      <span class="anel"><svg viewBox="0 0 40 40" aria-hidden="true"><circle r="16" cx="20" cy="20"/><circle r="16" cx="20" cy="20" pathLength="100" stroke-dasharray="${Math.round(pr.pct)} 100"/></svg><span>${Math.round(pr.pct)}%</span></span>
      <span class="item-meio"><strong>${esc(m.nome)}</strong><span class="small">${fmt(pr.guardado)} de ${fmt(m.alvo)}</span></span></button>`;
  }).join('');
  const dias = iso => diasEntre(hoje, iso);
  const quando = d => d < 0 ? 'venceu há ' + (-d) + (d === -1 ? ' dia' : ' dias') : d === 0 ? 'vence hoje' : 'vence em ' + d + (d === 1 ? ' dia' : ' dias');
  const aVencer = prefsAuto().contasPagar.filter(c => !c.paga).sort((a, b) => String(a.vencimento).localeCompare(String(b.vencimento)));
  const previstos = eventosCalendario(mesAtual).filter(e => e.tipo !== 'conta' && e.valor < 0 && e.data >= hoje).slice(0, 3);
  const vencerHtml = aVencer.map(c => `<div class="card item">${ladrilho('calendario', '', dias(c.vencimento) < 0 ? 'neg' : 'amb')}
      <span class="item-meio"><strong>${esc(c.descricao)}</strong><span class="small">${fmt(c.valor)} · ${quando(dias(c.vencimento))}</span></span>
      <button type="button" class="btn m auto-pagar" data-conta="${esc(c.id)}">Paguei</button></div>`).join('') +
    previstos.map(e => `<div class="card item">${ladrilho('relogio', '', 'mudo')}
      <span class="item-meio"><strong>${esc(descBonita(e.titulo))}</strong><span class="small">${fmt(-e.valor)} · previsto para ${esc(diaCurto(e.data))}</span></span></div>`).join('');
  const atalho = (alvo, icone, rotulo) => `<button type="button" data-rolar="${alvo}">${ic(icone)}${rotulo}</button>`;
  const linhaIr = (bloco, icone, titulo, sub) => `<button type="button" class="card item" data-bloco="${bloco}">${ladrilho(icone, '', 'mudo')}
      <span class="item-meio"><strong>${titulo}</strong><span class="small">${sub}</span></span>${ic('seta-d')}</button>`;
  return `<section class="card hero-cx">
      <div class="hero viva"><div class="rotulo">${esc(hero[0])}</div><div class="saldo-grande">${dinheiro(hero[1])}</div>
        <div class="hero-sub">${esc(hero[2])}</div></div>
      <div class="acoes3">${atalho('plan-orc', 'alvo', 'Orçamento')}${atalho('plan-metas', 'bandeira', 'Metas')}${atalho('plan-contas', 'calendario', 'Contas')}</div>
    </section>
    <section class="card" id="plan-orc"><div class="topo"><h2>Orçamento</h2>${orc > 0 ? `<span class="small">${Math.round(r.despesas / orc * 100)}% usado</span>` : ''}</div>
      ${orc > 0 ? `<div><strong>${fmt(r.despesas)}</strong> <span class="small">de ${fmt(orc)}</span></div>
        <div class="bar"><i class="${r.despesas > orc ? 'over' : ''}" style="width:${Math.min(100, r.despesas / orc * 100)}%"></i></div>${linhasOrc.slice(0, 5).join('')}
        ${linhasOrc.length > 5 ? `<details class="bloco orc-mais"><summary>Ver as outras ${linhasOrc.length - 5} categorias</summary>${linhasOrc.slice(5).join('')}</details>` : ''}`
        : '<p class="small">Nenhuma categoria tem orçamento ainda.</p>'}
      <button type="button" class="lk c" data-ir="ajustes" data-secao="categorias">Ajustar orçamento</button></section>
    <div class="topo" id="plan-metas"><h2>Metas</h2></div>
    <div class="metas-trilho">${metasHtml}<button type="button" class="nova-meta" data-bloco="Metas">${ic('mais')}Nova meta</button></div>
    <div class="topo" id="plan-contas"><h2>A vencer</h2><button type="button" class="lk" data-ir="ajustes" data-secao="automacoes">Nova conta</button></div>
    ${vencerHtml || '<div class="card"><p class="small">Nada a vencer por aqui. Toque em Nova conta para colar o texto do boleto.</p></div>'}
    ${linhaIr('Fechamento do mês', 'check', 'Fechar ' + esc(mes), 'Confere as contas e guarda o resumo do mês')}
    ${linhaIr('Relatório mensal', 'baixar', 'Relatório e exportação', 'Resumo do mês em texto ou planilha')}
    <div class="topo"><h2>Ferramentas</h2></div>`;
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
      avisar(resultado);
      // Depois de importar, busca o que já sincronizou dos bancos.
      sincronizarAgora(true);
    } catch (e) {
      if (msg) msg.textContent = 'Não consegui importar: ' + e.message;
    }
  });
}

document.querySelectorAll('[data-ic]').forEach(el => { el.outerHTML = ic(el.dataset.ic); });
document.querySelectorAll('#nav button').forEach(b =>
  b.addEventListener('click', () => {
    if (b.dataset.view) irPara(b.dataset.view);
    else if (dados) novoLancamento();
  }));
// Atalhos dentro das telas (ir para outra aba, abrir um bloco, rolar até um
// trecho, abrir um perfil). Um ouvinte só, porque as telas são redesenhadas.
$('#app')?.addEventListener('click', ev => {
  const el = ev.target.closest('[data-ir],[data-bloco],[data-rolar],[data-perfil]');
  if (!el) return;
  if (el.dataset.perfil) { pessoaSel = el.dataset.perfil; return abrirPagina('pessoa'); }
  if (el.dataset.ir) return irPara(el.dataset.ir, el.dataset.secao);
  if (el.dataset.bloco) return abrirBlocoPlanejar(el.dataset.bloco);
  $('#' + el.dataset.rolar)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
});
// Linha ou cartão que funciona como botão também responde ao teclado.
$('#app')?.addEventListener('keydown', ev => {
  if ((ev.key === 'Enter' || ev.key === ' ') && ev.target.matches?.('[role=button]')) { ev.preventDefault(); ev.target.click(); }
});

(async function iniciar() {
  await store.open();
  dados = await store.get('dados');
  // Aparelho novo: se o dono já usa o app em outro, traz tudo direto.
  if (!dados && navigator.onLine) {
    const r = await apiSync('/api/nuvem?desde=0').catch(() => null);
    if (r?.itens?.length) { dados = dadosPadrao(); await sincronizarNuvem(); }
  }
  render();
  // Quem ainda está nas boas-vindas vê o tour depois de tocar em Começar.
  setTimeout(() => { if (jaComecou() || (dados && movs().length)) iniciarTour(false); }, 600);
  // Primeiro o que veio dos outros aparelhos, depois o que mexe nos dados.
  await nuvemERedesenhar();
  baixarRegrasMuse().then(mudou => { if (mudou) render(); enviarEstado(); });
  atualizacaoAutomaticaAoAbrir();
  atualizarCompartilhado(true);
  // Saldos não dependem de a busca nos bancos dar certo agora: lê o que o servidor já tem.
  if (navigator.onLine && dados?.config) baixarSaldos().then(async n => {
    if (n || (dados.investimentos || []).length) { await salvar(); render(); return; }
    // Servidor ainda sem saldo do banco (acabou de ser atualizado, por exemplo): sincroniza sozinho, no máximo a cada 6 horas.
    let ultima = 0; try { ultima = +localStorage.getItem('fp:saldo-sinc') || 0; } catch {}
    if (dados.saldosInfo && Date.now() - ultima > 6 * 3600000) {
      try { localStorage.setItem('fp:saldo-sinc', String(Date.now())); } catch {}
      await sincronizarAgora(true); render();
    }
  });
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
