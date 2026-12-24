// Dinheiro é sempre inteiro em centavos. Nada de ponto flutuante em soma.

export function centavos(reais: number): number {
  return Math.round(reais * 100);
}

function milhar(n: number): string {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/** { inteiro: "R$ 5.875", fracao: ",52" } para o número grande com centavos menores. */
export function partesDinheiro(c: number): { sinal: string; inteiro: string; fracao: string } {
  const abs = Math.abs(Math.trunc(c));
  return {
    sinal: c < 0 ? '-' : '',
    inteiro: 'R$ ' + milhar(Math.floor(abs / 100)),
    fracao: ',' + String(abs % 100).padStart(2, '0'),
  };
}

export function dinheiro(c: number): string {
  const p = partesDinheiro(c);
  return p.sinal + p.inteiro + p.fracao;
}

/** Com sinal explícito para entradas: "+R$ 350,00". */
export function dinheiroComSinal(c: number): string {
  return (c > 0 ? '+' : '') + dinheiro(c);
}

/** "1.234,56", "R$ 12,5" ou "12" viram centavos; texto sem número vira null. */
export function lerDinheiro(texto: string): number | null {
  const limpo = texto.replace(/[^\d,.-]/g, '');
  if (!/\d/.test(limpo)) return null;
  const negativo = limpo.trim().startsWith('-');
  const semSinal = limpo.replace(/-/g, '');
  const virgula = semSinal.lastIndexOf(',');
  const normal =
    virgula >= 0
      ? semSinal.slice(0, virgula).replace(/[.,]/g, '') + '.' + semSinal.slice(virgula + 1)
      : semSinal.replace(/\.(?=\d{3}(\D|$))/g, '');
  const n = Number(normal);
  if (!Number.isFinite(n)) return null;
  return (negativo ? -1 : 1) * Math.round(n * 100);
}
