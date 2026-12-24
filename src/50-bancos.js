/* ---------- sincronização com os bancos (Pluggy via servidor) ---------- */
const normDesc = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
const ehImportada = m => !!(m && (m._importado || m.bid || m._doc));
const ehManualMov = m => !!(m && (m._manual || String(m.id||'').startsWith('manual-')));
// Só movimentação automática vinda do Pluggy pode ser reclassificada.
// Importada do histórico e correção manual nunca são tocadas pela migração.
const ehAutomaticaPluggy = m => !!(m && m._autoKind && !ehImportada(m) && !ehManualMov(m));

function autocat(desc) {
  const d = normDesc(desc);
  const rules = Object.fromEntries(Object.entries(dados?.config?.catRules || {})
    .map(([k, v]) => [normDesc(k), v]));
  if (rules[d]) return rules[d];
  const chaves = Object.keys(rules).sort((a, b) => b.length - a.length);
  for (const k of chaves) { if (k.length >= 4 && d.includes(k)) return rules[k]; }
  // A palavra mais longa vence, em vez da primeira categoria da lista:
  // "mercado livre" (Compras) antes de "mercado", "posto" antes de "tim".
  let melhor = null;
  for (const c of categorias()) {
    for (const k of (c.kw || [])) {
      const n = normDesc(k);
      if (casaPalavra(d, n) && (!melhor || n.length > melhor.n.length)) melhor = { id: c.id, n };
    }
  }
  if (melhor) return melhor.id;
  return 'outros';
}
// Palavra-chave curta só vale como palavra inteira ("posto" não casa em
// "imposto"); plural, número colado e "autoposto" continuam valendo.
function casaPalavra(d, k) {
  if (k.length > 5) return d.includes(k);
  const seguro = k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp('(^|[^a-z])(auto)?' + seguro + 's?(?![a-z])').test(d);
}

function extrairParcela(m) {
  if (m.parc && /^\d+\/\d+$/.test(String(m.parc))) return String(m.parc);
  const d = normDesc(m.desc || '');
  let achado = d.match(/\b(?:parc(?:ela)?\.?|prestacao)\s*0*(\d{1,2})\s*(?:\/|de)\s*0*(\d{1,2})\b/);
  if (!achado && ehContaCartao(m)) achado = d.match(/(?:^|\s)0*(\d{1,2})\/0*(\d{1,2})\s*$/);
  if (!achado) return null;
  const atual = +achado[1], total = +achado[2];
  if (!(atual >= 1 && total >= 2 && atual <= total && total <= 60)) return null;
  return atual + '/' + total;
}
// Raiz da descrição sem o número da parcela, para achar outra parcela da
// mesma compra ("LOJA X 03/10" e "LOJA X 04/10").
const raizDesc = s => normDesc(s)
  .replace(/\b(?:parc(?:ela)?\.?|prestacao)\s*0*\d{1,2}\s*(?:\/|de)\s*0*\d{1,2}\b/, ' ')
  .replace(/(?:^|\s)0*\d{1,2}\/0*\d{1,2}\s*$/, ' ')
  .replace(/[^a-z0-9]/g, '').slice(0, 12);
// Parcela anterior (n-1 de m) da mesma compra, no mesmo cartão, com valor
// parecido, para a parcela nova herdar a classificação dela.
function parcelaAnterior(m, parc) {
  const [n, total] = String(parc).split('/').map(Number);
  const raiz = raizDesc(m.desc);
  if (!(n >= 2) || raiz.length < 4) return null;
  const valor = Math.abs(+m.amount || 0);
  const cand = (dados?.movimentacoes || []).filter(x => x !== m && x.id !== m.id &&
    x.account === m.account && (+x.amount || 0) < 0 &&
    String(x.date) < String(m.date) && extrairParcela(x) === (n - 1) + '/' + total &&
    Math.abs(Math.abs(+x.amount || 0) - valor) <= Math.max(1, valor * 0.1) &&
    (raizDesc(x.desc).startsWith(raiz.slice(0, 8)) || raiz.startsWith(raizDesc(x.desc).slice(0, 8))));
  if (!cand.length) return null;
  cand.sort((a, b) => Math.abs(Math.abs(+a.amount) - valor) - Math.abs(Math.abs(+b.amount) - valor) ||
    String(b.date).localeCompare(String(a.date)));
  const ant = cand[0];
  // Parcela 1 automática conta como despesa da compra; a 2 em diante segue
  // neutra pela regra de parcela antiga. Herda quando a anterior já é 2 ou
  // mais, ou quando a pessoa corrigiu a anterior na mão.
  const nAnt = n - 1;
  if (nAnt >= 2 || ant._manual || ant._autoKind === false) return ant;
  // Com a opção ligada, a parcela segue a categoria da anterior, como despesa.
  if (parcelasNoMes() && ant.kind === 'expense') return ant;
  return null;
}
function ehContaCartao(m) {
  const conta = (dados?.config?.contas || []).find(c => c.id === m.account);
  return /cc|cartao/.test(m.account || '') || /cart/i.test(conta?.type || '') ||
    /cartao|gold|platinum|black|infinite/i.test(m.account_name || '');
}
// Opção em Você, Automações: cada parcela conta como despesa no mês da fatura em que aparece.
const parcelasNoMes = () => Boolean(dados?.config?.parcelasNoMes);
function parcelaAntiga(m) {
  const parc = extrairParcela(m);
  if (parc && !/^1\//.test(parc)) return true;
  const tipo = normDesc(m.paymentType || m.payment_type || '');
  if (!/installment|parcel/.test(tipo)) return false;
  if (parc) return false; // 1/x é compra nova, conta uma vez
  const compra = String(m.purchaseDate || m.purchase_date || '').slice(0, 10);
  if (compra && m.date) {
    // Compra feita bem antes da data da fatura é parcela de compra antiga.
    return (new Date(m.date) - new Date(compra)) > 25 * 86400000;
  }
  // Sem número nem data da compra, tratar como antiga evita somar a
  // fatura inteira de parcelamentos como despesa do mês.
  return true;
}
function motivoNeutro(m) {
  if (m.kind !== 'neutral') return null;
  if (parcelaAntiga(m)) return 'parcela-antiga';
  const d = normDesc(m.desc || '') + ' ' + normDesc(m._pluggyCat || '');
  if (/fatura|credit card payment|pgto fat/.test(d)) return 'fatura';
  return 'transferencia';
}
// Débito e crédito do mesmo valor, em até 2 dias, em contas diferentes: os dois lados de um giro entre contas próprias.
function ehParDebitoCredito(debito, credito) {
  return (+debito.amount || 0) < 0 && (+credito.amount || 0) > 0
    && credito.account !== debito.account
    && Math.abs((+credito.amount || 0) + (+debito.amount || 0)) < 0.01
    && Math.abs(new Date(credito.date) - new Date(debito.date)) <= 2 * 86400000;
}
async function reclassificarAutomaticas() {
  if (!dados || !movs().length) return 0;
  // Transferência entre contas próprias sem categoria do banco: débito e
  // crédito do mesmo valor, em até 2 dias, em contas diferentes, com
  // descrição de transferência/Pix/TED de um dos lados, são neutros.
  const parTransferenciaPropria = new Set();
  const automaticas = movs().filter(ehAutomaticaPluggy);
  for (const debito of automaticas.filter(m => (+m.amount || 0) < 0)) {
    const credito = automaticas.find(m => ehParDebitoCredito(debito, m)
      && /transfer|\bpix|\bted\b|\bdoc\b/.test(normDesc(debito.desc || '') + ' ' + normDesc(m.desc || '')));
    if (credito) { parTransferenciaPropria.add(String(debito.id)); parTransferenciaPropria.add(String(credito.id)); }
  }
  let mudaram = 0;
  for (const m of movs()) {
    if (!ehAutomaticaPluggy(m)) continue;
    const parc = extrairParcela(m);
    if (parc && !m.parc) m.parc = parc;
    let { category, kind } = classificar(m);
    if (parTransferenciaPropria.has(String(m.id))) { category = 'outros'; kind = 'neutral'; }
    if (category !== m.category || kind !== m.kind) {
      m.category = category; m.kind = kind; mudaram++;
    }
  }
  if (mudaram) {
    dados.avisoReclassificacao = { qtd: mudaram, quando: new Date().toISOString() };
    await salvar();
    mostrarToast(parcelasNoMes() ? mudaram + ' movimentações foram reclassificadas: cada parcela conta no mês da fatura.'
      : mudaram + ' movimentações foram reclassificadas: parcelas antigas ' +
      'saíram das despesas e créditos em conta entraram como receita.');
    setTimeout(esconderToast, 9000);
  }
  dados.versaoClassificacao = 5;
  return mudaram;
}
function composicaoMesDados(ym) {
  ym = ym || mesAtual;
  const doMes = movs().filter(m => mesDe(m) === ym);
  const valor = valorMes;
  const somaSinal = f => doMes.filter(f).reduce((s, m) => s + valor(m), 0);
  const saidas = f => doMes.filter(m => f(m) && valor(m) < 0)
    .reduce((s, m) => s - valor(m), 0);
  const entradas = f => doMes.filter(m => f(m) && valor(m) > 0)
    .reduce((s, m) => s + valor(m), 0);
  const qtd = f => doMes.filter(f).length;
  const ehDespesa = m => m.kind === 'expense';
  const ehReceita = m => m.kind === 'income';
  const ehNeutro = m => m.kind === 'neutral';
  const ehTerceiro = m => ehNeutro(m) && ['a-receber'].includes(m.category);
  const receitas = somaSinal(ehReceita);
  const despesasSaidas = saidas(ehDespesa);
  const creditosDespesa = entradas(ehDespesa);
  // O topo usa o líquido: saídas menos estornos/créditos lançados como
  // despesa. Somar valor absoluto aqui fazia a composição divergir do topo.
  const despesas = despesasSaidas - creditosDespesa;
  const neutros = doMes.filter(ehNeutro)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const neutrosEntradas = entradas(ehNeutro);
  const neutrosSaidas = saidas(ehNeutro);
  const parcelasAntigasSaidas = saidas(m => motivoNeutro(m) === 'parcela-antiga');
  const terceirosSaidas = saidas(ehTerceiro);
  return {
    doMes, receitas, receitasEntradas: entradas(ehReceita),
    receitasSaidas: saidas(ehReceita), qtdReceitas: qtd(ehReceita),
    despesasSaidas, creditosDespesa, despesas, qtdDespesas: qtd(ehDespesa),
    saldo: receitas - despesas,
    comprasCartao: -somaSinal(m => ehDespesa(m) && ehContaCartao(m)),
    outrasDespesas: -somaSinal(m => ehDespesa(m) && !ehContaCartao(m)),
    neutros, neutrosEntradas, neutrosSaidas,
    neutrosLiquido: neutrosEntradas - neutrosSaidas,
    parcelasAntigasSaidas, qtdParcelasAntigas: qtd(m => motivoNeutro(m) === 'parcela-antiga'),
    terceirosSaidas, qtdTerceiros: qtd(ehTerceiro),
    faturaTransferSaidas: Math.max(0, neutrosSaidas - parcelasAntigasSaidas - terceirosSaidas)
  };
}
function htmlComposicaoMes() {
  if (!dados || !movs().length) return '';
  const c = composicaoMesDados(mesAtual);
  const aviso = dados.avisoReclassificacao;
  const linha = (rotulo, valor, forte, classe) =>
    '<div class="linha"><span class="rot">' + rotulo + '</span>' +
    (forte ? '<strong class="' + (classe || '') + '">' : '<span class="' + (classe || '') + '">') +
    fmt(valor) + (forte ? '</strong>' : '</span>') + '</div>';
  let detalhes = '';
  if (c.receitasSaidas > 0.005)
    detalhes += linha('Entradas de receita', c.receitasEntradas) +
      linha('Menos saídas lançadas como receita', -c.receitasSaidas);
  detalhes += linha('Saídas lançadas como despesa (' + c.qtdDespesas + ' movimentações)', c.despesasSaidas);
  if (c.creditosDespesa > 0.005)
    detalhes += linha('Menos estornos e créditos dentro das despesas', -c.creditosDespesa);
  detalhes += linha('Dessas despesas, no cartão', c.comprasCartao) +
    linha('Dessas despesas, fora do cartão', c.outrasDespesas);
  if (c.terceirosSaidas > 0.005)
    detalhes += linha('Gastos de terceiros, fora das suas despesas (' + c.qtdTerceiros + ')',
      c.terceirosSaidas) +
      '<p class="small">Gasto de terceiro não entra nas suas despesas nem no saldo.</p>';
  detalhes += linha('Entradas neutras', c.neutrosEntradas) +
    linha('Saídas neutras', c.neutrosSaidas) +
    linha('Diferença dos neutros', c.neutrosLiquido) +
    '<p class="small">Neutro é dinheiro girando: transferência entre suas contas, ' +
    'aplicação e resgate, pagamento de fatura e parcela antiga. O mesmo dinheiro ' +
    'pode passar várias vezes, por isso não somamos tudo como se fosse gasto do mês.</p>';
  if (c.parcelasAntigasSaidas > 0.005)
    detalhes += linha('Saídas neutras de parcelas antigas (' + c.qtdParcelasAntigas + ')',
      c.parcelasAntigasSaidas);
  if (c.faturaTransferSaidas > 0.005)
    detalhes += linha('Saídas neutras de fatura, transferência e aplicação',
      c.faturaTransferSaidas);
  detalhes += '<p class="small">' + (parcelasNoMes() ? 'Cada parcela conta como despesa no mês da fatura em que aparece (opção ligada em Você, Automações e alertas).'
    : 'Parcela antiga não conta de novo: a compra já contou quando foi feita. ' +
    'Compra parcelada nova conta uma vez, no mês da compra.') +
    (aviso ? ' Na última correção automática, ' + aviso.qtd + ' movimentações foram ajustadas.' : '') +
    '</p>';
  if (c.neutros.length)
    detalhes += '<button class="btn sec" id="neutros-ver">Conferir os ' + c.neutros.length +
      ' neutros do mês</button><div id="neutros-lista" hidden>' +
      c.neutros.slice(0, 60).map(m => '<div class="mov mov-neutro" data-id="' + esc(m.id) + '">' +
        '<div><div class="desc">' + esc(m.desc || '(sem descrição)') + '</div>' +
        '<div class="info">' + dataBR(m.date) + ' · ' + esc(nomeConta(m.account)) +
        ' · ' + (motivoNeutro(m) === 'parcela-antiga' ? 'parcela antiga' :
          motivoNeutro(m) === 'fatura' ? 'fatura' : 'transferência/aplicação') +
        '</div></div><div class="valor">' + fmt(+m.amount || 0) + '</div></div>').join('') +
      '<p class="small">Toque num neutro para corrigir se ele deveria ser despesa ou receita. ' +
      'Correção sua não é desfeita pela reclassificação automática.</p></div>';
  return '<div class="card"><h2>Como o mês é composto</h2>' +
    linha('Receitas', c.receitas, true, 'pos') +
    linha('Despesas', c.despesas, true) +
    linha('Saldo do mês', c.saldo, true, c.saldo >= 0 ? 'pos' : '') +
    '<div class="linha"><span class="rot">Neutros fora da conta (' + c.neutros.length +
      ' movimentações)</span><span>não entram no saldo</span></div>' +
    '<button class="btn sec" id="composicao-detalhes-btn">Ver detalhes</button>' +
    '<div id="composicao-detalhes" hidden>' + detalhes + '</div></div>';
}
// Categorias que não são receita nem despesa.
const CATEGORIAS_NEUTRAS = ['investimentos', 'emprestimo', 'a-receber', 'cartao'];
function classificar(m) {
  const auto = classificarAuto(m);
  // A regra que a pessoa ensinou corrigindo uma movimentação (mesma
  // descrição) vence a classificação automática.
  const regras = dados?.config?.catRules || {};
  const d = normDesc(m.desc || '');
  const regra = regras[d] ?? Object.entries(regras).find(([k]) => normDesc(k) === d)?.[1];
  if (!regra) return auto;
  const kind = CATEGORIAS_NEUTRAS.includes(regra) ? 'neutral'
    : (+m.amount || 0) < 0 ? 'expense'
    : auto.kind === 'neutral' ? 'neutral' : 'income';
  return { category: regra, kind };
}
function classificarAuto(m) {
  // Regras gerais, válidas para qualquer pessoa:
  // pagamento de fatura, transferência entre contas próprias e aplicação ou
  // resgate de investimento são neutros (não são receita nem despesa).
  // Parcela de compra antiga (2/10, 3/6...) vem datada no ciclo da fatura e
  // já foi contada quando a compra foi feita, então também é neutra.
  const desc = m.desc || '';
  const d = normDesc(desc);
  const pluggyCat = normDesc(m._pluggyCat || '');
  for (const r of dados?.regrasMuse || []) {
    if (r.padrao && d.includes(normDesc(r.padrao))) {
      return { category: r.category, kind: r.kind || (m.amount < 0 ? 'expense' : 'neutral') };
    }
  }
  // Conta de consumo paga como "fatura" (gás, água, luz...) é despesa, não
  // pagamento de cartão.
  const contaConsumo = /\bfatura (?:de |da |do )?(?:gas|agua|luz|energia|internet|celular|telefone|condominio)\b/.test(d);
  if (!contaConsumo && /pagamento.*fatura|pgto.*fat|pagto.*cartao|pagamento.*cartao|fatura paga|debito automatico.*fatura|pag.*fatura|inclusao de pagamento|pagamento recebido|fatura.*cartao|credit card payment/.test(pluggyCat + ' ' + d)) {
    return { category: 'cartao', kind: 'neutral' };
  }
  // DARF e INSS trazem "tesouro" e "previdencia" no nome e são gasto, não aplicação.
  // (IOF de câmbio continua neutro: é regra da v2.0.11, com teste próprio.)
  const tributo = /\b(darf|inss|gps|imposto|tributos?|receita federal)\b/.test(d);
  if (!tributo && /aplicacao|resgate|investimento|\bcdb|tesouro|\bfundos?\b|poupanca|integralizacao|rende facil|debenture|\b(lci|lca)\b|previdencia|automatic investment|mutual funds|rendimento automatico|\bcambio\b/.test(pluggyCat + ' ' + d)) {
    return { category: 'investimentos', kind: 'neutral' };
  }
  if (/same person transfer|transferencia entre contas|mesma titularidade|conta corrente.*poupanca|poupanca.*conta corrente|transf.*conta propria|pix.*mesma titularidade/.test(pluggyCat + ' ' + d)) {
    // Crédito marcado pelo banco como "mesma titularidade" só é giro quando o débito correspondente
    // existe em outra conta da pessoa. Sem esse par (portabilidade de salário, 13º), é receita.
    if ((+m.amount || 0) > 0 && !ehContaCartao(m) && /same person transfer|mesma titularidade/.test(pluggyCat + ' ' + d)
        && !movs().some(x => x !== m && String(x.id) !== String(m.id) && ehParDebitoCredito(x, m))) {
      const cat = autocat(desc);
      return { category: cat === 'outros' ? 'receita' : cat, kind: 'income' };
    }
    return { category: 'outros', kind: 'neutral' };
  }
  // Pix/TED para a própria pessoa, pelo nome cadastrado, é giro entre
  // contas próprias: neutro, nunca receita nem despesa gigante.
  const meuNome = normDesc(dados?.config?.meuNome || dados?.compartilhadoNome || '');
  const partesNome = meuNome.split(/[^a-z0-9]+/).filter(x => x.length >= 3);
  if (partesNome.length >= 2 && /\b(pix|ted|doc|transferencia)\b/.test(d) &&
      partesNome.every(x => d.includes(x))) {
    return { category: 'outros', kind: 'neutral' };
  }
  if (/estorno|devolucao|reembolso/.test(d) && m.amount > 0) {
    return { category: 'cartao', kind: 'neutral' };
  }
  const ehCartao = ehContaCartao(m);
  if (ehCartao && m.amount > 0) return { category: 'cartao', kind: 'neutral' };
  if (ehCartao && m.amount < 0) {
    // Parcela segue a classificação da parcela anterior da mesma compra.
    const parc = extrairParcela(m);
    const anterior = parc && !/^1\//.test(parc) ? parcelaAnterior(m, parc) : null;
    const herda = anterior && anterior.category && anterior.kind &&
      !(parcelasNoMes() && anterior.kind === 'neutral' && !anterior._manual && anterior._autoKind !== false);
    if (herda) return { category: anterior.category, kind: anterior.kind };
  }
  if (ehCartao && m.amount < 0 && !parcelasNoMes() && parcelaAntiga(m)) {
    return { category: 'cartao', kind: 'neutral' };
  }
  let category = autocat(desc);
  if (category === 'emprestimo' || category === 'a-receber') {
    return { category, kind: 'neutral' };
  }
  if (m.amount < 0) return { category, kind: 'expense' };
  // Crédito em conta corrente é receita por padrão; os neutros conhecidos
  // (transferência própria, fatura, aplicação/resgate, empréstimo) já
  // saíram acima. Sem isso, receita sem a palavra salário zerava o mês.
  // Adiantamento de salário é receita; só o adiantamento de crédito é empréstimo.
  if (/emprestimo|financiamento|adiantamento/.test(d) && !/salari|13o|decimo terceiro|ferias/.test(d) && category === 'outros') {
    return { category: 'emprestimo', kind: 'neutral' };
  }
  return { category: category === 'outros' ? 'receita' : category, kind: 'income' };
}
function dadosPadrao() {
  const cat = (id, name, color, budget, kw) => ({ id, name, color, budget, kw });
  return {
    config: {
      contas: [{ id: 'manual', name: 'Dinheiro', type: 'Conta corrente', color: '#9db8ad' }],
      categorias_e_orcamentos: [
        cat('mercado','Mercado','#5ecfb0',1200,['mercado','supermercado','atacadao','assai','carrefour','pao de acucar']),
        cat('alimentacao','Alimentação','#f08a80',1000,['restaurante','ifood','lanchonete','padaria','pizzaria','cafe']),
        cat('moradia','Moradia','#d6a456',2500,['aluguel','condominio','energia','enel','copel','sanepar','sabesp','internet','claro','vivo','tim']),
        cat('transporte','Transporte','#7ab8f5',700,['uber','99app','posto','combustivel','estacionamento','pedagio']),
        cat('saude','Saúde','#f58ac0',600,['farmacia','drogaria','clinica','hospital','laboratorio','plano de saude']),
        cat('lazer','Lazer','#b48af5',600,['cinema','teatro','show','ingresso','sympla','ticketmaster']),
        cat('assinaturas','Assinaturas','#f5d76e',300,['netflix','spotify','youtube','amazon prime','disney','hbo','apple.com','google']),
        cat('compras','Compras','#8af5c8',800,['amazon','mercado livre','shopee','magalu','shein','aliexpress']),
        cat('educacao','Educação','#8ac8f5',500,['curso','escola','faculdade','livro','udemy']),
        cat('seguros','Seguros','#c8c8c8',400,['seguro','allianz','porto seguro','tokio marine']),
        cat('investimentos','Investimentos','#5ecfb0',0,[]),
        cat('emprestimo','Empréstimo','#9db8ad',0,[]),
        cat('a-receber','A receber','#9db8ad',0,[]),
        cat('cartao','Cartão','#9db8ad',0,[]),
        cat('receita','Receita','#5ecfb0',0,['salario']),
        cat('outros','Outros','#9db8ad',300,[])
      ],
      catRules: {}
    },
    movimentacoes: [],
    terceiros: {},
    versaoClassificacao: 5
  };
}
// Três falhas que antes chegavam como "Load failed" ou "HTTP 0": sessão do
// Access vencida (o servidor responde com um redirecionamento para o login),
// servidor que não responde no prazo e aparelho sem rede. Cada uma diz o que fazer.
const ERRO_SESSAO = 'sua sessão no Cloudflare Access venceu. Feche o app, abra de novo para entrar e repita o que estava fazendo.';
async function apiSync(rota, opcoes = {}) {
  const { prazo = 60000, ...resto } = opcoes;
  const corte = new AbortController();
  const relogio = setTimeout(() => corte.abort(), prazo);
  let res;
  try {
    res = await fetch(rota, { cache: 'no-store', redirect: 'manual', signal: corte.signal,
      headers: { 'Content-Type': 'application/json' }, ...resto });
  } catch (e) {
    const causa = e && e.name === 'AbortError' ? 'prazo' : navigator.onLine === false ? 'offline' : 'rede';
    throw Object.assign(new Error(causa === 'prazo'
      ? 'o servidor demorou mais de ' + Math.round(prazo / 1000) + ' segundos para responder. Tente de novo em instantes.'
      : causa === 'offline' ? 'você está sem internet agora. O que fez no aparelho continua guardado.'
      : 'não consegui falar com o seu servidor. Confira a internet; se ela estiver funcionando, feche o app e abra de novo.'), { causa });
  } finally { clearTimeout(relogio); }
  if (res.type === 'opaqueredirect' || (res.status >= 300 && res.status < 400))
    throw Object.assign(new Error(ERRO_SESSAO), { causa: 'sessao' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    const bruto = String(data.erro || ('HTTP ' + res.status));
    throw new Error(/D1_ERROR|UNIQUE constraint|SQLITE|constraint failed/i.test(bruto)
      ? 'o servidor encontrou uma movimentação repetida ao sincronizar. Tente de novo; nada foi duplicado.'
      : bruto);
  }
  return data;
}
async function enviarEstado() {
  if (!dados || !movs().length || !navigator.onLine) return;
  try {
    // Sem as fotos: o banco do servidor recusa linha acima de 2 MB.
    await apiSync('/api/estado', { method: 'POST', body: JSON.stringify({
      config: dados.config,
      movimentacoes: dados.movimentacoes.map(({ comprovante, ...m }) => m) }) });
  } catch {}
  // O backup semanal não depende do envio acima ter dado certo.
  await guardarBackupServidor(false).catch(() => {});
}
async function baixarRegrasMuse() {
  if (!dados || !navigator.onLine) return 0;
  try {
    const r = await apiSync('/api/regras');
    const regras = r.regras || [];
    if (JSON.stringify(regras) === JSON.stringify(dados.regrasMuse || [])) return 0;
    dados.regrasMuse = regras;
    let mudou = 0;
    for (const m of movs()) {
      if (!ehAutomaticaPluggy(m)) continue;
      const { category, kind } = classificar(m);
      if (category !== m.category || kind !== m.kind) {
        m.category = category; m.kind = kind; mudou++;
      }
    }
    await salvar();
    return mudou;
  } catch { return 0; }
}
async function mesclarSincronizadas(lista) {
  const chave = m => [m.date, normDesc(m.desc), (+m.amount || 0).toFixed(2), m.account].join('|');
  // Uma movimentação local cujo id o servidor não manda (importada ou lançada
  // na mão) cobre uma só linha igual do servidor, não todas as repetidas.
  const doServidor = new Set(lista.map(m => String(m.id)));
  const semPar = new Map();
  for (const m of movs()) if (!doServidor.has(String(m.id)))
    semPar.set(chave(m), (semPar.get(chave(m)) || 0) + 1);
  const ids = new Set([...movs().map(m => String(m.id)), ...(dados.apagadas || [])]);
  const usadas = new Set();
  let novas = 0;
  for (const bruta of lista) {
    const m = { ...bruta, amount: +bruta.amount || 0 };
    if (ids.has(String(m.id))) continue;
    if (semPar.get(chave(m))) { semPar.set(chave(m), semPar.get(chave(m)) - 1); continue; }
    // Não duplicar o histórico importado: o Pluggy traz de novo os últimos
    // 60 dias com descrição levemente diferente. Dentro do período já
    // importado, mesmo valor, data próxima e palavra em comum é a mesma
    // movimentação, e a classificação do histórico é a que vale.
    const historico = movs().filter(x => ehImportada(x) || ehManualMov(x));
    const corteHistorico = historico.reduce((s, x) => String(x.date) > s ? String(x.date) : s, '');
    if (corteHistorico && String(m.date) <= corteHistorico) {
      // Palavra genérica ("enviado", "sao paulo") não identifica a
      // movimentação: Pix de mesmo valor para pessoas diferentes sumiam.
      const GENERICAS = ['banco','pix','ted','doc','de','da','do','dos','das','para','enviado','enviada',
        'recebido','recebida','pagamento','pagto','pgto','compra','sao','paulo','bra','ltda','conta','com','br'];
      const tokens = s => new Set(normDesc(s).split(/[^a-z0-9]+/).filter(x => x.length >= 2 && !GENERICAS.includes(x)));
      const tm = tokens(m.desc);
      const parcM = extrairParcela(m);
      const duplicada = historico.find(s => !usadas.has(s) &&
        Math.abs((+s.amount || 0) - m.amount) < 0.01 &&
        Math.abs(new Date(s.date) - new Date(m.date)) <= 3 * 86400000 &&
        // Parcela 4/10 não é a 3/10 do mês anterior, mesmo com valor igual.
        !(parcM && extrairParcela(s) && extrairParcela(s) !== parcM) &&
        [...tokens(s.desc)].some(x => tm.has(x)));
      if (duplicada) { usadas.add(duplicada); continue; }
    }
    if (!contas().some(c => c.id === m.account)) {
      dados.config.contas.push({
        id: m.account, name: m.account_name || m.account,
        type: /cc|cartao/.test(m.account) ? 'Cartão de crédito' : 'Conta corrente', color: '#5ecfb0'
      });
    }
    m._pluggyCat = m.category || null;
    const { category, kind } = classificar(m);
    dados.movimentacoes.push({
      id: m.id, date: m.date, desc: m.desc, amount: m.amount, account: m.account,
      category, kind, parc: extrairParcela(m), _autoKind: true, _pluggyCat: m.category || null,
      paymentType: m.paymentType || m.payment_type || null,
      purchaseDate: m.purchaseDate || m.purchase_date || null,
      billId: m.billId || m.bill_id || null, account_name: m.account_name || null
    });
    ids.add(String(m.id)); novas++;
  }
  if (novas) await salvar();
  return novas;
}
// Saldo que o banco informa em cada conta. Servidor antigo não tem a rota: segue sem.
async function baixarSaldos() {
  let r;
  try { r = await apiSync('/api/saldos'); } catch { return 0; }
  let n = 0;
  // Saldo que o banco não confirma há mais de 10 dias (conta desconectada) sai do painel.
  const velho = s => !(Date.now() - Date.parse(s.at) < 10 * 86400000);
  const vivos = new Set(((r && r.saldos) || []).filter(s => !velho(s)).map(s => s.conta));
  for (const c of contas()) if (!vivos.has(c.id)) { delete c.saldoBanco; delete c.saldoTipo; delete c.saldoEm; delete c.limiteLivre; }
  // Investimentos: um total por instituição, guardado à parte das contas.
  dados.investimentos = ((r && r.saldos) || []).filter(s => s.tipo === 'INVEST' && !velho(s) && Number.isFinite(+s.saldo))
    .map(s => ({ id: String(s.conta), nome: String(s.nome || 'Investimentos'), saldo: +s.saldo, em: s.at || null }));
  for (const s of (r && r.saldos) || []) {
    if (s.tipo === 'INVEST' || !Number.isFinite(+s.saldo) || velho(s)) continue;
    let c = contas().find(x => x.id === s.conta);
    // Conta que o banco informa mas ainda não tem movimentação no app (parada há meses, por exemplo) entra mesmo assim.
    if (!c) {
      c = { id: String(s.conta), name: String(s.nome || s.conta), type: s.tipo === 'CREDIT' ? 'Cartão de crédito' : 'Conta corrente', color: '#5ecfb0' };
      dados.config.contas.push(c);
    }
    c.saldoBanco = +s.saldo; c.saldoTipo = s.tipo === 'CREDIT' ? 'CREDIT' : 'BANK'; c.saldoEm = s.at || null;
    if (c.saldoTipo === 'CREDIT') {
      c.limiteLivre = Number.isFinite(+s.limite) && s.limite !== null ? +s.limite : undefined;
      // Dias da fatura informados pelo banco só preenchem o que está vazio.
      const diaSP = iso => { const t = Date.parse(iso); return Number.isFinite(t) ? +new Date(t - 3 * 3600000).toISOString().slice(8, 10) : 0; };
      if (!c.vencimentoDia && diaSP(s.vence)) { c.vencimentoDia = diaSP(s.vence); c.diasDoBanco = true; }
      if (!c.fechamentoDia && diaSP(s.fecha)) { c.fechamentoDia = diaSP(s.fecha); c.diasDoBanco = true; }
    }
    n++;
  }
  dados.saldosInfo = { contas: n, investimentos: dados.investimentos.length, recebidos: ((r && r.saldos) || []).length, em: new Date().toISOString() };
  return n;
}
let sincronizando = false;
function mostrarToast(texto) {
  const t = $('#toast');
  if (!t) return;
  // O ícone girando é só para o que ainda está em andamento; aviso de pronto vai sem ele.
  t.innerHTML = (/^(Aguarde|Atualizando)/.test(texto) ? '<span class="girando"></span>' : '') + esc(texto);
  t.classList.add('on');
}
function esconderToast() { $('#toast')?.classList.remove('on'); }

async function sincronizarAgora(silencioso = false) {
  if (sincronizando) {
    if (!silencioso) mostrarToast('Aguarde, já estou atualizando pelos bancos...');
    return;
  }
  let relogio = null;
  if (!silencioso) {
    const inicio = Date.now();
    mostrarToast('Aguarde, buscando movimentações nos bancos...');
    relogio = setInterval(() => {
      const seg = Math.round((Date.now() - inicio) / 1000);
      mostrarToast('Aguarde, buscando nos bancos... ' + seg + 's');
    }, 1000);
  }
  sincronizando = true;
  const msg = $('#sync-msg');
  const botao = $('#sync-agora');
  const textoBotao = botao?.textContent;
  if (botao) { botao.disabled = true; botao.textContent = 'Aguarde, atualizando...'; }
  const avisarSinc = texto => {
    if (relogio) clearInterval(relogio);
    esconderToast();
    if (msg) { msg.textContent = texto; msg.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
    if (!silencioso) avisar(texto);
  };
  let mescladas = 0;
  try {
    if (msg) msg.textContent = 'Buscando movimentações nos bancos...';
    const baixarEMesclar = async () => {
      const desde = new Date(Date.now() - 60 * 86400000).toISOString().slice(0, 10);
      const lista = await apiSync('/api/movimentacoes?desde=' + desde);
      return mesclarSincronizadas(lista.movimentacoes || []);
    };
    // Aparelho novo, sem nada local: começa da configuração padrão e mescla
    // o que está no servidor do mesmo jeito. Quem começa do zero não tem
    // histórico para importar, as movimentações dos bancos são o histórico.
    if (!dados || !dados.config) dados = dadosPadrao();
    if (!Array.isArray(dados.movimentacoes)) dados.movimentacoes = [];
    // Primeiro mescla o que já está no servidor (rápido). Assim, mesmo se a
    // busca nova nos bancos cair no meio, o app já fica atualizado.
    mescladas += await baixarEMesclar();
    await apiSync('/api/sync', { method: 'POST', body: JSON.stringify({ dias: 60 }), prazo: 180000 });
    mescladas += await baixarEMesclar();
    await baixarSaldos();
    await reclassificarAutomaticas();
    dados.ultimaSync = new Date().toISOString();
    await salvar();
    await baixarRegrasMuse();
    enviarEstado();
    avisarSinc(mescladas
      ? mescladas + ' movimentações novas entraram no app.'
      : 'Tudo atualizado, nenhuma movimentação nova.');
    if (mescladas) render();
    return mescladas;
  } catch (e) {
    const detalhe = /load failed|failed to fetch|network/i.test(e.message || '')
      ? 'a conexão caiu no meio da busca nos bancos'
      : e.message;
    if (mescladas) {
      dados.ultimaSync = new Date().toISOString();
      await salvar().catch(() => {});
      avisarSinc(mescladas + ' movimentações novas entraram no app. A busca nova nos bancos não terminou (' +
        detalhe + '), toca em atualizar de novo daqui a pouco.');
      render();
    } else {
      avisarSinc('Não consegui sincronizar: ' + detalhe + '. Toca em atualizar de novo.');
    }
  } finally {
    sincronizando = false;
    if (botao) { botao.disabled = false; botao.textContent = textoBotao || 'Atualizar pelos bancos agora'; }
  }
}
async function mostrarStatusSync() {
  const el = $('#sync-status');
  if (!el) return;
  try {
    const s = await apiSync('/api/status');
    if (s.protecaoAccess === false) el.insertAdjacentHTML('afterend',
      '<p class="small amb">Seu app não está recebendo a confirmação do Cloudflare Access. ' +
      'Confira em Zero Trust, Access, Applications se o endereço do app está protegido.</p>');
    if (!s.pluggyConfigurado) {
      el.textContent = 'Falta configurar as credenciais do Pluggy no Cloudflare (PLUGGY_CLIENT_ID e PLUGGY_CLIENT_SECRET). Sem elas o servidor não fala com os bancos.';
    } else if (!s.conexoes) {
      el.textContent = 'Credenciais configuradas. Falta vincular suas contas pelo botão Conectar Meu Pluggy, uma vez para cada conta.';
    } else {
      el.textContent = s.conexoes + ' conexão(ões) vinculada(s), ' + s.movimentacoesSincronizadas +
        ' movimentações no servidor' + (s.ultimaSync ? ', última sincronização em ' +
        new Date(s.ultimaSync.at).toLocaleString('pt-BR') + '.' : '.') +
        // Diz por que o painel de saldos aparece ou não.
        (!dados.saldosInfo ? '' : dados.saldosInfo.contas || dados.saldosInfo.investimentos
          ? ' Saldos: ' + dados.saldosInfo.contas + ' conta(s)' + (dados.saldosInfo.investimentos ? ' e investimentos em ' + dados.saldosInfo.investimentos + ' instituição(ões)' : '') + ', no Início.'
          : dados.saldosInfo.recebidos ? ' Saldos: o banco mandou saldo, mas com mais de 10 dias; toque em Sincronizar agora.'
          : ' Saldos: o servidor ainda não tem saldo do banco; toque em Sincronizar agora. Se continuar assim, o servidor precisa ser atualizado.');
    }
  } catch (e) {
    el.textContent = 'Não consegui falar com o servidor de sincronização: ' + e.message;
  }
}
function carregarWidgetPluggy() {
  return new Promise((resolve, reject) => {
    if (window.PluggyConnect) return resolve();
    const s = document.createElement('script');
    s.src = 'https://cdn.pluggy.ai/pluggy-connect/latest/pluggy-connect.js';
    s.onload = resolve;
    s.onerror = () => reject(new Error('não carregou o conector do Pluggy'));
    document.head.appendChild(s);
  });
}
async function conectarMeuPluggy() {
  const msg = $('#sync-msg');
  try {
    if (msg) msg.textContent = 'Abrindo o conector do Pluggy. Escolha o conector MeuPluggy, não o banco direto.';
    const { accessToken } = await apiSync('/api/connect-token', { method: 'POST', body: '{}' });
    await carregarWidgetPluggy();
    const widget = new window.PluggyConnect({
      connectToken: accessToken,
      includeSandbox: false,
      onSuccess: async ({ item }) => {
        await apiSync('/api/itens', { method: 'POST', body: JSON.stringify({ itemId: item.id, nome: item.connector?.name || '' }) });
        if (msg) msg.textContent = 'Conta vinculada. Sincronizando...';
        await sincronizarAgora();
        mostrarStatusSync();
      },
      onError: (erro) => { if (msg) msg.textContent = 'Conexão não concluída: ' + (erro?.message || 'tente de novo'); }
    });
    widget.init();
  } catch (e) {
    if (msg) msg.textContent = 'Não consegui abrir o conector: ' + e.message;
  }
}


const VERSAO_APP = '2.0.35';
let atualizandoApp = false;
async function verificarAtualizacao() {
  const status = $('#atualizacao-status');
  const botao = $('#atualizar-app');
  const versoes = $('#atualizacao-versoes');
  const trava = $('#tela-fixar');
  if (!status) return;
  status.textContent = 'Conferindo se tem versão nova...';
  try {
    const r = await apiSync('/api/atualizacao');
    const servidor = r.versaoServidor || r.versaoAtual;
    if (versoes) versoes.textContent = 'Tela: ' + VERSAO_APP + '. Servidor: ' + servidor + '.' +
      (r.telaFixada ? ' A tela está travada na ' + r.telaFixada.replace(/^v/, '') + '.' : '');
    if (trava) {
      trava.hidden = false;
      trava.dataset.acao = r.telaFixada ? 'soltar' : 'travar';
      trava.textContent = r.telaFixada ? 'Voltar a seguir a versão mais nova' : 'Travar a tela nesta versão';
    }
    const precisaServidor = r.precisaServidor ?? r.temNova;
    if (!precisaServidor) {
      const telaAtras = !r.telaFixada && compararVersoesApp(r.versaoDisponivel, VERSAO_APP) > 0;
      status.textContent = telaAtras
        ? 'A versão ' + r.versaoDisponivel + ' chega sozinha: feche e reabra o app.'
        : 'Você está na versão mais nova (' + VERSAO_APP + ').';
      if (botao) botao.hidden = true;
      // Recado de uma falha antiga não vale mais quando o servidor já está em dia.
      if (dados?.automacoes?.ultimoErroAtualizacao) { dados.automacoes.ultimoErroAtualizacao = null; $('#erro-atualizacao')?.remove(); salvar(); }
      return;
    }
    if (r.configurado) {
      status.innerHTML = 'A versão <strong>' + r.versaoDisponivel + '</strong> mexe no servidor da sua cópia ' +
        '(o seu está na ' + servidor + '). Um toque publica o servidor novo; ' +
        'dados, conexões e senhas ficam como estão.';
      if (botao) { botao.hidden = false; botao.disabled = false; botao.textContent = 'Atualizar agora para a ' + r.versaoDisponivel; }
    } else {
      status.innerHTML = 'A versão <strong>' + r.versaoDisponivel + '</strong> mexe no servidor da sua cópia ' +
        '(o seu está na ' + servidor + '). As mudanças só de tela chegam sozinhas, mas esta precisa ' +
        'de uma publicação. O jeito mais simples é rodar o instalador da versão nova ' +
        '(<strong>python3 instalar.py</strong>, ou pedir ao seu Muse), que publica na mesma cópia sem apagar nada. ' +
        'Se preferir um toque aqui, crie no Cloudflare um token em My Profile, API Tokens, com ' +
        '<strong>Account, Cloudflare Pages, Edit</strong> e <strong>Account, Access: Apps and Policies, Edit</strong> ' +
        'só na sua conta, e guarde no projeto Pages como secret <strong>CF_API_TOKEN</strong>, com as variáveis ' +
        '<strong>CF_ACCOUNT_ID</strong> e <strong>CF_PAGES_PROJECT</strong>, em produção.';
      if (botao) botao.hidden = true;
    }
  } catch (e) {
    // Só entra na tela o motivo que a pessoa consegue resolver (sessão, internet, demora);
    // erro técnico do servidor continua fora, como antes.
    status.textContent = e && e.causa
      ? 'Não consegui conferir a versão nova agora: ' + e.message
      : 'Não consegui conferir a versão nova agora. Tento de novo depois, sem você precisar fazer nada.';
  }
}
function compararVersoesApp(a, b) {
  const pa = String(a || '').split('.').map(n => parseInt(n, 10) || 0);
  const pb = String(b || '').split('.').map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  }
  return 0;
}
async function travarTela(versao) {
  const r = await apiSync('/api/tela/fixar', { method: 'POST',
    body: JSON.stringify({ versao: versao || null }) });
  return r.fixada;
}
async function alternarTravaTela(ev) {
  const botao = ev.currentTarget;
  const soltar = botao.dataset.acao === 'soltar';
  botao.disabled = true; botao.textContent = 'Aguarde...';
  try {
    await travarTela(soltar ? null : VERSAO_APP);
    avisar(soltar
      ? 'Pronto. A tela volta a seguir a versão mais nova. Feche e reabra o app.'
      : 'Pronto. A tela fica na versão ' + VERSAO_APP + ' até você soltar aqui.');
  } catch (e) {
    avisar('Não consegui mudar agora: ' + e.message);
  }
  botao.disabled = false;
  verificarAtualizacao();
}
async function atualizarAgoraApp() {
  if (atualizandoApp) return;
  const status = $('#atualizacao-status');
  const botao = $('#atualizar-app');
  atualizandoApp = true;
  const inicio = Date.now();
  if (botao) { botao.disabled = true; botao.textContent = 'Aguarde, atualizando...'; }
  const relogio = setInterval(() => {
    const seg = Math.round((Date.now() - inicio) / 1000);
    if (status) status.textContent = 'Atualizando: baixando a versão nova e publicando na sua cópia... ' +
      seg + 's. Não feche o app.';
  }, 1000);
  if (status) status.textContent = 'Atualizando: baixando a versão nova e publicando na sua cópia. Não feche o app.';
  try {
    const r = await apiSync('/api/atualizar', { method: 'POST', body: '{}', prazo: 180000 });
    clearInterval(relogio);
    if (r.atualizado && dados) { prefsAuto().versaoAnterior = r.de; await salvar(); }
    if (r.jaAtualizado) {
      if (status) status.textContent = 'Você já está na versão mais nova (' + r.versaoAtual + ').';
      if (botao) botao.hidden = true;
    } else {
      if (status) status.innerHTML = 'Versão <strong>' + r.para + '</strong> publicada na sua cópia. ' +
        'Feche e reabra o app para usar a versão nova; seus dados e conexões continuam aqui.';
      if (botao) { botao.hidden = false; botao.disabled = false; botao.textContent = 'Recarregar o app agora'; }
    }
  } catch (e) {
    clearInterval(relogio);
    if (status) status.textContent = 'Não consegui atualizar agora. Nada foi apagado; ' +
      'sua cópia continua na versão ' + VERSAO_APP + ' e o app tenta de novo depois. Motivo: ' +
      String(e.message || 'sem resposta do servidor').slice(0, 300);
    if (botao) { botao.disabled = false; botao.textContent = 'Tentar atualizar de novo'; }
  } finally {
    atualizandoApp = false;
  }
}
function telaAjustes() {
  const meses = mesesDisponiveis();
  const nome = dados?.compartilhadoNome || dados?.config?.meuNome || '';
  const tema = temaEscolhido();
  const opTema = (id, rotulo) => `<button type="button" data-tema-escolha="${id}" aria-pressed="${tema === id}">${rotulo}</button>`;
  return `<div class="perfil-topo">${dados ? `<label class="av g eu" for="foto-perfil" aria-label="Trocar a foto do perfil">${miolPerfil(nome)}</label>
    <input type="file" id="foto-perfil" accept="image/*" hidden>
    <div class="foto-acoes"><label class="lk" for="foto-perfil">${fotoPerfil() ? 'Trocar foto' : 'Adicionar foto'}</label>
    ${fotoPerfil() ? '<button type="button" class="lk" id="foto-remover">Remover foto</button>' : ''}</div>` : `<span class="av g eu">${miolPerfil(nome)}</span>`}
    <h2>${esc(nome || 'Você')}</h2><span class="estado sem">${esc(location.host || '')}</span></div>
  <section class="card fixo"><h2>Aparência</h2>
    <div class="seg" role="group" aria-label="Aparência do app">${opTema('escuro', 'Escuro')}${opTema('claro', 'Claro')}${opTema('auto', 'Automático')}</div>
    <p class="small">Vale para este aparelho. Automático acompanha o modo claro ou escuro do iPhone.</p>
    <label style="display:flex;gap:10px;align-items:center;min-height:44px"><input type="checkbox" id="ocultar-parcelas-futuras" style="width:auto" ${dados?.config?.ocultarParcelasFuturas ? 'checked' : ''}> Ocultar parcelas futuras estimadas</label>
    <p class="small">Tira de Cartões o total somado das parcelas que ainda vão vencer. O gráfico das próximas faturas, mês a mês, continua.</p></section>
  <div class="card"><h2>Seus dados</h2>
    <div class="linha"><span class="rot">Movimentações</span><span>${movs().length}</span></div>
    <div class="linha"><span class="rot">Período</span><span>${meses.length ? rotuloMes(meses[0]) + ' a ' + rotuloMes(meses[meses.length-1]) : 'sem dados'}</span></div>
    <div class="linha"><span class="rot">Contas e cartões</span><span>${contas().length}</span></div>
    <div class="linha"><span class="rot">Categorias</span><span>${categorias().length}</span></div>
    <p class="small">Os dados ficam guardados neste aparelho, no armazenamento do app.
    Faça backup de tempos em tempos, porque apagar o app ou limpar os dados
    do Safari apaga o que está aqui.</p>
    <label class="btn sec" for="arquivo">Importar ou atualizar histórico</label>
    <input type="file" id="arquivo" accept="application/json,.json" hidden>
    <button class="btn sec" id="backup">Exportar backup (JSON)</button>
    <p class="small" id="msg-import"></p>
  </div>
  <div class="card"><h2>Instalar no iPhone</h2>
    <p class="small">Abra o endereço do app no Safari, toque em Compartilhar e depois em
    <strong>Adicionar à Tela de Início</strong>. Ele passa a abrir como app, em tela cheia,
    e continua funcionando sem internet com os dados já importados.</p>
  </div>
  <div class="card"><h2>Sincronização com os bancos</h2>
    <p class="small" id="sync-status">Conferindo a sincronização...</p>
    <button class="btn" id="sync-agora">Atualizar pelos bancos agora</button>
    <button class="btn sec" id="sync-conectar">Conectar Meu Pluggy</button>
    <p class="small">A conexão é pelo conector <strong>MeuPluggy</strong>, que traz as contas
    que você já autorizou no Meu Pluggy, sem custo de plano comercial.
    Repita a conexão para cada conta vinculada.
    O app também atualiza sozinho ao abrir, se a última sincronização tiver mais de 12 horas.</p>
    <label>Ou informe o ID de uma conexão já criada no Dashboard do Pluggy</label>
    <input id="sync-item" placeholder="itemId">
    <button class="btn sec" id="sync-item-salvar">Vincular esta conexão</button>
    <p class="small" id="sync-msg"></p>
  </div>
  ${htmlAutomacoesAjustes()}
  <div class="card"><h2>Atualização do app</h2>
    <p class="small" id="atualizacao-versoes">Versão: ${VERSAO_APP}.</p>
    ${dados?.automacoes?.ultimoErroAtualizacao ? `<p class="small" id="erro-atualizacao">A última atualização automática não foi. Motivo: ${esc(dados.automacoes.ultimoErroAtualizacao)}</p>` : ''}
    <p class="small" id="atualizacao-status">Conferindo se tem versão nova...</p>
    <button class="btn" id="atualizar-app" hidden>Atualizar agora</button>
    <button class="btn sec" id="tela-fixar" hidden>Travar a tela nesta versão</button>
    <p class="small">A tela do app vem direto da versão oficial e chega sozinha ao fechar e reabrir,
    sem token. Só quando uma versão mexe no servidor da sua cópia é preciso publicar:
    com o token ativado, o app faz isso sozinho ao abrir; sem ele, pelo instalador.
    Dados, conexões, variáveis e senhas ficam como estão. Se a tela nova der problema,
    trave ou volte a anterior aqui ou nas Automações.</p>
  </div>`;
}


