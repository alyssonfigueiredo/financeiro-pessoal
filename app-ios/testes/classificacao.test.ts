import { autocat, casaPalavra, classificar, classificarAuto, ehParDebitoCredito, extrairParcela, parcelaAntiga, raizDescricao, type Contexto, type MovClassificavel } from '../src/core/classificacao/regras';
import { CATEGORIAS_PADRAO } from '../src/core/db/categorias-padrao';

// Um teste por regra portada de src/50-bancos.js (versão genérica).

const ctx = (extra: Partial<Contexto> = {}): Contexto => ({
  categorias: CATEGORIAS_PADRAO.map((c) => ({ id: c.id, palavras: c.palavras })),
  regras: new Map(),
  nomeTitular: null,
  parcelasNoMes: false,
  temDebitoCorrespondente: () => false,
  parcelaAnterior: () => null,
  ...extra,
});
const mov = (descricao: string, valor: number, extra: Partial<MovClassificavel> = {}): MovClassificavel => ({ id: 'x', contaId: 'conta', ehCartao: false, descricao, valor, data: '2026-12-10', ...extra });
const cartao = (descricao: string, valor: number, extra: Partial<MovClassificavel> = {}) => mov(descricao, valor, { ehCartao: true, contaId: 'cartao', ...extra });

describe('categoria pela descrição', () => {
  test('palavra-chave mais longa vence: "mercado livre" é Compras, não Mercado', () => {
    expect(autocat('MERCADO LIVRE *PRODUTO', ctx())).toBe('compras');
    expect(autocat('SUPERMERCADO BOM PRECO', ctx())).toBe('mercado');
  });
  test('palavra curta só vale inteira: "posto" não casa em "imposto"', () => {
    expect(casaPalavra('imposto de renda', 'posto')).toBe(false);
    expect(casaPalavra('auto posto estrela', 'posto')).toBe(true);
    expect(casaPalavra('autoposto estrela', 'posto')).toBe(true);
    expect(casaPalavra('postos reunidos', 'posto')).toBe(true);
    expect(autocat('IMPOSTO MUNICIPAL', ctx())).toBe('outros');
    // "tim" (Moradia) não casa dentro de outra palavra.
    expect(autocat('ULTIMA CHAMADA BAR', ctx())).toBe('outros');
  });
  test('sem palavra conhecida cai em Outros', () => {
    expect(autocat('XPTO 123', ctx())).toBe('outros');
  });
  test('regra ensinada vence a palavra-chave, exata ou contida', () => {
    const regras = new Map([['padaria do bairro', { categoria: 'mercado', natureza: null }]]);
    expect(autocat('Padaria do Bairro', ctx({ regras }))).toBe('mercado');
    expect(autocat('PADARIA DO BAIRRO FILIAL 2', ctx({ regras }))).toBe('mercado');
  });
});

describe('parcelas', () => {
  test('lê a parcela dos campos da fonte e do texto', () => {
    expect(extrairParcela({ descricao: 'LOJA', ehCartao: true, parcelaNum: 3, parcelaTotal: 10 })).toEqual({ n: 3, total: 10 });
    expect(extrairParcela({ descricao: 'LOJA EXEMPLO PARC 03/10', ehCartao: false })).toEqual({ n: 3, total: 10 });
    expect(extrairParcela({ descricao: 'LOJA EXEMPLO PARCELA 2 DE 6', ehCartao: false })).toEqual({ n: 2, total: 6 });
    expect(extrairParcela({ descricao: 'LOJA EXEMPLO 04/12', ehCartao: true })).toEqual({ n: 4, total: 12 });
  });
  test('"12/25" no fim só vale como parcela em cartão, e número impossível é ignorado', () => {
    expect(extrairParcela({ descricao: 'BOLETO VENC 04/12', ehCartao: false })).toBeNull();
    expect(extrairParcela({ descricao: 'LOJA 13/12', ehCartao: true })).toBeNull();
    expect(extrairParcela({ descricao: 'LOJA 1/1', ehCartao: true })).toBeNull();
  });
  test('raiz da descrição ignora o número da parcela', () => {
    expect(raizDescricao('LOJA EXEMPLO 03/10')).toBe(raizDescricao('Loja Exemplo 04/10'));
    expect(raizDescricao('LOJA EXEMPLO PARC 03/10')).toBe('lojaexemplo');
  });
  test('parcela 1 é compra nova; da 2 em diante é parcela antiga', () => {
    expect(parcelaAntiga(cartao('LOJA 01/06', -10000))).toBe(false);
    expect(parcelaAntiga(cartao('LOJA 02/06', -10000))).toBe(true);
  });
  test('parcelada sem número: antiga quando comprada há mais de 25 dias, ou quando não há data', () => {
    expect(parcelaAntiga(cartao('LOJA', -10000, { tipoPagamento: 'INSTALLMENT', dataCompra: '2026-12-01' }))).toBe(false);
    expect(parcelaAntiga(cartao('LOJA', -10000, { tipoPagamento: 'INSTALLMENT', dataCompra: '2026-10-01' }))).toBe(true);
    expect(parcelaAntiga(cartao('LOJA', -10000, { tipoPagamento: 'INSTALLMENT' }))).toBe(true);
    expect(parcelaAntiga(cartao('LOJA', -10000, { tipoPagamento: 'SINGLE' }))).toBe(false);
  });
  test('parcela antiga no cartão é neutra; parcela 1 é despesa da compra', () => {
    expect(classificarAuto(cartao('LOJA EXEMPLO 03/10', -35000), ctx())).toEqual({ categoria: 'cartao', natureza: 'neutro', motivo: 'parcela-antiga' });
    expect(classificarAuto(cartao('LOJA EXEMPLO 01/10', -35000), ctx()).natureza).toBe('despesa');
  });
  test('parcela herda da anterior quando a anterior é 2+ ou foi corrigida na mão', () => {
    const neutra = { categoria: 'cartao', natureza: 'neutro' as const, motivo: 'parcela-antiga' as const, manual: false };
    const manual = { categoria: 'educacao', natureza: 'despesa' as const, motivo: null, manual: true };
    const auto1 = { categoria: 'compras', natureza: 'despesa' as const, motivo: null, manual: false };
    expect(classificarAuto(cartao('LOJA 04/10', -35000), ctx({ parcelaAnterior: () => neutra })).motivo).toBe('parcela-antiga');
    expect(classificarAuto(cartao('CURSO 02/10', -35000), ctx({ parcelaAnterior: () => manual }))).toEqual({ categoria: 'educacao', natureza: 'despesa', motivo: null });
    // Anterior é a parcela 1 automática: não herda, segue neutra como parcela antiga.
    expect(classificarAuto(cartao('LOJA 02/10', -35000), ctx({ parcelaAnterior: () => auto1 }))).toEqual({ categoria: 'cartao', natureza: 'neutro', motivo: 'parcela-antiga' });
  });
  test('com "parcelas no mês" ligado, cada parcela conta como despesa e segue a categoria da anterior', () => {
    const auto1 = { categoria: 'compras', natureza: 'despesa' as const, motivo: null, manual: false };
    const c = ctx({ parcelasNoMes: true, parcelaAnterior: () => auto1 });
    expect(classificarAuto(cartao('LOJA 02/10', -35000), c)).toEqual({ categoria: 'compras', natureza: 'despesa', motivo: null });
    expect(classificarAuto(cartao('LOJA 05/10', -35000), ctx({ parcelasNoMes: true })).natureza).toBe('despesa');
  });
});

describe('neutros: dinheiro girando', () => {
  test('pagamento de fatura é neutro, na conta e no cartão', () => {
    expect(classificarAuto(mov('PAGAMENTO DE FATURA CARTAO', -250000), ctx())).toEqual({ categoria: 'cartao', natureza: 'neutro', motivo: 'fatura' });
    expect(classificarAuto(cartao('Pagamento recebido', 250000), ctx()).motivo).toBe('fatura');
    expect(classificarAuto(mov('DEB AUT', -250000, { operacao: 'PAGAMENTO_FATURA' }), ctx()).motivo).toBe('fatura');
    expect(classificarAuto(mov('XYZ', -250000, { categoriaFonte: 'Credit card payment' }), ctx()).motivo).toBe('fatura');
  });
  test('conta de consumo paga como "fatura" (gás, luz, internet) é despesa', () => {
    expect(classificarAuto(mov('PAGAMENTO FATURA DE ENERGIA', -18000), ctx())).toEqual({ categoria: 'moradia', natureza: 'despesa', motivo: null });
    expect(classificarAuto(mov('PGTO FATURA GAS', -9000), ctx()).natureza).toBe('despesa');
  });
  test('aplicação, resgate, CDB, tesouro e câmbio são neutros', () => {
    for (const d of ['APLICACAO CDB', 'RESGATE FUNDO', 'TESOURO DIRETO', 'RENDE FACIL', 'COMPRA CAMBIO', 'LCI BANCO']) {
      expect(classificarAuto(mov(d, -100000), ctx())).toEqual({ categoria: 'investimentos', natureza: 'neutro', motivo: 'investimento' });
    }
  });
  test('DARF e INSS têm "tesouro" e "previdência" no nome, mas são gasto', () => {
    expect(classificarAuto(mov('DARF TESOURO NACIONAL', -50000), ctx()).natureza).toBe('despesa');
    expect(classificarAuto(mov('INSS PREVIDENCIA SOCIAL', -50000), ctx()).natureza).toBe('despesa');
  });
  test('transferência entre contas próprias é neutra', () => {
    expect(classificarAuto(mov('TRANSFERENCIA ENTRE CONTAS', -50000), ctx())).toEqual({ categoria: 'transferencia', natureza: 'neutro', motivo: 'transferencia' });
    expect(classificarAuto(mov('PIX ENVIADO MESMA TITULARIDADE', -50000), ctx()).natureza).toBe('neutro');
  });
  test('Pix para o próprio nome do titular é giro; para outra pessoa é despesa', () => {
    const c = ctx({ nomeTitular: 'Pessoa Exemplo Silva' });
    expect(classificarAuto(mov('PIX ENVIADO PESSOA EXEMPLO SILVA', -80000), c).natureza).toBe('neutro');
    expect(classificarAuto(mov('PIX ENVIADO OUTRA PESSOA', -80000), c).natureza).toBe('despesa');
    expect(classificarAuto(mov('PIX ENVIADO PESSOA EXEMPLO SILVA', -80000), ctx()).natureza).toBe('despesa');
  });
  test('estorno, devolução e reembolso que entram são neutros', () => {
    expect(classificarAuto(mov('ESTORNO COMPRA', 5000), ctx())).toEqual({ categoria: 'cartao', natureza: 'neutro', motivo: 'estorno' });
    expect(classificarAuto(cartao('LOJA', 5000, { operacao: 'ESTORNO' }), ctx()).motivo).toBe('estorno');
    expect(classificarAuto(mov('REEMBOLSO', -5000), ctx()).natureza).toBe('despesa');
  });
  test('crédito no cartão nunca é receita', () => {
    expect(classificarAuto(cartao('AJUSTE', 1000), ctx()).natureza).toBe('neutro');
  });
  test('empréstimo e adiantamento de crédito são neutros; adiantamento de salário é receita', () => {
    expect(classificarAuto(mov('CREDITO EMPRESTIMO PESSOAL', 500000), ctx())).toEqual({ categoria: 'emprestimo', natureza: 'neutro', motivo: 'emprestimo' });
    expect(classificarAuto(mov('ADIANTAMENTO SALARIAL', 150000), ctx()).natureza).toBe('receita');
    expect(classificarAuto(mov('ADIANTAMENTO 13O', 150000), ctx()).natureza).toBe('receita');
  });
});

describe('receita e despesa', () => {
  test('crédito em conta é receita por padrão, mesmo sem a palavra salário', () => {
    expect(classificarAuto(mov('PIX RECEBIDO EMPRESA EXEMPLO', 300000), ctx())).toEqual({ categoria: 'receita', natureza: 'receita', motivo: null });
    expect(classificarAuto(mov('SALARIO', 500000), ctx()).categoria).toBe('receita');
  });
  test('débito em conta e compra no cartão são despesa, com categoria pela descrição', () => {
    expect(classificarAuto(mov('UBER VIAGEM', -2500), ctx())).toEqual({ categoria: 'transporte', natureza: 'despesa', motivo: null });
    expect(classificarAuto(cartao('NETFLIX', -5590), ctx())).toEqual({ categoria: 'assinaturas', natureza: 'despesa', motivo: null });
  });
});

describe('portabilidade de salário (defeito corrigido na versão genérica)', () => {
  const salario = mov('TED RECEBIDA MESMA TITULARIDADE', 800000);
  test('crédito de mesma titularidade SEM débito correspondente é receita', () => {
    expect(classificarAuto(salario, ctx())).toEqual({ categoria: 'receita', natureza: 'receita', motivo: null });
  });
  test('crédito de mesma titularidade COM débito correspondente em outra conta é giro neutro', () => {
    expect(classificarAuto(salario, ctx({ temDebitoCorrespondente: () => true }))).toEqual({ categoria: 'transferencia', natureza: 'neutro', motivo: 'transferencia' });
  });
  test('débito de mesma titularidade é sempre neutro', () => {
    expect(classificarAuto(mov('TED ENVIADA MESMA TITULARIDADE', -800000), ctx()).natureza).toBe('neutro');
  });
  test('operationType PORTABILIDADE_SALARIO e FOLHA_PAGAMENTO são receita mesmo com par', () => {
    const c = ctx({ temDebitoCorrespondente: () => true });
    expect(classificarAuto(mov('TED MESMA TITULARIDADE', 800000, { operacao: 'PORTABILIDADE_SALARIO' }), c).natureza).toBe('receita');
    expect(classificarAuto(mov('CREDITO', 800000, { operacao: 'FOLHA_PAGAMENTO' }), c).natureza).toBe('receita');
  });
  test('par débito-crédito: mesmo valor, até 2 dias, contas diferentes', () => {
    const d = { valor: -1000, contaId: 'a', data: '2026-12-10' };
    expect(ehParDebitoCredito(d, { valor: 1000, contaId: 'b', data: '2026-12-12' })).toBe(true);
    expect(ehParDebitoCredito(d, { valor: 1000, contaId: 'b', data: '2026-12-13' })).toBe(false);
    expect(ehParDebitoCredito(d, { valor: 1000, contaId: 'a', data: '2026-12-10' })).toBe(false);
    expect(ehParDebitoCredito(d, { valor: 1001, contaId: 'b', data: '2026-12-10' })).toBe(false);
  });
});

describe('regra ensinada pela pessoa', () => {
  const regras = new Map([['mercadinho da esquina', { categoria: 'mercado', natureza: null }]]);
  test('mesma descrição: a regra vence a classificação automática', () => {
    expect(classificar(mov('Mercadinho da Esquina', -4000), ctx({ regras }))).toEqual({ categoria: 'mercado', natureza: 'despesa', motivo: null, porRegra: true });
  });
  test('regra para categoria neutra deixa a movimentação neutra', () => {
    const r = new Map([['pix joao', { categoria: 'a-receber', natureza: null }]]);
    expect(classificar(mov('PIX JOAO', -4000), ctx({ regras: r }))).toMatchObject({ categoria: 'a-receber', natureza: 'neutro', motivo: 'terceiro' });
  });
  test('regra com natureza explícita é respeitada', () => {
    const r = new Map([['pix recebido aluguel', { categoria: 'receita', natureza: 'receita' as const }]]);
    expect(classificar(mov('PIX RECEBIDO ALUGUEL', 120000), ctx({ regras: r })).natureza).toBe('receita');
  });
  test('sem regra, vale a automática', () => {
    expect(classificar(mov('UBER', -2000), ctx()).porRegra).toBe(false);
  });
});
