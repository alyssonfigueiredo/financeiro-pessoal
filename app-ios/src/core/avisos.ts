import { somarDias } from './datas';
import type { Db } from './db/tipos';

// Avisos locais, calculados no aparelho. Sem valor em dinheiro no texto: a
// notificação aparece na tela bloqueada.

export interface Aviso {
  id: string;
  titulo: string;
  corpo: string;
  /** Dia do aviso (yyyy-mm-dd); a hora é fixa, 9h no horário do aparelho. */
  dia: string;
}

export const HORA_DO_AVISO = 9;

export async function planejarAvisos(db: Db, hoje: string): Promise<Aviso[]> {
  const avisos: Aviso[] = [];
  const cartoes = await db.all<{ id: string; nome: string; fatura_vence_em: string | null }>(
    "SELECT c.id, c.nome, k.fatura_vence_em FROM contas c JOIN cartoes k ON k.conta_id = c.id WHERE c.no_total = 1 AND c.conexao_id IS NOT NULL",
  );
  for (const c of cartoes) {
    if (!c.fatura_vence_em) continue;
    const dia = somarDias(c.fatura_vence_em, -3);
    if (dia > hoje) avisos.push({ id: 'fatura-' + c.id, titulo: 'Fatura vence em 3 dias', corpo: c.nome + ' vence no dia ' + c.fatura_vence_em.slice(8, 10) + '/' + c.fatura_vence_em.slice(5, 7) + '.', dia });
  }
  const conexoes = await db.all<{ id: string; instituicao: string; consentimento_expira_em: string | null }>('SELECT id, instituicao, consentimento_expira_em FROM conexoes');
  for (const x of conexoes) {
    if (!x.consentimento_expira_em) continue;
    const fim = x.consentimento_expira_em.slice(0, 10);
    const dia = somarDias(fim, -7);
    if (dia > hoje) avisos.push({ id: 'autorizacao-' + x.id, titulo: 'Autorização do banco vence em 7 dias', corpo: 'Renove a conexão com ' + x.instituicao + ' no Passport para o app continuar atualizando.', dia });
  }
  return avisos.sort((a, b) => a.dia.localeCompare(b.dia) || a.id.localeCompare(b.id));
}
