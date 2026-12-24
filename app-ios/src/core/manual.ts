import type { Db, Natureza } from './db/tipos';
import { normalizar } from './texto';

// Lançamento feito à mão: dinheiro vivo, ou qualquer coisa que o banco não traz.
// Vai sempre para uma conta manual, para nunca duplicar o que a sincronização importa.

const novoId = (prefixo: string) => prefixo + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export interface ContaManual {
  id: string;
  nome: string;
}

export async function contasManuais(db: Db): Promise<ContaManual[]> {
  return db.all<ContaManual>("SELECT id, nome FROM contas WHERE tipo = 'manual' ORDER BY ordem, nome");
}

/** Acha a conta manual pelo nome, ou cria. */
export async function contaManual(db: Db, nomeBruto = 'Dinheiro'): Promise<string> {
  const nome = nomeBruto.trim().replace(/\s+/g, ' ');
  if (nome.length < 2 || nome.length > 30) throw new Error('O nome da conta precisa ter de 2 a 30 letras');
  const ja = (await contasManuais(db)).find((c) => normalizar(c.nome) === normalizar(nome));
  if (ja) return ja.id;
  const id = novoId('man_');
  const ordem = (await db.first<{ n: number }>('SELECT COALESCE(MAX(ordem), -1) + 1 AS n FROM contas'))!.n;
  await db.run("INSERT INTO contas (id, tipo, nome, no_total, confirmada, ordem) VALUES (?, 'manual', ?, 1, 1, ?)", [id, nome, ordem]);
  return id;
}

export interface NovoLancamento {
  /** Sempre positivo: o tipo decide o sinal. */
  valor_centavos: number;
  tipo: 'despesa' | 'receita';
  descricao: string;
  data: string;
  categoriaId: string;
  /** Conta manual. Sem ela, vai para "Dinheiro". */
  contaId?: string;
}

export async function lancar(db: Db, n: NovoLancamento): Promise<string> {
  const descricao = n.descricao.trim().replace(/\s+/g, ' ');
  if (!(n.valor_centavos > 0) || !Number.isInteger(n.valor_centavos)) throw new Error('Informe um valor maior que zero');
  if (descricao.length < 2) throw new Error('Escreva uma descrição');
  if (descricao.length > 80) throw new Error('A descrição pode ter até 80 letras');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(n.data)) throw new Error('Data inválida');
  const cat = await db.first<{ natureza: Natureza }>('SELECT natureza FROM categorias WHERE id = ?', [n.categoriaId]);
  if (!cat) throw new Error('Escolha uma categoria');
  if (cat.natureza !== 'neutro' && cat.natureza !== n.tipo) throw new Error(n.tipo === 'despesa' ? 'Esta categoria é de receita' : 'Esta categoria é de despesa');
  return db.transacao(async () => {
    const contaId = n.contaId ?? (await contaManual(db));
    const conta = await db.first<{ tipo: string }>('SELECT tipo FROM contas WHERE id = ?', [contaId]);
    if (conta?.tipo !== 'manual') throw new Error('Lançamento manual só entra em conta manual');
    const id = novoId('mm_');
    const agora = new Date().toISOString();
    const natureza: Natureza = cat.natureza === 'neutro' ? 'neutro' : n.tipo;
    const motivos: Record<string, string> = { cartao: 'fatura', investimentos: 'investimento', emprestimo: 'emprestimo', 'a-receber': 'terceiro', transferencia: 'transferencia' };
    await db.run(
      `INSERT INTO movimentacoes (id, conta_id, chave_dedup, data, descricao, descricao_norm, valor_centavos, natureza, motivo_neutro, categoria_id, origem, classificacao, criada_em, atualizada_em)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'manual', 'manual', ?, ?)`,
      [id, contaId, 'manual:' + id, n.data, descricao, normalizar(descricao), n.tipo === 'despesa' ? -n.valor_centavos : n.valor_centavos, natureza, natureza === 'neutro' ? (motivos[n.categoriaId] ?? 'terceiro') : null, n.categoriaId, agora, agora],
    );
    return id;
  });
}

/** Apaga um lançamento manual (e a divisão dele, se houver). O que veio do banco não se apaga. */
export async function apagarLancamento(db: Db, id: string): Promise<void> {
  const m = await db.first<{ origem: string }>('SELECT origem FROM movimentacoes WHERE id = ?', [id]);
  if (!m) throw new Error('Movimentação não encontrada');
  if (m.origem !== 'manual') throw new Error('Só o que você lançou à mão pode ser apagado');
  await db.transacao(async () => {
    await db.run('DELETE FROM divisoes WHERE movimentacao_id = ?', [id]);
    await db.run('DELETE FROM movimentacoes WHERE id = ?', [id]);
  });
}
