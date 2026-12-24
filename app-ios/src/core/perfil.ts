import { CORES_CATEGORIA, ICONES_CATEGORIA, gravarCategoria, inserirRegraPorTrecho, reclassificar, corrigir, TRECHO_MINIMO, type OpcoesRegra } from './classificacao/aplicar';
import type { Sentido } from './classificacao/regras';
import { gravarOrcamento, renomearConta } from './consultas';
import type { Db, Natureza } from './db/tipos';
import { normalizar } from './texto';

// Perfil: o jeito de uma pessoa organizar as finanças, num arquivo que ela
// mesma escreve ou recebe: categorias, regras, orçamentos, quais contas são
// dela e exceções pontuais. Fica só no aparelho de quem importa. O app público
// não traz perfil de ninguém.

export const FORMATO_PERFIL = 'financeiro-pessoal-perfil';

export interface Perfil {
  formato: typeof FORMATO_PERFIL;
  versao: 1;
  nome?: string;
  categorias: { nome: string; tipo: Natureza; cor?: string; icone?: string }[];
  contas: { final: string; nome?: string; minha?: boolean }[];
  regras: { contem?: string; onde?: 'conta' | 'cartao'; categoria: string; sentido?: Sentido; trata?: 'abate' | 'receita' | 'neutro'; reserva?: boolean; valores?: number[] }[];
  orcamentos: { categoria: string; valor: number }[];
  excecoes: { data: string; valor: number; contem?: string; categoria: string; trata?: 'abate' | 'receita' | 'neutro' | 'despesa' }[];
}

const TIPOS = ['despesa', 'receita', 'neutro'];
const erro = (onde: string, oque: string) => new Error(onde + ': ' + oque);
const texto = (v: unknown, onde: string, max = 80): string => {
  if (typeof v !== 'string' || !v.trim()) throw erro(onde, 'falta o texto');
  if (v.length > max) throw erro(onde, 'texto longo demais');
  return v.trim();
};
const lista = (v: unknown, onde: string): Record<string, unknown>[] => {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.some((x) => !x || typeof x !== 'object' || Array.isArray(x))) throw erro(onde, 'precisa ser uma lista de itens');
  if (v.length > 1000) throw erro(onde, 'itens demais (máximo 1000)');
  return v as Record<string, unknown>[];
};
const dinheiro = (v: unknown, onde: string): number => {
  if (typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) > 1e9) throw erro(onde, 'o valor precisa ser um número em reais, como 1200.50');
  return v;
};
const trataDe = (v: unknown, onde: string, aceitos: string[]) => {
  if (v === undefined) return undefined;
  if (typeof v !== 'string' || !aceitos.includes(v)) throw erro(onde, '"trata" precisa ser um de: ' + aceitos.join(', '));
  return v;
};

/** Lê e valida o texto do perfil. Nada é gravado aqui. */
export function lerPerfil(bruto: string): Perfil {
  let j: Record<string, unknown>;
  try {
    j = JSON.parse(bruto.trim().replace(/^\uFEFF/, '')) as Record<string, unknown>;
  } catch {
    throw new Error('Este texto não é um perfil: não está no formato JSON.');
  }
  if (!j || typeof j !== 'object' || j.formato !== FORMATO_PERFIL) throw new Error('Este arquivo não é um perfil do Financeiro Pessoal.');
  if (j.versao !== 1) throw new Error('Este perfil é de uma versão que este app ainda não lê.');
  const p: Perfil = { formato: FORMATO_PERFIL, versao: 1, categorias: [], contas: [], regras: [], orcamentos: [], excecoes: [] };
  if (j.nome !== undefined) p.nome = texto(j.nome, 'nome', 40);
  lista(j.categorias, 'categorias').forEach((c, i) => {
    const onde = 'categorias, item ' + (i + 1);
    const nome = texto(c.nome, onde, 30);
    if (typeof c.tipo !== 'string' || !TIPOS.includes(c.tipo)) throw erro(onde, '"tipo" precisa ser despesa, receita ou neutro');
    if (c.cor !== undefined && !CORES_CATEGORIA.includes(c.cor as string)) throw erro(onde, 'cor desconhecida');
    if (c.icone !== undefined && !ICONES_CATEGORIA.includes(c.icone as string)) throw erro(onde, 'ícone desconhecido');
    p.categorias.push({ nome, tipo: c.tipo as Natureza, cor: c.cor as string | undefined, icone: c.icone as string | undefined });
  });
  lista(j.contas, 'contas').forEach((c, i) => {
    const onde = 'contas, item ' + (i + 1);
    const final = texto(c.final, onde, 4);
    if (!/^\d{4}$/.test(final)) throw erro(onde, '"final" são os 4 últimos dígitos');
    if (c.minha !== undefined && typeof c.minha !== 'boolean') throw erro(onde, '"minha" precisa ser true ou false');
    p.contas.push({ final, nome: c.nome === undefined ? undefined : texto(c.nome, onde, 30), minha: c.minha as boolean | undefined });
  });
  lista(j.regras, 'regras').forEach((r, i) => {
    const onde = 'regras, item ' + (i + 1);
    const temValores = Array.isArray(r.valores) && r.valores.length > 0;
    const contem = r.contem === undefined && temValores ? undefined : texto(r.contem, onde);
    if (contem !== undefined && normalizar(contem).length < TRECHO_MINIMO) throw erro(onde, 'o trecho "' + contem + '" precisa ter pelo menos ' + TRECHO_MINIMO + ' letras');
    if (r.onde !== undefined && r.onde !== 'conta' && r.onde !== 'cartao') throw erro(onde, '"onde" precisa ser conta ou cartao');
    if (r.sentido !== undefined && r.sentido !== 'entrada' && r.sentido !== 'saida') throw erro(onde, '"sentido" precisa ser entrada ou saida');
    if (r.reserva !== undefined && typeof r.reserva !== 'boolean') throw erro(onde, '"reserva" precisa ser true ou false');
    if (r.valores !== undefined && (!Array.isArray(r.valores) || r.valores.length === 0 || r.valores.length > 50)) throw erro(onde, '"valores" precisa ser uma lista de valores em reais');
    const valores = (r.valores as unknown[] | undefined)?.map((v) => Math.abs(dinheiro(v, onde)));
    p.regras.push({ valores, contem, onde: r.onde as 'conta' | undefined, categoria: texto(r.categoria, onde, 30), sentido: r.sentido as Sentido | undefined, trata: trataDe(r.trata, onde, ['abate', 'receita', 'neutro']) as 'abate' | undefined, reserva: r.reserva as boolean | undefined });
  });
  lista(j.orcamentos, 'orcamentos').forEach((o, i) => {
    const onde = 'orcamentos, item ' + (i + 1);
    const valor = dinheiro(o.valor, onde);
    if (valor < 0) throw erro(onde, 'o valor não pode ser negativo');
    p.orcamentos.push({ categoria: texto(o.categoria, onde, 30), valor });
  });
  lista(j.excecoes, 'excecoes').forEach((e, i) => {
    const onde = 'excecoes, item ' + (i + 1);
    const data = texto(e.data, onde, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) throw erro(onde, 'a data precisa ser como 2026-12-18');
    p.excecoes.push({ data, valor: dinheiro(e.valor, onde), contem: e.contem === undefined ? undefined : texto(e.contem, onde), categoria: texto(e.categoria, onde, 30), trata: trataDe(e.trata, onde, ['abate', 'receita', 'neutro', 'despesa']) as 'abate' | undefined });
  });
  return p;
}

export interface ResultadoPerfil {
  categoriasCriadas: number;
  regras: number;
  orcamentos: number;
  contas: number;
  excecoes: number;
  /** Movimentações que mudaram de classificação. */
  mudaram: number;
  /** O que o perfil pede e não foi possível aplicar agora, em texto para a pessoa. */
  pendencias: string[];
}

/** Aplica o perfil inteiro ou nada. Regras e categorias que já existem são atualizadas, nunca duplicadas. */
export async function aplicarPerfil(db: Db, p: Perfil): Promise<ResultadoPerfil> {
  const r: ResultadoPerfil = { categoriasCriadas: 0, regras: 0, orcamentos: 0, contas: 0, excecoes: 0, mudaram: 0, pendencias: [] };
  await db.transacao(async () => {
    const cats = new Map<string, { id: string; natureza: Natureza }>();
    for (const k of await db.all<{ id: string; nome: string; natureza: Natureza }>('SELECT id, nome, natureza FROM categorias')) {
      cats.set(normalizar(k.nome), k);
      cats.set(k.id, k);
    }
    const categoria = (nome: string, onde: string) => {
      const k = cats.get(normalizar(nome)) ?? cats.get(nome);
      if (!k) throw new Error(onde + ': a categoria "' + nome + '" não existe. Inclua-a em "categorias" ou use o nome de uma que já está no app.');
      return k;
    };

    let n = 0;
    for (const c of p.categorias) {
      const ja = cats.get(normalizar(c.nome));
      if (ja) {
        if (ja.natureza !== c.tipo) throw new Error('A categoria "' + c.nome + '" já existe no app com outro tipo (' + ja.natureza + ').');
        continue;
      }
      const cor = c.cor ?? CORES_CATEGORIA[n % CORES_CATEGORIA.length];
      const icone = c.icone ?? (c.tipo === 'neutro' ? 'pessoas' : c.tipo === 'receita' ? 'moeda' : 'etiqueta');
      n++;
      const id = await gravarCategoria(db, { nome: c.nome, natureza: c.tipo, cor, icone });
      cats.set(normalizar(c.nome), { id, natureza: c.tipo });
      r.categoriasCriadas++;
    }

    for (const c of p.contas) {
      const achadas = await db.all<{ id: string }>('SELECT id FROM contas WHERE numero_mascarado = ?', [c.final]);
      if (achadas.length === 0) {
        r.pendencias.push('Conta ou cartão final ' + c.final + ' ainda não foi importado. Importe o perfil de novo depois de conectar o banco.');
        continue;
      }
      for (const a of achadas) {
        if (c.minha !== undefined) await db.run('UPDATE contas SET confirmada = 1, no_total = ?, motivo_revisao = CASE WHEN ? = 1 THEN NULL ELSE motivo_revisao END WHERE id = ?', [c.minha ? 1 : 0, c.minha ? 1 : 0, a.id]);
        if (c.nome) await renomearConta(db, a.id, c.nome);
        r.contas++;
      }
    }

    for (const [i, g] of p.regras.entries()) {
      const onde = 'regras, item ' + (i + 1);
      const o: OpcoesRegra = { sentido: g.sentido, trata: g.trata, reserva: g.reserva, onde: g.onde, valores: g.valores?.map((v) => Math.round(v * 100)) };
      try {
        await inserirRegraPorTrecho(db, g.contem ?? '', categoria(g.categoria, onde).id, o);
      } catch (e) {
        throw new Error(onde + (g.contem ? ' ("' + g.contem + '")' : '') + ': ' + (e instanceof Error ? e.message.replace(/^regras, item \d+: /, '') : String(e)));
      }
      r.regras++;
    }

    for (const [i, o] of p.orcamentos.entries()) {
      const k = categoria(o.categoria, 'orcamentos, item ' + (i + 1));
      if (k.natureza !== 'despesa') throw new Error('orcamentos, item ' + (i + 1) + ': só categoria de despesa tem orçamento');
      await gravarOrcamento(db, k.id, Math.round(o.valor * 100));
      r.orcamentos++;
    }

    r.mudaram = (await reclassificar(db)).mudaram;

    // Exceções por último: a correção pontual vence qualquer regra.
    for (const [i, e] of p.excecoes.entries()) {
      const k = categoria(e.categoria, 'excecoes, item ' + (i + 1));
      const trecho = e.contem ? normalizar(e.contem) : '';
      const movs = (await db.all<{ id: string; descricao_norm: string; valor_centavos: number }>("SELECT m.id, m.descricao_norm, m.valor_centavos FROM movimentacoes m WHERE m.data = ? AND m.valor_centavos = ? AND m.origem <> 'demo'", [e.data, Math.round(e.valor * 100)])).filter((m) => m.descricao_norm.includes(trecho));
      if (movs.length === 0) {
        r.pendencias.push('Exceção de ' + e.data.split('-').reverse().join('/') + (e.contem ? ' ("' + e.contem + '")' : '') + ': a movimentação ainda não foi importada.');
        continue;
      }
      for (const m of movs) {
        const natureza: Natureza = e.trata === 'abate' || e.trata === 'despesa' ? 'despesa' : e.trata === 'receita' ? 'receita' : e.trata === 'neutro' || k.natureza === 'neutro' ? 'neutro' : m.valor_centavos < 0 ? 'despesa' : 'receita';
        await corrigir(db, m.id, k.id, natureza, false);
        r.excecoes++;
      }
    }
  });
  return r;
}

/** Resumo do que o perfil traz, para a pessoa conferir antes de aplicar. */
export function resumoDoPerfil(p: Perfil): string[] {
  const n = (q: number, um: string, varios: string) => q + ' ' + (q === 1 ? um : varios);
  return [
    p.categorias.length ? n(p.categorias.length, 'categoria', 'categorias') + ': ' + p.categorias.map((c) => c.nome).join(', ') : '',
    p.regras.length ? n(p.regras.length, 'regra', 'regras') + ' de classificação' : '',
    p.orcamentos.length ? n(p.orcamentos.length, 'orçamento mensal', 'orçamentos mensais') : '',
    p.contas.length ? n(p.contas.length, 'conta ou cartão', 'contas ou cartões') + ': final ' + p.contas.map((c) => c.final + (c.minha === false ? ' (de outra pessoa)' : '')).join(', ') : '',
    p.excecoes.length ? n(p.excecoes.length, 'exceção pontual', 'exceções pontuais') : '',
  ].filter(Boolean);
}
