import { alvoDaRegra } from './classificacao/regras';
import { corrigir } from './classificacao/aplicar';
import { dinheiro } from './dinheiro';
import { dataCurta } from './datas';
import type { Db } from './db/tipos';
import { descricaoBonita, normalizar } from './texto';

// Divisão de um gasto com pessoas que não usam o app. A pessoa pagou tudo;
// cada um dos outros deve a sua parte. Nos totais do mês conta só a parte dela.

export interface ParteDivisao {
  pessoa: string;
  valor_centavos: number;
  quitada: number;
  quitada_em: string | null;
  mov_quitacao_id: string | null;
}
export interface Divisao {
  id: string;
  movimentacao_id: string | null;
  descricao: string;
  data: string;
  total_centavos: number;
  /** O que ficou para a própria pessoa. */
  minha_centavos: number;
  partes: ParteDivisao[];
}

const limpar = (nomes: string[]) => {
  const vistos = new Set<string>();
  const saida: string[] = [];
  for (const bruto of nomes) {
    const nome = bruto.trim().replace(/\s+/g, ' ');
    if (!nome) continue;
    if (nome.length > 30) throw new Error('Nome longo demais: ' + nome);
    if (vistos.has(normalizar(nome))) throw new Error('Nome repetido: ' + nome);
    vistos.add(normalizar(nome));
    saida.push(nome);
  }
  return saida;
};

/**
 * Partes iguais. Com `euEntro`, a pessoa é mais uma na conta e o centavo que
 * sobra fica com ela (quem pagou). Sem, os outros devolvem tudo.
 */
export function repartir(total: number, pessoas: number, euEntro: boolean): { cadaUm: number[]; minha: number } {
  const n = pessoas + (euEntro ? 1 : 0);
  const cota = Math.floor(total / n);
  const cadaUm = Array<number>(pessoas).fill(cota);
  let resto = total - cota * n;
  if (!euEntro) for (let i = 0; resto > 0; i++, resto--) cadaUm[i % pessoas]++;
  return { cadaUm, minha: euEntro ? cota + resto : 0 };
}

export async function dividir(db: Db, movId: string, nomes: string[], euEntro = true): Promise<Divisao> {
  const pessoas = limpar(nomes);
  if (pessoas.length === 0) throw new Error('Diga com quem dividir');
  if (pessoas.length > 20) throw new Error('No máximo 20 pessoas');
  const m = await db.first<{ descricao: string; data: string; valor_centavos: number }>('SELECT descricao, data, valor_centavos FROM movimentacoes WHERE id = ?', [movId]);
  if (!m) throw new Error('Movimentação não encontrada');
  if (m.valor_centavos >= 0) throw new Error('Só dá para dividir um gasto');
  const total = -m.valor_centavos;
  const { cadaUm, minha } = repartir(total, pessoas.length, euEntro);
  if (cadaUm.some((v) => v <= 0)) throw new Error('O valor é pequeno demais para dividir entre tanta gente');
  const id = 'div_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  await db.transacao(async () => {
    await db.run('DELETE FROM divisoes WHERE movimentacao_id = ?', [movId]);
    await db.run('INSERT INTO divisoes (id, movimentacao_id, descricao, data, total_centavos, criada_em) VALUES (?, ?, ?, ?, ?, ?)', [id, movId, descricaoBonita(m.descricao), m.data, total, new Date().toISOString()]);
    for (const [i, pessoa] of pessoas.entries()) await db.run('INSERT INTO divisao_partes (divisao_id, pessoa, valor_centavos) VALUES (?, ?, ?)', [id, pessoa, cadaUm[i]]);
    await db.run('UPDATE movimentacoes SET parte_centavos = ?, atualizada_em = ? WHERE id = ?', [-minha, new Date().toISOString(), movId]);
  });
  return (await divisaoDaMovimentacao(db, movId))!;
}

async function montar(db: Db, linhas: { id: string; movimentacao_id: string | null; descricao: string; data: string; total_centavos: number }[]): Promise<Divisao[]> {
  const partes = await db.all<ParteDivisao & { divisao_id: string }>('SELECT divisao_id, pessoa, valor_centavos, quitada, quitada_em, mov_quitacao_id FROM divisao_partes ORDER BY rowid');
  return linhas.map((d) => {
    const minhas = partes.filter((p) => p.divisao_id === d.id).map(({ divisao_id: _, ...p }) => p);
    return { ...d, partes: minhas, minha_centavos: d.total_centavos - minhas.reduce((s, p) => s + p.valor_centavos, 0) };
  });
}

export async function listarDivisoes(db: Db): Promise<Divisao[]> {
  return montar(db, await db.all('SELECT id, movimentacao_id, descricao, data, total_centavos FROM divisoes ORDER BY data DESC, criada_em DESC'));
}
export async function divisaoDaMovimentacao(db: Db, movId: string): Promise<Divisao | null> {
  return (await montar(db, await db.all('SELECT id, movimentacao_id, descricao, data, total_centavos FROM divisoes WHERE movimentacao_id = ?', [movId])))[0] ?? null;
}

/** Marca (ou desmarca) que a pessoa já pagou a parte dela. */
export async function marcarParte(db: Db, divisaoId: string, pessoa: string, quitada: boolean): Promise<void> {
  const r = await db.run('UPDATE divisao_partes SET quitada = ?, quitada_em = ?, mov_quitacao_id = NULL WHERE divisao_id = ? AND pessoa = ?', [quitada ? 1 : 0, quitada ? new Date().toISOString() : null, divisaoId, pessoa]);
  if (!r.changes) throw new Error('Parte não encontrada');
}

/** Desfaz a divisão: o gasto volta a contar inteiro. */
export async function apagarDivisao(db: Db, id: string): Promise<void> {
  await db.transacao(async () => {
    const d = await db.first<{ movimentacao_id: string | null }>('SELECT movimentacao_id FROM divisoes WHERE id = ?', [id]);
    if (d?.movimentacao_id) await db.run('UPDATE movimentacoes SET parte_centavos = NULL, atualizada_em = ? WHERE id = ?', [new Date().toISOString(), d.movimentacao_id]);
    await db.run('DELETE FROM divisoes WHERE id = ?', [id]);
  });
}

export interface SaldoPessoa {
  pessoa: string;
  /** Soma das partes ainda não pagas. */
  deve_centavos: number;
  abertas: number;
}
export function saldosPorPessoa(divisoes: Divisao[]): SaldoPessoa[] {
  const mapa = new Map<string, SaldoPessoa>();
  for (const d of divisoes) {
    for (const p of d.partes) {
      if (p.quitada) continue;
      const k = normalizar(p.pessoa);
      const s = mapa.get(k) ?? { pessoa: p.pessoa, deve_centavos: 0, abertas: 0 };
      s.deve_centavos += p.valor_centavos;
      s.abertas++;
      mapa.set(k, s);
    }
  }
  return [...mapa.values()].sort((a, b) => b.deve_centavos - a.deve_centavos);
}

/** Texto pronto para mandar a quem deve. */
export function textoCobranca(pessoa: string, divisoes: Divisao[]): string {
  const itens = divisoes.flatMap((d) => d.partes.filter((p) => !p.quitada && normalizar(p.pessoa) === normalizar(pessoa)).map((p) => ({ d, p })));
  const total = itens.reduce((s, x) => s + x.p.valor_centavos, 0);
  const primeiro = pessoa.split(' ')[0];
  if (itens.length === 1) return 'Oi, ' + primeiro + '! Sua parte de ' + itens[0].d.descricao + ' (' + dataCurta(itens[0].d.data) + ') ficou em ' + dinheiro(itens[0].p.valor_centavos) + '.';
  return ['Oi, ' + primeiro + '! Suas partes somam ' + dinheiro(total) + ':', ...itens.map((x) => '- ' + x.d.descricao + ' (' + dataCurta(x.d.data) + '): ' + dinheiro(x.p.valor_centavos))].join('\n');
}

export interface ResultadoBaixa {
  baixadas: { pessoa: string; valor_centavos: number; descricao: string }[];
  /** Partes com mais de uma entrada possível, ou entradas que servem a mais de uma parte: ficam para a pessoa decidir. */
  ambiguas: number;
}

/**
 * Procura no extrato a entrada que paga cada parte em aberto: mesmo valor, na
 * data do gasto ou depois, com o primeiro nome da pessoa na descrição ou em
 * quem pagou. Só dá baixa quando não há dúvida. A entrada vira "A receber"
 * (não conta como receita).
 */
export async function baixarPorPix(db: Db): Promise<ResultadoBaixa> {
  const divisoes = await listarDivisoes(db);
  const abertas = divisoes.flatMap((d) => d.partes.filter((p) => !p.quitada).map((p) => ({ d, p })));
  const r: ResultadoBaixa = { baixadas: [], ambiguas: 0 };
  if (abertas.length === 0) return r;
  const usadas = new Set((await db.all<{ id: string }>('SELECT mov_quitacao_id AS id FROM divisao_partes WHERE mov_quitacao_id IS NOT NULL')).map((x) => x.id));
  const entradas = (await db.all<{ id: string; descricao: string; contraparte: string | null; valor_centavos: number; data: string }>("SELECT m.id, m.descricao, m.contraparte, m.valor_centavos, m.data FROM movimentacoes m JOIN contas c ON c.id = m.conta_id WHERE m.valor_centavos > 0 AND m.origem <> 'demo' AND c.tipo <> 'cartao'"))
    .filter((e) => !usadas.has(e.id))
    .map((e) => ({ ...e, texto: ' ' + alvoDaRegra({ descricao: e.descricao, contraparte: e.contraparte, valor: e.valor_centavos, ehCartao: false }).texto + ' ' }));
  const serve = (x: (typeof abertas)[number], e: (typeof entradas)[number]) => e.valor_centavos === x.p.valor_centavos && e.data >= x.d.data && e.texto.includes(' ' + normalizar(x.p.pessoa).split(' ')[0] + ' ');
  await db.transacao(async () => {
    for (const x of abertas) {
      const cand = entradas.filter((e) => serve(x, e));
      if (cand.length === 0) continue;
      if (cand.length > 1 || abertas.filter((y) => serve(y, cand[0])).length > 1) {
        r.ambiguas++;
        continue;
      }
      await db.run('UPDATE divisao_partes SET quitada = 1, quitada_em = ?, mov_quitacao_id = ? WHERE divisao_id = ? AND pessoa = ?', [new Date().toISOString(), cand[0].id, x.d.id, x.p.pessoa]);
      await corrigir(db, cand[0].id, 'a-receber', 'neutro', false);
      r.baixadas.push({ pessoa: x.p.pessoa, valor_centavos: x.p.valor_centavos, descricao: x.d.descricao });
    }
  });
  return r;
}
