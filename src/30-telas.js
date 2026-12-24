/* ---------- telas ---------- */
// Mês em uma pílula: setas para o vizinho e, tocando no nome, a lista de meses.
function barraMes() {
  const meses = [...new Set([...mesesDisponiveis(), mesAtual, hojeISO().slice(0, 7)])].sort().reverse();
  return `<div class="monthbar">
    <button type="button" id="mes-ant" aria-label="Mês anterior">${ic('seta-e')}</button>
    <label class="mes"><span>${mesCurto(mesAtual)}</span>
      <select id="mes-sel" aria-label="Escolher o mês">${meses.map(m =>
        `<option value="${m}" ${m === mesAtual ? 'selected' : ''}>${esc(rotuloMes(m))}</option>`).join('')}</select></label>
    <button type="button" id="mes-prox" aria-label="Próximo mês">${ic('seta-d')}</button>
  </div>`;
}
function ligarBarraMes() {
  $('#mes-ant')?.addEventListener('click', () => { mesAtual = somarMes(mesAtual,-1); render(); });
  $('#mes-prox')?.addEventListener('click', () => { mesAtual = somarMes(mesAtual, 1); render(); });
  $('#mes-sel')?.addEventListener('change', ev => { mesAtual = ev.target.value; render(); });
}
// Largura do campo grande de valor acompanha o que foi digitado, para o R$ ficar colado no número.
function ajustarValorzao(campo) {
  if (campo) campo.style.width = Math.max(4.6, String(campo.value || campo.placeholder || '').length + .6) + 'ch';
}
// A pessoa já tocou em Começar neste aparelho? Até lá ficam as boas-vindas, mesmo que a
// atualização automática pelos bancos já tenha criado a configuração padrão.
function jaComecou() {
  try { return localStorage.getItem('fp:comecou') === '1'; } catch { return false; }
}
function telaVazia() {
  const importar = `<input type="file" id="arquivo" accept="application/json,.json" hidden>
    <p class="small" id="msg-import"></p>`;
  // Já começou, mas ainda sem movimentação: os três caminhos para ter o que ver.
  if (dados?.config && jaComecou()) return `<section class="hero"><div class="rotulo">Primeiros passos</div>
      <div class="saldo-grande dois">Traga seus gastos<br>para cá.</div>
      <div class="hero-sub">Escolha por onde começar. Dá para usar os três.</div></section>
    <button type="button" class="card item" id="comecar-zero">${ladrilho('banco', '', 'acc')}
      <span class="item-meio"><strong>Conectar meus bancos</strong><span class="small">Conta e cartão chegam sozinhos, só para leitura</span></span>${ic('seta-d')}</button>
    <button type="button" class="card item" id="lancar-primeiro">${ladrilho('mais', '', 'acc')}
      <span class="item-meio"><strong>Lançar o primeiro gasto</strong><span class="small">Dinheiro, Pix ou para começar na mão</span></span>${ic('seta-d')}</button>
    <label class="card item" for="arquivo">${ladrilho('baixar', '', 'acc')}
      <span class="item-meio"><strong>Já uso em outro aparelho</strong><span class="small">Escolher o backup exportado de lá</span></span>${ic('seta-d')}</label>
    ${importar}`;
  return `<div class="bv">
    <div class="bv-grade" aria-hidden="true">
      <div>${[28, 40, 36, 54, 48, 68, 62, 88].map(h => `<i style="height:${h}%"></i>`).join('')}</div>
      <div>${avatar('A', 'm')}${avatar('B', 'm')}</div>
      <div>${ic('dividir')}</div>
      <div><span class="anel grande"><svg viewBox="0 0 40 40"><circle r="16" cx="20" cy="20"/><circle r="16" cx="20" cy="20" stroke-dasharray="68 100" pathLength="100"/></svg></span></div>
    </div>
    <h2>Seu mês.<br>Cada conta dividida.</h2>
    <p>Veja para onde o dinheiro foi e acerte as contas com quem divide com você, num lugar só.</p>
    <button class="btn" id="comecar-zero">Começar</button>
    <label class="btn sec" for="arquivo">Já uso em outro aparelho</label>
    ${importar}
    <p class="small rodape">Começar leva à conexão com seus bancos; se preferir, dá para lançar na mão.
    Se você já usa o app em outro aparelho, escolha o backup exportado de lá.
    Os dados ficam neste aparelho e no seu próprio servidor.</p>
  </div>`;
}

function graficoCurvaMes(ym) {
  const [ano, mes] = ym.split('-').map(Number);
  const ultimoDia = new Date(ano, mes, 0).getDate();
  const porDia = Array(ultimoDia + 1).fill(0);
  for (const m of movs()) {
    if (mesDe(m) !== ym) continue;
    const dia = diaNoMes(m, ym);
    if (dia >= 1 && dia <= ultimoDia) {
      if (m.kind === 'income') porDia[dia] += (+m.amount||0);
      if (m.kind === 'expense') porDia[dia] += valorMes(m);
    }
  }
  let acumulado = 0;
  const pontosDia = [0];
  for (let dia = 1; dia <= ultimoDia; dia++) { acumulado += porDia[dia]; pontosDia.push(acumulado); }
  const min = Math.min(0, ...pontosDia), max = Math.max(0, ...pontosDia);
  const faixa = (max - min) || 1;
  const coords = pontosDia.map((v,i) => [
    (i / ultimoDia * 320).toFixed(1),
    (82 - ((v - min) / faixa * 68)).toFixed(1)
  ]);
  const linha = coords.map(p => p.join(',')).join(' ');
  const area = `0,92 ${linha} 320,92`;
  return `<svg class="curva" viewBox="0 0 320 92" preserveAspectRatio="none" role="img" aria-label="Curva do saldo acumulado dia a dia em ${esc(rotuloMes(ym))}">
    <polygon points="${area}"></polygon>
    <polyline points="${linha}" vector-effect="non-scaling-stroke"></polyline>
  </svg>`;
}
// Gasto acumulado dia a dia, contra a soma dos orçamentos das categorias.
// Mês em andamento vai até hoje; os dias que faltam ficam em branco.
function graficoGastoMes(ym) {
  const [ano, mes] = ym.split('-').map(Number), dias = new Date(ano, mes, 0).getDate();
  const porDia = Array(dias + 1).fill(0);
  for (const m of movs()) {
    if (m.kind !== 'expense' || mesDe(m) !== ym) continue;
    const dia = diaNoMes(m, ym);
    if (dia >= 1 && dia <= dias) porDia[dia] -= valorMes(m);
  }
  const hoje = hojeISO(), mesHoje = hoje.slice(0, 7);
  const ate = ym === mesHoje ? +hoje.slice(8, 10) : (ym < mesHoje ? dias : 0);
  const orc = categorias().reduce((s, c) => s + (+c.budget || 0), 0);
  let soma = 0;
  const acum = porDia.map((v, d) => d ? (soma += v) : 0);
  const gasto = Math.max(0, acum[ate] || 0);
  const topo = Math.max(orc, ...acum, 1) * 1.06;
  const barras = acum.slice(1).map((v, i) => {
    const d = i + 1;
    if (d > ate) return '<i class="fut"></i>';
    const cls = d === ate && ym === mesHoje ? 'hoje' : (orc > 0 && v > orc ? 'acima' : '');
    return `<i${cls ? ` class="${cls}"` : ''} style="height:${Math.max(2, v / topo * 100).toFixed(1)}%"></i>`;
  }).join('');
  const pct = orc > 0 ? Math.round(gasto / orc * 100) : null;
  return `<div class="gm-topo"><span>Gasto acumulado no mês</span>${orc > 0 ? `<span>orçamento ${fmt(orc)}</span>` : ''}</div>
    <div class="gm" role="img" aria-label="Gasto acumulado dia a dia em ${esc(rotuloMes(ym))}: ${esc(fmt(gasto))}${pct === null ? '' : ', ' + pct + '% do orçamento'}">
      ${orc > 0 ? `<span class="teto" style="bottom:${(orc / topo * 100).toFixed(1)}%"></span>` : ''}${barras}</div>
    <div class="gm-eixo"><span>1</span><span>${Math.round(dias / 3)}</span><span>${Math.round(dias * 2 / 3)}</span><span>${dias}</span></div>
    <div class="gm-leg"><span>${ym === mesHoje ? 'Hoje' : 'No mês'}: <strong class="dinheiro">${fmt(gasto)}</strong>${pct === null ? '' : ', ' + pct + '% do orçamento'}</span></div>`;
}
function linhaMovRecente(m) {
  const v = +m.amount || 0;
  const cls = m.kind === 'income' ? 'pos' : (m.kind === 'neutral' ? 'neutro' : '');
  return `<div class="mov mov-recente" data-id="${esc(m.id)}" role="button" tabindex="0">
    ${ladrilhoMov(m)}
    <div><div class="desc">${esc(descBonita(m.desc) || '(sem descrição)')}</div>
    <div class="info">${esc(nomeCat(m.category))} · ${esc(diaCurto(m.date))}${m.kind==='neutral'?'<span class="tag">neutro</span>':''}</div></div>
    <div class="valor ${cls}">${fmt(v)}${m.parc ? `<span class="parc">${esc(String(m.parc).replace('/', ' de '))}</span>` : ''}</div>
  </div>`;
}
let maisAberto = false;
// Um aviso por vez, com o que fazer a respeito; o contador passa para o próximo.
// Os avisos apontam o que vale conferir. Aqui aparecem todos, com os
// lançamentos envolvidos para corrigir ou apagar, e Dispensar em cada um.
const todosAvisos = () => [...detectarAvisos(), ...detectarForaPadrao()];
function abrirAvisos() {
  const avisos = todosAvisos();
  if (!avisos.length) { fecharDlg(); return render(); }
  const porId = new Map(movs().map(m => [String(m.id), m]));
  const dlg = abrirDlg('<h3>Avisos (' + avisos.length + ')</h3>' +
    '<p class="sub">Toque em um lançamento para corrigir ou apagar.</p>' +
    avisos.map(a => '<div class="aviso-bloco"><strong>' + esc(a.titulo) + '</strong><p class="small">' + esc(a.detalhe) + '</p>' +
      (a.movs || []).map(id => porId.get(String(id))).filter(Boolean).map(m =>
        '<button type="button" class="linha aviso-mov" data-mov="' + esc(m.id) + '"><span>' +
        esc(diaCurto(m.date) + ' · ' + (descBonita(m.desc) || '(sem descrição)')) + '</span><strong>' + fmt(+m.amount || 0) + '</strong></button>').join('') +
      '<button type="button" class="chip" data-dispensar="' + esc(a.id) + '">Dispensar</button></div>').join('') +
    '<button type="button" class="btn sec" id="avisos-limpar">Dispensar todos</button>');
  const dispensar = async ids => {
    const topo = dlg.scrollTop;
    prefsAuto().avisosIgnorados.push(...ids);
    await salvar(); render(); abrirAvisos();
    $('#dlg').scrollTop = topo;
  };
  dlg.querySelectorAll('[data-mov]').forEach(b => b.onclick = () => editarMov(b.dataset.mov));
  dlg.querySelectorAll('[data-dispensar]').forEach(b => b.onclick = () => dispensar([b.dataset.dispensar]));
  $('#avisos-limpar', dlg).onclick = async () => {
    if (await confirmar('Dispensar os ' + avisos.length + ' avisos?')) dispensar(avisos.map(a => a.id));
  };
}
function htmlAvisosInicio() {
  if (!dados || !movs().length) return '';
  const avisos = [...detectarAvisos(), ...detectarForaPadrao()];
  if (!avisos.length) return '';
  const acao = a => a.movId ? ['Ver lançamento', ' data-mov="' + esc(a.movId) + '"']
    : /^orc-/.test(a.id) ? ['Ver orçamento', ' data-ir="gastos"']
    : /^pagar-/.test(a.id) ? ['Ver contas', ' data-ir="planejar"']
    : /^fat-/.test(a.id) ? ['Ver cartões', ' data-ir="cartoes"']
    : ['Ver extrato', ' data-ir="movs"'];
  const a = avisos[0], [rotulo, alvo] = acao(a);
  return '<section class="card alerta" id="avisos-inicio" aria-label="Avisos"><div class="alerta-item"><div class="alerta-topo">' + ladrilho('alerta', '', 'amb') +
    '<div class="item-meio"><strong>' + esc(a.titulo) + '</strong><span class="small">' + esc(a.detalhe) + '</span></div></div>' +
    '<div class="acoes2"><button type="button" class="btn aviso-ir"' + alvo + '>' + rotulo + '</button>' +
    '<button type="button" class="btn sec auto-ignorar" data-aviso="' + esc(a.id) + '">Dispensar</button></div>' +
    (avisos.length > 1 ? '<button type="button" class="lk c" id="avisos-todos">Ver os ' + avisos.length + ' avisos</button>' : '') +
    '</div></section>';
}
function gastosPorCategoria(doMes) {
  const porCat = {};
  for (const m of doMes) {
    if (m.kind !== 'expense') continue;
    porCat[m.category] = (porCat[m.category] || 0) - valorMes(m);
  }
  return Object.entries(porCat).filter(([,v]) => v > 0).sort((a,b) => b[1]-a[1]);
}
function htmlRosca(cats, total) {
  const partes = cats.slice(0, 4).map(([id, v]) => [corVisual(corCat(id)), v, nomeCat(id)]);
  const resto = cats.slice(4).reduce((s, [, v]) => s + v, 0);
  if (resto) partes.push(['var(--c-resto)', resto, 'Demais']);
  let ini = 0;
  const fatias = partes.map(([cor, v]) => {
    const pct = v / total * 100;
    const c = `<circle r="15.915" cx="20" cy="20" fill="none" style="stroke:${esc(cor)}" stroke-width="4.6" ` +
      `stroke-dasharray="${Math.max(0, pct - .8).toFixed(2)} ${(100 - Math.max(0, pct - .8)).toFixed(2)}" stroke-dashoffset="${(25 - ini).toFixed(2)}"/>`;
    ini += pct;
    return c;
  }).join('');
  return `<div class="rosca-cx"><div class="rosca"><svg viewBox="0 0 40 40" aria-hidden="true">${fatias}</svg>
    <div><span>Saiu no mês</span><strong>${fmt(total)}</strong></div></div>
    <div class="legenda">${partes.map(([cor, v, nome]) =>
      `<span><i class="dot" style="background:${esc(cor)}"></i><b>${esc(nome)}</b></span>`).join('')}</div></div>`;
}
// Projeção de um mês que ainda não chegou: o que já está lançado, parcelas,
// contas a pagar, recorrentes e a média do restante dos últimos 3 meses.
function projecaoMes(ym) {
  const hojeYm = hojeISO().slice(0, 7);
  const [a, n] = ym.split('-').map(Number), [ha, hn] = hojeYm.split('-').map(Number);
  const distancia = (a - ha) * 12 + n - hn;
  const soma = lista => lista.reduce((s, x) => s + x, 0);
  const valorDe = m => Math.abs(+m.amount || 0);
  const lancado = resumoMes(ym);
  const itens = { lancado: [], parcelas: [], recorrentes: [], contas: [] };
  for (const { m, n, total } of ultimasParcelas()) {
    const mesMov = mesDe(m);
    const passo = (a - +mesMov.slice(0, 4)) * 12 + (+ym.slice(5) - +mesMov.slice(5));
    if (passo > 0 && n + passo <= total)
      itens.parcelas.push([(descBonita(semParcela(m.desc).trim()) || 'Compra') + ' (' + (n + passo) + ' de ' + total + ')', valorDe(m)]);
  }
  const parcelas = soma(itens.parcelas.map(x => x[1]));
  const fixas = recorrentesFixas();
  for (const [k, g] of fixas)
    if (!lancado.doMes.some(m => m.kind === 'expense' && chaveRecorrente(m) === k))
      itens.recorrentes.push([descBonita(g.desc), g.valor]);
  const recorrentes = soma(itens.recorrentes.map(x => x[1]));
  for (const c of prefsAuto().contasPagar)
    if (!c.paga && String(c.vencimento).startsWith(ym)) itens.contas.push([c.descricao, Math.abs(+c.valor || 0)]);
  const contasMes = soma(itens.contas.map(x => x[1]));
  for (const m of lancado.doMes)
    if (m.kind === 'expense') itens.lancado.push([descBonita(m.desc) || 'Gasto', -valorMes(m)]);
  const jaLancado = Math.max(0, lancado.despesas);
  const total = jaLancado + parcelas + contasMes + recorrentes;
  const salario = salarioPrevisto();
  const receitas = Math.max(lancado.receitas, salario ? salario.valor : 0);
  return { distancia, jaLancado, parcelas, contas: contasMes, recorrentes, total,
    receitas, sobra: receitas ? receitas - total : null, itens };
}
function htmlProjecao(ym) {
  const p = projecaoMes(ym);
  const orc = categorias().reduce((s, c) => s + (+c.budget || 0), 0);
  const linha = (rotulo, v, itens) => v > 0.005
    ? `<details class="proj-grupo"><summary class="linha"><span class="rot">${rotulo}${ic('seta-b')}</span><span class="dinheiro">${fmt(v)}</span></summary>${
      itens.sort((x, y) => y[1] - x[1]).map(([nome, valor]) =>
        `<div class="linha proj-item"><span>${esc(nome)}</span><span class="dinheiro">${fmt(valor)}</span></div>`).join('')}</details>` : '';
  return `<div class="rotulo">Já comprometido em ${esc(MESES[+ym.slice(5) - 1])}</div>
    <div class="saldo-grande"><span class="dinheiro">${dinheiro(p.total)}</span></div>
    ${orc > 0 ? `<div class="hero-sub">${Math.round(p.total / orc * 100)}% do orçamento de ${fmt(orc)}</div>` : ''}
    <div class="projecao">${linha('Já lançado', p.jaLancado, p.itens.lancado)}${linha('Parcelas', p.parcelas, p.itens.parcelas)}${linha('Recorrentes', p.recorrentes, p.itens.recorrentes)}${linha('Contas a pagar', p.contas, p.itens.contas)}
    ${p.sobra === null ? '' : `<div class="linha"><span class="rot">Sobra para o resto</span><strong class="dinheiro ${p.sobra < 0 ? 'neg' : 'pos'}">${fmt(p.sobra)}</strong></div>`}</div>
    <p class="small">Só parcelas, compromissos fixos e contas a pagar; gastos do dia a dia ficam de fora. Toque em um valor para ver os itens.</p>`;
}
// Foto do perfil: recortada em quadrado e reduzida antes de guardar.
const fotoPerfil = () => /^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(dados?.fotoPerfil || '') ? dados.fotoPerfil : '';
function miolPerfil(nome) {
  return fotoPerfil() ? `<img class="foto" src="${fotoPerfil()}" alt="">` : nome ? esc(iniciais(nome)) : ic('pessoa');
}
// A foto do perfil vai sozinha para quem está pareado: uma miniatura pequena, que cabe num aviso.
function marcaFoto(foto) {
  let h = 5381;
  for (let i = 0; i < foto.length; i++) h = ((h * 33) ^ foto.charCodeAt(i)) >>> 0;
  return foto ? foto.length + '-' + h.toString(36) : 'sem';
}
async function miniaturaPerfil() {
  if (!fotoPerfil()) return '';
  const img = new Image();
  img.src = fotoPerfil();
  await img.decode();
  const tela = document.createElement('canvas');
  tela.width = tela.height = 96;
  tela.getContext('2d').drawImage(img, 0, 0, 96, 96);
  for (const q of [.78, .6, .4]) { const u = tela.toDataURL('image/jpeg', q); if (u.length <= 11000) return u; }
  return '';
}
let enviandoFoto = false;
async function sincronizarFotoPerfil(resumo) {
  const r = resumo || dados?.compartilhadoResumo;
  if (enviandoFoto || !r || !(r.parceiros || []).some(p => p.ativo)) return;
  const origem = marcaFoto(fotoPerfil());
  // Quem nunca teve foto não manda nada; quem já mandou esta, também não.
  if (r.fotoMinha === origem || (!fotoPerfil() && !r.fotoMinha)) return;
  enviandoFoto = true;
  try {
    const foto = await miniaturaPerfil();
    if (fotoPerfil() && !foto) return;
    const rr = await apiSync('/api/compartilhado/foto', { method: 'POST', body: JSON.stringify({ foto, origem }) });
    if (rr?.fotoMinha && dados.compartilhadoResumo) dados.compartilhadoResumo.fotoMinha = rr.fotoMinha;
  } catch {} finally { enviandoFoto = false; }
}
async function escolherFoto(arquivo) {
  const url = URL.createObjectURL(arquivo);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const lado = Math.min(img.naturalWidth, img.naturalHeight), tela = document.createElement('canvas');
    tela.width = tela.height = 256;
    tela.getContext('2d').drawImage(img, (img.naturalWidth - lado) / 2, (img.naturalHeight - lado) / 2, lado, lado, 0, 0, 256, 256);
    dados.fotoPerfil = tela.toDataURL('image/jpeg', .82);
    await salvar();
    render();
    sincronizarFotoPerfil();
  } catch { avisar('Não consegui abrir essa imagem. Tente outra foto.'); }
  finally { URL.revokeObjectURL(url); }
}
let investVirado = false;   // cartão de investimentos mostrando o verso (valor por instituição)
function telaInicio() {
  const r = resumoMes(mesAtual);
  const anterior = resumoMes(somarMes(mesAtual, -1));
  const variacao = anterior.qtd && anterior.saldo !== 0
    ? Math.round((r.saldo - anterior.saldo) / Math.abs(anterior.saldo) * 100) : null;
  const deltaHtml = !variacao ? '' :
    `<span class="delta ${variacao < 0 ? 'baixo' : ''}">${ic('sobe')}${Math.abs(variacao)}% ${variacao > 0 ? 'acima' : 'abaixo'} do mês anterior</span>`;
  const contasHtml = contas().map(c => {
    const daConta = r.doMes.filter(m => m.account === c.id);
    if (Number.isFinite(c.saldoBanco)) {
      const cartao = c.saldoTipo === 'CREDIT';
      return `<div class="conta-card clicavel" data-conta="${esc(c.id)}" role="button" tabindex="0" aria-label="Ver movimentações de ${esc(c.name)}">
      <small>${esc(c.type || 'Conta')}</small><div class="nome-conta">${esc(c.name)}</div>
      <div class="valor-conta ${!cartao && c.saldoBanco < 0 ? 'neg' : ''}"><span class="dinheiro">${fmt(c.saldoBanco)}</span></div><small>${cartao ? 'fatura em aberto' + (Number.isFinite(c.limiteLivre) ? ' · limite livre <span class="dinheiro">' + fmt(c.limiteLivre) + '</span>' : '') : 'saldo no banco'}</small></div>`;
    }
    const saldoInformado = c.balance ?? c.saldo;
    if (saldoInformado === undefined && !daConta.length) return '';
    const movimento = daConta.reduce((soma,m) =>
      soma + (m.kind === 'income' || m.kind === 'expense' ? (+m.amount||0) : 0), 0);
    const valor = saldoInformado === undefined ? movimento : +saldoInformado || 0;
    const rotulo = saldoInformado === undefined ? 'movimento no mês' : 'saldo informado';
    return `<div class="conta-card clicavel" data-conta="${esc(c.id)}" role="button" tabindex="0" aria-label="Ver movimentações de ${esc(c.name)}">
      <small>${esc(c.type || 'Conta')}</small><div class="nome-conta">${esc(c.name)}</div>
      <div class="valor-conta ${valor < 0 ? 'neg' : ''}">${fmt(valor)}</div><small>${rotulo}</small></div>`;
  }).join('');
  // Painel de saldos: só conta com saldo do banco; fatura de cartão fica na tela Cartões.
  const comSaldo = contas().filter(c => Number.isFinite(c.saldoBanco) && c.saldoTipo !== 'CREDIT');
  // No visual dos cartões: um por conta com saldo do banco, e um com o total investido.
  const dataCurta = iso => iso ? dataBR(new Date(Date.parse(iso) - 3 * 3600000).toISOString().slice(0, 10)).slice(0, 5) : '';
  const invest = (dados.investimentos || []).filter(i => Number.isFinite(i.saldo));
  const totalInvest = invest.reduce((s, i) => s + i.saldo, 0);
  const saldosHtml = comSaldo.map(c => `<button type="button" class="cc" data-conta="${esc(c.id)}" aria-label="Ver movimentações de ${esc(c.name)}">
      <span class="cc-nome">${esc(c.name)}</span><span class="cc-tipo">${esc(c.type || 'Conta')}</span>
      <span class="cc-rot">Saldo em conta${c.saldoEm ? ' · ' + dataCurta(c.saldoEm) : ''}</span><span class="cc-val"><span class="dinheiro">${fmt(c.saldoBanco)}</span></span></button>`).join('') +
    (invest.length ? `<button type="button" class="cc${investVirado ? ' virado' : ''}" id="card-invest" aria-expanded="${investVirado}" aria-label="Investimentos: toque para ${investVirado ? 'ver o total' : 'ver onde está cada valor'}">
      <span class="cc-frente"><span class="cc-nome">Investimentos</span><span class="cc-tipo">${invest.length === 1 ? esc(invest[0].nome) : invest.length + ' instituições · toque para ver'}</span>
      <span class="cc-rot">Total investido</span><span class="cc-val"><span class="dinheiro">${fmt(totalInvest)}</span></span></span>
      <span class="cc-verso"><span class="cc-tipo">Onde está</span>${[...invest].sort((a, b) => b.saldo - a.saldo).map(i => `<span class="cc-linha"><span>${esc(i.nome)}</span><span class="dinheiro">${fmt(i.saldo)}</span></span>`).join('')}
      <span class="cc-linha total"><span>Total${invest[0].em ? ' · ' + dataCurta(invest[0].em) : ''}</span><span class="dinheiro">${fmt(totalInvest)}</span></span></span></button>` : '');
  const recentes = [...r.doMes]
    .sort((a,b) => String(b.date).localeCompare(String(a.date)) || String(b.id).localeCompare(String(a.id)))
    .slice(0, 4);
  const recentesHtml = recentes.length ? recentes.map(linhaMovRecente).join('')
    : '<p class="small">Nenhuma movimentação neste mês.</p>';
  const oculto = valoresOcultos();
  const futuro = mesAtual > hojeISO().slice(0, 7);

  return `
  <section class="hero">
    <div class="hero-topo">${barraMes()}
      <button type="button" class="rb" id="olho" aria-pressed="${oculto}" aria-label="${oculto ? 'Mostrar valores' : 'Esconder valores'}">${ic(oculto ? 'olho-off' : 'olho')}</button></div>
    ${futuro ? htmlProjecao(mesAtual) : `<div class="rotulo">Sobrou em ${esc(MESES[+mesAtual.slice(5)-1])}</div>
    <div class="saldo-grande ${r.saldo>=0?'':'neg'}"><span class="dinheiro">${dinheiro(r.saldo)}</span></div>
    ${deltaHtml}
    ${graficoGastoMes(mesAtual)}`}
  </section>
  <div class="atalhos">
    <button type="button" class="atalho p" id="atalho-lancar">${ic('mais')}Lançar</button>
    <button type="button" class="atalho ir-dividir">${ic('dividir')}Dividir</button>
    <button type="button" class="atalho" id="atalho-cupom">${ic('ler')}Ler cupom</button>
  </div>
  ${futuro ? '' : `<div class="hero-kpis">
    <div class="kpi hero-kpi clicavel" data-kind="income" role="button" tabindex="0" aria-label="Ver receitas do mês"><div class="rot">Entrou</div>
      <div class="val"><span class="dinheiro">${dinheiro(r.receitas)}</span></div><div class="leg">${ic('entra', 'pos')}ver entradas</div></div>
    <div class="kpi hero-kpi clicavel" data-kind="expense" role="button" tabindex="0" aria-label="Ver gastos por categoria"><div class="rot">Saiu${ic('pizza')}</div>
      <div class="val"><span class="dinheiro">${dinheiro(r.despesas)}</span></div><div class="leg">${ic('sai', 'neg')}por categoria</div></div>
  </div>`}
  ${saldosHtml ? `<div class="secao-titulo">Saldos</div><div class="cc-trilho">${saldosHtml}</div>`
    : dados.ultimaSync && dados.saldosInfo ? `<div class="secao-titulo">Saldos</div><div class="cc-trilho"><button type="button" class="cc" id="card-sem-saldo">
      <span class="cc-nome">Saldo das contas</span><span class="cc-tipo">O banco ainda não informou</span>
      <span class="cc-rot">Toque para buscar agora</span><span class="cc-val">${ic('atualizar')}</span></button></div>` : ''}
  ${htmlAvisosInicio()}${htmlCompartilhadoInicio()}
  <div class="topo"><h2>Últimos lançamentos</h2><button type="button" class="lk" data-ir="movs">Ver extrato</button></div>
  <section class="folha">${recentesHtml}</section>
  <details class="mais" id="mais-inicio" ${maisAberto ? 'open' : ''}>
    <summary class="card faixa">${ladrilho('grafico', '', 'acc')}<span class="item-meio"><strong>Mais do mês</strong>
      <span class="small">Contas, previsão, metas e como o mês é composto</span></span>${ic('seta-b')}</summary>
    ${contasHtml && !saldosHtml && !(dados.ultimaSync && dados.saldosInfo) ? `<div class="secao-titulo">Contas</div><div class="contas-carrossel">${contasHtml}</div>` : ''}
    <div class="card"><h2>Saldo dia a dia</h2>${graficoCurvaMes(mesAtual)}
    <p class="small">${r.qtd} movimentações no mês. Pagamento de fatura e transferência entre suas contas não entram como despesa.</p></div>
    ${htmlAutomacoesInicio()}${htmlPlanejamentoInicio()}${htmlComposicaoMes()}
  </details>`;
}
// Para onde o dinheiro foi: rosca do mês ou evolução de seis meses, as
// categorias com o orçamento de cada uma e os maiores gastos.
let gastosModo = 'rosca';
function telaGastos() {
  const r = resumoMes(mesAtual);
  const cats = gastosPorCategoria(r.doMes);
  const total = cats.reduce((s, [, v]) => s + v, 0);
  const evoMeses = [];
  for (let i = 5; i >= 0; i--) evoMeses.push(somarMes(mesAtual, -i));
  const evoDados = evoMeses.map(ym => ({ ym, ...resumoMes(ym) }));
  const evoMax = Math.max(1, ...evoDados.flatMap(d => [d.receitas, d.despesas]));
  const evoHtml = `<div class="evo" role="img" aria-label="Entradas e saídas dos últimos 6 meses">${evoDados.map(d => `<div class="col">
      <div class="bars">
        <div class="b rec" style="height:${Math.max(2, d.receitas/evoMax*78)}px" title="Receitas ${fmt(d.receitas)}"></div>
        <div class="b desp" style="height:${Math.max(2, d.despesas/evoMax*78)}px" title="Despesas ${fmt(d.despesas)}"></div>
      </div>
      <div class="rot">${MESES[+d.ym.slice(5)-1].slice(0,3)}</div>
    </div>`).join('')}</div>
    <div class="leg-evo"><span><i style="background:var(--pos)"></i>Entrou</span><span><i style="background:var(--ink3)"></i>Saiu</span></div>
    <div class="linha"><span class="rot">Média de saída em 6 meses</span><strong>${fmt(evoDados.reduce((s, d) => s + d.despesas, 0) / 6)}</strong></div>`;
  const catsHtml = cats.map(([id, v]) => {
    const orc = catPorId(id)?.budget || 0;
    const itens = r.doMes.filter(m => m.kind === 'expense' && m.category === id)
      .sort((a,b) => String(b.date).localeCompare(String(a.date))).slice(0, 4);
    return `<details class="cat" name="cat"><summary>${ladrilho(iconeCat(id), corCat(id))}
      <span class="item-meio"><strong>${esc(nomeCat(id))}</strong><span class="small">${Math.round(v / total * 100)}% dos gastos</span></span>
      <span class="item-fim">${fmt(v)}${orc > 0 && v > orc ? `<small><span class="etq amb">${fmt(v - orc)} acima</span></small>` : ''}</span></summary>
      ${orc>0 ? `<div class="bar"><i class="${v>orc ? 'over':''}" style="width:${Math.min(100, v/orc*100)}%"></i></div>
        <div class="linha"><span class="rot">Limite ${fmt(orc)}</span><span>${Math.round(v/orc*100)}%</span></div>` : ''}
      ${itens.map(m => `<div class="linha mov-recente" data-id="${esc(m.id)}"><span class="rot">${esc(descBonita(m.desc) || '(sem descrição)')}</span><span>${fmt(-(+m.amount||0))}</span></div>`).join('')}
      <button type="button" class="chip catrow clicavel" data-cat="${esc(id)}">Ver no extrato</button></details>`;
  }).join('');
  const maiores = r.doMes.filter(m => m.kind === 'expense' && (+m.amount || 0) < 0)
    .sort((a, b) => (+a.amount || 0) - (+b.amount || 0)).slice(0, 5);
  return `
  <div class="card">
    <div class="seg" role="group" aria-label="O que mostrar">
      <button type="button" data-gastos-modo="rosca" aria-pressed="${gastosModo === 'rosca'}">Categorias</button>
      <button type="button" data-gastos-modo="evolucao" aria-pressed="${gastosModo === 'evolucao'}">6 meses</button></div>
    ${gastosModo === 'evolucao' ? evoHtml : (cats.length ? htmlRosca(cats, total) : '<p class="small">Sem despesas neste mês.</p>')}
  </div>
  ${cats.length ? `<div class="topo"><h2>Por categoria</h2><button type="button" class="lk" data-ir="ajustes" data-secao="categorias">Ajustar orçamento</button></div>
  <div class="card" style="padding:4px 16px">${catsHtml}</div>` : ''}
  ${maiores.length ? `<div class="topo"><h2>Maiores gastos</h2></div>
  <section class="card lista">${maiores.map(linhaMovRecente).join('')}</section>` : ''}`;
}

function movsFiltradas() {
  const busca = filtros.busca.toLowerCase().trim();
  return movs()
    .filter(m => mesDe(m) === mesAtual)
    .filter(m => !filtros.kind || m.kind === filtros.kind)
    .filter(m => !filtros.category || m.category === filtros.category)
    .filter(m => !filtros.account || m.account === filtros.account)
    .filter(m => !filtros.dividido || m._dividido)
    .filter(m => !busca || String(m.desc||'').toLowerCase().includes(busca))
    .sort((a,b) => String(b.date).localeCompare(String(a.date)));
}
function linhaMov(m) {
  const v = +m.amount || 0;
  const cls = m.kind === 'income' ? 'pos' : (m.kind === 'neutral' ? 'neutro' : (v < 0 ? '' : 'pos'));
  return `<div class="mov" data-id="${esc(m.id)}" role="button" tabindex="0">
    ${ladrilhoMov(m)}
    <div><div class="desc">${esc(descBonita(m.desc) || '(sem descrição)')}</div>
    <div class="info">${esc(nomeCat(m.category))} · ${esc(nomeConta(m.account))}${m.kind==='neutral'?' · neutro':''}${mesDe(m) !== String(m.date).slice(0, 7) ? ' · conta em ' + esc(MESES[+mesDe(m).slice(5) - 1]) : ''}${m._dividido?` · <span class="pos">dividido com ${esc(m._dividido)}${m._parteMinha != null ? ' · sua parte ' + fmt(+m._parteMinha) : ''}</span>`:''}</div></div>
    <div class="valor ${cls}">${fmt(v)}${m.parc ? `<span class="parc">${esc(String(m.parc).replace('/', ' de '))}</span>` : ''}</div>
  </div>`;
}
let filtrosAbertos = false, buscaAberta = false;
function htmlDias(lista) {
  const dias = new Map();
  for (const m of lista) dias.set(m.date, [...(dias.get(m.date) || []), m]);
  return [...dias].map(([data, itens]) => {
    const contam = itens.filter(m => m.kind !== 'neutral');
    const soma = contam.reduce((s, m) => s + (+m.amount || 0), 0);
    return `<div class="dia"><span>${esc(rotuloDia(data))}</span>${contam.length ? `<span aria-hidden="true">·</span><span>${comSinalMais(soma)}</span>` : ''}</div>
      <div class="grupo-dia">${itens.map(linhaMov).join('')}</div>`;
  }).join('');
}
function telaMovs() {
  const lista = movsFiltradas();
  const optsCat = ['<option value="">Todas as categorias</option>']
    .concat(categorias().map(c => `<option value="${esc(c.id)}" ${filtros.category===c.id?'selected':''}>${esc(c.name)}</option>`)).join('');
  const optsConta = ['<option value="">Todas as contas</option>']
    .concat(contas().map(c => `<option value="${esc(c.id)}" ${filtros.account===c.id?'selected':''}>${esc(c.name)}</option>`)).join('');
  const chip = (kind, nome) => `<button type="button" class="chip kind${filtros.kind===kind && !filtros.dividido?' on':''}" data-kind="${kind}">${nome}</button>`;
  const abertos = filtrosAbertos || filtros.category || filtros.kind === 'neutral';
  return `
  <div class="filtro-linha"><label class="pilula"><select id="f-conta" aria-label="Conta">${optsConta}</select></label>${barraMes()}</div>
  <input id="f-busca" type="search" placeholder="Buscar por descrição" aria-label="Buscar por descrição" value="${esc(filtros.busca)}" ${buscaAberta || filtros.busca ? '' : 'hidden'}>
  <div class="chips rolar">${chip('', 'Tudo')}${chip('expense', 'Saídas')}${chip('income', 'Entradas')}
    <button type="button" class="chip${filtros.dividido?' on':''}" id="f-divididos">Divididos</button></div>
  <div id="f-extra" class="filtros" ${abertos ? '' : 'hidden'}>
    <select id="f-kind" aria-label="Tipo">
      <option value="">Receitas e despesas</option>
      <option value="expense" ${filtros.kind==='expense'?'selected':''}>Só despesas</option>
      <option value="income" ${filtros.kind==='income'?'selected':''}>Só receitas</option>
      <option value="neutral" ${filtros.kind==='neutral'?'selected':''}>Só neutros</option>
    </select>
    <select id="f-cat" aria-label="Categoria">${optsCat}</select>
  </div>
  <div id="lista-movs">${htmlDias(lista.slice(0, limiteMovs)) || '<p class="small vazio">Nada por aqui com esses filtros.</p>'}</div>
  ${lista.length > limiteMovs ? '<button class="btn sec" id="mais-movs">Mostrar mais</button>' : ''}`;
}

// Cartões: um por vez no carrossel; o que vem abaixo é do cartão escolhido.
let cartaoSel = null;
function telaCartoes() {
  const cartoes = contas().filter(c => /cart/i.test(c.type || '') || /cc/.test(c.id));
  const mes = MESES[+mesAtual.slice(5)-1];
  const topo = `<div class="topo"><h2>Seus cartões</h2><button type="button" class="lk" data-ir="ajustes" data-secao="bancos">${ic('mais')}Conectar banco</button></div>`;
  if (!cartoes.length) return topo + '<div class="card"><p class="small vazio">Nenhum cartão por aqui ainda. Conecte o banco do cartão para as compras aparecerem.</p></div>';
  const calc = c => {
    const doMes = movs().filter(m => m.account === c.id && mesDe(m) === mesAtual);
    const total = -doMes.filter(m => (+m.amount||0) < 0).reduce((s,m) => s + (+m.amount||0), 0);
    // Parcelas futuras estimadas a partir das parcelas já vistas (x/y).
    let futuras = 0, qtdFuturas = 0;
    const proximas = [0, 0, 0];
    for (const m of doMes) {
      const partes = String(m.parc || '').match(/^(\d+)\/(\d+)$/);
      if (!partes) continue;
      const restam = +partes[2] - +partes[1], valor = Math.abs(+m.amount||0);
      if (restam <= 0) continue;
      futuras += valor * restam;
      qtdFuturas += restam;
      for (let i = 0; i < Math.min(3, restam); i++) proximas[i] += valor;
    }
    return { c, doMes, total, futuras, qtdFuturas, proximas };
  };
  const todos = cartoes.map(calc);
  const sel = todos.find(x => x.c.id === cartaoSel) || todos.find(x => x.doMes.length) || todos[0];
  const { c, doMes, total, futuras, qtdFuturas, proximas } = sel;
  const trilho = `<div class="cc-trilho">${todos.map(x => `<button type="button" class="cc${x === sel ? ' on' : ''}" data-cartao="${esc(x.c.id)}" aria-pressed="${x === sel}">
      <span class="cc-nome">${esc(x.c.name)}</span><span class="cc-tipo">${esc(x.c.type || 'Cartão')}</span>
      <span class="cc-rot">Compras de ${esc(mes)}</span><span class="cc-val">${dinheiro(x.total)}</span></button>`).join('')}</div>`;
  // Ciclo da fatura só existe para o mês em andamento e com o dia de fechamento informado.
  const pf = mesAtual === hojeISO().slice(0, 7) ? previsaoFatura(c.id) : null;
  const ciclo = pf && pf.fechamentoDia ? pf : null;
  const faltam = ciclo ? Math.max(0, diasEntre(hojeISO(), ciclo.fimCiclo)) : 0;
  const resumo = `<div class="card"><div class="topo"><h2>Compras de ${esc(mes)}</h2>${ciclo
      ? `<span class="etq amb">${faltam === 0 ? 'fecha hoje' : 'fecha em ' + faltam + (faltam === 1 ? ' dia' : ' dias')}</span>` : ''}</div>
    ${c.limit ? `<div class="bar"><i class="${total > c.limit ? 'over' : ''}" style="width:${Math.min(100, total/c.limit*100)}%"></i></div>
      <div class="linha"><span class="rot">${Math.round(total/c.limit*100)}% do limite de ${fmt(c.limit)}</span><span>Livre ${fmt(c.limit - total)}</span></div>`
      : `<p class="small">${doMes.length ? doMes.length + (doMes.length === 1 ? ' compra' : ' compras') + ' somando ' + fmt(total) + '.' : 'Nenhuma compra neste mês.'}</p>`}
    ${ciclo ? `<div class="linha"><span class="rot">Fatura em aberto</span><strong>${fmt(ciclo.somaAtual)}</strong></div>
      <div class="linha"><span class="rot">Previsão até fechar</span><span class="${ciclo.acimaDoLimite ? 'amb' : ''}">${fmt(ciclo.projecao)}</span></div>
      <div class="duo"><div><span class="small">Fecha</span><strong>${esc(diaCurto(ciclo.fimCiclo))}</strong></div>
      <div><span class="small">Vence</span><strong>${c.vencimentoDia ? 'dia ' + esc(c.vencimentoDia) : 'não informado'}</strong></div></div>` : ''}
  </div>`;
  const faturas = [total, ...proximas];
  const maior = Math.max(1, ...faturas);
  const proximasHtml = futuras ? `<div class="card"><h2>Próximas faturas</h2><div class="evo" role="img" aria-label="Parcelas estimadas dos próximos meses">${faturas.map((v, i) => `<div class="col">
      <span class="small">${fmt(v).replace(/,\d\d$/, '')}</span>
      <div class="bars"><div class="b ${i ? 'desp' : 'atual'}" style="height:${Math.max(3, v/maior*70)}px;width:26px"></div></div>
      <div class="rot">${MESES[+somarMes(mesAtual, i).slice(5)-1].slice(0,3)}</div></div>`).join('')}</div>
    ${dados?.config?.ocultarParcelasFuturas ? '' : `<div class="linha"><span class="rot">Parcelas futuras estimadas</span><span class="amb">${fmt(futuras)} em ${qtdFuturas} ${qtdFuturas === 1 ? 'parcela' : 'parcelas'}</span></div>`}</div>` : '';
  const itens = [...doMes].sort((a,b) => String(b.date).localeCompare(String(a.date))).slice(0, 5);
  const compras = itens.length ? `<div class="topo"><h2>Últimas compras</h2>${doMes.length > itens.length
      ? `<button type="button" class="lk" data-conta-extrato="${esc(c.id)}">Ver as ${doMes.length}</button>` : ''}</div>
    <section class="card lista">${itens.map(linhaMov).join('')}</section>` : '';
  return topo + trilho + resumo + proximasHtml + compras;
}
