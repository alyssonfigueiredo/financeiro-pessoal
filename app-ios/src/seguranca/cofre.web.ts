import type { Credenciais } from './tipos';

// A versão web existe só para conferir as telas durante o desenvolvimento.
// Não há Keychain no navegador, então as credenciais ficam apenas na memória
// da aba e somem ao recarregar. Nada é gravado em disco.

let memoria: Credenciais | null = null;

export function podeGuardar(): boolean {
  return true;
}
export const persistente = false;

export async function guardar(c: Credenciais): Promise<void> {
  memoria = { ...c };
}
export async function ler(): Promise<Credenciais | null> {
  return memoria;
}
export async function apagar(): Promise<void> {
  memoria = null;
}
