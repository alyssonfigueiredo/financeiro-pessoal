import * as SecureStore from 'expo-secure-store';

import { ErroCofre, type Credenciais } from './tipos';

// As credenciais do Passport só existem aqui: no Keychain do iOS, atrás da
// biometria (requireAuthentication = biometryCurrentSet), só neste aparelho
// (não entram em backup do iCloud nem migram para outro aparelho) e só com
// código de bloqueio definido. Nunca vão para o SQLite, para log ou para backup.

const CHAVE = 'passport_credenciais';
const OPCOES: SecureStore.SecureStoreOptions = {
  requireAuthentication: true,
  keychainAccessible: SecureStore.WHEN_PASSCODE_SET_THIS_DEVICE_ONLY,
  authenticationPrompt: 'Usar suas credenciais do Passport',
};

/** Verdadeiro quando o aparelho pode guardar com biometria (Face ID ou Touch ID cadastrado). */
export function podeGuardar(): boolean {
  try {
    return SecureStore.canUseBiometricAuthentication();
  } catch {
    return false;
  }
}

/** No aparelho o valor sobrevive ao fechamento do app. */
export const persistente = true;

export async function guardar(c: Credenciais): Promise<void> {
  if (!podeGuardar()) throw new ErroCofre('sem-biometria');
  await SecureStore.setItemAsync(CHAVE, JSON.stringify({ clientId: c.clientId, clientSecret: c.clientSecret }), OPCOES);
}

/** Pede a biometria. Devolve null quando não há nada guardado. */
export async function ler(): Promise<Credenciais | null> {
  let bruto: string | null;
  try {
    bruto = await SecureStore.getItemAsync(CHAVE, OPCOES);
  } catch {
    // Biometria cancelada, bloqueada, ou chave invalidada porque a biometria do aparelho mudou.
    throw new ErroCofre('ilegivel');
  }
  if (!bruto) return null;
  try {
    const v = JSON.parse(bruto) as Partial<Credenciais>;
    if (typeof v.clientId === 'string' && typeof v.clientSecret === 'string') return { clientId: v.clientId, clientSecret: v.clientSecret };
  } catch {
    /* cai no erro abaixo */
  }
  throw new ErroCofre('ilegivel');
}

export async function apagar(): Promise<void> {
  await SecureStore.deleteItemAsync(CHAVE, OPCOES);
}
