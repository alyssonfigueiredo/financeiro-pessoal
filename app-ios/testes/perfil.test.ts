import { listarRegras } from '../src/core/classificacao/aplicar';
import { listarContas, resumoMes } from '../src/core/consultas';
import { garantirCategorias } from '../src/core/db/categorias-padrao';
import { migrar } from '../src/core/db/migracoes';
import { aplicarPerfil, lerPerfil } from '../src/core/perfil';
import { lerValores } from '../src/core/valores';
import { sincronizar } from '../src/core/sync/sincronizar';
import { bancoDeTeste } from './banco-de-teste';
import { PluggyDeTeste, tx } from './pluggy-de-teste';

// Perfil de uma pessoa inventada. Nenhum perfil real entra no repositório.
const PERFIL = {
  formato: 'financeiro-pessoal-perfil',
  versao: 1,
  nome: 'Exemplo',
  categorias: [
    { nome: 'Terapia', tipo: 'despesa' },
    { nome: 'Do Beltrano', tipo: 'neutro' },
    { nome: 'Pix de pessoas', tipo: 'neutro' },
  ],
  contas: [
    { final: '9999', nome: 'Cartão do Beltrano', minha: false },
    { final: '0000', minha: false },
  ],
  regras: [
    { contem: 'pix recebido', categoria: 'Pix de pessoas', sentido: 'entrada', reserva: true },
    { contem: 'beltrano', categoria: 'Do Beltrano' },
    { contem: 'ciclano', categoria: 'Compras', trata: 'abate' },
    { contem: 'fulana', categoria: 'Receita', trata: 'receita' },
    { contem: 'doutora exemplo', categoria: 'Terapia' },
    { categoria: 'Lazer', sentido: 'saida', onde: 'conta', valores: [60, 120] },
  ],
  orcamentos: [{ categoria: 'Terapia', valor: 1000 }],
  excecoes: [
    { data: '2026-12-18', valor: 500, contem: 'beltrano', categoria: 'Receita', trata: 'receita' },
    { data: '2026-11-01', valor: 1, categoria: 'Receita' },
  ],
};

async function cenario() {
  const db = bancoDeTeste();
  await migrar(db);
  await garantirCategorias(db);
  const p = new PluggyDeTeste();
  p.itens.set('i', { id: 'i', status: 'UPDATED', connector: { name: 'Banco' } });
  p.contasPorItem.set('i', [
    { id: 'a', type: 'BANK', number: '1', name: 'Conta', balance: 0, itemId: 'i' },
    { id: 'k', type: 'CREDIT', number: '9999', name: 'Cartão', balance: 10, itemId: 'i' },
  ]);
  const dia = (d: number) => '2026-12-' + String(d).padStart(2, '0') + 'T15:00:00.000Z';
  p.txs.set('a', [
    tx({ id: 'e1', description: 'PIX Recebido de Beltrano Souza', amount: 300, date: dia(2) }),
    tx({ id: 'e2', description: 'PIX Recebido de Ciclano Lima', amount: 150, date: dia(3) }),
    tx({ id: 'e3', description: 'PIX Recebido de Fulana Reis', amount: 60, date: dia(4) }),
    tx({ id: 'e4', description: 'PIX Recebido de Desconhecido', amount: 40, date: dia(5) }),
    tx({ id: 'e5', description: 'PIX Recebido de Beltrano Souza', amount: 500, date: dia(18) }),
    tx({ id: 's1', description: 'PIX Enviado Doutora Exemplo', amount: -250, date: dia(6) }),
    tx({ id: 's2', description: 'LOJA QUALQUER', amount: -400, date: dia(7) }),
    tx({ id: 's3', description: 'PIX Enviado para Beltrano Souza', amount: -80, date: dia(8) }),
    tx({ id: 's4', description: 'Pessoa Qualquer da Silva', amount: -60, date: dia(10) }),
    tx({ id: 'e6', description: 'PIX - Recebido 07/12 17:38 0278475', amount: 650, date: dia(7) }),
    tx({ id: 'e7', description: 'Transferência recebida', amount: 70, date: dia(12), paymentData: { payer: { name: 'Beltrano Souza' } } }),
    tx({ id: 's7', description: 'Pagamento Fatura de Gás Ultragaz - 123', amount: -116.22, date: dia(10) }),
    tx({ id: 's5', description: 'PIX Enviado para Grupo', amount: -61, date: dia(10) }),
    tx({ id: 's6', description: 'PIX Enviado para Beltrano Souza', amount: -120, date: dia(11) }),
  ]);
  p.txs.set('k', [tx({ id: 'k1', description: 'RESTAURANTE', amount: 90, type: 'DEBIT', date: dia(9) }), tx({ id: 'k2', description: 'LOJA DE SESSENTA', amount: 60, type: 'DEBIT', date: dia(9) })]);
  await sincronizar(db, p, ['i'], { agora: () => new Date('2026-12-24T15:00:00.000Z'), esperar: async () => {} });
  const de = async (id: string) => (await db.first<{ categoria: string; natureza: string; classificacao: string }>('SELECT k.nome AS categoria, m.natureza, m.classificacao FROM movimentacoes m JOIN categorias k ON k.id = m.categoria_id WHERE m.id = ?', ['m_' + id]))!;
  return { db, de };
}

describe('perfil importado', () => {
  test('aplica categorias, regras, orçamentos, contas e exceções, e os totais saem das movimentações', async () => {
    const { db, de } = await cenario();
    const antes = await resumoMes(db, '2026-12');
    expect(antes.receitas).toBe(105000 + 65000 + 7000);
    const r = await aplicarPerfil(db, lerPerfil(JSON.stringify(PERFIL)));
    expect(r).toMatchObject({ categoriasCriadas: 3, regras: 6, orcamentos: 1, contas: 1, excecoes: 1 });
    expect(r.pendencias).toHaveLength(2); // cartão final 0000 e a exceção de novembro não existem ainda

    expect(await de('e1')).toMatchObject({ categoria: 'Do Beltrano', natureza: 'neutro' }); // regra normal vence a de reserva, mesmo mais curta
    expect(await de('e2')).toMatchObject({ categoria: 'Compras', natureza: 'despesa' }); // reembolso abate a despesa
    expect(await de('e3')).toMatchObject({ categoria: 'Receita', natureza: 'receita' });
    expect(await de('e4')).toMatchObject({ categoria: 'Pix de pessoas', natureza: 'neutro' }); // reserva: ninguém mais bateu
    expect(await de('e5')).toMatchObject({ categoria: 'Receita', natureza: 'receita', classificacao: 'manual' }); // exceção pontual
    expect(await de('s1')).toMatchObject({ categoria: 'Terapia', natureza: 'despesa' });
    expect(await de('s3')).toMatchObject({ categoria: 'Do Beltrano', natureza: 'neutro' });
    expect(await de('s4')).toMatchObject({ categoria: 'Lazer', natureza: 'despesa' }); // regra só por valor, sem trecho
    expect(await de('e6')).toMatchObject({ categoria: 'Pix de pessoas', natureza: 'neutro' }); // "PIX - Recebido": a pontuação não atrapalha
    expect(await de('e7')).toMatchObject({ categoria: 'Do Beltrano', natureza: 'neutro' }); // o nome veio só na contraparte
    expect(await de('s7')).toMatchObject({ categoria: 'Moradia', natureza: 'despesa' }); // conta de gás
    expect((await de('s5')).categoria).not.toBe('Lazer'); // outro valor não entra
    expect(await de('s6')).toMatchObject({ categoria: 'Do Beltrano' }); // o nome (trecho mais longo) vence o valor

    const m = await resumoMes(db, '2026-12');
    expect(m.receitas).toBe(6000 + 50000);
    expect(m.despesas).toBe(25000 + 40000 - 15000 + 6000 + 6100 + 11622); // terapia + loja - reembolso; o cartão do Beltrano ficou fora
    const regraValor = (await listarRegras(db)).find((x) => x.valores)!;
    expect(regraValor).toMatchObject({ padrao_norm: '', onde: 'conta', sentido: 'saida', qtd: 2 }); // os dois Pix em conta; a compra de R$ 60 no cartão não conta
    const cartao = (await listarContas(db)).find((c) => c.numero_mascarado === '9999')!;
    expect(cartao).toMatchObject({ nome: 'Cartão do Beltrano', no_total: 0, confirmada: 1 });
    expect((await db.first<{ v: number }>("SELECT o.valor_centavos AS v FROM orcamentos o JOIN categorias k ON k.id = o.categoria_id WHERE k.nome = 'Terapia'"))!.v).toBe(100000);
  });

  test('importar duas vezes não duplica nada', async () => {
    const { db } = await cenario();
    await aplicarPerfil(db, lerPerfil(JSON.stringify(PERFIL)));
    const r = await aplicarPerfil(db, lerPerfil(JSON.stringify(PERFIL)));
    expect(r.categoriasCriadas).toBe(0);
    expect(await listarRegras(db)).toHaveLength(6);
  });

  test('erro no meio não deixa nada pela metade', async () => {
    const { db } = await cenario();
    const ruim = { ...PERFIL, regras: [...PERFIL.regras, { contem: 'qualquer', categoria: 'Categoria Que Não Existe' }] };
    await expect(aplicarPerfil(db, lerPerfil(JSON.stringify(ruim)))).rejects.toThrow(/Categoria Que Não Existe/);
    expect(await listarRegras(db)).toHaveLength(0);
    expect((await db.first<{ n: number }>("SELECT COUNT(*) AS n FROM categorias WHERE id LIKE 'u_%'"))!.n).toBe(0);
    expect((await listarContas(db)).find((c) => c.numero_mascarado === '9999')!.no_total).toBe(1);
  });

  test('texto que não é perfil é recusado com mensagem clara', () => {
    expect(() => lerPerfil('oi')).toThrow(/não é um perfil/);
    expect(() => lerPerfil('{"formato":"outro"}')).toThrow(/não é um perfil/);
    expect(() => lerPerfil(JSON.stringify({ ...PERFIL, regras: [{ contem: 'ab', categoria: 'Compras' }] }))).toThrow(/pelo menos 3/);
    expect(() => lerPerfil(JSON.stringify({ ...PERFIL, orcamentos: [{ categoria: 'Compras', valor: '100' }] }))).toThrow(/número em reais/);
    expect(() => lerPerfil(JSON.stringify({ ...PERFIL, contas: [{ final: '12' }] }))).toThrow(/4 últimos/);
  });
});

describe('valores digitados na tela de regras', () => {
  test('aceita o jeito brasileiro de escrever e recusa o que não é valor', () => {
    expect(lerValores('60, 120')).toEqual([6000, 12000]);
    expect(lerValores('R$ 1.200,50; 30')).toEqual([120050, 3000]);
    expect(lerValores('8,70')).toEqual([870]);
    expect(lerValores('')).toEqual([]);
    expect(lerValores('abc')).toBeNull();
    expect(lerValores('0')).toBeNull();
  });
});
