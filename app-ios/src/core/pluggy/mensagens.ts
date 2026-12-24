import { ErroPluggy } from './cliente';
import type { ItemPluggy } from './tipos';

// Tradução dos erros para gente: o que houve e o que fazer.

export type Acao = 'tentar' | 'esperar' | 'conferir-credenciais' | 'novo-segredo' | 'abrir-passport' | 'conferir-conexao' | 'nenhuma';

export interface Mensagem {
  titulo: string;
  texto: string;
  acao: Acao;
}

export function mensagemDoErro(e: unknown): Mensagem {
  if (!(e instanceof ErroPluggy)) {
    return { titulo: 'Algo deu errado', texto: 'O app não conseguiu concluir. Tente de novo.', acao: 'tentar' };
  }
  switch (e.tipo) {
    case 'credenciais':
      return { titulo: 'Client ID ou Client Secret não conferem', texto: 'A Pluggy recusou as credenciais. Confira se copiou os dois valores inteiros e se não trocou um pelo outro.', acao: 'conferir-credenciais' };
    case 'segredo-expirado':
      return { titulo: 'O Client Secret venceu', texto: 'No Passport, em Acesso via API, gere um novo secret e cole aqui de novo.', acao: 'novo-segredo' };
    case 'acesso-desativado':
      return { titulo: 'O acesso via API está desativado', texto: 'No Passport, em Acesso via API, o acesso foi desativado ou revogado. Crie o acesso de novo e cole as novas credenciais.', acao: 'abrir-passport' };
    case 'ip-bloqueado':
      return { titulo: 'Esta rede não está autorizada', texto: 'O seu acesso na Pluggy só aceita pedidos de endereços IP específicos. Remova essa restrição no painel da Pluggy ou use uma rede autorizada.', acao: 'abrir-passport' };
    case 'chave-vencida':
      return { titulo: 'A sessão com a Pluggy venceu', texto: 'A chave temporária vale 2 horas. Atualize de novo para o app pedir outra.', acao: 'tentar' };
    case 'nao-encontrado':
      return { titulo: 'A Pluggy não encontrou essa conexão', texto: 'Confira o itemId no Passport, em Acesso via API, Conexões na API. Se você reconectou o banco, o itemId mudou.', acao: 'conferir-conexao' };
    case 'limite':
      return { titulo: 'Muitos pedidos em pouco tempo', texto: 'A Pluggy pediu para esperar ' + (e.esperar ?? 60) + ' segundos. O app continua de onde parou.', acao: 'esperar' };
    case 'servidor':
      return { titulo: 'A Pluggy está com instabilidade', texto: 'O problema é do lado deles. Seus dados já importados continuam aqui. Tente de novo em alguns minutos.', acao: 'tentar' };
    case 'sem-rede':
      return { titulo: 'Sem conexão com a internet', texto: 'Não foi possível falar com a Pluggy. Confira a internet e tente de novo.', acao: 'tentar' };
    case 'tempo-esgotado':
      return { titulo: 'A Pluggy demorou para responder', texto: 'O pedido passou do tempo. Tente de novo; a importação continua de onde parou.', acao: 'tentar' };
    case 'pedido-invalido':
      return { titulo: 'A Pluggy recusou o pedido', texto: 'O pedido foi recusado' + (e.codigo ? ' (' + e.codigo + ')' : '') + '. Tente de novo; se continuar, confira as conexões no Passport.', acao: 'tentar' };
    default:
      return { titulo: 'Resposta inesperada da Pluggy', texto: 'A resposta veio em um formato que o app não reconhece. Nada foi alterado. Tente de novo mais tarde.', acao: 'tentar' };
  }
}

export type Saude = 'em-dia' | 'atualizando' | 'parcial' | 'precisa-acao' | 'falhou';

export interface EstadoConexao {
  saude: Saude;
  titulo: string;
  texto: string;
  /** Verdadeiro quando só a pessoa resolve, no Passport ou no app do banco. */
  dependeDaPessoa: boolean;
}

// Fonte: https://docs.pluggy.ai/en/docs/connections/item-lifecycle
const EXECUCAO: Record<string, string> = {
  INVALID_CREDENTIALS: 'O banco recusou as credenciais da conexão.',
  ACCOUNT_LOCKED: 'O banco bloqueou o acesso desta conta.',
  ACCOUNT_CREDENTIALS_RESET: 'O banco pediu para redefinir a senha.',
  USER_NOT_SUPPORTED: 'Este tipo de conta não é suportado pela conexão.',
  USER_AUTHORIZATION_NOT_GRANTED: 'A autorização no banco não foi concedida.',
  USER_AUTHORIZATION_REVOKED: 'A autorização foi revogada no banco.',
  USER_AUTHORIZATION_EXPIRED: 'A autorização venceu.',
  SITE_NOT_AVAILABLE: 'O banco estava fora do ar na última atualização.',
  CONNECTION_ERROR: 'A Pluggy não conseguiu falar com o banco na última atualização.',
  ALREADY_LOGGED_IN: 'Havia outra sessão aberta no banco na hora da atualização.',
  ACCOUNT_NEEDS_ACTION: 'O banco pede uma ação sua no aplicativo dele.',
  USER_AUTHORIZATION_PENDING: 'Falta aprovar o acesso no aplicativo do banco.',
  INVALID_CREDENTIALS_MFA: 'O código de verificação não foi aceito.',
  USER_INPUT_TIMEOUT: 'O banco pediu um código e o tempo para informar acabou.',
  RESOURCES_LIMIT_EXCEEDED: 'O banco limitou a quantidade de consultas por enquanto.',
  MERGE_ERROR: 'A Pluggy teve um erro ao juntar os dados da última atualização.',
  ERROR: 'A última atualização na Pluggy terminou com erro.',
};

export function estadoDaConexao(item: Pick<ItemPluggy, 'status' | 'executionStatus' | 'error'>): EstadoConexao {
  const exec = item.executionStatus ?? item.error?.code ?? '';
  const motivo = EXECUCAO[exec] ?? '';
  switch (item.status) {
    case 'UPDATED':
      if (exec === 'PARTIAL_SUCCESS') return { saude: 'parcial', titulo: 'Atualizada em parte', texto: 'O banco não entregou tudo na última atualização. O que veio está aqui; o restante chega nas próximas.', dependeDaPessoa: false };
      return { saude: 'em-dia', titulo: 'Em dia', texto: 'A última atualização na Pluggy terminou bem.', dependeDaPessoa: false };
    case 'UPDATING':
      return { saude: 'atualizando', titulo: 'Atualizando na Pluggy', texto: 'A Pluggy está buscando dados novos no banco agora. O app mostra o que já existe; atualize de novo em alguns minutos.', dependeDaPessoa: false };
    case 'WAITING_USER_INPUT':
    case 'WAITING_USER_ACTION':
      return { saude: 'precisa-acao', titulo: 'O banco espera uma ação sua', texto: 'Abra o Passport para concluir a autorização desta conexão.', dependeDaPessoa: true };
    case 'LOGIN_ERROR':
      return { saude: 'precisa-acao', titulo: 'Precisa reconectar', texto: (motivo ? motivo + ' ' : '') + 'Reconecte este banco no Passport. Enquanto isso a Pluggy não entrega dados novos; o que já foi importado continua aqui.', dependeDaPessoa: true };
    case 'OUTDATED':
      return { saude: 'falhou', titulo: 'Última atualização falhou', texto: (motivo || 'A última atualização na Pluggy não terminou.') + ' Os dados anteriores continuam valendo. A Pluggy tenta de novo sozinha.', dependeDaPessoa: exec === 'ACCOUNT_NEEDS_ACTION' || exec === 'USER_AUTHORIZATION_PENDING' };
    default:
      return { saude: 'falhou', titulo: 'Estado desconhecido', texto: 'A Pluggy informou um estado que o app não conhece (' + item.status + ').', dependeDaPessoa: false };
  }
}
