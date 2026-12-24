import { ICONES_CATEGORIA, apagarCategoria, corrigir, criarRegra, esquecerRegra, gravarCategoria, listarRegras } from '../src/core/classificacao/aplicar';
import { exportarJSON, restaurar } from '../src/core/copia';
import { garantirCategorias } from '../src/core/db/categorias-padrao';
import { migrar } from '../src/core/db/migracoes';
import { sincronizar } from '../src/core/sync/sincronizar';
import { ICONES } from '../src/ui/icones';
import { bancoDeTeste } from './banco-de-teste';
import { PluggyDeTeste, tx } from './pluggy-de-teste';

async function comDados() {
  const db = bancoDeTeste();
  await migrar(db);
  await garantirCategorias(db);
  const p = new PluggyDeTeste();
  p.itens.set('i', { id: 'i', status: 'UPDATED', connector: { name: 'Banco' } });
  p.contasPorItem.set('i', [{ id: 'a', type: 'BANK', number: '1', name: 'Conta', balance: 0, itemId: 'i' }]);
  p.txs.set('a', [
    tx({ id: 'u1', description: 'UBER *TRIP HELP.UBER.COM', amount: -23, date: '2026-12-01T15:00:00.000Z' }),
    tx({ id: 'u2', description: 'UBER *EATS PENDING', amount: -51, date: '2026-12-02T15:00:00.000Z' }),
    tx({ id: 'u3', description: 'UBER *EATS PENDING', amount: 51, date: '2026-12-03T15:00:00.000Z' }),
    tx({ id: 'p1', description: 'PIX ENVIADO JOAO DA SILVA', amount: -300, date: '2026-12-04T15:00:00.000Z' }),
    tx({ id: 'p2', description: 'PIX ENVIADO JOAO DA SILVA', amount: -300, date: '2026-11-04T15:00:00.000Z' }),
    tx({ id: 'x1', description: 'LOJA QUALQUER', amount: -80, date: '2026-12-05T15:00:00.000Z' }),
  ]);
  const sync = () => sincronizar(db, p, ['i'], { agora: () => new Date('2026-12-24T15:00:00.000Z'), esperar: async () => {} });
  await sync();
  const de = async (id: string) => (await db.first<{ categoria_id: string; natureza: string; classificacao: string }>('SELECT categoria_id, natureza, classificacao FROM movimentacoes WHERE id = ?', ['m_' + id]))!;
  return { db, p, sync, de };
}

describe('regra por trecho da descrição', () => {
  test('criada na tela de regras: vale para toda descrição que contém o trecho', async () => {
    const { db, de } = await comDados();
    const r = await criarRegra(db, 'Uber *Eats', 'alimentacao');
    expect(r.mudaram).toBe(2);
    expect(await de('u2')).toEqual({ categoria_id: 'alimentacao', natureza: 'despesa', classificacao: 'regra' });
    // O estorno entra na mesma categoria, mas não vira despesa: o sinal decide.
    expect((await de('u3')).natureza).toBe('receita');
    expect((await de('u1')).categoria_id).toBe('transporte');
  });
  test('vale o trecho mais específico', async () => {
    const { db, de } = await comDados();
    await criarRegra(db, 'uber', 'lazer');
    await criarRegra(db, 'uber *eats', 'alimentacao');
    expect((await de('u1')).categoria_id).toBe('lazer');
    expect((await de('u2')).categoria_id).toBe('alimentacao');
  });
  test('criada ao corrigir uma movimentação, e vale para as que chegarem depois', async () => {
    const { db, p, sync, de } = await comDados();
    expect((await corrigir(db, 'm_p1', 'moradia', 'despesa', { contem: 'joao da silva' })).outras).toBe(1);
    expect(await de('p1')).toEqual({ categoria_id: 'moradia', natureza: 'despesa', classificacao: 'manual' });
    expect(await de('p2')).toEqual({ categoria_id: 'moradia', natureza: 'despesa', classificacao: 'regra' });
    p.txs.get('a')!.push(tx({ id: 'p3', description: 'TED JOAO DA SILVA ALUGUEL', amount: -900, date: '2026-12-20T15:00:00.000Z', createdAt: '2026-12-24T16:00:00.000Z' }));
    await sync();
    expect((await de('p3')).categoria_id).toBe('moradia');
  });
  test('trecho curto demais ou que não está na descrição é recusado, e nada muda', async () => {
    const { db, de } = await comDados();
    await expect(criarRegra(db, 'ub', 'lazer')).rejects.toThrow(/pelo menos 3/);
    await expect(corrigir(db, 'm_x1', 'lazer', 'despesa', { contem: 'padaria' })).rejects.toThrow(/não aparece/);
    expect((await de('x1')).classificacao).toBe('auto');
    expect(await listarRegras(db)).toEqual([]);
  });
  test('correção manual nunca é mexida por regra', async () => {
    const { db, de } = await comDados();
    await corrigir(db, 'm_u1', 'educacao', 'despesa', false);
    await criarRegra(db, 'uber', 'lazer');
    expect(await de('u1')).toEqual({ categoria_id: 'educacao', natureza: 'despesa', classificacao: 'manual' });
  });
  test('a lista mostra quantas movimentações cada regra alcança; apagar devolve à classificação automática', async () => {
    const { db, de } = await comDados();
    await criarRegra(db, 'uber', 'lazer');
    await corrigir(db, 'm_x1', 'compras', 'despesa', true);
    const regras = await listarRegras(db);
    expect(regras.map((r) => [r.padrao_norm, r.modo, r.categoria_nome, r.qtd])).toEqual(expect.arrayContaining([['uber', 'contem', 'Lazer', 3], ['loja qualquer', 'igual', 'Compras', 1]]));
    expect((await esquecerRegra(db, regras.find((r) => r.padrao_norm === 'uber')!.id)).mudaram).toBe(3);
    expect(await de('u1')).toEqual({ categoria_id: 'transporte', natureza: 'despesa', classificacao: 'auto' });
    expect((await de('x1')).classificacao).toBe('manual');
  });
  test('regras e categorias próprias viajam na cópia de segurança', async () => {
    const { db, de } = await comDados();
    const id = await gravarCategoria(db, { nome: 'Pets', natureza: 'despesa', cor: '#00a888', icone: 'coracao' });
    await criarRegra(db, 'loja qualquer', id);
    const destino = bancoDeTeste();
    await migrar(destino);
    await restaurar(destino, await exportarJSON(db));
    expect((await listarRegras(destino)).map((r) => [r.padrao_norm, r.modo, r.categoria_nome])).toEqual([['loja qualquer', 'contem', 'Pets']]);
    expect((await de('x1')).categoria_id).toBe(id);
  });
});

describe('categorias da pessoa', () => {
  test('cria, renomeia e usa numa correção', async () => {
    const { db, de } = await comDados();
    const id = await gravarCategoria(db, { nome: '  Pets  ', natureza: 'despesa', cor: '#00a888', icone: 'coracao' });
    await gravarCategoria(db, { id, nome: 'Animais', natureza: 'despesa', cor: '#e76624', icone: 'coracao' });
    expect(await db.first('SELECT nome, cor, natureza, sistema FROM categorias WHERE id = ?', [id])).toEqual({ nome: 'Animais', cor: '#e76624', natureza: 'despesa', sistema: 0 });
    await corrigir(db, 'm_x1', id, 'despesa', true);
    expect((await de('x1')).categoria_id).toBe(id);
  });
  test('nome repetido (mesmo com acento ou maiúscula diferente), vazio ou comprido é recusado', async () => {
    const { db } = await comDados();
    const nova = { natureza: 'despesa' as const, cor: '#00a888', icone: 'coracao' };
    await expect(gravarCategoria(db, { ...nova, nome: 'saude' })).rejects.toThrow(/Já existe/);
    await expect(gravarCategoria(db, { ...nova, nome: ' ' })).rejects.toThrow(/nome/);
    await expect(gravarCategoria(db, { ...nova, nome: 'x'.repeat(31) })).rejects.toThrow(/30/);
    await expect(gravarCategoria(db, { ...nova, nome: 'Pets', cor: 'red' })).rejects.toThrow(/inválido/);
  });
  test('apagar devolve as movimentações à classificação automática e leva regra e orçamento junto', async () => {
    const { db, de } = await comDados();
    const id = await gravarCategoria(db, { nome: 'Corridas', natureza: 'despesa', cor: '#00a888', icone: 'carro' });
    await criarRegra(db, 'uber', id);
    await corrigir(db, 'm_x1', id, 'despesa', false);
    await db.run('INSERT INTO orcamentos (categoria_id, valor_centavos) VALUES (?, 10000)', [id]);
    expect((await apagarCategoria(db, id)).movimentacoes).toBe(4);
    expect(await de('u1')).toEqual({ categoria_id: 'transporte', natureza: 'despesa', classificacao: 'auto' });
    expect((await de('x1')).categoria_id).toBe('outros');
    expect(await listarRegras(db)).toEqual([]);
    expect(await db.all('SELECT * FROM orcamentos')).toEqual([]);
  });
  test('categoria de partida não pode ser alterada nem apagada', async () => {
    const { db } = await comDados();
    await expect(apagarCategoria(db, 'mercado')).rejects.toThrow(/não pode/);
    await expect(gravarCategoria(db, { id: 'mercado', nome: 'Feira', natureza: 'despesa', cor: '#00a888', icone: 'carrinho' })).rejects.toThrow(/não pode/);
  });
  test('todo ícone oferecido existe', () => {
    expect(ICONES_CATEGORIA.filter((i) => !(i in ICONES))).toEqual([]);
  });
});

describe('entradas que não são receita', () => {
  async function cenario() {
    const db = bancoDeTeste();
    await migrar(db);
    await garantirCategorias(db);
    const p = new PluggyDeTeste();
    p.itens.set('i', { id: 'i', status: 'UPDATED', connector: { name: 'Banco' } });
    p.contasPorItem.set('i', [{ id: 'a', type: 'BANK', number: '1', name: 'Conta', balance: 0, itemId: 'i', owner: 'FULANO BELTRANO DE SOUZA LIMA' }]);
    p.txs.set('a', [
      tx({ id: 'e1', description: 'PIX Recebido de Fulano Beltrano d...', amount: 28000, date: '2026-12-01T15:00:00.000Z' }),
      tx({ id: 'e2', description: 'PIX Recebido de Fulano Pereira', amount: 500, date: '2026-12-02T15:00:00.000Z' }),
      tx({ id: 's1', description: 'PIX Enviado para Ciclano Souza', amount: -8500, date: '2026-12-09T15:00:00.000Z' }),
      tx({ id: 's2', description: 'PIX Enviado para Ciclano Souza', amount: -8500, date: '2026-10-01T15:00:00.000Z' }),
      tx({ id: 'd1', description: 'Devol Recebida PIX de Ciclano Souza', amount: 8500, date: '2026-12-11T15:00:00.000Z' }),
      tx({ id: 'd2', description: 'Devol Recebida PIX de Outra Pessoa', amount: 70, date: '2026-12-12T15:00:00.000Z' }),
      tx({ id: 'r1', description: 'PIX Recebido de Ciclano Souza', amount: 592, date: '2026-12-10T15:00:00.000Z' }),
      tx({ id: 'r2', description: 'PIX Recebido de Ciclano Souza', amount: 17922, date: '2026-12-03T15:00:00.000Z' }),
    ]);
    await sincronizar(db, p, ['i'], { agora: () => new Date('2026-12-24T15:00:00.000Z'), esperar: async () => {} });
    const de = async (id: string) => (await db.first<{ natureza: string; motivo_neutro: string | null }>('SELECT natureza, motivo_neutro FROM movimentacoes WHERE id = ?', ['m_' + id]))!;
    return { db, de };
  }
  test('Pix recebido de si mesmo é giro, mesmo com o nome cortado pelo banco; de xará com outro sobrenome, não', async () => {
    const { de } = await cenario();
    expect(await de('e1')).toEqual({ natureza: 'neutro', motivo_neutro: 'transferencia' });
    expect((await de('e2')).natureza).toBe('receita');
  });
  test('"Devol Recebida PIX" não é receita e anula o Pix devolvido, que deixa de contar como despesa', async () => {
    const { de } = await cenario();
    expect(await de('d1')).toEqual({ natureza: 'neutro', motivo_neutro: 'estorno' });
    expect(await de('s1')).toEqual({ natureza: 'neutro', motivo_neutro: 'estorno' });
    // Só o débito próximo é anulado; o de dois meses antes continua despesa. Devolução sem débito igual não anula nada.
    expect((await de('s2')).natureza).toBe('despesa');
    expect(await de('d2')).toEqual({ natureza: 'neutro', motivo_neutro: 'estorno' });
  });
  test('reembolso de alguém: um toque numa entrada vale para as outras da mesma pessoa', async () => {
    const { db, de } = await cenario();
    expect((await de('r1')).natureza).toBe('receita');
    expect((await corrigir(db, 'm_r1', 'a-receber', 'neutro', true)).outras).toBe(1);
    expect(await de('r2')).toEqual({ natureza: 'neutro', motivo_neutro: 'terceiro' });
  });
});

