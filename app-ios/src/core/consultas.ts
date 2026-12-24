import { reclassificar } from './classificacao/aplicar';
import { diaNoMes, diasNoMes, mesDe, somarMes } from './datas';
import { normalizar } from './texto';
import type { Db, MotivoNeutro, Natureza, TipoConta, Valor } from './db/tipos';

// Todas as leituras das telas passam por aqui. Regra do produto: nenhum número
// aparece na tela sem vir de uma destas consultas, e todo total tem uma
// consulta irmã que devolve as movimentações que o compõem (ver `composicao`).

// Só entra em total o que é de conta confirmada como da pessoa.
const NO_TOTAL = 'c.no_total = 1';

export interface LinhaMov {
  id: string;
  conta_id: string;
  conta_nome: string;
  conta_tipo: TipoConta;
  data: string;
  descricao: string;
  contraparte: string | null;
  valor_centavos: number;
  /** Gasto dividido: só a parte da pessoa. Nulo quando o valor inteiro é dela. */
  parte_centavos: number | null;
  natureza: Natureza;
  motivo_neutro: MotivoNeutro | null;
  categoria_id: string;
  categoria_nome: string;
  categoria_cor: string;
  categoria_icone: string;
  origem: string;
  classificacao: string;
  status: string;
  parcela_num: number | null;
  parcela_total: number | null;
  data_compra: string | null;
  no_total: number;
}

const SELECT_MOV = `
  SELECT m.id, m.conta_id, c.nome AS conta_nome, c.tipo AS conta_tipo, m.data, m.descricao, m.contraparte,
         m.valor_centavos, m.parte_centavos, m.natureza, m.motivo_neutro, m.categoria_id, k.nome AS categoria_nome,
         k.cor AS categoria_cor, k.icone AS categoria_icone, m.origem, m.classificacao, m.status,
         m.parcela_num, m.parcela_total, m.data_compra, c.no_total
    FROM movimentacoes m
    JOIN contas c ON c.id = m.conta_id
    JOIN categorias k ON k.id = m.categoria_id`;
/** O que conta para a pessoa: a parte dela num gasto dividido, senão o valor inteiro. */
export const VALOR_MEU = 'COALESCE(m.parte_centavos, m.valor_centavos)';
const ORDEM_MOV = ' ORDER BY m.data DESC, m.id DESC';

/* ---------- meses ---------- */

export async function mesesComDados(db: Db): Promise<string[]> {
  const linhas = await db.all<{ ym: string }>('SELECT DISTINCT substr(data, 1, 7) AS ym FROM movimentacoes ORDER BY ym');
  return linhas.map((l) => l.ym);
}

/* ---------- resumo do mês ---------- */

export interface ResumoMes {
  mes: string;
  receitas: number;
  despesas: number;
  sobra: number;
  qtdReceitas: number;
  qtdDespesas: number;
  qtdNeutros: number;
  orcamentoTotal: number;
}

export async function resumoMes(db: Db, ym: string): Promise<ResumoMes> {
  const l = await db.first<{ receitas: number | null; despesas: number | null; qr: number; qd: number; qn: number }>(
    `SELECT SUM(CASE WHEN m.natureza = 'receita' THEN m.valor_centavos END) AS receitas,
            -SUM(CASE WHEN m.natureza = 'despesa' THEN ${VALOR_MEU} END) AS despesas,
            COUNT(CASE WHEN m.natureza = 'receita' THEN 1 END) AS qr,
            COUNT(CASE WHEN m.natureza = 'despesa' THEN 1 END) AS qd,
            COUNT(CASE WHEN m.natureza = 'neutro' THEN 1 END) AS qn
       FROM movimentacoes m JOIN contas c ON c.id = m.conta_id
      WHERE ${NO_TOTAL} AND substr(m.data, 1, 7) = ?`,
    [ym],
  );
  const o = await db.first<{ total: number | null }>('SELECT SUM(valor_centavos) AS total FROM orcamentos');
  const receitas = l?.receitas ?? 0;
  const despesas = l?.despesas ?? 0;
  return { mes: ym, receitas, despesas, sobra: receitas - despesas, qtdReceitas: l?.qr ?? 0, qtdDespesas: l?.qd ?? 0, qtdNeutros: l?.qn ?? 0, orcamentoTotal: o?.total ?? 0 };
}

export interface PontoCurva {
  dia: number;
  noDia: number;
  acumulado: number;
}

/** Gasto acumulado dia a dia. Dias depois de `ate` (hoje, no mês corrente) não entram. */
export async function curvaGastoAcumulado(db: Db, ym: string, ate?: string): Promise<PontoCurva[]> {
  const linhas = await db.all<{ data: string; total: number }>(
    `SELECT m.data, -SUM(${VALOR_MEU}) AS total
       FROM movimentacoes m JOIN contas c ON c.id = m.conta_id
      WHERE ${NO_TOTAL} AND m.natureza = 'despesa' AND substr(m.data, 1, 7) = ?
      GROUP BY m.data`,
    [ym],
  );
  const porDia = new Map(linhas.map((l) => [Number(l.data.slice(8, 10)), l.total]));
  const ultimo = ate && mesDe(ate) === ym ? Number(ate.slice(8, 10)) : diasNoMes(ym);
  const pontos: PontoCurva[] = [];
  let acumulado = 0;
  for (let dia = 1; dia <= ultimo; dia++) {
    const noDia = porDia.get(dia) ?? 0;
    acumulado += noDia;
    pontos.push({ dia, noDia, acumulado });
  }
  return pontos;
}

/* ---------- categorias e orçamento ---------- */

export interface GastoCategoria {
  id: string;
  nome: string;
  cor: string;
  icone: string;
  gasto: number;
  orcamento: number | null;
  qtd: number;
}

export async function gastosPorCategoria(db: Db, ym: string): Promise<GastoCategoria[]> {
  return db.all<GastoCategoria>(
    `SELECT k.id, k.nome, k.cor, k.icone, o.valor_centavos AS orcamento,
            COALESCE(g.gasto, 0) AS gasto, COALESCE(g.qtd, 0) AS qtd
       FROM categorias k
       LEFT JOIN orcamentos o ON o.categoria_id = k.id
       LEFT JOIN (
         SELECT m.categoria_id, -SUM(${VALOR_MEU}) AS gasto, COUNT(*) AS qtd
           FROM movimentacoes m JOIN contas c ON c.id = m.conta_id
          WHERE ${NO_TOTAL} AND m.natureza = 'despesa' AND substr(m.data, 1, 7) = ?
          GROUP BY m.categoria_id
       ) g ON g.categoria_id = k.id
      WHERE k.natureza = 'despesa' AND (g.gasto IS NOT NULL OR o.valor_centavos IS NOT NULL)
      ORDER BY gasto DESC, k.ordem`,
    [ym],
  );
}

export interface MesHistorico {
  mes: string;
  receitas: number;
  despesas: number;
}
/** Entradas e saídas dos últimos `n` meses até `ym`, do mais antigo para o mais novo. Mês sem nada vem zerado. */
export async function historicoMeses(db: Db, ym: string, n = 6): Promise<MesHistorico[]> {
  const meses = Array.from({ length: n }, (_, i) => somarMes(ym, i - n + 1));
  const linhas = await db.all<{ mes: string; receitas: number | null; despesas: number | null }>(
    `SELECT substr(m.data, 1, 7) AS mes,
            SUM(CASE WHEN m.natureza = 'receita' THEN m.valor_centavos END) AS receitas,
            -SUM(CASE WHEN m.natureza = 'despesa' THEN ${VALOR_MEU} END) AS despesas
       FROM movimentacoes m JOIN contas c ON c.id = m.conta_id
      WHERE ${NO_TOTAL} AND substr(m.data, 1, 7) >= ? AND substr(m.data, 1, 7) <= ?
      GROUP BY 1`,
    [meses[0], ym],
  );
  return meses.map((mes) => {
    const l = linhas.find((x) => x.mes === mes);
    return { mes, receitas: l?.receitas ?? 0, despesas: l?.despesas ?? 0 };
  });
}

/** As maiores saídas do mês que contam como despesa, pela parte da pessoa. */
export async function maioresGastos(db: Db, ym: string, limite = 8): Promise<LinhaMov[]> {
  return db.all<LinhaMov>(SELECT_MOV + ` WHERE ${NO_TOTAL} AND m.natureza = 'despesa' AND m.valor_centavos < 0 AND substr(m.data, 1, 7) = ? ORDER BY ${VALOR_MEU} ASC, m.id LIMIT ?`, [ym, limite]);
}

/* ---------- contas ---------- */

export interface LinhaConta {
  id: string;
  conexao_id: string | null;
  tipo: TipoConta;
  nome: string;
  instituicao: string | null;
  numero_mascarado: string | null;
  titularidade: string | null;
  saldo_centavos: number | null;
  saldo_em: string | null;
  no_total: number;
  confirmada: number;
  cor: string | null;
  motivo_revisao: string | null;
  nome_fixo: number;
  nome_banco: string | null;
}

export async function listarContas(db: Db): Promise<LinhaConta[]> {
  return db.all<LinhaConta>(
    `SELECT id, conexao_id, tipo, nome, instituicao, numero_mascarado, titularidade, saldo_centavos, saldo_em, no_total, confirmada, cor, motivo_revisao, nome_fixo, nome_banco
       FROM contas ORDER BY ordem, nome`,
  );
}

export interface TotaisContas {
  emContas: number;
  investido: number;
  qtdContas: number;
  qtdInvest: number;
  qtdAguardando: number;
}

/** Soma dos saldos informados pelo banco. Fatura de cartão não entra: é dívida, mostrada à parte. */
export async function totaisContas(db: Db): Promise<TotaisContas> {
  const l = await db.first<{ em: number | null; inv: number | null; qc: number; qi: number; qa: number }>(
    `SELECT SUM(CASE WHEN tipo IN ('conta','manual') AND no_total = 1 THEN saldo_centavos END) AS em,
            SUM(CASE WHEN tipo = 'investimento' AND no_total = 1 THEN saldo_centavos END) AS inv,
            COUNT(CASE WHEN tipo IN ('conta','manual') AND no_total = 1 AND saldo_centavos IS NOT NULL THEN 1 END) AS qc,
            COUNT(CASE WHEN tipo = 'investimento' AND no_total = 1 AND saldo_centavos IS NOT NULL THEN 1 END) AS qi,
            COUNT(CASE WHEN confirmada = 0 THEN 1 END) AS qa
       FROM contas`,
  );
  return { emContas: l?.em ?? 0, investido: l?.inv ?? 0, qtdContas: l?.qc ?? 0, qtdInvest: l?.qi ?? 0, qtdAguardando: l?.qa ?? 0 };
}

/** Nome dado pela pessoa. Vazio volta ao nome que o banco informa. */
export async function renomearConta(db: Db, contaId: string, nomeBruto: string): Promise<void> {
  const nome = nomeBruto.trim().replace(/\s+/g, ' ');
  if (nome.length > 30) throw new Error('O nome pode ter até 30 letras');
  if (!nome) await db.run('UPDATE contas SET nome = COALESCE(nome_banco, nome), nome_fixo = 0 WHERE id = ?', [contaId]);
  else await db.run('UPDATE contas SET nome = ?, nome_fixo = 1 WHERE id = ?', [nome, contaId]);
}

/** Decisão de um toque sobre conta conjunta ou de outra titularidade. */
export async function confirmarConta(db: Db, contaId: string, entraNoTotal: boolean): Promise<void> {
  await db.run('UPDATE contas SET confirmada = 1, no_total = ? WHERE id = ?', [entraNoTotal ? 1 : 0, contaId]);
  // Conta que entra traz transferências que passam a ter os dois lados à vista.
  await reclassificar(db);
}

/* ---------- movimentações ---------- */

export interface FiltroMov {
  mes?: string;
  contaId?: string;
  categoriaId?: string;
  natureza?: Natureza;
  busca?: string;
  limite?: number;
}

export async function listarMovimentacoes(db: Db, f: FiltroMov = {}): Promise<LinhaMov[]> {
  const onde: string[] = [];
  const params: Valor[] = [];
  if (f.mes) { onde.push('substr(m.data, 1, 7) = ?'); params.push(f.mes); }
  if (f.contaId) { onde.push('m.conta_id = ?'); params.push(f.contaId); }
  if (f.categoriaId) { onde.push('m.categoria_id = ?'); params.push(f.categoriaId); }
  if (f.natureza) { onde.push('m.natureza = ?'); params.push(f.natureza); }
  if (f.busca?.trim()) {
    // Descrição já é guardada sem acento; nome de categoria é comparado aqui,
    // porque o LIKE do SQLite não ignora acento.
    const termo = normalizar(f.busca);
    const cats = (await db.all<{ id: string; nome: string }>('SELECT id, nome FROM categorias')).filter((k) => normalizar(k.nome).includes(termo));
    const like = '%' + termo.replace(/[\\%_]/g, '\\$&') + '%';
    onde.push("(m.descricao_norm LIKE ? ESCAPE '\\'" + (cats.length ? ' OR m.categoria_id IN (' + cats.map(() => '?').join(', ') + ')' : '') + ')');
    params.push(like, ...cats.map((k) => k.id));
  }
  let sql = SELECT_MOV + (onde.length ? ' WHERE ' + onde.join(' AND ') : '') + ORDEM_MOV;
  if (f.limite) { sql += ' LIMIT ?'; params.push(f.limite); }
  return db.all<LinhaMov>(sql, params);
}

export async function movimentacao(db: Db, id: string): Promise<LinhaMov | null> {
  return db.first<LinhaMov>(SELECT_MOV + ' WHERE m.id = ?', [id]);
}

/* ---------- composição: de onde vem cada total ---------- */

export type TipoComposicao = 'receitas' | 'despesas' | 'neutros' | 'categoria' | 'ciclo-cartao' | 'conta';

export interface PedidoComposicao {
  tipo: TipoComposicao;
  mes?: string;
  categoriaId?: string;
  contaId?: string;
  de?: string; // exclusivo
  ate?: string; // inclusivo
}

export interface Composicao {
  total: number;
  itens: LinhaMov[];
}

/**
 * Movimentações que formam um total mostrado em tela, com a mesma regra do
 * total. A soma dos itens é sempre o próprio total: é isso que os testes cobram.
 */
export async function composicao(db: Db, p: PedidoComposicao): Promise<Composicao> {
  const onde: string[] = [];
  const params: Valor[] = [];
  let sinal = 1;
  if (p.tipo === 'receitas' || p.tipo === 'despesas' || p.tipo === 'neutros' || p.tipo === 'categoria') {
    onde.push(NO_TOTAL, 'substr(m.data, 1, 7) = ?');
    params.push(p.mes ?? '');
  }
  if (p.tipo === 'receitas') onde.push("m.natureza = 'receita'");
  if (p.tipo === 'despesas') { onde.push("m.natureza = 'despesa'"); sinal = -1; }
  if (p.tipo === 'neutros') onde.push("m.natureza = 'neutro'");
  if (p.tipo === 'categoria') { onde.push("m.natureza = 'despesa'", 'm.categoria_id = ?'); params.push(p.categoriaId ?? ''); sinal = -1; }
  if (p.tipo === 'ciclo-cartao') {
    onde.push('m.conta_id = ?', "COALESCE(m.motivo_neutro, '') <> 'fatura'", 'm.data > ?', 'm.data <= ?');
    params.push(p.contaId ?? '', p.de ?? '', p.ate ?? '');
    sinal = -1;
  }
  if (p.tipo === 'conta') {
    onde.push('m.conta_id = ?');
    params.push(p.contaId ?? '');
    if (p.mes) { onde.push('substr(m.data, 1, 7) = ?'); params.push(p.mes); }
  }
  const itens = await db.all<LinhaMov>(SELECT_MOV + ' WHERE ' + onde.join(' AND ') + ORDEM_MOV, params);
  const meu = p.tipo === 'despesas' || p.tipo === 'categoria';
  const total = sinal * itens.reduce((s, m) => s + (meu ? (m.parte_centavos ?? m.valor_centavos) : m.valor_centavos), 0);
  return { total: total === 0 ? 0 : total, itens };
}

/** Despesas de um período, da mais recente para a mais antiga (modo viagem). */
export async function despesasNoPeriodo(db: Db, de: string, ate: string): Promise<LinhaMov[]> {
  return db.all<LinhaMov>(SELECT_MOV + ` WHERE ${NO_TOTAL} AND m.natureza = 'despesa' AND m.data >= ? AND m.data <= ?` + ORDEM_MOV, [de, ate]);
}

/* ---------- cartões ---------- */

export interface ResumoCartao {
  conta_id: string;
  nome: string;
  instituicao: string | null;
  numero_mascarado: string | null;
  bandeira: string | null;
  cor: string | null;
  no_total: number;
  /** Fatura atual informada pelo banco (positivo = devendo). Null se o banco não informa. */
  faturaInformada: number | null;
  saldo_em: string | null;
  limite: number | null;
  limiteDisponivel: number | null;
  diaFechamento: number | null;
  diaVencimento: number | null;
  /** Limites do ciclo aberto: compras depois de `cicloDe` até `cicloAte`. Null sem dia de fechamento. */
  cicloDe: string | null;
  cicloAte: string | null;
  fechaEm: string | null;
  venceEm: string | null;
  /** Soma das compras do ciclo aberto menos estornos, calculada das movimentações. */
  comprasDoCiclo: number;
  qtdDoCiclo: number;
  parcelas: ParcelaFutura[];
  /** Estimativa: parcelas restantes vezes o valor da última parcela vista. */
  parcelasFuturasEstimadas: number;
}

export interface ParcelaFutura {
  descricao: string;
  valor: number;
  pagas: number;
  total: number;
  restantes: number;
  falta: number;
}

/** Ciclo aberto de um cartão em `hoje`, a partir do dia de fechamento. */
export function cicloAberto(hoje: string, diaFechamento: number, diaVencimento: number | null) {
  const mes = mesDe(hoje);
  const fechaEsteMes = diaNoMes(mes, diaFechamento);
  const jaFechou = hoje > fechaEsteMes;
  const de = jaFechou ? fechaEsteMes : diaNoMes(somarMes(mes, -1), diaFechamento);
  const fechaEm = jaFechou ? diaNoMes(somarMes(mes, 1), diaFechamento) : fechaEsteMes;
  let venceEm: string | null = null;
  if (diaVencimento) {
    const mesFecha = mesDe(fechaEm);
    venceEm = diaVencimento > diaFechamento ? diaNoMes(mesFecha, diaVencimento) : diaNoMes(somarMes(mesFecha, 1), diaVencimento);
  }
  return { de, ate: hoje, fechaEm, venceEm };
}

const raizParcela = (desc: string) => desc.replace(/\s*\d{1,2}\/\d{1,2}\s*$/, '').trim();

export async function resumoCartoes(db: Db, hoje: string): Promise<ResumoCartao[]> {
  const cartoes = await db.all<{
    conta_id: string; nome: string; instituicao: string | null; numero_mascarado: string | null; bandeira: string | null; cor: string | null;
    no_total: number; saldo_centavos: number | null; saldo_em: string | null; limite_centavos: number | null; limite_disponivel_centavos: number | null;
    dia_fechamento: number | null; dia_vencimento: number | null; fatura_fecha_em: string | null; fatura_vence_em: string | null;
  }>(
    `SELECT c.id AS conta_id, c.nome, c.instituicao, c.numero_mascarado, c.cor, c.no_total, c.saldo_centavos, c.saldo_em,
            k.bandeira, k.limite_centavos, k.limite_disponivel_centavos, k.dia_fechamento, k.dia_vencimento, k.fatura_fecha_em, k.fatura_vence_em
       FROM contas c LEFT JOIN cartoes k ON k.conta_id = c.id
      WHERE c.tipo = 'cartao' ORDER BY c.ordem, c.nome`,
  );
  const saida: ResumoCartao[] = [];
  for (const c of cartoes) {
    const ciclo = c.dia_fechamento ? cicloAberto(hoje, c.dia_fechamento, c.dia_vencimento) : null;
    let comprasDoCiclo = 0;
    let qtdDoCiclo = 0;
    if (ciclo) {
      const comp = await composicao(db, { tipo: 'ciclo-cartao', contaId: c.conta_id, de: ciclo.de, ate: ciclo.ate });
      comprasDoCiclo = comp.total;
      qtdDoCiclo = comp.itens.length;
    }
    // Última parcela vista de cada compra parcelada ainda não quitada.
    const linhas = await db.all<{ descricao: string; valor_centavos: number; parcela_num: number; parcela_total: number; data: string }>(
      `SELECT descricao, valor_centavos, parcela_num, parcela_total, data FROM movimentacoes
        WHERE conta_id = ? AND parcela_total IS NOT NULL AND parcela_num IS NOT NULL AND valor_centavos < 0
        ORDER BY data DESC, parcela_num DESC`,
      [c.conta_id],
    );
    const vistas = new Set<string>();
    const parcelas: ParcelaFutura[] = [];
    for (const l of linhas) {
      const chave = raizParcela(l.descricao) + '|' + l.parcela_total;
      if (vistas.has(chave)) continue;
      vistas.add(chave);
      const restantes = l.parcela_total - l.parcela_num;
      if (restantes <= 0) continue;
      parcelas.push({ descricao: raizParcela(l.descricao), valor: -l.valor_centavos, pagas: l.parcela_num, total: l.parcela_total, restantes, falta: restantes * -l.valor_centavos });
    }
    saida.push({
      conta_id: c.conta_id, nome: c.nome, instituicao: c.instituicao, numero_mascarado: c.numero_mascarado, bandeira: c.bandeira, cor: c.cor, no_total: c.no_total,
      faturaInformada: c.saldo_centavos === null ? null : -c.saldo_centavos, saldo_em: c.saldo_em,
      limite: c.limite_centavos, limiteDisponivel: c.limite_disponivel_centavos,
      diaFechamento: c.dia_fechamento, diaVencimento: c.dia_vencimento,
      cicloDe: ciclo?.de ?? null, cicloAte: ciclo?.ate ?? null,
      fechaEm: c.fatura_fecha_em ?? ciclo?.fechaEm ?? null, venceEm: c.fatura_vence_em ?? ciclo?.venceEm ?? null,
      comprasDoCiclo, qtdDoCiclo, parcelas, parcelasFuturasEstimadas: parcelas.reduce((s, p) => s + p.falta, 0),
    });
  }
  return saida;
}

/* ---------- planejamento ---------- */

export interface LinhaMeta {
  id: string;
  nome: string;
  alvo_centavos: number;
  guardado_centavos: number;
  prazo: string | null;
}

export async function listarMetas(db: Db): Promise<LinhaMeta[]> {
  return db.all<LinhaMeta>('SELECT id, nome, alvo_centavos, guardado_centavos, prazo FROM metas ORDER BY criada_em, id');
}

/** Aporte mensal para chegar no alvo até o prazo (mês "AAAA-MM"), contando o mês atual. */
export function aporteMensal(meta: LinhaMeta, mesAtual: string): number | null {
  if (!meta.prazo) return null;
  const falta = meta.alvo_centavos - meta.guardado_centavos;
  if (falta <= 0) return 0;
  const [a1, m1] = mesAtual.split('-').map(Number);
  const [a2, m2] = meta.prazo.split('-').map(Number);
  const meses = (a2 - a1) * 12 + (m2 - m1) + 1;
  return meses <= 0 ? falta : Math.ceil(falta / meses);
}

export interface Vencimento {
  id: string;
  tipo: 'recorrente' | 'fatura';
  descricao: string;
  data: string;
  valor: number; // positivo = a pagar
  conta_nome: string | null;
  estimado: boolean;
}

/** Próximos vencimentos a partir de `hoje`: recorrentes ativas e faturas de cartão. */
export async function proximosVencimentos(db: Db, hoje: string, dias = 30): Promise<Vencimento[]> {
  const limite = (() => { const d = new Date(Number(hoje.slice(0, 4)), Number(hoje.slice(5, 7)) - 1, Number(hoje.slice(8, 10)) + dias); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); })();
  const recs = await db.all<{ id: string; descricao: string; valor_centavos: number; dia: number; paga_mes: string | null; conta_nome: string | null }>(
    `SELECT r.id, r.descricao, r.valor_centavos, r.dia, r.paga_mes, c.nome AS conta_nome
       FROM recorrencias r LEFT JOIN contas c ON c.id = r.conta_id WHERE r.ativa = 1 AND r.valor_centavos < 0`,
  );
  const saida: Vencimento[] = [];
  const mes = mesDe(hoje);
  for (const r of recs) {
    let data = diaNoMes(mes, r.dia);
    if (data < hoje) data = diaNoMes(somarMes(mes, 1), r.dia);
    if (r.paga_mes === mesDe(data)) continue; // a pessoa já marcou como paga
    if (data <= limite) saida.push({ id: r.id, tipo: 'recorrente', descricao: r.descricao, data, valor: -r.valor_centavos, conta_nome: r.conta_nome, estimado: true });
  }
  for (const c of await resumoCartoes(db, hoje)) {
    if (!c.venceEm || c.venceEm < hoje || c.venceEm > limite) continue;
    const valor = c.faturaInformada ?? c.comprasDoCiclo;
    if (valor <= 0) continue;
    saida.push({ id: 'fatura-' + c.conta_id, tipo: 'fatura', descricao: 'Fatura ' + c.nome, data: c.venceEm, valor, conta_nome: c.nome, estimado: c.faturaInformada === null });
  }
  return saida.sort((a, b) => a.data.localeCompare(b.data) || a.descricao.localeCompare(b.descricao));
}

/* ---------- conexões ---------- */

export interface LinhaConexao {
  id: string;
  instituicao: string;
  estado: string | null;
  estado_execucao: string | null;
  erro_codigo: string | null;
  fonte_atualizada_em: string | null;
  consentimento_expira_em: string | null;
  ultima_sync_em: string | null;
  falhas_seguidas: number;
  proxima_tentativa_em: string | null;
  qtdContas: number;
}

export async function listarConexoes(db: Db): Promise<LinhaConexao[]> {
  return db.all<LinhaConexao>(
    `SELECT x.id, x.instituicao, x.estado, x.estado_execucao, x.erro_codigo, x.fonte_atualizada_em, x.consentimento_expira_em, x.ultima_sync_em, x.falhas_seguidas, x.proxima_tentativa_em,
            (SELECT COUNT(*) FROM contas c WHERE c.conexao_id = x.id) AS qtdContas
       FROM conexoes x ORDER BY x.instituicao`,
  );
}

export async function contagens(db: Db): Promise<{ movimentacoes: number; contas: number; conexoes: number }> {
  const l = await db.first<{ m: number; c: number; x: number }>(
    'SELECT (SELECT COUNT(*) FROM movimentacoes) AS m, (SELECT COUNT(*) FROM contas) AS c, (SELECT COUNT(*) FROM conexoes) AS x',
  );
  return { movimentacoes: l?.m ?? 0, contas: l?.c ?? 0, conexoes: l?.x ?? 0 };
}

/* ---------- categorias, orçamentos e metas ---------- */

export interface LinhaCategoria {
  id: string;
  nome: string;
  cor: string;
  icone: string;
  natureza: Natureza;
  orcamento: number | null;
}

export async function listarCategorias(db: Db): Promise<LinhaCategoria[]> {
  return db.all<LinhaCategoria>(
    `SELECT k.id, k.nome, k.cor, k.icone, k.natureza, o.valor_centavos AS orcamento
       FROM categorias k LEFT JOIN orcamentos o ON o.categoria_id = k.id ORDER BY k.ordem, k.nome`,
  );
}

/** Zero ou nulo tira o orçamento da categoria. */
export async function gravarOrcamento(db: Db, categoriaId: string, valorCentavos: number | null): Promise<void> {
  if (!valorCentavos || valorCentavos <= 0) await db.run('DELETE FROM orcamentos WHERE categoria_id = ?', [categoriaId]);
  else await db.run('INSERT INTO orcamentos (categoria_id, valor_centavos) VALUES (?, ?) ON CONFLICT(categoria_id) DO UPDATE SET valor_centavos = excluded.valor_centavos', [categoriaId, valorCentavos]);
}

export async function gravarMeta(db: Db, m: { id?: string; nome: string; alvo_centavos: number; guardado_centavos: number; prazo: string | null }): Promise<void> {
  const nome = m.nome.trim();
  if (!nome) throw new Error('Dê um nome para a meta');
  if (!(m.alvo_centavos > 0)) throw new Error('O valor da meta precisa ser maior que zero');
  if (m.guardado_centavos < 0) throw new Error('O valor guardado não pode ser negativo');
  if (m.prazo !== null && !/^\d{4}-(0[1-9]|1[0-2])$/.test(m.prazo)) throw new Error('Prazo inválido: use mês e ano');
  if (m.id) await db.run('UPDATE metas SET nome = ?, alvo_centavos = ?, guardado_centavos = ?, prazo = ? WHERE id = ?', [nome, m.alvo_centavos, m.guardado_centavos, m.prazo, m.id]);
  else await db.run('INSERT INTO metas (id, nome, alvo_centavos, guardado_centavos, prazo, criada_em) VALUES (?, ?, ?, ?, ?, ?)', ['meta_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8), nome, m.alvo_centavos, m.guardado_centavos, m.prazo, new Date().toISOString()]);
}

export async function apagarMeta(db: Db, id: string): Promise<void> {
  await db.run('DELETE FROM metas WHERE id = ?', [id]);
}
