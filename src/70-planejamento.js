/* ---------- planejamento (v1.9): metas, simulador, calendário, relatório,
   fora do padrão, fatura, orçamento sugerido, fechamento, exportação,
   viagem e divisão de despesa. Sugestão sempre pede confirmação. */
function planejamento() {
  dados.planejamento = dados.planejamento || {};
  const p = dados.planejamento;
  p.metas = p.metas || []; p.viagens = p.viagens || []; p.divisoes = p.divisoes || [];
  p.fechamentos = p.fechamentos || {}; p.salario = p.salario || { dia: 0, valor: 0 };
  if (p.limiteFatura === undefined) p.limiteFatura = 0;
  return p;
}
const arred2 = v => Math.round((+v || 0) * 100) / 100;
function mesesEntre(ymA, ymB) {
  const [a1, m1] = ymA.split('-').map(Number), [a2, m2] = ymB.split('-').map(Number);
  return (a2 - a1) * 12 + (m2 - m1);
}
/* Metas */
function progressoMeta(meta) {
  const aportes = (meta.aportes || []).reduce((s, a) => s + (+a.valor || 0), 0);
  const guardado = (+meta.guardado || 0) + aportes;
  const falta = Math.max(0, (+meta.alvo || 0) - guardado);
  const meses = Math.max(0, mesesEntre(hojeISO().slice(0, 7), String(meta.prazo || hojeISO()).slice(0, 7)));
  const aporteMensal = falta <= 0 ? 0 : arred2(falta / Math.max(1, meses));
  let conclusao = null;
  if (falta <= 0) conclusao = hojeISO().slice(0, 7);
  else if (aporteMensal > 0) conclusao = somarMes(hojeISO().slice(0, 7), Math.ceil(falta / aporteMensal));
  return { guardado: arred2(guardado), falta: arred2(falta), meses, aporteMensal,
    pct: meta.alvo > 0 ? Math.min(100, guardado / meta.alvo * 100) : 0, conclusao };
}
function criarMeta(nome, alvo, prazo, guardado) {
  nome = String(nome || '').trim();
  if (!nome || !(+alvo > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(prazo || ''))
    throw new Error('preencha nome, valor alvo e prazo da meta');
  const meta = { id: 'meta-' + Date.now(), nome, alvo: +alvo, prazo,
    guardado: Math.max(0, +guardado || 0), aportes: [] };
  planejamento().metas.push(meta);
  return meta;
}
function aportarMeta(id, valor, desc) {
  const meta = planejamento().metas.find(m => m.id === id);
  if (!meta || !(+valor > 0)) throw new Error('meta ou valor inválido');
  meta.aportes = meta.aportes || [];
  meta.aportes.push({ data: hojeISO(), valor: +valor, desc: desc || 'Aporte manual' });
  return progressoMeta(meta);
}
/* Simulador de compra parcelada */
function simularParcelada(op) {
  const valor = +op.valor || 0, parcelas = Math.max(1, Math.min(48, +op.parcelas || 1));
  const entrada = Math.min(valor, Math.max(0, +op.entrada || 0));
  const mesInicial = /^\d{4}-\d{2}$/.test(op.mesInicial || '') ? op.mesInicial : hojeISO().slice(0, 7);
  const mensal = arred2((valor - entrada) / parcelas);
  const base = previsaoMes(hojeISO().slice(0, 7)).previsto;
  let acumulado = entrada;
  const lista = [];
  if (entrada > 0) lista.push({ mes: mesInicial, rotulo: 'Entrada', valor: entrada,
    saldoApos: arred2(base - acumulado) });
  for (let i = 0; i < parcelas; i++) {
    const v = i === parcelas - 1 ? arred2(valor - entrada - mensal * (parcelas - 1)) : mensal;
    acumulado += v;
    lista.push({ mes: somarMes(mesInicial, i), rotulo: 'Parcela ' + (i + 1) + '/' + parcelas,
      valor: v, saldoApos: arred2(base - acumulado) });
  }
  return { valor, entrada, parcelas, mensal, total: arred2(valor), lista, basePrevisao: arred2(base) };
}
/* Calendário financeiro */
function salarioPrevisto() {
  const manual = planejamento().salario;
  if (manual.dia > 0 && manual.valor > 0) return { dia: manual.dia, valor: manual.valor, fonte: 'cadastro manual' };
  const salarios = movs().filter(m => m.kind === 'income' && /salario|remuner|proventos/i.test(normDesc(m.desc)));
  const meses = new Set(salarios.map(m => String(m.date).slice(0, 7)));
  if (salarios.length >= 2 && meses.size >= 2) {
    const dias = salarios.map(m => +String(m.date).slice(8, 10)).sort((a, b) => a - b);
    const valores = salarios.map(m => +m.amount || 0).sort((a, b) => a - b);
    return { dia: dias[Math.floor(dias.length / 2)],
      valor: valores[Math.floor(valores.length / 2)], fonte: 'padrão detectado no extrato' };
  }
  return null;
}
// Gasto de terceiro não entra na previsão.
const DE_TERCEIRO = ['a-receber'];
const chaveRecorrente = m => normDesc(m.desc).replace(/\d+/g, '').trim();
const semParcela = s => String(s || '').replace(/(?:parc(?:ela)?\.?|presta[cç][aã]o)\s*\d{1,2}(?:\s*(?:\/|de)\s*\d{1,2})?|\b\d{1,2}\/\d{1,2}\b/gi, ' ');
// Só a parcela mais recente de cada compra projeta as seguintes. Série que
// parou de chegar (mais de um mês atrás do extrato) não é projetada.
function ultimasParcelas() {
  const porCompra = new Map();
  for (const m of movs()) {
    const p = String(m.parc || '').match(/^(\d+)\/(\d+)$/);
    if (!p || (+m.amount || 0) >= 0 || DE_TERCEIRO.includes(m.category) ||
        !(m.kind === 'expense' || (m.kind === 'neutral' && parcelaAntiga(m)))) continue;
    const k = [m.account, raizDesc(semParcela(m.desc)), +p[2], Math.round(Math.abs(+m.amount || 0))].join('|');
    const atual = porCompra.get(k);
    if (!atual || +p[1] > atual.n) porCompra.set(k, { m, n: +p[1], total: +p[2] });
  }
  const hojeYm = hojeISO().slice(0, 7);
  const meses = movs().map(m => String(m.date).slice(0, 7)).filter(x => x <= hojeYm).sort();
  const corte = somarMes(meses[meses.length - 1] || hojeYm, -1);
  return [...porCompra.values()].filter(x => String(x.m.date).slice(0, 7) >= corte);
}
// Só o que é quase certo que volta: aluguel, conta de casa, assinatura, seguro
// e mensalidade, com uma cobrança por mês nos 3 últimos meses fechados.
const CATEGORIAS_FIXAS = ['moradia', 'assinaturas', 'seguros', 'educacao'];
const ehCompromisso = m => CATEGORIAS_FIXAS.includes(m.category) ||
  /aluguel|imobili|condominio|seguro|mensalidade|copel|sanepar|sabesp|enel|internet|fatura claro|\bvivo\b|netflix|spotify|youtube|prime|disney|apple\.com|google|wellhub|gympass|academia/.test(normDesc(m.desc));
function recorrentesFixas() {
  const hojeYm = hojeISO().slice(0, 7), base = [1, 2, 3].map(i => somarMes(hojeYm, -i));
  const grupos = {};
  for (const m of movs()) {
    if (m.kind !== 'expense' || m.parc || DE_TERCEIRO.includes(m.category) || !ehCompromisso(m) ||
        /\b\d{1,2}\/\d{1,2}\b/.test(m.desc || '')) continue;
    const k = chaveRecorrente(m);
    if (k.length < 4) continue;
    (grupos[k] = grupos[k] || []).push(m);
  }
  const meio = lista => [...lista].sort((a, b) => a - b)[Math.floor(lista.length / 2)];
  const fixas = new Map();
  for (const [k, lista] of Object.entries(grupos)) {
    const porMes = base.map(mes => lista.filter(m => String(m.date).startsWith(mes)));
    if (porMes.some(x => x.length !== 1)) continue;
    const tres = porMes.map(x => x[0]);
    const valores = tres.map(m => Math.abs(+m.amount || 0)), dias = tres.map(m => +String(m.date).slice(8, 10));
    const valor = meio(valores), dia = meio(dias);
    if (valores.some(v => Math.abs(v - valor) > valor * .5)) continue;
    fixas.set(k, { desc: tres[0].desc, valor, dia });
  }
  return fixas;
}
function eventosCalendario(ym) {
  ym = ym || mesAtual || hojeISO().slice(0, 7);
  const [ano, mes] = ym.split('-').map(Number);
  const ultimoDia = new Date(ano, mes, 0).getDate();
  const eventos = [];
  const add = (dia, titulo, valor, tipo) => {
    if (dia >= 1 && dia <= ultimoDia)
      eventos.push({ data: ym + '-' + String(dia).padStart(2, '0'), dia, titulo, valor: arred2(valor || 0), tipo });
  };
  for (const c of prefsAuto().contasPagar)
    if (!c.paga && String(c.vencimento).startsWith(ym))
      add(+String(c.vencimento).slice(8, 10), 'Vence: ' + c.descricao, -Math.abs(c.valor), 'conta');
  for (const c of contas()) {
    if (c.fechamentoDia) add(+c.fechamentoDia, 'Fecha a fatura: ' + c.name, 0, 'cartao');
    if (c.vencimentoDia) add(+c.vencimentoDia, 'Vence a fatura: ' + c.name, 0, 'cartao');
  }
  for (const { m, n, total } of ultimasParcelas()) {
    const restantes = total - n;
    const mesMov = String(m.date).slice(0, 7);
    for (let i = 1; i <= restantes; i++)
      if (somarMes(mesMov, i) === ym)
        add(Math.min(ultimoDia, +String(m.date).slice(8, 10) || 1),
          'Parcela ' + (n + i) + '/' + total + ': ' + (m.desc || ''), -Math.abs(+m.amount || 0), 'parcela');
  }
  if (ym >= hojeISO().slice(0, 7)) for (const [k, g] of recorrentesFixas()) {
    if (movs().some(m => m.kind === 'expense' && String(m.date).startsWith(ym) && chaveRecorrente(m) === k)) continue;
    add(Math.min(ultimoDia, g.dia), 'Recorrente prevista: ' + g.desc, -g.valor, 'recorrente');
  }
  const salario = salarioPrevisto();
  if (salario) add(Math.min(ultimoDia, salario.dia),
    'Salário previsto (' + salario.fonte + ')', salario.valor, 'salario');
  return eventos.sort((a, b) => a.data.localeCompare(b.data));
}
/* Relatório mensal */
function relatorioMensal(ym) {
  ym = ym || mesAtual || hojeISO().slice(0, 7);
  const atual = resumoMes(ym), anterior = resumoMes(somarMes(ym, -1));
  const porCat = lista => {
    const o = {};
    for (const m of lista) if (m.kind === 'expense') o[m.category] = (o[m.category] || 0) - valorMes(m);
    return o;
  };
  const catAtual = porCat(atual.doMes), catAnterior = porCat(anterior.doMes);
  const mudancas = [...new Set([...Object.keys(catAtual), ...Object.keys(catAnterior)])]
    .map(id => ({ categoria: id, nome: nomeCat(id), atual: arred2(catAtual[id] || 0),
      anterior: arred2(catAnterior[id] || 0),
      diferenca: arred2((catAtual[id] || 0) - (catAnterior[id] || 0)) }))
    .sort((a, b) => Math.abs(b.diferenca) - Math.abs(a.diferenca));
  const maiores = atual.doMes.filter(m => m.kind === 'expense')
    .sort((a, b) => (+a.amount || 0) - (+b.amount || 0)).slice(0, 5)
    .map(m => ({ date: m.date, desc: m.desc, amount: m.amount, category: m.category }));
  const sugestoes = [];
  const subiu = mudancas.find(c => c.anterior > 0 && c.diferenca > 100 && c.diferenca > c.anterior * 0.3);
  if (subiu) sugestoes.push(subiu.nome + ' subiu ' + fmt(subiu.diferenca) + ' vs mês anterior (' +
    fmt(subiu.anterior) + ' para ' + fmt(subiu.atual) + '). Vale olhar o detalhe dessa categoria.');
  if (atual.despesas > atual.receitas && atual.receitas > 0)
    sugestoes.push('Despesas de ' + fmt(atual.despesas) + ' passaram das receitas de ' +
      fmt(atual.receitas) + '. Cortar ' + fmt(atual.despesas - atual.receitas) + ' fecharia o mês no zero.');
  const semCat = atual.doMes.filter(m => m.kind === 'expense' && m.category === 'outros')
    .reduce((s, m) => s - (+m.amount || 0), 0);
  if (atual.despesas > 0 && semCat > atual.despesas * 0.1)
    sugestoes.push(fmt(semCat) + ' estão em Outros (' + Math.round(semCat / atual.despesas * 100) +
      '% das despesas). Corrigir essas classificações deixa o relatório confiável.');
  for (const c of categorias()) {
    if (c.budget && (catAtual[c.id] || 0) > c.budget && sugestoes.length < 3)
      sugestoes.push(nomeCat(c.id) + ' estourou o orçamento: ' + fmt(catAtual[c.id]) +
        ' de ' + fmt(c.budget) + '. Ajuste o orçamento ou segure essa categoria no próximo mês.');
  }
  if (atual.saldo > 0 && sugestoes.length < 3)
    sugestoes.push('Saldo positivo de ' + fmt(atual.saldo) + '. Guardar ' +
      fmt(atual.saldo * 0.2) + ' (20%) numa meta mantém o mês seguinte folgado.');
  if (!sugestoes.length)
    sugestoes.push('Sem mudança grande detectada neste mês. Manter o ritmo atual preserva o saldo de ' + fmt(atual.saldo) + '.');
  return { mes: ym, receitas: arred2(atual.receitas), despesas: arred2(atual.despesas),
    saldo: arred2(atual.saldo), anterior: { receitas: arred2(anterior.receitas),
      despesas: arred2(anterior.despesas), saldo: arred2(anterior.saldo) },
    mudancas: mudancas.slice(0, 5), maioresGastos: maiores,
    avisos: detectarAvisos().map(a => ({ titulo: a.titulo, detalhe: a.detalhe })),
    sugestoes: sugestoes.slice(0, 3) };
}
/* Gasto fora do padrão */
function detectarForaPadrao() {
  const limiteData = new Date(Date.now() - 60 * 86400000).toISOString().slice(0, 10);
  const ignorados = new Set(prefsAuto().avisosIgnorados);
  const achados = [];
  const porCategoria = {};
  for (const m of movs()) if (m.kind === 'expense')
    (porCategoria[m.category] = porCategoria[m.category] || []).push(m);
  for (const [categoria, lista] of Object.entries(porCategoria)) {
    if (lista.length < 5) continue;
    for (const m of lista) {
      if (m.date < limiteData) continue;
      const outros = lista.filter(x => String(x.id) !== String(m.id))
        .map(x => Math.abs(+x.amount || 0)).sort((a, b) => a - b);
      const mediana = outros[Math.floor(outros.length / 2)] || 0;
      const valor = Math.abs(+m.amount || 0);
      const id = 'fora-' + m.id;
      if (mediana > 0 && valor > mediana * 3 && valor - mediana >= 200 && !ignorados.has(id))
        achados.push({ id, titulo: 'Gasto fora do padrão',
          detalhe: (m.desc || '') + ' · ' + fmt(valor) + ' em ' + dataBR(m.date) + ', em ' +
            nomeCat(categoria) + ', cuja mediana é ' + fmt(mediana) + '. Confira se está certo; toque na movimentação para corrigir.',
          movId: m.id, movs: [m.id], valor, mediana });
    }
  }
  return achados;
}
/* Previsão de fatura */
function previsaoFatura(contaId) {
  const conta = contas().find(c => c.id === contaId);
  if (!conta) return null;
  const fechamentoDia = +conta.fechamentoDia || 0;
  const hoje = hojeISO(), diaHoje = +hoje.slice(8, 10), ym = hoje.slice(0, 7);
  let inicioCiclo, fimCiclo;
  if (fechamentoDia) {
    // Mês curto fecha no último dia; o ciclo começa no dia seguinte ao anterior.
    const fecha = mes => { const [a, n] = mes.split('-').map(Number);
      return mes + '-' + String(Math.min(fechamentoDia, new Date(a, n, 0).getDate())).padStart(2, '0'); };
    const atual = hoje > fecha(ym) ? somarMes(ym, 1) : ym;
    fimCiclo = fecha(atual);
    inicioCiclo = new Date(Date.parse(fecha(somarMes(atual, -1))) + 86400000).toISOString().slice(0, 10);
  } else { inicioCiclo = ym + '-01'; fimCiclo = ym + '-' + new Date(+ym.slice(0, 4), +ym.slice(5), 0).getDate(); }
  const doCiclo = movs().filter(m => m.account === contaId && m.date >= inicioCiclo && m.date <= hoje
    && (+m.amount || 0) < 0 && m.kind === 'expense');
  const soma = -doCiclo.reduce((s, m) => s + (+m.amount || 0), 0);
  let parcelasEntram = 0;
  for (const m of movs()) {
    if (m.account !== contaId || !m.parc) continue;
    const p = String(m.parc).match(/^(\d+)\/(\d+)$/);
    if (p && +p[1] < +p[2] && String(m.date).startsWith(somarMes(ym, -1)))
      parcelasEntram += Math.abs(+m.amount || 0);
  }
  const diasPassados = Math.max(1, diasEntre(inicioCiclo, hoje) + 1);
  const diasRestantes = Math.max(0, diasEntre(hoje, fimCiclo));
  const ritmo = soma / diasPassados;
  const projecao = soma + parcelasEntram + ritmo * diasRestantes * 0.5;
  const limite = +planejamento().limiteFatura || +conta.limiteFatura || 0;
  return { conta: conta.name, inicioCiclo, fimCiclo, fechamentoDia: fechamentoDia || null,
    somaAtual: arred2(soma), parcelasEntram: arred2(parcelasEntram),
    projecao: arred2(projecao), limite, acimaDoLimite: limite > 0 && projecao > limite };
}
/* Sugestão de orçamento */
function sugerirOrcamentos() {
  const meses = [1, 2, 3].map(i => somarMes(hojeISO().slice(0, 7), -i));
  return categorias().filter(c => !['cartao', 'investimentos', 'emprestimo', 'a-receber'].includes(c.id))
    .map(c => {
      const valores = meses.map(ym => -movs()
        .filter(m => m.kind === 'expense' && m.category === c.id && mesDe(m) === ym)
        .reduce((s, m) => s + valorMes(m), 0));
      const comGasto = valores.filter(v => v > 0);
      const media = comGasto.length ? comGasto.reduce((s, v) => s + v, 0) / comGasto.length : 0;
      const sugerido = media > 0 ? Math.ceil(media * 1.1 / 10) * 10 : 0;
      return { categoria: c.id, nome: c.name, atual: c.budget || 0,
        media3Meses: arred2(media), mesesComGasto: comGasto.length, sugerido };
    }).filter(s => s.sugerido > 0 && s.sugerido !== s.atual);
}
/* Fechamento do mês */
function fechamentoMes(ym) {
  ym = ym || mesAtual || hojeISO().slice(0, 7);
  const r = resumoMes(ym);
  const semCategoria = r.doMes.filter(m => m.kind === 'expense' && m.category === 'outros');
  const duplicatas = detectarAvisos().filter(a => a.titulo === 'Duplicata provável');
  const vencidas = prefsAuto().contasPagar.filter(c => !c.paga && c.vencimento < hojeISO()
    && String(c.vencimento).startsWith(ym));
  const pendencias = [];
  if (semCategoria.length) pendencias.push(semCategoria.length + ' despesa(s) em Outros para conferir a categoria');
  if (duplicatas.length) pendencias.push(duplicatas.length + ' duplicata(s) provável(is) para conferir');
  if (vencidas.length) pendencias.push(vencidas.length + ' conta(s) vencida(s) sem baixa');
  return { mes: ym, receitas: arred2(r.receitas), despesas: arred2(r.despesas),
    saldo: arred2(r.saldo), movimentacoes: r.qtd, semCategoria: semCategoria.length,
    duplicatas: duplicatas.length, contasVencidas: vencidas.length, pendencias,
    fechadoEm: planejamento().fechamentos[ym]?.fechadoEm || null };
}
/* Exportação */
function gerarCSV(ym) {
  ym = ym || mesAtual || hojeISO().slice(0, 7);
  const r = resumoMes(ym);
  const campo = v => '"' + String(v ?? '').replace(/^[=+\-@]/, "'$&").replace(/"/g, '""') + '"';
  const numero = v => (+v || 0).toFixed(2).replace('.', ',');
  const linhas = [['Data', 'Descrição', 'Conta', 'Categoria', 'Tipo', 'Valor', 'Parcela'].join(';')];
  for (const m of [...r.doMes].sort((a, b) => String(a.date).localeCompare(String(b.date))))
    linhas.push([dataBR(m.date), campo(m.desc), campo(nomeConta(m.account)),
      campo(nomeCat(m.category)), m.kind, numero(m.amount), m.parc || ''].join(';'));
  linhas.push(['', campo('TOTAL RECEITAS'), '', '', '', numero(r.receitas), ''].join(';'));
  linhas.push(['', campo('TOTAL DESPESAS'), '', '', '', numero(-r.despesas), ''].join(';'));
  linhas.push(['', campo('SALDO DO MÊS'), '', '', '', numero(r.saldo), ''].join(';'));
  return '\ufeff' + linhas.join('\r\n');
}
function relatorioImprimivel(ym) {
  const rel = relatorioMensal(ym);
  const r = resumoMes(rel.mes);
  return '<h1>Financeiro · ' + esc(rotuloMes(rel.mes)) + '</h1>' +
    '<p>Receitas ' + fmt(rel.receitas) + ' · Despesas ' + fmt(rel.despesas) +
    ' · Saldo ' + fmt(rel.saldo) + ' · ' + r.qtd + ' movimentações</p>' +
    '<h2>Maiores mudanças por categoria</h2>' + rel.mudancas.map(c =>
      '<p>' + esc(c.nome) + ': ' + fmt(c.anterior) + ' para ' + fmt(c.atual) +
      ' (' + (c.diferenca >= 0 ? '+' : '') + fmt(c.diferenca) + ')</p>').join('') +
    '<h2>Sugestões</h2>' + rel.sugestoes.map(s => '<p>' + esc(s) + '</p>').join('') +
    '<h2>Movimentações</h2><table border="1" cellspacing="0" cellpadding="4">' +
    '<tr><th>Data</th><th>Descrição</th><th>Categoria</th><th>Valor</th></tr>' +
    [...r.doMes].sort((a, b) => String(a.date).localeCompare(String(b.date))).map(m =>
      '<tr><td>' + dataBR(m.date) + '</td><td>' + esc(m.desc) + '</td><td>' +
      esc(nomeCat(m.category)) + '</td><td>' + fmt(+m.amount || 0) + '</td></tr>').join('') +
    '</table>';
}
/* Modo viagem */
function resumoViagem(viagem) {
  const lista = movs().filter(m => m.kind === 'expense'
    && m.date >= viagem.inicio && m.date <= viagem.fim);
  const gasto = -lista.reduce((s, m) => s + valorMes(m), 0);
  const diasTotal = Math.max(1, diasEntre(viagem.inicio, viagem.fim) + 1);
  const diasPassados = Math.max(1, Math.min(diasTotal, diasEntre(viagem.inicio, hojeISO()) + 1));
  const porDia = {};
  for (const m of lista) porDia[m.date] = (porDia[m.date] || 0) - (+m.amount || 0);
  const tetoTotal = +viagem.tetoTotal || 0;
  const tetoDiario = +viagem.tetoDiario || (tetoTotal ? tetoTotal / diasTotal : 0);
  return { gasto: arred2(gasto), diasTotal, diasPassados,
    mediaDiaria: arred2(gasto / diasPassados), tetoTotal, tetoDiario: arred2(tetoDiario),
    restante: arred2(tetoTotal - gasto), acimaDoTeto: tetoTotal > 0 && gasto > tetoTotal,
    diasAcima: Object.entries(porDia).filter(([, v]) => tetoDiario > 0 && v > tetoDiario)
      .map(([data, v]) => ({ data, valor: arred2(v) })), porDia };
}
function converterCambio(valorEstrangeiro, cambio) {
  return arred2((+valorEstrangeiro || 0) * (+cambio || 0));
}
/* Divisão de despesa */
function dividirDespesa(mov, nomes) {
  const pessoas = (nomes || []).map(n => String(n).trim()).filter(Boolean);
  if (!mov || pessoas.length < 1) throw new Error('informe ao menos uma pessoa para dividir');
  const total = Math.abs(+mov.amount || 0);
  const partes = pessoas.length + 1;
  const cota = arred2(total / partes);
  const divisao = { id: 'div-' + Date.now(), movId: mov.id, descricao: mov.desc,
    data: mov.date, total, cota, criadaEm: new Date().toISOString(),
    pessoas: pessoas.map(nome => ({ nome, valor: cota, paga: false, pagaEm: null })) };
  planejamento().divisoes.push(divisao);
  return divisao;
}
function textoCobrancaDivisao(divisao, pessoa) {
  const texto = 'Oi, ' + pessoa.nome + '! Dividi "' + divisao.descricao + '" (' +
    fmt(divisao.total) + ' em ' + dataBR(divisao.data) + ') e sua parte ficou ' +
    fmt(pessoa.valor) + '. Quando puder, me manda o Pix. Obrigado!';
  return { texto, link: 'https://wa.me/?text=' + encodeURIComponent(texto) };
}
function baixarDivisoesPix() {
  const baixadas = [], ambiguas = [];
  for (const divisao of planejamento().divisoes) {
    for (const pessoa of divisao.pessoas) {
      if (pessoa.paga) continue;
      const candidatos = movs().filter(m => (+m.amount || 0) > 0
        && Math.abs((+m.amount || 0) - pessoa.valor) < 0.01
        && normDesc(m.desc).includes(normDesc(pessoa.nome).split(' ')[0])
        && m.date >= divisao.data && !m._divisaoBaixada);
      if (candidatos.length === 1) {
        pessoa.paga = true; pessoa.pagaEm = candidatos[0].date;
        candidatos[0]._divisaoBaixada = divisao.id;
        baixadas.push({ divisao: divisao.descricao, pessoa: pessoa.nome, valor: pessoa.valor });
      } else if (candidatos.length > 1) {
        ambiguas.push({ divisao: divisao.descricao, pessoa: pessoa.nome,
          valor: pessoa.valor, candidatos: candidatos.length });
      }
    }
  }
  return { baixadas, ambiguas };
}
/* Interface do planejamento */
function htmlPlanejamentoInicio() {
  if (!dados) return '';
  const p = planejamento();
  let html = '';
  if (p.metas.length)
    html += '<div class="card"><h2>Metas</h2>' + p.metas.map(meta => {
      const pr = progressoMeta(meta);
      return '<div class="catrow"><div class="top"><span class="nome">' + esc(meta.nome) + '</span>' +
        '<span>' + fmt(pr.guardado) + ' de ' + fmt(meta.alvo) + '</span></div>' +
        '<div class="bar"><i style="width:' + pr.pct + '%"></i></div>' +
        '<div class="meta">' + Math.round(pr.pct) + '% · faltam ' + fmt(pr.falta) +
        (pr.falta > 0 ? ' · aporte de ' + fmt(pr.aporteMensal) + '/mês até ' + dataBR(meta.prazo) : ' · meta alcançada') +
        '</div></div>';
    }).join('') + '</div>';
  const viagem = p.viagens.find(v => v.ativa);
  if (viagem) {
    const rv = resumoViagem(viagem);
    html += '<div class="card"><h2>Viagem: ' + esc(viagem.destino) + '</h2>' +
      '<div class="linha"><span class="rot">Gasto</span><strong class="' + (rv.acimaDoTeto ? 'neg' : '') + '">' + fmt(rv.gasto) + '</strong></div>' +
      '<div class="linha"><span class="rot">Média por dia</span><span>' + fmt(rv.mediaDiaria) +
      (rv.tetoDiario ? ' de ' + fmt(rv.tetoDiario) + ' de teto diário' : '') + '</span></div>' +
      (rv.tetoTotal ? '<div class="linha"><span class="rot">Restante do teto</span><span class="' +
        (rv.restante < 0 ? 'neg' : 'pos') + '">' + fmt(rv.restante) + '</span></div>' : '') +
      (rv.acimaDoTeto ? '<p class="small neg">Teto total da viagem estourado.</p>' : '') +
      (rv.diasAcima.length ? '<p class="small">Dias acima do teto diário: ' +
        rv.diasAcima.map(d => dataBR(d.data) + ' (' + fmt(d.valor) + ')').join(', ') + '.</p>' : '') +
      '</div>';
  }
  return html;
}
function htmlPlanejamentoAjustes() {
  const p = planejamento();
  const rel = relatorioMensal(mesAtual);
  const sugestoes = sugerirOrcamentos();
  const fech = fechamentoMes(mesAtual);
  const eventos = eventosCalendario(mesAtual);
  const cartoes = contas().filter(c => /cart/i.test(c.type || '') || /cc/.test(c.id));
  const divisoesAbertas = p.divisoes.filter(d => d.pessoas.some(x => !x.paga));
  return '<div class="card"><h2>Planejamento</h2>' +
    '<h3>Metas</h3>' +
    (p.metas.length ? p.metas.map(meta => {
      const pr = progressoMeta(meta);
      return '<div class="linha" style="align-items:flex-start"><div style="flex:1"><strong>' + esc(meta.nome) +
        '</strong><div class="small">' + fmt(pr.guardado) + ' de ' + fmt(meta.alvo) + ' (' + Math.round(pr.pct) +
        '%) · aporte ' + fmt(pr.aporteMensal) + '/mês · prazo ' + dataBR(meta.prazo) +
        (pr.conclusao ? ' · conclusão prevista ' + rotuloMes(pr.conclusao) : '') + '</div></div>' +
        '<button class="btn sec meta-aportar" data-meta="' + esc(meta.id) + '" style="width:auto;padding:6px 10px">Aportar</button></div>';
    }).join('') : '<p class="small">Nenhuma meta ainda.</p>') +
    '<label>Nome da meta</label><input id="meta-nome" placeholder="Ex.: Reserva, viagem, carro">' +
    '<label>Valor alvo (R$)</label><input id="meta-alvo" type="number" inputmode="decimal" step="0.01" min="0">' +
    '<label>Prazo</label><input id="meta-prazo" type="date">' +
    '<label>Já guardado (R$)</label><input id="meta-guardado" type="number" inputmode="decimal" step="0.01" min="0" value="0">' +
    '<button class="btn" id="meta-criar">Criar meta</button><p class="small" id="meta-msg"></p>' +
    '<h3>Simular compra parcelada</h3>' +
    '<label>Valor total (R$)</label><input id="sim-valor" type="number" inputmode="decimal" step="0.01" min="0">' +
    '<label>Parcelas</label><input id="sim-parcelas" type="number" min="1" max="48" value="10">' +
    '<label>Entrada (R$, opcional)</label><input id="sim-entrada" type="number" inputmode="decimal" step="0.01" min="0" value="0">' +
    '<label>Mês inicial</label><input id="sim-mes" type="month" value="' + esc(mesAtual || hojeISO().slice(0, 7)) + '">' +
    '<button class="btn sec" id="sim-calcular">Simular impacto mês a mês</button>' +
    '<div id="sim-resultado"></div>' +
    '<h3>Calendário financeiro de ' + esc(rotuloMes(mesAtual || hojeISO().slice(0, 7))) + '</h3>' +
    (eventos.length ? eventos.map(e =>
      '<div class="linha"><div style="flex:1"><strong>' + dataBR(e.data) + '</strong> · ' + esc(e.titulo) +
      '</div><span class="' + (e.valor > 0 ? 'pos' : e.valor < 0 ? 'neg' : '') + '">' +
      (e.valor ? fmt(e.valor) : '') + '</span></div>').join('')
      : '<p class="small">Nenhum vencimento, parcela ou recorrente prevista neste mês. Informe dia de fechamento/vencimento do cartão e salário abaixo para completar.</p>') +
    '<label>Salário previsto: dia</label><input id="sal-dia" type="number" min="1" max="31" value="' + (p.salario.dia || '') + '">' +
    '<label>Salário previsto: valor (R$)</label><input id="sal-valor" type="number" inputmode="decimal" step="0.01" min="0" value="' + (p.salario.valor || '') + '">' +
    '<button class="btn sec" id="sal-salvar">Salvar salário previsto</button>' +
    '<h3>Relatório mensal</h3>' +
    '<div class="linha"><span class="rot">Saldo</span><span>' + fmt(rel.saldo) + ' (mês anterior ' + fmt(rel.anterior.saldo) + ')</span></div>' +
    '<div class="linha"><span class="rot">Receitas / despesas</span><span>' + fmt(rel.receitas) + ' / ' + fmt(rel.despesas) + '</span></div>' +
    (rel.mudancas.length ? '<p class="small">Maiores mudanças: ' + rel.mudancas.slice(0, 3).map(c =>
      esc(c.nome) + ' ' + (c.diferenca >= 0 ? '+' : '') + fmt(c.diferenca)).join('; ') + '.</p>' : '') +
    rel.sugestoes.map(s => '<p class="small">• ' + esc(s) + '</p>').join('') +
    '<h3>Previsão de fatura</h3>' +
    (cartoes.length ? cartoes.map(c => {
      const pf = previsaoFatura(c.id);
      return '<div class="linha" style="align-items:flex-start"><div style="flex:1"><strong>' + esc(c.name) +
        '</strong><div class="small">Ciclo ' + dataBR(pf.inicioCiclo) + ' a ' + dataBR(pf.fimCiclo) +
        ' · já soma ' + fmt(pf.somaAtual) +
        (pf.parcelasEntram ? ' · parcelas que entram ' + fmt(pf.parcelasEntram) : '') +
        ' · projeção ao fechar ' + fmt(pf.projecao) +
        (pf.limite ? ' · seu limite ' + fmt(pf.limite) : '') + '</div></div>' +
        (pf.acimaDoLimite ? '<span class="neg">acima do limite</span>' : '') + '</div>' +
        '<label>Dia de fechamento de ' + esc(c.name) + '</label>' +
        '<input class="fat-fechamento" data-conta="' + esc(c.id) + '" type="number" min="1" max="31" value="' + (c.fechamentoDia || '') + '">' +
        '<label>Dia de vencimento</label>' +
        '<input class="fat-vencimento" data-conta="' + esc(c.id) + '" type="number" min="1" max="31" value="' + (c.vencimentoDia || '') + '">' +
        '<button type="button" class="btn sec fat-ler" data-conta="' + esc(c.id) + '">Ler os dias da fatura (PDF ou foto)</button>';
    }).join('') +
    '<input type="file" id="fat-arquivo" accept="application/pdf,image/*" hidden>' +
    '<p class="small">O arquivo é lido no aparelho e não é enviado a lugar nenhum. Você confirma os dias antes de salvar.</p>' +
    '<label>Limite de alerta da fatura (R$, 0 = sem alerta)</label>' +
    '<input id="fat-limite" type="number" inputmode="decimal" step="0.01" min="0" value="' + (p.limiteFatura || 0) + '">' +
    '<button class="btn sec" id="fat-salvar">Salvar dias e limite da fatura</button>'
      : '<p class="small">Nenhum cartão cadastrado ainda.</p>') +
    '<h3>Orçamento sugerido pelos últimos 3 meses</h3>' +
    (sugestoes.length ? sugestoes.map(s =>
      '<div class="linha" style="align-items:flex-start"><div style="flex:1"><strong>' + esc(s.nome) +
      '</strong><div class="small">Média de ' + fmt(s.media3Meses) + ' em ' + s.mesesComGasto +
      ' mês(es) com gasto · atual ' + fmt(s.atual) + ' · sugerido ' + fmt(s.sugerido) + ' (média + 10%)</div></div>' +
      '<button class="btn sec orc-aplicar" data-cat="' + esc(s.categoria) + '" data-valor="' + s.sugerido +
      '" style="width:auto;padding:6px 10px">Aplicar</button></div>').join('') +
      '<button class="btn sec" id="orc-aplicar-tudo">Aplicar todas as sugestões</button>'
      : '<p class="small">Sem base suficiente ou orçamentos já alinhados com os últimos 3 meses.</p>') +
    '<h3>Fechamento do mês</h3>' +
    '<p class="small">' + esc(rotuloMes(fech.mes)) + ': ' + fech.movimentacoes + ' movimentações, saldo ' +
    fmt(fech.saldo) + '. ' + (fech.pendencias.length
      ? 'Pendências: ' + esc(fech.pendencias.join('; ')) + '.'
      : 'Sem pendências na conferência.') +
    (fech.fechadoEm ? ' Fechado em ' + esc(new Date(fech.fechadoEm).toLocaleString('pt-BR')) + ' (registro apenas, edição continua livre).' : '') + '</p>' +
    '<button class="btn sec" id="mes-fechar">Marcar mês como fechado</button>' +
    '<h3>Exportar o mês</h3>' +
    '<button class="btn sec" id="exportar-csv">Baixar planilha do mês (CSV para Excel)</button>' +
    '<button class="btn sec" id="exportar-imprimir">Relatório imprimível / PDF</button>' +
    '<h3>Modo viagem</h3>' +
    (p.viagens.length ? p.viagens.map(v => {
      const rv = resumoViagem(v);
      return '<div class="linha" style="align-items:flex-start"><div style="flex:1"><strong>' + esc(v.destino) +
        '</strong><div class="small">' + dataBR(v.inicio) + ' a ' + dataBR(v.fim) + ' · gasto ' + fmt(rv.gasto) +
        ' · média ' + fmt(rv.mediaDiaria) + '/dia' +
        (rv.tetoTotal ? ' · restante ' + fmt(rv.restante) : '') + '</div></div>' +
        '<button class="btn sec viagem-alternar" data-viagem="' + esc(v.id) + '" style="width:auto;padding:6px 10px">' +
        (v.ativa ? 'Desativar' : 'Ativar') + '</button></div>';
    }).join('') : '<p class="small">Nenhuma viagem cadastrada.</p>') +
    '<label>Destino</label><input id="viagem-destino" placeholder="Ex.: Florianópolis">' +
    '<label>Início</label><input id="viagem-inicio" type="date">' +
    '<label>Fim</label><input id="viagem-fim" type="date">' +
    '<label>Teto total (R$)</label><input id="viagem-teto" type="number" inputmode="decimal" step="0.01" min="0">' +
    '<label>Teto diário (R$, opcional)</label><input id="viagem-teto-dia" type="number" inputmode="decimal" step="0.01" min="0">' +
    '<label>Câmbio manual (R$ por unidade, opcional)</label><input id="viagem-cambio" type="number" inputmode="decimal" step="0.0001" min="0">' +
    '<button class="btn sec" id="viagem-criar">Ativar modo viagem</button>' +
    '<label>Converter compra internacional: valor na moeda</label><input id="cambio-valor" type="number" inputmode="decimal" step="0.01" min="0">' +
    '<button class="btn sec" id="cambio-converter">Converter pelo câmbio manual</button>' +
    '<p class="small" id="cambio-msg"></p>' +
    '<h3>Divisões de despesa</h3>' +
    (divisoesAbertas.length ? divisoesAbertas.map(d =>
      '<p class="small"><strong>' + esc(d.descricao) + '</strong> · ' + fmt(d.total) + ' · cota ' + fmt(d.cota) + '</p>' +
      d.pessoas.filter(x => !x.paga).map(x => {
        const c = textoCobrancaDivisao(d, x);
        return '<div class="linha" style="align-items:flex-start"><div style="flex:1">' + esc(x.nome) +
          ' deve ' + fmt(x.valor) + '<div class="small">' + esc(c.texto) + '</div></div>' +
          '<a class="btn sec" style="width:auto;padding:6px 10px;text-decoration:none" target="_blank" rel="noopener" href="' +
          esc(c.link) + '">Cobrar</a></div>';
      }).join('')).join('')
      : '<p class="small">Nenhuma divisão aberta. Toque numa despesa em Movimentações e use Dividir despesa.</p>') +
    '<button class="btn sec" id="divisoes-baixar">Conferir Pix recebidos e baixar divisões</button>' +
    '<p class="small" id="divisoes-msg"></p>' +
    '</div>';
}
function ligarPlanejamento() {
  $('#meta-criar')?.addEventListener('click', async (ev) => {
    ev.currentTarget.disabled = true; ev.currentTarget.textContent = 'Aguarde...';
    try {
      const meta = criarMeta($('#meta-nome').value, $('#meta-alvo').value,
        $('#meta-prazo').value, $('#meta-guardado').value);
      await salvar(); render();
      const pr = progressoMeta(meta);
      avisar('Meta "' + meta.nome + '" criada. Aporte calculado: ' + fmt(pr.aporteMensal) + ' por mês.');
    } catch (e) {
      ev.currentTarget.disabled = false; ev.currentTarget.textContent = 'Criar meta';
      const msg = $('#meta-msg'); if (msg) msg.textContent = e.message;
    }
  });
  document.querySelectorAll('.meta-aportar').forEach(b =>
    b.addEventListener('click', async () => {
      const valor = lerValor(await perguntar('Valor do aporte (R$):'));
      if (!(valor > 0)) return;
      try {
        const pr = aportarMeta(b.dataset.meta, valor);
        await salvar(); render();
        avisar('Aporte registrado. Guardado: ' + fmt(pr.guardado) + ' (' + Math.round(pr.pct) + '%).');
      } catch (e) { avisar(e.message); }
    }));
  $('#sim-calcular')?.addEventListener('click', () => {
    const sim = simularParcelada({ valor: $('#sim-valor').value,
      parcelas: $('#sim-parcelas').value, entrada: $('#sim-entrada').value,
      mesInicial: $('#sim-mes').value });
    const el = $('#sim-resultado');
    if (!(sim.valor > 0)) { el.innerHTML = '<p class="small">Informe o valor total da compra.</p>'; return; }
    el.innerHTML = '<p class="small">Total comprometido ' + fmt(sim.total) + ', parcela de ' +
      fmt(sim.mensal) + '. Comparação com a previsão de saldo atual de ' + fmt(sim.basePrevisao) +
      ' (estimativa, sem lançar nada):</p>' + sim.lista.map(item =>
      '<div class="linha"><span class="rot">' + esc(rotuloMes(item.mes)) + ' · ' + esc(item.rotulo) +
      '</span><span>' + fmt(item.valor) + ' · saldo após ' + fmt(item.saldoApos) + '</span></div>').join('') +
      '<button class="btn sec" id="sim-lancar">Transformar em parcelas previstas</button>';
    $('#sim-lancar')?.addEventListener('click', async (ev) => {
      if (!await confirmar('Lançar ' + sim.parcelas + ' conta(s) a pagar prevista(s) dessa simulação?')) return;
      ev.currentTarget.disabled = true; ev.currentTarget.textContent = 'Aguarde...';
      for (const item of sim.lista)
        prefsAuto().contasPagar.push({ id: 'cp-' + Date.now() + '-' + item.mes + item.rotulo,
          descricao: 'Compra simulada · ' + item.rotulo, valor: item.valor,
          vencimento: item.mes + '-10', paga: false });
      await salvar(); render();
      avisar('Parcelas previstas lançadas como contas a pagar. Elas entram no calendário, avisos e previsão.');
    });
  });
  $('#sal-salvar')?.addEventListener('click', async (ev) => {
    planejamento().salario = { dia: Math.min(31, Math.max(0, +$('#sal-dia').value || 0)),
      valor: Math.max(0, +$('#sal-valor').value || 0) };
    await salvar(); render();
    avisar('Salário previsto salvo. Ele aparece no calendário financeiro.');
  });
  document.querySelectorAll('.fat-ler').forEach(b => b.addEventListener('click', () => {
    const inp = $('#fat-arquivo'); if (!inp) return;
    inp.dataset.conta = b.dataset.conta; inp.value = ''; inp.click();
  }));
  $('#fat-arquivo')?.addEventListener('change', ev => {
    const inp = ev.currentTarget;
    lerDiasDaFaturaArquivo(inp.files && inp.files[0], inp.dataset.conta);
  });
  $('#fat-salvar')?.addEventListener('click', async () => {
    document.querySelectorAll('.fat-fechamento').forEach(inp => {
      const c = contas().find(x => x.id === inp.dataset.conta);
      if (c) c.fechamentoDia = Math.min(31, Math.max(0, +inp.value || 0)) || undefined;
    });
    document.querySelectorAll('.fat-vencimento').forEach(inp => {
      const c = contas().find(x => x.id === inp.dataset.conta);
      if (c) c.vencimentoDia = Math.min(31, Math.max(0, +inp.value || 0)) || undefined;
    });
    planejamento().limiteFatura = Math.max(0, +($('#fat-limite')?.value || 0));
    await salvar(); render();
    avisar('Dias e limite da fatura salvos. A previsão e os avisos usam esses dias.');
  });
  document.querySelectorAll('.orc-aplicar').forEach(b =>
    b.addEventListener('click', async () => {
      const c = catPorId(b.dataset.cat);
      if (!c || !await confirmar('Aplicar orçamento de ' + fmt(+b.dataset.valor) + ' para ' + c.name + '?')) return;
      c.budget = +b.dataset.valor;
      await salvar(); render();
    }));
  $('#orc-aplicar-tudo')?.addEventListener('click', async () => {
    const sugestoes = sugerirOrcamentos();
    if (!await confirmar('Aplicar as ' + sugestoes.length + ' sugestões de orçamento?')) return;
    for (const s of sugestoes) { const c = catPorId(s.categoria); if (c) c.budget = s.sugerido; }
    await salvar(); render();
    avisar('Orçamentos atualizados pela média dos últimos 3 meses + 10%.');
  });
  $('#mes-fechar')?.addEventListener('click', async () => {
    const fech = fechamentoMes(mesAtual);
    const aviso = fech.pendencias.length
      ? 'Ainda há pendências: ' + fech.pendencias.join('; ') + '. Marcar como fechado mesmo assim? Edição continua livre.'
      : 'Marcar ' + rotuloMes(fech.mes) + ' como fechado? É só registro, edição continua livre.';
    if (!await confirmar(aviso)) return;
    planejamento().fechamentos[fech.mes] = { fechadoEm: new Date().toISOString(),
      saldo: fech.saldo, pendencias: fech.pendencias };
    await salvar(); render();
    avisar('Mês marcado como fechado.');
  });
  $('#exportar-csv')?.addEventListener('click', () => {
    const blob = new Blob([gerarCSV(mesAtual)], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'financeiro-' + (mesAtual || hojeISO().slice(0, 7)) + '.csv';
    a.click(); URL.revokeObjectURL(a.href);
  });
  $('#exportar-imprimir')?.addEventListener('click', () => {
    const janela = window.open('', '_blank');
    if (!janela) { avisar('O navegador bloqueou a janela do relatório. Permita pop-up para esta página e tente de novo.'); return; }
    janela.document.write('<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8">' +
      '<title>Relatório Financeiro</title><style>body{font-family:sans-serif;margin:24px;color:#111}' +
      'table{border-collapse:collapse}td,th{padding:4px 8px}</style></head><body>' +
      relatorioImprimivel(mesAtual) + '</body></html>');
    janela.document.close();
    janela.focus();
    setTimeout(() => janela.print(), 300);
  });
  $('#viagem-criar')?.addEventListener('click', async () => {
    const destino = $('#viagem-destino').value.trim();
    const inicio = $('#viagem-inicio').value, fim = $('#viagem-fim').value;
    if (!destino || !inicio || !fim || fim < inicio) {
      avisar('Preencha destino, início e fim da viagem.'); return;
    }
    for (const v of planejamento().viagens) v.ativa = false;
    planejamento().viagens.push({ id: 'viagem-' + Date.now(), destino, inicio, fim,
      tetoTotal: Math.max(0, +$('#viagem-teto').value || 0),
      tetoDiario: Math.max(0, +$('#viagem-teto-dia').value || 0),
      cambio: Math.max(0, +$('#viagem-cambio').value || 0), ativa: true });
    await salvar(); render();
    avisar('Modo viagem ativado para ' + destino + '. O gasto por dia aparece na tela inicial.');
  });
  document.querySelectorAll('.viagem-alternar').forEach(b =>
    b.addEventListener('click', async () => {
      const v = planejamento().viagens.find(x => x.id === b.dataset.viagem);
      if (!v) return;
      const ativar = !v.ativa;
      for (const x of planejamento().viagens) x.ativa = false;
      v.ativa = ativar;
      await salvar(); render();
    }));
  $('#cambio-converter')?.addEventListener('click', () => {
    const viagem = planejamento().viagens.find(v => v.ativa) || planejamento().viagens[0];
    const cambio = +($('#viagem-cambio')?.value || viagem?.cambio || 0);
    const valor = +($('#cambio-valor')?.value || 0);
    const msg = $('#cambio-msg');
    if (!(cambio > 0) || !(valor > 0)) {
      msg.textContent = 'Informe o câmbio manual e o valor na moeda. O app não busca cotação externa.';
      return;
    }
    msg.textContent = valor.toLocaleString('pt-BR', { minimumFractionDigits: 2 }) +
      ' na moeda × câmbio ' + cambio + ' = ' + fmt(converterCambio(valor, cambio)) +
      '. Use esse valor no lançamento manual e anote o câmbio na descrição.';
  });
  $('#divisoes-baixar')?.addEventListener('click', async (ev) => {
    const botao = ev.currentTarget;
    botao.disabled = true; botao.textContent = 'Aguarde, conferindo Pix...';
    const r = baixarDivisoesPix();
    await salvar();
    const msg = $('#divisoes-msg');
    let texto = r.baixadas.length
      ? r.baixadas.length + ' divisão(ões) baixada(s) por Pix recebido compatível: ' +
        r.baixadas.map(b => b.pessoa + ' (' + fmt(b.valor) + ')').join(', ') + '.'
      : 'Nenhum Pix recebido compatível novo para baixar.';
    if (r.ambiguas.length)
      texto += ' Ambíguas, sem baixa automática: ' + r.ambiguas.map(a =>
        a.pessoa + ' tem ' + a.candidatos + ' Pix do mesmo valor; confira e baixe na mão se for o caso').join('; ') + '.';
    if (msg) msg.textContent = texto;
    botao.disabled = false; botao.textContent = 'Conferir Pix recebidos e baixar divisões';
    if (r.baixadas.length) setTimeout(render, 1200);
  });
}


