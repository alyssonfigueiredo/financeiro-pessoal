import * as SQLite from 'expo-sqlite';

import type { Db, Valor } from '@/core/db/tipos';

const ARQUIVO = 'financeiro.db';

/** Liga o contrato `Db` ao expo-sqlite. É o único arquivo que conhece a biblioteca. */
export async function abrirBanco(): Promise<Db> {
  const sq = await SQLite.openDatabaseAsync(ARQUIVO);
  await sq.execAsync('PRAGMA journal_mode = WAL;');
  let nivel = 0;
  // Uma transação por vez: a seguinte espera a anterior terminar.
  let fila: Promise<unknown> = Promise.resolve();
  return {
    exec: (sql) => sq.execAsync(sql),
    async run(sql, params: Valor[] = []) {
      const r = await sq.runAsync(sql, params);
      return { changes: r.changes };
    },
    all: <T,>(sql: string, params: Valor[] = []) => sq.getAllAsync<T>(sql, params),
    first: <T,>(sql: string, params: Valor[] = []) => sq.getFirstAsync<T>(sql, params),
    async transacao<T>(bloco: () => Promise<T>): Promise<T> {
      if (nivel > 0) return bloco();
      const vez = fila.then(async () => {
        nivel++;
        try {
          let resultado!: T;
          await sq.withTransactionAsync(async () => {
            resultado = await bloco();
          });
          return resultado;
        } finally {
          nivel--;
        }
      });
      fila = vez.catch(() => undefined);
      return vez;
    },
  };
}
