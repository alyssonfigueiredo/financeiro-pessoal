import type { Db, MotivoNeutro, Natureza } from '../db/tipos';
import { normalizar } from '../texto';
import { classificar, ehParDebitoCredito, extrairParcela, pareceTransferencia, raizDescricao, type Anterior, type Contexto, type MovClassificavel } from './regras';

interface Linha {
  id: string;
  conta_id: string;
  eh_cartao: number;
  descricao: string;
  valor_centavos: number;
  data: string;
  categoria_fonte: string | null;
  operacao: string | null;
  parcela_num: number | null;
  parcela_total: number | null;
  tipo_pagamento: string | null;
  data_compra: string | null;
  categoria_id: string;
  natureza: Natureza;
  motivo_neutro: MotivoNeutro | null;
  classificacao: 'auto' | 'regra' | 'manual' | 'importado';
  origem: string;
}

const paraMov = (l: Linha): MovClassificavel => ({
  id: l.id, contaId: l.conta_id, ehCartao: l.eh_cartao === 1, descricao: l.descricao, valor: l.valor_centavos, data: l.data,
  categoriaFonte: l.categoria_fonte, operacao: l.operacao, parcelaNum: l.parcela_num, parcelaTotal: l.parcela_total, tipoPagamento: l.tipo_pagamento, dataCompra: l.data_compra,
});

/** Titular mais frequente entre as contas que entram no total. */
export async function nomeDoTitular(db: Db): Promise<string | null> {
  const l = await db.first<{ titularidade: string }>(
    `SELECT titularidade FROM contas WHERE titularidade IS NOT NULL AND titularidade <> '' AND no_total = 1
     GROUP BY titularidade ORDER BY COUNT(*) DESC, titularidade LIMIT 1`,
  );
  return l?.titularidade ?? null;
}

export interface ResultadoReclassificacao {
  avaliadas: number;
  mudaram: number;
}

/**
 * Reavalia toda movimentação automática com o banco inteiro à vista: pares de
 * transferência entre contas próprias, parcela que herda da anterior, crédito
 * de mesma titularidade sem débito correspondente. Correção manual e
 * movimentação importada nunca são tocadas.
 */
export async function reclassificar(db: Db): Promise<ResultadoReclassificacao> {
  const linhas = await db.all<Linha>(
    `SELECT m.id, m.conta_id, (c.tipo = 'cartao') AS eh_cartao, m.descricao, m.valor_centavos, m.data, m.categoria_fonte,
            m.operacao, m.parcela_num, m.parcela_total, m.tipo_pagamento, m.data_compra,
            m.categoria_id, m.natureza, m.motivo_neutro, m.classificacao, m.origem
       FROM movimentacoes m JOIN contas c ON c.id = m.conta_id
      WHERE m.origem <> 'demo' AND c.no_total = 1
      ORDER BY m.data, m.id`,
  );
  const cats = await db.all<{ id: string; palavras: string }>('SELECT id, palavras FROM categorias ORDER BY ordem');
  const regrasBd = await db.all<{ padrao_norm: string; categoria_id: string; natureza: Natureza | null }>('SELECT padrao_norm, categoria_id, natureza FROM regras');
  const parcelasNoMes = (await db.first<{ valor: string }>("SELECT valor FROM config WHERE chave = 'parcelas_no_mes'"))?.valor === '1';

  // Índice por valor absoluto: achar o outro lado de um giro sem comparar tudo com tudo.
  const porValor = new Map<number, Linha[]>();
  for (const l of linhas) {
    const k = Math.abs(l.valor_centavos);
    const lista = porValor.get(k);
    if (lista) lista.push(l);
    else porValor.set(k, [l]);
  }
  const estado = new Map<string, Anterior>();
  for (const l of linhas) estado.set(l.id, { categoria: l.categoria_id, natureza: l.natureza, motivo: l.motivo_neutro, manual: l.classificacao === 'manual' });

  const ctx: Contexto = {
    categorias: cats.map((c) => ({ id: c.id, palavras: JSON.parse(c.palavras) as string[] })),
    regras: new Map(regrasBd.map((r) => [r.padrao_norm, { categoria: r.categoria_id, natureza: r.natureza }])),
    nomeTitular: await nomeDoTitular(db),
    parcelasNoMes,
    temDebitoCorrespondente: (m) => (porValor.get(Math.abs(m.valor)) ?? []).some((x) => x.id !== m.id && ehParDebitoCredito({ valor: x.valor_centavos, contaId: x.conta_id, data: x.data }, m)),
    parcelaAnterior(m, n, total) {
      const raiz = raizDescricao(m.descricao);
      if (n < 2 || raiz.length < 4) return null;
      const valor = Math.abs(m.valor);
      const cand = linhas.filter((x) => {
        if (x.id === m.id || x.conta_id !== m.contaId || x.valor_centavos >= 0 || !(x.data < m.data)) return false;
        const p = extrairParcela({ descricao: x.descricao, ehCartao: x.eh_cartao === 1, parcelaNum: x.parcela_num, parcelaTotal: x.parcela_total });
        if (!p || p.n !== n - 1 || p.total !== total) return false;
        if (Math.abs(Math.abs(x.valor_centavos) - valor) > Math.max(100, valor * 0.1)) return false;
        const rx = raizDescricao(x.descricao);
        return rx.startsWith(raiz.slice(0, 8)) || raiz.startsWith(rx.slice(0, 8));
      });
      if (!cand.length) return null;
      cand.sort((a, b) => Math.abs(Math.abs(a.valor_centavos) - valor) - Math.abs(Math.abs(b.valor_centavos) - valor) || b.data.localeCompare(a.data));
      return estado.get(cand[0].id) ?? null;
    },
  };

  // Transferência entre contas próprias sem categoria do banco: débito e crédito
  // do mesmo valor, em até 2 dias, em contas diferentes, com descrição de
  // transferência/Pix/TED de um dos lados. Cada lançamento entra em um par só.
  const automaticas = linhas.filter((l) => l.classificacao === 'auto' || l.classificacao === 'regra');
  const emPar = new Set<string>();
  for (const debito of automaticas) {
    if (debito.valor_centavos >= 0 || emPar.has(debito.id)) continue;
    const credito = (porValor.get(-debito.valor_centavos) ?? []).find(
      (x) => !emPar.has(x.id) && (x.classificacao === 'auto' || x.classificacao === 'regra') && ehParDebitoCredito({ valor: debito.valor_centavos, contaId: debito.conta_id, data: debito.data }, { valor: x.valor_centavos, contaId: x.conta_id, data: x.data }) && pareceTransferencia(debito.descricao, x.descricao),
    );
    if (credito) {
      emPar.add(debito.id);
      emPar.add(credito.id);
    }
  }

  let mudaram = 0;
  const agora = new Date().toISOString();
  await db.transacao(async () => {
    // Em ordem de data: a parcela 3 enxerga a 2 já reclassificada nesta passada.
    for (const l of automaticas) {
      const r = classificar(paraMov(l), ctx);
      let { categoria, natureza, motivo } = r;
      const regraManda = r.porRegra;
      if (emPar.has(l.id) && !regraManda) {
        // Cartão recebendo o valor é pagamento de fatura; entre contas é transferência.
        const fatura = categoria === 'cartao' && motivo === 'fatura';
        categoria = fatura ? 'cartao' : 'transferencia';
        natureza = 'neutro';
        motivo = fatura ? 'fatura' : 'transferencia';
      }
      const classificacao = regraManda ? 'regra' : 'auto';
      estado.set(l.id, { categoria, natureza, motivo, manual: false });
      if (categoria !== l.categoria_id || natureza !== l.natureza || motivo !== l.motivo_neutro || classificacao !== l.classificacao) {
        await db.run('UPDATE movimentacoes SET categoria_id = ?, natureza = ?, motivo_neutro = ?, classificacao = ?, atualizada_em = ? WHERE id = ?', [categoria, natureza, motivo, classificacao, agora, l.id]);
        mudaram++;
      }
    }
  });
  return { avaliadas: automaticas.length, mudaram };
}

/**
 * Correção feita pela pessoa. Com `ensinar`, vira regra para toda movimentação
 * de mesma descrição, presente e futura.
 */
export async function corrigir(db: Db, movId: string, categoriaId: string, natureza: Natureza, ensinar: boolean): Promise<{ outras: number }> {
  const m = await db.first<{ descricao_norm: string; valor_centavos: number }>('SELECT descricao_norm, valor_centavos FROM movimentacoes WHERE id = ?', [movId]);
  if (!m) throw new Error('Movimentação não encontrada');
  const cat = await db.first<{ natureza: Natureza }>('SELECT natureza FROM categorias WHERE id = ?', [categoriaId]);
  if (!cat) throw new Error('Categoria não encontrada');
  const agora = new Date().toISOString();
  const motivos: Record<string, MotivoNeutro> = { cartao: 'fatura', investimentos: 'investimento', emprestimo: 'emprestimo', 'a-receber': 'terceiro', transferencia: 'transferencia' };
  const motivo = natureza === 'neutro' ? (motivos[categoriaId] ?? 'transferencia') : null;
  let outras = 0;
  await db.transacao(async () => {
    await db.run("UPDATE movimentacoes SET categoria_id = ?, natureza = ?, motivo_neutro = ?, classificacao = 'manual', pendente_revisao = 0, atualizada_em = ? WHERE id = ?", [categoriaId, natureza, motivo, agora, movId]);
    if (!ensinar) return;
    await db.run(
      `INSERT INTO regras (padrao_norm, contraparte, categoria_id, natureza, mov_origem_id, criada_em) VALUES (?, '', ?, ?, ?, ?)
       ON CONFLICT(padrao_norm, contraparte) DO UPDATE SET categoria_id = excluded.categoria_id, natureza = excluded.natureza, mov_origem_id = excluded.mov_origem_id`,
      [m.descricao_norm, categoriaId, natureza, movId, agora],
    );
    const r = await db.run(
      "UPDATE movimentacoes SET categoria_id = ?, natureza = ?, motivo_neutro = ?, classificacao = 'regra', atualizada_em = ? WHERE descricao_norm = ? AND id <> ? AND classificacao IN ('auto','regra') AND (valor_centavos < 0) = (? < 0)",
      [categoriaId, natureza, motivo, agora, m.descricao_norm, movId, m.valor_centavos],
    );
    outras = r.changes;
  });
  return { outras };
}

export async function esquecerRegra(db: Db, id: number): Promise<void> {
  await db.run('DELETE FROM regras WHERE id = ?', [id]);
  await reclassificar(db);
}

export { normalizar };
