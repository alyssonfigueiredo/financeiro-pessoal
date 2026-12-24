// Só campos que constam na especificação oficial (https://api.pluggy.ai/oas3.json)
// e nos guias em https://docs.pluggy.ai. Nada aqui é suposto.

export interface ItemPluggy {
  id: string;
  connector?: { id?: number; name?: string; isOpenFinance?: boolean } | null;
  /** UPDATING | WAITING_USER_INPUT | WAITING_USER_ACTION | UPDATED | LOGIN_ERROR | OUTDATED */
  status: string;
  executionStatus?: string | null;
  error?: { code: string; message: string; providerMessage?: string } | null;
  lastUpdatedAt?: string | null;
  consentExpiresAt?: string | null;
}

export interface ContaPluggy {
  id: string;
  type: 'BANK' | 'CREDIT';
  subtype?: 'SAVINGS_ACCOUNT' | 'CHECKING_ACCOUNT' | 'CREDIT_CARD' | null;
  number?: string | null;
  name?: string | null;
  marketingName?: string | null;
  balance?: number | null;
  itemId: string;
  taxNumber?: string | null;
  owner?: string | null;
  currencyCode?: string | null;
  creditData?: {
    brand?: string | null;
    balanceCloseDate?: string | null;
    balanceDueDate?: string | null;
    availableCreditLimit?: number | null;
    creditLimit?: number | null;
    holderType?: 'MAIN' | 'ADDITIONAL' | null;
  } | null;
}

export interface TransacaoPluggy {
  id: string;
  accountId?: string;
  description: string;
  descriptionRaw?: string | null;
  amount: number;
  date: string;
  type?: 'DEBIT' | 'CREDIT';
  status?: 'POSTED' | 'PENDING';
  /** Só vem preenchida em assinaturas Pro; o app funciona sem ela. */
  category?: string | null;
  operationType?: string | null;
  createdAt?: string;
  paymentData?: {
    payer?: { name?: string | null } | null;
    receiver?: { name?: string | null } | null;
    paymentMethod?: string | null;
  } | null;
  creditCardMetadata?: {
    installmentNumber?: number | null;
    totalInstallments?: number | null;
    purchaseDate?: string | null;
    billId?: string | null;
    paymentType?: 'SINGLE' | 'INSTALLMENT' | null;
  } | null;
}

export interface PaginaTransacoes {
  results: TransacaoPluggy[];
  /** Query string pronta da próxima página ("?accountId=...&after=..."), ou null no fim. */
  next: string | null;
}

export interface FiltroTransacoes {
  /** yyyy-mm-dd. Não pode ir junto com createdAtFrom. */
  dateFrom?: string;
  dateTo?: string;
  /** yyyy-mm-ddThh:mm:ss.000Z */
  createdAtFrom?: string;
}

/** O que a sincronização precisa da Pluggy, já autenticado. */
export interface ApiPluggy {
  item(id: string): Promise<ItemPluggy>;
  contas(itemId: string): Promise<ContaPluggy[]>;
  transacoes(accountId: string, filtro?: FiltroTransacoes): Promise<PaginaTransacoes>;
  /** Continua de um `next` devolvido antes, usado exatamente como veio. */
  maisTransacoes(next: string): Promise<PaginaTransacoes>;
}
