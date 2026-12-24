import type { ApiPluggy, ContaPluggy, FiltroTransacoes, ItemPluggy, PaginaTransacoes } from './tipos';

// Único destino de rede do app. Qualquer outro endereço é recusado aqui mesmo,
// antes de sair do aparelho.
export const BASE_PLUGGY = 'https://api.pluggy.ai';

export type TipoErroPluggy =
  | 'credenciais' // CLIENT_KEYS_UNAUTHORIZED
  | 'segredo-expirado' // CLIENT_SECRET_EXPIRED
  | 'acesso-desativado' // CLIENT_DISABLED
  | 'ip-bloqueado' // CLIENT_IP_NOT_ALLOWED
  | 'chave-vencida' // 401/403 numa leitura: a apiKey de 2 horas venceu
  | 'nao-encontrado'
  | 'pedido-invalido'
  | 'limite' // 429
  | 'servidor' // 5xx
  | 'sem-rede'
  | 'tempo-esgotado'
  | 'resposta-inesperada';

/** Erro da Pluggy já sem nada sensível: nunca carrega credencial nem corpo do pedido. */
export class ErroPluggy extends Error {
  constructor(
    public readonly tipo: TipoErroPluggy,
    public readonly status: number | null = null,
    public readonly codigo: string | null = null,
    /** Segundos a esperar, quando a Pluggy informa (Retry-After / RateLimit-Reset). */
    public readonly esperar: number | null = null,
  ) {
    super('Pluggy: ' + tipo + (status ? ' (HTTP ' + status + (codigo ? ' ' + codigo : '') + ')' : ''));
    this.name = 'ErroPluggy';
  }
}

export interface Resposta {
  status: number;
  headers: { get(nome: string): string | null };
  text(): Promise<string>;
}
export type Buscar = (url: string, opcoes: { method: string; headers: Record<string, string>; body?: string; signal?: AbortSignal }) => Promise<Resposta>;

export interface OpcoesCliente {
  buscar: Buscar;
  /** Milissegundos por pedido. */
  prazo?: number;
}

const PRAZO = 20000;

async function pedir(o: OpcoesCliente, caminho: string, init: { method: string; headers: Record<string, string>; body?: string }, autenticando = false): Promise<unknown> {
  if (!caminho.startsWith('/')) throw new Error('Caminho inválido');
  const url = BASE_PLUGGY + caminho;
  const controle = new AbortController();
  const relogio = setTimeout(() => controle.abort(), o.prazo ?? PRAZO);
  let r: Resposta;
  try {
    r = await o.buscar(url, { ...init, signal: controle.signal });
  } catch {
    // A mensagem original pode citar a URL com parâmetros; fica só o tipo.
    throw new ErroPluggy(controle.signal.aborted ? 'tempo-esgotado' : 'sem-rede');
  } finally {
    clearTimeout(relogio);
  }
  let corpo: unknown = null;
  try {
    const texto = await r.text();
    corpo = texto ? JSON.parse(texto) : null;
  } catch {
    if (r.status >= 200 && r.status < 300) throw new ErroPluggy('resposta-inesperada', r.status);
  }
  if (r.status >= 200 && r.status < 300) return corpo;
  const codigo = corpo && typeof corpo === 'object' && typeof (corpo as { codeDescription?: unknown }).codeDescription === 'string' ? (corpo as { codeDescription: string }).codeDescription : null;
  if (r.status === 429) {
    const s = Number(r.headers.get('RateLimit-Reset') ?? r.headers.get('Retry-After'));
    throw new ErroPluggy('limite', 429, codigo, Number.isFinite(s) && s > 0 ? Math.min(s, 120) : 60);
  }
  if (codigo === 'CLIENT_IP_NOT_ALLOWED') throw new ErroPluggy('ip-bloqueado', r.status, codigo);
  if (r.status === 401 || r.status === 403) {
    if (codigo === 'CLIENT_SECRET_EXPIRED') throw new ErroPluggy('segredo-expirado', r.status, codigo);
    if (codigo === 'CLIENT_DISABLED') throw new ErroPluggy('acesso-desativado', r.status, codigo);
    throw new ErroPluggy(autenticando ? 'credenciais' : 'chave-vencida', r.status, codigo);
  }
  if (r.status === 404) throw new ErroPluggy('nao-encontrado', 404, codigo);
  if (r.status >= 500) throw new ErroPluggy('servidor', r.status, codigo);
  throw new ErroPluggy('pedido-invalido', r.status, codigo);
}

/** POST /auth: troca Client ID e Client Secret por uma apiKey que vale 2 horas. */
export async function autenticar(o: OpcoesCliente, clientId: string, clientSecret: string): Promise<string> {
  const r = await pedir(o, '/auth', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ clientId, clientSecret }) }, true);
  const chave = r && typeof r === 'object' ? (r as { apiKey?: unknown }).apiKey : null;
  if (typeof chave !== 'string' || !chave) throw new ErroPluggy('resposta-inesperada', 200);
  return chave;
}

function lista<T>(r: unknown): T[] {
  const v = r && typeof r === 'object' ? (r as { results?: unknown }).results : null;
  if (!Array.isArray(v)) throw new ErroPluggy('resposta-inesperada', 200);
  return v as T[];
}

function pagina(r: unknown): PaginaTransacoes {
  const next = r && typeof r === 'object' ? (r as { next?: unknown }).next : null;
  if (next !== null && next !== undefined && (typeof next !== 'string' || !next.startsWith('?'))) throw new ErroPluggy('resposta-inesperada', 200);
  return { results: lista(r), next: (next as string | null | undefined) ?? null };
}

/** Leituras com a apiKey. A chave vive só na memória desta função. */
export function criarApi(o: OpcoesCliente, apiKey: string): ApiPluggy {
  const ler = (caminho: string) => pedir(o, caminho, { method: 'GET', headers: { 'X-API-KEY': apiKey, Accept: 'application/json' } });
  const q = encodeURIComponent;
  return {
    async item(id) {
      const r = await ler('/items/' + q(id));
      if (!r || typeof r !== 'object' || typeof (r as ItemPluggy).status !== 'string') throw new ErroPluggy('resposta-inesperada', 200);
      return r as ItemPluggy;
    },
    async contas(itemId) {
      // GET /accounts é paginado por número (até 500 por página).
      const todas: ContaPluggy[] = [];
      for (let p = 1; p <= 20; p++) {
        const r = await ler('/accounts?itemId=' + q(itemId) + '&pageSize=500&page=' + p);
        todas.push(...lista<ContaPluggy>(r));
        const total = r && typeof r === 'object' ? Number((r as { totalPages?: unknown }).totalPages) : 1;
        if (!(total > p)) break;
      }
      return todas;
    },
    async transacoes(accountId, f: FiltroTransacoes = {}) {
      if (f.dateFrom && f.createdAtFrom) throw new Error('dateFrom e createdAtFrom não podem ir juntos');
      let caminho = '/v2/transactions?accountId=' + q(accountId);
      if (f.dateFrom) caminho += '&dateFrom=' + q(f.dateFrom);
      if (f.dateTo) caminho += '&dateTo=' + q(f.dateTo);
      if (f.createdAtFrom) caminho += '&createdAtFrom=' + q(f.createdAtFrom);
      return pagina(await ler(caminho));
    },
    async maisTransacoes(next) {
      // A documentação manda anexar o `next` como veio: GET /v2/transactions{next}.
      if (!next.startsWith('?')) throw new Error('Cursor inválido');
      return pagina(await ler('/v2/transactions' + next));
    },
  };
}
