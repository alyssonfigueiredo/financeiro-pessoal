import { centavos } from '../dinheiro';
import { diaNoMes, mesDe, somarDias, somarMes } from '../datas';
import { normalizar } from '../texto';
import type { Db, MotivoNeutro, Natureza, Valor } from '../db/tipos';
import { apagarTudo, gravarConfig, lerConfig } from '../db/config';
import { garantirCategorias } from '../db/categorias-padrao';

// Dados de demonstração: fictícios, mas coerentes como os de um banco de
// verdade. Tudo é gravado no SQLite e as telas leem de lá, igual ao modo real.
// O gerador é determinístico: a mesma data gera sempre os mesmos dados.
// Nomes de bancos, lojas e pessoas são inventados.

function sorteio(semente: number) {
  let a = semente >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Mov {
  conta: string;
  data: string;
  desc: string;
  valor: number; // centavos, negativo = saída
  natureza: Natureza;
  categoria: string;
  motivo?: MotivoNeutro;
  parcela?: [number, number];
  dataCompra?: string;
  contraparte?: string;
}

export const DEMO = {
  conexaoA: 'demo-aurora',
  conexaoB: 'demo-litoral',
  conta: 'demo-aurora-conta',
  cartao: 'demo-aurora-cartao',
  conta2: 'demo-litoral-conta',
  invest: 'demo-litoral-invest',
  conjunta: 'demo-litoral-conjunta',
  fechamento: 3,
  vencimento: 10,
  meses: 4,
} as const;

export async function gerarDemonstracao(db: Db, hoje: string): Promise<{ movimentacoes: number }> {
  const agora = hoje + 'T12:00:00.000Z';
  const rnd = sorteio(20260101);
  const entre = (min: number, max: number) => centavos(min + rnd() * (max - min));
  const mesAtual = mesDe(hoje);
  const movs: Mov[] = [];
  const add = (m: Mov) => {
    if (m.data <= hoje) movs.push(m);
  };

  for (let i = DEMO.meses - 1; i >= 0; i--) {
    const ym = somarMes(mesAtual, -i);
    const d = (dia: number) => diaNoMes(ym, dia);

    add({ conta: DEMO.conta, data: d(5), desc: 'SALARIO EMPRESA EXEMPLO LTDA', valor: centavos(8450), natureza: 'receita', categoria: 'receita', contraparte: 'Empresa Exemplo Ltda' });
    add({ conta: DEMO.conta, data: d(18), desc: 'PIX RECEBIDO MARINA EXEMPLO', valor: entre(250, 480), natureza: 'receita', categoria: 'receita', contraparte: 'Marina Exemplo' });

    add({ conta: DEMO.conta, data: d(10), desc: 'PIX ENVIADO IMOBILIARIA MODELO ALUGUEL', valor: -centavos(2300), natureza: 'despesa', categoria: 'moradia', contraparte: 'Imobiliaria Modelo' });
    add({ conta: DEMO.conta, data: d(12), desc: 'BOLETO CONDOMINIO EDIFICIO JARDIM', valor: -centavos(480), natureza: 'despesa', categoria: 'moradia' });
    add({ conta: DEMO.conta, data: d(15), desc: 'DEBITO AUTOMATICO ENERGIA ELETRICA', valor: -entre(170, 260), natureza: 'despesa', categoria: 'moradia' });
    add({ conta: DEMO.conta, data: d(16), desc: 'DEBITO AUTOMATICO INTERNET FIBRA', valor: -centavos(119.9), natureza: 'despesa', categoria: 'moradia' });
    add({ conta: DEMO.conta, data: d(9), desc: 'POSTO ESTRADA REAL COMBUSTIVEL', valor: -entre(180, 250), natureza: 'despesa', categoria: 'transporte' });
    add({ conta: DEMO.conta, data: d(23), desc: 'POSTO ESTRADA REAL COMBUSTIVEL', valor: -entre(180, 250), natureza: 'despesa', categoria: 'transporte' });

    for (const dia of [2, 8, 14, 21, 27]) {
      add({ conta: DEMO.cartao, data: d(dia), desc: 'SUPERMERCADO BOA COMPRA', valor: -entre(170, 330), natureza: 'despesa', categoria: 'mercado' });
    }
    for (const dia of [1, 4, 7, 11, 13, 17, 20, 24, 26]) {
      const nomes = ['RESTAURANTE SABOR DA CASA', 'PADARIA PAO QUENTE', 'PIZZARIA FORNO A LENHA', 'CAFE DA ESQUINA'];
      add({ conta: DEMO.cartao, data: d(dia), desc: nomes[Math.floor(rnd() * nomes.length)], valor: -entre(24, 128), natureza: 'despesa', categoria: 'alimentacao' });
    }
    for (const dia of [3, 6, 10, 13, 16, 19, 22, 25]) {
      add({ conta: DEMO.cartao, data: d(dia), desc: 'APP DE CORRIDAS VIAGEM', valor: -entre(9, 42), natureza: 'despesa', categoria: 'transporte' });
    }
    add({ conta: DEMO.cartao, data: d(8), desc: 'STREAMING FILMES MENSAL', valor: -centavos(39.9), natureza: 'despesa', categoria: 'assinaturas' });
    add({ conta: DEMO.cartao, data: d(14), desc: 'MUSICA ONLINE PREMIUM', valor: -centavos(21.9), natureza: 'despesa', categoria: 'assinaturas' });
    add({ conta: DEMO.cartao, data: d(20), desc: 'ARMAZENAMENTO NUVEM 200GB', valor: -centavos(14.9), natureza: 'despesa', categoria: 'assinaturas' });
    add({ conta: DEMO.cartao, data: d(6), desc: 'FARMACIA BEM ESTAR', valor: -entre(32, 140), natureza: 'despesa', categoria: 'saude' });
    add({ conta: DEMO.cartao, data: d(19), desc: 'FARMACIA BEM ESTAR', valor: -entre(32, 140), natureza: 'despesa', categoria: 'saude' });
    add({ conta: DEMO.cartao, data: d(15), desc: 'CINEMA CENTRAL INGRESSO', valor: -entre(48, 96), natureza: 'despesa', categoria: 'lazer' });
    add({ conta: DEMO.cartao, data: d(22), desc: 'LIVRARIA PAGINA UM', valor: -entre(45, 130), natureza: 'despesa', categoria: 'educacao' });

    // Compra parcelada em 6 vezes, feita no mês mais antigo do período: a
    // parcela 1 conta como despesa no mês da compra; as seguintes são neutras
    // (parcela antiga), para a compra não contar de novo a cada fatura.
    const numParcela = DEMO.meses - i;
    const compra = diaNoMes(somarMes(mesAtual, -(DEMO.meses - 1)), 12);
    add({
      conta: DEMO.cartao, data: d(12), desc: 'LOJA EXEMPLO ELETRO ' + String(numParcela).padStart(2, '0') + '/06',
      valor: -centavos(349.9), parcela: [numParcela, 6], dataCompra: compra,
      natureza: numParcela === 1 ? 'despesa' : 'neutro', categoria: numParcela === 1 ? 'compras' : 'cartao',
      motivo: numParcela === 1 ? undefined : 'parcela-antiga',
    });

    // Giro entre contas próprias: débito e crédito do mesmo valor, neutros.
    add({ conta: DEMO.conta, data: d(6), desc: 'PIX ENVIADO MESMA TITULARIDADE', valor: -centavos(1000), natureza: 'neutro', categoria: 'transferencia', motivo: 'transferencia' });
    add({ conta: DEMO.conta2, data: d(6), desc: 'PIX RECEBIDO MESMA TITULARIDADE', valor: centavos(1000), natureza: 'neutro', categoria: 'transferencia', motivo: 'transferencia' });
    add({ conta: DEMO.conta2, data: d(7), desc: 'APLICACAO CDB LIQUIDEZ DIARIA', valor: -centavos(800), natureza: 'neutro', categoria: 'investimentos', motivo: 'investimento' });
    add({ conta: DEMO.conta2, data: d(21), desc: 'SEGURO RESIDENCIAL PARCELA', valor: -centavos(64.5), natureza: 'despesa', categoria: 'seguros' });

    add({ conta: DEMO.conjunta, data: d(11), desc: 'SUPERMERCADO BOA COMPRA', valor: -entre(90, 180), natureza: 'despesa', categoria: 'mercado' });
  }

  // Estorno anulando uma cobrança do mês atual.
  add({ conta: DEMO.cartao, data: diaNoMes(mesAtual, 16), desc: 'ESTORNO CINEMA CENTRAL INGRESSO', valor: centavos(48), natureza: 'neutro', categoria: 'cartao', motivo: 'estorno' });

  // Pagamento de fatura: o que o cartão acumulou no ciclo que fechou sai da
  // conta no vencimento e entra no cartão. Os dois lados são neutros.
  const ehItemDeFatura = (m: Mov) => m.conta === DEMO.cartao && m.motivo !== 'fatura';
  for (let i = DEMO.meses - 2; i >= 0; i--) {
    const ym = somarMes(mesAtual, -i);
    const fecha = diaNoMes(ym, DEMO.fechamento);
    const fechaAnterior = diaNoMes(somarMes(ym, -1), DEMO.fechamento);
    const total = -movs.filter((m) => ehItemDeFatura(m) && m.data > fechaAnterior && m.data <= fecha).reduce((s, m) => s + m.valor, 0);
    if (total <= 0) continue;
    const vence = diaNoMes(ym, DEMO.vencimento);
    add({ conta: DEMO.conta, data: vence, desc: 'PAGAMENTO FATURA CARTAO AURORA', valor: -total, natureza: 'neutro', categoria: 'cartao', motivo: 'fatura' });
    add({ conta: DEMO.cartao, data: vence, desc: 'PAGAMENTO RECEBIDO', valor: total, natureza: 'neutro', categoria: 'cartao', motivo: 'fatura' });
  }

  // Fatura aberta: tudo do cartão depois do último fechamento.
  const ultimoFechamento = hoje > diaNoMes(mesAtual, DEMO.fechamento) ? diaNoMes(mesAtual, DEMO.fechamento) : diaNoMes(somarMes(mesAtual, -1), DEMO.fechamento);
  const faturaAberta = -movs.filter((m) => ehItemDeFatura(m) && m.data > ultimoFechamento).reduce((s, m) => s + m.valor, 0);
  const mesFecha = hoje > diaNoMes(mesAtual, DEMO.fechamento) ? somarMes(mesAtual, 1) : mesAtual;
  const limite = centavos(12000);
  const parcelasAVencer = centavos(349.9) * (6 - DEMO.meses);

  await db.transacao(async () => {
    const bloqueio = await lerConfig(db, 'bloqueio');
    await apagarTudo(db);
    await garantirCategorias(db);
    if (bloqueio) await gravarConfig(db, 'bloqueio', bloqueio);

    const conexao = (id: string, nome: string, consentimento: string) =>
      db.run(
        `INSERT INTO conexoes (id, instituicao, estado, estado_execucao, fonte_atualizada_em, consentimento_expira_em, ultima_sync_em, criada_em)
         VALUES (?, ?, 'UPDATED', 'SUCCESS', ?, ?, ?, ?)`,
        [id, nome, agora, consentimento, agora, agora],
      );
    await conexao(DEMO.conexaoA, 'Banco Aurora', somarDias(hoje, 212));
    await conexao(DEMO.conexaoB, 'Banco Litoral', somarDias(hoje, 26));

    const conta = (id: string, conexaoId: string, tipo: string, nome: string, inst: string, numero: string, saldo: number, extra: { noTotal?: number; confirmada?: number; titularidade?: string; cor: string; ordem: number }) =>
      db.run(
        `INSERT INTO contas (id, conexao_id, id_externo, tipo, nome, instituicao, numero_mascarado, titularidade, saldo_centavos, saldo_em, no_total, confirmada, cor, ordem)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, conexaoId, id, tipo, nome, inst, numero, extra.titularidade ?? 'titular', saldo, agora, extra.noTotal ?? 1, extra.confirmada ?? 1, extra.cor, extra.ordem],
      );
    await conta(DEMO.conta, DEMO.conexaoA, 'conta', 'Aurora conta', 'Banco Aurora', '•••• 2207', centavos(4812.37), { cor: '#c6f93c', ordem: 0 });
    await conta(DEMO.cartao, DEMO.conexaoA, 'cartao', 'Aurora cartão final 4581', 'Banco Aurora', '•••• 4581', -faturaAberta, { cor: '#9887ef', ordem: 1 });
    await conta(DEMO.conta2, DEMO.conexaoB, 'conta', 'Litoral conta', 'Banco Litoral', '•••• 9034', centavos(1240.1), { cor: '#338ced', ordem: 2 });
    await conta(DEMO.invest, DEMO.conexaoB, 'investimento', 'Litoral investimentos', 'Banco Litoral', '', centavos(18400), { cor: '#4be3a6', ordem: 3 });
    await conta(DEMO.conjunta, DEMO.conexaoB, 'conta', 'Litoral conta conjunta', 'Banco Litoral', '•••• 5512', centavos(2130.44), { cor: '#8e99a8', ordem: 4, noTotal: 0, confirmada: 0, titularidade: 'conjunta' });

    await db.run(
      `INSERT INTO cartoes (conta_id, bandeira, limite_centavos, limite_disponivel_centavos, dia_fechamento, dia_vencimento, fatura_fecha_em, fatura_vence_em)
       VALUES (?, 'Visa', ?, ?, ?, ?, ?, ?)`,
      [DEMO.cartao, limite, limite - faturaAberta - parcelasAVencer, DEMO.fechamento, DEMO.vencimento, diaNoMes(mesFecha, DEMO.fechamento), diaNoMes(mesFecha, DEMO.vencimento)],
    );

    const orcamentos: Record<string, number> = { mercado: 1500, alimentacao: 600, moradia: 3200, transporte: 700, saude: 250, lazer: 200, assinaturas: 90, compras: 400, educacao: 150, seguros: 80 };
    for (const [cat, valor] of Object.entries(orcamentos)) {
      await db.run('INSERT INTO orcamentos (categoria_id, valor_centavos) VALUES (?, ?)', [cat, centavos(valor)]);
    }

    let n = 0;
    for (const m of movs) {
      n++;
      const id = 'demo-' + String(n).padStart(4, '0');
      const params: Valor[] = [
        id, m.conta, id, id, m.data, m.desc, normalizar(m.desc), m.contraparte ?? null, m.valor, m.natureza, m.motivo ?? null,
        m.categoria, m.parcela?.[0] ?? null, m.parcela?.[1] ?? null, m.dataCompra ?? null, agora, agora,
      ];
      await db.run(
        `INSERT INTO movimentacoes (id, conta_id, id_externo, chave_dedup, data, descricao, descricao_norm, contraparte, valor_centavos, natureza, motivo_neutro,
           categoria_id, origem, classificacao, parcela_num, parcela_total, data_compra, criada_em, atualizada_em)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'demo', 'auto', ?, ?, ?, ?, ?)`,
        params,
      );
    }

    await db.run(`INSERT INTO metas (id, nome, alvo_centavos, guardado_centavos, prazo, criada_em) VALUES ('demo-meta-1', 'Reserva de emergência', ?, ?, ?, ?)`, [centavos(30000), centavos(18400), somarMes(mesAtual, 14), agora]);
    await db.run(`INSERT INTO metas (id, nome, alvo_centavos, guardado_centavos, prazo, criada_em) VALUES ('demo-meta-2', 'Viagem de férias', ?, ?, ?, ?)`, [centavos(6000), centavos(2150), somarMes(mesAtual, 7), agora]);

    const recorrencia = (id: string, desc: string, cat: string, contaId: string, valor: number, dia: number) =>
      db.run(
        `INSERT INTO recorrencias (id, descricao, descricao_norm, categoria_id, conta_id, valor_centavos, dia, ativa, detectada, criada_em) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1, ?)`,
        [id, desc, normalizar(desc), cat, contaId, valor, dia, agora],
      );
    await recorrencia('demo-rec-1', 'Aluguel', 'moradia', DEMO.conta, -centavos(2300), 10);
    await recorrencia('demo-rec-2', 'Condomínio', 'moradia', DEMO.conta, -centavos(480), 12);
    await recorrencia('demo-rec-3', 'Internet fibra', 'moradia', DEMO.conta, -centavos(119.9), 16);
    await recorrencia('demo-rec-4', 'Streaming filmes', 'assinaturas', DEMO.cartao, -centavos(39.9), 8);
    await recorrencia('demo-rec-5', 'Música online', 'assinaturas', DEMO.cartao, -centavos(21.9), 14);
    await recorrencia('demo-rec-6', 'Armazenamento nuvem', 'assinaturas', DEMO.cartao, -centavos(14.9), 20);
    await recorrencia('demo-rec-7', 'Seguro residencial', 'seguros', DEMO.conta2, -centavos(64.5), 21);

    await gravarConfig(db, 'modo', 'demo');
    await gravarConfig(db, 'demo_gerada_em', agora);
    await gravarConfig(db, 'ultima_sync_em', agora);
  });

  return { movimentacoes: movs.length };
}
