import type { MotivoNeutro, Natureza } from '../db/tipos';
import { normalizar } from '../texto';

// Porte das regras gerais da versão genérica (src/50-bancos.js): autocat,
// casaPalavra, extrairParcela, raizDesc, parcelaAnterior, parcelaAntiga,
// ehParDebitoCredito, classificarAuto e classificar. Cada regra tem teste em
// testes/classificacao.test.ts. Nenhuma regra pessoal entra aqui.

export interface MovClassificavel {
  id: string;
  contaId: string;
  /** Verdadeiro quando a conta é cartão de crédito (vem do tipo da conta, não do nome). */
  ehCartao: boolean;
  descricao: string;
  /** Negativo é saída, positivo é entrada. */
  valor: number;
  /** Nome de quem está do outro lado, quando o banco informa. As regras da pessoa também olham aqui. */
  contraparte?: string | null;
  data: string;
  /** Categoria informada pela fonte, quando existe (na Pluggy, só no plano Pro). */
  categoriaFonte?: string | null;
  /** operationType da Pluggy (PORTABILIDADE_SALARIO, PAGAMENTO_FATURA...). */
  operacao?: string | null;
  parcelaNum?: number | null;
  parcelaTotal?: number | null;
  /** SINGLE | INSTALLMENT */
  tipoPagamento?: string | null;
  dataCompra?: string | null;
}

export interface Classificado {
  categoria: string;
  natureza: Natureza;
  motivo: MotivoNeutro | null;
}

export interface Anterior extends Classificado {
  /** A pessoa corrigiu esta movimentação na mão. */
  manual: boolean;
}

export type Sentido = '' | 'entrada' | 'saida';
export interface RegraDaPessoa {
  /** Descrição normalizada inteira, ou o trecho quando `contem`. */
  padrao: string;
  contem?: boolean;
  /** Vazio vale para os dois sentidos. */
  sentido?: Sentido;
  categoria: string;
  /** Nulo: o sinal decide. 'despesa' numa entrada abate a despesa (reembolso). */
  natureza: Natureza | null;
  /** Só em conta ou só em cartão de crédito. Vazio vale para os dois. */
  onde?: '' | 'conta' | 'cartao';
  /** Só vale para estes valores, em centavos e sem sinal. */
  valores?: number[] | null;
  /** Negativo é regra de reserva: só vale quando nenhuma outra bate. */
  peso?: number;
}

export interface Contexto {
  categorias: { id: string; palavras: string[] }[];
  /** Regras da pessoa: descrição igual ou que contém um trecho, opcionalmente só para entradas ou só para saídas. */
  regras: RegraDaPessoa[];
  /** Nome do titular, para reconhecer Pix/TED para si mesmo. */
  nomeTitular?: string | null;
  /** Cada parcela conta como despesa no mês da fatura em que aparece. */
  parcelasNoMes?: boolean;
  /** Existe débito do mesmo valor, em até 2 dias, em outra conta da pessoa? */
  temDebitoCorrespondente(m: MovClassificavel): boolean;
  /** Parcela n-1 da mesma compra, se já estiver no banco. */
  parcelaAnterior(m: MovClassificavel, n: number, total: number): Anterior | null;
}

const NEUTRAS: Record<string, MotivoNeutro> = { cartao: 'fatura', investimentos: 'investimento', emprestimo: 'emprestimo', 'a-receber': 'terceiro', transferencia: 'transferencia' };

/** Palavra-chave curta só vale como palavra inteira ("posto" não casa em "imposto"); plural e "autoposto" valem. */
export function casaPalavra(d: string, k: string): boolean {
  if (k.length > 5) return d.includes(k);
  const seguro = k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp('(^|[^a-z])(auto)?' + seguro + 's?(?![a-z])').test(d);
}

/** Categoria pela descrição: regra ensinada vence; depois a palavra-chave mais longa. */
export function autocat(descricao: string, ctx: Pick<Contexto, 'categorias' | 'regras'>): string {
  const d = normalizar(descricao);
  // Só regras sem sentido: aqui não se sabe se é entrada ou saída.
  const livres = ctx.regras.filter((r) => !r.sentido && !r.onde && !r.valores?.length && (r.peso ?? 0) >= 0);
  const exata = livres.find((r) => r.padrao === d);
  if (exata) return exata.categoria;
  const contida = livres.filter((r) => r.padrao.length >= 4 && d.includes(r.padrao)).sort((x, y) => y.padrao.length - x.padrao.length)[0];
  if (contida) return contida.categoria;
  let melhor: { id: string; n: string } | null = null;
  for (const c of ctx.categorias) {
    for (const k of c.palavras) {
      const n = normalizar(k);
      if (n && casaPalavra(d, n) && (!melhor || n.length > melhor.n.length)) melhor = { id: c.id, n };
    }
  }
  return melhor?.id ?? 'outros';
}

/** "3/10" a partir dos campos da fonte ou do texto ("PARC 03/10", "LOJA X 3/10" em cartão). */
export function extrairParcela(m: Pick<MovClassificavel, 'descricao' | 'ehCartao' | 'parcelaNum' | 'parcelaTotal'>): { n: number; total: number } | null {
  const ok = (n: number, total: number) => (n >= 1 && total >= 2 && n <= total && total <= 60 ? { n, total } : null);
  if (m.parcelaNum && m.parcelaTotal) return ok(m.parcelaNum, m.parcelaTotal);
  const d = normalizar(m.descricao);
  let achado = d.match(/\b(?:parc(?:ela)?\.?|prestacao)\s*0*(\d{1,2})\s*(?:\/|de)\s*0*(\d{1,2})\b/);
  if (!achado && m.ehCartao) achado = d.match(/(?:^|\s)0*(\d{1,2})\/0*(\d{1,2})\s*$/);
  return achado ? ok(+achado[1], +achado[2]) : null;
}

/** Raiz da descrição sem o número da parcela, para achar outra parcela da mesma compra. */
export function raizDescricao(s: string): string {
  return normalizar(s)
    .replace(/\b(?:parc(?:ela)?\.?|prestacao)\s*0*\d{1,2}\s*(?:\/|de)\s*0*\d{1,2}\b/, ' ')
    .replace(/(?:^|\s)0*\d{1,2}\/0*\d{1,2}\s*$/, ' ')
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 12);
}

const DIA = 86400000;
const tempo = (iso: string) => Date.parse(iso.slice(0, 10) + 'T00:00:00Z');

/** Parcela de compra já contada em mês anterior (2/10, 3/6...), ou parcelada sem número e comprada há mais de 25 dias. */
export function parcelaAntiga(m: MovClassificavel): boolean {
  const parc = extrairParcela(m);
  if (parc && parc.n > 1) return true;
  if (!/installment|parcel/.test(normalizar(m.tipoPagamento))) return false;
  if (parc) return false; // 1/x é compra nova, conta uma vez
  if (m.dataCompra && m.data) return tempo(m.data) - tempo(m.dataCompra) > 25 * DIA;
  // Sem número nem data da compra, tratar como antiga evita somar a fatura
  // inteira de parcelamentos como despesa do mês.
  return true;
}

/** Débito e crédito do mesmo valor, em até 2 dias, em contas diferentes: os dois lados de um giro entre contas próprias. */
export function ehParDebitoCredito(debito: Pick<MovClassificavel, 'valor' | 'contaId' | 'data'>, credito: Pick<MovClassificavel, 'valor' | 'contaId' | 'data'>): boolean {
  return debito.valor < 0 && credito.valor > 0 && credito.contaId !== debito.contaId && credito.valor + debito.valor === 0 && Math.abs(tempo(credito.data) - tempo(debito.data)) <= 2 * DIA;
}

const neutro = (categoria: string, motivo: MotivoNeutro): Classificado => ({ categoria, natureza: 'neutro', motivo });

/** Estorno, devolução (inclusive "Devol Recebida PIX") ou reembolso: dinheiro que volta, não receita. */
export function ehDevolucao(m: Pick<MovClassificavel, 'descricao' | 'operacao'>): boolean {
  return (m.operacao ?? '').toUpperCase() === 'ESTORNO' || /estorno|\bdevol|reembolso/.test(normalizar(m.descricao));
}

/** Classificação automática, só com regras gerais. */
export function classificarAuto(m: MovClassificavel, ctx: Contexto): Classificado {
  const d = normalizar(m.descricao);
  const fonte = normalizar(m.categoriaFonte);
  const tudo = fonte + ' ' + d;
  const op = (m.operacao ?? '').toUpperCase();

  // Salário que chega por portabilidade ou folha é receita, mesmo quando o banco
  // também marca "mesma titularidade". (operationType documentado pela Pluggy.)
  if (m.valor > 0 && !m.ehCartao && (op === 'PORTABILIDADE_SALARIO' || op === 'FOLHA_PAGAMENTO')) {
    const cat = autocat(m.descricao, ctx);
    return { categoria: cat === 'outros' ? 'receita' : cat, natureza: 'receita', motivo: null };
  }

  // Conta de consumo paga como "fatura" (gás, água, luz...) é despesa, não pagamento de cartão.
  const contaConsumo = /\bfatura (?:de |da |do )?(?:gas|agua|luz|energia|internet|celular|telefone|condominio)\b/.test(d);
  if (!contaConsumo && (op === 'PAGAMENTO_FATURA' || /pagamento.*fatura|pgto.*fat|pagto.*cartao|pagamento.*cartao|fatura paga|debito automatico.*fatura|pag.*fatura|inclusao de pagamento|pagamento recebido|fatura.*cartao|credit card payment/.test(tudo))) {
    return neutro('cartao', 'fatura');
  }
  // DARF e INSS trazem "tesouro" e "previdencia" no nome e são gasto, não aplicação.
  const tributo = /\b(darf|inss|gps|imposto|tributos?|receita federal)\b/.test(d);
  if (!tributo && /aplicacao|resgate|investimento|\bcdb|tesouro|\bfundos?\b|poupanca|integralizacao|rende facil|debenture|\b(lci|lca)\b|previdencia|automatic investment|mutual funds|rendimento automatico|\bcambio\b/.test(tudo)) {
    return neutro('investimentos', 'investimento');
  }
  if (/same person transfer|transferencia entre contas|mesma titularidade|conta corrente.*poupanca|poupanca.*conta corrente|transf.*conta propria|pix.*mesma titularidade/.test(tudo)) {
    // Crédito marcado como "mesma titularidade" só é giro quando o débito
    // correspondente existe em outra conta da pessoa. Sem esse par
    // (portabilidade de salário, 13º), é receita.
    if (m.valor > 0 && !m.ehCartao && /same person transfer|mesma titularidade/.test(tudo) && !ctx.temDebitoCorrespondente(m)) {
      const cat = autocat(m.descricao, ctx);
      return { categoria: cat === 'outros' ? 'receita' : cat, natureza: 'receita', motivo: null };
    }
    return neutro('transferencia', 'transferencia');
  }
  // Pix/TED para a própria pessoa, pelo nome do titular, é giro entre contas próprias.
  const partesNome = normalizar(ctx.nomeTitular).split(/[^a-z0-9]+/).filter((x) => x.length >= 3);
  // Banco costuma cortar a descrição ("PIX Recebido de Fulano Beltrano d..."): bastam o nome
  // e o segundo nome, juntos e nessa ordem, ou todas as partes em qualquer ordem.
  const doisPrimeiros = partesNome.length >= 2 && d.includes(partesNome[0] + ' ' + partesNome[1]);
  if (partesNome.length >= 2 && /\b(pix|ted|doc|transferencia)\b/.test(d) && (doisPrimeiros || partesNome.every((x) => d.includes(x)))) {
    return neutro('transferencia', 'transferencia');
  }
  if (m.valor > 0 && ehDevolucao(m)) return neutro('cartao', 'estorno');
  // Crédito no cartão é pagamento de fatura ou ajuste: nunca receita.
  if (m.ehCartao && m.valor > 0) return neutro('cartao', 'fatura');
  if (m.ehCartao && m.valor < 0) {
    // Parcela segue a classificação da parcela anterior da mesma compra.
    const parc = extrairParcela(m);
    const ant = parc && parc.n > 1 ? ctx.parcelaAnterior(m, parc.n, parc.total) : null;
    if (ant) {
      // A parcela 1 automática conta como despesa da compra; da 2 em diante segue
      // neutra pela regra de parcela antiga. Herda quando a anterior já é 2 ou
      // mais, ou quando a pessoa corrigiu a anterior na mão.
      const nAnt = parc!.n - 1;
      const herdavel = nAnt >= 2 || ant.manual || (ctx.parcelasNoMes && ant.natureza === 'despesa');
      const bloqueada = ctx.parcelasNoMes && ant.natureza === 'neutro' && !ant.manual;
      if (herdavel && !bloqueada) return { categoria: ant.categoria, natureza: ant.natureza, motivo: ant.natureza === 'neutro' ? (ant.motivo ?? 'parcela-antiga') : null };
    }
    if (!ctx.parcelasNoMes && parcelaAntiga(m)) return neutro('cartao', 'parcela-antiga');
  }
  const categoria = autocat(m.descricao, ctx);
  if (categoria === 'emprestimo' || categoria === 'a-receber') return neutro(categoria, NEUTRAS[categoria]);
  if (m.valor < 0) return { categoria, natureza: 'despesa', motivo: null };
  // Crédito em conta é receita por padrão; os neutros conhecidos já saíram acima.
  // Adiantamento de salário é receita; só o adiantamento de crédito é empréstimo.
  if (/emprestimo|financiamento|adiantamento/.test(d) && !/salari|13o|decimo terceiro|ferias/.test(d) && categoria === 'outros') {
    return neutro('emprestimo', 'emprestimo');
  }
  return { categoria: categoria === 'outros' ? 'receita' : categoria, natureza: 'receita', motivo: null };
}

/** Sem pontuação: "PIX - Recebido" e "pix recebido" são o mesmo trecho. */
const solto = (t: string) => t.replace(/[^a-z0-9]+/g, ' ').trim();

export interface AlvoDaRegra {
  descricao: string;
  /** Descrição mais o nome da contraparte, sem pontuação. */
  texto: string;
  valor: number;
  ehCartao: boolean;
}
export function alvoDaRegra(m: Pick<MovClassificavel, 'descricao' | 'contraparte' | 'valor' | 'ehCartao'>): AlvoDaRegra {
  const d = normalizar(m.descricao);
  return { descricao: d, texto: solto(d + ' ' + normalizar(m.contraparte)), valor: m.valor, ehCartao: m.ehCartao };
}
/** A regra vale para esta movimentação? Usada na classificação e na contagem da tela de regras. */
export function regraBate(r: RegraDaPessoa, a: AlvoDaRegra): boolean {
  if (r.sentido && r.sentido !== (a.valor < 0 ? 'saida' : 'entrada')) return false;
  if (r.onde && (r.onde === 'cartao') !== a.ehCartao) return false;
  if (r.valores?.length && !r.valores.includes(Math.abs(a.valor))) return false;
  if (!r.contem) return r.padrao === a.descricao;
  const trecho = solto(r.padrao);
  // Regra sem trecho só existe com valor: "toda saída de R$ 60".
  if (!trecho) return Boolean(r.valores?.length);
  return a.descricao.includes(r.padrao) || a.texto.includes(trecho);
}

/** Classificação final: a regra que a pessoa ensinou (mesma descrição) vence a automática. */
export function classificar(m: MovClassificavel, ctx: Contexto): Classificado & { porRegra: boolean } {
  const auto = classificarAuto(m, ctx);
  // Vence: peso maior; depois descrição igual; depois o trecho mais longo; depois a regra com sentido; depois a com valor.
  let regra: RegraDaPessoa | undefined;
  let nota = '';
  const alvo = alvoDaRegra(m);
  for (const r of ctx.regras) {
    if (!regraBate(r, alvo)) continue;
    const n = [String((r.peso ?? 0) + 500).padStart(4, '0'), r.contem ? 0 : 1, String(r.padrao.length).padStart(4, '0'), r.sentido ? 1 : 0, r.valores?.length ? 1 : 0, r.onde ? 1 : 0].join('|');
    if (n > nota) {
      nota = n;
      regra = r;
    }
  }
  if (!regra) return { ...auto, porRegra: false };
  const natureza: Natureza = regra.natureza ?? (regra.categoria in NEUTRAS ? 'neutro' : m.valor < 0 ? 'despesa' : auto.natureza === 'neutro' ? 'neutro' : 'receita');
  const motivo = natureza === 'neutro' ? (NEUTRAS[regra.categoria] ?? auto.motivo ?? 'transferencia') : null;
  return { categoria: regra.categoria, natureza, motivo, porRegra: true };
}

/** Transferência/Pix/TED no texto de um dos lados de um par débito-crédito. */
export function pareceTransferencia(a: string, b: string): boolean {
  return /transfer|\bpix|\bted\b|\bdoc\b/.test(normalizar(a) + ' ' + normalizar(b));
}
