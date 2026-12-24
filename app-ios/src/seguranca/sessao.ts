import type { Credenciais } from './tipos';

// O que fica só na memória enquanto o app está aberto: as credenciais já
// liberadas pela biometria e a apiKey temporária da Pluggy (vale 2 horas).
// Tudo é esquecido quando o app vai para o segundo plano.

const VALIDADE_CHAVE = 100 * 60 * 1000; // margem sobre as 2 horas

let credenciais: Credenciais | null = null;
let chave: { valor: string; ate: number } | null = null;

export const sessao = {
  credenciais: () => credenciais,
  lembrarCredenciais(c: Credenciais) {
    credenciais = { ...c };
  },
  apiKey: () => (chave && chave.ate > Date.now() ? chave.valor : null),
  lembrarApiKey(valor: string) {
    chave = { valor, ate: Date.now() + VALIDADE_CHAVE };
  },
  esquecerApiKey() {
    chave = null;
  },
  esquecerTudo() {
    credenciais = null;
    chave = null;
  },
};
