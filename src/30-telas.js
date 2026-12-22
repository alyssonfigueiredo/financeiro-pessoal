/* ---------- telas ---------- */
function barraMes() {
  return `<div class="monthbar">
    <button id="mes-ant" aria-label="Mês anterior">‹</button>
    <div class="mes">${rotuloMes(mesAtual)}</div>
    <button id="mes-prox" aria-label="Próximo mês">›</button>
  </div>`;
}
function ligarBarraMes() {
  $('#mes-ant')?.addEventListener('click', () => { mesAtual = somarMes(mesAtual,-1); render(); });
  $('#mes-prox')?.addEventListener('click', () => { mesAtual = somarMes(mesAtual, 1); render(); });
}
function telaVazia() {
  return `<div class="card"><div class="vazio">
    <p><strong>Bem-vindo ao seu Financeiro.</strong></p>
    <p>Conecte suas contas em <strong>Ajustes</strong> para trazer as movimentações
    dos bancos, ou comece agora com as categorias padrão e lance na mão.
    Se você já usa o app em outro aparelho, importe o backup exportado de lá.</p>
    <button class="btn" id="comecar-zero">Começar agora</button>
    <label class="btn sec" for="arquivo">Importar backup</label>
    <input type="file" id="arquivo" accept="application/json,.json" hidden>
    <p class="small" id="msg-import"></p>
  </div></div>`;
}

function graficoCurvaMes(ym) {
  const [ano, mes] = ym.split('-').map(Number);
  const ultimoDia = new Date(ano, mes, 0).getDate();
  const porDia = Array(ultimoDia + 1).fill(0);
  for (const m of movs()) {
    if (!String(m.date).startsWith(ym)) continue;
    const dia = +String(m.date).slice(8,10);
    if (dia >= 1 && dia <= ultimoDia) {
      if (m.kind === 'income') porDia[dia] += (+m.amount||0);
      if (m.kind === 'expense') porDia[dia] += (+m.amount||0);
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
    <polygon points="${area}" fill="rgba(56,182,211,.18)"></polygon>
    <polyline points="${linha}" fill="none" stroke="#38b6d3" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"></polyline>
  </svg>`;
}
function iconeMov(m) {
  const caminho = m.kind === 'income'
    ? '<path d="M5 15L15 5M8 5h7v7"/>'
    : m.kind === 'neutral'
      ? '<path d="M4 10h12M12 5l5 5-5 5"/>'
      : '<path d="M15 5L5 15M12 15H5V8"/>';
  return `<span class="mov-icone" aria-hidden="true"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${caminho}</svg></span>`;
}
function linhaMovRecente(m) {
  const v = +m.amount || 0;
  const cls = m.kind === 'income' ? 'pos' : (m.kind === 'neutral' ? 'neutro' : '');
  const data = String(m.date).slice(8,10) + '/' + String(m.date).slice(5,7);
  return `<div class="mov mov-recente" data-id="${esc(m.id)}">
    ${iconeMov(m)}
    <div style="flex:1;min-width:0"><div class="desc">${esc(m.desc || '(sem descrição)')}</div>
    <div class="info">${data} · ${esc(nomeConta(m.account))}<span class="tag">${esc(nomeCat(m.category))}</span>${m.kind==='neutral'?'<span class="tag">neutro</span>':''}</div></div>
    <div class="valor ${cls}">${fmt(v)}${m.parc ? `<span class="parc">parcela ${esc(m.parc)}</span>` : ''}</div>
  </div>`;
}
let maisAberto = false;
function htmlAvisosInicio() {
  if (!dados || !movs().length) return '';
  const avisos = [...detectarAvisos(), ...detectarForaPadrao()];
  if (!avisos.length) return '';
  return '<div class="card"><h2>Avisos</h2>' + avisos.map(a =>
    '<div class="linha" style="align-items:flex-start"><div style="flex:1"><strong>' + esc(a.titulo) +
    '</strong><div class="small">' + esc(a.detalhe) + '</div></div>' +
    '<button class="btn sec auto-ignorar" data-aviso="' + esc(a.id) + '" style="width:auto;padding:6px 10px">Ignorar</button></div>'
  ).join('') + '</div>';
}
function telaInicio() {
  const r = resumoMes(mesAtual);
  const porCat = {};
  for (const m of r.doMes) {
    if (m.kind !== 'expense') continue;
    porCat[m.category] = (porCat[m.category] || 0) - (+m.amount||0);
  }
  const cats = Object.entries(porCat).filter(([,v]) => v > 0).sort((a,b) => b[1]-a[1]);
  const maior = cats[0]?.[1] || 1;
  const catsHtml = cats.length ? cats.map(([id, v]) => {
    const orc = catPorId(id)?.budget || 0;
    const pct = orc > 0 ? Math.min(100, v/orc*100) : v/maior*100;
    const meta = orc > 0
      ? `${fmt(v)} de ${fmt(orc)} de orçamento (${Math.round(v/orc*100)}%)`
      : fmt(v);
    return `<div class="catrow clicavel" data-cat="${esc(id)}" role="button" aria-label="Ver detalhe de ${esc(nomeCat(id))}">
      <div class="top"><span class="nome"><span class="dot" style="background:${corCat(id)}"></span>${esc(nomeCat(id))}</span>
      <span>${fmt(v)} <span class="seta">›</span></span></div>
      <div class="bar"><i class="${orc>0 && v>orc ? 'over':''}" style="width:${pct}%;background:${orc>0 && v>orc ? '' : corCat(id)}"></i></div>
      <div class="meta">${meta}</div>
    </div>`;
  }).join('') : '<p class="small">Sem despesas neste mês.</p>';

  const evoMeses = [];
  for (let i = 5; i >= 0; i--) evoMeses.push(somarMes(mesAtual, -i));
  const evoDados = evoMeses.map(ym => ({ ym, ...resumoMes(ym) }));
  const evoMax = Math.max(1, ...evoDados.flatMap(d => [d.receitas, d.despesas]));
  const evoHtml = evoDados.map(d => `<div class="col">
      <div class="bars">
        <div class="b rec" style="height:${Math.max(2, d.receitas/evoMax*78)}px" title="Receitas ${fmt(d.receitas)}"></div>
        <div class="b desp" style="height:${Math.max(2, d.despesas/evoMax*78)}px" title="Despesas ${fmt(d.despesas)}"></div>
      </div>
      <div class="rot">${MESES[+d.ym.slice(5)-1].slice(0,3)}</div>
    </div>`).join('');

  const anterior = resumoMes(somarMes(mesAtual, -1));
  const variacao = anterior.qtd && anterior.saldo !== 0
    ? Math.round((r.saldo - anterior.saldo) / Math.abs(anterior.saldo) * 100) : null;
  const deltaHtml = variacao === null ? '' :
    `<span class="delta ${variacao < 0 ? 'baixo' : ''}">${variacao >= 0 ? '▲' : '▼'} ${Math.abs(variacao)}% vs mês anterior</span>`;
  const contasHtml = contas().map(c => {
    const daConta = r.doMes.filter(m => m.account === c.id);
    const saldoInformado = c.balance ?? c.saldo;
    if (saldoInformado === undefined && !daConta.length) return '';
    const movimento = daConta.reduce((soma,m) =>
      soma + (m.kind === 'income' || m.kind === 'expense' ? (+m.amount||0) : 0), 0);
    const valor = saldoInformado === undefined ? movimento : +saldoInformado || 0;
    const rotulo = saldoInformado === undefined ? 'movimento no mês' : 'saldo informado';
    return `<div class="conta-card clicavel" data-conta="${esc(c.id)}" role="button" aria-label="Ver movimentações de ${esc(c.name)}">
      <small>${esc(c.type || 'Conta')}</small><div class="nome-conta">${esc(c.name)}</div>
      <div class="valor-conta ${valor < 0 ? 'neg' : ''}">${fmt(valor)}</div><small>${rotulo} ›</small></div>`;
  }).join('');
  const recentes = [...r.doMes]
    .sort((a,b) => String(b.date).localeCompare(String(a.date)) || String(b.id).localeCompare(String(a.id)))
    .slice(0, 6);
  const recentesHtml = recentes.length ? recentes.map(linhaMovRecente).join('')
    : '<p class="small">Nenhuma movimentação neste mês.</p>';

  return barraMes() + `
  <section class="hero">
    <div class="rotulo">Saldo de ${esc(rotuloMes(mesAtual))}</div>
    <div class="saldo-grande ${r.saldo>=0?'pos':'neg'}">${fmt(r.saldo)}</div>
    ${deltaHtml}
    ${graficoCurvaMes(mesAtual)}
    <div class="hero-kpis">
      <div class="kpi hero-kpi clicavel" data-kind="income" role="button" aria-label="Ver receitas do mês"><div class="rot">Receitas ›</div><div class="val pos">${fmt(r.receitas)}</div></div>
      <div class="kpi hero-kpi clicavel" data-kind="expense" role="button" aria-label="Ver despesas do mês"><div class="rot">Despesas ›</div><div class="val neg">${fmt(r.despesas)}</div></div>
    </div>
    <p class="small" style="margin:0 0 14px">${r.qtd} movimentações no mês. Pagamento de fatura e transferência entre suas contas não entram como despesa.</p>
  </section>
  ${htmlAvisosInicio()}${htmlCompartilhadoInicio()}
  <section class="folha"><h2>Movimentações recentes</h2>${recentesHtml}</section>
  <div class="card"><h2>Gastos por categoria</h2>${catsHtml}</div>
  ${contasHtml ? `<div class="secao-titulo">Contas</div><div class="contas-carrossel">${contasHtml}</div>` : ''}
  <details class="mais" id="mais-inicio" ${maisAberto ? 'open' : ''}>
    <summary class="btn sec">Mais: previsão, semana, metas e evolução</summary>
    ${htmlAutomacoesInicio()}${htmlPlanejamentoInicio()}${htmlComposicaoMes()}
    <div class="card"><h2>Últimos 6 meses</h2><div class="evo">${evoHtml}</div>
    <p class="small"><span class="pos">■</span> receitas &nbsp; <span class="amb">■</span> despesas</p></div>
  </details>
  <button class="fab" id="novo-lanc" aria-label="Novo lançamento">＋</button>`;
}

function movsFiltradas() {
  const busca = filtros.busca.toLowerCase().trim();
  return movs()
    .filter(m => String(m.date).startsWith(mesAtual))
    .filter(m => !filtros.kind || m.kind === filtros.kind)
    .filter(m => !filtros.category || m.category === filtros.category)
    .filter(m => !filtros.account || m.account === filtros.account)
    .filter(m => !busca || String(m.desc||'').toLowerCase().includes(busca))
    .sort((a,b) => String(b.date).localeCompare(String(a.date)));
}
function linhaMov(m) {
  const v = +m.amount || 0;
  const cls = m.kind === 'income' ? 'pos' : (m.kind === 'neutral' ? '' : (v < 0 ? '' : 'pos'));
  const data = String(m.date).slice(8,10) + '/' + String(m.date).slice(5,7);
  return `<div class="mov" data-id="${esc(m.id)}">
    <div><div class="desc">${esc(m.desc || '(sem descrição)')}</div>
    <div class="info">${data} · ${esc(nomeConta(m.account))}<span class="tag">${esc(nomeCat(m.category))}</span>${m.kind==='neutral'?'<span class="tag">neutro</span>':''}</div></div>
    <div class="valor ${cls}">${fmt(v)}${m.parc ? `<span class="parc">parcela ${esc(m.parc)}</span>` : ''}</div>
  </div>`;
}
function telaMovs() {
  const lista = movsFiltradas();
  const optsCat = ['<option value="">Todas as categorias</option>']
    .concat(categorias().map(c => `<option value="${esc(c.id)}" ${filtros.category===c.id?'selected':''}>${esc(c.name)}</option>`)).join('');
  const optsConta = ['<option value="">Todas as contas</option>']
    .concat(contas().map(c => `<option value="${esc(c.id)}" ${filtros.account===c.id?'selected':''}>${esc(c.name)}</option>`)).join('');
  return barraMes() + `
  <div class="card">
    <input id="f-busca" type="search" placeholder="Buscar descrição..." value="${esc(filtros.busca)}">
    <div class="filtros">
      <select id="f-kind">
        <option value="">Receitas e despesas</option>
        <option value="expense" ${filtros.kind==='expense'?'selected':''}>Só despesas</option>
        <option value="income" ${filtros.kind==='income'?'selected':''}>Só receitas</option>
        <option value="neutral" ${filtros.kind==='neutral'?'selected':''}>Só neutros</option>
      </select>
      <select id="f-cat">${optsCat}</select>
    </div>
    <select id="f-conta">${optsConta}</select>
    <p class="small">${lista.length} movimentações. Toque numa para corrigir categoria ou tipo.</p>
    <div id="lista-movs">${lista.slice(0, limiteMovs).map(linhaMov).join('') || '<p class="small">Nada por aqui com esses filtros.</p>'}</div>
    ${lista.length > limiteMovs ? '<button class="btn sec" id="mais-movs">Mostrar mais</button>' : ''}
  </div>
  <button class="fab" id="novo-lanc" aria-label="Novo lançamento">＋</button>`;
}

function telaCartoes() {
  const cartoes = contas().filter(c => /cart/i.test(c.type || '') || /cc/.test(c.id));
  const html = cartoes.map(c => {
    const doMes = movs().filter(m => m.account === c.id && String(m.date).startsWith(mesAtual));
    const total = -doMes.filter(m => (+m.amount||0) < 0).reduce((s,m) => s + (+m.amount||0), 0);
    // Parcelas futuras estimadas a partir das parcelas já vistas (x/y).
    let futuras = 0, qtdFuturas = 0;
    for (const m of movs()) {
      if (m.account !== c.id || !m.parc) continue;
      const partes = String(m.parc).match(/^(\d+)\/(\d+)$/);
      if (!partes) continue;
      const atual = +partes[1], totalP = +partes[2];
      if (String(m.date).startsWith(mesAtual) && atual < totalP) {
        futuras += Math.abs(+m.amount||0) * (totalP - atual);
        qtdFuturas += (totalP - atual);
      }
    }
    if (!doMes.length && !futuras) return '';
    return `<div class="card"><h2 style="color:${esc(c.color||'#5ecfb0')}">${esc(c.name)}</h2>
      <div class="linha"><span class="rot">Compras no mês</span><strong>${fmt(total)}</strong></div>
      <div class="linha"><span class="rot">Lançamentos</span><span>${doMes.length}</span></div>
      ${futuras ? `<div class="linha"><span class="rot">Parcelas futuras estimadas</span><span class="amb">${fmt(futuras)} em ${qtdFuturas}</span></div>` : ''}
      ${c.limit ? `<div class="linha"><span class="rot">Limite informado</span><span>${fmt(c.limit)}</span></div>` : ''}
    </div>`;
  }).join('');
  return barraMes() + (html || '<div class="card"><p class="small">Nenhuma compra de cartão neste mês.</p></div>');
}

