/* ---------- compartilhado tipo Splitwise (v2.0) ----------
   Dividir gasto com outra pessoa que também usa o Financeiro.
   Pareamento por código, aviso automático entre os apps e saldo
   líquido de quem deve para quem. Só o gasto marcado atravessa. */
function htmlCompartilhadoInicio() {
  const c = dados?.compartilhadoResumo;
  if (!c || !c.parceiros?.length) return '';
  const pend = c.parceiros.filter(p => p.ativo && p.saldo !== 0);
  const fila = (c.fila || []).length;
  if (!pend.length && !fila) return '';
  return '<div class="card"><h2>Compartilhado</h2>' +
    pend.map(p => '<div class="linha"><div style="flex:1"><strong>' + esc(p.nome) + '</strong>' +
      '<div class="small">' + (p.saldo > 0
        ? 'deve para você ' + fmt(p.saldo)
        : 'você deve ' + fmt(-p.saldo) + ' para ' + esc(p.nome)) +
      (p.pendentes ? ' · ' + p.pendentes + ' gasto(s) em aberto' : '') + '</div></div></div>').join('') +
    (fila ? '<p class="small amb">' + fila + ' aviso(s) aguardando envio para o outro app. ' +
      'Ele reenvia sozinho; em Planejar, Compartilhado, dá para tentar agora.</p>' : '') +
    '<p class="small">Detalhes, histórico e acerto em Planejar, Compartilhado.</p></div>';
}
function htmlCompartilhadoAjustes() {
  return '<div class="card" id="comp-card"><h2>Compartilhado</h2>' +
    '<p class="small">Divida gastos com outra pessoa que também usa o Financeiro, ' +
    'tipo Splitwise: você marca o gasto como dividido, o app dela recebe o aviso sozinho ' +
    'e os dois veem quem deve para quem. Só atravessa o gasto que você marcar: ' +
    'descrição, valor, data e as partes. Nada de extrato, conta ou cartão.</p>' +
    '<div id="comp-conteudo"><p class="small">Carregando compartilhado...</p></div></div>';
}
async function atualizarCompartilhado(reRender) {
  try {
    const r = await apiSync('/api/compartilhado/estado?t=' + Date.now());
    dados.compartilhadoResumo = r;
    await salvar();
    await conferirPixCompartilhado(r);
    if (reRender) render();
    return r;
  } catch (e) { return null; }
}
async function conferirPixCompartilhado(resumo) {
  // Baixa automática: Pix recebido com nome do parceiro e valor igual ao
  // saldo ou a uma parte em aberto, sem ambiguidade. Ambíguo não baixa.
  const baixados = new Set(dados.compartilhadoPixBaixados || []);
  for (const p of (resumo.parceiros || []).filter(x => x.ativo && x.saldo > 0)) {
    const nomeNorm = normDesc(p.nome);
    const partes = nomeNorm.split(' ').filter(t => t.length > 2);
    const desde = (resumo.eventos || []).filter(e => e.parceiroId === p.id && e.tipo === 'gasto'
      && e.status === 'pendente').map(e => e.data).sort()[0] || '';
    if (!partes.length) continue;
    const candidatos = movs().filter(m => (+m.amount || 0) > 0 && !baixados.has(String(m.id))
      && /pix/i.test(m.desc || '') && m.date >= desde
      && partes.every(t => normDesc(m.desc).includes(t))
      && Math.abs((+m.amount || 0) - p.saldo) < 0.01);
    if (candidatos.length !== 1) continue;
    const m = candidatos[0];
    try {
      const r = await apiSync('/api/compartilhado/acerto-pix', { method: 'POST',
        body: JSON.stringify({ parceiroId: p.id, valor: +m.amount, data: m.date,
          origemMovId: String(m.id) }) });
      baixados.add(String(m.id));
      dados.compartilhadoPixBaixados = [...baixados];
      dados.compartilhadoResumo = r.resumo;
      await salvar();
      mostrarToast('Pix de ' + p.nome + ' baixou o compartilhado: ' + fmt(+m.amount) + '.');
      setTimeout(esconderToast, 7000);
    } catch {}
  }
}
function textoAcertoCompartilhado(p) {
  return p.saldo > 0
    ? 'Oi, ' + p.nome + '! Fechando nossas contas divididas no Financeiro, ficou ' +
      fmt(p.saldo) + ' para você me mandar no Pix quando puder. Obrigado!'
    : 'Oi, ' + p.nome + '! Fechando nossas contas divididas no Financeiro, eu te devo ' +
      fmt(-p.saldo) + '. Te mando no Pix.';
}
function limparCodigoPareamento(bruto) {
  let texto = String(bruto || '').replace(/\s+/g, '');
  const link = texto.match(/[?&]parear=([^&]+)/);
  if (link) {
    try { texto = decodeURIComponent(link[1]); } catch { texto = link[1]; }
  }
  return texto;
}
async function ligarCompartilhado() {
  const caixa = $('#comp-conteudo');
  if (!caixa) return;
  const r = await atualizarCompartilhado(false);
  if (!r) { caixa.innerHTML = '<p class="small">Não consegui carregar o compartilhado agora. ' +
    'Confira a internet e reabra os Ajustes.</p>'; return; }
  const ativos = r.parceiros.filter(p => p.ativo);
  caixa.innerHTML =
    '<h3>1. Parear com alguém</h3>' +
    '<p class="small">Um gera o código e manda para o outro colar. Vale 24 horas, uma vez só. ' +
    'Depois disso os avisos vão sozinhos, sem código de novo.</p>' +
    '<label>Seu nome, como a outra pessoa vai ver</label>' +
    '<input id="comp-meu-nome" placeholder="Ex.: seu nome" value="' + esc(dados.compartilhadoNome || '') + '">' +
    '<button class="btn sec" id="comp-gerar">Gerar código para mandar</button>' +
    '<div id="comp-codigo"></div>' +
    '<label>Ou cole aqui o código que a outra pessoa mandou</label>' +
    '<textarea id="comp-codigo-colado" rows="3" placeholder="Cole o código inteiro"></textarea>' +
    '<button class="btn" id="comp-aceitar">Parear com esse código</button>' +
    '<p class="small" id="comp-msg" role="status" aria-live="polite" ' +
    'style="font-weight:600;color:var(--text)"></p>' +
    '<h3>2. Pessoas pareadas</h3>' +
    (ativos.length ? ativos.map(p =>
      '<div class="linha" style="align-items:flex-start"><div style="flex:1"><strong>' + esc(p.nome) + '</strong>' +
      '<div class="small">' + (p.saldo > 0 ? 'deve para você ' + fmt(p.saldo)
        : p.saldo < 0 ? 'você deve ' + fmt(-p.saldo)
        : 'contas zeradas, ninguém deve nada') +
      (p.pendentes ? ' · ' + p.pendentes + ' gasto(s) em aberto' : '') + '</div></div>' +
      (p.saldo !== 0 ? '<button class="btn sec comp-acerto-texto" data-par="' + esc(p.id) + '" style="width:auto;padding:6px 10px">Texto do acerto</button>' : '') +
      (p.saldo < 0 ? '<button class="btn sec comp-acerto-paguei" data-par="' + esc(p.id) + '" style="width:auto;padding:6px 10px">Já paguei</button>' : '') +
      '<button class="btn sec comp-desparear" data-par="' + esc(p.id) + '" style="width:auto;padding:6px 10px">Desparear</button></div>'
    ).join('')
      : '<p class="small">Ninguém pareado ainda. Gere um código acima e mande para a pessoa, ' +
        'ou cole o código que ela te mandou. Depois, toque num gasto em Movimentações e use ' +
        'Dividir com parceiro.</p>') +
    (ativos.length ? '<button class="btn sec" id="comp-conferir">Conferir pareamento</button>' +
      '<p class="small">Se você aparece no app da outra pessoa mas ela não aparece aqui, ' +
      'ou o contrário, toque para conferir: o app repara o registro que faltar, ' +
      'sem código novo.</p>' : '') +
    (r.fila?.length ? '<p class="small amb">' + r.fila.length + ' aviso(s) aguardando envio' +
      (r.fila[0].erro ? ' (' + esc(r.fila[0].erro) + ')' : '') +
      '. O app reenvia sozinho.</p><button class="btn sec" id="comp-reenviar">Tentar enviar agora</button>' : '') +
    '<h3>3. Grupo de viagem</h3>' +
    '<p class="small">Junte as pessoas pareadas num grupo com teto. Gasto dividido no grupo ' +
    'entra igual para todos e o app mostra total, gasto por dia e saldo do grupo.</p>' +
    '<label>Nome do grupo</label><input id="comp-grupo-nome" placeholder="Ex.: Viagem com a galera">' +
    '<label>Teto total (R$, 0 = sem teto)</label><input id="comp-grupo-teto" type="number" inputmode="decimal" step="0.01" min="0" value="0">' +
    ativos.map(p => '<label style="display:flex;gap:10px;align-items:center">' +
      '<input type="checkbox" class="comp-grupo-membro" value="' + esc(p.id) + '" style="width:auto"> ' +
      esc(p.nome) + '</label>').join('') +
    '<button class="btn sec" id="comp-grupo-criar">Criar grupo</button>' +
    (r.grupos.length ? r.grupos.map(g =>
      '<div class="linha" style="align-items:flex-start"><div style="flex:1"><strong>' + esc(g.nome) + '</strong>' +
      '<div class="small">Gasto do grupo ' + fmt(g.totalGasto) +
      (g.teto ? ' de teto ' + fmt(g.teto) + (g.totalGasto > g.teto ? ' (estourou)' : '') : '') +
      (g.dias ? ' · ' + fmt(g.mediaDia) + ' por dia em ' + g.dias + ' dia(s)' : '') +
      ' · saldo ' + (g.saldo > 0 ? 'a receber ' + fmt(g.saldo)
        : g.saldo < 0 ? 'a pagar ' + fmt(-g.saldo) : 'zerado') + '</div></div></div>'
    ).join('') : '<p class="small">Nenhum grupo ainda.</p>') +
    '<h3>Histórico compartilhado</h3>' +
    (r.eventos.length ? r.eventos.slice(0, 20).map(ev => {
      const nome = r.parceiros.find(p => p.id === ev.parceiroId)?.nome || 'Parceiro';
      return '<div class="linha" style="align-items:flex-start"><div style="flex:1"><strong>' +
        esc(ev.descricao) + '</strong><div class="small">' + dataBR(ev.data) + ' · ' + esc(nome) +
        (ev.grupoNome ? ' · grupo ' + esc(ev.grupoNome) : '') + ' · total ' + fmt(ev.total) +
        ' · sua parte ' + fmt(ev.parteMinha) + ' · parte dele(a) ' + fmt(ev.parteOutro) +
        ' · ' + (ev.tipo === 'acerto' ? 'acerto' : ev.pagador === 'eu' ? 'você pagou' : 'ele(a) pagou') +
        ' · ' + (ev.status === 'pago' ? 'baixado' : 'em aberto') +
        (ev.envio && ev.envio !== 'recebido' ? ' · aviso ' + esc(ev.envio) : '') +
        '</div></div></div>';
    }).join('') : '<p class="small">Nenhum gasto dividido ainda. Toque num gasto em Movimentações ' +
      'e use Dividir com parceiro: a outra pessoa recebe o aviso sozinha.</p>');
  const msg = t => { const el = $('#comp-msg'); if (el) el.textContent = t; };
  const meuNome = () => $('#comp-meu-nome').value.trim();
  const destacarCampo = (el) => {
    if (!el) return;
    el.style.outline = '2px solid var(--amber, #e0a458)';
    el.style.outlineOffset = '2px';
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => el.focus({ preventScroll: true }), 350);
    el.addEventListener('input', () => { el.style.outline = ''; }, { once: true });
  };
  const avisarPareamento = (texto) => {
    msg(texto);
    mostrarToast(texto);
    setTimeout(esconderToast, 9000);
  };
  $('#comp-gerar')?.addEventListener('click', async (ev) => {
    const botao = ev.currentTarget;
    if (!meuNome()) {
      avisarPareamento('Falta seu nome: escreva no campo destacado, ' +
        'para a outra pessoa saber quem está pareando. Depois toque em Gerar de novo.');
      destacarCampo($('#comp-meu-nome'));
      return;
    }
    botao.disabled = true; botao.textContent = 'Aguarde, gerando...';
    try {
      dados.compartilhadoNome = meuNome(); await salvar();
      const r2 = await apiSync('/api/compartilhado/convite', { method: 'POST',
        body: JSON.stringify({ nome: meuNome() }) });
      $('#comp-codigo').innerHTML =
        '<p class="small">Mande este código para a outra pessoa colar em Planejar, Compartilhado. ' +
        'Vale 24 horas e uma vez só.</p>' +
        '<textarea id="comp-codigo-texto" rows="3" readonly>' + esc(r2.codigo) + '</textarea>' +
        '<button class="btn sec" id="comp-copiar">Copiar código</button>';
      $('#comp-copiar').onclick = async () => {
        try { await navigator.clipboard.writeText(r2.codigo); msg('Código copiado. Mande para a pessoa e peça para colar no app dela.'); }
        catch { $('#comp-codigo-texto').select(); msg('Selecione e copie o código acima.'); }
      };
      msg('Código gerado. Assim que a pessoa colar no app dela, vocês ficam pareados.');
    } catch (e) { msg('Não consegui gerar: ' + e.message); }
    botao.disabled = false; botao.textContent = 'Gerar código para mandar';
  });
  $('#comp-aceitar')?.addEventListener('click', async (ev) => {
    const botao = ev.currentTarget;
    botao.disabled = true; botao.textContent = 'Aguarde, pareando...';
    try {
      if (!meuNome()) {
        avisarPareamento('Falta seu nome: escreva no campo destacado, ' +
          'para a outra pessoa saber quem pareou. Depois toque em Parear de novo.');
        destacarCampo($('#comp-meu-nome'));
        return;
      }
      const codigo = limparCodigoPareamento($('#comp-codigo-colado').value);
      if (!codigo) {
        avisarPareamento('Falta o código: cole o código inteiro que a outra pessoa ' +
          'mandou, no campo destacado. Depois toque em Parear de novo.');
        destacarCampo($('#comp-codigo-colado'));
        return;
      }
      dados.compartilhadoNome = meuNome(); await salvar();
      const r2 = await apiSync('/api/compartilhado/aceitar', { method: 'POST',
        body: JSON.stringify({ codigo, nome: meuNome() }) });
      const sucesso = 'Pareado com ' + r2.nome + '. Agora toque num gasto em ' +
        'Movimentações e use Dividir com parceiro: o aviso vai sozinho para o app dele(a).';
      avisarPareamento(sucesso);
      alert(sucesso);
      render();
    } catch (e) {
      const detalhe = String(e.message || e);
      const proximo = /código|codigo/i.test(detalhe)
        ? ' Confira se colou o código inteiro e, se continuar, peça um código novo ' +
          'para a outra pessoa, porque ele vale 24 horas e uma vez só.'
        : /falar com o app|recusou/i.test(detalhe)
          ? ' Peça para a outra pessoa fechar e abrir o app dela para atualizar, ' +
            'confira sua internet e toque em Parear de novo.'
          : ' Confira sua internet e toque em Parear de novo.';
      avisarPareamento('Não consegui parear: ' + detalhe + proximo);
      alert('Não consegui parear: ' + detalhe + proximo);
    } finally {
      if (botao.isConnected) {
        botao.disabled = false; botao.textContent = 'Parear com esse código';
      }
    }
  });
  document.querySelectorAll('.comp-acerto-texto').forEach(b =>
    b.addEventListener('click', async () => {
      const p = r.parceiros.find(x => x.id === b.dataset.par);
      const texto = textoAcertoCompartilhado(p);
      try { await navigator.clipboard.writeText(texto); alert('Texto do acerto copiado:\n\n' + texto); }
      catch { prompt('Copie o texto do acerto:', texto); }
    }));
  document.querySelectorAll('.comp-acerto-paguei').forEach(b =>
    b.addEventListener('click', async () => {
      const p = r.parceiros.find(x => x.id === b.dataset.par);
      if (!confirm('Registrar que você pagou ' + fmt(-p.saldo) + ' para ' + p.nome + '?')) return;
      b.disabled = true; b.textContent = 'Aguarde...';
      try {
        await apiSync('/api/compartilhado/acerto', { method: 'POST',
          body: JSON.stringify({ parceiroId: p.id, valor: -p.saldo, data: hojeISO() }) });
        await atualizarCompartilhado(false); render();
        alert('Acerto registrado. Saldo com ' + p.nome + ' zerado.');
      } catch (e) { b.disabled = false; alert('Não consegui registrar: ' + e.message); }
    }));
  document.querySelectorAll('.comp-desparear').forEach(b =>
    b.addEventListener('click', async () => {
      const p = r.parceiros.find(x => x.id === b.dataset.par);
      if (!confirm('Desparear de ' + p.nome + '? O histórico continua aqui, ' +
        'mas nenhum aviso novo atravessa entre os apps.')) return;
      b.disabled = true; b.textContent = 'Aguarde...';
      try {
        await apiSync('/api/compartilhado/desparear', { method: 'POST',
          body: JSON.stringify({ parceiroId: p.id }) });
        await atualizarCompartilhado(false); render();
      } catch (e) { b.disabled = false; alert('Não consegui desparear: ' + e.message); }
    }));
  const conferirPareamento = async (silencioso) => {
    const r2 = await apiSync('/api/compartilhado/conferir', { method: 'POST',
      body: JSON.stringify({ nome: meuNome() || dados.compartilhadoNome || '' }) });
    const reparados = (r2.resultados || []).filter(x => x.reparado);
    const falhas = (r2.resultados || []).filter(x => !x.ok);
    if (reparados.length) {
      avisarPareamento('Pareamento reparado: ' +
        reparados.map(x => x.nome).join(', ') +
        ' agora aparece dos dois lados, sem código novo.');
    } else if (!silencioso && !falhas.length) {
      avisarPareamento('Pareamento conferido: está registrado dos dois lados.');
    }
    if (falhas.length && !silencioso) {
      avisarPareamento('Não consegui conferir com ' +
        falhas.map(x => x.nome + ' (' + x.erro + ')').join('; ') +
        '. Peça para a pessoa fechar e abrir o app dela para atualizar e tente de novo.');
    }
    return r2;
  };
  $('#comp-conferir')?.addEventListener('click', async (ev) => {
    const botao = ev.currentTarget;
    botao.disabled = true; botao.textContent = 'Aguarde, conferindo...';
    try {
      const r2 = await conferirPareamento(false);
      if ((r2.resultados || []).some(x => x.reparado)) render();
    } catch (e) {
      avisarPareamento('Não consegui conferir o pareamento: ' + e.message +
        ' Confira sua internet e toque de novo.');
    } finally {
      if (botao.isConnected) {
        botao.disabled = false; botao.textContent = 'Conferir pareamento';
      }
    }
  });
  // Reparo automático ao abrir: se um lado perdeu o registro, recria sozinho.
  if (ativos.length && (meuNome() || dados.compartilhadoNome)) {
    conferirPareamento(true).catch(e => msg('Não consegui conferir o pareamento agora: ' + e.message + ' Toque em Conferir pareamento para tentar de novo.'));
  }
  $('#comp-reenviar')?.addEventListener('click', async (ev) => {
    const botao = ev.currentTarget;
    botao.disabled = true; botao.textContent = 'Aguarde, enviando...';
    try { await apiSync('/api/compartilhado/reenviar', { method: 'POST', body: '{}' });
      await atualizarCompartilhado(false); render(); }
    catch (e) { botao.disabled = false; msg('Não consegui reenviar: ' + e.message); }
  });
  $('#comp-grupo-criar')?.addEventListener('click', async (ev) => {
    const botao = ev.currentTarget;
    const nome = $('#comp-grupo-nome').value.trim();
    const ids = [...document.querySelectorAll('.comp-grupo-membro:checked')].map(x => x.value);
    if (!nome || !ids.length) { msg('Dê um nome ao grupo e marque pelo menos uma pessoa pareada.'); return; }
    botao.disabled = true; botao.textContent = 'Aguarde, criando...';
    try {
      await apiSync('/api/compartilhado/grupo', { method: 'POST',
        body: JSON.stringify({ nome, teto: parseFloat($('#comp-grupo-teto').value) || 0,
          parceiroIds: ids }) });
      await atualizarCompartilhado(false); render();
      alert('Grupo "' + nome + '" criado. Ao dividir um gasto, escolha o grupo e entra igual para todos.');
    } catch (e) { botao.disabled = false; msg('Não consegui criar o grupo: ' + e.message); }
  });
}
async function dividirComParceiro(m) {
  const r = dados.compartilhadoResumo || await atualizarCompartilhado(false);
  const ativos = (r?.parceiros || []).filter(p => p.ativo);
  if (!ativos.length) {
    alert('Você ainda não pareou com ninguém. Vá em Planejar, Compartilhado, gere um código ' +
      'e mande para a pessoa, ou cole o código que ela te mandou. Depois volte aqui.');
    view = 'planejar'; render(); return;
  }
  const total = Math.abs(+m.amount || 0);
  const opcoes = ativos.map((p, i) => (i + 1) + '. ' + p.nome)
    .concat((r.grupos || []).map((g, i) => (ativos.length + i + 1) + '. Grupo ' + g.nome));
  const escolha = prompt('Dividir "' + m.desc + '" (' + fmt(total) + ') com quem?\n' +
    opcoes.join('\n') + '\n\nDivisão igual é o padrão.', '1');
  if (!escolha) return;
  const indice = (+escolha || 1) - 1;
  let corpo;
  if (indice < ativos.length) {
    const parceiro = ativos[indice];
    const igual = Math.round(total / 2 * 100) / 100;
    const parteDele = prompt('Parte de ' + parceiro.nome + ' (R$). Igual seria ' + fmt(igual) +
      '. Mude só se a divisão for diferente.', String(igual).replace('.', ','));
    if (!parteDele) return;
    const valorDele = parseFloat(String(parteDele).replace(',', '.'));
    if (!(valorDele > 0) || valorDele >= total) { alert('A parte dele(a) precisa ser maior que zero e menor que o total.'); return; }
    corpo = { parceiroId: parceiro.id, descricao: m.desc, data: m.date, total,
      parteMinha: Math.round((total - valorDele) * 100) / 100 };
  } else {
    const grupo = (r.grupos || [])[indice - ativos.length];
    if (!grupo) { alert('Escolha um número da lista.'); return; }
    corpo = { grupoId: grupo.id, descricao: m.desc, data: m.date, total };
  }
  mostrarToast('Dividindo e avisando o outro app...');
  try {
    const r2 = await apiSync('/api/compartilhado/dividir', { method: 'POST',
      body: JSON.stringify(corpo) });
    dados.compartilhadoResumo = r2.resumo; await salvar(); esconderToast(); fecharDlg(); render();
    const fila = (r2.resumo.fila || []).length;
    alert(fila
      ? 'Gasto dividido e guardado. O aviso ficou na fila e reenvia sozinho quando o outro app responder.'
      : 'Gasto dividido e aviso enviado. O outro app já registrou a parte dele(a) e o saldo atualizou dos dois lados.');
  } catch (e) {
    esconderToast();
    alert('Não consegui dividir: ' + e.message);
  }
}

