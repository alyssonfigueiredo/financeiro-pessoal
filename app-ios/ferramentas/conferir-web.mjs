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
pagina.on('pageerror', (e) => erros.push('erro na página: ' + e.message));
pagina.on('console', (m) => m.type() === 'error' && erros.push('console: ' + m.text()));
pagina.on('requestfailed', (r) => erros.push('rede: ' + r.url()));
const pedidosDeFora = [];
pagina.on('request', (r) => !r.url().startsWith(base) && !r.url().startsWith('data:') && !r.url().startsWith('blob:') && pedidosDeFora.push(r.url()));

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
    console.log('FALHOU ' + nome + ': ' + String(e.message).split('\n')[0]);
    if (saida) await pagina.screenshot({ path: path.join(saida, String(passo).padStart(2, '0') + '-FALHOU-' + nome + '.png'), fullPage: true }).catch(() => {});
  }
}
// As abas já visitadas continuam montadas e escondidas: só vale o que está visível.
const visivel = (l) => l.locator('visible=true').first();
const ver = (texto) => visivel(pagina.getByText(texto, { exact: false })).waitFor({ timeout: 8000 });
const tocar = (texto) => visivel(pagina.getByText(texto, { exact: true })).click({ timeout: 8000 });
const aba = (rotulo) => pagina.getByRole('tab', { name: rotulo }).click({ timeout: 8000 });
const semErroDeLeitura = async () => {
  if (await pagina.getByText('Não foi possível ler os dados').locator('visible=true').count()) throw new Error('tela mostrou erro de leitura');
};

await pagina.goto(base);
await confere('boas-vindas', async () => { await ver('Conhecer com dados de demonstração'); });
await confere('vazio-inicio', async () => { await tocar('Começar com meus dados'); await ver('Ainda não há dados aqui'); await ver('Nenhum banco conectado ainda'); });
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
  await pagina.getByText('Precisa da sua decisão').waitFor({ state: 'detached', timeout: 8000 });
  await ver('Fora dos totais');
});
await confere('demo-mes-anterior', async () => { await visivel(pagina.getByRole('button', { name: 'Mês anterior' })).click({ timeout: 8000 }); await ver('Últimas movimentações'); await semErroDeLeitura(); });
await confere('demo-extrato', async () => { await aba('Extrato'); await ver('movimentações'); await visivel(pagina.getByLabel('Buscar no extrato')).fill('salário'); await ver('1 movimentação'); await semErroDeLeitura(); });
await confere('demo-extrato-sem-resultado', async () => { await visivel(pagina.getByLabel('Buscar no extrato')).fill('zzzz'); await ver('Nada com esses filtros'); await tocar('Limpar filtros'); await ver('movimentações'); });
await confere('demo-cartoes', async () => { await aba('Cartões'); await ver('Fatura aberta'); await ver('Parcelas a vencer'); await ver('Compras do ciclo'); await semErroDeLeitura(); });
await confere('demo-ciclo', async () => { await tocar('Compras do ciclo'); await ver('formam este valor'); await tocar('Fechar'); });
await confere('demo-planejar', async () => { await aba('Planejar'); await ver('Reserva de emergência'); await ver('Total previsto'); await semErroDeLeitura(); });
await confere('demo-ajustes', async () => { await aba('Ajustes'); await ver('Banco Aurora'); await ver('todas fictícias'); await ver('Este aparelho não tem biometria disponível'); });
await confere('demo-ocultar-valores', async () => { await visivel(pagina.getByRole('switch', { name: 'Ocultar valores' })).click({ timeout: 8000 }); await aba('Início'); await ver('R$ ••••'); if (await pagina.getByText(/R\$ \d/).locator('visible=true').count()) throw new Error('sobrou valor visível com o olho fechado'); });
await confere('recarregar-mantem-dados', async () => { await pagina.reload(); await ver('Demonstração · dados fictícios'); await ver('R$ ••••'); });
await confere('sair-da-demo', async () => { await aba('Ajustes'); await tocar('Sair da demonstração'); await tocar('Sim, sair da demonstração'); await ver('Conhecer com dados de demonstração'); });

await navegador.close();
servidor.close();
if (pedidosDeFora.length) { console.log('FALHOU rede: o app chamou endereços de fora:\n  ' + [...new Set(pedidosDeFora)].join('\n  ')); falhas.push('rede'); }
if (erros.length) { console.log('Erros do navegador:\n  ' + [...new Set(erros)].join('\n  ')); falhas.push('erros'); }
console.log(falhas.length ? falhas.length + ' falha(s)' : 'Tudo passou');
process.exit(falhas.length ? 1 : 0);
