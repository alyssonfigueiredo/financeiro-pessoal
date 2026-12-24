import { composicao, gastosPorCategoria, historicoMeses, maioresGastos, resumoMes } from '../src/core/consultas';
import { dataCampo, lerData } from '../src/core/datas';
import { garantirCategorias } from '../src/core/db/categorias-padrao';
import { migrar } from '../src/core/db/migracoes';
import { apagarDivisao, baixarPorPix, dividir, listarDivisoes, marcarParte, repartir, saldosPorPessoa, textoCobranca } from '../src/core/divisao';
import { apagarContaAPagar, calendarioMes, gravarContaAPagar, listarContasAPagar, marcarContaPaga, orcamentoSugerido, pausarContaAPagar, possiveisDuplicatas, relatorioMes, simularParcelada, sobraMedia, textoRelatorio } from '../src/core/planejar';
import { proximosVencimentos, gravarOrcamento } from '../src/core/consultas';
import { detectarRecorrencias } from '../src/core/sync/recorrencias';
import { apagarLancamento, contaManual, contasManuais, lancar } from '../src/core/manual';
import { sincronizar } from '../src/core/sync/sincronizar';
import { apagarViagem, ativarViagem, gravarViagem, listarViagens, resumoViagem, viagemAtiva } from '../src/core/viagem';
import { bancoDeTeste } from './banco-de-teste';
import { PluggyDeTeste, tx } from './pluggy-de-teste';

async function banco() {
  const db = bancoDeTeste();
  await migrar(db);
  await garantirCategorias(db);
  return db;
}
const MES = '2026-12';

describe('lançamento manual', () => {
  test('entra nos totais, numa conta manual criada na hora', async () => {
    const db = await banco();
    const id = await lancar(db, { valor_centavos: 4500, tipo: 'despesa', descricao: '  Feira   de sábado ', data: '2026-12-05', categoriaId: 'mercado' });
    await lancar(db, { valor_centavos: 20000, tipo: 'receita', descricao: 'Bico', data: '2026-12-06', categoriaId: 'receita' });
    expect(await contasManuais(db)).toEqual([{ id: expect.any(String), nome: 'Dinheiro' }]);
    expect(await resumoMes(db, MES)).toMatchObject({ receitas: 20000, despesas: 4500, qtdDespesas: 1 });
    const m = await db.first<{ descricao: string; origem: string; classificacao: string; valor_centavos: number }>('SELECT descricao, origem, classificacao, valor_centavos FROM movimentacoes WHERE id = ?', [id]);
    expect(m).toEqual({ descricao: 'Feira de sábado', origem: 'manual', classificacao: 'manual', valor_centavos: -4500 });
  });
  test('categoria neutra deixa fora do mês; categoria do tipo errado é recusada', async () => {
    const db = await banco();
    await lancar(db, { valor_centavos: 3000, tipo: 'despesa', descricao: 'Paguei pelo amigo', data: '2026-12-05', categoriaId: 'a-receber' });
    expect((await resumoMes(db, MES)).despesas).toBe(0);
    await expect(lancar(db, { valor_centavos: 3000, tipo: 'despesa', descricao: 'Errado', data: '2026-12-05', categoriaId: 'receita' })).rejects.toThrow(/receita/);
    await expect(lancar(db, { valor_centavos: 0, tipo: 'despesa', descricao: 'Zero', data: '2026-12-05', categoriaId: 'mercado' })).rejects.toThrow(/maior que zero/);
  });
  test('sincronizar não toca no que foi lançado à mão; só o manual pode ser apagado', async () => {
    const db = await banco();
    const p = new PluggyDeTeste();
    p.itens.set('i', { id: 'i', status: 'UPDATED', connector: { name: 'Banco' } });
    p.contasPorItem.set('i', [{ id: 'a', type: 'BANK', number: '1', name: 'Conta', balance: 0, itemId: 'i' }]);
    p.txs.set('a', [tx({ id: 'b1', description: 'LOJA', amount: -100, date: '2026-12-07T15:00:00.000Z' })]);
    const id = await lancar(db, { valor_centavos: 4500, tipo: 'despesa', descricao: 'Feira', data: '2026-12-05', categoriaId: 'mercado' });
    const sync = () => sincronizar(db, p, ['i'], { agora: () => new Date('2026-12-24T15:00:00.000Z'), esperar: async () => {} });
    await sync();
    await sync();
    expect((await resumoMes(db, MES)).despesas).toBe(4500 + 10000);
    await expect(apagarLancamento(db, 'm_b1')).rejects.toThrow(/à mão/);
    await apagarLancamento(db, id);
    expect((await resumoMes(db, MES)).despesas).toBe(10000);
  });
  test('conta manual com outro nome é reaproveitada', async () => {
    const db = await banco();
    const a = await contaManual(db, 'Vale refeição');
    expect(await contaManual(db, ' vale  refeicao ')).toBe(a);
  });
  test('datas digitadas', () => {
    expect(lerData('24/12/2026')).toBe('2026-12-24');
    expect(lerData('5/1/27')).toBe('2027-01-05');
    expect(lerData('24/12', '2026-06-01')).toBe('2026-12-24');
    expect(lerData('31/02/2026')).toBeNull();
    expect(lerData('amanhã')).toBeNull();
    expect(dataCampo('2026-12-24')).toBe('24/12/2026');
  });
});

describe('divisão com quem não usa o app', () => {
  test('partes iguais: o centavo que sobra fica com quem pagou; sem mim, os outros devolvem tudo', () => {
    expect(repartir(10000, 2, true)).toEqual({ cadaUm: [3333, 3333], minha: 3334 });
    expect(repartir(10000, 3, false)).toEqual({ cadaUm: [3334, 3333, 3333], minha: 0 });
  });
  test('nos totais conta só a minha parte, e o detalhe soma o mesmo número', async () => {
    const db = await banco();
    const id = await lancar(db, { valor_centavos: 10000, tipo: 'despesa', descricao: 'Jantar', data: '2026-12-10', categoriaId: 'alimentacao' });
    await lancar(db, { valor_centavos: 2000, tipo: 'despesa', descricao: 'Café', data: '2026-12-11', categoriaId: 'alimentacao' });
    const d = await dividir(db, id, ['Ana Souza', ' Bruno '], true);
    expect(d).toMatchObject({ total_centavos: 10000, minha_centavos: 3334 });
    expect(d.partes.map((p) => [p.pessoa, p.valor_centavos])).toEqual([['Ana Souza', 3333], ['Bruno', 3333]]);
    expect((await resumoMes(db, MES)).despesas).toBe(3334 + 2000);
    expect((await gastosPorCategoria(db, MES)).find((k) => k.id === 'alimentacao')!.gasto).toBe(5334);
    expect((await composicao(db, { tipo: 'despesas', mes: MES })).total).toBe(5334);
    expect((await composicao(db, { tipo: 'categoria', mes: MES, categoriaId: 'alimentacao' })).total).toBe(5334);
    // Dividir de novo substitui; desfazer devolve o gasto inteiro.
    await dividir(db, id, ['Ana Souza'], false);
    expect((await resumoMes(db, MES)).despesas).toBe(2000);
    expect(await listarDivisoes(db)).toHaveLength(1);
    await apagarDivisao(db, (await listarDivisoes(db))[0].id);
    expect((await resumoMes(db, MES)).despesas).toBe(12000);
  });
  test('recusa nome repetido, ninguém, e entrada', async () => {
    const db = await banco();
    const id = await lancar(db, { valor_centavos: 10000, tipo: 'despesa', descricao: 'Jantar', data: '2026-12-10', categoriaId: 'alimentacao' });
    const receita = await lancar(db, { valor_centavos: 10000, tipo: 'receita', descricao: 'Bico', data: '2026-12-10', categoriaId: 'receita' });
    await expect(dividir(db, id, ['Ana', 'ana'])).rejects.toThrow(/repetido/);
    await expect(dividir(db, id, [' '])).rejects.toThrow(/com quem/);
    await expect(dividir(db, receita, ['Ana'])).rejects.toThrow(/gasto/);
  });
  test('quem deve quanto, cobrança e baixa à mão', async () => {
    const db = await banco();
    const a = await lancar(db, { valor_centavos: 10000, tipo: 'despesa', descricao: 'Jantar', data: '2026-12-10', categoriaId: 'alimentacao' });
    const b = await lancar(db, { valor_centavos: 6000, tipo: 'despesa', descricao: 'Táxi', data: '2026-12-11', categoriaId: 'transporte' });
    await dividir(db, a, ['Ana', 'Bruno']);
    await dividir(db, b, ['Ana']);
    let ds = await listarDivisoes(db);
    expect(saldosPorPessoa(ds)).toEqual([{ pessoa: 'Ana', deve_centavos: 6333, abertas: 2 }, { pessoa: 'Bruno', deve_centavos: 3333, abertas: 1 }]);
    expect(textoCobranca('Ana', ds)).toContain('somam R$ 63,33');
    expect(textoCobranca('Bruno', ds)).toBe('Oi, Bruno! Sua parte de Jantar (10/12) ficou em R$ 33,33.');
    await marcarParte(db, ds.find((d) => d.descricao === 'Táxi')!.id, 'Ana', true);
    ds = await listarDivisoes(db);
    expect(saldosPorPessoa(ds)[0]).toEqual({ pessoa: 'Ana', deve_centavos: 3333, abertas: 1 });
  });
  test('baixa pelo Pix recebido: só quando não há dúvida, e a entrada deixa de ser receita', async () => {
    const db = await banco();
    const p = new PluggyDeTeste();
    p.itens.set('i', { id: 'i', status: 'UPDATED', connector: { name: 'Banco' } });
    p.contasPorItem.set('i', [{ id: 'a', type: 'BANK', number: '1', name: 'Conta', balance: 0, itemId: 'i' }]);
    const dia = (d: number) => '2026-12-' + String(d).padStart(2, '0') + 'T15:00:00.000Z';
    p.txs.set('a', [
      tx({ id: 'g1', description: 'RESTAURANTE BOM', amount: -300, date: dia(10) }),
      tx({ id: 'g2', description: 'BAR', amount: -200, date: dia(12) }),
      tx({ id: 'p1', description: 'PIX Recebido de Ana Souza', amount: 100, date: dia(11) }),
      tx({ id: 'p2', description: 'Transferência recebida', amount: 100, date: dia(11), paymentData: { payer: { name: 'Bruno Lima' } } }),
      tx({ id: 'p3', description: 'PIX Recebido de Ana Souza', amount: 100, date: dia(9) }), // antes do gasto: não serve
      tx({ id: 'p4', description: 'PIX Recebido de Carla Dias', amount: 100, date: dia(13) }),
      tx({ id: 'p5', description: 'PIX Recebido de Carla Dias', amount: 100, date: dia(14) }),
    ]);
    await sincronizar(db, p, ['i'], { agora: () => new Date('2026-12-24T15:00:00.000Z'), esperar: async () => {} });
    await dividir(db, 'm_g1', ['Ana', 'Bruno']);
    await dividir(db, 'm_g2', ['Carla']);
    const antes = (await resumoMes(db, MES)).receitas;
    const r = await baixarPorPix(db);
    expect(r.baixadas.map((x) => x.pessoa).sort()).toEqual(['Ana', 'Bruno']);
    expect(r.ambiguas).toBe(1); // Carla tem dois Pix possíveis
    expect((await resumoMes(db, MES)).receitas).toBe(antes - 20000);
    const ds = await listarDivisoes(db);
    expect(ds.find((d) => d.movimentacao_id === 'm_g1')!.partes.map((x) => [x.quitada, x.mov_quitacao_id])).toEqual([[1, 'm_p1'], [1, 'm_p2']]);
    expect((await baixarPorPix(db)).baixadas).toHaveLength(0); // rodar de novo não repete
  });
});

describe('modo viagem', () => {
  test('soma as despesas do período, com a minha parte nos gastos divididos', async () => {
    const db = await banco();
    await lancar(db, { valor_centavos: 5000, tipo: 'despesa', descricao: 'Antes', data: '2026-12-09', categoriaId: 'outros' });
    const j = await lancar(db, { valor_centavos: 30000, tipo: 'despesa', descricao: 'Jantar', data: '2026-12-10', categoriaId: 'alimentacao' });
    await lancar(db, { valor_centavos: 8000, tipo: 'despesa', descricao: 'Passeio', data: '2026-12-12', categoriaId: 'lazer' });
    await lancar(db, { valor_centavos: 99900, tipo: 'receita', descricao: 'Bico', data: '2026-12-11', categoriaId: 'receita' });
    await dividir(db, j, ['Ana']);
    const id = await gravarViagem(db, { destino: 'Praia', inicio: '2026-12-10', fim: '2026-12-13', teto_total_centavos: 40000, teto_diario_centavos: null, cambio_centavos: null });
    const v = (await viagemAtiva(db))!;
    expect(v.id).toBe(id);
    const r = await resumoViagem(db, v, '2026-12-12');
    expect(r).toMatchObject({ dias: 4, diasPassados: 3, gasto: 15000 + 8000, tetoDiario: 10000, restante: 17000, diasAcimaDoTeto: 1, porDiaRestante: 8500 });
    expect(r.mediaDia).toBe(Math.round(23000 / 3));
    expect(r.porDia).toEqual([{ data: '2026-12-10', gasto: 15000 }, { data: '2026-12-11', gasto: 0 }, { data: '2026-12-12', gasto: 8000 }]);
    expect(r.itens.map((m) => m.descricao)).toEqual(['Passeio', 'Jantar']);
    expect(r.itens.reduce((s, m) => s - (m.parte_centavos ?? m.valor_centavos), 0)).toBe(r.gasto);
  });
  test('uma ativa por vez; antes de começar e depois de acabar; apagar', async () => {
    const db = await banco();
    const a = await gravarViagem(db, { destino: 'Praia', inicio: '2026-12-10', fim: '2026-12-13', teto_total_centavos: null, teto_diario_centavos: 20000, cambio_centavos: 550 });
    const b = await gravarViagem(db, { destino: 'Serra', inicio: '2027-01-02', fim: '2027-01-05', teto_total_centavos: 10000, teto_diario_centavos: null, cambio_centavos: null });
    expect((await viagemAtiva(db))!.id).toBe(b);
    await ativarViagem(db, a, true);
    expect((await listarViagens(db)).map((v) => [v.destino, v.ativa])).toEqual([['Praia', 1], ['Serra', 0]]);
    const praia = (await viagemAtiva(db))!;
    expect(await resumoViagem(db, praia, '2026-12-01')).toMatchObject({ diasPassados: 0, gasto: 0, restante: null, tetoDiario: 20000 });
    expect((await resumoViagem(db, praia, '2026-12-30')).diasPassados).toBe(4);
    await gravarViagem(db, { ...praia, destino: 'Praia Grande' });
    expect((await viagemAtiva(db))!.destino).toBe('Praia Grande');
    await apagarViagem(db, a);
    expect(await viagemAtiva(db)).toBeNull();
    await expect(gravarViagem(db, { destino: 'X', inicio: '2026-12-10', fim: '2026-12-09', teto_total_centavos: null, teto_diario_centavos: null, cambio_centavos: null })).rejects.toThrow();
  });
});

describe('tela Gastos', () => {
  test('seis meses com os mesmos números do resumo, e as maiores saídas pela minha parte', async () => {
    const db = await banco();
    await lancar(db, { valor_centavos: 5000, tipo: 'despesa', descricao: 'Outubro', data: '2026-10-09', categoriaId: 'outros' });
    await lancar(db, { valor_centavos: 99900, tipo: 'receita', descricao: 'Bico', data: '2026-12-11', categoriaId: 'receita' });
    const j = await lancar(db, { valor_centavos: 30000, tipo: 'despesa', descricao: 'Jantar', data: '2026-12-10', categoriaId: 'alimentacao' });
    await lancar(db, { valor_centavos: 20000, tipo: 'despesa', descricao: 'Passeio', data: '2026-12-12', categoriaId: 'lazer' });
    await lancar(db, { valor_centavos: 70000, tipo: 'despesa', descricao: 'Emprestei', data: '2026-12-12', categoriaId: 'a-receber' });
    await dividir(db, j, ['Ana', 'Bruno']);
    const h = await historicoMeses(db, MES, 6);
    expect(h.map((x) => x.mes)).toEqual(['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']);
    expect(h[3]).toEqual({ mes: '2026-10', receitas: 0, despesas: 5000 });
    expect(h[4]).toEqual({ mes: '2026-11', receitas: 0, despesas: 0 });
    const r = await resumoMes(db, MES);
    expect(h[5]).toEqual({ mes: MES, receitas: r.receitas, despesas: r.despesas });
    expect((await gastosPorCategoria(db, MES)).reduce((s, k) => s + k.gasto, 0)).toBe(r.despesas);
    // O jantar dividido (parte de 100) fica atrás do passeio (200); o neutro não entra.
    expect((await maioresGastos(db, MES)).map((m) => m.descricao)).toEqual(['Passeio', 'Jantar']);
  });
});

describe('contas a pagar', () => {
  const HOJE = '2026-12-15';
  test('paga pelo extrato, marcada à mão, atrasada e a vencer', async () => {
    const db = await banco();
    const aluguel = await gravarContaAPagar(db, { descricao: 'Aluguel', valor_centavos: 150000, dia: 5 });
    const luz = await gravarContaAPagar(db, { descricao: 'Luz', valor_centavos: 20000, dia: 10 });
    await gravarContaAPagar(db, { descricao: 'Internet', valor_centavos: 10000, dia: 20 });
    await lancar(db, { valor_centavos: 150000, tipo: 'despesa', descricao: 'Pix aluguel dezembro', data: '2026-12-04', categoriaId: 'moradia' });
    let cs = await listarContasAPagar(db, HOJE);
    expect(cs.map((c) => [c.descricao, c.estado])).toEqual([['Aluguel', 'paga'], ['Luz', 'atrasada'], ['Internet', 'a-vencer']]);
    expect(cs[0].pagamento).toMatchObject({ data: '2026-12-04', valor_centavos: 150000 });
    await marcarContaPaga(db, luz, '2026-12');
    cs = await listarContasAPagar(db, HOJE);
    expect(cs[1]).toMatchObject({ estado: 'paga', marcada: true, pagamento: null });
    // No mês seguinte a marcação não vale mais.
    expect((await listarContasAPagar(db, '2027-01-15'))[1].estado).toBe('atrasada');
    // Marcada como paga some dos próximos vencimentos deste mês.
    await marcarContaPaga(db, luz, null);
    expect((await proximosVencimentos(db, '2026-12-08', 5)).map((v) => v.descricao)).toEqual(['Luz']);
    await marcarContaPaga(db, luz, '2026-12');
    expect(await proximosVencimentos(db, '2026-12-08', 5)).toEqual([]);
    await pausarContaAPagar(db, aluguel, false);
    expect((await listarContasAPagar(db, HOJE))[0].estado).toBe('pausada');
    await apagarContaAPagar(db, aluguel);
    expect(await listarContasAPagar(db, HOJE)).toHaveLength(2);
    await expect(gravarContaAPagar(db, { descricao: 'X', valor_centavos: 100, dia: 32 })).rejects.toThrow();
  });
  test('conta achada pelo app: editar ou apagar não é desfeito pela próxima detecção', async () => {
    const db = await banco();
    const p = new PluggyDeTeste();
    p.itens.set('i', { id: 'i', status: 'UPDATED', connector: { name: 'Banco' } });
    p.contasPorItem.set('i', [{ id: 'a', type: 'BANK', number: '1', name: 'Conta', balance: 0, itemId: 'i' }]);
    p.txs.set('a', ['09', '10', '11'].map((m) => tx({ id: 'n' + m, description: 'ACADEMIA FORTE', amount: -90, date: '2026-' + m + '-05T15:00:00.000Z' })));
    await sincronizar(db, p, ['i'], { agora: () => new Date('2026-12-15T15:00:00.000Z'), esperar: async () => {} });
    await detectarRecorrencias(db, HOJE);
    let [c] = await listarContasAPagar(db, HOJE);
    expect(c).toMatchObject({ detectada: 1, valor_centavos: 9000, dia: 5, estado: 'atrasada' });
    await gravarContaAPagar(db, { id: c.id, descricao: 'Academia', valor_centavos: 9500, dia: 6 });
    await detectarRecorrencias(db, HOJE);
    [c] = await listarContasAPagar(db, HOJE);
    expect(c).toMatchObject({ descricao: 'Academia', valor_centavos: 9500, dia: 6, detectada: 0 });
    await apagarContaAPagar(db, c.id);
    await detectarRecorrencias(db, HOJE);
    expect((await listarContasAPagar(db, HOJE)).map((x) => x.estado)).toEqual(['pausada']);
  });
});

describe('calendário, fechamento, sugestão e simulador', () => {
  async function comDados() {
    const db = await banco();
    await lancar(db, { valor_centavos: 500000, tipo: 'receita', descricao: 'Bico', data: '2026-12-01', categoriaId: 'receita' });
    await lancar(db, { valor_centavos: 30000, tipo: 'despesa', descricao: 'Jantar', data: '2026-12-10', categoriaId: 'alimentacao' });
    await lancar(db, { valor_centavos: 8000, tipo: 'despesa', descricao: 'Cinema', data: '2026-12-10', categoriaId: 'lazer' });
    await lancar(db, { valor_centavos: 400000, tipo: 'receita', descricao: 'Bico', data: '2026-11-01', categoriaId: 'receita' });
    await lancar(db, { valor_centavos: 10000, tipo: 'despesa', descricao: 'Jantar', data: '2026-11-10', categoriaId: 'alimentacao' });
    await lancar(db, { valor_centavos: 20500, tipo: 'despesa', descricao: 'Jantar', data: '2026-10-10', categoriaId: 'alimentacao' });
    return db;
  }
  test('calendário: cada dia soma o que o resumo soma, e mostra o que vence', async () => {
    const db = await comDados();
    await gravarContaAPagar(db, { descricao: 'Internet', valor_centavos: 10000, dia: 20 });
    const c = await calendarioMes(db, MES, '2026-12-15');
    expect(c.recuo).toBe(2); // 1/12/2026 é terça
    expect(c.dias).toHaveLength(31);
    expect(c.dias[9]).toMatchObject({ dia: 10, gasto: 38000, entrou: 0, qtd: 2 });
    expect(c.dias[19].vencimentos.map((v) => v.descricao)).toEqual(['Internet']);
    const r = await resumoMes(db, MES);
    expect(c.dias.reduce((s, d) => s + d.gasto, 0)).toBe(r.despesas);
    expect(c.dias.reduce((s, d) => s + d.entrou, 0)).toBe(r.receitas);
    expect((await calendarioMes(db, '2027-01', '2026-12-15')).dias[19].vencimentos).toHaveLength(1);
    expect((await calendarioMes(db, '2026-11', '2026-12-15')).dias[19].vencimentos).toHaveLength(0);
  });
  test('fechamento compara com o mês anterior e aponta o orçamento estourado', async () => {
    const db = await comDados();
    await gravarOrcamento(db, 'alimentacao', 20000);
    const r = await relatorioMes(db, MES);
    expect(r.resumo).toMatchObject({ receitas: 500000, despesas: 38000 });
    expect(r.poupanca).toBe(92);
    expect(r.categorias.find((k) => k.id === 'alimentacao')).toMatchObject({ gasto: 30000, anterior: 10000, variacao: 20000 });
    expect(r.estouros.map((k) => k.id)).toEqual(['alimentacao']);
    expect(r.maiores.map((m) => m.descricao)).toEqual(['Jantar', 'Cinema']);
    const t = textoRelatorio(r);
    expect(t).toContain('Fechamento de dezembro de 2026');
    expect(t).toContain('Saiu: R$ 380,00 (+R$ 280,00 sobre o mês anterior)');
    expect(t).toContain('- Alimentação: R$ 300,00 de R$ 200,00 (estourou)');
  });
  test('orçamento sugerido: média dos meses fechados com dados, para cima de 10 em 10', async () => {
    const db = await comDados();
    expect(await orcamentoSugerido(db, '2026-12-15')).toEqual([{ categoria_id: 'alimentacao', media: 15250, meses: 2, sugerido: 16000 }]);
    expect(await orcamentoSugerido(await banco(), '2026-12-15')).toEqual([]);
  });
  test('sobra média e simulador', async () => {
    const db = await comDados();
    // novembro: 4000 - 100; outubro: -205; setembro sem nada fica fora
    expect(await sobraMedia(db, '2026-12-15')).toEqual({ media: Math.round((390000 - 20500) / 2), meses: 2 });
    expect(await sobraMedia(await banco(), '2026-12-15')).toBeNull();
    expect(simularParcelada(100000, 3)).toEqual({ parcela: 33334, total: 100000, juros: 0 });
    // Price: 1000 em 12x a 2% ao mês dá parcela de 94,56
    expect(simularParcelada(100000, 12, 2)).toEqual({ parcela: 9456, total: 113472, juros: 13472 });
    expect(() => simularParcelada(0, 3)).toThrow();
  });
  test('cobrança repetida: mesmo dia, conta, descrição e valor; lançamento à mão e parcela ficam fora', async () => {
    const db = await banco();
    const p = new PluggyDeTeste();
    p.itens.set('i', { id: 'i', status: 'UPDATED', connector: { name: 'Banco' } });
    p.contasPorItem.set('i', [{ id: 'a', type: 'BANK', number: '1', name: 'Conta', balance: 0, itemId: 'i' }]);
    const d = '2026-12-07T15:00:00.000Z';
    p.txs.set('a', [tx({ id: 'd1', description: 'LOJA AZUL', amount: -50, date: d }), tx({ id: 'd2', description: 'LOJA AZUL', amount: -50, date: d }), tx({ id: 'd3', description: 'LOJA AZUL', amount: -51, date: d }), tx({ id: 'd4', description: 'PADARIA', amount: -9, date: d })]);
    await sincronizar(db, p, ['i'], { agora: () => new Date('2026-12-24T15:00:00.000Z'), esperar: async () => {} });
    await lancar(db, { valor_centavos: 900, tipo: 'despesa', descricao: 'Café', data: '2026-12-07', categoriaId: 'alimentacao' });
    await lancar(db, { valor_centavos: 900, tipo: 'despesa', descricao: 'Café', data: '2026-12-07', categoriaId: 'alimentacao' });
    const dup = await possiveisDuplicatas(db, MES);
    expect(dup).toHaveLength(1);
    expect(dup[0]).toMatchObject({ descricao: 'Loja Azul', valor_centavos: 5000, data: '2026-12-07' });
    expect(dup[0].ids.sort()).toEqual(['m_d1', 'm_d2']);
  });
});
