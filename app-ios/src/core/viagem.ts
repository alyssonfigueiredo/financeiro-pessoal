import { despesasNoPeriodo, type LinhaMov } from './consultas';
import { diasEntre, somarDias } from './datas';
import type { Db } from './db/tipos';

// Modo viagem: um período com teto de gasto. Soma as despesas do período pelas
// datas; nada é etiquetado nem guardado além da própria viagem.

export interface Viagem {
  id: string;
  destino: string;
  inicio: string;
  fim: string;
  teto_total_centavos: number | null;
  teto_diario_centavos: number | null;
  /** Centavos de real por unidade da moeda de lá, informado pela pessoa. */
  cambio_centavos: number | null;
  ativa: number;
}

export async function listarViagens(db: Db): Promise<Viagem[]> {
  return db.all<Viagem>('SELECT id, destino, inicio, fim, teto_total_centavos, teto_diario_centavos, cambio_centavos, ativa FROM viagens ORDER BY ativa DESC, inicio DESC');
}
export async function viagemAtiva(db: Db): Promise<Viagem | null> {
  return (await db.first<Viagem>('SELECT id, destino, inicio, fim, teto_total_centavos, teto_diario_centavos, cambio_centavos, ativa FROM viagens WHERE ativa = 1')) ?? null;
}

export async function gravarViagem(db: Db, v: Omit<Viagem, 'id' | 'ativa'> & { id?: string }): Promise<string> {
  const destino = v.destino.trim().replace(/\s+/g, ' ');
  if (destino.length < 2 || destino.length > 40) throw new Error('Escreva o destino');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.inicio) || !/^\d{4}-\d{2}-\d{2}$/.test(v.fim)) throw new Error('Informe as datas de início e fim');
  if (v.fim < v.inicio) throw new Error('O fim não pode ser antes do início');
  if (diasEntre(v.inicio, v.fim) > 365) throw new Error('A viagem pode ter até um ano');
  for (const x of [v.teto_total_centavos, v.teto_diario_centavos, v.cambio_centavos]) if (x !== null && !(x > 0)) throw new Error('Os valores precisam ser maiores que zero');
  if (v.id) {
    await db.run('UPDATE viagens SET destino = ?, inicio = ?, fim = ?, teto_total_centavos = ?, teto_diario_centavos = ?, cambio_centavos = ? WHERE id = ?', [destino, v.inicio, v.fim, v.teto_total_centavos, v.teto_diario_centavos, v.cambio_centavos, v.id]);
    return v.id;
  }
  const id = 'vg_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  await db.transacao(async () => {
    // Uma ativa por vez: a nova assume.
    await db.run('UPDATE viagens SET ativa = 0');
    await db.run('INSERT INTO viagens (id, destino, inicio, fim, teto_total_centavos, teto_diario_centavos, cambio_centavos, ativa, criada_em) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)', [id, destino, v.inicio, v.fim, v.teto_total_centavos, v.teto_diario_centavos, v.cambio_centavos, new Date().toISOString()]);
  });
  return id;
}

export async function ativarViagem(db: Db, id: string, ativa: boolean): Promise<void> {
  await db.transacao(async () => {
    if (ativa) await db.run('UPDATE viagens SET ativa = 0');
    await db.run('UPDATE viagens SET ativa = ? WHERE id = ?', [ativa ? 1 : 0, id]);
  });
}
export async function apagarViagem(db: Db, id: string): Promise<void> {
  await db.run('DELETE FROM viagens WHERE id = ?', [id]);
}

export interface ResumoViagem {
  dias: number;
  /** Dias da viagem já vividos até hoje (0 antes de começar). */
  diasPassados: number;
  gasto: number;
  mediaDia: number;
  /** Teto por dia: o informado, ou o total dividido pelos dias. Nulo sem teto nenhum. */
  tetoDiario: number | null;
  /** Nulo sem teto total. Negativo quando estourou. */
  restante: number | null;
  /** Quanto dá para gastar por dia daqui até o fim sem estourar o total. */
  porDiaRestante: number | null;
  diasAcimaDoTeto: number;
  porDia: { data: string; gasto: number }[];
  itens: LinhaMov[];
}

export async function resumoViagem(db: Db, v: Viagem, hoje: string): Promise<ResumoViagem> {
  const itens = await despesasNoPeriodo(db, v.inicio, v.fim);
  const dias = diasEntre(v.inicio, v.fim) + 1;
  const diasPassados = hoje < v.inicio ? 0 : Math.min(dias, diasEntre(v.inicio, hoje) + 1);
  const mapa = new Map<string, number>();
  for (const m of itens) mapa.set(m.data, (mapa.get(m.data) ?? 0) - (m.parte_centavos ?? m.valor_centavos));
  const porDia = Array.from({ length: diasPassados }, (_, i) => {
    const data = somarDias(v.inicio, i);
    return { data, gasto: mapa.get(data) ?? 0 };
  });
  const gasto = [...mapa.values()].reduce((s, x) => s + x, 0);
  const tetoDiario = v.teto_diario_centavos ?? (v.teto_total_centavos ? Math.floor(v.teto_total_centavos / dias) : null);
  const restante = v.teto_total_centavos === null ? null : v.teto_total_centavos - gasto;
  const diasQueFaltam = dias - diasPassados + (hoje >= v.inicio && hoje <= v.fim ? 1 : 0);
  return {
    dias,
    diasPassados,
    gasto,
    mediaDia: diasPassados ? Math.round(gasto / diasPassados) : 0,
    tetoDiario,
    restante,
    porDiaRestante: restante !== null && restante > 0 && diasQueFaltam > 0 ? Math.floor(restante / diasQueFaltam) : null,
    diasAcimaDoTeto: tetoDiario === null ? 0 : porDia.filter((d) => d.gasto > tetoDiario).length,
    porDia,
    itens,
  };
}
