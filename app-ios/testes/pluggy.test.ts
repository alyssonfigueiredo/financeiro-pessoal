import { BASE_PLUGGY, ErroPluggy, autenticar, criarApi, type Buscar, type Resposta } from '../src/core/pluggy/cliente';
import { lerColagem, mascarar } from '../src/core/pluggy/colagem';
import { estadoDaConexao, mensagemDoErro } from '../src/core/pluggy/mensagens';
import { avancar, validarConexoes, type Passo } from '../src/core/pluggy/validacao';
import type { ApiPluggy } from '../src/core/pluggy/tipos';

const ID = '11111111-2222-4333-8444-555555555555';
const SEGREDO = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const ITEM1 = '01234567-89ab-4cde-8f01-23456789abcd';
const ITEM2 = 'fedcba98-7654-4321-8fed-cba987654321';

const resposta = (status: number, corpo: unknown, headers: Record<string, string> = {}): Resposta => ({ status, headers: { get: (n) => headers[n] ?? null }, text: async () => (typeof corpo === 'string' ? corpo : JSON.stringify(corpo)) });

describe('colagem inteligente', () => {
  test('texto com rótulos, na mesma linha ou na de baixo', () => {
    const c = lerColagem(`Acesso via API\nClient ID\n${ID}\nClient Secret: ${SEGREDO}\n\nConexões na API\nBanco Exemplo\nDisponível na API\nitemId ${ITEM1}\nOutro Banco\n${ITEM2}`);
    expect(c).toEqual({ clientId: ID, clientSecret: SEGREDO, itemIds: [ITEM1, ITEM2], ordemPresumida: false });
  });
  test('variáveis de ambiente e JSON', () => {
    expect(lerColagem(`PASSPORT_CLIENT_ID=${ID}\nPASSPORT_CLIENT_SECRET=${SEGREDO}\nITEM_ID=${ITEM1}`)).toMatchObject({ clientId: ID, clientSecret: SEGREDO, itemIds: [ITEM1] });
    expect(lerColagem(JSON.stringify({ clientId: ID, clientSecret: SEGREDO, itemId: ITEM1 }, null, 2))).toMatchObject({ clientId: ID, clientSecret: SEGREDO, itemIds: [ITEM1] });
  });
  test('segredo que não é UUID é aceito quando vem com rótulo', () => {
    const c = lerColagem(`client id: ${ID}\nclient secret: s3gr3d0-QualquerFormato_1234567890\nitemId: ${ITEM1}`);
    expect(c.clientSecret).toBe('s3gr3d0-QualquerFormato_1234567890');
    expect(c.itemIds).toEqual([ITEM1]);
  });
  test('sem rótulos presume a ordem e avisa', () => {
    expect(lerColagem(`${ID} ${SEGREDO}\n${ITEM1}`)).toEqual({ clientId: ID, clientSecret: SEGREDO, itemIds: [ITEM1], ordemPresumida: true });
  });
  test('maiúsculas, repetidos e lixo em volta', () => {
    const c = lerColagem(`Client ID: ${ID.toUpperCase()}\nClient Secret: ${SEGREDO}\n"${ITEM1}", (${ITEM1}) e ${ITEM2}.`);
    expect(c.clientId).toBe(ID);
    expect(c.itemIds).toEqual([ITEM1, ITEM2]);
  });
  test('texto sem nada útil', () => {
    expect(lerColagem('oi, tudo bem?')).toEqual({ clientId: null, clientSecret: null, itemIds: [], ordemPresumida: false });
  });
  test('máscara não revela o valor', () => {
    expect(mascarar(SEGREDO)).toBe('aaaa…eeee');
    expect(mascarar('curto')).toBe('••••');
  });
});

describe('cliente da Pluggy', () => {
  test('POST /auth manda as credenciais só para api.pluggy.ai e devolve a apiKey', async () => {
    const pedidos: { url: string; method: string; body?: string }[] = [];
    const buscar: Buscar = async (url, o) => {
      pedidos.push({ url, method: o.method, body: o.body });
      return resposta(200, { apiKey: 'chave' });
    };
    expect(await autenticar({ buscar }, ID, SEGREDO)).toBe('chave');
    expect(pedidos).toEqual([{ url: BASE_PLUGGY + '/auth', method: 'POST', body: JSON.stringify({ clientId: ID, clientSecret: SEGREDO }) }]);
  });
  test.each([
    [401, 'CLIENT_KEYS_UNAUTHORIZED', 'credenciais'],
    [401, 'CLIENT_SECRET_EXPIRED', 'segredo-expirado'],
    [401, 'CLIENT_DISABLED', 'acesso-desativado'],
    [403, 'CLIENT_IP_NOT_ALLOWED', 'ip-bloqueado'],
    [500, 'INTERNAL_SERVER_ERROR', 'servidor'],
  ])('erro %i %s vira "%s", e a mensagem não carrega a credencial', async (status, codeDescription, tipo) => {
    const buscar: Buscar = async () => resposta(status, { code: status, codeDescription, message: 'x ' + SEGREDO });
    const e = await autenticar({ buscar }, ID, SEGREDO).catch((x) => x);
    expect(e).toBeInstanceOf(ErroPluggy);
    expect(e.tipo).toBe(tipo);
    expect(String(e.message) + JSON.stringify(e)).not.toContain(SEGREDO);
    expect(mensagemDoErro(e).texto).not.toContain(SEGREDO);
  });
  test('falha de rede não vaza a URL nem o corpo', async () => {
    const buscar: Buscar = async () => {
      throw new Error('fetch failed ' + SEGREDO);
    };
    const e = await autenticar({ buscar }, ID, SEGREDO).catch((x) => x);
    expect(e.tipo).toBe('sem-rede');
    expect(e.message).not.toContain(SEGREDO);
  });
  test('429 informa quanto esperar', async () => {
    const buscar: Buscar = async () => resposta(429, { code: 429, message: 'Too many requests' }, { 'RateLimit-Reset': '45', 'Retry-After': '60' });
    const e = await criarApi({ buscar }, 'k').item(ITEM1).catch((x) => x);
    expect(e.tipo).toBe('limite');
    expect(e.esperar).toBe(45);
    expect(mensagemDoErro(e).texto).toContain('45 segundos');
  });
  test('leituras usam X-API-KEY, /v2/transactions e o next exatamente como veio', async () => {
    const urls: string[] = [];
    const buscar: Buscar = async (url, o) => {
      urls.push(url);
      expect(o.headers['X-API-KEY']).toBe('k');
      if (url.includes('/v2/transactions')) return resposta(200, { results: [], next: url.includes('after=') ? null : '?accountId=acc&after=abc%3D%3D' });
      if (url.includes('/accounts')) return resposta(200, { page: 1, totalPages: 1, results: [] });
      return resposta(200, { id: ITEM1, status: 'UPDATED' });
    };
    const api = criarApi({ buscar }, 'k');
    await api.item(ITEM1);
    await api.contas(ITEM1);
    const p1 = await api.transacoes('acc', { createdAtFrom: '2026-12-01T00:00:00.000Z' });
    await api.maisTransacoes(p1.next!);
    expect(urls).toEqual([
      BASE_PLUGGY + '/items/' + ITEM1,
      BASE_PLUGGY + '/accounts?itemId=' + ITEM1 + '&pageSize=500&page=1',
      BASE_PLUGGY + '/v2/transactions?accountId=acc&createdAtFrom=2026-12-01T00%3A00%3A00.000Z',
      BASE_PLUGGY + '/v2/transactions?accountId=acc&after=abc%3D%3D',
    ]);
    expect(urls.every((u) => u.startsWith('https://api.pluggy.ai/'))).toBe(true);
  });
  test('dateFrom e createdAtFrom juntos são recusados antes de sair do aparelho', async () => {
    const buscar: Buscar = async () => resposta(200, { results: [], next: null });
    await expect(criarApi({ buscar }, 'k').transacoes('acc', { dateFrom: '2026-12-01', createdAtFrom: 'x' })).rejects.toThrow();
  });
  test('401 numa leitura é chave vencida, não credencial errada', async () => {
    const buscar: Buscar = async () => resposta(401, { code: 401, message: 'Unauthorized' });
    expect((await criarApi({ buscar }, 'k').contas(ITEM1).catch((x) => x)).tipo).toBe('chave-vencida');
  });
  test('resposta fora do formato é erro, não lista vazia', async () => {
    const buscar: Buscar = async () => resposta(200, { nada: true });
    expect((await criarApi({ buscar }, 'k').contas(ITEM1).catch((x) => x)).tipo).toBe('resposta-inesperada');
    const html: Buscar = async () => resposta(200, '<html>');
    expect((await criarApi({ buscar: html }, 'k').item(ITEM1).catch((x) => x)).tipo).toBe('resposta-inesperada');
  });
});

describe('estado da conexão em linguagem de gente', () => {
  test.each([
    ['UPDATED', 'SUCCESS', 'em-dia', false],
    ['UPDATED', 'PARTIAL_SUCCESS', 'parcial', false],
    ['UPDATING', 'TRANSACTIONS_IN_PROGRESS', 'atualizando', false],
    ['LOGIN_ERROR', 'USER_AUTHORIZATION_EXPIRED', 'precisa-acao', true],
    ['WAITING_USER_ACTION', 'WAITING_USER_ACTION', 'precisa-acao', true],
    ['OUTDATED', 'SITE_NOT_AVAILABLE', 'falhou', false],
    ['OUTDATED', 'ACCOUNT_NEEDS_ACTION', 'falhou', true],
  ])('%s / %s', (status, executionStatus, saude, dependeDaPessoa) => {
    const e = estadoDaConexao({ status, executionStatus });
    expect(e.saude).toBe(saude);
    expect(e.dependeDaPessoa).toBe(dependeDaPessoa);
    expect(e.texto.length).toBeGreaterThan(20);
  });
  test('autorização vencida diz o que fazer', () => {
    expect(estadoDaConexao({ status: 'LOGIN_ERROR', executionStatus: 'USER_AUTHORIZATION_EXPIRED' }).texto).toMatch(/autorização venceu.*Reconecte/);
  });
});

describe('validação das conexões e passos do assistente', () => {
  const api = (itens: Record<string, 'ok' | 404>): ApiPluggy => ({
    async item(id) {
      if (itens[id] !== 'ok') throw new ErroPluggy('nao-encontrado', 404);
      return { id, status: 'UPDATED', executionStatus: 'SUCCESS', connector: { name: 'Banco Exemplo' } };
    },
    async contas(itemId) {
      return [
        { id: 'a', type: 'BANK', itemId },
        { id: 'b', type: 'CREDIT', itemId },
      ];
    },
    async transacoes() {
      return { results: [], next: null };
    },
    async maisTransacoes() {
      return { results: [], next: null };
    },
  });
  test('uma conexão errada não derruba as outras', async () => {
    const v = await validarConexoes(api({ [ITEM1]: 'ok', [ITEM2]: 404 }), [ITEM1, ITEM2]);
    expect(v.validas).toBe(1);
    expect(v.conexoes[0]).toMatchObject({ ok: true, instituicao: 'Banco Exemplo', contas: 1, cartoes: 1 });
    expect(v.conexoes[1]).toMatchObject({ ok: false });
    expect(v.conexoes[1].problema?.titulo).toMatch(/não encontrou/);
  });
  test('erro de rede interrompe a validação inteira', async () => {
    const semRede: ApiPluggy = { ...api({}), item: async () => { throw new ErroPluggy('sem-rede'); } };
    await expect(validarConexoes(semRede, [ITEM1])).rejects.toMatchObject({ tipo: 'sem-rede' });
  });
  test('caminho feliz: explicar, colar, conferir, validar, resultado, guardar, pronto', async () => {
    let p: Passo = { passo: 'explicar' };
    p = avancar(p, { tipo: 'comecar' });
    expect(p.passo).toBe('colar');
    p = avancar(p, { tipo: 'colou', ...lerColagem(`Client ID ${ID}\nClient Secret ${SEGREDO}\n${ITEM1}`) });
    expect(p).toMatchObject({ passo: 'conferir', clientId: ID, clientSecret: SEGREDO, itemIds: [ITEM1] });
    p = avancar(p, { tipo: 'validar' });
    expect(p).toMatchObject({ passo: 'validando', etapa: 'credenciais' });
    p = avancar(p, { tipo: 'credenciais-ok', total: 1 });
    p = avancar(p, { tipo: 'validou', validacao: await validarConexoes(api({ [ITEM1]: 'ok' }), [ITEM1]) });
    expect(p.passo).toBe('resultado');
    p = avancar(p, { tipo: 'guardar' });
    expect(p.passo).toBe('guardando');
    p = avancar(p, { tipo: 'guardou', conexoes: 1 });
    expect(p).toEqual({ passo: 'pronto', conexoes: 1 });
  });
  test('colagem incompleta fica no passo de colar, com aviso que diz o que falta', () => {
    const semItem = avancar({ passo: 'colar' }, { tipo: 'colou', clientId: ID, clientSecret: SEGREDO, itemIds: [], ordemPresumida: false });
    expect(semItem).toMatchObject({ passo: 'colar' });
    expect((semItem as { aviso: string }).aviso).toMatch(/itemId/);
    const semNada = avancar({ passo: 'colar' }, { tipo: 'colou', clientId: null, clientSecret: null, itemIds: [], ordemPresumida: false });
    expect((semNada as { aviso: string }).aviso).toMatch(/Client ID/);
  });
  test('sem conexão válida não dá para guardar; erro volta para conferir; evento fora de hora é ignorado', async () => {
    const conferir: Passo = { passo: 'conferir', clientId: ID, clientSecret: SEGREDO, itemIds: [ITEM2], ordemPresumida: true };
    const resultado: Passo = { passo: 'resultado', validacao: await validarConexoes(api({ [ITEM2]: 404 }), [ITEM2]) };
    expect(avancar(resultado, { tipo: 'guardar' })).toBe(resultado);
    expect(avancar(resultado, { tipo: 'voltar' }, conferir)).toBe(conferir);
    const erro = avancar({ passo: 'validando', etapa: 'credenciais', feitas: 0, total: 1 }, { tipo: 'falhou', mensagem: mensagemDoErro(new ErroPluggy('credenciais', 401)) });
    expect(erro).toMatchObject({ passo: 'erro', voltarPara: 'conferir' });
    expect(avancar({ passo: 'explicar' }, { tipo: 'guardar' })).toEqual({ passo: 'explicar' });
    expect(avancar(conferir, { tipo: 'trocar-id-e-segredo' })).toMatchObject({ clientId: SEGREDO, clientSecret: ID });
  });
});

describe('colagem com o secret no formato real do Passport (pluggy_sk_...)', () => {
  const ID = '4c08c76d-b1e0-49a3-8824-bd882af35be1';
  const SEGREDO = 'pluggy_sk_' + 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789abcd';
  const ITEM = '7d9a1c2e-0f3b-4a5c-8d6e-1f2a3b4c5d6e';
  test('ID e secret soltos, sem rótulo, em linhas separadas', () => {
    expect(lerColagem(ID + '\n\n' + SEGREDO)).toEqual({ clientId: ID, clientSecret: SEGREDO, itemIds: [], ordemPresumida: false });
  });
  test('secret antes do ID, com itemId junto', () => {
    expect(lerColagem(SEGREDO + ' ' + ID + '\n' + ITEM)).toEqual({ clientId: ID, clientSecret: SEGREDO, itemIds: [ITEM], ordemPresumida: false });
  });
  test('com rótulos continua valendo o rótulo', () => {
    expect(lerColagem('Client Secret: ' + SEGREDO + '\nitemId: ' + ITEM + '\nClient ID: ' + ID)).toEqual({ clientId: ID, clientSecret: SEGREDO, itemIds: [ITEM], ordemPresumida: false });
  });
  test('texto comum comprido não vira secret', () => {
    expect(lerColagem('Acesso via API\nConexões disponíveis').clientSecret).toBeNull();
  });
});
