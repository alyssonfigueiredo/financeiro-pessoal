import { ErroBancoMaisNovo, ErroMigracao, MIGRACOES, VERSAO_ESQUEMA, migrar, versaoDoBanco, type Migracao } from '../src/core/db/migracoes';
import { bancoDeTeste } from './banco-de-teste';

const tabelas = async (db: ReturnType<typeof bancoDeTeste>) =>
  (await db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")).map((t) => t.name);

describe('migrações', () => {
  test('banco novo chega na última versão com todas as tabelas do briefing', async () => {
    const db = bancoDeTeste();
    expect(await migrar(db)).toEqual(MIGRACOES.map((m) => m.versao));
    expect(await versaoDoBanco(db)).toBe(VERSAO_ESQUEMA);
    expect(await tabelas(db)).toEqual(
      ['cartoes', 'categorias', 'conexoes', 'config', 'contas', 'divisao_partes', 'divisoes', 'marcas_sync', 'metas', 'movimentacoes', 'orcamentos', 'recorrencias', 'regras', 'viagens'],
    );
  });

  test('rodar de novo não faz nada', async () => {
    const db = bancoDeTeste();
    await migrar(db);
    expect(await migrar(db)).toEqual([]);
  });

  test('migração que falha no meio é desfeita inteira e os dados ficam como estavam', async () => {
    const db = bancoDeTeste();
    await migrar(db);
    await db.run("INSERT INTO config (chave, valor) VALUES ('modo', 'proprio')");
    const quebrada: Migracao[] = [
      ...MIGRACOES,
      { versao: VERSAO_ESQUEMA + 1, nome: 'quebrada', sql: "CREATE TABLE nova (id TEXT); INSERT INTO config (chave, valor) VALUES ('x', 'y'); ALTER TABLE nao_existe ADD COLUMN z TEXT;" },
    ];
    await expect(migrar(db, quebrada)).rejects.toBeInstanceOf(ErroMigracao);
    expect(await versaoDoBanco(db)).toBe(VERSAO_ESQUEMA);
    expect(await tabelas(db)).not.toContain('nova');
    expect(await db.all('SELECT chave, valor FROM config')).toEqual([{ chave: 'modo', valor: 'proprio' }]);
    // Depois da falha o banco continua utilizável e a migração corrigida entra.
    const corrigida: Migracao[] = [...MIGRACOES, { versao: VERSAO_ESQUEMA + 1, nome: 'boa', sql: 'CREATE TABLE nova (id TEXT);' }];
    expect(await migrar(db, corrigida)).toEqual([VERSAO_ESQUEMA + 1]);
    expect(await tabelas(db)).toContain('nova');
  });

  test('falha na segunda de duas migrações mantém a primeira', async () => {
    const db = bancoDeTeste();
    const duas: Migracao[] = [
      { versao: 1, nome: 'a', sql: 'CREATE TABLE a (id TEXT);' },
      { versao: 2, nome: 'b', sql: 'CREATE TABLE b (id TEXT); SELECT * FROM inexistente;' },
    ];
    const erro = await migrar(db, duas).catch((e) => e);
    expect(erro).toBeInstanceOf(ErroMigracao);
    expect(erro.versao).toBe(2);
    expect(erro.versaoMantida).toBe(1);
    expect(await versaoDoBanco(db)).toBe(1);
    expect(await tabelas(db)).toEqual(['a']);
  });

  test('banco gravado por app mais novo não é aberto nem alterado', async () => {
    const db = bancoDeTeste();
    await migrar(db);
    await db.exec('PRAGMA user_version = ' + (VERSAO_ESQUEMA + 5));
    await expect(migrar(db)).rejects.toBeInstanceOf(ErroBancoMaisNovo);
    expect(await versaoDoBanco(db)).toBe(VERSAO_ESQUEMA + 5);
  });

  test('versões são sequenciais a partir de 1', () => {
    MIGRACOES.forEach((m, i) => expect(m.versao).toBe(i + 1));
  });

  test('chaves estrangeiras estão ligadas: movimentação sem conta é recusada', async () => {
    const db = bancoDeTeste();
    await migrar(db);
    await expect(
      db.run(
        `INSERT INTO movimentacoes (id, conta_id, chave_dedup, data, descricao, descricao_norm, valor_centavos, natureza, categoria_id, origem, criada_em, atualizada_em)
         VALUES ('m1', 'nao-existe', 'k', '2026-01-01', 'x', 'x', -100, 'despesa', 'outros', 'manual', 't', 't')`,
      ),
    ).rejects.toThrow(/FOREIGN KEY/i);
  });
});
