/* ---------- cupom: separa itens e valores do texto de um cupom ----------
   Sem câmera própria e sem serviço de fora: trabalha sobre o texto que a
   pessoa cola ou que o iPhone escreve no campo com "Escanear Texto". O que
   não entender fica de fora; a lista é conferida e corrigida antes de usar. */
const CUPOM_UNIDADES = 'un|und|unid|uni|kg|kgs|g|gr|l|lt|ml|pc|pcs|pct|cx|fd|dz|m|mt|par|bd|fr|sc|gf|rl|tb|vd|bj|cj|emb|pt';
const CUPOM_QTD = new RegExp('(\\d+(?:[.,]\\d{1,3})?)\\s*(?:' + CUPOM_UNIDADES +
  ')?\\.?\\s*[xX×*]\\s*(?:R\\$\\s*)?(\\d+[.,]\\d{2,3})(?!\\d)', 'i');
const CUPOM_MAX_ITENS = 200;
const cupomSemAcento = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const cupomTemNome = s => /[A-Za-zÀ-ÿ]{2,}/.test(s);
const cupomNumero = t => {
  const s = String(t).trim();
  return (s.includes(',') ? parseFloat(s.replace(/\./g, '').replace(',', '.')) : parseFloat(s)) || 0;
};
// Valores em dinheiro (duas casas) de uma linha, com a posição de cada um.
// "1,032" de peso e "1,50L" de embalagem não são dinheiro.
function cupomValores(linha) {
  const achar = re => {
    const saida = [];
    let m;
    while ((m = re.exec(linha))) {
      if (/[\d.,]/.test(linha[m.index - 1] || '')) continue;
      saida.push({ v: cupomNumero(m[0]), i: m.index, f: m.index + m[0].length });
    }
    return saida;
  };
  const virgula = achar(/(?:\d{1,3}(?:\.\d{3})+|\d+),\d{2}(?![\d,A-Za-z]|\s?%)/g);
  // A leitura por câmera às vezes troca a vírgula por ponto, até na mesma linha: 28,90 28.90
  const ponto = achar(/\d+\.\d{2}(?![\d.,A-Za-z]|\s?%)/g).filter(p => !virgula.some(v => p.i < v.f && v.i < p.f));
  return virgula.concat(ponto).sort((a, b) => a.i - b.i);
}
function cupomLimpar(linha) {
  return String(linha).replace(/[\t\u00a0]+/g, ' ').replace(/R\$\s?/gi, ' ').replace(/\bRS\s(?=\d)/g, ' ')
    .replace(/(\d)(?:\s+[^\d\s]{1,2})+\s*$/, '$1')   // borda do papel lida como letra depois do valor: "11,99 É"
    .replace(/(\d)\s?,\s?(\d{2})\s*$/, '$1,$2').replace(/ {2,}/g, ' ').trim();
}
function cupomNome(texto) {
  const s = String(texto).replace(/\s+/g, ' ')
    // "ARROZ 5KG — 1 UN —=" ou "SPRAY 50ML | UN 1729)": a quantidade e o lixo depois dela não são nome.
    .replace(/\s[^A-Za-zÀ-ÿ0-9\s]*\s?(?:\d{1,2}|[|!Il])\s?(?:un|und|unid|uni|um|pc|pcs|pct|cx)\b(?![^]*[A-Za-zÀ-ÿ]{3})[^]*$/i, '')
    .replace(/^[^A-Za-zÀ-ÿ0-9]+|[\s\-–—=_.:#*|\])}]+$/g, '').slice(0, 60);
  return s ? s.charAt(0).toUpperCase() + s.slice(1).toLowerCase() : '';
}
// Tira do começo o número de ordem e o código de barras; devolve também o
// número solto que sobra na frente ("2 CHOPP", "3 x REFRI"), que pode ser a quantidade.
const CUPOM_CONTAGEM = /^(un|und|unid|uni|pc|pcs|pct|cx)$/i;
function cupomDescricao(bruto) {
  // Sujeira que a câmera põe na frente ("É 004 999 BUFFET"): símbolos e um pedaço de até 2 letras antes de um número.
  let s = String(bruto).trim().replace(/^[^A-Za-zÀ-ÿ0-9]+/, '')
    .replace(/^(?:[A-Za-zÀ-ÿ]{1,2}|\S{0,2}[^A-Za-zÀ-ÿ0-9\s]\S{0,2})\s+(?=\d)/, '')
    .replace(/^\d{1,4}\s+(?=\d{4,14}\s)/, '').replace(/^\d{4,14}\s+/, '').replace(/^0\d{1,2}\s+/, '');
  // "ARROZ 5KG 1 UN 28,90 28,90": a quantidade vem solta depois do nome.
  const fimQtd = t => t.match(new RegExp('\\s(\\d+(?:[.,]\\d{1,3})?)\\s?[:.]?\\s?(' + CUPOM_UNIDADES + ')\\.?(?:\\s+(?=\\S*[^A-Za-z0-9\\s])[^\\d\\s]{1,6})?[\\s:.|]*$', 'i'));
  // NFC-e: "001 999 BUFFET 1 Un". Com a quantidade no fim, o número da frente é o código do produto.
  if (fimQtd(s)) s = s.replace(/^\d{1,6}(?:[.,]\d{1,2})?\s+(?=\D)/, '');
  let lider = null, comX = false, qtdFim = null, contagem = false;
  const m = s.match(/^(\d{1,3})\s*([xX×*])?\s+(?=\D)/);
  if (m) { lider = +m[1]; comX = Boolean(m[2]); s = s.slice(m[0].length); }
  const f = fimQtd(s);
  // Só vale se fechar com os valores; "LEITE 1L" e "CAFE 500G" são o tamanho da embalagem.
  let semQtd = s;
  if (f && cupomTemNome(s.slice(0, f.index))) { qtdFim = cupomNumero(f[1]); semQtd = s.slice(0, f.index); contagem = CUPOM_CONTAGEM.test(f[2]); }
  return { texto: s, lider, comX, qtdFim, semQtd, contagem };
}
// Rótulos de fechamento e de pagamento: a linha espera um valor, mas não é item.
const CUPOM_FECHO = /^(sub\s*-?\s*total|(valor\s+|vlr?\.?\s*)?total|(valor\s+|total\s+|vlr?\.?\s+)?a\s+pagar|descontos?|acrescimo|servico|serv\b|taxa\b|gorjeta|couvert|frete|entrega|forma|pagamento|cartao|credito|debito|dinheiro|pix|troco|vale\b|voucher|ticket)/;
// A câmera às vezes lê o cupom em colunas: os nomes num bloco e os valores em
// outro, mais abaixo. Devolve as linhas com cada valor de volta ao lado do seu
// nome (o último valor com a última linha de texto), ou null se não for o caso.
function cupomJuntarColunas(linhas) {
  const soValor = l => /^[-+]?\s?(?:\d{1,3}(?:\.\d{3})+|\d+)[.,]\d{2}$/.test(l);
  const norm = l => cupomSemAcento(l.toLowerCase()).replace(/^[^a-z0-9]+/, '');
  const saida = [...linhas];
  let mudou = false;
  for (let fim = saida.length - 1; fim >= 2; fim--) {
    if (!soValor(saida[fim])) continue;
    let ini = fim;
    while (ini > 0 && soValor(saida[ini - 1])) ini--;
    const k = fim - ini + 1;
    if (k >= 2) {
      // Linhas de texto logo acima do bloco de valores. Depois do último total
      // ou pagamento vem só o rodapé ("obrigado pela preferência"), que não tem valor.
      let topo = ini;
      while (topo > 0 && !soValor(saida[topo - 1])) topo--;
      let vagas = [];
      for (let j = topo; j < ini; j++) {
        const n = norm(saida[j]);
        if (cupomTemNome(saida[j]) && !/\b(cnpj|cpf|cep|danfe|chave de acesso|protocolo|consumidor|www|http)\b/.test(n) &&
            !/^(qtde?\.?|quantidade)\s*(total\s*)?(de\s*)?ite(ns|m)\b|^total\s*(de\s*)?itens\b/.test(n)) vagas.push(j);
      }
      let ultimoFecho = -1;
      vagas.forEach((j, x) => { if (CUPOM_FECHO.test(norm(saida[j]))) ultimoFecho = x; });
      if (ultimoFecho >= 0) vagas = vagas.slice(0, ultimoFecho + 1);
      if (vagas.length >= k) {
        vagas.slice(vagas.length - k).forEach((j, x) => { saida[j] += ' ' + saida[ini + x]; });
        saida.splice(ini, k);
        mudou = true;
      }
    }
    fim = ini;
  }
  return mudou ? saida : null;
}
function lerCupom(texto) {
  const linhas = String(texto || '').slice(0, 20000).split(/\r?\n/).map(cupomLimpar)
    .filter(l => l && !/^rs$/i.test(l));
  const direto = cupomSeparar(linhas);
  if (direto.itens.length && direto.totalLido && !direto.conferir) return direto;
  // Não fechou lendo linha a linha: tenta como texto lido em colunas. Só vale se fechar com o total.
  const juntas = cupomJuntarColunas(linhas);
  const outra = juntas ? cupomSeparar(juntas) : null;
  return outra && outra.itens.length && outra.totalLido && !outra.conferir ? outra : direto;
}
function cupomSeparar(linhas) {
  const tot = { aPagar: null, total: null, subtotal: null, desconto: 0, acrescimo: 0 };
  let regs = [], zona = true, loja = '', espera = '';
  for (const linha of linhas) {
    // Sem acento e sem a sujeira que a leitura por câmera põe na frente (aspas, traço, barra).
    const n = cupomSemAcento(linha.toLowerCase()).replace(/^[^a-z0-9]+/, '')
      // "Ao Valor total", "ma Valor a pagar": um ou dois pedaços curtos de borda antes do rótulo.
      .replace(/^(?:\S{1,2}\s+){1,2}(?=(?:valor|vlr?|total|sub\s*-?\s*total|qtde?|quantidade|descontos?|forma|pagamento)\b)/, '');
    const vals = cupomValores(linha);
    const ultimo = vals.length ? vals[vals.length - 1].v : null;
    // "TOTAL" numa linha e o valor na de baixo.
    if (espera) {
      const campo = espera;
      espera = '';
      if (ultimo != null && !cupomTemNome(linha.replace(/[xX]/g, ''))) { tot[campo] = ultimo; continue; }
    }
    const cabecalho = !vals.length && (n.match(/\b(codigo|cod|descricao|descr|desc|qtde?|quant|un|unid|vl|vlr|valor|unit|unitario|total|item|st)\b/g) || []).length >= 3;
    if (!loja && !vals.length && !cabecalho && cupomTemNome(linha) &&
        !/\b(cnpj|cpf|ie|cep|danfe|nfc-?e|cupom|documento|extrato|www|http)\b/.test(n)) loja = cupomNome(linha.replace(/^(?:\S{1,2}\s+)+/, '')).slice(0, 40);
    // Linhas de fechamento: depois da primeira, acabaram os itens.
    const fecha = /^(valor\s+|total\s+|vlr?\.?\s+)?(total\s+)?a\s+pagar\b/.test(n) ? 'aPagar'
      : /^sub\s*-?\s*total\b/.test(n) ? 'subtotal'
      : /^(qtde?\.?|quantidade)\s*(total\s*)?(de\s*)?ite(ns|m)\b|^total\s*(de\s*)?itens\b/.test(n) ? 'conta'
      : /^(valor\s+|vlr?\.?\s*)?total\b/.test(n) && !/tribut|imposto|aprox|desconto/.test(n) ? 'total' : '';
    if (fecha === 'conta') { zona = false; continue; }
    if (fecha && ultimo != null) { tot[fecha] = ultimo; zona = false; continue; }
    // Só a palavra, sem nome de produto junto: o valor está na linha seguinte.
    if (fecha && n.replace(/[^a-z]/g, '').length <= 16) { espera = fecha; zona = false; continue; }
    // Forma de pagamento e tributos: os itens já acabaram, mesmo sem linha de total.
    if (/^(forma|pagamento|cartao|credito|debito|dinheiro|pix|troco|vale\b|voucher|ticket)/.test(n)) { zona = false; continue; }
    if (/tribut|ibpt|lei federal|[ie]mpost|mpost[ao]s\b|\baprox/.test(n)) continue;
    // "Descanto", "Desc0nto": a câmera erra uma letra do rótulo. Na lista de itens, a linha pode vir até sem valor.
    if (/\bde[s5]c[ao0]nt[o0]s?\b/.test(n) && (ultimo != null || zona)) {
      if (zona) regs.push({ t: 'desconto', vals: vals.map(v => Math.abs(v.v)) }); else tot.desconto += Math.abs(ultimo);
      continue;
    }
    if (!zona) {
      if (ultimo != null && !/tribut|aprox/.test(n) &&
          /^(acrescimo|servico|serv\b|taxa\b|gorjeta|couvert|frete|entrega)|\b10\s?%/.test(n)) tot.acrescimo += ultimo;
      continue;
    }
    // Cabeçalho da tabela: o que veio antes (nome e endereço da loja) não é item.
    if (cabecalho) {
      regs = []; continue;
    }
    if (/\b(cnpj|cpf|cep|danfe|chave de acesso|protocolo|consumidor|troco)\b/.test(n)) continue;
    const q = linha.match(CUPOM_QTD);
    const qFim = q ? q.index + q[0].length : -1;
    const corte = Math.min(q ? q.index : linha.length, vals.length ? vals[0].i : linha.length);
    let d = cupomDescricao(linha.slice(0, corte));
    // "2 x 4,99 LEITE INTEGRAL 9,98": o nome vem entre a quantidade e o total.
    if (!cupomTemNome(d.texto) && q && vals.length && vals[vals.length - 1].i > qFim) {
      const meio = cupomDescricao(linha.slice(qFim, vals[vals.length - 1].i));
      if (cupomTemNome(meio.texto) && meio.texto.replace(/[^A-Za-zÀ-ÿ]/g, '').length > 3) d = { ...meio, lider: null, qtdFim: null };
    }
    if (!cupomTemNome(d.texto) && vals.length) {
      const depois = cupomDescricao(linha.slice(vals[vals.length - 1].f));
      if (cupomTemNome(depois.texto) && depois.texto.replace(/[^A-Za-zÀ-ÿ]/g, '').length > 3) d = depois;
    }
    const qtd = q ? cupomNumero(q[1]) : null, unit = q ? cupomNumero(q[2]) : null;
    const aposQtd = vals.filter(v => v.i >= qFim);
    let valor = q ? (aposQtd.length ? aposQtd[aposQtd.length - 1].v : null) : ultimo;
    const semTotal = q != null && valor == null;
    if (semTotal) valor = Math.round(qtd * unit * 100) / 100;
    if (cupomTemNome(d.texto)) {
      if (valor == null) { regs.push({ t: 'desc', d }); continue; }
      regs.push({ t: 'item', d, qtd, unit, valor, vals: vals.map(v => v.v) });
    } else if (valor != null) regs.push({ t: 'vals', qtd, unit, valor, semTotal, vals: vals.map(v => v.v) });
  }
  // Junta descrição e valores que vieram em linhas separadas.
  const itens = [];
  let pend = [];
  const montarItem = (d, r) => ({ d, qtd: r.qtd, unit: r.unit, valor: r.valor, vals: r.vals || [],
    // Outros valores da mesma linha: se a câmera errou um dígito no total do item, o unitário pode ser o certo.
    alts: r.qtd == null ? [...new Set((r.vals || []).filter(v => v > 0 && Math.abs(v - r.valor) > 0.005))] : [] });
  for (let i = 0; i < regs.length; i++) {
    const r = regs[i];
    if (r.t === 'item') { itens.push(montarItem(r.d, r)); pend = []; continue; }
    if (r.t === 'desc') { pend.push(r.d); continue; }
    if (r.t === 'desconto') {
      // "Desconto: 40% 5,50 7,99": desconto e valor final. Com um valor só, pode ser um ou outro: o total decide.
      // Os valores do desconto vieram na linha de baixo.
      if (!r.vals.length && regs[i + 1] && regs[i + 1].t === 'vals' && regs[i + 1].qtd == null) { r.vals = regs[i + 1].vals.map(Math.abs); i++; }
      // O item acima veio sem valor ("XAROPE 1 UN" e o preço só na linha do desconto): o valor final é o do desconto.
      if (pend.length && r.vals.length) {
        const liq = r.vals[r.vals.length - 1], dsc = r.vals.length >= 2 ? r.vals[r.vals.length - 2] : null;
        const novo = montarItem(pend[pend.length - 1], { qtd: null, unit: null, valor: liq, vals: [] });
        if (dsc != null) novo.base = Math.round((liq + dsc) * 100) / 100; else novo.descLinha = true;
        itens.push(novo); pend = [];
        continue;
      }
      const u = itens[itens.length - 1];
      if (u && !r.vals.length) { u.descAberto = true; continue; }
      if (u) {
        const base = u.valor, a2 = x => Math.round(x * 100) / 100, cand = [];
        const liq = r.vals[r.vals.length - 1], dsc = r.vals.length >= 2 ? r.vals[r.vals.length - 2] : null;
        if (dsc != null && Math.abs(base - dsc - liq) < 0.03) cand.push(liq);
        else if (dsc != null) { if (liq < base) cand.push(liq); if (dsc < base) cand.push(a2(base - dsc)); }
        else { if (liq < base) cand.push(a2(base - liq), liq); }
        if (cand.length) { u.base = base; u.valor = cand[0]; u.alts = (u.alts || []).concat(cand.slice(1)); }
      }
      continue;
    }
    // Sequência de linhas só com valores. "1 UN x 28,90" seguida de "28,90" é a mesma peça.
    const grupo = [];
    while (regs[i] && regs[i].t === 'vals') {
      const a = grupo[grupo.length - 1], b = regs[i];
      if (a && a.semTotal && b.qtd == null && Math.abs(a.valor - b.valor) <= 0.02 + a.valor * 0.01) {
        a.valor = b.valor; a.semTotal = false;
      } else grupo.push({ ...b });
      i++;
    }
    i--;
    // Descrições em bloco e valores em bloco casam na ordem; senão, vale a descrição mais próxima.
    const descs = grupo.length >= 2 && pend.length >= grupo.length ? pend.slice(pend.length - grupo.length)
      : [pend[pend.length - 1]];
    grupo.forEach((g, j) => itens.push(montarItem(descs[j] || { texto: '', lider: null, comX: false, qtdFim: null, semQtd: '' }, g)));
    pend = [];
  }
  // Linha de desconto sem valor num item só, e o cupom informa o desconto total: é desse item.
  const abertos = itens.filter(it => it.descAberto && it.base == null);
  if (abertos.length === 1 && tot.desconto > 0 && tot.desconto < abertos[0].valor && !itens.some(it => it.base != null)) {
    abertos[0].base = abertos[0].valor;
    abertos[0].valor = Math.round((abertos[0].valor - tot.desconto) * 100) / 100;
  }
  // Não fechou com o total lido: tenta os outros valores lidos nas mesmas linhas. Só troca se fechar exato.
  const alvoBruto = tot.aPagar != null ? tot.aPagar : tot.total;
  if (alvoBruto != null && itens.some(it => it.alts && it.alts.length)) {
    const a2 = x => Math.round(x * 100) / 100;
    const descItens = lista => lista.reduce((s, it) => s + (it.base != null ? it.base - it.valor : 0), 0);
    const fecha = lista => {
      const soma = lista.reduce((s, it) => s + it.valor, 0), resto = Math.max(0, tot.desconto - descItens(lista));
      return Math.abs(a2(soma - resto + tot.acrescimo) - alvoBruto) <= 0.05 || (tot.aPagar == null && tot.desconto > 0 && Math.abs(soma - tot.total) <= 0.05);
    };
    if (!fecha(itens)) {
      const duvidosos = itens.filter(it => it.alts && it.alts.length).slice(0, 10);
      let melhor = null, tentativas = 0;
      const andar = (k, trocas) => {
        if (tentativas++ > 6000 || (melhor && trocas >= melhor.trocas)) return;
        if (k === duvidosos.length) { if (trocas && fecha(itens)) melhor = { trocas, valores: duvidosos.map(it => it.valor) }; return; }
        const it = duvidosos[k], original = it.valor;
        andar(k + 1, trocas);
        for (const v of it.alts) { it.valor = v; andar(k + 1, trocas + 1); }
        it.valor = original;
      };
      andar(0, 0);
      if (melhor) duvidosos.forEach((it, j) => { it.valor = melhor.valores[j]; });
    }
  }
  // Número solto na frente: 1, 2, 3 seguidos é a ordem do item; fora isso é quantidade.
  const lideres = itens.map(it => it.d.lider);
  const ordem = itens.length >= 3 && lideres.every((n, j) => n === j + 1);
  const saida = [];
  for (const it of itens) {
    let { qtd, unit } = it;
    const a = it.vals.length >= 2 ? it.vals[it.vals.length - 2] : null;
    let texto = it.d.texto;
    if (qtd == null && it.d.qtdFim > 0 && a != null && Math.abs(it.d.qtdFim * a - it.valor) < 0.03) {
      qtd = it.d.qtdFim; unit = a; texto = it.d.semQtd;
    }
    if (qtd == null && it.d.contagem && Number.isInteger(it.d.qtdFim) && it.d.qtdFim >= 1 && it.d.qtdFim <= 99) {
      qtd = it.d.qtdFim; unit = Math.round(it.valor / qtd * 100) / 100; texto = it.d.semQtd;
    }
    if (qtd == null && it.d.lider != null && it.d.lider > 0 && (it.d.comX || !ordem)) {
      qtd = it.d.lider;
      unit = a != null && Math.abs(a * qtd - it.valor) < 0.03 ? a : Math.round(it.valor / qtd * 100) / 100;
    }
    // "DETERGENTE 2,49 4,98": unitário e total, quantidade inteira.
    if (qtd == null && a > 0 && it.valor / a >= 1.99 && Math.abs(Math.round(it.valor / a) * a - it.valor) < 0.03) {
      qtd = Math.round(it.valor / a); unit = a;
    }
    const nome = cupomNome(texto) || 'Item sem nome';
    if (!(it.valor > 0)) continue;
    saida.push({ nome, qtd: qtd || 1, unit: unit || it.valor, valor: Math.round(it.valor * 100) / 100 });
    if (saida.length >= CUPOM_MAX_ITENS) break;
  }
  // Última linha sem nome de produto e igual à soma das outras: é o total, com o rótulo perdido.
  const fim = saida[saida.length - 1];
  if (tot.aPagar == null && tot.total == null && tot.subtotal == null && saida.length >= 3 &&
      (fim.nome === 'Item sem nome' || /\b(total|pago|pagar|soma|valor|vlr?)\b/.test(cupomSemAcento(fim.nome.toLowerCase()))) &&
      Math.abs(saida.slice(0, -1).reduce((s, it) => s + it.valor, 0) - fim.valor) < 0.05) {
    tot.total = fim.valor;
    saida.pop();
  }
  const soma = Math.round(saida.reduce((s, it) => s + it.valor, 0) * 100) / 100;
  const jaNoItem = itens.reduce((s, it) => s + (it.base != null ? it.base - it.valor : 0), 0);
  // Item cujo preço veio só da linha de desconto já está líquido: o desconto do rodapé é o dele.
  const jaLiquido = itens.some(it => it.descLinha) && tot.aPagar != null && Math.abs(soma + tot.acrescimo - tot.aPagar) <= 0.05;
  const esperado = Math.round((soma - (jaLiquido ? 0 : Math.max(0, tot.desconto - jaNoItem)) + tot.acrescimo) * 100) / 100;
  let total = tot.aPagar != null ? tot.aPagar : tot.total;
  // "Valor total" bruto seguido de desconto, sem linha de "a pagar": o pago é o líquido.
  if (tot.aPagar == null && tot.total != null && tot.desconto > 0 && Math.abs(tot.total - soma) < 0.05)
    total = Math.round((tot.total - tot.desconto) * 100) / 100;
  const totalLido = total != null;
  if (total == null) total = tot.subtotal != null
    ? Math.round((tot.subtotal - tot.desconto + tot.acrescimo) * 100) / 100 : esperado;
  return { loja, itens: saida, soma, total, totalLido, desconto: tot.desconto, acrescimo: tot.acrescimo,
    exato: saida.length > 0 && totalLido && Math.abs(total - esperado) < 0.015,
    diferenca: Math.round((total - soma) * 100) / 100, conferir: saida.length > 0 && Math.abs(total - esperado) > 0.05 };
}

// Parte de cada um. O que foi marcado "meio a meio" divide por dois; a
// diferença entre a soma dos itens e o total pago (desconto, serviço) entra
// na proporção do que cada um consumiu. As duas partes somam o total.
function repartirCupom(itens, total) {
  let eu = 0, outro = 0;
  for (const it of itens || []) {
    const v = +it.valor || 0;
    if (it.quem === 'eu') eu += v;
    else if (it.quem === 'outro') outro += v;
    else { eu += v / 2; outro += v / 2; }
  }
  const soma = eu + outro;
  const pago = total > 0 ? total : soma;
  const parteOutro = soma > 0 ? Math.round(pago * outro / soma * 100) / 100 : 0;
  return { soma: Math.round(soma * 100) / 100, total: Math.round(pago * 100) / 100,
    outro: parteOutro, minha: Math.round((pago - parteOutro) * 100) / 100 };
}

// O detalhe que acompanha o gasto: no máximo 40 linhas. Passando disso,
// ficam os 37 itens de maior valor e o resto somado por dono.
function cupomParaEnvio(itens) {
  const limpos = (itens || []).filter(it => it.valor > 0).map(it => ({ n: String(it.nome || 'Item').slice(0, 40),
    v: Math.round(it.valor * 100) / 100, q: it.quem === 'eu' || it.quem === 'outro' ? it.quem : 'meio' }));
  if (limpos.length <= 40) return limpos;
  const maiores = new Set([...limpos].sort((a, b) => b.v - a.v).slice(0, 37));
  const resto = limpos.filter(x => !maiores.has(x));
  return limpos.filter(x => maiores.has(x)).concat(['eu', 'meio', 'outro'].map(q => {
    const g = resto.filter(x => x.q === q);
    return g.length ? { n: 'Outros ' + g.length + (g.length === 1 ? ' item' : ' itens'),
      v: Math.round(g.reduce((t, x) => t + x.v, 0) * 100) / 100, q } : null;
  }).filter(Boolean));
}

/* ---------- leitor de cupom: tela ----------
   c é o estado guardado com a escolha da divisão (texto, itens marcados e
   total), para reabrir e corrigir sem ler tudo de novo. Com nomeOutro, cada
   item é marcado como meu, da outra pessoa ou meio a meio; sem ele (grupo
   ou ninguém escolhido), o leitor só entrega o total e a descrição. */
// Foto do cupom: o texto é reconhecido no próprio aparelho (Tesseract), a
// imagem não sai dele. O leitor só é baixado no primeiro uso.
const OCR_CDN = 'https://cdn.jsdelivr.net/npm/';
function carregarOcr() {
  if (window.Tesseract) return Promise.resolve();
  return new Promise((ok, falha) => {
    const s = document.createElement('script');
    s.src = OCR_CDN + 'tesseract.js@6.0.1/dist/tesseract.min.js';
    s.crossOrigin = 'anonymous';
    s.onload = () => ok();
    s.onerror = () => { s.remove(); falha(new Error('sem leitor')); };
    document.head.appendChild(s);
  });
}
// Iguala a luz da foto: cada ponto é comparado com a média da vizinhança, o
// que tira sombra, reflexo e o fundo colorido. Com binario, vira preto e branco puro.
function cupomPrepararFoto(tela, binario) {
  const w = tela.width, h = tela.height, ctx = tela.getContext('2d');
  const d = ctx.getImageData(0, 0, w, h), p = d.data;
  const g = new Uint8Array(w * h), soma = new Uint32Array((w + 1) * (h + 1));
  for (let i = 0; i < w * h; i++) g[i] = (p[i * 4] * 77 + p[i * 4 + 1] * 150 + p[i * 4 + 2] * 29) >> 8;
  for (let y = 0; y < h; y++) {
    let linha = 0;
    for (let x = 0; x < w; x++) { linha += g[y * w + x]; soma[(y + 1) * (w + 1) + x + 1] = soma[y * (w + 1) + x + 1] + linha; }
  }
  const r = Math.max(8, Math.round(w / 24));
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
      const media = (soma[y1 * (w + 1) + x1] - soma[y0 * (w + 1) + x1] - soma[y1 * (w + 1) + x0] + soma[y0 * (w + 1) + x0]) / ((x1 - x0) * (y1 - y0)) || 1;
      const v = binario ? (g[y * w + x] < media * 0.85 ? 0 : 255) : Math.min(255, g[y * w + x] / media * 200);
      const i = (y * w + x) * 4;
      p[i] = p[i + 1] = p[i + 2] = v;
    }
  }
  ctx.putImageData(d, 0, 0);
}
// Nenhuma leitura fechou sozinha: os itens de uma podem fechar com o total lido em outra
// (a câmera errou um dígito do total numa e um item na outra). Devolve o texto já com o total certo, ou null.
function cupomCruzarLeituras(lidas) {
  const vezes = new Map();
  for (const l of lidas) if (l.r.totalLido && l.r.total > 0) vezes.set(l.r.total, (vezes.get(l.r.total) || 0) + 1);
  const totais = [...vezes.keys()].sort((a, b) => vezes.get(b) - vezes.get(a));
  for (const t of totais) for (const l of lidas) {
    if (l.r.totalLido && l.r.total === t) continue;
    const texto = l.texto.replace(/\s+$/, '') + '\nValor a pagar ' + t.toFixed(2).replace('.', ',');
    const r = lerCupom(texto);
    if (r.itens.length >= 2 && r.exato) return texto;
  }
  return null;
}
// Com cupom: true, lê de até três jeitos e fica com a leitura em que os itens fecham com o total.
async function textoDaFoto(arquivo, andamento, opcoes = {}) {
  await carregarOcr();
  const url = URL.createObjectURL(arquivo);
  const img = new Image();
  try { img.src = url; await img.decode(); } finally { URL.revokeObjectURL(url); }
  const jeitos = [{ lado: 3000, preparo: 'luz', modo: '6' }, { lado: 3000, preparo: 'pb', modo: '6' }, { lado: 2200, preparo: '', modo: '4' }]
    .slice(0, opcoes.cupom ? 3 : 1);
  const leitor = await window.Tesseract.createWorker('por', 1, {
    workerPath: OCR_CDN + 'tesseract.js@6.0.1/dist/worker.min.js',
    corePath: OCR_CDN + 'tesseract.js-core@6.0.0',
    langPath: OCR_CDN + '@tesseract.js-data/por@1.0.0/4.0.0_best_int',
    logger: m => { if (m.status === 'recognizing text') andamento(Math.round((feitos + m.progress) / jeitos.length * 100)); }
  });
  let feitos = 0, melhor = null;
  const lidas = [];
  try {
    for (const jeito of jeitos) {
      const tela = document.createElement('canvas');
      const escala = Math.min(jeito.preparo ? 2 : 1, jeito.lado / Math.max(img.naturalWidth, img.naturalHeight));
      tela.width = Math.round(img.naturalWidth * escala);
      tela.height = Math.round(img.naturalHeight * escala);
      const ctx = tela.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, tela.width, tela.height);
      if (jeito.preparo) cupomPrepararFoto(tela, jeito.preparo === 'pb');
      await leitor.setParameters({ tessedit_pageseg_mode: jeito.modo, preserve_interword_spaces: '1' });
      const texto = (await leitor.recognize(tela)).data.text;
      feitos++;
      if (!opcoes.cupom) return texto;
      const r = lerCupom(texto);
      lidas.push({ texto, r });
      // Nota: fechou com o total > leu o total > mais itens.
      const nota = (r.itens.length && r.totalLido && !r.conferir ? 1e6 : 0) + (r.totalLido ? 1e3 : 0) + r.itens.length -
        (r.totalLido && r.total > 0 ? Math.min(900, Math.abs(r.diferenca - r.acrescimo + r.desconto) / r.total * 900) : 0);
      if (!melhor || nota > melhor.nota) melhor = { texto, nota };
      if (nota >= 1e6 && r.exato) break;   // fechou por centavos de diferença: as outras leituras podem ter o total certo
    }
    return cupomCruzarLeituras(lidas) || (melhor ? melhor.texto : '');
  } finally { await leitor.terminate(); }
}
const cupomNovo = () => ({ texto: '', itens: [], total: 0, loja: '', semTotal: false, conferir: false });
const cupomCampo = v => v > 0 ? (Math.round(v * 100) / 100).toFixed(2).replace('.', ',') : '';
function abrirLeitorCupom(c, { nomeOutro, totalFixo }, aoUsar, aoLimpar) {
  const curto = nomeOutro ? String(nomeOutro).trim().split(/\s+/)[0].slice(0, 12) : '';
  let editando = -1, aviso = '';
  const seg = (quem, attr) => '<div class="seg" role="group"' + attr + '>' +
    [['eu', 'Eu'], ['meio', 'Meio a meio'], ['outro', curto]].map(([v, t]) =>
      '<button type="button" data-quem="' + v + '" aria-pressed="' + (quem === v) + '">' + esc(t) + '</button>').join('') + '</div>';

  const passoTexto = () => {
    const dlg = abrirDlg('<h3>Ler cupom</h3>' +
      '<p class="sub">Tire uma foto do cupom inteiro, reto e com boa luz, ou cole o texto dele.</p>' +
      '<label class="btn" for="cp-camera">Tirar foto</label>' +
      '<input type="file" id="cp-camera" accept="image/*" capture="environment" hidden>' +
      '<label class="btn sec" for="cp-galeria">Escolher foto</label>' +
      '<input type="file" id="cp-galeria" accept="image/*" hidden>' +
      '<textarea id="cp-texto" rows="7" aria-label="Texto do cupom" placeholder="Texto do cupom">' + esc(c.texto) + '</textarea>' +
      '<div class="chips"><button type="button" class="chip" id="cp-colar">Colar</button>' +
      '<button type="button" class="chip" id="cp-limpar">Limpar tudo</button></div>' +
      '<p class="small amb" id="cp-msg" role="status" aria-live="polite">' + esc(aviso) + '</p>' +
      '<button class="btn" id="cp-ler">Separar os itens</button>' +
      '<button class="btn sec" id="cp-manual">Digitar os itens</button>' +
      '<button class="btn sec" id="cp-fechar">Fechar</button>' +
      '<p class="small">A leitura é feita neste aparelho: a foto não é enviada. Na primeira vez, baixa o leitor (precisa de internet).</p>');
    const caixa = $('#cp-texto', dlg), msg = t => { aviso = t; $('#cp-msg', dlg).textContent = t; };
    let lendo = false;
    const lerFoto = async ev => {
      const arquivo = ev.target.files[0];
      ev.target.value = '';
      if (!arquivo || lendo) return;
      lendo = true;
      msg('Preparando o leitor...');
      try {
        const texto = await textoDaFoto(arquivo, p => msg('Lendo a foto... ' + p + '%'), { cupom: true });
        if (!caixa.isConnected) return;
        caixa.value = texto.trim();
        msg('');
        if (caixa.value) $('#cp-ler', dlg).click();
        else msg('Não achei texto nessa foto. Tente outra, mais de perto.');
      } catch { msg('Não consegui ler a foto. Confira a internet e tente de novo, ou cole o texto.'); }
      finally { lendo = false; }
    };
    $('#cp-camera', dlg).onchange = lerFoto;
    $('#cp-galeria', dlg).onchange = lerFoto;
    $('#cp-colar', dlg).onclick = async () => {
      try { caixa.value = await navigator.clipboard.readText(); msg(''); }
      catch { msg('Não consegui colar sozinho. Toque na caixa e escolha Colar.'); caixa.focus(); }
    };
    // Limpar tudo apaga o texto, os itens e o total guardados: ao voltar, o leitor abre vazio.
    $('#cp-limpar', dlg).onclick = () => { Object.assign(c, cupomNovo()); editando = -1; caixa.value = ''; msg(''); aoLimpar && aoLimpar(); };
    $('#cp-fechar', dlg).onclick = () => { c.texto = caixa.value; fecharDlg(); };
    $('#cp-manual', dlg).onclick = () => {
      c.texto = caixa.value; aviso = '';
      if (!c.itens.length) { c.itens.push({ nome: '', valor: 0, quem: 'meio' }); editando = 0; c.semTotal = c.conferir = false; }
      passoItens();
    };
    $('#cp-ler', dlg).onclick = () => {
      c.texto = caixa.value;
      const r = lerCupom(c.texto);
      if (!r.itens.length) return msg(c.texto.trim()
        ? 'Não achei itens com valor nesse texto. Confira se o cupom saiu inteiro ou toque em Digitar os itens.'
        : 'Cole ou escaneie o texto do cupom primeiro.');
      c.itens = r.itens.map(it => ({ nome: (it.qtd >= 2 && Number.isInteger(it.qtd) ? it.qtd + '× ' : '') + it.nome,
        valor: it.valor, quem: 'meio' }));
      c.total = r.total; c.loja = r.loja; aviso = ''; editando = -1;
      // O que a leitura não garantiu: sem linha de total, ou soma que não fecha com ele.
      c.semTotal = !r.totalLido; c.conferir = r.conferir;
      passoItens();
    };
  };

  const passoItens = () => {
    const linha = (it, i) => '<div class="cp-item" data-i="' + i + '">' + (editando === i
      ? '<div class="cp-edita"><input class="cp-e-nome" aria-label="Nome do item" placeholder="Item" value="' + esc(it.nome) + '">' +
        '<input class="cp-e-valor" inputmode="decimal" aria-label="Valor do item" placeholder="0,00" value="' + cupomCampo(it.valor) + '">' +
        '<div class="chips"><button type="button" class="chip" data-remover>Remover</button>' +
        '<button type="button" class="chip on" data-pronto>Pronto</button></div></div>'
      : '<button type="button" class="cp-nome" aria-label="Editar ' + esc(it.nome || 'item') + '"><span>' +
        esc(it.nome || 'Item') + '</span><strong>' + fmt(it.valor) + '</strong></button>') +
      (curto ? seg(it.quem, ' aria-label="De quem é ' + esc(it.nome || 'item') + '"') : '') + '</div>';
    const dlg = abrirDlg('<div class="ficha-topo"><div><h3>Itens do cupom</h3>' +
      '<div class="sub" id="cp-sub"></div></div></div>' +
      (curto && c.itens.length > 1 ? '<div class="cp-todos"><span class="small">Marcar todos</span>' +
        seg('', ' data-todos aria-label="Marcar todos os itens"') + '</div>' : '') +
      '<div id="cp-lista">' + c.itens.map(linha).join('') + '</div>' +
      '<button class="btn sec" id="cp-mais">Adicionar item</button>' +
      (totalFixo > 0 ? '<div class="linha"><span class="rot">Total do lançamento escolhido</span><strong>' + fmt(totalFixo) + '</strong></div>'
        : '<label for="cp-total">Total pago (R$)</label>' +
          '<input id="cp-total" inputmode="decimal" placeholder="0,00" value="' + cupomCampo(c.total) + '">') +
      '<p class="small" id="cp-dif" role="status" aria-live="polite"></p>' +
      (curto ? '<div class="cp-partes"><div><span class="small">Sua parte</span><strong id="cp-minha"></strong></div>' +
        '<div><span class="small">Parte de ' + esc(curto) + '</span><strong id="cp-outro"></strong></div></div>' : '') +
      '<button class="btn" id="cp-usar"></button>' +
      '<button class="btn sec" id="cp-voltar">Ler outro texto</button>' +
      '<button class="btn sec" id="cp-apagar">Apagar tudo e começar de novo</button>' +
      '<button class="btn sec" id="cp-fechar">Fechar</button>');
    const pago = () => totalFixo > 0 ? totalFixo : lerValor($('#cp-total', dlg).value);
    const contas = () => {
      const validos = c.itens.filter(it => it.valor > 0);
      const r = repartirCupom(validos, pago());
      const dif = Math.round((r.total - r.soma) * 100) / 100;
      $('#cp-sub', dlg).textContent = (c.loja ? c.loja + ' · ' : '') + validos.length +
        (validos.length === 1 ? ' item' : ' itens') + ' · soma ' + fmt(r.soma);
      const alvo = $('#cp-dif', dlg);
      const semTotal = c.semTotal && !(totalFixo > 0);
      const estranho = c.conferir || (r.soma > 0 && Math.abs(dif) > r.soma * 0.15);
      alvo.className = 'small' + (validos.length && (semTotal || (estranho && Math.abs(dif) >= 0.01)) ? ' amb' : '');
      alvo.textContent = !validos.length ? 'Nenhum item com valor ainda.'
        : semTotal ? 'Não achei o total pago no texto e usei a soma dos itens. Confira com o cupom se não faltou item.'
        : Math.abs(dif) < 0.01 ? ''
        : 'Os itens somam ' + fmt(r.soma) + ' e o total pago é ' + fmt(r.total) + '. ' + (estranho
          ? 'A leitura pode ter trocado ou pulado algum item: confira com o cupom.'
          : 'A diferença de ' + fmt(Math.abs(dif)) + (dif < 0 ? ' (desconto)' : ' (serviço ou taxa)') +
            (curto ? ' entra na proporção de cada um.' : ' já está no total.'));
      if (curto) { $('#cp-minha', dlg).textContent = fmt(r.minha); $('#cp-outro', dlg).textContent = fmt(r.outro); }
      const usar = $('#cp-usar', dlg);
      usar.textContent = curto ? 'Usar esta divisão' : 'Usar o total de ' + fmt(r.total);
      usar.disabled = !validos.length || !(r.total > 0);
      return r;
    };
    // Guarda o que está sendo digitado antes de redesenhar a lista.
    const guardar = () => {
      const caixa = editando >= 0 ? dlg.querySelector('.cp-item[data-i="' + editando + '"]') : null;
      const it = c.itens[editando];
      if (caixa && it && $('.cp-e-nome', caixa)) {
        it.nome = $('.cp-e-nome', caixa).value.trim().slice(0, 60);
        it.valor = Math.round(Math.abs(lerValor($('.cp-e-valor', caixa).value)) * 100) / 100;
      }
      if (!(totalFixo > 0)) c.total = lerValor($('#cp-total', dlg).value);
    };
    const redesenhar = () => { const topo = dlg.scrollTop; passoItens(); $('#dlg').scrollTop = topo; };
    $('#cp-lista', dlg).onclick = ev => {
      const caixa = ev.target.closest('.cp-item');
      if (!caixa) return;
      const i = +caixa.dataset.i, b = ev.target.closest('button');
      if (!b) return;
      if (b.dataset.quem) {
        c.itens[i].quem = b.dataset.quem;
        caixa.querySelectorAll('.seg button').forEach(x => x.setAttribute('aria-pressed', x === b));
        return void contas();
      }
      guardar();
      if (b.hasAttribute('data-remover')) { c.itens.splice(i, 1); editando = -1; c.conferir = false; }
      else if (b.hasAttribute('data-pronto')) { editando = -1; c.conferir = false; }
      else if (b.classList.contains('cp-nome')) editando = i;
      redesenhar();
    };
    $('#cp-lista', dlg).oninput = () => { guardar(); contas(); };
    dlg.querySelector('[data-todos]')?.addEventListener('click', ev => {
      const b = ev.target.closest('button');
      if (!b) return;
      guardar();
      for (const it of c.itens) it.quem = b.dataset.quem;
      redesenhar();
    });
    $('#cp-mais', dlg).onclick = () => {
      guardar(); c.itens.push({ nome: '', valor: 0, quem: 'meio' }); editando = c.itens.length - 1;
      redesenhar(); dlg.querySelector('.cp-e-nome')?.focus();
    };
    $('#cp-total', dlg)?.addEventListener('input', () => { c.semTotal = c.conferir = false; guardar(); contas(); });
    $('#cp-voltar', dlg).onclick = () => { guardar(); editando = -1; passoTexto(); };
    $('#cp-apagar', dlg).onclick = () => { Object.assign(c, cupomNovo()); editando = -1; aviso = ''; aoLimpar && aoLimpar(); passoTexto(); };
    $('#cp-fechar', dlg).onclick = () => { guardar(); fecharDlg(); };
    $('#cp-usar', dlg).onclick = () => {
      guardar();
      c.itens = c.itens.filter(it => it.valor > 0).map(it => ({ ...it, nome: it.nome || 'Item' }));
      const r = contas();
      c.total = r.total;
      fecharDlg();
      aoUsar({ total: r.total, loja: c.loja, porItem: Boolean(curto) });
    };
    contas();
  };
  c.itens.length ? passoItens() : passoTexto();
}
