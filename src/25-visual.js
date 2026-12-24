/* ---------- linguagem visual: tema, ícones e peças pequenas ----------
   Um só conjunto de cores (grafite, lima e menta) em duas versões, escura e
   clara. Os ícones são traços desenhados aqui, sem fonte nem arquivo de fora. */
function temaEscolhido() {
  try { return localStorage.getItem('fp:tema') || 'escuro'; } catch { return 'escuro'; }
}
// 'escuro' (padrão), 'claro' ou 'auto' (acompanha o aparelho).
function aplicarTema(novo) {
  try {
    if (novo) localStorage.setItem('fp:tema', novo);
    const raiz = document.documentElement;
    if (!raiz) return;
    const escolha = novo || temaEscolhido();
    const claro = escolha === 'claro' ||
      (escolha === 'auto' && Boolean(window.matchMedia?.('(prefers-color-scheme: light)').matches));
    if (claro) raiz.setAttribute('data-tema', 'claro'); else raiz.removeAttribute('data-tema');
  } catch {}
}
aplicarTema();
try {
  window.matchMedia?.('(prefers-color-scheme: light)').addEventListener?.('change', () => aplicarTema());
} catch {}

const ICONES = {
  home: 'M4 11.5 12 5l8 6.5V19a1 1 0 0 1-1 1h-4v-5H9v5H5a1 1 0 0 1-1-1z',
  lista: 'M8.5 7h11M8.5 12h11M8.5 17h11M4.5 7h.01M4.5 12h.01M4.5 17h.01',
  cartao: 'M5.5 5.5h13a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2zM3.5 10.5h17M7 15h3',
  alvo: 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 12h.01',
  dividir: 'M7 8h12m0 0-3-3m3 3-3 3M17 16H5m0 0 3 3m-3-3 3-3',
  mais: 'M12 5v14M5 12h14',
  sino: 'M6.5 16.5v-5a5.5 5.5 0 0 1 11 0v5l1.5 2h-14zM10 20.5a2 2 0 0 0 4 0',
  olho: 'M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',
  'olho-off': 'M4 4l16 16M9.9 5.8a9.7 9.7 0 0 1 2.1-.3c6 0 9.5 6.5 9.5 6.5a16 16 0 0 1-2.9 3.7M6.3 7.6A15.6 15.6 0 0 0 2.5 12s3.5 6.5 9.5 6.500a9.6 9.6 0 0 0 4.2-1M10 10a2.8 2.8 0 0 0 4 4',
  busca: 'M11 4.500a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM16 16l4 4',
  filtro: 'M5 7h14M8 12h8M10.5 17h3',
  'seta-e': 'M14.5 5.5 8 12l6.5 6.5',
  'seta-d': 'M9.5 5.5 16 12l-6.5 6.5',
  'seta-b': 'M5.5 9.5 12 16l6.5-6.5',
  entra: 'M12 5v14m0 0-6-6m6 6 6-6',
  sai: 'M12 19V5m0 0-6 6m6-6 6 6',
  neutro: 'M4 12h16m0 0-5-5m5 5-5 5',
  cupom: 'M6.5 3.500h11v17l-2.750-1.750L12 20.500l-2.750-1.750L6.5 20.500zM9.5 8.500h5M9.5 12h5',
  ler: 'M4.5 8.500v-3a1 1 0 0 1 1-1h3M15.5 4.500h3a1 1 0 0 1 1 1v3M19.5 15.500v3a1 1 0 0 1-1 1h-3M8.5 19.500h-3a1 1 0 0 1-1-1v-3M8 12h8',
  carrinho: 'M3.5 5h2.200l2 9.500h9.600l1.7-6.500H7M8.5 18.500a1 1 0 1 0 2 0 1 1 0 0 0-2 0zM15.5 18.500a1 1 0 1 0 2 0 1 1 0 0 0-2 0z',
  talher: 'M7 3.500v7a2 2 0 0 0 2 2v8M5 3.500V9a2 2 0 0 0 2 2M9 3.500V9M16.5 3.500c-1.7 1-2.5 3-2.5 5.500s1 3.5 2.5 3.500v8',
  carro: 'M5.5 17v2M18.5 17v2M4 17h16v-4.500a2 2 0 0 0-.4-1.200L18 9.200l-1-3.300a1.5 1.5 0 0 0-1.4-1.100H8.400A1.5 1.5 0 0 0 7 5.900L6 9.200l-1.6 2.100a2 2 0 0 0-.4 1.200zM7.5 13.500h.01M16.5 13.500h.01',
  coracao: 'M12 20s-7.5-4.6-7.5-10.200A4.3 4.3 0 0 1 12 7.200a4.3 4.3 0 0 1 7.5 2.600C19.5 15.4 12 20 12 20z',
  filme: 'M4.5 5.500h15v13h-15zM8.5 5.500v13M15.5 5.500v13M4.5 10h4M4.5 14h4M15.5 10h4M15.5 14h4',
  repete: 'M17 3.500l3 3-3 3M4 11.500v-2a3 3 0 0 1 3-3h13M7 20.500l-3-3 3-3M20 12.500v2a3 3 0 0 1-3 3H4',
  sacola: 'M6 8.500h12l1 11.500H5zM9 8.500V7a3 3 0 0 1 6 0v1.5',
  livro: 'M8 4.500h11v15H8a3 3 0 0 1-3-3v-9a3 3 0 0 1 3-3zM5 16.500a3 3 0 0 1 3-3h11',
  escudo: 'M12 3.500l7 2.500v5.500c0 4.4-3 7.6-7 9-4-1.4-7-4.6-7-9V6z',
  sobe: 'M4 16.500l5.5-5.5 4 4L20 8.500M15 8.500h5v5',
  banco: 'M4 9.5 12 4.500l8 5M5.5 10.500v7M10 10.500v7M14 10.500v7M18.5 10.500v7M3.5 19.500h17',
  etiqueta: 'M4 4.500h7.200l8.3 8.300a1.5 1.5 0 0 1 0 2.100l-5.1 5.100a1.5 1.5 0 0 1-2.1 0L4 11.700zM8.2 8.700h.01',
  ajustes: 'M4 7h9M19 7h1M4 17h1M11 17h9M13 7a2.5 2.5 0 1 0 5 0 2.5 2.5 0 0 0-5 0zM5 17a2.5 2.5 0 1 0 5 0 2.5 2.5 0 0 0-5 0z',
  pessoa: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4.5 20a7.5 7.5 0 0 1 15 0',
  pessoas: 'M9.5 4.500a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM3 19.500a6.5 6.5 0 0 1 13 0M16 4.800a3.5 3.5 0 0 1 0 6.400M18.5 14.200a6.5 6.5 0 0 1 2.5 5.3',
  convidar: 'M10 4.500a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM3.5 19.500a6.5 6.5 0 0 1 13 0M19 8v6M16 11h6',
  check: 'M5 12.500l4.5 4.500L19 7.5',
  x: 'M6 6l12 12M18 6 6 18',
  calendario: 'M4.5 6.500h15v13h-15zM4.5 10.500h15M8.5 4v4M15.5 4v4',
  copiar: 'M8.5 8.500h11v11h-11zM5 15.500h-.500v-11h11V5',
  enviar: 'M12 15V4m0 0L8 8m4-4 4 4M5 13v5.500a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V13',
  baixar: 'M12 4v11m0 0-4-4m4 4 4-4M5 19.500h14',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.700l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.700l1-1',
  atualizar: 'M19.5 12a7.5 7.5 0 0 1-13 5.100M4.5 12a7.5 7.5 0 0 1 13-5.100M17.5 3.500V7H14M6.5 20.500V17H10',
  nuvem: 'M7 18.500a4 4 0 0 1-.6-7.960A5.5 5.5 0 0 1 17 9.500a4.5 4.5 0 0 1 .5 9z',
  celular: 'M8 3.500h8a1.5 1.5 0 0 1 1.5 1.500v14a1.5 1.5 0 0 1-1.5 1.500H8A1.5 1.5 0 0 1 6.5 19V5A1.5 1.5 0 0 1 8 3.500zM11 17.500h2',
  alerta: 'M12 4.5 3.5 19h17zM12 10v4.500M12 16.800h.01',
  ajuda: 'M12 3.500a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM9.8 9.500a2.3 2.3 0 1 1 3.4 2c-.8.5-1.2 1-1.2 2M12 16.500h.01',
  lapis: 'M4.5 19.500l1-4L16 5a2.1 2.1 0 0 1 3 3L8.5 18.500zM14.5 6.500l3 3',
  lixo: 'M5 7h14M9.5 7V4.500h5V7M7 7l.8 12.500h8.400L17 7M10.5 11v5M13.5 11v5',
  relogio: 'M12 3.500a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM12 7.500V12l3 2',
  pizza: 'M12 3.500v8.500h8.500A8.5 8.5 0 1 1 12 3.500zM15 3.900A8.5 8.5 0 0 1 20.1 9H15z',
  moeda: 'M12 3.500a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM14.5 9.500c-.4-.9-1.3-1.5-2.5-1.5-1.5 0-2.5.8-2.5 2s1 1.7 2.5 2 2.5.8 2.5 2-1 2-2.5 2c-1.2 0-2.1-.6-2.5-1.500M12 6.500V8M12 16v1.5',
  carteira: 'M4 7.500A2.5 2.5 0 0 1 6.5 5H17v3.500M4 7.500V17a2.5 2.5 0 0 0 2.5 2.500H20v-11H6.500A2.5 2.5 0 0 1 4 7.500zM16.5 14h.01',
  camera: 'M4.5 8.500h3L9 6h6l1.5 2.500h3V19h-15zM12 10.500a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  sol: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 3v1.500M12 19.500V21M3 12h1.500M19.5 12H21M5.6 5.600l1.1 1.100M17.3 17.300l1.1 1.100M5.6 18.400l1.1-1.100M17.3 6.700l1.1-1.1',
  lua: 'M19.5 14.500a8 8 0 0 1-10-10 8 8 0 1 0 10 10z',
  raio: 'M13 3.5 5.5 13.500H11l-1 7 7.5-10H12z',
  aviao: 'M3.5 13.500l17-8-6 15-3-6z',
  grafico: 'M5 19.500V11M10 19.500V5M15 19.500v-6M20 19.500V8',
  bandeira: 'M6 20.500v-16M6 5h11l-2 3.5 2 3.500H6'
};
// Traço de 24 x 24. Nome desconhecido cai na etiqueta, para nunca sair vazio.
function ic(nome, classe) {
  return '<svg class="ic' + (classe ? ' ' + classe : '') + '" viewBox="0 0 24 24" aria-hidden="true"><path d="' +
    (ICONES[nome] || ICONES.etiqueta) + '"/></svg>';
}
const ICONE_CAT = { mercado: 'carrinho', alimentacao: 'talher', moradia: 'home', transporte: 'carro', saude: 'coracao',
  lazer: 'filme', assinaturas: 'repete', compras: 'sacola', educacao: 'livro', seguros: 'escudo', investimentos: 'sobe',
  emprestimo: 'banco', 'a-receber': 'moeda', cartao: 'cartao', receita: 'entra', outros: 'etiqueta' };
const iconeCat = id => ICONE_CAT[id] || 'etiqueta';
// As cores que o app dava às categorias viram tons da paleta nova, que mudam com o tema
// (--c-* no CSS). Cor escolhida pela pessoa nos Ajustes fica exatamente como ela escolheu.
const TOM_PADRAO = { '#5ecfb0': 'aqua', '#f08a80': 'laranja', '#d6a456': 'amarelo', '#7ab8f5': 'azul', '#f58ac0': 'magenta',
  '#b48af5': 'violeta', '#8af5c8': 'verde', '#f5d76e': 'ciano', '#8ac8f5': 'indigo', '#c8c8c8': 'neutro', '#9db8ad': 'neutro' };
function corVisual(cor) {
  const tom = TOM_PADRAO[String(cor || '').toLowerCase()];
  return tom ? 'var(--c-' + tom + ')' : cor;
}
// Quadradinho colorido com o ícone: a cor vem da categoria e o tema decide o tom.
const ladrilho = (icone, cor, classe) => '<span class="ti' + (classe ? ' ' + classe : '') + '"' +
  (cor ? ' style="--c:' + esc(corVisual(cor)) + '"' : '') + ' aria-hidden="true">' + ic(icone) + '</span>';
function ladrilhoMov(m) {
  if (m.kind === 'income') return ladrilho('entra', '', 'pos');
  if (m.kind === 'neutral') return ladrilho('neutro', '', 'mudo');
  return ladrilho(iconeCat(m.category), corCat(m.category));
}

const CORES_PESSOA = ['#C6F93C', '#3FE6A6', '#6FD3FF', '#B79CFF', '#FF9E7A', '#FFD166'];
function iniciais(nome) {
  const p = String(nome || '').trim().split(/\s+/).filter(Boolean);
  return ((p[0]?.[0] || '?') + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase();
}
function corPessoa(nome) {
  let h = 0;
  for (const ch of String(nome || '')) h = (h * 31 + ch.codePointAt(0)) % 9973;
  return CORES_PESSOA[h % CORES_PESSOA.length];
}
// Foto que a pessoa pareada mandou (pelo nome dela aqui); sem foto, a inicial.
const FOTO_VALIDA = /^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/;
function fotoDaPessoa(nome) {
  const p = (dados?.compartilhadoResumo?.parceiros || []).find(x => x.ativo && x.foto && x.nome === nome);
  return p && FOTO_VALIDA.test(p.foto) ? p.foto : '';
}
const avatar = (nome, classe) => {
  const foto = fotoDaPessoa(nome);
  return '<span class="av' + (classe ? ' ' + classe : '') + '" style="--c:' + corPessoa(nome) +
    '" aria-hidden="true">' + (foto ? '<img class="foto" src="' + foto + '" alt="">' : esc(iniciais(nome))) + '</span>';
};
const primeiroNome = nome => String(nome || '').trim().split(/\s+/)[0] || '';

// Valor grande com os centavos menores: R$ 5.875 e ,52 ao lado.
function dinheiro(v) {
  const t = fmt(v), i = t.lastIndexOf(',');
  return i < 0 ? esc(t) : esc(t.slice(0, i)) + '<small>' + esc(t.slice(i)) + '</small>';
}
const comSinalMais = v => (v > 0 ? '+' : '') + fmt(v);

// Descrição que o banco manda toda em maiúsculas fica legível na lista. Só
// muda o que aparece: busca, regras e a ficha continuam com o texto original.
const SIGLAS_DESC = /^(pix|ted|doc|cdb|lca|lci|iof|iptu|ipva|ltda|cpf|cnpj|inss|fgts|di|sa|me|tv)$/;
const MIUDAS_DESC = /^(de|da|do|das|dos|e|em|para|por|com|a|o|no|na)$/;
function descBonita(s) {
  s = String(s || '');
  if (!s || s !== s.toUpperCase() || !/[A-ZÀ-Ý]{3}/.test(s)) return s;
  return s.toLowerCase().split(/(\s+)/).map((p, i) =>
    SIGLAS_DESC.test(p) ? p.toUpperCase() :
    (i && MIUDAS_DESC.test(p)) ? p :
    p.replace(/^([^a-zà-ÿ]*)([a-zà-ÿ])/, (_, antes, letra) => antes + letra.toUpperCase())).join('');
}

// Dia por extenso curto: Hoje, Ontem ou o dia da semana, com a data.
const SEMANA = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
function rotuloDia(iso) {
  const hoje = hojeISO(), d = new Date(iso + 'T12:00:00');
  if (isNaN(d)) return String(iso);
  const ontem = new Date(new Date(hoje + 'T12:00:00').getTime() - 86400000).toISOString().slice(0, 10);
  const curto = String(iso).slice(8, 10).replace(/^0/, '') + ' ' + MESES[d.getMonth()].slice(0, 3);
  return (iso === hoje ? 'Hoje' : iso === ontem ? 'Ontem' : SEMANA[d.getDay()]) + ', ' + curto;
}
const mesCurto = ym => MESES[+ym.slice(5) - 1].slice(0, 3) + ' ' + ym.slice(0, 4);

// Olho da tela inicial: esconde os valores quando alguém olha por cima do ombro.
function valoresOcultos() {
  try { return localStorage.getItem('fp:ocultar') === '1'; } catch { return false; }
}
// Com o olho fechado, todo valor em dinheiro do Início fica coberto, não só os que já vêm marcados.
function mascararValores(raiz) {
  const nos = [], andar = document.createTreeWalker(raiz, NodeFilter.SHOW_TEXT);
  for (let n; (n = andar.nextNode());) if (/\d,\d\d/.test(n.textContent) && !n.parentElement.closest('.dinheiro, script, style, textarea')) nos.push(n);
  for (const n of nos) {
    const pedaco = document.createDocumentFragment();
    let resto = n.textContent, a;
    while ((a = resto.match(/[-+]?\s?(?:R\$\s?)?\d[\d.]*,\d\d/))) {
      if (a.index) pedaco.append(resto.slice(0, a.index));
      const s = document.createElement('span');
      s.className = 'dinheiro'; s.textContent = a[0];
      pedaco.append(s);
      resto = resto.slice(a.index + a[0].length);
    }
    if (resto) pedaco.append(resto);
    n.replaceWith(pedaco);
  }
}
function alternarValores() {
  try { localStorage.setItem('fp:ocultar', valoresOcultos() ? '0' : '1'); } catch {}
}
// Dia curto para as listas: hoje, ontem ou 23 dez.
function diaCurto(iso) {
  const hoje = hojeISO();
  const ontem = new Date(new Date(hoje + 'T12:00:00').getTime() - 86400000).toISOString().slice(0, 10);
  if (iso === hoje) return 'hoje';
  if (iso === ontem) return 'ontem';
  const m = +String(iso).slice(5, 7);
  return String(iso).slice(8, 10).replace(/^0/, '') + ' ' + (MESES[m - 1] || '').slice(0, 3);
}
