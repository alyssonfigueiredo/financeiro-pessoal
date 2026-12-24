import { gastosPorCategoria, maioresGastos, proximosVencimentos, resumoMes, type GastoCategoria, type LinhaMov, type ResumoMes, type Vencimento } from './consultas';
import { diaNoMes, diasNoMes, mesDe, rotuloMes, somarMes } from './datas';
import { dinheiro } from './dinheiro';
import type { Db } from './db/tipos';
import { descricaoBonita, normalizar } from './texto';

/* ---------- contas a pagar ---------- */

export interface ContaAPagar {
  id: string;
  descricao: string;
  valor_centavos: number; // positivo
  dia: number;
  categoria_id: string | null;
  ativa: number;
  /** 1: o app achou sozinho no histórico; 0: a pessoa cadastrou. */
  detectada: number;
  /** Vencimento neste mês. */
  vence: string;
  estado: 'paga' | 'atrasada' | 'a-vencer' | 'pausada';
  /** Saída do extrato que parece ser o pagamento deste mês. */
  pagamento: { id: string; data: string; valor_centavos: number } | null;
  /** A pessoa marcou como paga neste mês. */
  marcada: boolean;
}

/** Contas fixas com a situação no mês de `hoje`. Paga: há saída no mês com o nome da conta na descrição, ou a pessoa marcou. */
export async function listarContasAPagar(db: Db, hoje: string): Promise<ContaAPagar[]> {
  const mes = mesDe(hoje);
  const recs = await db.all<{ id: string; descricao: string; descricao_norm: string; valor_centavos: number; dia: number; categoria_id: string | null; ativa: number; detectada: number; paga_mes: string | null }>(
    'SELECT id, descricao, descricao_norm, valor_centavos, dia, categoria_id, ativa, detectada, paga_mes FROM recorrencias WHERE valor_centavos < 0 ORDER BY dia, descricao',
  );
  const saidas = await db.all<{ id: string; data: string; valor_centavos: number; descricao_norm: string }>(
    `SELECT m.id, m.data, m.valor_centavos, m.descricao_norm FROM movimentacoes m JOIN contas c ON c.id = m.conta_id
      WHERE c.no_total = 1 AND m.valor_centavos < 0 AND substr(m.data, 1, 7) = ? ORDER BY m.data`,
    [mes],
  );
  return recs.map((r) => {
    const vence = diaNoMes(mes, r.dia);
    const p = saidas.find((s) => s.descricao_norm.includes(r.descricao_norm)) ?? null;
    const marcada = r.paga_mes === mes;
    return {
      id: r.id,
      descricao: descricaoBonita(r.descricao),
      valor_centavos: -r.valor_centavos,
      dia: r.dia,
      categoria_id: r.categoria_id,
      ativa: r.ativa,
      detectada: r.detectada,
      vence,
      estado: !r.ativa ? 'pausada' : p || marcada ? 'paga' : vence < hoje ? 'atrasada' : 'a-vencer',
      pagamento: p ? { id: p.id, data: p.data, valor_centavos: -p.valor_centavos } : null,
      marcada,
    };
  });
}

export async function gravarContaAPagar(db: Db, c: { id?: string; descricao: string; valor_centavos: number; dia: number; categoriaId?: string | null }): Promise<string> {
  const descricao = c.descricao.trim().replace(/\s+/g, ' ');
  if (descricao.length < 2 || descricao.length > 60) throw new Error('Escreva o nome da conta');
  if (!(c.valor_centavos > 0) || !Number.isInteger(c.valor_centavos)) throw new Error('Informe um valor maior que zero');
  if (!Number.isInteger(c.dia) || c.dia < 1 || c.dia > 31) throw new Error('O dia do vencimento vai de 1 a 31');
  if (c.id) {
    // Editar torna a conta da pessoa: a detecção automática não mexe mais nela.
    await db.run('UPDATE recorrencias SET descricao = ?, descricao_norm = ?, valor_centavos = ?, dia = ?, categoria_id = ?, detectada = 0 WHERE id = ?', [descricao, normalizar(descricao), -c.valor_centavos, c.dia, c.categoriaId ?? null, c.id]);
    return c.id;
  }
  const id = 'rm_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  await db.run('INSERT INTO recorrencias (id, descricao, descricao_norm, categoria_id, valor_centavos, dia, ativa, detectada, criada_em) VALUES (?, ?, ?, ?, ?, ?, 1, 0, ?)', [id, descricao, normalizar(descricao), c.categoriaId ?? null, -c.valor_centavos, c.dia, new Date().toISOString()]);
  return id;
}
export async function marcarContaPaga(db: Db, id: string, mes: string | null): Promise<void> {
  await db.run('UPDATE recorrencias SET paga_mes = ? WHERE id = ?', [mes, id]);
}
export async function pausarContaAPagar(db: Db, id: string, ativa: boolean): Promise<void> {
  // Pausar também fixa a conta: senão a detecção automática a apagaria ou recriaria.
  await db.run('UPDATE recorrencias SET ativa = ?, detectada = 0 WHERE id = ?', [ativa ? 1 : 0, id]);
}
export async function apagarContaAPagar(db: Db, id: string): Promise<void> {
  // A achada pelo app voltaria na próxima atualização: fica guardada como pausada.
  if (id.startsWith('rd_')) return pausarContaAPagar(db, id, false);
  await db.run('DELETE FROM recorrencias WHERE id = ?', [id]);
}

/* ---------- calendário ---------- */

export interface DiaCalendario {
  data: string;
  dia: number;
  gasto: number;
  entrou: number;
  qtd: number;
  vencimentos: Vencimento[];
}
export interface Calendario {
  /** Casas vazias antes do dia 1 (semana começa no domingo). */
  recuo: number;
  dias: DiaCalendario[];
  maiorGasto: number;
}

export async function calendarioMes(db: Db, ym: string, hoje: string): Promise<Calendario> {
  const linhas = await db.all<{ data: string; gasto: number | null; entrou: number | null; qtd: number }>(
    `SELECT m.data, -SUM(CASE WHEN m.natureza = 'despesa' THEN COALESCE(m.parte_centavos, m.valor_centavos) END) AS gasto,
            SUM(CASE WHEN m.natureza = 'receita' THEN m.valor_centavos END) AS entrou, COUNT(*) AS qtd
       FROM movimentacoes m JOIN contas c ON c.id = m.conta_id
      WHERE c.no_total = 1 AND substr(m.data, 1, 7) = ? GROUP BY m.data`,
    [ym],
  );
  // Vencimentos só existem de hoje em diante. Contas fixas caem todo mês no mesmo dia;
  // fatura de cartão só se conhece a próxima.
  const venc: Vencimento[] = [];
  if (ym >= mesDe(hoje)) {
    for (const r of await db.all<{ id: string; descricao: string; valor_centavos: number; dia: number; paga_mes: string | null }>('SELECT id, descricao, valor_centavos, dia, paga_mes FROM recorrencias WHERE ativa = 1 AND valor_centavos < 0')) {
      const data = diaNoMes(ym, r.dia);
      if (data >= hoje && r.paga_mes !== ym) venc.push({ id: r.id, tipo: 'recorrente', descricao: descricaoBonita(r.descricao), data, valor: -r.valor_centavos, conta_nome: null, estimado: true });
    }
    venc.push(...(await proximosVencimentos(db, hoje, 62)).filter((v) => v.tipo === 'fatura' && mesDe(v.data) === ym));
  }
  const dias = Array.from({ length: diasNoMes(ym) }, (_, i) => {
    const data = diaNoMes(ym, i + 1);
    const l = linhas.find((x) => x.data === data);
    return { data, dia: i + 1, gasto: l?.gasto ?? 0, entrou: l?.entrou ?? 0, qtd: l?.qtd ?? 0, vencimentos: venc.filter((v) => v.data === data) };
  });
  return { recuo: new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1, 1).getDay(), dias, maiorGasto: Math.max(0, ...dias.map((d) => d.gasto)) };
}

/* ---------- avisos de cobrança repetida ---------- */

export interface PossivelDuplicata {
  chave: string;
  descricao: string;
  data: string;
  valor_centavos: number; // positivo
  conta_nome: string;
  ids: string[];
}
/** Mesma conta, mesmo dia, mesma descrição e mesmo valor mais de uma vez. Parcelas e lançamentos à mão ficam fora. */
export async function possiveisDuplicatas(db: Db, ym: string): Promise<PossivelDuplicata[]> {
  const linhas = await db.all<{ id: string; conta_id: string; conta_nome: string; data: string; descricao: string; descricao_norm: string; valor_centavos: number }>(
    `SELECT m.id, m.conta_id, c.nome AS conta_nome, m.data, m.descricao, m.descricao_norm, m.valor_centavos
       FROM movimentacoes m JOIN contas c ON c.id = m.conta_id
      WHERE c.no_total = 1 AND m.natureza = 'despesa' AND m.valor_centavos < 0 AND m.origem <> 'manual' AND m.parcela_total IS NULL AND substr(m.data, 1, 7) = ?
      ORDER BY m.data DESC, m.id`,
    [ym],
  );
  const grupos = new Map<string, PossivelDuplicata>();
  for (const l of linhas) {
    const chave = [l.conta_id, l.data, l.descricao_norm, l.valor_centavos].join('|');
    const g = grupos.get(chave);
    if (g) g.ids.push(l.id);
    else grupos.set(chave, { chave, descricao: descricaoBonita(l.descricao), data: l.data, valor_centavos: -l.valor_centavos, conta_nome: l.conta_nome, ids: [l.id] });
  }
  return [...grupos.values()].filter((g) => g.ids.length > 1);
}

/* ---------- relatório e fechamento do mês ---------- */

export interface LinhaRelatorio extends GastoCategoria {
  anterior: number;
  /** gasto - anterior. */
  variacao: number;
}
export interface RelatorioMes {
  mes: string;
  resumo: ResumoMes;
  anterior: ResumoMes;
  /** Sobra sobre a receita, em %. Nulo sem receita. */
  poupanca: number | null;
  categorias: LinhaRelatorio[];
  estouros: LinhaRelatorio[];
  maiores: LinhaMov[];
  duplicatas: PossivelDuplicata[];
}

export async function relatorioMes(db: Db, ym: string): Promise<RelatorioMes> {
  const antes = somarMes(ym, -1);
  const [resumo, anterior, cats, catsAntes] = [await resumoMes(db, ym), await resumoMes(db, antes), await gastosPorCategoria(db, ym), await gastosPorCategoria(db, antes)];
  const categorias = cats
    .map((k) => {
      const a = catsAntes.find((x) => x.id === k.id)?.gasto ?? 0;
      return { ...k, anterior: a, variacao: k.gasto - a };
    })
    .filter((k) => k.gasto > 0 || k.anterior > 0);
  return {
    mes: ym,
    resumo,
    anterior,
    poupanca: resumo.receitas > 0 ? Math.round((resumo.sobra / resumo.receitas) * 100) : null,
    categorias,
    estouros: categorias.filter((k) => k.orcamento !== null && k.gasto > k.orcamento),
    maiores: await maioresGastos(db, ym, 5),
    duplicatas: await possiveisDuplicatas(db, ym),
  };
}

/** Resumo do mês em texto, para guardar ou mandar a alguém. */
export function textoRelatorio(r: RelatorioMes): string {
  const dif = (agora: number, antes: number) => (antes === 0 ? '' : ' (' + (agora >= antes ? '+' : '-') + dinheiro(Math.abs(agora - antes)) + ' sobre o mês anterior)');
  const linhas = [
    'Fechamento de ' + rotuloMes(r.mes),
    '',
    'Entrou: ' + dinheiro(r.resumo.receitas) + dif(r.resumo.receitas, r.anterior.receitas),
    'Saiu: ' + dinheiro(r.resumo.despesas) + dif(r.resumo.despesas, r.anterior.despesas),
    (r.resumo.sobra >= 0 ? 'Sobrou: ' : 'Faltou: ') + dinheiro(Math.abs(r.resumo.sobra)) + (r.poupanca !== null && r.resumo.sobra > 0 ? ' (' + r.poupanca + '% do que entrou)' : ''),
  ];
  const gastas = r.categorias.filter((k) => k.gasto > 0);
  if (gastas.length) linhas.push('', 'Por categoria:', ...gastas.map((k) => '- ' + k.nome + ': ' + dinheiro(k.gasto) + (k.orcamento !== null ? ' de ' + dinheiro(k.orcamento) + (k.gasto > k.orcamento ? ' (estourou)' : '') : '')));
  if (r.maiores.length) linhas.push('', 'Maiores gastos:', ...r.maiores.map((m) => '- ' + descricaoBonita(m.descricao) + ': ' + dinheiro(-(m.parte_centavos ?? m.valor_centavos))));
  return linhas.join('\n');
}

/* ---------- orçamento sugerido ---------- */

export interface Sugestao {
  categoria_id: string;
  /** Média mensal arredondada para cima, de 10 em 10 reais. */
  sugerido: number;
  media: number;
  meses: number;
}
/** Média de gasto por categoria nos últimos meses fechados (até 3) que têm dados. */
export async function orcamentoSugerido(db: Db, hoje: string): Promise<Sugestao[]> {
  const atual = mesDe(hoje);
  const linhas = await db.all<{ categoria_id: string; mes: string; gasto: number }>(
    `SELECT m.categoria_id, substr(m.data, 1, 7) AS mes, -SUM(COALESCE(m.parte_centavos, m.valor_centavos)) AS gasto
       FROM movimentacoes m JOIN contas c ON c.id = m.conta_id
      WHERE c.no_total = 1 AND m.natureza = 'despesa' AND substr(m.data, 1, 7) >= ? AND substr(m.data, 1, 7) < ?
      GROUP BY 1, 2`,
    [somarMes(atual, -3), atual],
  );
  const meses = new Set(linhas.map((l) => l.mes)).size;
  if (meses === 0) return [];
  const soma = new Map<string, number>();
  for (const l of linhas) soma.set(l.categoria_id, (soma.get(l.categoria_id) ?? 0) + l.gasto);
  return [...soma]
    .filter(([, total]) => total > 0)
    .map(([categoria_id, total]) => {
      const media = Math.round(total / meses);
      return { categoria_id, media, meses, sugerido: Math.ceil(media / 1000) * 1000 };
    });
}

/* ---------- simulador de compra parcelada ---------- */

export interface Simulacao {
  parcela: number;
  total: number;
  juros: number;
}
/** Parcelas iguais. Com juros ao mês (em %), tabela Price; sem, divisão simples com o centavo que sobra na conta do total. */
export function simularParcelada(valor: number, parcelas: number, jurosMesPct = 0): Simulacao {
  if (!(valor > 0) || !Number.isInteger(parcelas) || parcelas < 1 || parcelas > 120 || jurosMesPct < 0) throw new Error('Simulação inválida');
  const i = jurosMesPct / 100;
  const parcela = i === 0 ? Math.ceil(valor / parcelas) : Math.round((valor * i) / (1 - Math.pow(1 + i, -parcelas)));
  const total = i === 0 ? valor : parcela * parcelas;
  return { parcela, total, juros: total - valor };
}

/** Sobra média dos últimos meses fechados (até 3) que têm movimentação: a folga para assumir uma parcela. */
export async function sobraMedia(db: Db, hoje: string): Promise<{ media: number; meses: number } | null> {
  const atual = mesDe(hoje);
  const sobras: number[] = [];
  for (let i = 1; i <= 3; i++) {
    const r = await resumoMes(db, somarMes(atual, -i));
    if (r.qtdReceitas + r.qtdDespesas > 0) sobras.push(r.sobra);
  }
  return sobras.length ? { media: Math.round(sobras.reduce((s, x) => s + x, 0) / sobras.length), meses: sobras.length } : null;
}
