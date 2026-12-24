import {
  aporteMensal, cicloAberto, composicao, confirmarConta, contagens, curvaGastoAcumulado, gastosPorCategoria, listarConexoes, listarContas,
  listarMetas, listarMovimentacoes, mesesComDados, movimentacao, proximosVencimentos, resumoCartoes, resumoMes, totaisContas,
} from '../src/core/consultas';
import { apagarTudo, gravarConfig, lerConfig } from '../src/core/db/config';
import { migrar } from '../src/core/db/migracoes';
import { DEMO, gerarDemonstracao } from '../src/core/demo/semente';
import { somarMes } from '../src/core/datas';
import { bancoDeTeste } from './banco-de-teste';

const HOJE = '2026-12-24';
const MES = '2026-12';

async function demo(hoje = HOJE) {
  const db = bancoDeTeste();
  await migrar(db);
  await gerarDemonstracao(db, hoje);
  return db;
}
const soma = (itens: { valor_centavos: number }[]) => itens.reduce((s, m) => s + m.valor_centavos, 0);

describe('demonstração', () => {
  test('gera quatro meses, sem nada no futuro, e marca o modo', async () => {
    const db = await demo();
    expect(await mesesComDados(db)).toEqual(['2026-09', '2026-10', '2026-11', '2026-12']);
    const futuro = await db.first<{ n: number }>('SELECT COUNT(*) AS n FROM movimentacoes WHERE data > ?', [HOJE]);
    expect(futuro?.n).toBe(0);
    expect(await lerConfig(db, 'modo')).toBe('demo');
    expect((await contagens(db)).movimentacoes).toBeGreaterThan(150);
  });

  test('é determinística: a mesma data gera os mesmos dados', async () => {
    const [a, b] = [await demo(), await demo()];
    const linhas = (db: typeof a) => db.all('SELECT id, conta_id, data, descricao, valor_centavos, natureza, categoria_id FROM movimentacoes ORDER BY id');
    expect(await linhas(a)).toEqual(await linhas(b));
  });

  test('gerar de novo substitui em vez de duplicar, e preserva a trava por Face ID', async () => {
    const db = await demo();
    const antes = await contagens(db);
    await gravarConfig(db, 'bloqueio', '1');
    await gerarDemonstracao(db, HOJE);
    expect(await contagens(db)).toEqual(antes);
    expect(await lerConfig(db, 'bloqueio')).toBe('1');
  });

  test('funciona em qualquer dia do mês, inclusive dia 1 e virada de ano', async () => {
    for (const hoje of ['2026-12-01', '2027-01-02', '2027-03-31', '2028-02-29']) {
      const db = await demo(hoje);
      const r = await resumoMes(db, hoje.slice(0, 7));
      expect(Number.isInteger(r.despesas)).toBe(true);
      const cartoes = await resumoCartoes(db, hoje);
      expect(cartoes[0].faturaInformada).toBe(cartoes[0].comprasDoCiclo);
    }
  });
});

describe('todo total é rastreável até as movimentações', () => {
  test('receitas, despesas e sobra do mês batem com a soma das movimentações que os compõem', async () => {
    const db = await demo();
    for (const ym of await mesesComDados(db)) {
      const r = await resumoMes(db, ym);
      const rec = await composicao(db, { tipo: 'receitas', mes: ym });
      const des = await composicao(db, { tipo: 'despesas', mes: ym });
      expect(rec.total).toBe(r.receitas);
      expect(des.total).toBe(r.despesas);
      expect(soma(rec.itens)).toBe(r.receitas);
      expect(-soma(des.itens)).toBe(r.despesas);
      expect(r.sobra).toBe(r.receitas - r.despesas);
      expect(rec.itens.length).toBe(r.qtdReceitas);
      expect(des.itens.length).toBe(r.qtdDespesas);
      expect(r.receitas).toBeGreaterThan(0);
      expect(r.despesas).toBeGreaterThan(0);
    }
  });

  test('a curva acumulada termina exatamente no total de despesas e para em hoje', async () => {
    const db = await demo();
    const curva = await curvaGastoAcumulado(db, MES, HOJE);
    expect(curva.length).toBe(24);
    expect(curva[curva.length - 1].acumulado).toBe((await resumoMes(db, MES)).despesas);
    const anterior = await curvaGastoAcumulado(db, '2026-11', HOJE);
    expect(anterior.length).toBe(30);
    expect(anterior[29].acumulado).toBe((await resumoMes(db, '2026-11')).despesas);
    for (let i = 1; i < anterior.length; i++) expect(anterior[i].acumulado).toBeGreaterThanOrEqual(anterior[i - 1].acumulado);
  });

  test('a soma das categorias é o total de despesas, e cada categoria abre as próprias movimentações', async () => {
    const db = await demo();
    const cats = await gastosPorCategoria(db, MES);
    expect(cats.reduce((s, c) => s + c.gasto, 0)).toBe((await resumoMes(db, MES)).despesas);
    for (const c of cats) {
      const comp = await composicao(db, { tipo: 'categoria', mes: MES, categoriaId: c.id });
      expect(comp.total).toBe(c.gasto);
      expect(comp.itens.length).toBe(c.qtd);
    }
    expect(cats.find((c) => c.id === 'mercado')?.orcamento).toBe(150000);
  });

  test('fatura do cartão: o valor informado pelo banco bate com as compras do ciclo aberto', async () => {
    const db = await demo();
    const [c] = await resumoCartoes(db, HOJE);
    expect(c.cicloDe).toBe('2026-12-03');
    expect(c.fechaEm).toBe('2027-01-03');
    expect(c.venceEm).toBe('2027-01-10');
    expect(c.faturaInformada).toBe(c.comprasDoCiclo);
    const comp = await composicao(db, { tipo: 'ciclo-cartao', contaId: c.conta_id, de: c.cicloDe!, ate: c.cicloAte! });
    expect(comp.total).toBe(c.comprasDoCiclo);
    expect(comp.itens.length).toBe(c.qtdDoCiclo);
    expect(comp.itens.some((m) => m.motivo_neutro === 'fatura')).toBe(false);
    // O estorno do ciclo abate a fatura.
    expect(comp.itens.some((m) => m.motivo_neutro === 'estorno' && m.valor_centavos > 0)).toBe(true);
  });

  test('parcelas futuras: 4 de 6 pagas, faltam 2 de R$ 349,90', async () => {
    const db = await demo();
    const [c] = await resumoCartoes(db, HOJE);
    expect(c.parcelas).toEqual([{ descricao: 'LOJA EXEMPLO ELETRO', valor: 34990, pagas: 4, total: 6, restantes: 2, falta: 69980 }]);
    expect(c.parcelasFuturasEstimadas).toBe(69980);
    expect(c.limiteDisponivel).toBe(c.limite! - c.faturaInformada! - 69980);
  });
});

describe('regras gerais já visíveis nos dados', () => {
  test('pagamento de fatura, giro entre contas e aplicação são neutros e não entram em receita nem despesa', async () => {
    const db = await demo();
    const neutros = await composicao(db, { tipo: 'neutros', mes: '2026-11' });
    const motivos = new Set(neutros.itens.map((m) => m.motivo_neutro));
    expect(motivos).toEqual(new Set(['fatura', 'transferencia', 'investimento', 'parcela-antiga']));
    // Fatura e transferência têm os dois lados: a soma dos pares é zero.
    for (const motivo of ['fatura', 'transferencia']) {
      expect(soma(neutros.itens.filter((m) => m.motivo_neutro === motivo))).toBe(0);
    }
  });

  test('parcela 1 conta como despesa uma vez; as seguintes são neutras', async () => {
    const db = await demo();
    const parcelas = await db.all<{ parcela_num: number; natureza: string; motivo_neutro: string | null }>(
      'SELECT parcela_num, natureza, motivo_neutro FROM movimentacoes WHERE parcela_total = 6 ORDER BY parcela_num',
    );
    expect(parcelas).toEqual([
      { parcela_num: 1, natureza: 'despesa', motivo_neutro: null },
      { parcela_num: 2, natureza: 'neutro', motivo_neutro: 'parcela-antiga' },
      { parcela_num: 3, natureza: 'neutro', motivo_neutro: 'parcela-antiga' },
      { parcela_num: 4, natureza: 'neutro', motivo_neutro: 'parcela-antiga' },
    ]);
  });

  test('conta conjunta fica fora dos totais até a pessoa confirmar em um toque', async () => {
    const db = await demo();
    const antes = await resumoMes(db, MES);
    const totais = await totaisContas(db);
    expect(totais.qtdAguardando).toBe(1);
    expect(totais.emContas).toBe(481237 + 124010);
    expect(totais.investido).toBe(1840000);
    const daConjunta = await composicao(db, { tipo: 'conta', contaId: DEMO.conjunta, mes: MES });
    expect(daConjunta.itens.length).toBe(1);

    await confirmarConta(db, DEMO.conjunta, true);
    const depois = await resumoMes(db, MES);
    expect(depois.despesas).toBe(antes.despesas - daConjunta.total);
    expect((await totaisContas(db)).emContas).toBe(481237 + 124010 + 213044);
    expect((await totaisContas(db)).qtdAguardando).toBe(0);

    await confirmarConta(db, DEMO.conjunta, false);
    expect((await resumoMes(db, MES)).despesas).toBe(antes.despesas);
    expect((await totaisContas(db)).qtdAguardando).toBe(0);
  });
});

describe('extrato, planejamento e conexões', () => {
  test('filtros do extrato: mês, conta, categoria, natureza e busca sem acento', async () => {
    const db = await demo();
    const doMes = await listarMovimentacoes(db, { mes: MES });
    expect(doMes.every((m) => m.data.startsWith(MES))).toBe(true);
    expect(doMes[0].data >= doMes[doMes.length - 1].data).toBe(true);
    const cartao = await listarMovimentacoes(db, { mes: MES, contaId: DEMO.cartao });
    expect(cartao.every((m) => m.conta_tipo === 'cartao')).toBe(true);
    const busca = await listarMovimentacoes(db, { busca: 'SALÁRIO' });
    expect(busca.length).toBe(4);
    expect((await listarMovimentacoes(db, { busca: 'alimentacao', mes: MES })).length).toBeGreaterThan(0);
    expect((await listarMovimentacoes(db, { busca: '100%' })).length).toBe(0);
    expect((await listarMovimentacoes(db, { natureza: 'receita', mes: MES })).length).toBe(2);
    expect((await listarMovimentacoes(db, { limite: 5 })).length).toBe(5);
    const uma = await movimentacao(db, doMes[0].id);
    expect(uma).toEqual(doMes[0]);
    expect(await movimentacao(db, 'nao-existe')).toBeNull();
  });

  test('metas com aporte mensal calculado e vencimentos em ordem de data', async () => {
    const db = await demo();
    const metas = await listarMetas(db);
    expect(metas.map((m) => m.nome)).toEqual(['Reserva de emergência', 'Viagem de férias']);
    expect(aporteMensal(metas[1], MES)).toBe(Math.ceil((600000 - 215000) / 8));
    expect(aporteMensal({ ...metas[1], guardado_centavos: 600000 }, MES)).toBe(0);
    expect(aporteMensal({ ...metas[1], prazo: null }, MES)).toBeNull();

    const venc = await proximosVencimentos(db, HOJE, 30);
    expect(venc.map((v) => v.data)).toEqual([...venc.map((v) => v.data)].sort());
    expect(venc.every((v) => v.data >= HOJE && v.valor > 0)).toBe(true);
    const fatura = venc.find((v) => v.tipo === 'fatura');
    expect(fatura?.data).toBe('2027-01-10');
    expect(fatura?.valor).toBe((await resumoCartoes(db, HOJE))[0].faturaInformada);
    expect(venc.find((v) => v.descricao === 'Aluguel')?.data).toBe('2027-01-10');
  });

  test('conexões e contas listadas com estado', async () => {
    const db = await demo();
    const conexoes = await listarConexoes(db);
    expect(conexoes.map((c) => [c.instituicao, c.qtdContas])).toEqual([['Banco Aurora', 2], ['Banco Litoral', 3]]);
    expect((await listarContas(db)).map((c) => c.tipo)).toEqual(['conta', 'cartao', 'conta', 'investimento', 'conta']);
  });

  test('ciclo do cartão: antes e depois do fechamento, e vencimento no mês seguinte', () => {
    expect(cicloAberto('2026-12-02', 3, 10)).toEqual({ de: '2026-11-03', ate: '2026-12-02', fechaEm: '2026-12-03', venceEm: '2026-12-10' });
    expect(cicloAberto('2026-12-03', 3, 10).fechaEm).toBe('2026-12-03');
    expect(cicloAberto('2026-12-04', 3, 10)).toEqual({ de: '2026-12-03', ate: '2026-12-04', fechaEm: '2027-01-03', venceEm: '2027-01-10' });
    expect(cicloAberto('2026-12-20', 28, 5)).toEqual({ de: '2026-11-28', ate: '2026-12-20', fechaEm: '2026-12-28', venceEm: '2027-01-05' });
    expect(cicloAberto('2027-02-10', 31, null)).toEqual({ de: '2027-01-31', ate: '2027-02-10', fechaEm: '2027-02-28', venceEm: null });
  });
});

describe('estado vazio e apagar tudo', () => {
  test('banco vazio devolve zeros e listas vazias, sem erro', async () => {
    const db = bancoDeTeste();
    await migrar(db);
    expect(await resumoMes(db, MES)).toEqual({ mes: MES, receitas: 0, despesas: 0, sobra: 0, qtdReceitas: 0, qtdDespesas: 0, qtdNeutros: 0, orcamentoTotal: 0 });
    expect(await mesesComDados(db)).toEqual([]);
    expect(await gastosPorCategoria(db, MES)).toEqual([]);
    expect(await resumoCartoes(db, HOJE)).toEqual([]);
    expect(await proximosVencimentos(db, HOJE)).toEqual([]);
    expect(await totaisContas(db)).toEqual({ emContas: 0, investido: 0, qtdContas: 0, qtdInvest: 0, qtdAguardando: 0 });
    expect((await curvaGastoAcumulado(db, MES, HOJE)).every((p) => p.acumulado === 0)).toBe(true);
  });

  test('apagar tudo não deixa nenhuma linha em nenhuma tabela', async () => {
    const db = await demo();
    await apagarTudo(db);
    const tabelas = await db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'");
    for (const t of tabelas) {
      const l = await db.first<{ n: number }>('SELECT COUNT(*) AS n FROM ' + t.name);
      expect([t.name, l?.n]).toEqual([t.name, 0]);
    }
    expect(somarMes('2026-12', 1)).toBe('2027-01');
  });
});
