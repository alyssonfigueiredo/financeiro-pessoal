import type { Db } from './tipos';

// Migrações versionadas. Cada uma roda dentro de uma transação junto com a
// troca do PRAGMA user_version: se falhar no meio, o banco volta inteiro para a
// versão anterior e os dados do usuário ficam como estavam.
// Regra: migração publicada nunca é editada. Mudança nova é migração nova.

export interface Migracao {
  versao: number;
  nome: string;
  sql: string;
}

export const MIGRACOES: Migracao[] = [
  {
    versao: 1,
    nome: 'esquema inicial',
    sql: `
CREATE TABLE config (
  chave TEXT PRIMARY KEY NOT NULL,
  valor TEXT NOT NULL
);

-- Uma conexão é um item da Pluggy (um banco conectado no Passport).
CREATE TABLE conexoes (
  id TEXT PRIMARY KEY NOT NULL,
  instituicao TEXT NOT NULL,
  estado TEXT,
  estado_execucao TEXT,
  erro_codigo TEXT,
  fonte_atualizada_em TEXT,
  consentimento_expira_em TEXT,
  ultima_sync_em TEXT,
  ultima_tentativa_em TEXT,
  proxima_tentativa_em TEXT,
  falhas_seguidas INTEGER NOT NULL DEFAULT 0,
  criada_em TEXT NOT NULL
);

CREATE TABLE contas (
  id TEXT PRIMARY KEY NOT NULL,
  conexao_id TEXT REFERENCES conexoes(id) ON DELETE CASCADE,
  id_externo TEXT,
  tipo TEXT NOT NULL CHECK (tipo IN ('conta','cartao','investimento','manual')),
  nome TEXT NOT NULL,
  instituicao TEXT,
  numero_mascarado TEXT,
  titularidade TEXT,
  saldo_centavos INTEGER,
  saldo_em TEXT,
  -- Conta conjunta, cartão adicional ou de outra titularidade entra com
  -- no_total = 0 e confirmada = 0 até a pessoa decidir.
  no_total INTEGER NOT NULL DEFAULT 1,
  confirmada INTEGER NOT NULL DEFAULT 1,
  cor TEXT,
  ordem INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX contas_externo ON contas (conexao_id, id_externo) WHERE id_externo IS NOT NULL;

CREATE TABLE cartoes (
  conta_id TEXT PRIMARY KEY NOT NULL REFERENCES contas(id) ON DELETE CASCADE,
  bandeira TEXT,
  limite_centavos INTEGER,
  limite_disponivel_centavos INTEGER,
  dia_fechamento INTEGER,
  dia_vencimento INTEGER,
  fatura_fecha_em TEXT,
  fatura_vence_em TEXT
);

CREATE TABLE categorias (
  id TEXT PRIMARY KEY NOT NULL,
  nome TEXT NOT NULL,
  cor TEXT NOT NULL,
  icone TEXT NOT NULL,
  natureza TEXT NOT NULL CHECK (natureza IN ('receita','despesa','neutro')),
  palavras TEXT NOT NULL DEFAULT '[]',
  sistema INTEGER NOT NULL DEFAULT 0,
  ordem INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE orcamentos (
  categoria_id TEXT PRIMARY KEY NOT NULL REFERENCES categorias(id) ON DELETE CASCADE,
  valor_centavos INTEGER NOT NULL CHECK (valor_centavos >= 0)
);

CREATE TABLE movimentacoes (
  id TEXT PRIMARY KEY NOT NULL,
  conta_id TEXT NOT NULL REFERENCES contas(id) ON DELETE CASCADE,
  id_externo TEXT,
  chave_dedup TEXT NOT NULL UNIQUE,
  data TEXT NOT NULL,
  data_hora TEXT,
  descricao TEXT NOT NULL,
  descricao_norm TEXT NOT NULL,
  contraparte TEXT,
  valor_centavos INTEGER NOT NULL,
  natureza TEXT NOT NULL CHECK (natureza IN ('receita','despesa','neutro')),
  motivo_neutro TEXT,
  categoria_id TEXT NOT NULL REFERENCES categorias(id),
  origem TEXT NOT NULL CHECK (origem IN ('pluggy','manual','importado','demo')),
  -- 'manual' e 'importado' nunca são reclassificados por sincronização.
  classificacao TEXT NOT NULL DEFAULT 'auto' CHECK (classificacao IN ('auto','regra','manual','importado')),
  pendente_revisao INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'efetivada' CHECK (status IN ('efetivada','pendente')),
  parcela_num INTEGER,
  parcela_total INTEGER,
  data_compra TEXT,
  fatura_id TEXT,
  categoria_fonte TEXT,
  criada_em TEXT NOT NULL,
  atualizada_em TEXT NOT NULL
);
CREATE UNIQUE INDEX mov_externo ON movimentacoes (conta_id, id_externo) WHERE id_externo IS NOT NULL;
CREATE INDEX mov_data ON movimentacoes (data);
CREATE INDEX mov_conta_data ON movimentacoes (conta_id, data);
CREATE INDEX mov_categoria ON movimentacoes (categoria_id, data);

CREATE TABLE regras (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  padrao_norm TEXT NOT NULL,
  contraparte TEXT NOT NULL DEFAULT '',
  categoria_id TEXT NOT NULL REFERENCES categorias(id) ON DELETE CASCADE,
  natureza TEXT CHECK (natureza IN ('receita','despesa','neutro')),
  mov_origem_id TEXT,
  criada_em TEXT NOT NULL,
  UNIQUE (padrao_norm, contraparte)
);

CREATE TABLE metas (
  id TEXT PRIMARY KEY NOT NULL,
  nome TEXT NOT NULL,
  alvo_centavos INTEGER NOT NULL CHECK (alvo_centavos > 0),
  guardado_centavos INTEGER NOT NULL DEFAULT 0,
  prazo TEXT,
  criada_em TEXT NOT NULL
);

CREATE TABLE recorrencias (
  id TEXT PRIMARY KEY NOT NULL,
  descricao TEXT NOT NULL,
  descricao_norm TEXT NOT NULL,
  categoria_id TEXT REFERENCES categorias(id) ON DELETE SET NULL,
  conta_id TEXT REFERENCES contas(id) ON DELETE SET NULL,
  valor_centavos INTEGER NOT NULL,
  dia INTEGER NOT NULL CHECK (dia BETWEEN 1 AND 31),
  ativa INTEGER NOT NULL DEFAULT 1,
  detectada INTEGER NOT NULL DEFAULT 0,
  criada_em TEXT NOT NULL
);

CREATE TABLE divisoes (
  id TEXT PRIMARY KEY NOT NULL,
  movimentacao_id TEXT REFERENCES movimentacoes(id) ON DELETE SET NULL,
  grupo TEXT,
  descricao TEXT NOT NULL,
  data TEXT NOT NULL,
  total_centavos INTEGER NOT NULL,
  criada_em TEXT NOT NULL
);
CREATE TABLE divisao_partes (
  divisao_id TEXT NOT NULL REFERENCES divisoes(id) ON DELETE CASCADE,
  pessoa TEXT NOT NULL,
  valor_centavos INTEGER NOT NULL,
  quitada INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (divisao_id, pessoa)
);

-- Marca d'água da sincronização, uma por conta.
CREATE TABLE marcas_sync (
  conta_id TEXT PRIMARY KEY NOT NULL REFERENCES contas(id) ON DELETE CASCADE,
  criado_desde TEXT,
  cursor TEXT,
  importacao_completa INTEGER NOT NULL DEFAULT 0,
  historico_desde TEXT,
  atualizada_em TEXT
);
`,
  },
  {
    versao: 2,
    nome: 'campos da fonte usados na classificação',
    sql: `
-- operationType e paymentType da Pluggy, guardados para reclassificar sem nova leitura.
ALTER TABLE movimentacoes ADD COLUMN operacao TEXT;
ALTER TABLE movimentacoes ADD COLUMN tipo_pagamento TEXT;
-- Motivo, em texto, de a conta ter entrado fora dos totais (conjunta, adicional, outro titular).
ALTER TABLE contas ADD COLUMN motivo_revisao TEXT;
CREATE INDEX mov_desc ON movimentacoes (descricao_norm);
`,
  },
  {
    versao: 3,
    nome: 'regra por trecho da descrição',
    sql: `
-- 'igual': a descrição inteira bate. 'contem': basta o trecho aparecer na descrição.
ALTER TABLE regras ADD COLUMN modo TEXT NOT NULL DEFAULT 'igual';
`,
  },
  {
    versao: 4,
    nome: 'nome próprio para conta e cartão',
    sql: `
-- nome_fixo = 1: a pessoa deu o nome, e a sincronização não troca mais.
ALTER TABLE contas ADD COLUMN nome_fixo INTEGER NOT NULL DEFAULT 0;
-- O nome que o banco informa, para poder voltar a ele.
ALTER TABLE contas ADD COLUMN nome_banco TEXT;
`,
  },
  {
    versao: 5,
    nome: 'regra de reserva',
    sql: `
-- peso < 0: regra de reserva, só vale quando nenhuma outra regra bate.
-- A coluna contraparte passa a guardar o sentido: '' (qualquer), 'entrada' ou 'saida'.
ALTER TABLE regras ADD COLUMN peso INTEGER NOT NULL DEFAULT 0;
`,
  },
  {
    versao: 6,
    nome: 'regra por valor',
    sql: `
-- Lista JSON de valores em centavos, sem sinal. Nulo: qualquer valor.
ALTER TABLE regras ADD COLUMN valores TEXT;
`,
  },
  {
    versao: 7,
    nome: 'regra por tipo de conta',
    sql: `
-- sentido: '' (qualquer), 'entrada' ou 'saida'. onde: '' (qualquer), 'conta' ou 'cartao'.
ALTER TABLE regras ADD COLUMN sentido TEXT NOT NULL DEFAULT '';
ALTER TABLE regras ADD COLUMN onde TEXT NOT NULL DEFAULT '';
UPDATE regras SET sentido = contraparte;
-- contraparte vira a chave que distingue regras de mesmo trecho: sentido|onde|valores.
UPDATE regras SET contraparte = sentido || '||' || COALESCE(replace(replace(replace(valores, '[', ''), ']', ''), ' ', ''), '')
 WHERE sentido <> '' OR valores IS NOT NULL;
`,
  },
  {
    versao: 8,
    nome: 'divisão conta só a minha parte; modo viagem',
    sql: `
-- Gasto dividido: a parte que é da pessoa, com o mesmo sinal do valor. Nulo: o valor inteiro é dela.
ALTER TABLE movimentacoes ADD COLUMN parte_centavos INTEGER;
ALTER TABLE divisao_partes ADD COLUMN quitada_em TEXT;
-- Movimentação (Pix recebido) que quitou a parte, quando a baixa veio do extrato.
ALTER TABLE divisao_partes ADD COLUMN mov_quitacao_id TEXT;

CREATE TABLE viagens (
  id TEXT PRIMARY KEY NOT NULL,
  destino TEXT NOT NULL,
  inicio TEXT NOT NULL,
  fim TEXT NOT NULL,
  teto_total_centavos INTEGER,
  teto_diario_centavos INTEGER,
  -- Quantos centavos de real vale uma unidade da moeda de lá. Informado pela pessoa.
  cambio_centavos INTEGER,
  ativa INTEGER NOT NULL DEFAULT 0,
  criada_em TEXT NOT NULL
);
`,
  },
  {
    versao: 9,
    nome: 'conta a pagar marcada como paga à mão',
    sql: `
-- Mês (AAAA-MM) em que a pessoa marcou a conta como paga.
ALTER TABLE recorrencias ADD COLUMN paga_mes TEXT;
`,
  },
];

export const VERSAO_ESQUEMA = MIGRACOES[MIGRACOES.length - 1].versao;

export class ErroMigracao extends Error {
  constructor(
    public readonly versao: number,
    public readonly versaoMantida: number,
    public readonly causa: unknown,
  ) {
    super(
      'A atualização do banco de dados para a versão ' + versao + ' falhou e foi desfeita. ' +
        'Seus dados continuam na versão ' + versaoMantida + '. Detalhe: ' +
        (causa instanceof Error ? causa.message : String(causa)),
    );
    this.name = 'ErroMigracao';
  }
}

export class ErroBancoMaisNovo extends Error {
  constructor(public readonly versaoBanco: number) {
    super(
      'Os dados deste aparelho foram gravados por uma versão mais nova do app (esquema ' + versaoBanco +
        '). Atualize o app para abrir.',
    );
    this.name = 'ErroBancoMaisNovo';
  }
}

export async function versaoDoBanco(db: Db): Promise<number> {
  const linha = await db.first<{ user_version: number }>('PRAGMA user_version');
  if (!linha) throw new Error('Não foi possível ler a versão do banco de dados');
  return linha.user_version;
}

/**
 * Leva o banco até a última versão. Devolve as versões aplicadas nesta chamada.
 * Falha de uma migração desfaz só ela: as anteriores já estavam gravadas e seguras.
 */
export async function migrar(db: Db, migracoes: Migracao[] = MIGRACOES): Promise<number[]> {
  // Ajustes de conexão ficam fora da transação.
  await db.exec('PRAGMA foreign_keys = ON;');
  const alvo = migracoes.length ? migracoes[migracoes.length - 1].versao : 0;
  let atual = await versaoDoBanco(db);
  if (atual > alvo) throw new ErroBancoMaisNovo(atual);
  const aplicadas: number[] = [];
  for (const m of migracoes) {
    if (m.versao <= atual) continue;
    if (m.versao !== atual + 1) {
      throw new Error('Migrações fora de ordem: esperava a versão ' + (atual + 1) + ' e veio a ' + m.versao);
    }
    try {
      await db.transacao(async () => {
        await db.exec(m.sql);
        await db.exec('PRAGMA user_version = ' + m.versao);
      });
    } catch (e) {
      throw new ErroMigracao(m.versao, atual, e);
    }
    atual = m.versao;
    aplicadas.push(m.versao);
  }
  return aplicadas;
}
