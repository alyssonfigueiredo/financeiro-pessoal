/** Minúsculas, sem acento, espaços colapsados. Mesma normalização da versão genérica (normDesc). */
export function normalizar(s: string | null | undefined): string {
  return String(s ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const SIGLAS = /^(pix|ted|doc|cdb|lca|lci|iof|iptu|ipva|ltda|cpf|cnpj|inss|fgts|di|sa|me|tv)$/;
const MIUDAS = /^(de|da|do|das|dos|e|em|para|por|com|a|o|no|na)$/;

/** "SALARIO EMPRESA EXEMPLO LTDA" vira "Salario Empresa Exemplo LTDA". Só apresentação. */
export function descricaoBonita(s: string): string {
  return s
    .trim()
    .split(/\s+/)
    .map((p, i) => {
      const n = p.toLowerCase();
      if (SIGLAS.test(n)) return n.toUpperCase();
      if (i > 0 && MIUDAS.test(n)) return n;
      return n.charAt(0).toUpperCase() + n.slice(1);
    })
    .join(' ');
}
