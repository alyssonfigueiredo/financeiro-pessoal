/* ---------- gasto dividido: lista em cartões, ficha, ajuste e recusa ----------
   Quem recebeu um gasto pode pedir ajuste (com ou sem valor novo) ou recusar.
   Quem lançou aceita, mantém, corrige o valor ou cancela. O servidor avisa o
   app da outra pessoa e guarda o que aconteceu com o gasto. */
const compEventos = () => dados?.compartilhadoResumo?.eventos || [];
const compNome = id => (dados?.compartilhadoResumo?.parceiros || []).find(p => p.id === id)?.nome || 'Parceiro';
const MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const dataCurta = iso => {
  const [, m, d] = String(iso || '').slice(0, 10).split('-');
  return d && MESES_CURTOS[+m - 1] ? +d + ' ' + MESES_CURTOS[+m - 1] : '';
};
function tempoAtras(iso) {
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (!Number.isFinite(min)) return '';
  if (min < 2) return 'agora há pouco';
  if (min < 60) return 'há ' + min + ' minutos';
  if (min < 120) return 'há 1 hora';
  if (min < 1440) return 'há ' + Math.round(min / 60) + ' horas';
  const dias = Math.round(min / 1440);
  return dias === 1 ? 'ontem' : 'há ' + dias + ' dias';
}
const gastoMeu = ev => ev.envio !== 'recebido';
const gastoAberto = ev => ev.tipo === 'gasto' && ev.status === 'pendente';
const pedidoAberto = ev => gastoAberto(ev) && ev.pedido?.estado === 'aberto' ? ev.pedido : null;
const gastoNaFila = ev => (dados?.compartilhadoResumo?.fila || []).some(f => String(f.id).startsWith(ev.id + ':'));
// O que falta deste gasto: positivo se a outra pessoa me deve, negativo se eu devo.
const gastoDevido = ev => ev.restante ?? (ev.pagador === 'eu' ? ev.parteOutro : ev.parteMinha);
const comSinal = (v, euRecebo) => (euRecebo ? '+' : '−') + fmt(Math.abs(v));
function gastoEtiqueta(ev) {
  if (ev.tipo === 'acerto') return ['', ''];
  if (ev.status === 'recusado') return ['recusado', 'neg'];
  if (ev.status === 'cancelado') return ['cancelado', ''];
  if (ev.status === 'pago') return ['acertado', 'pos'];
  const p = pedidoAberto(ev);
  if (p) return [p.de === 'outro' ? 'ajuste pedido' : 'em discussão', 'amb'];
  return gastoNaFila(ev) ? ['aviso na fila', 'amb'] : ['', ''];
}
function htmlGastoLinha(ev) {
  const nome = compNome(ev.parceiroId), [etq, cor] = gastoEtiqueta(ev);
  const acerto = ev.tipo === 'acerto', fora = ev.status === 'recusado' || ev.status === 'cancelado';
  const euRecebo = ev.pagador === 'eu';
  const sub = dataCurta(ev.data) + (acerto ? '' : ' · ' + (euRecebo ? 'você pagou' : esc(primeiroNome(nome)) + ' pagou')) +
    (ev.grupoNome ? ' · ' + esc(ev.grupoNome) : '');
  return '<button type="button" class="gasto-linha" data-gasto="' + esc(ev.id) + '">' +
    (acerto ? ladrilho('check', '', 'pos') : avatar(nome)) +
    '<span class="gasto-meio"><span class="gasto-titulo">' + esc(ev.descricao) + '</span>' +
    '<span class="small">' + sub + (etq ? ' <span class="etq ' + cor + '">' + etq + '</span>' : '') + '</span></span>' +
    '<span class="gasto-valor ' + (fora ? 'fora' : acerto || !gastoAberto(ev) ? '' : euRecebo ? 'pos' : 'neg') + '">' +
    (acerto ? fmt(ev.total) : comSinal(gastoAberto(ev) ? gastoDevido(ev) : euRecebo ? ev.parteOutro : ev.parteMinha, euRecebo)) +
    '</span></button>';
}
// O que pede resposta ou acabou de mudar por decisão da outra pessoa.
const fechadoPeloOutro = ev => (ev.status === 'recusado' || ev.status === 'cancelado') && ev.fim?.por === 'outro';
function gastosComAtencao() {
  const semana = Date.now() - 7 * 86400000, vistos = new Set(dados?.compartilhadoVistos || []);
  return compEventos().filter(ev => ev.tipo === 'gasto' && (pedidoAberto(ev)?.de === 'outro' ||
    (fechadoPeloOutro(ev) && !vistos.has(ev.id) && new Date(ev.fim.em).getTime() > semana)));
}
let gastosTodos = false;
// Em cima, só o que pede resposta, um por vez; aparece apenas quando existe.
function htmlGastosAtencao() {
  const pix = pixSugestoesCompartilhado();
  const atencao = [...pix, ...gastosComAtencao()];
  if (!atencao.length) return '';
  const pager = i => atencao.length > 1 ? '<button type="button" class="pager" aria-label="Próximo aviso"><span>' + (i + 1) + ' de ' + atencao.length + '</span></button>' : '';
  return '<div class="rotulo amb">Pede sua atenção</div>' + atencao.map((ev, i) => {
    if (ev.mov) {
      const curto = primeiroNome(ev.parceiro.nome), v = +ev.mov.amount, s = ev.parceiro.saldo;
      return '<div class="alerta-item"' + (i ? ' hidden' : '') + '><div class="alerta-topo">' + avatar(ev.parceiro.nome) +
        '<div class="item-meio"><strong>' + esc('Pix de ' + curto + ': é acerto?') + '</strong>' +
        '<span class="small">' + fmt(v) + ' em ' + dataCurta(ev.mov.date) + ' · ' + esc(curto) + ' te deve ' + fmt(s) + '</span>' +
        '<span class="small">' + esc(v < s ? 'Se for, baixa ' + fmt(v) + ' e fica ' + fmt(s - v) + ' em aberto.'
          : 'Se for, zera a dívida e ' + fmt(v - s) + ' fica de crédito para ' + curto + '.') + '</span></div>' + pager(i) +
        '</div><div class="acoes2"><button type="button" class="btn" data-pix-sim="' + esc(ev.mov.id) + '">É acerto</button>' +
        '<button type="button" class="btn sec" data-pix-nao="' + esc(ev.mov.id) + '">Não é</button></div></div>';
    }
    const curto = primeiroNome(compNome(ev.parceiroId)), ped = pedidoAberto(ev), [etq] = gastoEtiqueta(ev);
    const motivo = ped ? ped.motivo : ev.fim?.motivo;
    return '<div class="alerta-item"' + (i ? ' hidden' : '') + '><div class="alerta-topo">' + avatar(compNome(ev.parceiroId)) +
      '<div class="item-meio"><strong>' + esc(curto + (ped ? ' pediu ajuste' : ev.status === 'recusado' ? ' recusou um gasto' : ' cancelou um gasto')) + '</strong>' +
      '<span class="small">' + esc(ev.descricao) + ' · ' + fmt(ev.total) + ' <span class="etq amb">' + etq + '</span></span>' +
      (motivo ? '<span class="small citado">“' + esc(motivo) + '”</span>' : '') + '</div>' +
      pager(i) +
      '</div><div class="acoes2"><button type="button" class="btn" data-gasto="' + esc(ev.id) + '">' + (ped ? 'Responder' : 'Ver o que houve') + '</button></div></div>';
  }).join('');
}
const cartaoGastos = itens => '<div class="card lista">' + itens.map(htmlGastoLinha).join('') + '</div>';
function htmlGastos() {
  const evs = compEventos();
  const aba = (id, nome) => '<button type="button" data-div-aba="' + id + '" aria-pressed="' + (divAba === id) + '">' + nome + '</button>';
  const seg = '<div class="seg" role="group" aria-label="Quais gastos mostrar">' + aba('aberto', 'Em aberto') + aba('mes', 'Por mês') + aba('historico', 'Histórico') + '</div>';
  if (divAba === 'mes') {
    const validos = evs.filter(ev => ev.tipo === 'gasto' && ev.status !== 'recusado' && ev.status !== 'cancelado');
    const meses = [...new Set(validos.map(ev => String(ev.data).slice(0, 7)))].sort().reverse().slice(0, 6);
    return seg + (meses.length ? meses.map(ym => {
      const doMes = validos.filter(ev => String(ev.data).startsWith(ym));
      return '<div class="dia"><span>' + esc(rotuloMes(ym)) + '</span><span aria-hidden="true">·</span><span>' +
        fmt(doMes.reduce((s, ev) => s + ev.total, 0)) + ' em ' + plural(doMes.length, 'gasto', 'gastos') + '</span></div>' + cartaoGastos(doMes);
    }).join('') : '<p class="small vazio">Nenhum gasto dividido ainda.</p>');
  }
  if (divAba === 'historico') {
    const resto = evs.filter(ev => !gastoAberto(ev));
    return seg + '<div id="gastos-historico"><div class="gasto-secao">Histórico compartilhado</div>' +
      (resto.length ? cartaoGastos(resto.slice(0, 30)) : '<p class="small vazio">Nada no histórico ainda. Gasto acertado, recusado ou cancelado vem para cá.</p>') + '</div>';
  }
  const abertos = evs.filter(gastoAberto);
  return seg + (abertos.length ? cartaoGastos(gastosTodos ? abertos : abertos.slice(0, 6)) +
    (abertos.length > 6 ? '<button type="button" class="btn sec" id="gastos-todos">' +
      (gastosTodos ? 'Mostrar menos' : 'Ver os ' + abertos.length + ' em aberto') + '</button>' : '')
    : '<p class="small vazio">' + (evs.length ? 'Nenhum gasto em aberto.' : 'Nenhum gasto dividido ainda. Toque em Dividir para lançar o primeiro.') + '</p>');
}
// No perfil: o que está em aberto com a pessoa e o que já passou.
function htmlGastosPessoa(p) {
  const evs = compEventos().filter(ev => ev.parceiroId === p.id);
  const abertos = evs.filter(gastoAberto), resto = evs.filter(ev => !gastoAberto(ev));
  return (abertos.length ? '<div class="topo"><h2>Em aberto</h2></div>' + cartaoGastos(abertos) : '') +
    (resto.length ? '<div class="topo"><h2>Histórico</h2></div>' + cartaoGastos(resto.slice(0, 30)) : '') +
    (evs.length ? '' : '<p class="small vazio">Nenhum gasto dividido com ' + esc(primeiroNome(p.nome)) + ' ainda.</p>');
}
// Redesenha saldos e listas sem mexer no que a pessoa está digitando no formulário.
function refrescarGastos() {
  const saldos = $('#div-saldos'), atencao = $('#div-atencao'), lista = $('#div-gastos'), pessoas = $('#div-pessoas');
  const doPerfil = view === 'pessoa' ? parceiroPorId(pessoaSel) : null;
  if (view === 'pessoa' && !doPerfil) return;
  if (saldos) saldos.innerHTML = doPerfil ? htmlSaldoPessoa(doPerfil) : htmlSaldos();
  if (pessoas) pessoas.innerHTML = htmlPessoas();
  if (atencao) { atencao.innerHTML = htmlGastosAtencao(); atencao.hidden = !atencao.innerHTML; }
  if (lista) lista.innerHTML = doPerfil ? htmlGastosPessoa(doPerfil) : htmlGastos();
}
function ligarGastos() {
  for (const caixa of [$('#div-atencao'), $('#div-gastos')]) caixa?.addEventListener('click', ev => {
    if (ev.target.closest('#gastos-todos')) { gastosTodos = !gastosTodos; return refrescarGastos(); }
    const aba = ev.target.closest('[data-div-aba]');
    if (aba) { divAba = aba.dataset.divAba; return refrescarGastos(); }
    // Avisos: um por vez; o contador mostra o próximo.
    const pager = ev.target.closest('.pager');
    if (pager) {
      const itens = [...caixa.querySelectorAll('.alerta-item')], i = itens.indexOf(pager.closest('.alerta-item'));
      itens[i].hidden = true; itens[(i + 1) % itens.length].hidden = false;
      return;
    }
    const pix = ev.target.closest('[data-pix-sim],[data-pix-nao]');
    if (pix) {
      pix.disabled = true;
      return responderPixCompartilhado(pix.dataset.pixSim || pix.dataset.pixNao, Boolean(pix.dataset.pixSim))
        .then(refrescarGastos, e => { pix.disabled = false; mostrarToast('Não consegui registrar: ' + e.message); setTimeout(esconderToast, 6000); });
    }
    const linha = ev.target.closest('[data-gasto]');
    if (linha) abrirGasto(linha.dataset.gasto);
  });
}

/* ---------- ficha do gasto ---------- */
// A diferença que o pedido faz no meu bolso, em palavras.
function textoDiferenca(ev, minhaNova, outroNova) {
  const antes = ev.pagador === 'eu' ? ev.parteOutro : -ev.parteMinha;
  const depois = ev.pagador === 'eu' ? outroNova : -minhaNova;
  const d = Math.round((depois - antes) * 100) / 100;
  if (!d) return null;
  return ev.pagador === 'eu'
    ? [d < 0 ? 'Você deixa de receber' : 'Você passa a receber a mais', Math.abs(d)]
    : [d < 0 ? 'Você passa a dever a mais' : 'Você deixa de dever', Math.abs(d)];
}
const LOG_ACAO = { pediu: 'pediu ajuste', aceitou: 'aceitou o pedido', manteve: 'manteve o valor',
  corrigiu: 'corrigiu o valor', recusou: 'recusou o gasto', cancelou: 'cancelou o gasto' };
function abrirGasto(id, modo) {
  const ev = compEventos().find(x => x.id === id);
  if (!ev) return;
  const nome = compNome(ev.parceiroId), curto = nome.trim().split(/\s+/)[0].slice(0, 14);
  const meu = gastoMeu(ev), aberto = gastoAberto(ev), acerto = ev.tipo === 'acerto';
  const euRecebo = ev.pagador === 'eu', emGrupo = Boolean(ev.grupoNome);
  const pareado = compAtivos().some(p => p.id === ev.parceiroId);
  const ped = pedidoAberto(ev);
  const pode = aberto && pareado && ev.intacto !== false;
  const quem = por => por === 'eu' ? 'Você' : esc(curto);
  const campo = v => (Math.round(v * 100) / 100).toFixed(2).replace('.', ',');
  const citar = t => t ? '<p class="citacao">“' + esc(t) + '”</p>' : '';
  const linha = (rot, valor) => '<div class="linha"><span class="rot">' + rot + '</span><strong>' + valor + '</strong></div>';
  const botao = (acao, texto, classe) => '<button class="btn ' + (classe || '') + '" data-acao="' + acao + '">' + texto + '</button>';
  const acoes = (...bs) => '<div class="acoes2">' + bs.filter(Boolean).join('') + '</div>';
  // O erro aparece colado no botão que a pessoa tocou (com o teclado aberto, o fim da janela fica escondido).
  const msg = '<p class="small amb" id="g-msg" role="alert"></p>';
  // Recusa ou cancelamento da outra pessoa: aberta a ficha, o aviso já foi lido e sai do destaque.
  if (fechadoPeloOutro(ev) && !(dados.compartilhadoVistos || []).includes(ev.id)) {
    dados.compartilhadoVistos = [...(dados.compartilhadoVistos || []), ev.id].slice(-200);
    salvar();
  }

  let corpo = '';
  if (acerto) corpo = '<p class="small">Acerto registrado em ' + dataBR(ev.data) + '.</p>';
  else if (modo === 'pedir') corpo =
    '<label for="g-parte">Quanto deveria ser a sua parte (R$)</label>' +
    '<input id="g-parte" inputmode="decimal" value="' + campo(ped?.de === 'eu' && ped.parteMinha != null ? ped.parteMinha : ev.parteMinha) + '">' +
    '<label for="g-motivo">Motivo, ' + esc(curto) + ' vai ler</label>' +
    '<textarea id="g-motivo" rows="3" maxlength="300" placeholder="Ex.: não participei das bebidas"></textarea>' +
    '<p class="small">Se não souber o valor certo, deixe como está e explique no motivo. Enquanto ' + esc(curto) +
    ' não responde, o gasto fica em discussão e o saldo continua com o valor de hoje.' +
    (emGrupo ? ' Em grupo, o pedido vale só para a sua parte.' : '') + '</p>' + msg +
    botao('enviar-pedido', 'Enviar pedido para ' + esc(curto)) + botao('voltar', 'Voltar', 'sec');
  else if (modo === 'recusar') corpo =
    '<label for="g-motivo">Por que você recusa? ' + esc(curto) + ' vai ler</label>' +
    '<textarea id="g-motivo" rows="3" maxlength="300" placeholder="Ex.: não participei desse gasto"></textarea>' +
    '<p class="small">O gasto sai do saldo dos dois e fica no histórico como recusado.</p>' + msg +
    botao('enviar-recusa', 'Recusar este gasto', 'danger') + botao('voltar', 'Voltar', 'sec');
  else if (modo === 'corrigir') corpo =
    (emGrupo ? '' : '<label for="g-total">Total do gasto (R$)</label><input id="g-total" inputmode="decimal" value="' + campo(ev.total) + '">') +
    '<label for="g-parte">Parte de ' + esc(curto) + ' (R$)</label>' +
    '<input id="g-parte" inputmode="decimal" value="' + campo(ped?.parteOutro != null ? ped.parteOutro : ev.parteOutro) + '">' +
    '<label for="g-motivo">Recado para ' + esc(curto) + ' (opcional)</label>' +
    '<textarea id="g-motivo" rows="2" maxlength="300"></textarea>' + msg +
    botao('enviar-correcao', 'Salvar e avisar ' + esc(curto)) + botao('voltar', 'Voltar', 'sec');
  else if (modo === 'manter') corpo =
    '<label for="g-motivo">Resposta para ' + esc(curto) + ' (opcional)</label>' +
    '<textarea id="g-motivo" rows="2" maxlength="300" placeholder="Ex.: conferi a nota, está certo"></textarea>' + msg +
    botao('enviar-manter', 'Manter ' + fmt(ev.parteOutro)) + botao('voltar', 'Voltar', 'sec');
  else if (modo === 'cancelar') corpo =
    '<label for="g-motivo">Recado para ' + esc(curto) + ' (opcional)</label>' +
    '<textarea id="g-motivo" rows="2" maxlength="300" placeholder="Ex.: lancei errado"></textarea>' +
    '<p class="small">O gasto sai do saldo dos dois e fica no histórico como cancelado.</p>' + msg +
    botao('enviar-cancelar', 'Cancelar este gasto', 'danger') + botao('voltar', 'Voltar', 'sec');
  else {
    if (ev.status === 'recusado' || ev.status === 'cancelado') corpo += '<div class="aviso"><strong>' +
      (ev.status === 'recusado' ? 'Recusado' : 'Cancelado') + ' por ' + (ev.fim?.por === 'eu' ? 'você' : esc(curto)) + '</strong>' +
      (ev.fim?.em ? ' · ' + tempoAtras(ev.fim.em) : '') + citar(ev.fim?.motivo) + '</div>' +
      '<p class="small">Está fora do saldo dos dois.</p>';
    else if (ev.status === 'pago') corpo += '<p class="small pos">Acertado.</p>';
    else if (ped && ped.de === 'outro') {
      const dif = ped.parteOutro != null ? textoDiferenca(ev, ped.parteMinha, ped.parteOutro) : null;
      corpo += '<div class="aviso"><strong>' + esc(curto) + ' pediu ajuste</strong> · ' + tempoAtras(ped.em) + citar(ped.motivo) + '</div>' +
        (ped.parteOutro != null ? linha('Parte de ' + esc(curto) + ' hoje', fmt(ev.parteOutro)) +
          linha('Parte que ' + esc(curto) + ' propõe', fmt(ped.parteOutro)) + (dif ? linha(dif[0], fmt(dif[1])) : '') : '');
      if (pode) corpo += (ped.parteOutro != null
          ? acoes(botao('aceitar', 'Aceitar ' + fmt(ped.parteOutro)), botao('manter', 'Manter ' + fmt(ev.parteOutro), 'sec'),
              botao('corrigir', 'Outro valor', 'sec'), botao('cancelar', 'Cancelar gasto', 'danger'))
          : acoes(botao('corrigir', 'Corrigir o valor'), botao('manter', 'Manter ' + fmt(ev.parteOutro), 'sec'),
              botao('cancelar', 'Cancelar gasto', 'danger'))) +
        '<p class="small">A resposta chega na hora ao app de ' + esc(curto) + '. Cancelar tira o gasto do saldo dos dois.</p>';
      else if (pareado) corpo += acoes(botao('manter', 'Manter ' + fmt(ev.parteOutro), 'sec'));
    } else if (ped) corpo += '<div class="aviso"><strong>Você pediu ajuste</strong> · ' + tempoAtras(ped.em) + citar(ped.motivo) +
        (ped.parteMinha != null ? '<br>Sua parte proposta: <strong>' + fmt(ped.parteMinha) + '</strong>' : '') + '</div>' +
        '<p class="small">Aguardando ' + esc(curto) + '. O saldo continua com o valor de hoje.</p>' +
        (pode ? acoes(botao('pedir', 'Mudar o pedido', 'sec'), botao('recusar', 'Recusar', 'danger')) : '');
    else {
      if (ev.pedido && ev.pedido.estado !== 'aberto' && ev.pedido.estado !== 'sem-efeito' && aberto)
        corpo += '<p class="small">' + (ev.pedido.de === 'eu' ? esc(curto) : 'Você') +
          (ev.pedido.estado === 'aceito' ? ' aceitou o pedido de ajuste'
            : ev.pedido.estado === 'corrigido' ? ' respondeu com outro valor' : ' manteve o valor') +
          (ev.pedido.respondidoEm ? ' ' + tempoAtras(ev.pedido.respondidoEm) : '') + '.' + '</p>' + citar(ev.pedido.resposta);
      if (!pareado && aberto) corpo += '<p class="small">O pareamento com ' + esc(curto) + ' foi desfeito; não há para quem avisar.</p>';
      else if (aberto && !pode) corpo += '<p class="small">Faltam ' + fmt(gastoDevido(ev)) + ' deste gasto. Ele já entrou em um acerto, ' +
        'então não dá mais para ajustar: lance a diferença como um gasto novo.</p>';
      else if (pode) corpo += meu ? acoes(botao('corrigir', 'Corrigir o valor', 'sec'), botao('cancelar', 'Cancelar gasto', 'danger'))
        : acoes(botao('pedir', 'Pedir ajuste'), botao('recusar', 'Recusar', 'danger'));
    }
    corpo += msg;
    if (aberto && gastoNaFila(ev)) corpo += '<p class="small amb">Há um aviso deste gasto na fila. Ele vai sozinho quando o app de ' +
      esc(curto) + ' responder.</p>';
    if (ev.itens?.length) {
      const soma = ev.itens.reduce((t, it) => t + it.v, 0);
      corpo += '<details class="bloco"><summary>Itens do cupom (' + ev.itens.length + ')</summary>' +
        ev.itens.map(it => '<div class="linha"><span>' + esc(it.n) + ' <span class="small">' +
          (it.q === 'eu' ? 'seu' : it.q === 'outro' ? 'de ' + esc(curto) : 'meio a meio') + '</span></span><span>' + fmt(it.v) + '</span></div>').join('') +
        (Math.abs(soma - ev.total) >= 0.01 ? '<p class="small">Os itens somam ' + fmt(soma) + '. A diferença para o total entrou na proporção de cada um.</p>' : '') +
        '</details>';
    }
    if (ev.log?.length) corpo += '<details class="bloco"><summary>O que aconteceu</summary>' +
      ev.log.map(l => '<div class="linha"><span>' + quem(l.por) + ' ' + (LOG_ACAO[l.acao] || esc(l.acao)) +
        (l.texto ? '<span class="small"><br>“' + esc(l.texto) + '”</span>' : '') + '</span><span class="small">' +
        esc(new Date(l.em).toLocaleDateString('pt-BR').slice(0, 5)) + '</span></div>').join('') + '</details>';
  }

  const dlg = abrirDlg('<div id="g-ficha"><div class="ficha-topo"><div><h3>' + esc(ev.descricao) + '</h3><div class="sub">' +
    dataCurta(ev.data) + (acerto ? '' : ' · ' + (euRecebo ? 'você pagou · com ' + esc(nome) : esc(nome) + ' pagou') +
      (ev.grupoNome ? ' · ' + esc(ev.grupoNome) : '') + ' · total&nbsp;' + fmt(ev.total)) + '</div></div>' +
    '<strong class="' + (ev.status === 'recusado' || ev.status === 'cancelado' ? 'fora' : acerto || !aberto ? '' : euRecebo ? 'pos' : 'neg') + '">' +
    (acerto ? fmt(ev.total) : comSinal(aberto ? gastoDevido(ev) : euRecebo ? ev.parteOutro : ev.parteMinha, euRecebo)) + '</strong></div>' +
    (acerto ? '' : '<div class="cp-partes"><div><span class="small">Sua parte</span><strong>' + fmt(ev.parteMinha) + '</strong></div>' +
      '<div><span class="small">Parte de ' + esc(curto) + '</span><strong>' + fmt(ev.parteOutro) + '</strong></div></div>') +
    corpo + (acerto ? msg : '') +
    (modo ? '' : '<button class="btn sec" data-acao="fechar">Fechar</button>') + '</div>');

  const erro = t => {
    const alvo = $('#g-msg', dlg);
    alvo.textContent = t;
    if (t) alvo.scrollIntoView({ block: 'nearest' });
  };
  // Voltou a digitar: o erro anterior já não vale.
  $('#g-ficha', dlg).oninput = () => { if ($('#g-msg', dlg).textContent) erro(''); };
  const motivo = () => ($('#g-motivo', dlg)?.value || '').trim();
  const mandar = async (b, corpoAcao, feito) => {
    b.disabled = true; erro('');
    try {
      const r = await apiSync('/api/compartilhado/ajuste', { method: 'POST',
        body: JSON.stringify({ eventoId: ev.id, ...corpoAcao }) });
      dados.compartilhadoResumo = r.resumo; await salvar();
      fecharDlg(); render();
      const fila = (r.resumo.fila || []).some(f => String(f.id).startsWith(ev.id + ':'));
      mostrarToast(feito + (fila ? ' O aviso ficou na fila e vai sozinho.' : ' Aviso entregue ao app de ' + curto + '.'));
      setTimeout(esconderToast, 6000);
    } catch (e) {
      b.disabled = false;
      erro(String(e.message).charAt(0).toUpperCase() + String(e.message).slice(1));
    }
  };
  $('#g-ficha', dlg).onclick = evento => {
    const b = evento.target.closest('[data-acao]');
    if (!b) return;
    const acao = b.dataset.acao;
    if (acao === 'fechar') { fecharDlg(); return refrescarGastos(); }
    if (acao === 'voltar') return abrirGasto(id);
    if (['pedir', 'recusar', 'corrigir', 'manter', 'cancelar'].includes(acao)) return abrirGasto(id, acao);
    if (acao === 'aceitar') return mandar(b, { acao: 'responder', aceito: true }, 'Ajuste aceito.');
    if (acao === 'enviar-manter') return mandar(b, { acao: 'responder', aceito: false, motivo: motivo() }, 'Valor mantido.');
    if (acao === 'enviar-cancelar') return mandar(b, { acao: 'cancelar', motivo: motivo() }, 'Gasto cancelado.');
    if (acao === 'enviar-recusa') {
      if (motivo().length < 3) return erro('Escreva o motivo; ' + curto + ' vai ler.');
      return mandar(b, { acao: 'recusar', motivo: motivo() }, 'Gasto recusado.');
    }
    if (acao === 'enviar-pedido') {
      if (motivo().length < 3) return erro('Escreva o motivo; ' + curto + ' vai ler.');
      return mandar(b, { acao: 'pedir', motivo: motivo(), parteMinha: lerValor($('#g-parte', dlg).value) }, 'Pedido de ajuste registrado.');
    }
    if (acao === 'enviar-correcao') {
      const corpoAcao = { acao: 'responder', aceito: true, motivo: motivo(), parteOutro: lerValor($('#g-parte', dlg).value) };
      if ($('#g-total', dlg)) corpoAcao.total = lerValor($('#g-total', dlg).value);
      return mandar(b, corpoAcao, 'Valor corrigido.');
    }
  };
}
