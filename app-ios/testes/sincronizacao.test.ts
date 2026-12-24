import { confirmarConta, renomearConta, resumoMes, listarContas, listarConexoes } from '../src/core/consultas';
import { corrigir, reclassificar } from '../src/core/classificacao/aplicar';
import { garantirCategorias } from '../src/core/db/categorias-padrao';
import { lerConfig } from '../src/core/db/config';
import { migrar } from '../src/core/db/migracoes';
import { ErroPluggy } from '../src/core/pluggy/cliente';
import { diaBrasil, ehOutroTitular, mapear, proximaTentativa, removerConexao, sincronizar } from '../src/core/sync/sincronizar';
import { bancoDeTeste } from './banco-de-teste';
import { PluggyDeTeste, tx } from './pluggy-de-teste';

const ITEM = 'item-1';
const AGORA = '2026-12-24T15:00:00.000Z';
const d = (dia: string) => dia + 'T03:00:00.000Z';

async function cenario() {
  const db = bancoDeTeste();
  await migrar(db);
  await garantirCategorias(db);
  const p = new PluggyDeTeste();
  p.itens.set(ITEM, { id: ITEM, status: 'UPDATED', executionStatus: 'SUCCESS', connector: { name: 'Banco Exemplo' }, lastUpdatedAt: '2026-12-24T09:00:00.000Z', consentExpiresAt: '2027-06-01T00:00:00.000Z' });
  p.contasPorItem.set(ITEM, [
    { id: 'acc-cc', type: 'BANK', subtype: 'CHECKING_ACCOUNT', number: '0001/12345-6', name: 'Conta Corrente', balance: 1500.5, itemId: ITEM, owner: 'Pessoa Exemplo', taxNumber: '111.111.111-11' },
    { id: 'acc-card', type: 'CREDIT', subtype: 'CREDIT_CARD', number: '4581', name: 'Cartão Exemplo', balance: 820.3, itemId: ITEM, owner: 'Pessoa Exemplo', taxNumber: '111.111.111-11', creditData: { brand: 'VISA', creditLimit: 5000, availableCreditLimit: 4179.7, balanceCloseDate: '2027-01-03T03:00:00.000Z', balanceDueDate: '2027-01-10T03:00:00.000Z', holderType: 'MAIN' } },
  ]);
  p.txs.set('acc-cc', [
    tx({ description: 'SALARIO EMPRESA', amount: 5000, date: d('2026-12-05') }),
    tx({ description: 'ALUGUEL', amount: -1800, date: d('2026-12-06') }),
    tx({ description: 'SUPERMERCADO BOM', amount: -350.4, date: d('2026-12-08') }),
    tx({ description: 'PAGAMENTO DE FATURA CARTAO', amount: -900, date: d('2026-12-10') }),
    tx({ description: 'UBER', amount: -25, date: d('2026-12-12') }),
  ]);
  p.txs.set('acc-card', [
    tx({ description: 'NETFLIX', amount: -55.9, date: d('2026-12-07') }),
    tx({ description: 'LOJA EXEMPLO', amount: -200, date: d('2026-12-09'), creditCardMetadata: { installmentNumber: 3, totalInstallments: 10, paymentType: 'INSTALLMENT' } }),
    tx({ description: 'Pagamento recebido', amount: 900, date: d('2026-12-10'), operationType: 'PAGAMENTO_FATURA' }),
  ]);
  const opcoes = { agora: () => new Date(AGORA), esperar: async () => {} };
  return { db, p, opcoes };
}
const contar = async (db: ReturnType<typeof bancoDeTeste>, onde = '1=1') => (await db.first<{ n: number }>('SELECT COUNT(*) AS n FROM movimentacoes WHERE ' + onde))!.n;

describe('descoberta e primeira importação', () => {
  test('cria conexão, contas e cartão com os dados da fonte, em centavos', async () => {
    const { db, p, opcoes } = await cenario();
    const r = await sincronizar(db, p, [ITEM], opcoes);
    expect(r).toMatchObject({ novas: 8, atualizadas: 0, completa: true });
    const contas = await listarContas(db);
    expect(contas.map((c) => [c.tipo, c.nome, c.saldo_centavos, c.no_total])).toEqual([
      ['conta', 'Conta Corrente', 150050, 1],
      ['cartao', 'Cartão Exemplo final 4581', 82030, 1],
    ]);
    expect(await db.first('SELECT bandeira, limite_centavos, limite_disponivel_centavos, dia_fechamento, dia_vencimento, fatura_fecha_em FROM cartoes')).toEqual({ bandeira: 'VISA', limite_centavos: 500000, limite_disponivel_centavos: 417970, dia_fechamento: 3, dia_vencimento: 10, fatura_fecha_em: '2027-01-03' });
    const [cx] = await listarConexoes(db);
    expect(cx).toMatchObject({ id: ITEM, instituicao: 'Banco Exemplo', erro_codigo: null, fonte_atualizada_em: '2026-12-24T09:00:00.000Z', qtdContas: 2 });
    expect(await lerConfig(db, 'ultima_sync_em')).toBe(AGORA);
  });

  test('lê página a página e classifica: salário receita, fatura e parcela antiga neutras', async () => {
    const { db, p, opcoes } = await cenario();
    await sincronizar(db, p, [ITEM], opcoes);
    // 5 lançamentos em páginas de 2 = 3 pedidos para a conta; 3 no cartão = 2 pedidos.
    expect(p.pedidos.filter((x) => x.startsWith('tx '))).toHaveLength(5);
    const linhas = await db.all<{ descricao: string; valor_centavos: number; natureza: string; motivo_neutro: string | null; categoria_id: string }>('SELECT descricao, valor_centavos, natureza, motivo_neutro, categoria_id FROM movimentacoes ORDER BY data, descricao');
    expect(Object.fromEntries(linhas.map((l) => [l.descricao, [l.valor_centavos, l.natureza, l.motivo_neutro, l.categoria_id]]))).toEqual({
      'SALARIO EMPRESA': [500000, 'receita', null, 'receita'],
      ALUGUEL: [-180000, 'despesa', null, 'moradia'],
      NETFLIX: [-5590, 'despesa', null, 'assinaturas'],
      'SUPERMERCADO BOM': [-35040, 'despesa', null, 'mercado'],
      'LOJA EXEMPLO': [-20000, 'neutro', 'parcela-antiga', 'cartao'],
      'PAGAMENTO DE FATURA CARTAO': [-90000, 'neutro', 'fatura', 'cartao'],
      'Pagamento recebido': [90000, 'neutro', 'fatura', 'cartao'],
      UBER: [-2500, 'despesa', null, 'transporte'],
    });
    const r = await resumoMes(db, '2026-12');
    expect(r.receitas).toBe(500000);
    expect(r.despesas).toBe(180000 + 5590 + 35040 + 2500);
  });

  test('importação interrompida continua do cursor gravado, sem duplicar', async () => {
    const { db, p, opcoes } = await cenario();
    p.falharNoPedido = 2; // a segunda página da conta falha por falta de rede
    p.erro = new ErroPluggy('sem-rede');
    await expect(sincronizar(db, p, [ITEM], opcoes)).rejects.toMatchObject({ tipo: 'sem-rede' });
    expect(await contar(db)).toBe(2);
    expect(await db.first('SELECT cursor, importacao_completa FROM marcas_sync WHERE conta_id = ?', ['c_acc-cc'])).toMatchObject({ importacao_completa: 0 });
    expect((await db.first<{ cursor: string }>('SELECT cursor FROM marcas_sync WHERE conta_id = ?', ['c_acc-cc']))!.cursor).toContain('after=2');
    p.falharNoPedido = null;
    p.pedidos = [];
    const r = await sincronizar(db, p, [ITEM], opcoes);
    expect(r.novas).toBe(6);
    expect(await contar(db)).toBe(8);
    // Retomou da página 2: não releu a primeira.
    expect(p.pedidos.find((x) => x.startsWith('tx acc-cc'))).toBe('tx acc-cc após 2');
  });

  test('instabilidade passageira (500, 429) é retomada sozinha', async () => {
    const { db, p, opcoes } = await cenario();
    const esperas: number[] = [];
    p.falharNoPedido = 1;
    p.erro = new ErroPluggy('limite', 429, null, 45);
    const r = await sincronizar(db, p, [ITEM], { ...opcoes, esperar: async (ms) => void esperas.push(ms) });
    expect(r.completa).toBe(true);
    expect(esperas).toEqual([45000]);
    expect(await contar(db)).toBe(8);
  });
});

describe('sincronização incremental', () => {
  test('rodar de novo não duplica e pede só o que foi criado desde a última vez', async () => {
    const { db, p, opcoes } = await cenario();
    await sincronizar(db, p, [ITEM], opcoes);
    p.pedidos = [];
    const r = await sincronizar(db, p, null, { ...opcoes, agora: () => new Date('2026-12-25T15:00:00.000Z') });
    expect(r).toMatchObject({ novas: 0, atualizadas: 0, removidas: 0 });
    expect(await contar(db)).toBe(8);
    // Marca d'água = início da sincronização anterior, menos um dia de sobreposição; depois relê 10 dias por data.
    expect(p.pedidos.filter((x) => x.startsWith('tx acc-cc')).slice(0, 1)).toEqual(['tx acc-cc criadas>=2026-12-23T15:00:00.000Z após 0']);
    expect(p.pedidos.some((x) => x.startsWith('tx acc-cc data>=2026-12-15'))).toBe(true);
  });

  test('lançamento novo entra; lançamento antigo criado depois (data retroativa) também', async () => {
    const { db, p, opcoes } = await cenario();
    await sincronizar(db, p, [ITEM], opcoes);
    p.txs.get('acc-cc')!.push(tx({ description: 'FARMACIA', amount: -40, date: d('2026-12-25') }));
    // Data de novembro, mas ingerido pela Pluggy só agora: dateFrom não pegaria, createdAtFrom pega.
    p.txs.get('acc-cc')!.push(tx({ description: 'TARIFA ANTIGA', amount: -12, date: d('2026-11-02'), createdAt: '2026-12-25T10:00:00.000Z' }));
    const r = await sincronizar(db, p, null, { ...opcoes, agora: () => new Date('2026-12-25T15:00:00.000Z') });
    expect(r.novas).toBe(2);
    expect(await contar(db, "descricao = 'TARIFA ANTIGA' AND data = '2026-11-02'")).toBe(1);
  });

  test('pendente que vira efetivado é atualizado; pendente que some é removido; efetivado nunca some', async () => {
    const { db, p, opcoes } = await cenario();
    const pend = tx({ description: 'RESTAURANTE', amount: -80, date: d('2026-12-20'), status: 'PENDING' });
    const cancelada = tx({ description: 'COMPRA CANCELADA', amount: -300, date: d('2026-12-21'), status: 'PENDING' });
    p.txs.get('acc-card')!.push(pend, cancelada);
    await sincronizar(db, p, [ITEM], opcoes);
    expect(await contar(db, "status = 'pendente'")).toBe(2);
    pend.status = 'POSTED';
    pend.amount = 88;
    p.txs.set('acc-card', p.txs.get('acc-card')!.filter((t) => t !== cancelada && t.description !== 'NETFLIX'));
    const r = await sincronizar(db, p, null, { ...opcoes, agora: () => new Date('2026-12-25T15:00:00.000Z') });
    expect(r).toMatchObject({ novas: 0, atualizadas: 1, removidas: 1 });
    expect(await db.first('SELECT valor_centavos, status FROM movimentacoes WHERE descricao = ?', ['RESTAURANTE'])).toEqual({ valor_centavos: -8800, status: 'efetivada' });
    expect(await contar(db, "descricao = 'COMPRA CANCELADA'")).toBe(0);
    // NETFLIX sumiu da resposta mas estava efetivada: fica.
    expect(await contar(db, "descricao = 'NETFLIX'")).toBe(1);
  });

  test('pagamento agendado em conta (pendente no futuro) não entra antes de acontecer', async () => {
    const { db, p, opcoes } = await cenario();
    p.txs.get('acc-cc')!.push(tx({ description: 'BOLETO AGENDADO', amount: -500, date: d('2026-12-30'), status: 'PENDING' }));
    await sincronizar(db, p, [ITEM], opcoes);
    expect(await contar(db, "descricao = 'BOLETO AGENDADO'")).toBe(0);
  });

  test('correção manual e regra ensinada sobrevivem à sincronização', async () => {
    const { db, p, opcoes } = await cenario();
    await sincronizar(db, p, [ITEM], opcoes);
    const uber = (await db.first<{ id: string }>("SELECT id FROM movimentacoes WHERE descricao = 'UBER'"))!.id;
    p.txs.get('acc-cc')!.push(tx({ description: 'UBER', amount: -31, date: d('2026-12-25') }));
    expect(await corrigir(db, uber, 'lazer', 'despesa', true)).toEqual({ outras: 0 });
    await sincronizar(db, p, null, { ...opcoes, agora: () => new Date('2026-12-25T15:00:00.000Z') });
    expect(await db.all('SELECT categoria_id, classificacao FROM movimentacoes WHERE descricao = ? ORDER BY data', ['UBER'])).toEqual([
      { categoria_id: 'lazer', classificacao: 'manual' },
      { categoria_id: 'lazer', classificacao: 'regra' },
    ]);
  });
});

describe('saúde da conexão', () => {
  test('autorização vencida: nada é lido, nada é apagado, e o estado diz o que fazer', async () => {
    const { db, p, opcoes } = await cenario();
    await sincronizar(db, p, [ITEM], opcoes);
    p.itens.set(ITEM, { ...p.itens.get(ITEM)!, status: 'LOGIN_ERROR', executionStatus: 'USER_AUTHORIZATION_EXPIRED', error: { code: 'USER_AUTHORIZATION_EXPIRED', message: 'x' } });
    // Como a Pluggy faz quando a autorização vence: as listas voltam vazias.
    p.contasPorItem.set(ITEM, []);
    p.txs.clear();
    p.pedidos = [];
    const r = await sincronizar(db, p, null, { ...opcoes, agora: () => new Date('2026-12-26T15:00:00.000Z') });
    expect(r.conexoes[0]).toMatchObject({ saude: 'precisa-acao' });
    expect(r.conexoes[0].problema?.texto).toMatch(/Reconecte/);
    expect(p.pedidos).toEqual(['item ' + ITEM]);
    expect(await contar(db)).toBe(8);
    expect((await listarContas(db)).length).toBe(2);
    expect((await listarConexoes(db))[0].erro_codigo).toBe('USER_AUTHORIZATION_EXPIRED');
  });

  test('uma conexão com erro não impede a outra, e ganha espera crescente', async () => {
    const { db, p, opcoes } = await cenario();
    await sincronizar(db, p, [ITEM], opcoes);
    p.itens.set('item-2', { id: 'item-2', status: 'UPDATED', connector: { name: 'Outro Banco' } });
    p.contasPorItem.set('item-2', [{ id: 'acc-2', type: 'BANK', number: '999', name: 'Conta', balance: 10, itemId: 'item-2', owner: 'Pessoa Exemplo', taxNumber: '111.111.111-11' }]);
    p.txs.set('acc-2', [tx({ description: 'PADARIA', amount: -9, date: d('2026-12-20') })]);
    p.itens.delete(ITEM); // a primeira passa a responder 404
    const r = await sincronizar(db, p, [ITEM, 'item-2'], opcoes);
    expect(r.completa).toBe(false);
    expect(r.conexoes.map((c) => [c.itemId, c.saude])).toEqual([[ITEM, 'erro'], ['item-2', 'em-dia']]);
    expect(await contar(db, "descricao = 'PADARIA'")).toBe(1);
    expect(await db.first('SELECT falhas_seguidas, proxima_tentativa_em FROM conexoes WHERE id = ?', [ITEM])).toEqual({ falhas_seguidas: 1, proxima_tentativa_em: '2026-12-24T15:01:00.000Z' });
    expect(proximaTentativa(3, new Date(AGORA))).toBe('2026-12-24T15:15:00.000Z');
    expect(proximaTentativa(9, new Date(AGORA))).toBe('2026-12-24T16:00:00.000Z');
  });

  test('credencial recusada interrompe tudo e sobe para a tela', async () => {
    const { db, p, opcoes } = await cenario();
    p.item = () => Promise.reject(new ErroPluggy('chave-vencida', 401));
    await expect(sincronizar(db, p, [ITEM], opcoes)).rejects.toMatchObject({ tipo: 'chave-vencida' });
  });
});

describe('titularidade', () => {
  test('conta de outro titular e cartão adicional entram fora dos totais, esperando decisão', async () => {
    const { db, p, opcoes } = await cenario();
    p.contasPorItem.get(ITEM)!.push(
      { id: 'acc-conj', type: 'BANK', number: '777', name: 'Conta Conjunta', balance: 300, itemId: ITEM, owner: 'Outra Pessoa', taxNumber: '222.222.222-22' },
      { id: 'acc-adic', type: 'CREDIT', number: '9999', name: 'Cartão', balance: 50, itemId: ITEM, owner: 'Pessoa Exemplo', taxNumber: '111.111.111-11', creditData: { holderType: 'ADDITIONAL' } },
    );
    p.txs.set('acc-conj', [tx({ description: 'MERCADO', amount: -100, date: d('2026-12-11') })]);
    await sincronizar(db, p, [ITEM], opcoes);
    const fora = await db.all('SELECT nome, no_total, confirmada, motivo_revisao FROM contas WHERE confirmada = 0 ORDER BY nome');
    expect(fora).toEqual([
      { nome: 'Cartão final 9999', no_total: 0, confirmada: 0, motivo_revisao: 'Cartão adicional' },
      { nome: 'Conta Conjunta', no_total: 0, confirmada: 0, motivo_revisao: 'Titular diferente das suas outras contas' },
    ]);
    expect((await resumoMes(db, '2026-12')).despesas).toBe(180000 + 5590 + 35040 + 2500);
    // A decisão da pessoa não é sobrescrita na sincronização seguinte.
    await db.run("UPDATE contas SET no_total = 1, confirmada = 1 WHERE id = 'c_acc-conj'");
    await sincronizar(db, p, null, opcoes);
    expect(await db.first("SELECT no_total, confirmada FROM contas WHERE id = 'c_acc-conj'")).toEqual({ no_total: 1, confirmada: 1 });
  });
});

describe('giro entre contas próprias e portabilidade', () => {
  async function comSegundaConta() {
    const c = await cenario();
    c.p.contasPorItem.get(ITEM)!.push({ id: 'acc-poup', type: 'BANK', subtype: 'SAVINGS_ACCOUNT', number: '555', name: 'Reserva', balance: 0, itemId: ITEM, owner: 'Pessoa Exemplo', taxNumber: '111.111.111-11' });
    c.p.txs.set('acc-poup', []);
    return c;
  }
  test('Pix que sai de uma conta e entra na outra, mesmo valor, até 2 dias: os dois lados neutros', async () => {
    const { db, p, opcoes } = await comSegundaConta();
    p.txs.get('acc-cc')!.push(tx({ description: 'PIX ENVIADO', amount: -700, date: d('2026-12-15') }));
    p.txs.get('acc-poup')!.push(tx({ description: 'PIX RECEBIDO', amount: 700, date: d('2026-12-16') }));
    await sincronizar(db, p, [ITEM], opcoes);
    expect(await db.all("SELECT natureza, motivo_neutro, categoria_id FROM movimentacoes WHERE descricao LIKE 'PIX%'")).toEqual([
      { natureza: 'neutro', motivo_neutro: 'transferencia', categoria_id: 'transferencia' },
      { natureza: 'neutro', motivo_neutro: 'transferencia', categoria_id: 'transferencia' },
    ]);
  });
  test('Pix recebido sem saída correspondente é receita', async () => {
    const { db, p, opcoes } = await comSegundaConta();
    p.txs.get('acc-poup')!.push(tx({ description: 'PIX RECEBIDO', amount: 700, date: d('2026-12-16') }));
    await sincronizar(db, p, [ITEM], opcoes);
    expect((await db.first<{ natureza: string }>("SELECT natureza FROM movimentacoes WHERE descricao = 'PIX RECEBIDO'"))!.natureza).toBe('receita');
  });
  test('portabilidade: "mesma titularidade" sem débito do outro lado é receita; com débito, é giro', async () => {
    const { db, p, opcoes } = await comSegundaConta();
    p.txs.get('acc-poup')!.push(tx({ description: 'TED MESMA TITULARIDADE', amount: 6000, date: d('2026-12-05') }));
    await sincronizar(db, p, [ITEM], opcoes);
    const ler = async () => (await db.first<{ natureza: string }>("SELECT natureza FROM movimentacoes WHERE descricao = 'TED MESMA TITULARIDADE' AND valor_centavos > 0"))!.natureza;
    expect(await ler()).toBe('receita');
    // O débito correspondente aparece depois: a passada geral corrige.
    p.txs.get('acc-cc')!.push(tx({ description: 'TED MESMA TITULARIDADE', amount: -6000, date: d('2026-12-05'), createdAt: '2026-12-25T10:00:00.000Z' }));
    await sincronizar(db, p, null, { ...opcoes, agora: () => new Date('2026-12-25T15:00:00.000Z') });
    expect(await ler()).toBe('neutro');
  });
  test('reclassificar é estável: rodar de novo não muda nada', async () => {
    const { db, p, opcoes } = await comSegundaConta();
    await sincronizar(db, p, [ITEM], opcoes);
    expect((await reclassificar(db)).mudaram).toBe(0);
  });
});

describe('banco reconectado no Passport (item e ids novos)', () => {
  test('reaproveita a conta local e reconhece os lançamentos pelo conteúdo, sem duplicar nem perder correção', async () => {
    const { db, p, opcoes } = await cenario();
    await sincronizar(db, p, [ITEM], opcoes);
    const aluguel = (await db.first<{ id: string }>("SELECT id FROM movimentacoes WHERE descricao = 'ALUGUEL'"))!.id;
    await corrigir(db, aluguel, 'outros', 'despesa', false);
    const NOVO = 'item-novo';
    p.itens.set(NOVO, { ...p.itens.get(ITEM)!, id: NOVO });
    p.itens.delete(ITEM);
    p.contasPorItem.set(NOVO, p.contasPorItem.get(ITEM)!.map((c) => ({ ...c, id: c.id + '-n', itemId: NOVO })));
    for (const conta of ['acc-cc', 'acc-card']) p.txs.set(conta + '-n', p.txs.get(conta)!.map((t) => ({ ...t, id: t.id + '-n' })));
    p.txs.get('acc-cc-n')!.push(tx({ description: 'FARMACIA', amount: -40, date: d('2026-12-23') }));
    const r = await sincronizar(db, p, [NOVO], opcoes);
    expect(r.novas).toBe(1);
    expect(await contar(db)).toBe(9);
    expect((await listarContas(db)).map((c) => c.id)).toEqual(['c_acc-cc', 'c_acc-card']);
    expect((await listarConexoes(db)).map((c) => c.id)).toEqual([NOVO]);
    expect(await db.first('SELECT categoria_id, classificacao, id_externo FROM movimentacoes WHERE id = ?', [aluguel])).toMatchObject({ categoria_id: 'outros', classificacao: 'manual' });
    expect(await contar(db, 'id_externo IS NULL')).toBe(0);
  });
  test('dois lançamentos idênticos no mesmo dia continuam sendo dois', async () => {
    const { db, p, opcoes } = await cenario();
    p.txs.get('acc-cc')!.push(tx({ description: 'CAFE', amount: -8, date: d('2026-12-18') }), tx({ description: 'CAFE', amount: -8, date: d('2026-12-18') }));
    await sincronizar(db, p, [ITEM], opcoes);
    expect(await contar(db, "descricao = 'CAFE'")).toBe(2);
    await sincronizar(db, p, null, opcoes);
    expect(await contar(db, "descricao = 'CAFE'")).toBe(2);
  });
});

describe('conversões', () => {
  test('dia no fuso de Brasília', () => {
    expect(diaBrasil('2026-12-10T03:00:00.000Z')).toBe('2026-12-10');
    expect(diaBrasil('2026-12-11T01:30:00.000Z')).toBe('2026-12-10');
    expect(diaBrasil('2026-12-10T15:00:00.000Z')).toBe('2026-12-10');
  });
  test('sinal: DEBIT sai, CREDIT entra; sem type vale a convenção do cartão', () => {
    const base = { id: 'x', description: 'X', date: d('2026-12-10') };
    expect(mapear({ ...base, amount: 75, type: 'DEBIT' }, true).valor_centavos).toBe(-7500);
    expect(mapear({ ...base, amount: -150, type: 'CREDIT' }, true).valor_centavos).toBe(15000);
    expect(mapear({ ...base, amount: 75 }, true).valor_centavos).toBe(-7500);
    expect(mapear({ ...base, amount: -20.1 }, false).valor_centavos).toBe(-2010);
    expect(mapear({ ...base, amount: 1500, type: 'CREDIT' }, false).valor_centavos).toBe(150000);
  });
  test('contraparte vem de quem está do outro lado', () => {
    const pd = { payer: { name: 'Empresa' }, receiver: { name: 'Loja' } };
    expect(mapear({ id: 'x', description: 'X', date: d('2026-12-10'), amount: 10, type: 'DEBIT', paymentData: pd }, false).contraparte).toBe('Loja');
    expect(mapear({ id: 'x', description: 'X', date: d('2026-12-10'), amount: 10, type: 'CREDIT', paymentData: pd }, false).contraparte).toBe('Empresa');
  });
});

test('remover a conexão apaga contas e lançamentos dela', async () => {
  const { db, p, opcoes } = await cenario();
  await sincronizar(db, p, [ITEM], opcoes);
  await removerConexao(db, ITEM);
  expect(await contar(db)).toBe(0);
  expect(await listarContas(db)).toEqual([]);
});

describe('titular: só é "outro" com evidência', () => {
  const conta = (extra: object) => ({ id: 'x', type: 'BANK' as const, number: '1', name: 'Conta', balance: 0, itemId: 'i', ...extra });
  const p = { doc: '11111111111', nome: 'pessoa exemplo silva' };
  test('documento diferente é outro titular; igual não é, mesmo com nome escrito de outro jeito', () => {
    expect(ehOutroTitular(conta({ taxNumber: '222.222.222-22', owner: 'Pessoa Exemplo Silva' }), p)).toBe(true);
    expect(ehOutroTitular(conta({ taxNumber: '111.111.111-11', owner: 'P E SILVA' }), p)).toBe(false);
  });
  test('cartão sem documento, só com nome abreviado ou sem nada, não é outro titular', () => {
    expect(ehOutroTitular(conta({ owner: 'PESSOA E SILVA' }), p)).toBe(false);
    expect(ehOutroTitular(conta({}), p)).toBe(false);
    expect(ehOutroTitular(conta({ owner: 'Outra Pessoa' }), p)).toBe(true);
  });
  test('conta com CPF e cartão só com nome: o cartão entra nos totais; quem já esperava decisão continua esperando a pessoa', async () => {
    const db = bancoDeTeste();
    await migrar(db);
    await garantirCategorias(db);
    const pl = new PluggyDeTeste();
    pl.itens.set('i', { id: 'i', status: 'UPDATED', connector: { name: 'Banco' } });
    pl.contasPorItem.set('i', [
      { id: 'cc', type: 'BANK', number: '1', name: 'Conta', balance: 10, itemId: 'i', owner: 'Pessoa Exemplo Silva', taxNumber: '111.111.111-11' },
      { id: 'cd', type: 'CREDIT', number: '6407', name: 'Cartão', balance: 50, itemId: 'i', owner: 'PESSOA E SILVA' },
    ]);
    const sync = () => sincronizar(db, pl, ['i'], { esperar: async () => {} });
    await sync();
    expect(await db.all('SELECT no_total, confirmada, motivo_revisao FROM contas ORDER BY id')).toEqual([{ no_total: 1, confirmada: 1, motivo_revisao: null }, { no_total: 1, confirmada: 1, motivo_revisao: null }]);
    // Conta que já esperava decisão só muda quando a pessoa decide: pode ser, de fato, de outra pessoa.
    await db.run("UPDATE contas SET no_total = 0, confirmada = 0, motivo_revisao = 'Titular diferente das suas outras contas' WHERE id = 'c_cd'");
    await sync();
    expect(await db.first("SELECT no_total, confirmada FROM contas WHERE id = 'c_cd'")).toEqual({ no_total: 0, confirmada: 0 });
  });
});

describe('conta e cartão do jeito da pessoa', () => {
  test('nome próprio sobrevive à sincronização; vazio volta ao nome do banco; a escolha de entrar nos totais pode mudar a qualquer hora', async () => {
    const db = bancoDeTeste();
    await migrar(db);
    await garantirCategorias(db);
    const pl = new PluggyDeTeste();
    pl.itens.set('i', { id: 'i', status: 'UPDATED', connector: { name: 'Banco' } });
    pl.contasPorItem.set('i', [{ id: 'cd', type: 'CREDIT', number: '6407', name: 'BANDEIRADO', balance: 50, itemId: 'i' }]);
    pl.txs.set('cd', [tx({ id: 'c1', description: 'RESTAURANTE', amount: 100, type: 'DEBIT', date: '2026-12-10T15:00:00.000Z' })]);
    const sync = () => sincronizar(db, pl, ['i'], { agora: () => new Date('2026-12-24T15:00:00.000Z'), esperar: async () => {} });
    await sync();
    await renomearConta(db, 'c_cd', '  Cartão do primo ');
    await sync();
    expect((await listarContas(db))[0]).toMatchObject({ nome: 'Cartão do primo', nome_fixo: 1, nome_banco: 'BANDEIRADO final 6407' });
    expect((await resumoMes(db, '2026-12')).despesas).toBe(10000);
    await confirmarConta(db, 'c_cd', false);
    await sync();
    expect((await resumoMes(db, '2026-12')).despesas).toBe(0);
    await confirmarConta(db, 'c_cd', true);
    expect((await resumoMes(db, '2026-12')).despesas).toBe(10000);
    await renomearConta(db, 'c_cd', '');
    expect((await listarContas(db))[0]).toMatchObject({ nome: 'BANDEIRADO final 6407', nome_fixo: 0 });
    await expect(renomearConta(db, 'c_cd', 'x'.repeat(31))).rejects.toThrow(/30/);
  });
});

