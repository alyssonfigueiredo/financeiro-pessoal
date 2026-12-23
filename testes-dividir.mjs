// Acerto, crédito, fila e grupo de três entre apps de verdade (o _worker.js real de
// cada lado, com SQLite por baixo e a rede simulada). Roda dentro do testes.mjs.
// Uso: node testes-dividir.mjs <caminho do _worker.js>
import { pathToFileURL } from 'node:url';
import crypto from 'node:crypto';
const { DatabaseSync } = await import('node:sqlite');
const worker = (await import(pathToFileURL(process.argv[2]).href)).default;
function banco() {
  const sqlite = new DatabaseSync(':memory:');
  const d1 = { antesDeGravar: null, sqlite,
    prepare: sql => { const s = { args: [], bind(...a) { s.args = a; return s; },
      async run() {
        // Simula outra requisição gravando entre a leitura e a gravação desta.
        if (d1.antesDeGravar && /^\s*UPDATE comp_estado/i.test(sql)) { const f = d1.antesDeGravar; d1.antesDeGravar = null; await f(); }
        const r = sqlite.prepare(sql).run(...s.args); return { meta: { changes: Number(r.changes) } }; },
      async all() { return { results: sqlite.prepare(sql).all(...s.args) }; },
      async first() { return sqlite.prepare(sql).get(...s.args) || null; } }; return s; },
    batch: async ss => { const out = []; for (const s of ss) out.push(await s.run()); return out; } };
  return d1;
}
const nomes = ['ana', 'bruno', 'carla', 'davi', 'eva'];
const envs = Object.fromEntries(nomes.map(n => [n, { DB: banco(), EMAIL_PERMITIDO: n + '@exemplo.com', ASSETS: { fetch: async () => new Response('app') } }]));
const de = n => async (p, corpo) => {
  const r = await worker.fetch(new Request('https://' + n + '.exemplo.com' + p, { method: corpo ? 'POST' : 'GET',
    headers: { 'cf-access-authenticated-user-email': n + '@exemplo.com', 'content-type': 'application/json' },
    body: corpo ? JSON.stringify(corpo) : undefined }), envs[n]);
  return { status: r.status, ...(await r.json()) };
};
const [ana, bruno, carla, davi, eva] = nomes.map(de);
// Rede entre os apps: dá para derrubar um lado, falhar um tipo de aviso e escutar o que passa.
const rede = { fora: new Set(), falharTipo: null, antigo: new Set(), passou: [], depoisDe: null };
globalThis.fetch = async (url, o = {}) => {
  const n = String(url).match(/https:\/\/(\w+)\.exemplo\.com/)?.[1];
  const corpo = JSON.parse(o.body || '{}');
  if (rede.fora.has(n)) throw new Error('rede fora');
  if (rede.falharTipo && corpo.tipo === rede.falharTipo.tipo && rede.falharTipo.vezes-- > 0) throw new Error('rede fora');
  if (rede.antigo.has(n) && corpo.tipo === 'acerto-pago') return new Response(JSON.stringify({ ok: false, erro: 'tipo de aviso não reconhecido' }), { status: 400, headers: { 'content-type': 'application/json' } });
  if (rede.antigo.has(n) && corpo.tipo === 'recursos')
    return new Response(JSON.stringify({ ok: true, recursos: ['pagou-outro'] }), { headers: { 'content-type': 'application/json' } });
  const r = await worker.fetch(new Request(String(url), o), envs[n]);
  const copia = r.clone();
  rede.passou.push({ para: n, tipo: corpo.tipo, status: r.status, resposta: await copia.json().catch(() => null) });
  if (rede.depoisDe && rede.depoisDe.tipo === corpo.tipo) { const f = rede.depoisDe.fazer; rede.depoisDe = null; await f(); }
  return r;
};
let falhas = 0;
const confere = (nome, ok) => { console.log((ok ? 'OK      ' : 'FALHOU  ') + nome); if (!ok) falhas++; };
const parear = async (a, b, nomeA, nomeB) => {
  const c = await a('/api/compartilhado/convite', { nome: nomeA });
  await b('/api/compartilhado/aceitar', { codigo: c.codigo, nome: nomeB });
  return [(await a('/api/compartilhado/estado')).parceiros.find(p => p.nome === nomeB).id,
    (await b('/api/compartilhado/estado')).parceiros.find(p => p.nome === nomeA).id];
};
const estado = async quem => await quem('/api/compartilhado/estado');
const saldo = async (quem, id) => (await estado(quem)).parceiros.find(p => p.id === id).saldo;
const gasto = async (quem, desc) => (await estado(quem)).eventos.find(ev => ev.descricao === desc);
const dividir = (quem, parceiroId, descricao, total, parteMinha, extra = {}) =>
  quem('/api/compartilhado/dividir', { parceiroId, descricao, data: '2026-12-20', total, parteMinha, ...extra });
const ajuste = (quem, eventoId, acao, extra = {}) => quem('/api/compartilhado/ajuste', { eventoId, acao, ...extra });


const [idBruno, idAna] = await parear(ana, bruno, 'Ana', 'Bruno');
// Ana pagou 100, Bruno deve 50. Bruno toca em "Já paguei".
await dividir(ana, idBruno, 'Jantar', 100, 50);
confere('antes: Ana tem 50 a receber e Bruno deve 50', await saldo(ana, idBruno) === 50 && await saldo(bruno, idAna) === -50);
let r = await bruno('/api/compartilhado/acerto', { parceiroId: idAna, valor: 50 });
confere('"Já paguei" zera o lado de quem pagou', r.ok && await saldo(bruno, idAna) === 0);
confere('"Já paguei" chega e zera o lado de quem recebe', await saldo(ana, idBruno) === 0);
confere('quem recebe vê o aviso no histórico', (await estado(ana)).eventos.some(ev => ev.tipo === 'acerto' && /avisou que pagou/.test(ev.descricao)));
// Pagamento a mais vira crédito nos dois lados.
await dividir(ana, idBruno, 'Mercado', 60, 30);
await bruno('/api/compartilhado/acerto', { parceiroId: idAna, valor: 40 });
confere('pagou 40 devendo 30: Bruno fica com 10 a receber', await saldo(bruno, idAna) === 10);
confere('e Ana fica devendo 10', await saldo(ana, idBruno) === -10);
// O crédito abate o próximo gasto.
await dividir(ana, idBruno, 'Cinema', 40, 20);
confere('gasto novo de 20 para Bruno: saldo dos dois vira 10', await saldo(ana, idBruno) === 10 && await saldo(bruno, idAna) === -10);
await ana('/api/compartilhado/acerto-pix', { parceiroId: idBruno, valor: 10 });
confere('Recebi de 10 fecha os dois lados em zero', await saldo(ana, idBruno) === 0 && await saldo(bruno, idAna) === 0);
// Com o outro app fora do ar, o aviso espera na fila e chega depois.
await dividir(ana, idBruno, 'Farmácia', 20, 10);
rede.fora.add('ana');
await bruno('/api/compartilhado/acerto', { parceiroId: idAna, valor: 10 });
confere('Ana fora do ar: Bruno zera e o aviso fica na fila', await saldo(bruno, idAna) === 0 && (await estado(bruno)).fila.length === 1);
rede.fora.delete('ana');
await bruno('/api/compartilhado/reenviar', {});
confere('rede de volta: chega e zera na Ana, fila vazia', await saldo(ana, idBruno) === 0 && (await estado(bruno)).fila.length === 0);
// App antigo do outro lado: fica só local, como antes, sem prender a fila.
const [idDavi, idCarla] = await parear(carla, davi, 'Carla', 'Davi');
await dividir(carla, idDavi, 'Pizza', 80, 40);
rede.antigo.add('carla');
r = await davi('/api/compartilhado/acerto', { parceiroId: idCarla, valor: 40 });
confere('app antigo do outro lado: vale aqui, nada na fila', r.ok && await saldo(davi, idCarla) === 0 && (await estado(davi)).fila.length === 0);
confere('e o lado antigo continua esperando o Recebi', await saldo(carla, idDavi) === 40);
// Grupo de três: o centavo que sobra fica com quem pagou.
rede.antigo.delete('carla');
const [idEva] = await parear(carla, eva, 'Carla', 'Eva');
const g = await carla('/api/compartilhado/grupo', { nome: 'Viagem', parceiroIds: [idDavi, idEva], teto: 0 });
const gid = (await estado(carla)).grupos.find(x => x.nome === 'Viagem')?.id;
await carla('/api/compartilhado/dividir', { grupoId: gid, descricao: 'Hotel', data: '2026-12-20', total: 100 });
const evs = (await estado(carla)).eventos.filter(ev => ev.descricao === 'Hotel');
confere('100 por 3: cada um deve 33,33 e a parte de quem pagou é 33,34', evs.length === 2 && evs.every(ev => ev.parteOutro === 33.33 && ev.parteMinha === 33.34));

// Grupo de três visto por quem recebe: sabe quantos são, quem falta, e não divide incompleto.
let gd = (await estado(davi)).grupos.find(x => x.nome === 'Viagem');
confere('quem recebe vê o grupo com 3 pessoas e que falta a Eva', gd.pessoas === 3 && gd.faltam === 1 && gd.faltamNomes.join() === 'Eva');
r = await davi('/api/compartilhado/dividir', { grupoId: gd.id, descricao: 'Jantar grupo', data: '2026-12-21', total: 90 });
confere('dividir no grupo incompleto é recusado com explicação e nada é lançado',
  r.status === 409 && /falta você parear com Eva/.test(r.erro) && !(await estado(davi)).eventos.some(ev => ev.descricao === 'Jantar grupo'));
await parear(davi, eva, 'Davi', 'Eva');
gd = (await estado(davi)).grupos.find(x => x.nome === 'Viagem');
confere('depois de parear com a Eva (mesmo nome), o grupo fica completo sozinho', gd.faltam === 0 && gd.parceiroIds.length === 2);
r = await davi('/api/compartilhado/dividir', { grupoId: gd.id, descricao: 'Jantar grupo', data: '2026-12-21', total: 90 });
const ej = (await estado(davi)).eventos.filter(ev => ev.descricao === 'Jantar grupo');
confere('agora divide por 3: 30 para cada', r.ok && ej.length === 2 && ej.every(ev => ev.parteOutro === 30));
confere('e chega na Carla e na Eva', (await estado(carla)).eventos.some(ev => ev.descricao === 'Jantar grupo' && ev.parteMinha === 30) &&
  (await estado(eva)).eventos.some(ev => ev.descricao === 'Jantar grupo' && ev.parteMinha === 30));
// Nome diferente do que veio no aviso: inclui na mão.
let ge = (await estado(eva)).grupos.find(x => x.nome === 'Viagem');
confere('na Eva o grupo já está completo (Carla e Davi pareados)', ge.faltam === 0);
const [idAnaB] = await parear(bruno, eva, 'Bruno', 'Evinha');
const [idB2] = await parear(ana, eva, 'Ana', 'Eva');
const g2 = await ana('/api/compartilhado/grupo', { nome: 'Casa', parceiroIds: [idBruno, idB2], teto: 0 });
await ana('/api/compartilhado/dividir', { grupoId: g2.grupo.id, descricao: 'Luz', data: '2026-12-21', total: 90 });
let gb = (await estado(bruno)).grupos.find(x => x.nome === 'Casa');
confere('pareada com outro nome: aparece faltando', gb.faltam === 1 && gb.faltamNomes.join() === 'Eva');
const idEvinha = (await estado(bruno)).parceiros.find(p => p.nome === 'Evinha').id;
r = await bruno('/api/compartilhado/grupo', { grupoId: gb.id, incluirId: idEvinha, noLugarDe: 'Eva' });
gb = (await estado(bruno)).grupos.find(x => x.nome === 'Casa');
confere('incluir na mão completa o grupo', r.ok && gb.faltam === 0 && gb.parceiroIds.includes(idEvinha));
// App antigo mandando gasto de grupo (sem os campos novos): nada bloqueia, como antes.
confere('grupo criado por mim não tem bloqueio', (await estado(carla)).grupos.find(x => x.nome === 'Viagem').faltam === 0);
console.log(falhas ? falhas + ' falha(s)' : 'Tudo passou'); process.exit(falhas ? 1 : 0);
