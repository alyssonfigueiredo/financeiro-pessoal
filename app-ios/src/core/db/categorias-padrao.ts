import type { Db, Natureza } from './tipos';

// Categorias gerais de partida, as mesmas da versão genérica (dadosPadrao em
// src/50-bancos.js). Nenhuma regra pessoal: só nomes e palavras comuns.

interface Padrao {
  id: string;
  nome: string;
  cor: string;
  icone: string;
  natureza: Natureza;
  palavras: string[];
  sistema?: boolean;
}

export const CATEGORIAS_PADRAO: Padrao[] = [
  { id: 'mercado', nome: 'Mercado', cor: '#00a888', icone: 'carrinho', natureza: 'despesa', palavras: ['mercado', 'supermercado', 'atacadao', 'assai', 'carrefour', 'pao de acucar'] },
  { id: 'alimentacao', nome: 'Alimentação', cor: '#e76624', icone: 'talher', natureza: 'despesa', palavras: ['restaurante', 'ifood', 'lanchonete', 'padaria', 'pizzaria', 'cafe'] },
  { id: 'moradia', nome: 'Moradia', cor: '#d28e05', icone: 'home', natureza: 'despesa', palavras: ['aluguel', 'condominio', 'energia', 'enel', 'copel', 'sanepar', 'sabesp', 'internet', 'claro', 'vivo', 'tim', 'gas', 'ultragaz', 'supergasbras', 'conta de luz', 'conta de agua'] },
  { id: 'transporte', nome: 'Transporte', cor: '#338ced', icone: 'carro', natureza: 'despesa', palavras: ['uber', '99app', 'posto', 'combustivel', 'estacionamento', 'pedagio'] },
  { id: 'saude', nome: 'Saúde', cor: '#e24d8b', icone: 'coracao', natureza: 'despesa', palavras: ['farmacia', 'drogaria', 'clinica', 'hospital', 'laboratorio', 'plano de saude'] },
  { id: 'lazer', nome: 'Lazer', cor: '#9887ef', icone: 'filme', natureza: 'despesa', palavras: ['cinema', 'teatro', 'show', 'ingresso', 'sympla', 'ticketmaster'] },
  { id: 'assinaturas', nome: 'Assinaturas', cor: '#12a5b8', icone: 'repete', natureza: 'despesa', palavras: ['netflix', 'spotify', 'youtube', 'amazon prime', 'disney', 'hbo', 'apple.com', 'google'] },
  { id: 'compras', nome: 'Compras', cor: '#0aac23', icone: 'sacola', natureza: 'despesa', palavras: ['amazon', 'mercado livre', 'shopee', 'magalu', 'shein', 'aliexpress'] },
  { id: 'educacao', nome: 'Educação', cor: '#6f7df2', icone: 'livro', natureza: 'despesa', palavras: ['curso', 'escola', 'faculdade', 'livro', 'udemy'] },
  { id: 'seguros', nome: 'Seguros', cor: '#8e99a8', icone: 'escudo', natureza: 'despesa', palavras: ['seguro', 'allianz', 'porto seguro', 'tokio marine'] },
  { id: 'outros', nome: 'Outros', cor: '#8e99a8', icone: 'etiqueta', natureza: 'despesa', palavras: [], sistema: true },
  { id: 'receita', nome: 'Receita', cor: '#4be3a6', icone: 'entra', natureza: 'receita', palavras: ['salario'], sistema: true },
  { id: 'investimentos', nome: 'Investimentos', cor: '#4be3a6', icone: 'sobe', natureza: 'neutro', palavras: [], sistema: true },
  { id: 'emprestimo', nome: 'Empréstimo', cor: '#8e99a8', icone: 'banco', natureza: 'neutro', palavras: [], sistema: true },
  { id: 'a-receber', nome: 'A receber', cor: '#8e99a8', icone: 'pessoas', natureza: 'neutro', palavras: [], sistema: true },
  { id: 'cartao', nome: 'Cartão', cor: '#8e99a8', icone: 'cartao', natureza: 'neutro', palavras: [], sistema: true },
  { id: 'transferencia', nome: 'Entre contas', cor: '#8e99a8', icone: 'neutro', natureza: 'neutro', palavras: [], sistema: true },
];

/** Garante as categorias de partida. Não toca em categoria que a pessoa já alterou. */
export async function garantirCategorias(db: Db): Promise<void> {
  await db.transacao(async () => {
    let ordem = 0;
    for (const c of CATEGORIAS_PADRAO) {
      await db.run(
        `INSERT OR IGNORE INTO categorias (id, nome, cor, icone, natureza, palavras, sistema, ordem)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [c.id, c.nome, c.cor, c.icone, c.natureza, JSON.stringify(c.palavras), c.sistema ? 1 : 0, ordem++],
      );
      // Palavras novas de uma versão mais recente do app chegam a quem ainda tem a lista de partida antiga.
      const atual = await db.first<{ palavras: string }>('SELECT palavras FROM categorias WHERE id = ?', [c.id]);
      const tem = atual ? (JSON.parse(atual.palavras) as string[]) : [];
      if (tem.length < c.palavras.length && tem.every((x) => c.palavras.includes(x))) await db.run('UPDATE categorias SET palavras = ? WHERE id = ?', [JSON.stringify(c.palavras), c.id]);
    }
  });
}
