import type { Db } from './tipos';

export type ChaveConfig =
  | 'modo' // 'demo' | 'proprio'; ausente = ainda não escolheu
  | 'bloqueio' // '1' = pedir Face ID ao abrir
  | 'ocultar_valores'
  | 'ocultar_parcelas_futuras'
  | 'ultima_sync_em'
  | 'demo_gerada_em'
  | 'parcelas_no_mes' // '1' = cada parcela conta como despesa no mês da fatura
  | 'tem_credenciais' // '1' = há credenciais do Passport no Keychain (o valor nunca fica aqui)
  | 'avisos'; // '1' = notificações locais ligadas

export async function lerConfig(db: Db, chave: ChaveConfig): Promise<string | null> {
  const linha = await db.first<{ valor: string }>('SELECT valor FROM config WHERE chave = ?', [chave]);
  return linha?.valor ?? null;
}

export async function gravarConfig(db: Db, chave: ChaveConfig, valor: string | null): Promise<void> {
  if (valor === null) await db.run('DELETE FROM config WHERE chave = ?', [chave]);
  else await db.run('INSERT INTO config (chave, valor) VALUES (?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor', [chave, valor]);
}

export async function lerTodaConfig(db: Db): Promise<Partial<Record<ChaveConfig, string>>> {
  const linhas = await db.all<{ chave: ChaveConfig; valor: string }>('SELECT chave, valor FROM config');
  return Object.fromEntries(linhas.map((l) => [l.chave, l.valor]));
}

/** Apaga todos os dados financeiros e preferências. O esquema e as categorias de partida ficam. */
export async function apagarTudo(db: Db): Promise<void> {
  await db.transacao(async () => {
    for (const t of ['divisao_partes', 'divisoes', 'marcas_sync', 'movimentacoes', 'regras', 'recorrencias', 'metas', 'orcamentos', 'cartoes', 'contas', 'conexoes', 'categorias', 'config']) {
      await db.exec('DELETE FROM ' + t);
    }
  });
}
