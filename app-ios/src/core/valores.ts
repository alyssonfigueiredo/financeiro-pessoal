/** "60, 120" ou "1.200,50; 30" vira centavos. Devolve null se algum pedaço não for valor. */
export function lerValores(bruto: string): number[] | null {
  const pedacos = bruto.replace(/r\$/gi, '').split(/;|,\s+|\s+/).map((x) => x.trim()).filter(Boolean);
  const saida: number[] = [];
  for (const x of pedacos) {
    if (!/^\d{1,3}(\.\d{3})*(,\d{1,2})?$|^\d+([.,]\d{1,2})?$/.test(x)) return null;
    const n = /,/.test(x) ? Number(x.replace(/\./g, '').replace(',', '.')) : /^\d{1,3}(\.\d{3})+$/.test(x) ? Number(x.replace(/\./g, '')) : Number(x);
    if (!(n > 0)) return null;
    saida.push(Math.round(n * 100));
  }
  return saida;
}
