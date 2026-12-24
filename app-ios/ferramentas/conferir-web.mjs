// Conferência das telas em navegador (Linux, sem Mac): serve a exportação web
// com os cabeçalhos que o SQLite precisa, percorre o app e falha se alguma tela
// der erro. Uso: npx expo export -p web && node ferramentas/conferir-web.mjs [pasta-de-capturas]
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const raiz = new URL('../dist/', import.meta.url).pathname;
const saida = process.argv[2];
const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json', '.ico': 'image/x-icon', '.png': 'image/png', '.css': 'text/css' };

const servidor = http.createServer((req, res) => {
  let arquivo = path.join(raiz, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!arquivo.startsWith(raiz) || !fs.existsSync(arquivo) || fs.statSync(arquivo).isDirectory()) arquivo = path.join(raiz, 'index.html');
  res.writeHead(200, {
    'Content-Type': TIPOS[path.extname(arquivo)] ?? 'application/octet-stream',
    'Cross-Origin-Embedder-Policy': 'credentialless',
    'Cross-Origin-Opener-Policy': 'same-origin',
  });
  fs.createReadStream(arquivo).pipe(res);
});
await new Promise((r) => servidor.listen(0, r));
const base = 'http://localhost:' + servidor.address().port;

const navegador = await chromium.launch();
const pagina = await navegador.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: saida ? 2 : 1 });
const erros = [];
const baixados = {};
pagina.on('pageerror', (e) => erros.push('erro na página: ' + e.message));
pagina.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && erros.push('console: ' + m.text()));
pagina.on('requestfailed', (r) => !pluggy.cair && erros.push('rede: ' + r.url()));
const pedidosDeFora = [];
// Só dois destinos são aceitos: o próprio app e api.pluggy.ai (aqui, uma Pluggy de mentira).
pagina.on('request', (r) => !r.url().startsWith(base) && !r.url().startsWith('https://api.pluggy.ai/') && !r.url().startsWith('data:') && !r.url().startsWith('blob:') && pedidosDeFora.push(r.url()));

/* ---------- Pluggy de mentira ---------- */
const ID = '11111111-1111-4111-8111-111111111111';
const SEGREDO = '22222222-2222-4222-8222-222222222222';
const ITEM = '33333333-3333-4333-8333-333333333333';
const ITEM_ERRADO = '44444444-4444-4444-8444-444444444444';
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
const pluggy = { pedidos: [], segredoAceito: SEGREDO, cair: false };
const txs = (conta, lista) => lista.map(([id, description, amount, date, extra], i) => ({ id: conta + '-' + id, accountId: conta, description, descriptionRaw: description, amount, date: date + 'T15:00:00.000Z', type: conta.startsWith('cartao') ? (amount > 0 ? 'DEBIT' : 'CREDIT') : amount < 0 ? 'DEBIT' : 'CREDIT', status: 'POSTED', currencyCode: 'BRL', createdAt: '2026-12-20T10:00:0' + (i % 10) + '.000Z', ...extra }));
const TRANSACOES = {
  'conta-1': txs('conta-1', [
    ['a', 'SALARIO EMPRESA LTDA', 6500, '2026-12-05', { operationType: 'FOLHA_PAGAMENTO' }],
    ['b', 'SUPERMERCADO BOM PRECO', -412.37, '2026-12-08', {}],
    ['c', 'PAGAMENTO FATURA CARTAO', -1200, '2026-12-10', { operationType: 'PAGAMENTO_FATURA' }],
    ['d', 'FARMACIA CENTRAL', -58.9, '2026-12-12', {}],
    ['e', 'LOJA XPTO 123', -99.9, '2026-12-15', {}],
    ['f', 'LOJA XPTO 123', -45.1, '2026-11-15', {}],
  ]),
  'cartao-1': txs('cartao-1', [
    ['a', 'RESTAURANTE SABOR', 86.4, '2026-12-11', {}],
    ['b', 'POSTO DE GASOLINA', 250, '2026-12-14', {}],
  ]),
};
await pagina.route('https://api.pluggy.ai/**', async (rota) => {
  const req = rota.request();
  const url = new URL(req.url());
  if (req.method() === 'OPTIONS') return rota.fulfill({ status: 204, headers: CORS });
  pluggy.pedidos.push(req.method() + ' ' + url.pathname);
  const json = (status, corpo) => rota.fulfill({ status, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(corpo) });
  if (pluggy.cair) return rota.abort('internetdisconnected');
  if (url.pathname === '/auth') {
    const c = req.postDataJSON();
    return c.clientId === ID && c.clientSecret === pluggy.segredoAceito ? json(200, { apiKey: 'chave-de-teste' }) : json(401, { code: 401, message: 'Unauthorized', codeDescription: 'CLIENT_KEYS_UNAUTHORIZED' });
  }
  if (req.headers()['x-api-key'] !== 'chave-de-teste') return json(403, { code: 403, message: 'Missing or invalid authorization token' });
  if (url.pathname === '/items/' + ITEM) return json(200, { id: ITEM, status: 'UPDATED', executionStatus: 'SUCCESS', connector: { id: 1, name: 'Banco Teste' }, lastUpdatedAt: '2026-12-24T09:00:00.000Z', consentExpiresAt: '2027-06-01T00:00:00.000Z', error: null });
  if (url.pathname.startsWith('/items/')) return json(404, { code: 404, message: 'item not found' });
  if (url.pathname === '/accounts') {
    return json(200, { page: 1, total: 2, totalPages: 1, results: url.searchParams.get('itemId') !== ITEM ? [] : [
      { id: 'conta-1', type: 'BANK', subtype: 'CHECKING_ACCOUNT', number: '0001/12345-6', name: 'Conta Corrente', marketingName: 'Conta Teste', balance: 4683.73, itemId: ITEM, taxNumber: '000', owner: 'PESSOA DE TESTE', currencyCode: 'BRL' },
      { id: 'cartao-1', type: 'CREDIT', subtype: 'CREDIT_CARD', number: '9999', name: 'Cartão Teste', marketingName: 'Cartão Teste', balance: 336.4, itemId: ITEM, taxNumber: '000', owner: 'PESSOA DE TESTE', currencyCode: 'BRL', creditData: { brand: 'VISA', balanceCloseDate: '2026-12-28', balanceDueDate: '2027-01-05', availableCreditLimit: 4663.6, creditLimit: 5000, holderType: 'MAIN' } },
    ] });
  }
  if (url.pathname === '/v2/transactions') {
    let lista = TRANSACOES[url.searchParams.get('accountId')] ?? [];
    const de = url.searchParams.get('dateFrom');
    const criadas = url.searchParams.get('createdAtFrom');
    if (de) lista = lista.filter((t) => t.date.slice(0, 10) >= de.slice(0, 10));
    if (criadas) lista = lista.filter((t) => t.createdAt >= criadas);
    return json(200, { results: lista, next: null });
  }
  return json(404, { code: 404, message: 'rota desconhecida no teste' });
});

let passo = 0;
const falhas = [];
async function confere(nome, fn) {
  passo++;
  try {
    await fn();
    if (saida) await pagina.screenshot({ path: path.join(saida, String(passo).padStart(2, '0') + '-' + nome + '.png'), fullPage: true });
    console.log('OK  ' + nome);
  } catch (e) {
    falhas.push(nome);
    console.log('FALHOU ' + nome + ': ' + String(e.message).split('\n').slice(0, process.env.DEPURAR ? 14 : 1).join('\n'));
    if (saida) await pagina.screenshot({ path: path.join(saida, String(passo).padStart(2, '0') + '-FALHOU-' + nome + '.png'), fullPage: true }).catch(() => {});
  }
}
// As abas já visitadas continuam montadas e escondidas (content-visibility), e o
// filtro de visibilidade do Playwright não enxerga isso: só vale o que o navegador
// diz que está mesmo à vista.
const aVista = (l) => l.evaluateAll((els) => els.map((e) => e.checkVisibility({ contentVisibilityAuto: true, visibilityProperty: true }) && e.getClientRects().length > 0));
const contar = async (l) => (await aVista(l)).filter(Boolean).length;
const achar = async (l, espera = 8000) => {
  const fim = Date.now() + espera;
  for (;;) {
    const i = (await aVista(l)).indexOf(true);
    if (i >= 0) return l.nth(i);
    if (Date.now() > fim) throw new Error('não apareceu na tela: ' + l);
    await pagina.waitForTimeout(100);
  }
};
const sumir = async (l, espera = 8000) => {
  const fim = Date.now() + espera;
  while (await contar(l)) {
    if (Date.now() > fim) throw new Error('continuou na tela: ' + l);
    await pagina.waitForTimeout(100);
  }
};
// A posição do elemento à vista pode mudar entre achar e tocar (uma tela saindo
// do DOM, por exemplo): tenta de novo, achando outra vez, até o prazo.
const tocarAVista = async (l, o = {}) => {
  const fim = Date.now() + (o.timeout ?? 8000);
  for (;;) {
    const alvo = await achar(l, Math.max(500, fim - Date.now()));
    try {
      return await alvo.click({ ...o, timeout: 2000 });
    } catch (e) {
      if (Date.now() > fim) throw e;
    }
  }
};
// Quando a rolagem automática deixa o alvo debaixo da barra de abas flutuante.
const tocarSobABarra = async (texto) => (await achar(pagina.getByText(texto, { exact: true }))).evaluate((e) => e.click());
const visivel = (l) => ({ click: (o) => tocarAVista(l, o), fill: async (v) => (await achar(l)).fill(v), waitFor: async () => void (await achar(l)), count: () => contar(l) });
const ver = (texto) => visivel(pagina.getByText(texto, { exact: false })).waitFor({ timeout: 8000 });
const tocar = (texto) => visivel(pagina.getByText(texto, { exact: true })).click({ timeout: 8000 });
const aba = (rotulo) => visivel(pagina.getByRole('tab', { name: rotulo })).click({ timeout: 8000 });
const semErroDeLeitura = async () => {
  if (await contar(pagina.getByText('Não foi possível ler os dados'))) throw new Error('tela mostrou erro de leitura');
};

await pagina.goto(base);
await confere('boas-vindas', async () => { await ver('Conhecer com dados de demonstração'); });
await confere('vazio-inicio', async () => { await tocar('Começar vazio e conectar depois'); await ver('Ainda não há dados aqui'); await ver('Conectar bancos'); await ver('Nenhum banco conectado ainda'); });
await confere('vazio-extrato', async () => { await aba('Extrato'); await ver('Nada em '); });
await confere('vazio-cartoes', async () => { await aba('Cartões'); await ver('Nenhum cartão por aqui'); });
await confere('vazio-planejar', async () => { await aba('Planejar'); await ver('Nenhum orçamento definido'); await ver('Nenhuma meta ainda'); await ver('Nada previsto'); });
await confere('vazio-ajustes', async () => { await aba('Ajustes'); await ver('Nenhum banco conectado'); await ver('0 movimentações'); });
await confere('demo-inicio', async () => {
  await tocar('Ver com dados de demonstração');
  await aba('Início');
  await ver('Demonstração · dados fictícios');
  await ver('Total em contas');
  await ver('Precisa da sua decisão');
  await ver('Últimas movimentações');
  await semErroDeLeitura();
});
await confere('demo-composicao-despesas', async () => { await tocar('Saiu'); await ver('movimentações formam este valor'); await semErroDeLeitura(); });
await confere('demo-movimentacao', async () => { await visivel(pagina.getByRole('button').filter({ hasText: 'Aurora' })).click({ timeout: 8000 }); await ver('Descrição do banco'); await ver('Dado fictício da demonstração'); });
await confere('demo-conta-conjunta', async () => {
  await pagina.goto(base);
  await ver('Precisa da sua decisão');
  await tocar('Manter fora');
  await sumir(pagina.getByText('Precisa da sua decisão'));
  await ver('Fora dos totais');
});
await confere('demo-mes-anterior', async () => { await visivel(pagina.getByRole('button', { name: 'Mês anterior' })).click({ timeout: 8000 }); await ver('Últimas movimentações'); await semErroDeLeitura(); });
await confere('demo-extrato', async () => { await aba('Extrato'); await ver('movimentações'); await visivel(pagina.getByLabel('Buscar no extrato')).fill('salário'); await ver('1 movimentação'); await semErroDeLeitura(); });
await confere('demo-extrato-sem-resultado', async () => { await visivel(pagina.getByLabel('Buscar no extrato')).fill('zzzz'); await ver('Nada com esses filtros'); await tocar('Limpar filtros'); await ver('movimentações'); });
await confere('demo-cartoes', async () => { await aba('Cartões'); await ver('Fatura aberta'); await ver('Parcelas a vencer'); await ver('Compras do ciclo'); await semErroDeLeitura(); });
await confere('demo-ciclo', async () => { await tocar('Compras do ciclo'); await ver('formam este valor'); await tocar('Fechar'); });
await confere('demo-planejar', async () => { await aba('Planejar'); await ver('Reserva de emergência'); await ver('Total previsto'); await semErroDeLeitura(); });
await confere('demo-ajustes', async () => { await aba('Ajustes'); await ver('Banco Aurora'); await ver('todas fictícias'); await ver('Este aparelho não tem biometria disponível'); });
await confere('demo-ocultar-valores', async () => { await visivel(pagina.getByRole('switch', { name: 'Ocultar valores' })).click({ timeout: 8000 }); await aba('Início'); await ver('R$ ••••'); if (await contar(pagina.getByText(/R\$ \d/))) throw new Error('sobrou valor visível com o olho fechado'); });
await confere('recarregar-mantem-dados', async () => { await pagina.reload(); await ver('Demonstração · dados fictícios'); await ver('R$ ••••'); });
await confere('sair-da-demo', async () => { await aba('Ajustes'); await tocar('Sair da demonstração'); await tocar('Sim, sair da demonstração'); await ver('Conhecer com dados de demonstração'); });

/* ---------- conexão, importação e o resto, contra a Pluggy de mentira ---------- */
const campo = (rotulo) => visivel(pagina.getByLabel(rotulo, { exact: true }));
const semSegredoNaTela = async () => {
  const html = await pagina.content();
  if (html.includes(SEGREDO) || html.includes(ID)) throw new Error('credencial apareceu inteira na tela');
};
const baixar = async (nome, acao) => {
  const [d] = await Promise.all([pagina.waitForEvent('download', { timeout: 15000 }), acao()]);
  baixados[nome] = await d.path();
  return fs.readFileSync(baixados[nome]);
};

await confere('assistente-explica', async () => { await tocar('Conectar meus bancos'); await ver('Como funciona'); await ver('api.pluggy.ai'); await ver('Keychain'); });
await confere('assistente-colagem-incompleta', async () => { await tocar('Já tenho os dados'); await campo('Ou cole aqui').fill('só um pedaço: ' + ID); await tocar('Ler o texto'); await ver('Faltou alguma coisa'); });
await confere('assistente-credencial-recusada', async () => {
  await campo('Ou cole aqui').fill(`Client ID: ${ID}\nClient Secret: 99999999-9999-4999-8999-999999999999\nitemId: ${ITEM}`);
  await tocar('Ler o texto');
  await ver('Confira o que o app encontrou');
  await tocar('Validar com a Pluggy');
  await ver('Voltar e corrigir');
  if (await pagina.getByText('CLIENT_KEYS_UNAUTHORIZED').count()) throw new Error('mostrou código técnico em vez de explicação');
  await tocar('Voltar e corrigir');
  await tocar('Colar de novo');
});
await confere('assistente-confere-mascarado', async () => {
  await campo('Ou cole aqui').fill(`Acesso via API\nClient ID\n${ID}\nClient Secret\n${SEGREDO}\nConexões na API\nBanco Teste itemId: ${ITEM}\nOutro banco itemId: ${ITEM_ERRADO}`);
  await tocar('Ler o texto');
  await ver('Conexão 2 (itemId)');
  if ((await contar(pagina.getByLabel('Ou cole aqui', { exact: true }))) > 0) throw new Error('o campo de colagem continuou na tela');
  await semSegredoNaTela();
});
await confere('assistente-resultado', async () => { await tocar('Validar com a Pluggy'); await ver('Banco Teste'); await ver('1 conta e 1 cartão'); await ver('não encontrada'); await semSegredoNaTela(); });
await confere('assistente-importa', async () => { await tocar('Guardar e importar'); await ver('1 conexão guardada'); await ver('8 movimentações importadas'); await ver('Atualizado às'); });
await confere('proprio-inicio', async () => {
  await tocar('Ver meus dados');
  await ver('Total em contas');
  await ver('Atualizado às');
  await ver('Últimas movimentações');
  await semErroDeLeitura();
  if (await contar(pagina.getByText('Precisa da sua decisão'))) throw new Error('conta do próprio titular pediu decisão');
});
await confere('proprio-nada-sensivel-guardado', async () => {
  const guardado = await pagina.evaluate(async () => {
    const partes = [JSON.stringify(Object.entries(localStorage)), JSON.stringify(Object.entries(sessionStorage)), document.cookie];
    const raiz = await navigator.storage.getDirectory();
    const ler = async (dir) => { for await (const [, h] of dir.entries()) { if (h.kind === 'directory') await ler(h); else partes.push(new TextDecoder('latin1').decode(await (await h.getFile()).arrayBuffer())); } };
    await ler(raiz).catch(() => {});
    return partes.join('\n');
  });
  for (const proibido of [SEGREDO, ID, 'chave-de-teste']) if (guardado.includes(proibido)) throw new Error('credencial gravada em disco no navegador');
});
await confere('proprio-fatura-nao-conta', async () => { await tocar('Saiu'); await ver('movimentações formam este valor'); if (await contar(pagina.getByText('Pagamento Fatura Cartao'))) throw new Error('pagamento de fatura contou como despesa'); await tocar('Fechar'); });
await confere('proprio-corrigir-categoria', async () => {
  await aba('Extrato');
  await ver('movimentações'); await tocar('Loja Xpto 123');
  await ver('Classificada pelo app');
  await tocar('Corrigir categoria');
  await visivel(pagina.getByRole('radio', { name: 'Lazer' })).click({ timeout: 8000 });
  await tocar('Salvar');
  await ver('Corrigida por você');
  await tocar('Fechar');
});
await confere('proprio-regra-vale-para-parecidas', async () => {
  await visivel(pagina.getByRole('button', { name: 'Mês anterior' })).click({ timeout: 8000 });
  await ver('movimentações'); await tocar('Loja Xpto 123');
  await ver('Classificada por uma regra sua');
  await ver('Lazer');
  await tocar('Fechar');
});
await confere('proprio-cartoes', async () => { await aba('Cartões'); await ver('Cartão Teste'); await ver('Fatura aberta'); await semErroDeLeitura(); });
await confere('proprio-ajustes-saude', async () => { await aba('Ajustes'); await ver('Banco Teste'); await ver('Autorização vale até'); await ver('8 movimentações, 2 contas, 1 conexões'); await ver('Atualizar agora'); });
await confere('proprio-atualizar-sem-duplicar', async () => {
  const antes = pluggy.pedidos.length;
  await tocar('Atualizar agora');
  await pagina.waitForFunction((n) => true, antes);
  await pagina.waitForTimeout(1500);
  if (pluggy.pedidos.length === antes) throw new Error('não chamou a Pluggy');
  await ver('8 movimentações, 2 contas, 1 conexões');
});
await confere('proprio-sem-rede-avisa', async () => {
  pluggy.cair = true;
  await tocar('Atualizar agora');
  await ver('Não atualizou');
  await ver('Tentar de novo');
  await ver('8 movimentações, 2 contas, 1 conexões');
  pluggy.cair = false;
  await tocar('Tentar de novo');
  await sumir(pagina.getByText('Não atualizou'));
  await ver('Atualizado às');
});
await confere('orcamentos', async () => {
  await aba('Planejar');
  await tocar('Editar');
  await campo('Mercado').fill('800,00');
  await tocar('Salvar orçamentos');
  await ver('Gasto nas categorias com orçamento');
  await ver('Mercado');
});
await confere('meta-nova', async () => {
  await tocar('Nova meta');
  await campo('Nome').fill('Viagem');
  await campo('Valor da meta').fill('6.000,00');
  await campo('Já guardado').fill('1.500,00');
  await campo('Prazo (opcional)').fill('12/2027');
  await tocar('Salvar');
  await ver('Viagem');
  await ver('25%');
  await ver('por mês');
});
await confere('contas-do-meu-jeito', async () => {
  await aba('Ajustes');
  await tocar('Contas e cartões');
  await ver('As compras são minhas');
  await visivel(pagina.getByRole('switch', { name: 'As compras são minhas: Cartão Teste final 9999' })).click({ timeout: 8000 });
  await ver('Cartão de outra pessoa');
  await tocar('Fechar');
  await aba('Início');
  await ver('Fora dos totais');
  await tocarSobABarra('Gerenciar');
  await visivel(pagina.getByRole('switch', { name: 'As compras são minhas: Cartão Teste final 9999' })).click({ timeout: 8000 });
  await ver('As compras deste cartão contam nas suas despesas.');
  await tocar('Fechar');
  await sumir(pagina.getByText('Fora dos totais'));
});
await confere('perfil-importar', async () => {
  await aba('Ajustes');
  await tocar('Importar perfil');
  await campo('Ou cole o conteúdo aqui').fill('isto não é um perfil');
  await tocar('Ler o perfil');
  await ver('Não deu para importar');
  await campo('Ou cole o conteúdo aqui').fill(JSON.stringify({ formato: 'financeiro-pessoal-perfil', versao: 1, nome: 'Teste', categorias: [{ nome: 'Viagens', tipo: 'despesa' }], orcamentos: [{ categoria: 'Viagens', valor: 500 }] }));
  await tocar('Ler o perfil');
  await ver('Perfil “Teste”');
  await ver('1 categoria: Viagens');
  await tocar('Aplicar perfil');
  await ver('Perfil aplicado');
  await ver('1 categoria criada');
  await tocar('Fechar');
});
await confere('categoria-nova', async () => {
  await aba('Ajustes');
  await tocar('Minhas categorias');
  await tocar('Nova categoria');
  await campo('Nome').fill('Pets');
  await tocar('Criar categoria');
  await ver('Categoria criada');
  await ver('Pets');
  await tocar('Fechar');
});
await confere('regra-por-trecho', async () => {
  await tocar('Minhas regras');
  await ver('loja xpto 123');
  await ver('Descrição igual');
  await campo('Quando a descrição contém').fill('Farmácia');
  await visivel(pagina.getByRole('radio', { name: 'Pets' })).click({ timeout: 8000 });
  await tocar('Criar regra');
  await ver('Regra criada. 1 movimentação mudou agora.');
  await ver('Descrição contém · vai para Pets');
});
await confere('regra-com-opcoes', async () => {
  await campo('Quando a descrição contém').fill('pix');
  await visivel(pagina.getByRole('radio', { name: 'Lazer' })).click({ timeout: 8000 });
  await tocar('Mais opções');
  await visivel(pagina.getByRole('radio', { name: 'Só saídas' })).click({ timeout: 8000 });
  await campo('Só nestes valores (opcional)').fill('abc');
  await ver('Não entendi os valores');
  await campo('Só nestes valores (opcional)').fill('60, 120');
  await tocar('Criar regra');
  await ver('Regra criada.');
  await ver('só saídas');
  await ver('só de R$ 60,00 ou R$ 120,00');
  await tocar('Apagar regra');
  await tocar('Sim, apagar regra');
  await ver('Regra apagada.');
});
await confere('regra-apagar', async () => {
  await tocar('Apagar regra');
  await tocar('Sim, apagar regra');
  await ver('Regra apagada. 1 movimentação voltou');
  await sumir(pagina.getByText('Descrição contém · vai para Pets'));
  await tocar('Fechar');
});
await confere('gasto-de-outra-pessoa', async () => {
  await aba('Extrato');
  await tocar('Loja Xpto 123');
  await tocar('É gasto de outra pessoa');
  await ver('não conta mais nas suas despesas');
  await ver('Gasto de outra pessoa.');
  await tocar('Fechar');
});
await confere('lancar-manual', async () => {
  await aba('Início');
  await tocar('Lançar');
  await campo('Valor').fill('45,90');
  await campo('Descrição').fill('Feira de sábado');
  await tocar('Salvar lançamento');
  await ver('Escolha uma categoria.');
  await visivel(pagina.getByRole('radio', { name: 'Mercado' })).click({ timeout: 8000 });
  await tocar('Salvar lançamento');
  await sumir(pagina.getByText('Salvar lançamento'));
  await ver('Feira de Sábado'); // em Últimas movimentações, no Início
});
await confere('dividir-gasto', async () => {
  await tocar('Feira de Sábado');
  await ver('Lançada por você');
  await tocar('Dividir com outras pessoas');
  await campo('Com quem').fill('Ana, Bruno');
  await ver('Cada um deve R$ 15,30. Sua parte: R$ 15,30.');
  await tocar('Dividir');
  await ver('Dividido. Nos seus totais passa a contar só a sua parte: R$ 15,30.');
  await ver('Ainda deve');
  await tocar('Fechar');
  await ver('sua parte R$ 15,30');
  await aba('Planejar');
  await tocar('Divisões de despesa');
  await ver('Você tem a receber');
  await ver('Cobrar Ana');
  await tocar('Conferir Pix recebidos');
  await ver('Nenhuma entrada no extrato bate com as partes em aberto.');
  await visivel(pagina.getByRole('switch', { name: 'Ana já pagou Feira de Sábado' })).click({ timeout: 8000 });
  await ver('Pagou');
  await sumir(pagina.getByText('Cobrar Ana'));
  await tocar('Fechar');
});
await confere('modo-viagem', async () => {
  await tocarSobABarra('Modo viagem');
  await tocar('Nova viagem');
  const fim = new Date(Date.now() + 3 * 86400000);
  await campo('Destino').fill('Praia');
  await campo('Fim').fill('amanhã');
  await tocar('Ativar modo viagem');
  await ver('Escreva as datas como dia/mês/ano');
  await campo('Fim').fill(String(fim.getDate()).padStart(2, '0') + '/' + String(fim.getMonth() + 1).padStart(2, '0') + '/' + fim.getFullYear());
  await campo('Teto total (opcional)').fill('1.000,00');
  await tocar('Ativar modo viagem');
  await ver('Viagem: Praia');
  await ver('Dia 1 de 4');
  await ver('Restam');
  await ver('Despesas do período');
  await tocar('Fechar');
  await aba('Início');
  await ver('Viagem: Praia');
  await ver('A receber de gastos divididos');
});
await confere('tela-gastos', async () => {
  await aba('Planejar');
  await tocar('Gastos por categoria e por mês');
  await ver('As fatias somam o que saiu no mês');
  await ver('Últimos 6 meses');
  await ver('Maiores gastos do mês');
  await semErroDeLeitura();
  await tocar('Fechar');
});
await confere('contas-a-pagar', async () => {
  await tocarSobABarra('Contas a pagar');
  await tocar('Nova conta a pagar');
  await campo('Nome').fill('Feira');
  await campo('Valor por mês').fill('45,90');
  await tocar('Salvar conta');
  await ver('Informe o dia do vencimento');
  await campo('Dia do vencimento').fill('5');
  await tocar('Salvar conta');
  await ver('Tudo pago este mês'); // o lançamento "Feira de sábado" tem o nome da conta
  await ver('tem este nome no extrato');
  await semErroDeLeitura();
  await tocar('Fechar');
});
await confere('calendario', async () => {
  await tocarSobABarra('Calendário do mês');
  await ver('Toque num dia para ver');
  await visivel(pagina.getByRole('button', { name: /^Dia 15/ })).click({ timeout: 8000 });
  await ver('Loja Xpto 123');
  await semErroDeLeitura();
  await tocar('Fechar');
});
await confere('fechamento-do-mes', async () => {
  await tocarSobABarra('Fechamento do mês');
  await ver('Por categoria');
  await ver('Maiores gastos');
  await tocar('Compartilhar resumo em texto');
  await ver('Resumo copiado.');
  await semErroDeLeitura();
  await tocar('Fechar');
});
await confere('simulador', async () => {
  await tocarSobABarra('Simular compra parcelada');
  await campo('Valor da compra').fill('1.000,00');
  await campo('Número de parcelas').fill('12');
  await campo('Juros ao mês, em % (opcional)').fill('2');
  await ver('12 parcelas de');
  await ver('R$ 134,72 de juros');
  await tocar('Fechar');
});
await confere('como-usar', async () => {
  await aba('Ajustes');
  await tocarSobABarra('Como usar o app');
  await ver('Seus dados ficam no aparelho');
  await tocar('Fechar');
});
await confere('exportar-csv', async () => {
  await aba('Ajustes');
  await tocar('Exportar, cópia de segurança e restauração');
  const csv = (await baixar('csv', () => tocar('Planilha (CSV) das movimentações'))).toString('utf8');
  if (csv.trimEnd().split('\r\n').length !== 10) throw new Error('CSV devia ter cabeçalho e 9 linhas');
  if (!csv.includes('2026-12-05;SALARIO EMPRESA LTDA;6500,00;receita;')) throw new Error('linha do salário não está como esperado');
  await ver('Planilha exportada');
});
await confere('copia-cifrada', async () => {
  await campo('Senha da cópia (mínimo 10 caracteres)').fill('senha-de-teste-1');
  await campo('Repita a senha').fill('senha-de-teste-1');
  const bytes = await baixar('copia', () => tocar('Gerar cópia cifrada'));
  if (bytes.subarray(0, 4).toString('latin1') !== 'FPB1') throw new Error('arquivo sem o cabeçalho da cópia');
  if (bytes.toString('latin1').includes('SALARIO')) throw new Error('cópia saiu legível');
  await ver('Cópia gerada');
  await tocar('Fechar');
});
await confere('remover-conexao', async () => {
  await tocar('Remover esta conexão');
  await tocar('Sim, remover');
  await ver('1 movimentações, 1 contas, 0 conexões'); // o lançamento manual e a conta dele ficam
});
await confere('restaurar-senha-errada-nao-muda-nada', async () => {
  await tocar('Exportar, cópia de segurança e restauração');
  const [seletor] = await Promise.all([pagina.waitForEvent('filechooser', { timeout: 8000 }), tocar('Escolher arquivo')]);
  await seletor.setFiles(baixados.copia);
  await ver('Arquivo escolhido');
  await campo('Senha da cópia').fill('senha-errada-123');
  await tocar('Restaurar e substituir os dados');
  await ver('A senha não abre este arquivo');
});
await confere('restaurar', async () => {
  await campo('Senha da cópia').fill('senha-de-teste-1');
  await tocar('Restaurar e substituir os dados');
  await ver('Restaurado: 9 movimentações em 3 contas');
  await tocar('Fechar');
  await ver('9 movimentações, 3 contas, 1 conexões');
  await aba('Planejar');
  await ver('Viagem');
});
await confere('privacidade', async () => { await aba('Ajustes'); await tocar('Privacidade'); await ver('Com quem o app fala pela internet'); await tocar('Fechar'); });
await confere('apagar-tudo', async () => { await tocar('Apagar tudo'); await tocar('Sim, apagar tudo'); await ver('Conhecer com dados de demonstração'); });
await confere('apagou-mesmo', async () => { await tocar('Começar vazio e conectar depois'); await ver('Nenhum banco conectado ainda'); await aba('Ajustes'); await ver('0 movimentações, 0 contas, 0 conexões'); await ver('Conectar bancos'); });
await confere('pluggy-so-rotas-documentadas', async () => {
  const rotas = [...new Set(pluggy.pedidos.map((p) => p.replace(/[0-9a-f-]{36}/, ':id')))].sort();
  const esperadas = ['GET /accounts', 'GET /items/:id', 'GET /v2/transactions', 'POST /auth'];
  if (JSON.stringify(rotas) !== JSON.stringify(esperadas)) throw new Error('rotas chamadas: ' + rotas.join(', '));
});


await navegador.close();
servidor.close();
if (pedidosDeFora.length) { console.log('FALHOU rede: o app chamou endereços de fora:\n  ' + [...new Set(pedidosDeFora)].join('\n  ')); falhas.push('rede'); }
if (erros.length) { console.log('Erros do navegador:\n  ' + [...new Set(erros)].join('\n  ')); falhas.push('erros'); }
console.log(falhas.length ? falhas.length + ' falha(s)' : 'Tudo passou');
process.exit(falhas.length ? 1 : 0);
