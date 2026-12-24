// Colagem inteligente: a pessoa copia a tela "Acesso via API" do Passport
// inteira e o app separa Client ID, Client Secret e os itemIds.

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const SO_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface Colagem {
  clientId: string | null;
  clientSecret: string | null;
  itemIds: string[];
  /** Verdadeiro quando não havia rótulos e a ordem foi presumida (1º ID, 2º segredo, resto conexões). */
  ordemPresumida: boolean;
}

export const ehUuid = (s: string) => SO_UUID.test(s.trim());

const R_ID = /client[\s_-]*id/i;
const R_SEGREDO = /client[\s_-]*secret|\bsecret\b|segredo/i;
const R_ITEM = /item[\s_-]*ids?|conex[aã]o|conex[oõ]es|connection/i;

/**
 * Segredo que não é UUID e veio sem rótulo. O Passport entrega o Client Secret
 * como "pluggy_sk_..." (visto em uso real); qualquer sequência longa de letras,
 * números, "_" e "-" que não seja UUID é tratada do mesmo jeito.
 */
function segredoSolto(texto: string): string | null {
  const pedacos = texto.split(/[\s"'`,;:={}()[\]]+/).filter((p) => /^[A-Za-z0-9_-]{24,}$/.test(p) && !SO_UUID.test(p) && /[A-Za-z]/.test(p));
  return pedacos.find((p) => /_sk_/i.test(p)) ?? pedacos[0] ?? null;
}

/** Primeiro valor depois do rótulo, na mesma linha ou na seguinte. */
function valorDepois(linhas: string[], i: number, rotulo: RegExp): string | null {
  const resto = linhas[i].replace(rotulo, ' ');
  const naLinha = resto.match(UUID)?.[0] ?? resto.replace(/["'`,;{}]/g, ' ').split(/[\s:=]+/).find((p) => p.length >= 16 && !/[^\x21-\x7e]/.test(p));
  if (naLinha) return naLinha;
  for (let j = i + 1; j < Math.min(i + 3, linhas.length); j++) {
    const s = linhas[j].trim();
    if (!s) continue;
    if (R_ID.test(s) || R_SEGREDO.test(s) || R_ITEM.test(s)) return null;
    return s.match(UUID)?.[0] ?? (s.length >= 16 && !/\s/.test(s) ? s : null);
  }
  return null;
}

export function lerColagem(texto: string): Colagem {
  const linhas = texto.split(/\r?\n/);
  let clientId: string | null = null;
  let clientSecret: string | null = null;
  for (let i = 0; i < linhas.length; i++) {
    const l = linhas[i];
    // "Client Secret" contém "client"; testa o segredo antes para não confundir.
    if (!clientSecret && R_SEGREDO.test(l)) {
      clientSecret = valorDepois(linhas, i, R_SEGREDO);
      if (R_ID.test(l.replace(R_SEGREDO, ' ')) && !clientId) clientId = l.match(UUID)?.find((u) => u !== clientSecret) ?? null;
      continue;
    }
    if (!clientId && R_ID.test(l)) clientId = valorDepois(linhas, i, R_ID)?.match(UUID)?.[0] ?? null;
  }
  const todos = [...new Set((texto.match(UUID) ?? []).map((u) => u.toLowerCase()))];
  const rotulado = Boolean(clientId || clientSecret);
  const solto = clientSecret ? null : segredoSolto(texto);
  if (solto) {
    // O segredo se reconhece pelo formato; o Client ID é o UUID rotulado ou o primeiro.
    const id = clientId?.toLowerCase() ?? todos[0] ?? null;
    return { clientId: id, clientSecret: solto, itemIds: todos.filter((u) => u !== id), ordemPresumida: false };
  }
  if (!rotulado) {
    return { clientId: todos[0] ?? null, clientSecret: todos[1] ?? null, itemIds: todos.slice(2), ordemPresumida: todos.length > 0 };
  }
  clientId = clientId?.toLowerCase() ?? null;
  const segredoMin = clientSecret && ehUuid(clientSecret) ? clientSecret.toLowerCase() : clientSecret;
  const itemIds = todos.filter((u) => u !== clientId && u !== segredoMin);
  return { clientId, clientSecret: segredoMin ?? null, itemIds, ordemPresumida: false };
}

/** "3f2a…9c1d": dá para conferir sem expor o valor na tela. */
export function mascarar(valor: string): string {
  const v = valor.trim();
  return v.length <= 10 ? '••••' : v.slice(0, 4) + '…' + v.slice(-4);
}
