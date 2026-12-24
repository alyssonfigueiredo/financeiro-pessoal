// Contrato mínimo de banco. O app usa expo-sqlite; os testes usam o SQLite do Node.
// Toda a lógica fala só com esta interface, então o mesmo SQL roda nos dois.

export type Valor = string | number | null;

export interface Db {
  exec(sql: string): Promise<void>;
  run(sql: string, params?: Valor[]): Promise<{ changes: number }>;
  all<T>(sql: string, params?: Valor[]): Promise<T[]>;
  first<T>(sql: string, params?: Valor[]): Promise<T | null>;
  /**
   * Tudo ou nada: erro dentro do bloco desfaz todas as escritas dele.
   * Chamada dentro de outra transação entra na de fora (não abre uma nova).
   */
  transacao<T>(bloco: () => Promise<T>): Promise<T>;
}

export type Natureza = 'receita' | 'despesa' | 'neutro';
export type TipoConta = 'conta' | 'cartao' | 'investimento' | 'manual';
export type MotivoNeutro = 'fatura' | 'transferencia' | 'investimento' | 'estorno' | 'parcela-antiga' | 'terceiro' | 'emprestimo';
