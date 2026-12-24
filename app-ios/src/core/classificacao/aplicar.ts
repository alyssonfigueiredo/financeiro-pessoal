import type { Db, MotivoNeutro, Natureza } from '../db/tipos';
import { diasEntre } from '../datas';
import { normalizar } from '../texto';
import { type RegraDaPessoa, type Sentido, alvoDaRegra, classificar, regraBate, ehDevolucao, ehParDebitoCredito, extrairParcela, pareceTransferencia, raizDescricao, type Anterior, type Contexto, type MovClassificavel } from './regras';

interface Linha {
  id: string;
  conta_id: string;
  eh_cartao: number;
  descricao: string;
  contraparte: string | null;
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
  id: l.id, contaId: l.conta_id, ehCartao: l.eh_cartao === 1, descricao: l.descricao, contraparte: l.contraparte, valor: l.valor_centavos, data: l.data,
  categoriaFonte: l.categoria_fonte, operacao: l.operacao, parcelaNum: l.parcela_num, parcelaTotal: l.parcela_total, tipoPagamento: l.tipo_pagamento, dataCompra: l.data_compra,
});

interface RegraBd {
  id: number;
  padrao_norm: string;
  sentido: Sentido;
  onde: '' | 'conta' | 'cartao';
  categoria_id: string;
  natureza: Natureza | null;
  modo: string;
  peso: number;
  valores: string | null;
}
const lerRegras = (db: Db) => db.all<RegraBd>('SELECT id, padrao_norm, sentido, onde, categoria_id, natureza, modo, peso, valores FROM regras');
const paraRegra = (r: RegraBd): RegraDaPessoa => ({ padrao: r.padrao_norm, contem: r.modo === 'contem', sentido: r.sentido, onde: r.onde, categoria: r.categoria_id, natureza: r.natureza, peso: r.peso, valores: r.valores ? (JSON.parse(r.valores) as number[]) : null });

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
    `SELECT m.id, m.conta_id, (c.tipo = 'cartao') AS eh_cartao, m.descricao, m.contraparte, m.valor_centavos, m.data, m.categoria_fonte,
            m.operacao, m.parcela_num, m.parcela_total, m.tipo_pagamento, m.data_compra,
            m.categoria_id, m.natureza, m.motivo_neutro, m.classificacao, m.origem
       FROM movimentacoes m JOIN contas c ON c.id = m.conta_id
      WHERE m.origem <> 'demo' AND c.no_total = 1
      ORDER BY m.data, m.id`,
  );
  const cats = await db.all<{ id: string; palavras: string }>('SELECT id, palavras FROM categorias ORDER BY ordem');
  const regrasBd = await lerRegras(db);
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
    regras: regrasBd.map(paraRegra),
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

  // Devolução em conta anula o débito que ela devolve: mesmo valor, mesma conta, até 30 dias
  // antes. Sem isso o gasto devolvido continuaria contando como despesa.
  const devolvidos = new Set<string>();
  for (const credito of automaticas) {
    if (credito.valor_centavos <= 0 || credito.eh_cartao === 1 || emPar.has(credito.id) || !ehDevolucao({ descricao: credito.descricao, operacao: credito.operacao })) continue;
    const cand = (porValor.get(credito.valor_centavos) ?? []).filter(
      (x) => x.valor_centavos < 0 && x.conta_id === credito.conta_id && !emPar.has(x.id) && !devolvidos.has(x.id) && (x.classificacao === 'auto' || x.classificacao === 'regra') && x.data <= credito.data && diasEntre(x.data, credito.data) <= 30,
    );
    if (cand.length) devolvidos.add(cand[cand.length - 1].id); // o mais recente antes da devolução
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
      if (devolvidos.has(l.id) && !regraManda) {
        natureza = 'neutro';
        motivo = 'estorno';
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

export const TRECHO_MINIMO = 3;

/**
 * Correção feita pela pessoa. Com `ensinar` verdadeiro, vira regra para toda
 * movimentação de mesma descrição, presente e futura. Com `ensinar.contem`,
 * a regra vale para toda descrição que contenha aquele trecho.
 */
export async function corrigir(db: Db, movId: string, categoriaId: string, natureza: Natureza, ensinar: boolean | { contem: string }): Promise<{ outras: number }> {
  const m = await db.first<{ descricao_norm: string; valor_centavos: number }>('SELECT descricao_norm, valor_centavos FROM movimentacoes WHERE id = ?', [movId]);
  if (!m) throw new Error('Movimentação não encontrada');
  const cat = await db.first<{ natureza: Natureza }>('SELECT natureza FROM categorias WHERE id = ?', [categoriaId]);
  if (!cat) throw new Error('Categoria não encontrada');
  const trecho = typeof ensinar === 'object' ? normalizar(ensinar.contem) : null;
  if (trecho !== null && trecho !== m.descricao_norm) {
    if (trecho.length < TRECHO_MINIMO) throw new Error('O trecho precisa ter pelo menos ' + TRECHO_MINIMO + ' letras');
    if (!m.descricao_norm.includes(trecho)) throw new Error('O trecho não aparece na descrição desta movimentação');
  }
  const porTrecho = trecho !== null && trecho !== m.descricao_norm;
  const agora = new Date().toISOString();
  const motivos: Record<string, MotivoNeutro> = { cartao: 'fatura', investimentos: 'investimento', emprestimo: 'emprestimo', 'a-receber': 'terceiro', transferencia: 'transferencia' };
  const motivo = natureza === 'neutro' ? (motivos[categoriaId] ?? 'transferencia') : null;
  let outras = 0;
  await db.transacao(async () => {
    await db.run("UPDATE movimentacoes SET categoria_id = ?, natureza = ?, motivo_neutro = ?, classificacao = 'manual', pendente_revisao = 0, atualizada_em = ? WHERE id = ?", [categoriaId, natureza, motivo, agora, movId]);
    if (!ensinar) return;
    if (porTrecho) {
      outras = (await gravarRegra(db, trecho, 'contem', categoriaId, movId)).mudaram;
      return;
    }
    await db.run(
      `INSERT INTO regras (padrao_norm, contraparte, categoria_id, natureza, mov_origem_id, criada_em, modo) VALUES (?, '', ?, ?, ?, ?, 'igual')
       ON CONFLICT(padrao_norm, contraparte) DO UPDATE SET categoria_id = excluded.categoria_id, natureza = excluded.natureza, mov_origem_id = excluded.mov_origem_id, modo = 'igual'`,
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

export interface OpcoesRegra {
  /** Só entradas ou só saídas. */
  sentido?: Sentido;
  /** 'abate': entrada que diminui a despesa da categoria (reembolso de um gasto seu). */
  trata?: 'abate' | 'receita' | 'neutro';
  /** Regra de reserva: só vale quando nenhuma outra bate. */
  reserva?: boolean;
  /** Só para estes valores, em centavos e sem sinal. */
  valores?: number[];
  /** Só em conta ou só em cartão de crédito. */
  onde?: '' | 'conta' | 'cartao';
}

async function inserirRegra(db: Db, padrao: string, modo: 'igual' | 'contem', categoriaId: string, movId: string | null, o: OpcoesRegra = {}): Promise<void> {
  const cat = await db.first<{ natureza: Natureza }>('SELECT natureza FROM categorias WHERE id = ?', [categoriaId]);
  if (!cat) throw new Error('Categoria não encontrada');
  if (o.trata === 'abate' && cat.natureza !== 'despesa') throw new Error('Só uma categoria de despesa pode ser abatida');
  // Categoria de despesa ou receita: o sinal de cada movimentação decide (um estorno não vira despesa).
  const natureza: Natureza | null = o.trata === 'abate' ? 'despesa' : o.trata === 'receita' ? 'receita' : o.trata === 'neutro' || cat.natureza === 'neutro' ? 'neutro' : null;
  const sentido: Sentido = o.trata === 'abate' || o.trata === 'receita' ? 'entrada' : (o.sentido ?? '');
  const valores = [...new Set(o.valores ?? [])].sort((x, y) => x - y);
  const onde = o.onde ?? '';
  // Chave que distingue regras de mesmo trecho. Vazia para a regra simples.
  const chave = sentido || onde || valores.length ? sentido + '|' + onde + '|' + valores.join(',') : '';
  await db.run(
    `INSERT INTO regras (padrao_norm, contraparte, categoria_id, natureza, mov_origem_id, criada_em, modo, peso, valores, sentido, onde) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(padrao_norm, contraparte) DO UPDATE SET categoria_id = excluded.categoria_id, natureza = excluded.natureza, mov_origem_id = excluded.mov_origem_id, modo = excluded.modo, peso = excluded.peso`,
    [padrao, chave, categoriaId, natureza, movId, new Date().toISOString(), modo, o.reserva ? -1 : 0, valores.length ? JSON.stringify(valores) : null, sentido, onde],
  );
}

/** Trecho da regra já normalizado. Pode ser vazio quando a regra tem valores. */
function trechoValido(bruto: string, o: OpcoesRegra): string {
  const trecho = normalizar(bruto);
  if (!trecho && o.valores?.length) return '';
  if (trecho.length < TRECHO_MINIMO) throw new Error(bruto.trim() ? 'O trecho "' + bruto.trim() + '" precisa ter pelo menos ' + TRECHO_MINIMO + ' letras' : 'Escreva um trecho da descrição ou informe os valores');
  return trecho;
}

async function gravarRegra(db: Db, padrao: string, modo: 'igual' | 'contem', categoriaId: string, movId: string | null, o: OpcoesRegra = {}): Promise<ResultadoReclassificacao> {
  await inserirRegra(db, padrao, modo, categoriaId, movId, o);
  return reclassificar(db);
}

/** Várias regras de uma vez (perfil importado): reclassifica uma vez só, no fim, por quem chama. */
export async function inserirRegraPorTrecho(db: Db, trechoBruto: string, categoriaId: string, o: OpcoesRegra = {}): Promise<void> {
  await inserirRegra(db, trechoValido(trechoBruto, o), 'contem', categoriaId, null, o);
}

/** Regra criada direto na tela de regras: "toda descrição que contém X vai para a categoria Y". */
export async function criarRegra(db: Db, trechoBruto: string, categoriaId: string, o: OpcoesRegra = {}): Promise<{ mudaram: number }> {
  const trecho = trechoValido(trechoBruto, o);
  return db.transacao(async () => ({ mudaram: (await gravarRegra(db, trecho, 'contem', categoriaId, null, o)).mudaram }));
}

export interface LinhaRegra {
  id: number;
  padrao_norm: string;
  modo: 'igual' | 'contem';
  categoria_id: string;
  categoria_nome: string;
  categoria_cor: string;
  categoria_icone: string;
  /** '' (qualquer), 'entrada' ou 'saida'. */
  sentido: Sentido;
  onde: '' | 'conta' | 'cartao';
  natureza: Natureza | null;
  peso: number;
  /** Lista JSON de centavos, ou nulo. */
  valores: string | null;
  /** Movimentações que hoje estão classificadas por esta regra ou batem com ela. */
  qtd: number;
}

export async function listarRegras(db: Db): Promise<LinhaRegra[]> {
  const linhas = await db.all<Omit<LinhaRegra, 'qtd'>>(
    `SELECT r.id, r.padrao_norm, r.modo, r.categoria_id, k.nome AS categoria_nome, k.cor AS categoria_cor, k.icone AS categoria_icone,
            r.sentido, r.onde, r.natureza, r.peso, r.valores
       FROM regras r JOIN categorias k ON k.id = r.categoria_id
      ORDER BY r.peso DESC, r.criada_em DESC, r.id DESC`,
  );
  // Conta com a mesma função que classifica, para o número da tela ser o que a regra pega de fato.
  const movs = (await db.all<{ descricao: string; contraparte: string | null; valor_centavos: number; eh_cartao: number }>("SELECT m.descricao, m.contraparte, m.valor_centavos, (c.tipo = 'cartao') AS eh_cartao FROM movimentacoes m JOIN contas c ON c.id = m.conta_id WHERE m.origem <> 'demo'")).map((m) =>
    alvoDaRegra({ descricao: m.descricao, contraparte: m.contraparte, valor: m.valor_centavos, ehCartao: m.eh_cartao === 1 }),
  );
  const regras = new Map((await lerRegras(db)).map((r) => [r.id, paraRegra(r)]));
  return linhas.map((l) => ({ ...l, qtd: movs.filter((m) => regraBate(regras.get(l.id)!, m)).length }));
}

/** Apaga a regra. O que ela classificou volta para a classificação automática; correção manual fica. */
export async function esquecerRegra(db: Db, id: number): Promise<{ mudaram: number }> {
  return db.transacao(async () => {
    await db.run('DELETE FROM regras WHERE id = ?', [id]);
    return { mudaram: (await reclassificar(db)).mudaram };
  });
}

/* ---------- categorias da pessoa ---------- */

export const CORES_CATEGORIA = ['#00a888', '#e76624', '#d28e05', '#338ced', '#e24d8b', '#9887ef', '#12a5b8', '#0aac23', '#6f7df2', '#8e99a8'];
export const ICONES_CATEGORIA = ['etiqueta', 'carrinho', 'talher', 'home', 'carro', 'coracao', 'filme', 'repete', 'sacola', 'livro', 'escudo', 'aviao', 'pizza', 'moeda', 'pessoa', 'pessoas', 'celular', 'camera', 'sol', 'raio', 'bandeira', 'grafico'];

/** Categoria criada pela pessoa tem id começando com "u_"; as de partida não podem ser apagadas. */
export const ehCategoriaDaPessoa = (id: string) => id.startsWith('u_');

export async function gravarCategoria(db: Db, c: { id?: string; nome: string; natureza: Natureza; cor: string; icone: string }): Promise<string> {
  const nome = c.nome.trim().replace(/\s+/g, ' ');
  if (nome.length < 2) throw new Error('Dê um nome para a categoria');
  if (nome.length > 30) throw new Error('O nome pode ter até 30 letras');
  if (!CORES_CATEGORIA.includes(c.cor) || !ICONES_CATEGORIA.includes(c.icone)) throw new Error('Cor ou ícone inválido');
  const repetida = (await db.all<{ id: string; nome: string }>('SELECT id, nome FROM categorias')).find((k) => normalizar(k.nome) === normalizar(nome) && k.id !== c.id);
  if (repetida) throw new Error('Já existe uma categoria com esse nome');
  if (c.id) {
    if (!ehCategoriaDaPessoa(c.id)) throw new Error('Esta categoria não pode ser alterada');
    // A natureza não muda depois de criada: mudaria o sentido de tudo o que já está nela.
    await db.run('UPDATE categorias SET nome = ?, cor = ?, icone = ? WHERE id = ?', [nome, c.cor, c.icone, c.id]);
    return c.id;
  }
  const id = 'u_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const ordem = (await db.first<{ o: number }>('SELECT COALESCE(MAX(ordem), 0) + 1 AS o FROM categorias'))?.o ?? 100;
  await db.run("INSERT INTO categorias (id, nome, cor, icone, natureza, palavras, sistema, ordem) VALUES (?, ?, ?, ?, ?, '[]', 0, ?)", [id, nome, c.cor, c.icone, c.natureza, ordem]);
  return id;
}

/** Apaga a categoria. Regras e orçamento dela vão junto; as movimentações voltam para a classificação automática. */
export async function apagarCategoria(db: Db, id: string): Promise<{ movimentacoes: number }> {
  if (!ehCategoriaDaPessoa(id)) throw new Error('Esta categoria não pode ser apagada');
  return db.transacao(async () => {
    const natureza = (await db.first<{ natureza: Natureza }>('SELECT natureza FROM categorias WHERE id = ?', [id]))?.natureza;
    const destino = natureza === 'receita' ? 'receita' : 'outros';
    const r = await db.run("UPDATE movimentacoes SET categoria_id = ?, classificacao = 'auto', atualizada_em = ? WHERE categoria_id = ?", [destino, new Date().toISOString(), id]);
    await db.run('UPDATE recorrencias SET categoria_id = ? WHERE categoria_id = ?', [destino, id]);
    await db.run('DELETE FROM categorias WHERE id = ?', [id]);
    await reclassificar(db);
    return { movimentacoes: r.changes };
  });
}

export { normalizar };
