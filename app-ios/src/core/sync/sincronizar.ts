import { reclassificar } from '../classificacao/aplicar';
import { gravarConfig } from '../db/config';
import type { Db } from '../db/tipos';
import { centavos } from '../dinheiro';
import { ErroPluggy } from '../pluggy/cliente';
import { estadoDaConexao, mensagemDoErro, type Mensagem, type Saude } from '../pluggy/mensagens';
import type { ApiPluggy, ContaPluggy, ItemPluggy, PaginaTransacoes, TransacaoPluggy } from '../pluggy/tipos';
import { normalizar } from '../texto';

// Descoberta, importação e sincronização.
//
// - A primeira importação de cada conta lê todo o histórico que a Pluggy
//   entrega, página a página. O cursor é gravado junto com as linhas de cada
//   página: se o app fechar no meio, continua de onde parou.
// - Depois disso, cada sincronização pede só o que a Pluggy ingeriu desde a
//   última (createdAtFrom, com um dia de sobreposição) e relê os últimos dias
//   por data, para pegar lançamento que mudou ou pendente que sumiu.
// - Leitura vazia nunca apaga nada: autorização vencida devolve listas vazias.

const DIAS_RELEITURA = 10;
const MAX_PAGINAS = 400; // 400 x 500 = 200 mil lançamentos por conta, por rodada
const HORA = 3600000;

export type Fase = 'descobrindo' | 'importando' | 'classificando';

export interface Progresso {
  fase: Fase;
  conexao: string | null;
  conta: string | null;
  novas: number;
  atualizadas: number;
}

export interface ResultadoConexao {
  itemId: string;
  instituicao: string;
  saude: Saude | 'erro';
  novas: number;
  atualizadas: number;
  problema: Mensagem | null;
}

export interface ResultadoSync {
  conexoes: ResultadoConexao[];
  novas: number;
  atualizadas: number;
  removidas: number;
  reclassificadas: number;
  /** Verdadeiro quando toda conexão foi lida sem erro de comunicação. */
  completa: boolean;
  terminouEm: string;
}

export interface OpcoesSync {
  agora?: () => Date;
  aoProgredir?: (p: Progresso) => void;
  /** Pausa entre tentativas; nos testes é substituída. */
  esperar?: (ms: number) => Promise<void>;
}

/** Dia no fuso de Brasília (UTC-3, sem horário de verão desde 2019), como a Pluggy orienta. */
export function diaBrasil(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return iso.slice(0, 10);
  return new Date(t - 3 * HORA).toISOString().slice(0, 10);
}

const dia = (iso: string | null | undefined) => (iso ? Number(diaBrasil(iso).slice(8, 10)) : null);
const ultimos4 = (n: string | null | undefined) => {
  const d = String(n ?? '').replace(/\D/g, '');
  return d.length >= 4 ? d.slice(-4) : d || null;
};

/* ---------- descoberta de contas ---------- */

interface ContaLocal {
  id: string;
  conexao_id: string | null;
  id_externo: string | null;
  tipo: string;
  instituicao: string | null;
  numero_mascarado: string | null;
}

/** Titular mais frequente (pelo documento; sem documento, pelo nome) entre as contas vindas da Pluggy. */
// Titular: compara documento com documento e nome com nome. Banco que manda o
// CPF numa conta e só o nome (ou nada) em outra não torna a pessoa "outro titular".
interface Principal {
  doc: string | null;
  nome: string | null;
}
const docDe = (c: ContaPluggy) => String(c.taxNumber ?? '').replace(/\D/g, '') || null;
const nomeDe = (c: ContaPluggy) => normalizar(c.owner) || null;
function maisFrequente(valores: (string | null)[]): string | null {
  const votos = new Map<string, number>();
  for (const v of valores) if (v) votos.set(v, (votos.get(v) ?? 0) + 1);
  let melhor: string | null = null;
  for (const [k, n] of votos) if (melhor === null || n > votos.get(melhor)!) melhor = k;
  return melhor;
}
function titularPrincipal(contas: ContaPluggy[]): Principal {
  return { doc: maisFrequente(contas.map(docDe)), nome: maisFrequente(contas.map(nomeDe)) };
}
/** Só afirma "outro titular" com evidência: documentos diferentes, ou nomes sem o mesmo primeiro nome. */
export function ehOutroTitular(c: ContaPluggy, p: Principal): boolean {
  const doc = docDe(c);
  if (doc && p.doc) return doc !== p.doc;
  const nome = nomeDe(c);
  if (nome && p.nome) return nome.split(' ')[0] !== p.nome.split(' ')[0];
  return false;
}
const MOTIVO_OUTRO_TITULAR = 'Titular diferente das suas outras contas';

async function gravarConexao(db: Db, item: ItemPluggy, agora: string): Promise<string> {
  const instituicao = item.connector?.name?.trim() || 'Banco';
  const codigo = item.status === 'UPDATED' ? null : (item.error?.code ?? item.executionStatus ?? item.status);
  await db.run(
    `INSERT INTO conexoes (id, instituicao, estado, estado_execucao, erro_codigo, fonte_atualizada_em, consentimento_expira_em, ultima_tentativa_em, criada_em)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET instituicao = excluded.instituicao, estado = excluded.estado, estado_execucao = excluded.estado_execucao,
       erro_codigo = excluded.erro_codigo, fonte_atualizada_em = excluded.fonte_atualizada_em,
       consentimento_expira_em = excluded.consentimento_expira_em, ultima_tentativa_em = excluded.ultima_tentativa_em`,
    [item.id, instituicao, item.status, item.executionStatus ?? null, codigo, item.lastUpdatedAt ?? null, item.consentExpiresAt ?? null, agora, agora],
  );
  return instituicao;
}

/**
 * Grava as contas de uma conexão. Conta nova de outro titular ou cartão
 * adicional entra fora dos totais, esperando a decisão da pessoa. Conta já
 * conhecida nunca tem essa decisão sobrescrita.
 */
async function gravarContas(db: Db, itemId: string, instituicao: string, contas: ContaPluggy[], principal: Principal, agora: string): Promise<{ id: string; idExterno: string; nome: string; cartao: boolean }[]> {
  const saida: { id: string; idExterno: string; nome: string; cartao: boolean }[] = [];
  for (const c of contas) {
    if (c.type !== 'BANK' && c.type !== 'CREDIT') continue;
    const cartao = c.type === 'CREDIT';
    const tipo = cartao ? 'cartao' : 'conta';
    const numero = ultimos4(c.number);
    const nome = (c.marketingName || c.name || (cartao ? 'Cartão' : 'Conta')).trim() + (cartao && numero ? ' final ' + numero : '');
    const saldo = typeof c.balance === 'number' ? centavos(c.balance) : null;
    let local = await db.first<ContaLocal>('SELECT id, conexao_id, id_externo, tipo, instituicao, numero_mascarado FROM contas WHERE conexao_id = ? AND id_externo = ?', [itemId, c.id]);
    if (!local && numero) {
      // Banco reconectado no Passport: o item e as contas ganham ids novos. A
      // conta local é a mesma quando banco, tipo e final do número batem e o
      // id antigo não veio nesta leitura.
      const cand = await db.all<ContaLocal>(
        "SELECT id, conexao_id, id_externo, tipo, instituicao, numero_mascarado FROM contas WHERE instituicao = ? AND tipo = ? AND numero_mascarado = ? AND id_externo IS NOT NULL",
        [instituicao, tipo, numero],
      );
      const livre = cand.filter((x) => !contas.some((y) => y.id === x.id_externo));
      if (livre.length === 1) {
        local = livre[0];
        const antiga = local.conexao_id;
        await db.run('UPDATE contas SET conexao_id = ?, id_externo = ? WHERE id = ?', [itemId, c.id, local.id]);
        // Os lançamentos ficam; só perdem o id antigo, para serem reconhecidos pelo conteúdo.
        await db.run("UPDATE movimentacoes SET id_externo = NULL WHERE conta_id = ? AND origem = 'pluggy'", [local.id]);
        await db.run('DELETE FROM marcas_sync WHERE conta_id = ?', [local.id]);
        if (antiga && antiga !== itemId) {
          const resto = await db.first<{ n: number }>('SELECT COUNT(*) AS n FROM contas WHERE conexao_id = ?', [antiga]);
          if (!resto?.n) await db.run('DELETE FROM conexoes WHERE id = ?', [antiga]);
        }
      }
    }
    if (local) {
      // Conta que ficou esperando decisão por "outro titular" sem evidência disso volta aos totais sozinha.
      if (!ehOutroTitular(c, principal)) await db.run('UPDATE contas SET no_total = 1, confirmada = 1, motivo_revisao = NULL WHERE id = ? AND confirmada = 0 AND motivo_revisao = ?', [local.id, MOTIVO_OUTRO_TITULAR]);
      await db.run('UPDATE contas SET nome = ?, instituicao = ?, numero_mascarado = ?, titularidade = ?, saldo_centavos = ?, saldo_em = ? WHERE id = ?', [nome, instituicao, numero, c.owner ?? null, saldo, agora, local.id]);
    } else {
      const adicional = cartao && c.creditData?.holderType === 'ADDITIONAL';
      const motivo = adicional ? 'Cartão adicional' : ehOutroTitular(c, principal) ? MOTIVO_OUTRO_TITULAR : null;
      const id = 'c_' + c.id;
      const ordem = (await db.first<{ n: number }>('SELECT COALESCE(MAX(ordem), -1) + 1 AS n FROM contas'))!.n;
      await db.run(
        `INSERT INTO contas (id, conexao_id, id_externo, tipo, nome, instituicao, numero_mascarado, titularidade, saldo_centavos, saldo_em, no_total, confirmada, motivo_revisao, ordem)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, itemId, c.id, tipo, nome, instituicao, numero, c.owner ?? null, saldo, agora, motivo ? 0 : 1, motivo ? 0 : 1, motivo, ordem],
      );
      local = { id, conexao_id: itemId, id_externo: c.id, tipo, instituicao, numero_mascarado: numero };
    }
    if (cartao) {
      const k = c.creditData ?? {};
      const num = (v: number | null | undefined) => (typeof v === 'number' ? centavos(v) : null);
      await db.run(
        `INSERT INTO cartoes (conta_id, bandeira, limite_centavos, limite_disponivel_centavos, dia_fechamento, dia_vencimento, fatura_fecha_em, fatura_vence_em)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(conta_id) DO UPDATE SET bandeira = excluded.bandeira, limite_centavos = excluded.limite_centavos,
           limite_disponivel_centavos = excluded.limite_disponivel_centavos,
           dia_fechamento = COALESCE(excluded.dia_fechamento, dia_fechamento), dia_vencimento = COALESCE(excluded.dia_vencimento, dia_vencimento),
           fatura_fecha_em = excluded.fatura_fecha_em, fatura_vence_em = excluded.fatura_vence_em`,
        [local.id, k.brand ?? null, num(k.creditLimit), num(k.availableCreditLimit), dia(k.balanceCloseDate), dia(k.balanceDueDate), k.balanceCloseDate ? diaBrasil(k.balanceCloseDate) : null, k.balanceDueDate ? diaBrasil(k.balanceDueDate) : null],
      );
    }
    saida.push({ id: local.id, idExterno: c.id, nome, cartao });
  }
  return saida;
}

/* ---------- transações ---------- */

interface Contagem {
  novas: number;
  atualizadas: number;
  removidas: number;
}

/** Converte para o formato local. Saída é negativa: DEBIT sai, CREDIT entra, em conta e em cartão. */
export function mapear(t: TransacaoPluggy, cartao: boolean) {
  const bruto = Math.abs(centavos(Number(t.amount) || 0));
  // Sem `type`, vale a convenção documentada do cartão (positivo é compra).
  const saida = t.type ? t.type === 'DEBIT' : cartao ? t.amount > 0 : t.amount < 0;
  const descricao = String(t.description || t.descriptionRaw || 'Sem descrição').trim();
  const meta = t.creditCardMetadata ?? null;
  const n = meta?.installmentNumber ?? null;
  const total = meta?.totalInstallments ?? null;
  const contraparte = (saida ? t.paymentData?.receiver?.name : t.paymentData?.payer?.name) ?? null;
  return {
    id_externo: t.id,
    data: diaBrasil(t.date),
    data_hora: t.date,
    descricao,
    descricao_norm: normalizar(descricao),
    contraparte: contraparte ? String(contraparte).trim() : null,
    valor_centavos: saida ? -bruto : bruto,
    status: t.status === 'PENDING' ? 'pendente' : 'efetivada',
    parcela_num: n && total && total >= 2 ? n : null,
    parcela_total: n && total && total >= 2 ? total : null,
    data_compra: meta?.purchaseDate ? diaBrasil(meta.purchaseDate) : null,
    fatura_id: meta?.billId ?? null,
    categoria_fonte: t.category ?? null,
    operacao: t.operationType ?? null,
    tipo_pagamento: meta?.paymentType ?? null,
  };
}

async function gravarPagina(db: Db, contaId: string, cartao: boolean, pagina: TransacaoPluggy[], hoje: string, agora: string, n: Contagem, vistos?: Set<string>): Promise<void> {
  for (const t of pagina) {
    if (!t || typeof t.id !== 'string' || typeof t.date !== 'string') continue;
    const m = mapear(t, cartao);
    vistos?.add(m.id_externo);
    // Pagamento agendado em conta ainda não aconteceu: entra quando for efetivado.
    if (!cartao && m.status === 'pendente' && m.data > hoje) continue;
    const campos = [m.data, m.data_hora, m.descricao, m.descricao_norm, m.contraparte, m.valor_centavos, m.status, m.parcela_num, m.parcela_total, m.data_compra, m.fatura_id, m.categoria_fonte, m.operacao, m.tipo_pagamento];
    const chave = 'p:' + contaId + ':' + m.id_externo;
    const atual = await db.first<{ id: string; data: string; descricao: string; valor_centavos: number; status: string }>(
      'SELECT id, data, descricao, valor_centavos, status FROM movimentacoes WHERE conta_id = ? AND id_externo = ?',
      [contaId, m.id_externo],
    );
    const alvo =
      atual ??
      // Mesmo lançamento com id novo (banco reconectado): reconhece pelo conteúdo, um para um.
      (await db.first<{ id: string; data: string; descricao: string; valor_centavos: number; status: string }>(
        "SELECT id, data, descricao, valor_centavos, status FROM movimentacoes WHERE conta_id = ? AND id_externo IS NULL AND origem = 'pluggy' AND data = ? AND descricao_norm = ? AND valor_centavos = ? ORDER BY id LIMIT 1",
        [contaId, m.data, m.descricao_norm, m.valor_centavos],
      ));
    if (alvo) {
      const mudou = alvo.data !== m.data || alvo.descricao !== m.descricao || alvo.valor_centavos !== m.valor_centavos || alvo.status !== m.status;
      await db.run(
        `UPDATE movimentacoes SET id_externo = ?, chave_dedup = ?, data = ?, data_hora = ?, descricao = ?, descricao_norm = ?, contraparte = ?, valor_centavos = ?, status = ?,
           parcela_num = ?, parcela_total = ?, data_compra = ?, fatura_id = ?, categoria_fonte = ?, operacao = ?, tipo_pagamento = ?, atualizada_em = CASE WHEN ? THEN ? ELSE atualizada_em END
         WHERE id = ?`,
        [m.id_externo, chave, ...campos, mudou ? 1 : 0, agora, alvo.id],
      );
      if (mudou) n.atualizadas++;
      continue;
    }
    // Classificação provisória; a passada geral logo depois decide com o banco inteiro à vista.
    await db.run(
      `INSERT INTO movimentacoes (id, conta_id, id_externo, chave_dedup, data, data_hora, descricao, descricao_norm, contraparte, valor_centavos, status,
         parcela_num, parcela_total, data_compra, fatura_id, categoria_fonte, operacao, tipo_pagamento,
         natureza, motivo_neutro, categoria_id, origem, classificacao, criada_em, atualizada_em)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, 'pluggy', 'auto', ?, ?)`,
      ['m_' + m.id_externo, contaId, m.id_externo, chave, ...campos, m.valor_centavos < 0 ? 'despesa' : 'receita', m.valor_centavos < 0 ? 'outros' : 'receita', agora, agora],
    );
    n.novas++;
  }
}

interface Marca {
  criado_desde: string | null;
  cursor: string | null;
  importacao_completa: number;
  historico_desde: string | null;
}

async function comRetomada<T>(pedido: () => Promise<T>, esperar: (ms: number) => Promise<void>): Promise<T> {
  for (let tentativa = 0; ; tentativa++) {
    try {
      return await pedido();
    } catch (e) {
      if (!(e instanceof ErroPluggy) || tentativa >= 2) throw e;
      if (e.tipo === 'limite') await esperar((e.esperar ?? 60) * 1000);
      else if (e.tipo === 'servidor' || e.tipo === 'tempo-esgotado') await esperar(1500 * (tentativa + 1));
      else throw e;
    }
  }
}

async function importarConta(db: Db, api: ApiPluggy, conta: { id: string; idExterno: string; cartao: boolean }, o: Required<Pick<OpcoesSync, 'agora' | 'esperar'>>, n: Contagem, aoGravar: () => void): Promise<void> {
  const inicio = o.agora().toISOString();
  const hoje = diaBrasil(inicio);
  let marca = (await db.first<Marca>('SELECT criado_desde, cursor, importacao_completa, historico_desde FROM marcas_sync WHERE conta_id = ?', [conta.id])) ?? null;
  if (!marca) {
    await db.run('INSERT INTO marcas_sync (conta_id, historico_desde, atualizada_em) VALUES (?, ?, ?)', [conta.id, inicio, inicio]);
    marca = { criado_desde: null, cursor: null, importacao_completa: 0, historico_desde: inicio };
  }

  const percorrer = async (primeira: () => Promise<PaginaTransacoes>, cursorInicial: string | null, salvarCursor: boolean, vistos?: Set<string>) => {
    let cursor = cursorInicial;
    for (let p = 0; p < MAX_PAGINAS; p++) {
      const pagina = await comRetomada(() => (cursor ? api.maisTransacoes(cursor) : primeira()), o.esperar);
      await db.transacao(async () => {
        await gravarPagina(db, conta.id, conta.cartao, pagina.results, hoje, o.agora().toISOString(), n, vistos);
        if (salvarCursor) await db.run('UPDATE marcas_sync SET cursor = ?, atualizada_em = ? WHERE conta_id = ?', [pagina.next, o.agora().toISOString(), conta.id]);
      });
      aoGravar();
      cursor = pagina.next;
      if (!cursor) return;
    }
    throw new ErroPluggy('resposta-inesperada');
  };

  if (!marca.importacao_completa) {
    // Histórico inteiro, retomando do cursor gravado se a importação foi interrompida.
    try {
      await percorrer(() => api.transacoes(conta.idExterno), marca.cursor, true);
    } catch (e) {
      // Cursor antigo recusado: recomeça do início. Nada duplica, porque cada lançamento é reconhecido pelo id.
      if (!(e instanceof ErroPluggy) || e.tipo !== 'pedido-invalido' || !marca.cursor) throw e;
      await db.run('UPDATE marcas_sync SET cursor = NULL WHERE conta_id = ?', [conta.id]);
      await percorrer(() => api.transacoes(conta.idExterno), null, true);
    }
    await db.run('UPDATE marcas_sync SET importacao_completa = 1, cursor = NULL, criado_desde = ?, atualizada_em = ? WHERE conta_id = ?', [marca.historico_desde ?? inicio, inicio, conta.id]);
    return;
  }

  // Incremental: o que a Pluggy ingeriu desde a última vez, com um dia de sobra.
  const desde = new Date(Date.parse(marca.criado_desde ?? inicio) - 24 * HORA).toISOString();
  await percorrer(() => api.transacoes(conta.idExterno, { createdAtFrom: desde }), null, false);
  // Releitura dos últimos dias por data: valor ou situação que mudou, e pendente que sumiu.
  const de = new Date(Date.parse(hoje + 'T00:00:00Z') - DIAS_RELEITURA * 24 * HORA).toISOString().slice(0, 10);
  const vistos = new Set<string>();
  await percorrer(() => api.transacoes(conta.idExterno, { dateFrom: de }), null, false, vistos);
  if (vistos.size) {
    // Só pendente some (compra cancelada antes de fechar). Lançamento efetivado nunca é apagado pela sincronização.
    const pendentes = await db.all<{ id: string; id_externo: string }>("SELECT id, id_externo FROM movimentacoes WHERE conta_id = ? AND origem = 'pluggy' AND status = 'pendente' AND data >= ? AND data <= ? AND id_externo IS NOT NULL", [conta.id, de, hoje]);
    for (const p of pendentes) {
      if (vistos.has(p.id_externo)) continue;
      await db.run('DELETE FROM movimentacoes WHERE id = ?', [p.id]);
      n.removidas++;
    }
  }
  await db.run('UPDATE marcas_sync SET criado_desde = ?, atualizada_em = ? WHERE conta_id = ?', [inicio, inicio, conta.id]);
}

/* ---------- orquestração ---------- */

/** Espera crescente depois de falhas seguidas: 1, 5, 15, 60 minutos. */
export function proximaTentativa(falhas: number, agora: Date): string {
  const minutos = [1, 5, 15, 60][Math.min(Math.max(falhas, 1), 4) - 1];
  return new Date(agora.getTime() + minutos * 60000).toISOString();
}

/**
 * Sincroniza as conexões pedidas (ou todas as já gravadas). Uma conexão com
 * problema não impede as outras. Lança só quando nada pode continuar: sem rede
 * ou credencial recusada.
 */
export async function sincronizar(db: Db, api: ApiPluggy, itemIds: string[] | null, opcoes: OpcoesSync = {}): Promise<ResultadoSync> {
  const o = { agora: opcoes.agora ?? (() => new Date()), esperar: opcoes.esperar ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms))) };
  const ids = itemIds ?? (await db.all<{ id: string }>('SELECT id FROM conexoes ORDER BY criada_em')).map((x) => x.id);
  const total: Contagem = { novas: 0, atualizadas: 0, removidas: 0 };
  const progresso = (fase: Fase, conexao: string | null, conta: string | null) => opcoes.aoProgredir?.({ fase, conexao, conta, novas: total.novas, atualizadas: total.atualizadas });
  const conexoes: ResultadoConexao[] = [];

  // Primeiro todas as contas, para saber quem é o titular principal antes de gravar.
  const lidas: { item: ItemPluggy; contas: ContaPluggy[] }[] = [];
  for (const itemId of ids) {
    progresso('descobrindo', null, null);
    try {
      const item = await comRetomada(() => api.item(itemId), o.esperar);
      // Com a autorização vencida ou recusada a Pluggy devolve listas vazias: não lê, para não confundir com "sem contas".
      const contas = item.status === 'LOGIN_ERROR' ? [] : await comRetomada(() => api.contas(itemId), o.esperar);
      lidas.push({ item, contas });
    } catch (e) {
      if (e instanceof ErroPluggy && ['credenciais', 'segredo-expirado', 'acesso-desativado', 'ip-bloqueado', 'chave-vencida', 'sem-rede'].includes(e.tipo)) throw e;
      const agora = o.agora();
      const antes = await db.first<{ instituicao: string; falhas_seguidas: number }>('SELECT instituicao, falhas_seguidas FROM conexoes WHERE id = ?', [itemId]);
      if (antes) await db.run('UPDATE conexoes SET falhas_seguidas = falhas_seguidas + 1, ultima_tentativa_em = ?, proxima_tentativa_em = ? WHERE id = ?', [agora.toISOString(), proximaTentativa(antes.falhas_seguidas + 1, agora), itemId]);
      conexoes.push({ itemId, instituicao: antes?.instituicao ?? 'Conexão', saude: 'erro', novas: 0, atualizadas: 0, problema: mensagemDoErro(e) });
    }
  }
  const principal = titularPrincipal(lidas.flatMap((l) => l.contas));

  for (const { item, contas } of lidas) {
    const agora = o.agora().toISOString();
    const antes = { ...total };
    const estado = estadoDaConexao(item);
    let instituicao = item.connector?.name ?? 'Banco';
    let problema: Mensagem | null = null;
    try {
      const locais = await db.transacao(async () => {
        instituicao = await gravarConexao(db, item, agora);
        return gravarContas(db, item.id, instituicao, contas, principal, agora);
      });
      for (const c of locais) {
        progresso('importando', instituicao, c.nome);
        await importarConta(db, api, c, o, total, () => progresso('importando', instituicao, c.nome));
      }
      await db.run('UPDATE conexoes SET ultima_sync_em = ?, falhas_seguidas = 0, proxima_tentativa_em = NULL WHERE id = ?', [o.agora().toISOString(), item.id]);
    } catch (e) {
      if (e instanceof ErroPluggy && ['credenciais', 'segredo-expirado', 'acesso-desativado', 'ip-bloqueado', 'chave-vencida', 'sem-rede'].includes(e.tipo)) throw e;
      const quando = o.agora();
      const f = (await db.first<{ falhas_seguidas: number }>('SELECT falhas_seguidas FROM conexoes WHERE id = ?', [item.id]))?.falhas_seguidas ?? 0;
      await db.run('UPDATE conexoes SET falhas_seguidas = ?, proxima_tentativa_em = ? WHERE id = ?', [f + 1, proximaTentativa(f + 1, quando), item.id]);
      problema = mensagemDoErro(e);
    }
    conexoes.push({
      itemId: item.id,
      instituicao,
      saude: problema ? 'erro' : estado.saude,
      novas: total.novas - antes.novas,
      atualizadas: total.atualizadas - antes.atualizadas,
      problema: problema ?? (estado.saude === 'em-dia' ? null : { titulo: estado.titulo, texto: estado.texto, acao: estado.dependeDaPessoa ? 'abrir-passport' : 'nenhuma' }),
    });
  }

  progresso('classificando', null, null);
  const r = await reclassificar(db);
  const terminouEm = o.agora().toISOString();
  const completa = conexoes.every((c) => c.saude !== 'erro');
  if (conexoes.some((c) => c.saude !== 'erro')) await gravarConfig(db, 'ultima_sync_em', terminouEm);
  return { conexoes, ...total, reclassificadas: r.mudaram, completa, terminouEm };
}

/** Remove uma conexão e tudo o que veio dela. As credenciais no Keychain não mudam. */
export async function removerConexao(db: Db, itemId: string): Promise<void> {
  await db.run('DELETE FROM conexoes WHERE id = ?', [itemId]);
}
