import { ErroPluggy } from './cliente';
import { estadoDaConexao, mensagemDoErro, type EstadoConexao, type Mensagem } from './mensagens';
import type { ApiPluggy } from './tipos';

export interface ConexaoValidada {
  itemId: string;
  ok: boolean;
  instituicao: string | null;
  contas: number;
  cartoes: number;
  estado: EstadoConexao | null;
  problema: Mensagem | null;
}

export interface Validacao {
  conexoes: ConexaoValidada[];
  /** Quantas conexões podem ser importadas. */
  validas: number;
}

/**
 * Confere cada itemId com GET /items/{id} e GET /accounts?itemId=.
 * Erro de uma conexão não derruba as outras; erro de rede ou de limite derruba tudo
 * (não adianta continuar), e sobe para quem chamou.
 */
export async function validarConexoes(api: ApiPluggy, itemIds: string[], aoAvancar?: (feitas: number, total: number) => void): Promise<Validacao> {
  const conexoes: ConexaoValidada[] = [];
  for (const itemId of itemIds) {
    try {
      const item = await api.item(itemId);
      const contas = await api.contas(itemId);
      conexoes.push({
        itemId,
        ok: true,
        instituicao: item.connector?.name ?? null,
        contas: contas.filter((c) => c.type === 'BANK').length,
        cartoes: contas.filter((c) => c.type === 'CREDIT').length,
        estado: estadoDaConexao(item),
        problema: null,
      });
    } catch (e) {
      if (e instanceof ErroPluggy && (e.tipo === 'nao-encontrado' || e.tipo === 'pedido-invalido')) {
        conexoes.push({ itemId, ok: false, instituicao: null, contas: 0, cartoes: 0, estado: null, problema: mensagemDoErro(e) });
      } else throw e;
    }
    aoAvancar?.(conexoes.length, itemIds.length);
  }
  return { conexoes, validas: conexoes.filter((c) => c.ok).length };
}

/* ---------- máquina de estados do assistente ---------- */

export type Passo =
  | { passo: 'explicar' }
  | { passo: 'colar'; aviso?: string }
  | { passo: 'conferir'; clientId: string; clientSecret: string; itemIds: string[]; ordemPresumida: boolean }
  | { passo: 'validando'; etapa: 'credenciais' | 'conexoes'; feitas: number; total: number }
  | { passo: 'resultado'; validacao: Validacao }
  | { passo: 'guardando' }
  | { passo: 'erro'; mensagem: Mensagem; voltarPara: 'colar' | 'conferir' }
  | { passo: 'pronto'; conexoes: number };

export type Evento =
  | { tipo: 'comecar' }
  | { tipo: 'colou'; clientId: string | null; clientSecret: string | null; itemIds: string[]; ordemPresumida: boolean }
  | { tipo: 'trocar-id-e-segredo' }
  | { tipo: 'validar' }
  | { tipo: 'credenciais-ok'; total: number }
  | { tipo: 'avancou'; feitas: number; total: number }
  | { tipo: 'validou'; validacao: Validacao }
  | { tipo: 'falhou'; mensagem: Mensagem }
  | { tipo: 'guardar' }
  | { tipo: 'guardou'; conexoes: number }
  | { tipo: 'voltar' };

/** Transições do assistente. Evento que não cabe no passo atual é ignorado. */
export function avancar(atual: Passo, e: Evento, ultimaColagem?: Extract<Passo, { passo: 'conferir' }>): Passo {
  switch (e.tipo) {
    case 'comecar':
      return atual.passo === 'explicar' ? { passo: 'colar' } : atual;
    case 'colou': {
      if (atual.passo !== 'colar') return atual;
      if (!e.clientId || !e.clientSecret) return { passo: 'colar', aviso: 'Não encontrei o Client ID e o Client Secret no texto colado. Copie os dois do Passport, em Acesso via API.' };
      if (!e.itemIds.length) return { passo: 'colar', aviso: 'Encontrei as credenciais, mas nenhum itemId. No Passport, em Conexões na API, copie o itemId que aparece embaixo de cada banco e cole junto.' };
      return { passo: 'conferir', clientId: e.clientId, clientSecret: e.clientSecret, itemIds: e.itemIds, ordemPresumida: e.ordemPresumida };
    }
    case 'trocar-id-e-segredo':
      return atual.passo === 'conferir' ? { ...atual, clientId: atual.clientSecret, clientSecret: atual.clientId } : atual;
    case 'validar':
      return atual.passo === 'conferir' ? { passo: 'validando', etapa: 'credenciais', feitas: 0, total: atual.itemIds.length } : atual;
    case 'credenciais-ok':
      return atual.passo === 'validando' ? { passo: 'validando', etapa: 'conexoes', feitas: 0, total: e.total } : atual;
    case 'avancou':
      return atual.passo === 'validando' ? { passo: 'validando', etapa: 'conexoes', feitas: e.feitas, total: e.total } : atual;
    case 'validou':
      return atual.passo === 'validando' ? { passo: 'resultado', validacao: e.validacao } : atual;
    case 'falhou':
      return atual.passo === 'validando' || atual.passo === 'guardando' ? { passo: 'erro', mensagem: e.mensagem, voltarPara: 'conferir' } : atual;
    case 'guardar':
      return atual.passo === 'resultado' && atual.validacao.validas > 0 ? { passo: 'guardando' } : atual;
    case 'guardou':
      return atual.passo === 'guardando' ? { passo: 'pronto', conexoes: e.conexoes } : atual;
    case 'voltar':
      if (atual.passo === 'erro' || atual.passo === 'resultado') return ultimaColagem ?? { passo: 'colar' };
      if (atual.passo === 'conferir') return { passo: 'colar' };
      if (atual.passo === 'colar') return { passo: 'explicar' };
      return atual;
  }
}
