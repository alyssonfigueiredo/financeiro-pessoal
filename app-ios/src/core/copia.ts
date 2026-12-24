import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { scryptAsync } from '@noble/hashes/scrypt.js';

import { VERSAO_ESQUEMA } from './db/migracoes';
import type { Db, Valor } from './db/tipos';

// Exportação, cópia de segurança cifrada e restauração.
// As credenciais do Passport nunca entram: ficam só no Keychain.

const FORMATO = 'financeiro-pessoal';
// Ordem em que as tabelas podem ser recriadas sem quebrar referência.
const TABELAS = ['config', 'conexoes', 'contas', 'cartoes', 'categorias', 'orcamentos', 'movimentacoes', 'regras', 'metas', 'recorrencias', 'divisoes', 'divisao_partes', 'viagens', 'marcas_sync'] as const;
// Preferências deste aparelho que não viajam na cópia.
const CONFIG_LOCAL = ['bloqueio', 'tem_credenciais', 'avisos'];

export interface Copia {
  formato: typeof FORMATO;
  esquema: number;
  exportado_em: string;
  tabelas: Record<string, Record<string, Valor>[]>;
}

export async function exportarJSON(db: Db, agora = new Date()): Promise<string> {
  const tabelas: Copia['tabelas'] = {};
  for (const t of TABELAS) {
    const linhas = await db.all<Record<string, Valor>>('SELECT * FROM ' + t);
    tabelas[t] = t === 'config' ? linhas.filter((l) => !CONFIG_LOCAL.includes(String(l.chave))) : linhas;
  }
  const copia: Copia = { formato: FORMATO, esquema: VERSAO_ESQUEMA, exportado_em: agora.toISOString(), tabelas };
  return JSON.stringify(copia);
}

/** Uma célula de planilha. Texto que começa com = + - @ ganha apóstrofo, para nunca virar fórmula. */
function celula(v: string | number | null): string {
  if (v === null) return '';
  let s = String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[";\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

/** Movimentações em CSV para planilha brasileira: ponto e vírgula, vírgula decimal, UTF-8 com BOM. */
export async function exportarCSV(db: Db): Promise<string> {
  const linhas = await db.all<{ data: string; descricao: string; valor_centavos: number; natureza: string; categoria: string; conta: string; instituicao: string | null; parcela_num: number | null; parcela_total: number | null; status: string; origem: string }>(
    `SELECT m.data, m.descricao, m.valor_centavos, m.natureza, k.nome AS categoria, c.nome AS conta, c.instituicao, m.parcela_num, m.parcela_total, m.status, m.origem
       FROM movimentacoes m JOIN contas c ON c.id = m.conta_id JOIN categorias k ON k.id = m.categoria_id
      ORDER BY m.data, m.id`,
  );
  const valor = (c: number) => (c < 0 ? '-' : '') + Math.floor(Math.abs(c) / 100) + ',' + String(Math.abs(c) % 100).padStart(2, '0');
  const corpo = linhas.map((l) =>
    [l.data, celula(l.descricao), valor(l.valor_centavos), l.natureza, celula(l.categoria), celula(l.conta), celula(l.instituicao), l.parcela_total ? l.parcela_num + '/' + l.parcela_total : '', l.status, l.origem].join(';'),
  );
  return '\ufeff' + ['data;descricao;valor;natureza;categoria;conta;instituicao;parcela;situacao;origem', ...corpo].join('\r\n') + '\r\n';
}

/* ---------- cifra ---------- */

const MAGICA = [0x46, 0x50, 0x42, 0x31]; // "FPB1"
// scrypt N=2^15, r=8, p=1: cerca de 32 MB e uma fração de segundo por tentativa.
const SCRYPT = { N: 2 ** 15, r: 8, p: 1, dkLen: 32 };
export const SENHA_MINIMA = 10;

export class ErroCopia extends Error {
  constructor(public readonly tipo: 'senha-curta' | 'nao-e-copia' | 'senha-errada' | 'conteudo-invalido' | 'versao-mais-nova') {
    super('Cópia: ' + tipo);
    this.name = 'ErroCopia';
  }
}

/** Cifra com XChaCha20-Poly1305 e chave derivada da senha. Sem a senha, o arquivo não abre: nem nós conseguimos recuperar. */
export async function cifrar(texto: string, senha: string, aleatorio: (n: number) => Uint8Array): Promise<Uint8Array> {
  if (senha.length < SENHA_MINIMA) throw new ErroCopia('senha-curta');
  const sal = aleatorio(16);
  const nonce = aleatorio(24);
  const chave = await scryptAsync(new TextEncoder().encode(senha.normalize('NFKC')), sal, SCRYPT);
  const cifrado = xchacha20poly1305(chave, nonce).encrypt(new TextEncoder().encode(texto));
  const saida = new Uint8Array(4 + 16 + 24 + cifrado.length);
  saida.set(MAGICA, 0);
  saida.set(sal, 4);
  saida.set(nonce, 20);
  saida.set(cifrado, 44);
  return saida;
}

export async function decifrar(bytes: Uint8Array, senha: string): Promise<string> {
  if (bytes.length < 44 + 16 || MAGICA.some((b, i) => bytes[i] !== b)) throw new ErroCopia('nao-e-copia');
  const chave = await scryptAsync(new TextEncoder().encode(senha.normalize('NFKC')), bytes.slice(4, 20), SCRYPT);
  try {
    return new TextDecoder().decode(xchacha20poly1305(chave, bytes.slice(20, 44)).decrypt(bytes.slice(44)));
  } catch {
    // Senha errada e arquivo adulterado dão o mesmo erro: a cifra é autenticada.
    throw new ErroCopia('senha-errada');
  }
}

/* ---------- restauração ---------- */

/**
 * Substitui os dados do aparelho pelos da cópia, tudo ou nada. Só entram
 * tabelas e colunas que este app conhece; o resto do arquivo é ignorado.
 */
export async function restaurar(db: Db, json: string): Promise<{ movimentacoes: number; contas: number }> {
  let copia: Copia;
  try {
    copia = JSON.parse(json) as Copia;
  } catch {
    throw new ErroCopia('conteudo-invalido');
  }
  if (!copia || copia.formato !== FORMATO || typeof copia.esquema !== 'number' || !copia.tabelas || typeof copia.tabelas !== 'object') throw new ErroCopia('conteudo-invalido');
  if (copia.esquema > VERSAO_ESQUEMA) throw new ErroCopia('versao-mais-nova');
  const locais = await db.all<{ chave: string; valor: string }>('SELECT chave, valor FROM config WHERE chave IN (' + CONFIG_LOCAL.map(() => '?').join(',') + ')', CONFIG_LOCAL);
  await db.transacao(async () => {
    for (const t of [...TABELAS].reverse()) await db.exec('DELETE FROM ' + t);
    for (const t of TABELAS) {
      const linhas = copia.tabelas[t];
      if (linhas === undefined) continue;
      if (!Array.isArray(linhas)) throw new ErroCopia('conteudo-invalido');
      const colunas = (await db.all<{ name: string }>('PRAGMA table_info(' + t + ')')).map((c) => c.name);
      for (const l of linhas) {
        if (!l || typeof l !== 'object') throw new ErroCopia('conteudo-invalido');
        if (t === 'config' && CONFIG_LOCAL.includes(String(l.chave))) continue;
        const usadas = colunas.filter((c) => c in l);
        const valores = usadas.map((c) => l[c]);
        if (valores.some((v) => v !== null && typeof v !== 'string' && typeof v !== 'number')) throw new ErroCopia('conteudo-invalido');
        try {
          await db.run('INSERT INTO ' + t + ' (' + usadas.join(', ') + ') VALUES (' + usadas.map(() => '?').join(', ') + ')', valores);
        } catch {
          throw new ErroCopia('conteudo-invalido');
        }
      }
    }
    for (const l of locais) await db.run('INSERT OR REPLACE INTO config (chave, valor) VALUES (?, ?)', [l.chave, l.valor]);
    // Cópia de demonstração continua demonstração; qualquer outra é dado próprio.
    await db.run("INSERT OR IGNORE INTO config (chave, valor) VALUES ('modo', 'proprio')");
  });
  const n = await db.first<{ m: number; c: number }>('SELECT (SELECT COUNT(*) FROM movimentacoes) AS m, (SELECT COUNT(*) FROM contas) AS c');
  return { movimentacoes: n?.m ?? 0, contas: n?.c ?? 0 };
}

export function mensagemDaCopia(e: unknown): string {
  if (!(e instanceof ErroCopia)) return 'Não foi possível concluir. Nada foi alterado.';
  switch (e.tipo) {
    case 'senha-curta': return 'A senha precisa ter pelo menos ' + SENHA_MINIMA + ' caracteres.';
    case 'nao-e-copia': return 'Este arquivo não é uma cópia de segurança do Financeiro Pessoal.';
    case 'senha-errada': return 'A senha não abre este arquivo, ou o arquivo foi alterado. Nada foi mudado no aparelho.';
    case 'versao-mais-nova': return 'Esta cópia foi feita por uma versão mais nova do app. Atualize o app para restaurar.';
    default: return 'O conteúdo da cópia não é válido. Nada foi mudado no aparelho.';
  }
}
