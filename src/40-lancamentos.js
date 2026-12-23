/* ---------- diálogos: corrigir e lançar ---------- */
function abrirDlg(html) {
  const dlg = $('#dlg');
  // Fechar sempre à mão, no topo, mesmo em janela mais alta que a tela.
  dlg.innerHTML = '<div class="dlg-x-cx"><button type="button" class="dlg-x" aria-label="Fechar">' + ic('x') + '</button></div>' + html;
  dlg.querySelector?.('.dlg-x')?.addEventListener('click', fecharDlg);
  if (!dlg.open) dlg.showModal();
  // O foco fica na janela, não no primeiro botão: nada aparece destacado sem a pessoa ter
  // escolhido, e o leitor de tela começa a ler do título.
  dlg.focus?.({ preventScroll: true });
  // O navegador guarda a rolagem da janela anterior; conteúdo novo começa do topo.
  dlg.scrollTop = 0;
  return dlg;
}
function fecharDlg() { $('#dlg').close(); }
/* ---------- avisos e perguntas do próprio app, no lugar das caixas do sistema ---------- */
// Uma por vez: a seguinte espera a anterior fechar.
let filaJanela2 = Promise.resolve();
function janela2(corpo, botoes, aoResponder, fechado) {
  const mostrar = () => new Promise(resolve => {
    const d = $('#dlg2');
    if (!d?.showModal) return resolve(fechado);
    d.innerHTML = corpo + '<div class="acoes2">' + botoes + '</div>';
    let resp = fechado;
    const campo = d.querySelector('input,textarea');
    const sim = () => { resp = aoResponder(campo); d.close(); };
    d.querySelector('[data-r="sim"]')?.addEventListener('click', sim);
    d.querySelector('[data-r="nao"]')?.addEventListener('click', () => d.close());
    if (campo?.tagName === 'INPUT') campo.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); sim(); } });
    // Toque fora da janela fecha, como Cancelar.
    d.onclick = ev => {
      if (ev.target !== d) return;
      const r = d.getBoundingClientRect();
      if (ev.clientY < r.top || ev.clientY > r.bottom || ev.clientX < r.left || ev.clientX > r.right) d.close();
    };
    d.addEventListener('close', () => resolve(resp), { once: true });
    d.showModal();
    if (campo) { campo.focus(); campo.select?.(); } else d.focus?.({ preventScroll: true });
  });
  const p = filaJanela2.then(mostrar, mostrar);
  filaJanela2 = p.catch(() => {});
  return p;
}
const textoJanela2 = msg => '<p class="dlg2-texto">' + esc(msg) + '</p>';
const avisar = msg => janela2(textoJanela2(msg), '<button type="button" class="btn" data-r="sim">OK</button>', () => undefined, undefined);
const confirmar = (msg, rotulo) => janela2(textoJanela2(msg),
  '<button type="button" class="btn sec" data-r="nao">Cancelar</button><button type="button" class="btn" data-r="sim">' + esc(rotulo || 'Confirmar') + '</button>',
  () => true, false);
const perguntar = (msg, valor) => janela2(textoJanela2(msg) + '<input aria-label="Resposta" value="' + esc(valor || '') + '">',
  '<button type="button" class="btn sec" data-r="nao">Cancelar</button><button type="button" class="btn" data-r="sim">OK</button>',
  campo => campo.value, null);
const copiarNaMao = texto => janela2(textoJanela2('Não consegui copiar sozinho. Selecione e copie o texto:') +
  '<textarea readonly rows="5" aria-label="Texto para copiar">' + esc(texto) + '</textarea>',
  '<button type="button" class="btn" data-r="sim">Fechar</button>', () => undefined, undefined);

function editarMov(id) {
  const m = movs().find(x => String(x.id) === String(id));
  if (!m) return;
  const optsCat = categorias().map(c =>
    `<option value="${esc(c.id)}" ${m.category===c.id?'selected':''}>${esc(c.name)}</option>`).join('');
  const dlg = abrirDlg(`
    <div class="ficha-topo">${ladrilhoMov(m)}<div><h3>${esc(descBonita(m.desc) || '(sem descrição)')}</h3>
      <div class="sub">${esc(String(m.date).split('-').reverse().join('/'))} · ${esc(nomeConta(m.account))} · ${esc(nomeCat(m.category))}</div></div>
      <strong>${fmt(+m.amount||0)}</strong></div>
    ${m._dividido ? `<p class="small pos">Dividido com ${esc(m._dividido)}${m._parteMinha != null ? ' · sua parte ' + fmt(+m._parteMinha) + ' (é o que conta no mês)' : ''}</p>` : ''}
    ${m._acertoDe ? `<p class="small">Acerto de ${esc(m._acertoDe)} no Dividir: não conta como receita, porque o gasto dividido já conta só a sua parte.</p>` : ''}
    ${m.kind === 'expense' ? `<div class="rotulo">Dividir com</div><div id="e-escolha"></div>
      <button class="btn" id="e-enviar" hidden>Dividir</button>` : ''}
    <details class="bloco" ${m.kind === 'expense' ? '' : 'open'}><summary>Editar categoria, meta ou apagar</summary>
    <label for="e-cat">Categoria</label>
    <select id="e-cat">${optsCat}</select>
    <label for="e-kind">Tipo</label>
    <select id="e-kind">
      <option value="expense" ${m.kind==='expense'?'selected':''}>Despesa</option>
      <option value="income" ${m.kind==='income'?'selected':''}>Receita</option>
      <option value="neutral" ${m.kind==='neutral'?'selected':''}>Neutro (fatura, transferência própria)</option>
    </select>
    <button class="btn" id="e-salvar">Salvar correção</button>
    <button class="btn sec" id="e-meta">Marcar como aporte de meta</button>
    <button class="btn sec" id="e-dividir">Dividir com quem não usa o app</button>
    <button class="btn danger" id="e-apagar">Apagar movimentação</button>
    </details>
    <button class="btn sec" id="e-fechar">Fechar</button>`);
  const caixa = $('#e-escolha', dlg);
  if (caixa) {
    const escolha = escolhaNova(), total = Math.abs(+m.amount || 0), enviar = $('#e-enviar', dlg);
    ligarEscolha(caixa, escolha, () => total, () => { enviar.hidden = !partesDivisao(total, escolha).n; });
    enviar.textContent = 'Dividir ' + fmt(total);
    enviar.onclick = async () => {
      if (m._dividido && !await confirmar('Este gasto já foi dividido com ' + m._dividido + '. Dividir de novo?')) return;
      enviar.disabled = true;
      try {
        const nomes = nomesDaEscolha(escolha), marca = parteDividida(m, escolha, total);
        const aviso = await enviarDivisao({ desc: m.desc, data: m.date, total }, escolha);
        marcarDividida(m, nomes, marca); await salvar(); fecharDlg(); render();
        mostrarToast(aviso); setTimeout(esconderToast, 6000);
      } catch (e) { enviar.disabled = false; avisar(e.message); }
    };
  }
  $('#e-fechar', dlg).onclick = fecharDlg;
  $('#e-salvar', dlg).onclick = async () => {
    m.category = $('#e-cat', dlg).value;
    m.kind = $('#e-kind', dlg).value;
    m._manual = true; m._autoKind = false;
    // Aprende a regra para descrições iguais, como no painel original.
    dados.config.catRules = dados.config.catRules || {};
    dados.config.catRules[normDesc(m.desc)] = m.category;
    await salvar(); fecharDlg();
    const semelhantes = parecidasCom(m).filter(x => x.category !== m.category || x.kind !== m.kind);
    if (semelhantes.length && await confirmar('Aplicar esta correção também às ' + semelhantes.length +
        ' movimentações parecidas com a mesma descrição? Dá para desfazer em Você, Automações e alertas.')) {
      const mudaram = await aplicarRetroativo(m, m.category, m.kind);
      avisar(mudaram + ' movimentações parecidas foram corrigidas junto.');
    }
    render();
  };
  $('#e-meta', dlg).onclick = async () => {
    const metas = planejamento().metas;
    if (!metas.length) { avisar('Crie uma meta primeiro em Planejar.'); return; }
    const escolha = await perguntar('Aporte para qual meta?\n' + metas.map((x, i) => (i + 1) + '. ' + x.nome).join('\n'));
    if (escolha === null) return;
    const meta = metas[+(escolha.trim() || 1) - 1];
    if (!meta) return;
    try {
      const pr = aportarMeta(meta.id, Math.abs(+m.amount || 0), m.desc);
      await salvar(); fecharDlg(); render();
      avisar('Aporte registrado em ' + meta.nome + ': ' + fmt(pr.guardado) + ' guardado.');
    } catch (e) { avisar(e.message); }
  };
  $('#e-dividir', dlg).onclick = async () => {
    const nomes = await perguntar('Dividir com quem? Separe os nomes por vírgula. Sua parte entra na conta.');
    if (!nomes) return;
    try {
      const divisao = dividirDespesa(m, nomes.split(','));
      await salvar(); fecharDlg(); irPara('planejar');
      avisar('Despesa dividida: cota de ' + fmt(divisao.cota) + ' por pessoa. Texto de cobrança pronto em Planejar.');
    } catch (e) { avisar(e.message); }
  };
  $('#e-apagar', dlg).onclick = async () => {
    if (!await confirmar('Apagar esta movimentação?')) return;
    dados.apagadas = [...(dados.apagadas || []), String(id)];
    dados.movimentacoes = movs().filter(x => String(x.id) !== String(id));
    await salvar(); fecharDlg(); render();
  };
}

// pre: descrição e valor já conhecidos (por exemplo, o total lido de um cupom).
function novoLancamento(pre) {
  const hoje = hojeISO();
  const optsConta = contas().map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
  const optsCat = categorias().map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
  const tipo = (id, nome, on) => `<button type="button" data-kind="${id}" aria-pressed="${on}">${nome}</button>`;
  const dlg = abrirDlg(`
    <h3>Novo lançamento</h3>
    <div class="sub">Para gasto em dinheiro, Pix fora do extrato ou ajuste manual.</div>
    <label class="valorzao"><span>R$</span><input id="n-valor" type="number" inputmode="decimal" step="0.01" min="0" placeholder="0,00"
      aria-label="Valor" value="${pre?.valor > 0 ? (+pre.valor).toFixed(2) : ''}"></label>
    <div class="seg" role="group" aria-label="Tipo" id="n-tipo">${tipo('expense', 'Despesa', true)}${tipo('income', 'Receita', false)}${tipo('neutral', 'Neutro', false)}</div>
    <label for="n-desc">Descrição</label><input id="n-desc" placeholder="Ex.: feira, Pix para..." value="${esc(pre?.desc || '')}">
    <div class="filtros"><div><label for="n-data">Data</label><input id="n-data" type="date" value="${hoje}"></div>
      <div><label for="n-conta">Conta</label><select id="n-conta">${optsConta}</select></div></div>
    <label for="n-cat">Categoria</label><select id="n-cat">${optsCat}</select>
    <details class="bloco"><summary>Foto do comprovante (opcional)</summary>
      <input id="n-foto" type="file" accept="image/*" aria-label="Foto do comprovante">
      <img id="n-foto-previa" alt="" hidden>
      <p class="small">A foto fica guardada no lançamento como comprovante; o app não lê valor nem descrição dela, confira os campos acima.</p></details>
    <button class="btn" id="n-salvar">Lançar</button>
    <button class="btn sec" id="n-fechar">Fechar</button>`);
  $('#n-fechar', dlg).onclick = fecharDlg;
  ajustarValorzao($('#n-valor', dlg));
  $('#n-valor', dlg).addEventListener('input', ev => ajustarValorzao(ev.target));
  let comprovante = null, kind = 'expense';
  $('#n-tipo', dlg).onclick = ev => {
    const b = ev.target.closest('[data-kind]');
    if (!b) return;
    kind = b.dataset.kind;
    $('#n-tipo', dlg).querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b));
  };
  $('#n-foto', dlg).addEventListener('change', () => {
    const arquivo = $('#n-foto', dlg).files?.[0];
    if (!arquivo) return;
    if (arquivo.size > 900000) { avisar('Foto grande demais para guardar no lançamento. Use uma foto menor.'); return; }
    const leitor = new FileReader();
    leitor.onload = () => { comprovante = leitor.result;
      const previa = $('#n-foto-previa', dlg); previa.src = comprovante; previa.hidden = false; };
    leitor.readAsDataURL(arquivo);
  });
  $('#n-salvar', dlg).onclick = async () => {
    const desc = $('#n-desc', dlg).value.trim();
    const valor = parseFloat($('#n-valor', dlg).value.replace(',', '.'));
    if (!desc || !(valor > 0)) { avisar('Preencha descrição e valor.'); return; }
    dados.movimentacoes.push({
      id: 'manual-' + Date.now(),
      date: $('#n-data', dlg).value || hoje,
      desc, amount: kind === 'income' ? valor : -valor,
      account: $('#n-conta', dlg).value,
      category: $('#n-cat', dlg).value,
      kind, parc: null, comprovante
    });
    mesAtual = ($('#n-data', dlg).value || hoje).slice(0,7);
    await salvar(); fecharDlg(); render();
  };
}
