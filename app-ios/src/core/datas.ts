// Datas como texto ISO local ("2026-12-24"), sem fuso: o dia é o dia do usuário.

export const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export const MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const SEMANA = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];

const dois = (n: number) => String(n).padStart(2, '0');

export function isoDe(d: Date): string {
  return d.getFullYear() + '-' + dois(d.getMonth() + 1) + '-' + dois(d.getDate());
}
export function hojeISO(): string {
  return isoDe(new Date());
}
export function partes(iso: string): { ano: number; mes: number; dia: number } {
  const [ano, mes, dia] = iso.split('-').map(Number);
  return { ano, mes, dia: dia || 1 };
}
export function dataLocal(iso: string): Date {
  const { ano, mes, dia } = partes(iso);
  return new Date(ano, mes - 1, dia);
}
export function mesDe(iso: string): string {
  return iso.slice(0, 7);
}
export function somarMes(ym: string, delta: number): string {
  const { ano, mes } = partes(ym + '-01');
  const d = new Date(ano, mes - 1 + delta, 1);
  return d.getFullYear() + '-' + dois(d.getMonth() + 1);
}
export function somarDias(iso: string, delta: number): string {
  const d = dataLocal(iso);
  d.setDate(d.getDate() + delta);
  return isoDe(d);
}
export function diasNoMes(ym: string): number {
  const { ano, mes } = partes(ym + '-01');
  return new Date(ano, mes, 0).getDate();
}
/** Dia do mês limitado ao último dia: dia 31 em fevereiro vira 28 ou 29. */
export function diaNoMes(ym: string, dia: number): string {
  return ym + '-' + dois(Math.min(dia, diasNoMes(ym)));
}
export function diasEntre(a: string, b: string): number {
  return Math.round((dataLocal(b).getTime() - dataLocal(a).getTime()) / 86400000);
}
export function rotuloMes(ym: string): string {
  const { ano, mes } = partes(ym + '-01');
  return MESES[mes - 1] + ' de ' + ano;
}
export function rotuloMesCurto(ym: string): string {
  const { ano, mes } = partes(ym + '-01');
  return MESES_CURTOS[mes - 1] + ' ' + ano;
}
export function rotuloDia(iso: string, hoje = hojeISO()): string {
  if (iso === hoje) return 'Hoje';
  if (iso === somarDias(hoje, -1)) return 'Ontem';
  const { mes, dia } = partes(iso);
  return SEMANA[dataLocal(iso).getDay()] + ', ' + dia + ' de ' + MESES[mes - 1];
}
export function dataCurta(iso: string): string {
  const { mes, dia } = partes(iso);
  return dois(dia) + '/' + dois(mes);
}
export function dataPorExtenso(iso: string): string {
  const { mes, dia } = partes(iso);
  return SEMANA[dataLocal(iso).getDay()] + ', ' + dia + ' de ' + MESES[mes - 1];
}
/** "14:32" a partir de um instante ISO completo. */
export function horaDe(instante: string): string {
  const d = new Date(instante);
  return dois(d.getHours()) + ':' + dois(d.getMinutes());
}

/** "24/12/2026", "24/12/26" ou "24/12" (ano corrente) vira ISO. Nulo se não for uma data que existe. */
export function lerData(texto: string, hoje = hojeISO()): string | null {
  const m = texto.trim().match(/^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2}|\d{4}))?$/);
  if (!m) return null;
  const ano = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : Number(hoje.slice(0, 4));
  const iso = ano + '-' + dois(Number(m[2])) + '-' + dois(Number(m[1]));
  const d = dataLocal(iso);
  return d.getFullYear() === ano && d.getMonth() + 1 === Number(m[2]) && d.getDate() === Number(m[1]) ? iso : null;
}
/** ISO vira "24/12/2026", para preencher campo de data. */
export function dataCampo(iso: string): string {
  const { ano, mes, dia } = partes(iso);
  return dois(dia) + '/' + dois(mes) + '/' + ano;
}
