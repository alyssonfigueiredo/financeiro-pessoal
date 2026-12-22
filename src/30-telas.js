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
  return '<details class="card avisos"><summary><span class="amb">' + esc(avisos[0].titulo) + '</span><span class="small">' +
    avisos.length + (avisos.length > 1 ? ' avisos' : ' aviso') + '</span></summary>' + avisos.map(a =>
    '<div class="linha" style="align-items:flex-start"><div style="flex:1"><strong>' + esc(a.titulo) +
    '</strong><div class="small">' + esc(a.detalhe) + '</div></div>' +
    '<button class="btn sec auto-ignorar" data-aviso="' + esc(a.id) + '" style="width:auto;padding:6px 10px">Ignorar</button></div>'
  ).join('') + '</details>';
}
function htmlRosca(cats, total) {
  const partes = cats.slice(0, 4).map(([id, v]) => [corCat(id), v]);
  const resto = cats.slice(4).reduce((s, [, v]) => s + v, 0);
  if (resto) partes.push(['#5b7285', resto]);
  let ini = 0;
  const fatias = partes.map(([cor, v]) => {
    const pct = v / total * 100;
    const c = `<circle r="15.915" cx="20" cy="20" fill="none" stroke="${esc(cor)}" stroke-width="4" ` +
      `stroke-dasharray="${Math.max(0, pct - .8).toFixed(2)} ${(100 - Math.max(0, pct - .8)).toFixed(2)}" stroke-dashoffset="${(25 - ini).toFixed(2)}"/>`;
    ini += pct;
    return c;
  }).join('');
  return `<div class="rosca"><svg viewBox="0 0 40 40" aria-hidden="true">${fatias}</svg>
    <div><strong>${fmt(total)}</strong><span>saiu</span></div></div>`;
}
function telaInicio() {
  const r = resumoMes(mesAtual);
  const porCat = {};
  for (const m of r.doMes) {
    if (m.kind !== 'expense') continue;
    porCat[m.category] = (porCat[m.category] || 0) - (+m.amount||0);
  }
  const cats = Object.entries(porCat).filter(([,v]) => v > 0).sort((a,b) => b[1]-a[1]);
  const totalCats = cats.reduce((s, [, v]) => s + v, 0);
  const catsHtml = cats.length ? htmlRosca(cats, totalCats) + cats.map(([id, v]) => {
    const orc = catPorId(id)?.budget || 0;
    const itens = r.doMes.filter(m => m.kind === 'expense' && m.category === id)
      .sort((a,b) => String(b.date).localeCompare(String(a.date))).slice(0, 4);
    return `<details class="cat" name="cat"><summary><span class="dot" style="background:${corCat(id)}"></span>
      <span class="nome">${esc(nomeCat(id))}</span><span class="${orc>0 && v>orc ? 'amb' : ''}">${fmt(v)}</span></summary>
      ${orc>0 ? `<div class="bar"><i class="${v>orc ? 'over':''}" style="width:${Math.min(100, v/orc*100)}%;background:${v>orc ? '' : corCat(id)}"></i></div>
        <div class="linha"><span class="rot">Limite ${fmt(orc)}</span><span>${Math.round(v/orc*100)}%</span></div>` : ''}
      ${itens.map(m => `<div class="linha mov-recente" data-id="${esc(m.id)}"><span class="rot">${esc(m.desc || '(sem descrição)')}</span><span>${fmt(-(+m.amount||0))}</span></div>`).join('')}
      <button type="button" class="chip catrow clicavel" data-cat="${esc(id)}">Ver no extrato</button></details>`;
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
    .slice(0, 3);
  const recentesHtml = recentes.length ? recentes.map(linhaMovRecente).join('')
    : '<p class="small">Nenhuma movimentação neste mês.</p>';

  return barraMes() + `
  <section class="hero">
    <div class="rotulo">Sobrou em ${esc(MESES[+mesAtual.slice(5)-1])}</div>
    <div class="saldo-grande ${r.saldo>=0?'':'neg'}">${fmt(r.saldo)}</div>
    ${deltaHtml}
    <div class="hero-kpis">
      <div class="kpi hero-kpi clicavel" data-kind="income" role="button" aria-label="Ver receitas do mês"><div class="rot">Entrou</div><div class="val pos">${fmt(r.receitas)}</div></div>
      <div class="kpi hero-kpi clicavel" data-kind="expense" role="button" aria-label="Ver despesas do mês"><div class="rot">Saiu</div><div class="val neg">${fmt(r.despesas)}</div></div>
    </div>
  </section>
  ${htmlCompartilhadoInicio()}${htmlAvisosInicio()}
  <section class="card"><h2>Para onde foi</h2>${catsHtml}</section>
  <section class="folha"><h2>Últimos lançamentos</h2>${recentesHtml}</section>
  <details class="mais" id="mais-inicio" ${maisAberto ? 'open' : ''}>
    <summary class="btn sec">Mais: contas, previsão, metas e evolução</summary>
    ${contasHtml ? `<div class="secao-titulo">Contas</div><div class="contas-carrossel">${contasHtml}</div>` : ''}
    <div class="card"><h2>Saldo dia a dia</h2>${graficoCurvaMes(mesAtual)}
    <p class="small">${r.qtd} movimentações no mês. Pagamento de fatura e transferência entre suas contas não entram como despesa.</p></div>
    ${htmlAutomacoesInicio()}${htmlPlanejamentoInicio()}${htmlComposicaoMes()}
    <div class="card"><h2>Últimos 6 meses</h2><div class="evo">${evoHtml}</div>
    <p class="small"><span class="pos">■</span> receitas &nbsp; <span class="amb">■</span> despesas</p></div>
  </details>`;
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
  return `<div class="mov" data-id="${esc(m.id)}">
    <div><div class="desc">${esc(m.desc || '(sem descrição)')}</div>
    <div class="info">${esc(nomeCat(m.category))} · ${esc(nomeConta(m.account))}${m.kind==='neutral'?' · neutro':''}${m._dividido?` · <span class="pos">dividido com ${esc(m._dividido)}</span>`:''}</div></div>
    <div class="valor ${cls}">${fmt(v)}${m.parc ? `<span class="parc">parcela ${esc(m.parc)}</span>` : ''}</div>
  </div>`;
}
let filtrosAbertos = false;
function htmlDias(lista) {
  const dias = new Map();
  for (const m of lista) dias.set(m.date, [...(dias.get(m.date) || []), m]);
  return [...dias].map(([data, itens]) => {
    const soma = itens.reduce((s, m) => s + (m.kind === 'neutral' ? 0 : (+m.amount || 0)), 0);
    return `<div class="dia"><span>${String(data).slice(8,10)} ${MESES[+String(data).slice(5,7)-1].slice(0,3)}</span><span>${fmt(soma)}</span></div>
      <div class="card grupo-dia">${itens.map(linhaMov).join('')}</div>`;
  }).join('');
}
function telaMovs() {
  const lista = movsFiltradas();
  const optsCat = ['<option value="">Todas as categorias</option>']
    .concat(categorias().map(c => `<option value="${esc(c.id)}" ${filtros.category===c.id?'selected':''}>${esc(c.name)}</option>`)).join('');
  const optsConta = ['<option value="">Todas as contas</option>']
    .concat(contas().map(c => `<option value="${esc(c.id)}" ${filtros.account===c.id?'selected':''}>${esc(c.name)}</option>`)).join('');
  const chip = (kind, nome) => `<button type="button" class="chip kind${filtros.kind===kind?' on':''}" data-kind="${kind}">${nome}</button>`;
  const abertos = filtrosAbertos || filtros.category || filtros.account || filtros.kind === 'neutral';
  return barraMes() + `
  <input id="f-busca" type="search" placeholder="Buscar descrição..." value="${esc(filtros.busca)}">
  <div class="chips">${chip('', 'Tudo')}${chip('expense', 'Saídas')}${chip('income', 'Entradas')}
    <button type="button" class="chip${abertos?' on':''}" id="f-mais">Filtros</button></div>
  <div id="f-extra" ${abertos ? '' : 'hidden'}>
    <select id="f-kind">
      <option value="">Receitas e despesas</option>
      <option value="expense" ${filtros.kind==='expense'?'selected':''}>Só despesas</option>
      <option value="income" ${filtros.kind==='income'?'selected':''}>Só receitas</option>
      <option value="neutral" ${filtros.kind==='neutral'?'selected':''}>Só neutros</option>
    </select>
    <div class="filtros"><select id="f-cat">${optsCat}</select><select id="f-conta">${optsConta}</select></div>
  </div>
  <p class="small">${lista.length} movimentações. Toque numa para dividir ou corrigir.</p>
  <div id="lista-movs">${htmlDias(lista.slice(0, limiteMovs)) || '<p class="small">Nada por aqui com esses filtros.</p>'}</div>
  ${lista.length > limiteMovs ? '<button class="btn sec" id="mais-movs">Mostrar mais</button>' : ''}`;
}

function telaCartoes() {
  const cartoes = contas().filter(c => /cart/i.test(c.type || '') || /cc/.test(c.id));
  const html = cartoes.map(c => {
    const doMes = movs().filter(m => m.account === c.id && String(m.date).startsWith(mesAtual));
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
    if (!doMes.length) return '';
    const faturas = [total, ...proximas];
    const maior = Math.max(1, ...faturas);
    const itens = [...doMes].sort((a,b) => String(b.date).localeCompare(String(a.date))).slice(0, 5);
    return `<div class="card cartao"><h2>${esc(c.name)}</h2>
      <div class="small">Compras no mês</div><div class="val">${fmt(total)}</div>
      ${c.limit ? `<div class="bar"><i style="width:${Math.min(100, total/c.limit*100)}%"></i></div>
        <div class="linha"><span class="rot">${Math.round(total/c.limit*100)}% do limite</span><span>livre ${fmt(c.limit - total)}</span></div>` : ''}
    </div>
    ${futuras ? `<div class="card"><h2>Próximas faturas</h2><div class="evo">${faturas.map((v, i) => `<div class="col">
        <span class="small">${fmt(v).replace(/,\d\d$/, '')}</span>
        <div class="bars"><div class="b rec" style="height:${Math.max(3, v/maior*70)}px;width:22px"></div></div>
        <div class="rot">${MESES[+somarMes(mesAtual, i).slice(5)-1].slice(0,3)}</div></div>`).join('')}</div>
      <div class="linha"><span class="rot">Parcelas futuras estimadas</span><span class="amb">${fmt(futuras)} em ${qtdFuturas}</span></div></div>` : ''}
    <div class="card grupo-dia">${itens.map(linhaMov).join('')}</div>`;
  }).join('');
  return barraMes() + (html || '<div class="card"><p class="small">Nenhuma compra de cartão neste mês.</p></div>');
}

