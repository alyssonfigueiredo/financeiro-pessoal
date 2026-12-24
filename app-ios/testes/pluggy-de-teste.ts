import { ErroPluggy } from '../src/core/pluggy/cliente';
import type { ApiPluggy, ContaPluggy, FiltroTransacoes, ItemPluggy, PaginaTransacoes, TransacaoPluggy } from '../src/core/pluggy/tipos';

/** Pluggy de mentira, em memória, com a mesma paginação por cursor e os mesmos filtros da de verdade. */
export class PluggyDeTeste implements ApiPluggy {
  itens = new Map<string, ItemPluggy>();
  contasPorItem = new Map<string, ContaPluggy[]>();
  txs = new Map<string, TransacaoPluggy[]>();
  pagina = 2;
  pedidos: string[] = [];
  /** Falha programada: lança no n-ésimo pedido de transações (contando de 1). */
  falharNoPedido: number | null = null;
  erro: ErroPluggy = new ErroPluggy('servidor', 500);
  private pedidosTx = 0;

  item(id: string): Promise<ItemPluggy> {
    this.pedidos.push('item ' + id);
    const i = this.itens.get(id);
    return i ? Promise.resolve(i) : Promise.reject(new ErroPluggy('nao-encontrado', 404));
  }
  contas(itemId: string): Promise<ContaPluggy[]> {
    this.pedidos.push('contas ' + itemId);
    return Promise.resolve(this.contasPorItem.get(itemId) ?? []);
  }
  transacoes(accountId: string, f: FiltroTransacoes = {}): Promise<PaginaTransacoes> {
    return this.ler(accountId, f, 0);
  }
  maisTransacoes(next: string): Promise<PaginaTransacoes> {
    const q = new URLSearchParams(next.slice(1));
    return this.ler(q.get('accountId')!, { dateFrom: q.get('dateFrom') ?? undefined, createdAtFrom: q.get('createdAtFrom') ?? undefined }, Number(q.get('after')));
  }
  private ler(accountId: string, f: FiltroTransacoes, de: number): Promise<PaginaTransacoes> {
    this.pedidosTx++;
    this.pedidos.push('tx ' + accountId + (f.createdAtFrom ? ' criadas>=' + f.createdAtFrom : '') + (f.dateFrom ? ' data>=' + f.dateFrom : '') + ' após ' + de);
    if (this.falharNoPedido === this.pedidosTx) return Promise.reject(this.erro);
    const todas = (this.txs.get(accountId) ?? []).filter((t) => (!f.createdAtFrom || (t.createdAt ?? '') >= f.createdAtFrom) && (!f.dateFrom || t.date.slice(0, 10) >= f.dateFrom));
    const results = todas.slice(de, de + this.pagina);
    const fim = de + this.pagina >= todas.length;
    const q = new URLSearchParams({ accountId, after: String(de + this.pagina) });
    if (f.createdAtFrom) q.set('createdAtFrom', f.createdAtFrom);
    if (f.dateFrom) q.set('dateFrom', f.dateFrom);
    return Promise.resolve({ results, next: fim ? null : '?' + q.toString() });
  }
}

let seq = 0;
export function tx(parcial: Partial<TransacaoPluggy> & { description: string; amount: number; date: string }): TransacaoPluggy {
  seq++;
  return { id: 'tx-' + seq, type: parcial.amount < 0 ? 'DEBIT' : 'CREDIT', status: 'POSTED', createdAt: parcial.date, ...parcial, amount: Math.abs(parcial.amount) };
}
