/* ---------- categorias personalizadas ---------- */
function slugCategoria(nome) {
  const base = normDesc(nome).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'categoria';
  let id = base, n = 2;
  while (categorias().some(c => c.id === id)) id = base + '-' + (n++);
  return id;
}
function criarCategoria(nome, cor, orcamento) {
  nome = String(nome || '').trim();
  if (!nome) throw new Error('dê um nome para a categoria');
  if (categorias().some(c => normDesc(c.name) === normDesc(nome)))
    throw new Error('já existe uma categoria com esse nome');
  const categoria = { id: slugCategoria(nome), name: nome,
    color: cor || '#5ecfb0', budget: Math.max(0, +orcamento || 0), kw: [normDesc(nome)] };
  dados.config.categorias_e_orcamentos.push(categoria);
  return categoria;
}
function editarCategoria(id, nome, cor, orcamento) {
  const categoria = catPorId(id);
  if (!categoria) throw new Error('categoria não encontrada');
  nome = String(nome || '').trim();
  if (!nome) throw new Error('dê um nome para a categoria');
  if (categorias().some(c => c.id !== id && normDesc(c.name) === normDesc(nome)))
    throw new Error('já existe uma categoria com esse nome');
  categoria.name = nome;
  if (cor) categoria.color = cor;
  categoria.budget = Math.max(0, +orcamento || 0);
  return categoria;
}
function excluirCategoria(id) {
  if (id === 'outros') throw new Error('a categoria Outros é a reserva e não pode ser excluída');
  const indice = categorias().findIndex(c => c.id === id);
  if (indice < 0) throw new Error('categoria não encontrada');
  let movidas = 0;
  for (const m of movs()) if (m.category === id) { m.category = 'outros'; movidas++; }
  dados.config.categorias_e_orcamentos.splice(indice, 1);
  for (const [k, v] of Object.entries(dados.config.catRules || {}))
    if (v === id) delete dados.config.catRules[k];
  return movidas;
}
function htmlCategoriasAjustes() {
  return '<div class="card"><h2>Categorias</h2>' +
    '<p class="small">Crie categorias suas, renomeie, mude a cor e o orçamento mensal. ' +
    'Categoria nova aparece na hora nos seletores, filtros e na tela inicial.</p>' +
    categorias().map(c => {
      const qtd = movs().filter(m => m.category === c.id).length;
      return '<div class="linha" style="align-items:flex-start"><div style="flex:1">' +
        '<strong><span class="dot" style="background:' + esc(corVisual(c.color || '#5ecfb0')) + '"></span> ' + esc(c.name) + '</strong>' +
        '<div class="small">' + qtd + ' movimentações' + (c.budget ? ' · orçamento ' + fmt(c.budget) + '/mês' : ' · sem orçamento') + '</div></div>' +
        '<button class="btn sec cat-editar" data-cat="' + esc(c.id) + '" style="width:auto;padding:6px 10px">Editar</button>' +
        (c.id !== 'outros' ? '<button class="btn sec cat-excluir" data-cat="' + esc(c.id) + '" style="width:auto;padding:6px 10px">Excluir</button>' : '') +
        '</div>';
    }).join('') +
    '<h3>Nova categoria</h3>' +
    '<label>Nome</label><input id="cat-nova-nome" placeholder="Ex.: Pets, Igreja, Filhos">' +
    '<label>Cor</label><input id="cat-nova-cor" type="color" value="#5ecfb0" style="height:44px;padding:4px">' +
    '<label>Orçamento mensal (R$, 0 = sem limite)</label><input id="cat-nova-orcamento" type="number" inputmode="decimal" step="0.01" min="0" value="0">' +
    '<button class="btn" id="cat-criar">Criar categoria</button>' +
    '<p class="small" id="cat-msg"></p></div>';
}
function ligarCategorias() {
  $('#cat-criar')?.addEventListener('click', async (ev) => {
    const msg = $('#cat-msg');
    ev.currentTarget.disabled = true; ev.currentTarget.textContent = 'Aguarde...';
    try {
      const categoria = criarCategoria($('#cat-nova-nome').value,
        $('#cat-nova-cor').value, $('#cat-nova-orcamento').value);
      await salvar(); render();
      avisar('Categoria "' + categoria.name + '" criada. Ela já aparece ao corrigir movimentações, nos filtros e no orçamento.');
    } catch (e) {
      ev.currentTarget.disabled = false; ev.currentTarget.textContent = 'Criar categoria';
      if (msg) msg.textContent = e.message;
    }
  });
  document.querySelectorAll('.cat-editar').forEach(b =>
    b.addEventListener('click', () => {
      const c = catPorId(b.dataset.cat);
      if (!c) return;
      const dlg = abrirDlg('<h3>Editar categoria</h3>' +
        '<label>Nome</label><input id="ce-nome" value="' + esc(c.name) + '">' +
        '<label>Cor</label><input id="ce-cor" type="color" value="' + esc(c.color || '#5ecfb0') + '" style="height:44px;padding:4px">' +
        '<label>Orçamento mensal (R$, 0 = sem limite)</label><input id="ce-orcamento" type="number" inputmode="decimal" step="0.01" min="0" value="' + (c.budget || 0) + '">' +
        '<button class="btn" id="ce-salvar">Salvar categoria</button>' +
        '<button class="btn sec" id="ce-fechar">Cancelar</button>');
      $('#ce-fechar', dlg).onclick = fecharDlg;
      $('#ce-salvar', dlg).onclick = async () => {
        try {
          editarCategoria(c.id, $('#ce-nome', dlg).value, $('#ce-cor', dlg).value, $('#ce-orcamento', dlg).value);
          await salvar(); fecharDlg(); render();
        } catch (e) { avisar(e.message); }
      };
    }));
  document.querySelectorAll('.cat-excluir').forEach(b =>
    b.addEventListener('click', async () => {
      const c = catPorId(b.dataset.cat);
      if (!c) return;
      const qtd = movs().filter(m => m.category === c.id).length;
      const aviso = qtd
        ? 'Excluir "' + c.name + '"? As ' + qtd + ' movimentações dela vão para Outros.'
        : 'Excluir a categoria "' + c.name + '"? Ela não tem movimentações.';
      if (!await confirmar(aviso)) return;
      try {
        const movidas = excluirCategoria(c.id);
        await salvar(); render();
        avisar('Categoria excluída' + (movidas ? '; ' + movidas + ' movimentações foram para Outros.' : '.'));
      } catch (e) { avisar(e.message); }
    }));
}

function htmlAutomacoesAjustes() {
  const p = prefsAuto();
  const contas = p.contasPagar.filter(c => !c.paga)
    .sort((a, b) => String(a.vencimento).localeCompare(String(b.vencimento)));
  return htmlCategoriasAjustes() + '<div class="card"><h2>Automações</h2>' +
    (typeof verificarAtualizacao === 'function'
      ? '<label style="display:flex;gap:10px;align-items:center"><input type="checkbox" id="auto-atualizacao" style="width:auto" ' +
        (p.atualizacaoAutomatica ? 'checked' : '') + '> Publicar sozinho o servidor novo ao abrir, quando uma versão pedir</label>' +
        '<p class="small">A tela já chega sozinha, sem token. Isto vale só para versões que mexem no servidor: ligado por padrão, com o token ativado o app publica em segundo plano e avisa. Se falhar, ele espera um dia antes de tentar de novo.' +
        (p.telaAnterior || p.versaoAnterior ? ' Versão anterior registrada: ' + esc(p.telaAnterior || p.versaoAnterior) + '.' : '') + '</p>' +
        (p.telaAnterior || p.versaoAnterior ? '<button class="btn sec" id="voltar-versao">Voltar para a versão ' + esc(p.telaAnterior || p.versaoAnterior) + '</button>' : '')
      : '<p class="small">Nesta cópia, a atualização do app é publicada pelo seu Muse; os avisos, a previsão e o backup abaixo funcionam aqui.</p>') +
    '<label style="display:flex;gap:10px;align-items:center"><input type="checkbox" id="parcelas-no-mes" style="width:auto" ' +
    (dados?.config?.parcelasNoMes ? 'checked' : '') + '> Contar cada parcela do cartão no mês da fatura</label>' +
    '<p class="small">Desligado, só a primeira parcela de uma compra entra nas despesas. Ligue se o seu banco manda cada parcela na fatura do mês com o valor da parcela: aí toda parcela conta como despesa do mês em que aparece. O que você corrigiu na mão não muda.</p>' +
    '<label style="display:flex;gap:10px;align-items:center;min-height:44px"><input type="checkbox" id="cartao-no-vencimento" style="width:auto" ' +
    (dados?.config?.cartaoNoVencimento ? 'checked' : '') + '> Contar compra do cartão no mês em que a fatura vence</label>' +
    '<p class="small">Desligado, a compra conta no mês em que foi feita. Ligado, conta no mês do vencimento da fatura dela. Só vale para cartão com o dia de vencimento informado em Planejar, Fatura (dá para digitar ou ler da fatura em PDF ou foto); sem o dia de fechamento, o app usa 7 dias antes do vencimento. ' +
    (() => { const cc = (dados?.config?.contas || []).filter(c => /cart/i.test(c.type || '')), ok = cc.filter(c => +c.vencimentoDia).length;
      return cc.length ? ok + ' de ' + cc.length + (cc.length === 1 ? ' cartão tem' : ' cartões têm') + ' o vencimento informado.' : ''; })() + '</p>' +
    '<label style="display:flex;gap:10px;align-items:center;min-height:44px"><input type="checkbox" id="salario-quinto-dia" style="width:auto" ' +
    (dados?.config?.salarioQuintoDiaUtil ? 'checked' : '') + '> Salário recebido até o 5º dia útil conta no mês anterior</label>' +
    '<p class="small">Vale para crédito com salário, remuneração, proventos ou folha de pagamento na descrição. Dia útil aqui é de segunda a sexta, fora os feriados nacionais de data fixa. No Extrato a data continua a do banco.</p>' +
    (p.ultimaAplicacao
      ? '<button class="btn sec" id="desfazer-retroativo">Desfazer última correção em massa (' +
        p.ultimaAplicacao.antes.length + ' movimentações)</button>' : '') +
    '<h3>Conta a pagar pelo texto do boleto</h3>' +
    '<p class="small">Cole o texto do e-mail ou do boleto. O app tenta achar valor, vencimento e descrição, e você confirma antes de salvar.</p>' +
    '<textarea id="boleto-texto" rows="4" placeholder="Cole aqui o texto do boleto ou do e-mail"></textarea>' +
    '<button class="btn sec" id="boleto-ler">Ler texto e conferir</button>' +
    '<p class="small" id="boleto-msg"></p>' +
    (contas.length ? '<h3>Contas a pagar</h3>' + contas.map(c =>
      '<div class="linha"><div style="flex:1"><strong>' + esc(c.descricao) + '</strong>' +
      '<div class="small">' + fmt(c.valor) + ' · vence ' + dataBR(c.vencimento) + '</div></div>' +
      '<button class="btn sec auto-pagar" data-conta="' + esc(c.id) + '" style="width:auto;padding:6px 10px">Marcar paga</button></div>'
    ).join('') : '<p class="small">Nenhuma conta a pagar cadastrada.</p>') +
    '<h3>Backup automático no servidor</h3>' +
    '<p class="small">Uma vez por semana, ao sincronizar, o app guarda uma cópia datada no seu servidor e mantém as últimas. Restaurar pede confirmação e substitui os dados deste aparelho.</p>' +
    '<button class="btn sec" id="backup-agora">Guardar backup no servidor agora</button>' +
    '<div id="backups-lista"><p class="small">Conferindo backups guardados...</p></div>' +
    '<p class="small" id="backup-msg"></p>' +
    '<h3>Sincronização por aviso do Pluggy</h3>' +
    '<p class="small">Se você cadastrar webhook no Pluggy, use esta URL da sua cópia. Sem cadastro, a sincronização continua como hoje, ao abrir e pelo botão.</p>' +
    '<input id="webhook-url" readonly value="' + esc(location.origin + '/api/webhook/pluggy') + '">' +
    '<button class="btn sec" id="webhook-copiar">Copiar URL do webhook</button>' +
    '<p class="small" id="webhook-msg"></p>' +
    '<button class="btn sec" id="ver-tour">Ver tour de novo</button></div>';
}

async function listarBackups() {
  const el = $('#backups-lista');
  if (!el) return;
  try {
    const r = await apiSync('/api/backups');
    if (!r.backups?.length) { el.innerHTML = '<p class="small">Nenhum backup no servidor ainda.</p>'; return; }
    el.innerHTML = r.backups.map(b =>
      '<div class="linha"><div style="flex:1"><strong>' + esc(new Date(b.criadoEm).toLocaleString('pt-BR')) + '</strong>' +
      '<div class="small">' + b.movimentacoes + ' movimentações</div></div>' +
      '<button class="btn sec auto-restaurar" data-backup="' + b.id + '" style="width:auto;padding:6px 10px">Restaurar</button></div>'
    ).join('');
    document.querySelectorAll('.auto-restaurar').forEach(botao =>
      botao.addEventListener('click', async () => {
        if (!await confirmar('Restaurar este backup? Ele substitui os dados atuais deste aparelho.')) return;
        botao.disabled = true; botao.textContent = 'Aguarde...';
        try {
          const r2 = await apiSync('/api/backups/' + botao.dataset.backup);
          // Mantém as marcas para a restauração valer nos outros aparelhos.
          dados = { ...r2.dados, nuvem: dados.nuvem,
            planejamento: r2.dados.planejamento || dados.planejamento,
            automacoes: r2.dados.automacoes || dados.automacoes };
          await salvar();
          avisar('Backup restaurado com ' + movs().length + ' movimentações.');
          mesAtual = null; view = 'inicio'; render();
        } catch (e) {
          botao.disabled = false; botao.textContent = 'Restaurar';
          const msg = $('#backup-msg'); if (msg) msg.textContent = 'Não consegui restaurar: ' + e.message;
        }
      }));
  } catch (e) {
    el.innerHTML = '<p class="small">Não consegui listar backups: ' + esc(e.message) + '</p>';
  }
}
async function guardarBackupServidor(forcar) {
  const p = prefsAuto();
  const ultimo = p.ultimoBackupSemanal ? new Date(p.ultimoBackupSemanal).getTime() : 0;
  if (!forcar && Date.now() - ultimo < 7 * 86400000) return null;
  const r = await apiSync('/api/backups', { method: 'POST', body: JSON.stringify({
    dados: { config: dados.config, movimentacoes: dados.movimentacoes, terceiros: dados.terceiros || {},
      automacoes: { ...p, ultimaAplicacao: undefined },
      planejamento: dados.planejamento, apagadas: dados.apagadas } }) });
  p.ultimoBackupSemanal = new Date().toISOString();
  await salvar();
  return r;
}


function organizarAjustes() {
  if (view !== 'ajustes') return;
  const app = $('#app');
  if (!app || app.querySelector('.secao-ajustes')) return;
  const definicoes = [
    ['bancos', 'Bancos e sincronização', 'Contas conectadas e atualização pelos bancos', ['Sincronização com os bancos'], 'banco'],
    ['categorias', 'Categorias', 'Criar, renomear, cor e orçamento das categorias', ['Categorias'], 'etiqueta'],
    ['automacoes', 'Automações e alertas', 'Avisos, contas a pagar, boleto e webhook', ['Automações'], 'sino'],
    ['backup', 'Backup e exportação', 'Seus dados, importar histórico e exportar backup', ['Seus dados'], 'nuvem'],
    ['atualizacao', 'Atualização do app', 'Versão instalada e atualização automática', ['Atualização do app'], 'atualizar'],
    ['tour', 'Tour e ajuda', 'Instalar no iPhone e rever o tour guiado', ['Instalar no iPhone'], 'ajuda']
  ];
  const cards = [...app.querySelectorAll(':scope > .card:not(.fixo)')];
  if (!cards.length) return;
  const busca = document.createElement('label');
  busca.className = 'busca-cx';
  busca.innerHTML = ic('busca') + '<input id="ajustes-busca" type="search" aria-label="Buscar em Você" ' +
    'placeholder="Buscar: backup, categoria, tour...">';
  (app.querySelector(':scope > .fixo') || app.firstChild).after(busca);
  const secoes = {};
  for (const [id, titulo, resumo, , icone] of definicoes) {
    const secao = document.createElement('div');
    secao.className = 'card secao-ajustes';
    secao.dataset.secao = id;
    secao.dataset.busca = normDesc(titulo + ' ' + resumo);
    secao.innerHTML = '<button type="button" class="secao-cabecalho" data-abrir-secao="' + id + '" aria-expanded="false">' +
      ladrilho(icone, '', 'mudo') + '<span><strong>' + titulo + '</strong><br><span class="small">' + resumo + '</span></span>' +
      '<span class="seta" aria-hidden="true"></span></button>' +
      '<div class="secao-corpo" id="secao-' + id + '" hidden></div>';
    secoes[id] = secao;
    app.appendChild(secao);
  }
  for (const card of cards) {
    const tituloCard = card.querySelector('h2')?.textContent?.trim() || '';
    const def = definicoes.find(d => d[3].includes(tituloCard));
    const destino = def ? secoes[def[0]].querySelector('.secao-corpo') : secoes.automacoes.querySelector('.secao-corpo');
    card.classList.remove('card');
    destino.appendChild(card);
  }
  const verTour = app.querySelector('#ver-tour');
  if (verTour) secoes.tour.querySelector('.secao-corpo').appendChild(verTour);
  // Seção sem conteúdo some; na pessoal não há cartão de atualização.
  for (const secao of Object.values(secoes)) {
    if (!secao.querySelector('.secao-corpo').children.length) secao.remove();
  }
  const abrir = id => {
    app.querySelectorAll('.secao-ajustes').forEach(secao => {
      const corpo = secao.querySelector('.secao-corpo');
      const deveAbrir = secao.dataset.secao === id && corpo.hidden;
      corpo.hidden = !deveAbrir;
      secao.querySelector('.secao-cabecalho').setAttribute('aria-expanded', deveAbrir);
    });
  };
  app.querySelectorAll('[data-abrir-secao]').forEach(botao =>
    botao.addEventListener('click', () => abrir(botao.dataset.abrirSecao)));
  $('#ajustes-busca')?.addEventListener('input', ev => {
    const termo = normDesc(ev.currentTarget.value || '');
    if (!termo) {
      app.querySelectorAll('.secao-ajustes').forEach(s => { s.style.display = ''; });
      return;
    }
    let primeira = null;
    app.querySelectorAll('.secao-ajustes').forEach(secao => {
      const corpoTexto = normDesc(secao.textContent || '');
      const bate = secao.dataset.busca.includes(termo) || corpoTexto.includes(termo);
      secao.style.display = bate ? '' : 'none';
      if (bate && !primeira) primeira = secao.dataset.secao;
    });
    if (primeira) {
      app.querySelectorAll('.secao-ajustes').forEach(secao => {
        secao.querySelector('.secao-corpo').hidden = secao.dataset.secao !== primeira;
        secao.querySelector('.secao-cabecalho').setAttribute('aria-expanded', secao.dataset.secao === primeira);
      });
    }
  });
}

const secoesPlanejar = new Set();
// Cada bloco do Planejamento vira uma seção recolhível; lembra o que está aberto.
function organizarPlanejar() {
  if (view !== 'planejar') return;
  const card = $('#meta-criar')?.closest('.card');
  if (!card || card.querySelector('details')) return;
  for (const h of [...card.querySelectorAll(':scope > h3')]) {
    const titulo = h.textContent.trim();
    const bloco = document.createElement('details');
    bloco.className = 'bloco';
    bloco.open = secoesPlanejar.has(titulo);
    const cabecalho = document.createElement('summary');
    cabecalho.textContent = titulo;
    bloco.appendChild(cabecalho);
    while (h.nextSibling && h.nextSibling.nodeName !== 'H3') bloco.appendChild(h.nextSibling);
    h.replaceWith(bloco);
    bloco.addEventListener('toggle', () =>
      bloco.open ? secoesPlanejar.add(titulo) : secoesPlanejar.delete(titulo));
  }
}
function ligarAutomacoes() {
  organizarAjustes();
  organizarPlanejar();
  $('#composicao-detalhes-btn')?.addEventListener('click', (ev) => {
    const det = $('#composicao-detalhes');
    if (!det) return;
    det.hidden = !det.hidden;
    ev.currentTarget.textContent = det.hidden ? 'Ver detalhes' : 'Esconder detalhes';
  });
  $('#neutros-ver')?.addEventListener('click', (ev) => {
    const lista = $('#neutros-lista');
    if (!lista) return;
    lista.hidden = !lista.hidden;
    ev.currentTarget.textContent = lista.hidden
      ? 'Conferir os neutros do mês' : 'Esconder os neutros do mês';
  });
  document.querySelectorAll('.mov-neutro').forEach(el =>
    el.addEventListener('click', () => editarMov(el.dataset.id)));
  ligarCompartilhado();
  ligarCategorias();
  ligarPlanejamento();
  $('#ver-tour')?.addEventListener('click', () => iniciarTour(true));
  document.querySelectorAll('.auto-ignorar').forEach(b =>
    b.addEventListener('click', async () => {
      prefsAuto().avisosIgnorados.push(b.dataset.aviso);
      await salvar(); render();
    }));
  $('#cartao-no-vencimento')?.addEventListener('change', async ev => {
    dados.config.cartaoNoVencimento = ev.currentTarget.checked;
    await salvar(); render();
  });
  $('#salario-quinto-dia')?.addEventListener('change', async ev => {
    dados.config.salarioQuintoDiaUtil = ev.currentTarget.checked;
    await salvar(); render();
  });
  $('#parcelas-no-mes')?.addEventListener('change', async ev => {
    dados.config.parcelasNoMes = ev.currentTarget.checked;
    await salvar(); await reclassificarAutomaticas(); render();
  });
  const caixa = $('#auto-atualizacao');
  if (caixa) caixa.addEventListener('change', async () => {
    prefsAuto().atualizacaoAutomatica = caixa.checked;
    await salvar();
    avisar(caixa.checked
      ? 'Atualização automática ligada, como já vem por padrão. Ao abrir, se houver versão nova e o token estiver ativado, o app atualiza sozinho e avisa.'
      : 'Atualização automática desligada. Volta a ser só pelo botão.');
  });
  $('#voltar-versao')?.addEventListener('click', async (ev) => {
    const botao = ev.currentTarget;
    const tela = prefsAuto().telaAnterior;
    const versao = tela || prefsAuto().versaoAnterior;
    if (!versao || !await confirmar('Voltar para a versão ' + versao + '? Dados e conexões ficam.')) return;
    botao.disabled = true; botao.textContent = 'Aguarde, voltando...';
    try {
      if (tela) {
        // Só a tela mudou: volta travando a tela anterior, sem token.
        await travarTela(tela);
        prefsAuto().telaAnterior = null; await salvar();
        avisar('A tela volta para a versão ' + tela + ' e fica travada nela. Feche e reabra o app. Para seguir a mais nova de novo, use Você, Atualização do app.');
        return;
      }
      const r = await apiSync('/api/voltar', { method: 'POST', body: JSON.stringify({ versao }), prazo: 180000 });
      prefsAuto().atualizacaoAutomatica = false; prefsAuto().versaoAnterior = null;
      await salvar();
      avisar('Versão ' + r.para + ' publicada de volta. A atualização automática foi desligada. Feche e reabra o app.');
    } catch (e) {
      botao.disabled = false;
      avisar('Não consegui voltar: ' + e.message);
    }
  });
  $('#desfazer-retroativo')?.addEventListener('click', async (ev) => {
    ev.currentTarget.disabled = true; ev.currentTarget.textContent = 'Aguarde...';
    const n = await desfazerRetroativo();
    avisar(n + ' movimentações voltaram à classificação anterior.');
    render();
  });
  $('#boleto-ler')?.addEventListener('click', () => {
    const texto = $('#boleto-texto').value;
    const msg = $('#boleto-msg');
    const achado = extrairBoleto(texto);
    if (!achado.valor || !achado.vencimento) {
      msg.textContent = 'Não achei ' + (!achado.valor ? 'o valor' : 'o vencimento') +
        ' nesse texto. Confira se colou o boleto inteiro, ou lance na mão pelo Novo lançamento.';
      return;
    }
    const dlg = abrirDlg('<h3>Conta a pagar</h3>' +
      '<label>Descrição</label><input id="cp-desc" value="' + esc(achado.descricao) + '">' +
      '<label>Valor (R$)</label><input id="cp-valor" type="number" step="0.01" min="0" value="' + achado.valor.toFixed(2) + '">' +
      '<label>Vencimento</label><input id="cp-venc" type="date" value="' + achado.vencimento + '">' +
      '<button class="btn" id="cp-salvar">Salvar conta a pagar</button>' +
      '<button class="btn sec" id="cp-fechar">Cancelar</button>');
    $('#cp-fechar', dlg).onclick = fecharDlg;
    $('#cp-salvar', dlg).onclick = async () => {
      const valor = parseFloat($('#cp-valor', dlg).value);
      if (!($('#cp-desc', dlg).value.trim()) || !(valor > 0) || !$('#cp-venc', dlg).value) {
        avisar('Confira descrição, valor e vencimento.'); return;
      }
      prefsAuto().contasPagar.push({ id: 'cp-' + Date.now(),
        descricao: $('#cp-desc', dlg).value.trim(), valor,
        vencimento: $('#cp-venc', dlg).value, paga: false });
      await salvar(); fecharDlg(); render();
      avisar('Conta a pagar salva. Ela entra nos avisos e na previsão do mês.');
    };
  });
  document.querySelectorAll('.auto-pagar').forEach(b =>
    b.addEventListener('click', async () => {
      const conta = prefsAuto().contasPagar.find(c => String(c.id) === String(b.dataset.conta));
      if (!conta || !await confirmar('Marcar "' + conta.descricao + '" como paga e lançar a despesa de hoje?')) return;
      conta.paga = true;
      dados.movimentacoes.push({ id: 'manual-' + Date.now(), date: hojeISO(),
        desc: conta.descricao, amount: -Math.abs(conta.valor),
        account: contas()[0]?.id || 'manual', category: 'outros', kind: 'expense', parc: null });
      await salvar(); render();
    }));
  $('#backup-agora')?.addEventListener('click', async (ev) => {
    const botao = ev.currentTarget;
    const msg = $('#backup-msg');
    botao.disabled = true; botao.textContent = 'Aguarde, guardando...';
    try {
      await guardarBackupServidor(true);
      if (msg) msg.textContent = 'Backup guardado no servidor agora.';
      listarBackups();
    } catch (e) {
      if (msg) msg.textContent = 'Não consegui guardar o backup: ' + e.message;
    } finally {
      botao.disabled = false; botao.textContent = 'Guardar backup no servidor agora';
    }
  });
  if ($('#backups-lista')) listarBackups();
  $('#webhook-copiar')?.addEventListener('click', async () => {
    const campo = $('#webhook-url');
    try { await navigator.clipboard.writeText(campo.value); $('#webhook-msg').textContent = 'URL copiada.'; }
    catch { campo.select(); $('#webhook-msg').textContent = 'Selecione e copie a URL acima.'; }
  });
}

async function atualizacaoAutomaticaAoAbrir() {
  if (typeof verificarAtualizacao !== 'function' || !dados || !navigator.onLine) return;
  // A tela chega sozinha da versão oficial: avisa uma vez quando ela mudou.
  const vista = prefsAuto().telaVista;
  if (vista !== VERSAO_APP) {
    if (vista && compararVersoesApp(VERSAO_APP, vista) > 0) {
      prefsAuto().telaAnterior = vista;
      mostrarToast('App atualizado para a versão ' + VERSAO_APP +
        '. Dá para voltar à ' + vista + ' nas Automações.');
      setTimeout(esconderToast, 9000);
    }
    prefsAuto().telaVista = VERSAO_APP;
    await salvar();
  }
  if (!prefsAuto().atualizacaoAutomatica) return;
  try {
    const r = await apiSync('/api/atualizacao');
    // Só publica quando a versão nova mexe no servidor.
    if (!(r.precisaServidor ?? r.temNova) || !r.configurado) return;
    const ultimaTentativa = prefsAuto().tentativaAtualizacaoEm
      ? new Date(prefsAuto().tentativaAtualizacaoEm).getTime() : 0;
    if (prefsAuto().tentativaAtualizacao === r.versaoDisponivel
        && Date.now() - ultimaTentativa < 24 * 3600000) return;
    prefsAuto().tentativaAtualizacao = r.versaoDisponivel;
    prefsAuto().tentativaAtualizacaoEm = new Date().toISOString();
    prefsAuto().versaoAnterior = r.versaoAtual;
    await salvar();
    mostrarToast('Atualizando o app para a versão ' + r.versaoDisponivel + '...');
    const resultado = await apiSync('/api/atualizar', { method: 'POST', body: '{}', prazo: 180000 });
    esconderToast();
    if (resultado.atualizado) {
      prefsAuto().ultimoErroAtualizacao = null; await salvar();
      mostrarToast('App atualizado para a versão ' + resultado.para +
        '. Feche e reabra para usar; dá para voltar à ' + r.versaoAtual + ' em Você, Automações e alertas.');
      setTimeout(esconderToast, 9000);
    }
  } catch (e) {
    esconderToast();
    console.warn('atualização automática não concluída:', e.message);
    // Guarda o motivo para os Ajustes mostrarem, em vez de falhar calado.
    if (dados) { prefsAuto().ultimoErroAtualizacao = String(e.message || '').slice(0, 300); await salvar(); }
  }
}



