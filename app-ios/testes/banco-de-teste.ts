import { DatabaseSync } from 'node:sqlite';

import type { Db, Valor } from '../src/core/db/tipos';

/** SQLite de verdade, em memória, atrás do mesmo contrato que o app usa. */
export function bancoDeTeste(): Db & { fechar(): void } {
  const sqlite = new DatabaseSync(':memory:');
  let nivel = 0;
  const db: Db & { fechar(): void } = {
    async exec(sql) {
      sqlite.exec(sql);
    },
    async run(sql, params: Valor[] = []) {
      const r = sqlite.prepare(sql).run(...params);
      return { changes: Number(r.changes) };
    },
    async all<T>(sql: string, params: Valor[] = []) {
      return sqlite.prepare(sql).all(...params) as T[];
    },
    async first<T>(sql: string, params: Valor[] = []) {
      return (sqlite.prepare(sql).get(...params) as T | undefined) ?? null;
    },
    async transacao(bloco) {
      if (nivel > 0) return bloco();
      nivel++;
      sqlite.exec('BEGIN');
      try {
        const r = await bloco();
        sqlite.exec('COMMIT');
        return r;
      } catch (e) {
        sqlite.exec('ROLLBACK');
        throw e;
      } finally {
        nivel--;
      }
    },
    fechar() {
      sqlite.close();
    },
  };
  return db;
}
