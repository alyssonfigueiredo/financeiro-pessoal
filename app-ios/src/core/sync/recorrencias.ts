import { mesDe, somarMes } from '../datas';
import type { Db } from '../db/tipos';

// Conta que se repete: mesma descrição, em pelo menos 3 dos últimos 4 meses
// fechados, com valor parecido. Vira um vencimento previsto, marcado como
// detectado. Recorrência criada ou desligada pela pessoa nunca é mexida.

interface Linha {
  descricao: string;
  descricao_norm: string;
  conta_id: string;
  categoria_id: string;
  mes: string;
  dia: number;
  valor: number;
}

export async function detectarRecorrencias(db: Db, hoje: string): Promise<number> {
  const mesAtual = mesDe(hoje);
  const de = somarMes(mesAtual, -4) + '-01';
  const linhas = await db.all<Linha>(
    `SELECT m.descricao, m.descricao_norm, m.conta_id, m.categoria_id, substr(m.data, 1, 7) AS mes, CAST(substr(m.data, 9, 2) AS INTEGER) AS dia, m.valor_centavos AS valor
       FROM movimentacoes m JOIN contas c ON c.id = m.conta_id
      WHERE m.origem = 'pluggy' AND m.natureza = 'despesa' AND m.valor_centavos < 0 AND c.no_total = 1 AND c.tipo <> 'cartao'
        AND m.data >= ? AND m.data < ?
      ORDER BY m.data`,
    [de, mesAtual + '-01'],
  );
  const grupos = new Map<string, Linha[]>();
  for (const l of linhas) {
    const k = l.conta_id + '|' + l.descricao_norm;
    const g = grupos.get(k);
    if (g) g.push(l);
    else grupos.set(k, [l]);
  }
  const achadas: { id: string; l: Linha; valor: number; dia: number }[] = [];
  for (const [k, g] of grupos) {
    const porMes = new Map<string, Linha>();
    for (const l of g) porMes.set(l.mes, l); // uma por mês: compra repetida no mesmo mês não é conta fixa
    if (porMes.size < 3 || g.length > porMes.size + 1) continue;
    const valores = [...porMes.values()].map((l) => -l.valor).sort((a, b) => a - b);
    const mediana = valores[Math.floor(valores.length / 2)];
    if (valores[0] < mediana * 0.8 || valores[valores.length - 1] > mediana * 1.2) continue;
    const dias = [...porMes.values()].map((l) => l.dia).sort((a, b) => a - b);
    if (dias[dias.length - 1] - dias[0] > 6) continue;
    const ultima = g[g.length - 1];
    achadas.push({ id: 'rd_' + k, l: ultima, valor: ultima.valor, dia: dias[Math.floor(dias.length / 2)] });
  }
  const agora = new Date().toISOString();
  await db.transacao(async () => {
    const manter = new Set(achadas.map((a) => a.id));
    for (const antiga of await db.all<{ id: string }>('SELECT id FROM recorrencias WHERE detectada = 1 AND ativa = 1')) {
      if (!manter.has(antiga.id)) await db.run('DELETE FROM recorrencias WHERE id = ?', [antiga.id]);
    }
    for (const a of achadas) {
      // Editada ou pausada pela pessoa (detectada = 0) fica como ela deixou.
      await db.run(
        `INSERT INTO recorrencias (id, descricao, descricao_norm, categoria_id, conta_id, valor_centavos, dia, ativa, detectada, criada_em)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1, ?)
         ON CONFLICT(id) DO UPDATE SET valor_centavos = excluded.valor_centavos, dia = excluded.dia, categoria_id = excluded.categoria_id, descricao = excluded.descricao
          WHERE recorrencias.detectada = 1`,
        [a.id, a.l.descricao, a.l.descricao_norm, a.l.categoria_id, a.l.conta_id, a.valor, a.dia, agora],
      );
    }
  });
  return achadas.length;
}
