/* ---------- diálogos: corrigir e lançar ---------- */
function abrirDlg(html) {
  const dlg = $('#dlg');
  dlg.innerHTML = html;
  if (!dlg.open) dlg.showModal();
  // O navegador guarda a rolagem da janela anterior; conteúdo novo começa do topo.
  dlg.scrollTop = 0;
  return dlg;
}
function fecharDlg() { $('#dlg').close(); }

function editarMov(id) {
  const m = movs().find(x => String(x.id) === String(id));
  if (!m) return;
  const optsCat = categorias().map(c =>
    `<option value="${esc(c.id)}" ${m.category===c.id?'selected':''}>${esc(c.name)}</option>`).join('');
  const dlg = abrirDlg(`
    <div class="ficha-topo"><div><h3>${esc(m.desc || '(sem descrição)')}</h3>
      <div class="sub">${esc(String(m.date).split('-').reverse().join('/'))} · ${esc(nomeConta(m.account))} · ${esc(nomeCat(m.category))}</div></div>
      <strong>${fmt(+m.amount||0)}</strong></div>
    ${m._dividido ? `<p class="small pos">Dividido com ${esc(m._dividido)}</p>` : ''}
    ${m.kind === 'expense' ? `<h4>Dividir com</h4><div id="e-escolha"></div>
      <button class="btn" id="e-enviar" hidden>Dividir</button>` : ''}
    <details class="bloco" ${m.kind === 'expense' ? '' : 'open'}><summary>Editar categoria, meta ou apagar</summary>
    <label>Categoria</label>
    <select id="e-cat">${optsCat}</select>
    <label>Tipo</label>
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
      if (m._dividido && !confirm('Este gasto já foi dividido com ' + m._dividido + '. Dividir de novo?')) return;
      enviar.disabled = true;
      try {
        const nomes = nomesDaEscolha(escolha);
        const aviso = await enviarDivisao({ desc: m.desc, data: m.date, total }, escolha);
        m._dividido = nomes; await salvar(); fecharDlg(); render();
        mostrarToast(aviso); setTimeout(esconderToast, 6000);
      } catch (e) { enviar.disabled = false; alert(e.message); }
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
    if (semelhantes.length && confirm('Aplicar esta correção também às ' + semelhantes.length +
        ' movimentações parecidas com a mesma descrição? Dá para desfazer nos Ajustes.')) {
      const mudaram = await aplicarRetroativo(m, m.category, m.kind);
      alert(mudaram + ' movimentações parecidas foram corrigidas junto.');
    }
    render();
  };
  $('#e-meta', dlg).onclick = async () => {
    const metas = planejamento().metas;
    if (!metas.length) { alert('Crie uma meta primeiro em Planejar.'); return; }
    const escolha = prompt('Aporte para qual meta?\n' + metas.map((x, i) => (i + 1) + '. ' + x.nome).join('\n'));
    if (escolha === null) return;
    const meta = metas[+(escolha.trim() || 1) - 1];
    if (!meta) return;
    try {
      const pr = aportarMeta(meta.id, Math.abs(+m.amount || 0), m.desc);
      await salvar(); fecharDlg(); render();
      alert('Aporte registrado em ' + meta.nome + ': ' + fmt(pr.guardado) + ' guardado.');
    } catch (e) { alert(e.message); }
  };
  $('#e-dividir', dlg).onclick = async () => {
    const nomes = prompt('Dividir com quem? Separe os nomes por vírgula. Sua parte entra na conta.');
    if (!nomes) return;
    try {
      const divisao = dividirDespesa(m, nomes.split(','));
      await salvar(); fecharDlg(); view = 'planejar'; render();
      alert('Despesa dividida: cota de ' + fmt(divisao.cota) + ' por pessoa. Texto de cobrança pronto em Planejar.');
    } catch (e) { alert(e.message); }
  };
  $('#e-apagar', dlg).onclick = async () => {
    if (!confirm('Apagar esta movimentação?')) return;
    dados.apagadas = [...(dados.apagadas || []), String(id)];
    dados.movimentacoes = movs().filter(x => String(x.id) !== String(id));
    await salvar(); fecharDlg(); render();
  };
}

function novoLancamento() {
  const hoje = hojeISO();
  const optsConta = contas().map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
  const optsCat = categorias().map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
  const dlg = abrirDlg(`
    <h3>Novo lançamento</h3>
    <div class="sub">Para gasto em dinheiro, Pix fora do extrato ou ajuste manual.</div>
    <label>Descrição</label><input id="n-desc" placeholder="Ex.: feira, Pix para...">
    <label>Valor (R$)</label><input id="n-valor" type="number" inputmode="decimal" step="0.01" min="0" placeholder="0,00">
    <label>Data</label><input id="n-data" type="date" value="${hoje}">
    <label>Conta</label><select id="n-conta">${optsConta}</select>
    <label>Categoria</label><select id="n-cat">${optsCat}</select>
    <label>Tipo</label>
    <select id="n-kind">
      <option value="expense">Despesa</option>
      <option value="income">Receita</option>
      <option value="neutral">Neutro</option>
    </select>
    <label>Foto do comprovante (opcional, fica guardada no lançamento)</label>
    <input id="n-foto" type="file" accept="image/*">
    <img id="n-foto-previa" alt="" style="max-width:100%;border-radius:12px;display:none">
    <p class="small">A foto é comprovante; o app não lê valor nem descrição dela, confira os campos acima.</p>
    <button class="btn" id="n-salvar">Lançar</button>
    <button class="btn sec" id="n-fechar">Fechar</button>`);
  $('#n-fechar', dlg).onclick = fecharDlg;
  let comprovante = null;
  $('#n-foto', dlg).addEventListener('change', () => {
    const arquivo = $('#n-foto', dlg).files?.[0];
    if (!arquivo) return;
    if (arquivo.size > 900000) { alert('Foto grande demais para guardar no lançamento. Use uma foto menor.'); return; }
    const leitor = new FileReader();
    leitor.onload = () => { comprovante = leitor.result;
      const previa = $('#n-foto-previa', dlg); previa.src = comprovante; previa.style.display = 'block'; };
    leitor.readAsDataURL(arquivo);
  });
  $('#n-salvar', dlg).onclick = async () => {
    const desc = $('#n-desc', dlg).value.trim();
    const valor = parseFloat($('#n-valor', dlg).value.replace(',', '.'));
    if (!desc || !(valor > 0)) { alert('Preencha descrição e valor.'); return; }
    const kind = $('#n-kind', dlg).value;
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

