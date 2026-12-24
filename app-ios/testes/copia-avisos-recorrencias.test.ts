import { randomBytes } from 'node:crypto';

import { planejarAvisos } from '../src/core/avisos';
import { ErroCopia, cifrar, decifrar, exportarCSV, exportarJSON, mensagemDaCopia, restaurar } from '../src/core/copia';
import { contagens, proximosVencimentos, resumoMes } from '../src/core/consultas';
import { garantirCategorias } from '../src/core/db/categorias-padrao';
import { gravarConfig, lerConfig } from '../src/core/db/config';
import { MIGRACOES, migrar, versaoDoBanco } from '../src/core/db/migracoes';
import { gerarDemonstracao } from '../src/core/demo/semente';
import { detectarRecorrencias } from '../src/core/sync/recorrencias';
import { sincronizar } from '../src/core/sync/sincronizar';
import { bancoDeTeste } from './banco-de-teste';
import { PluggyDeTeste, tx } from './pluggy-de-teste';

const HOJE = '2026-12-24';
const aleatorio = (n: number) => new Uint8Array(randomBytes(n));
const SENHA = 'uma senha comprida';

async function demo() {
  const db = bancoDeTeste();
  await migrar(db);
  await gerarDemonstracao(db, HOJE);
  return db;
}

describe('exportação', () => {
  test('JSON leva todas as tabelas e nenhuma preferência do aparelho', async () => {
    const db = await demo();
    await gravarConfig(db, 'bloqueio', '1');
    await gravarConfig(db, 'tem_credenciais', '1');
    const c = JSON.parse(await exportarJSON(db));
    expect(c.formato).toBe('financeiro-pessoal');
    expect(c.tabelas.movimentacoes.length).toBe((await contagens(db)).movimentacoes);
    expect(c.tabelas.config.map((l: { chave: string }) => l.chave)).not.toEqual(expect.arrayContaining(['bloqueio', 'tem_credenciais']));
  });
  test('CSV: vírgula decimal, uma linha por movimentação, e nada vira fórmula', async () => {
    const db = await demo();
    await db.run("UPDATE movimentacoes SET descricao = '=HYPERLINK(\"x\");\"oi\"' WHERE id = (SELECT id FROM movimentacoes ORDER BY data LIMIT 1)");
    const csv = await exportarCSV(db);
    const linhas = csv.trimEnd().split('\r\n');
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(linhas.length).toBe((await contagens(db)).movimentacoes + 1);
    expect(linhas[1]).toContain('"\'=HYPERLINK(""x"");""oi"""');
    expect(linhas.slice(1).every((l) => /;-?\d+,\d{2};(receita|despesa|neutro);/.test(l))).toBe(true);
  });
});

describe('cópia cifrada', () => {
  test('ida e volta com a senha certa; conteúdo não aparece no arquivo', async () => {
    const bytes = await cifrar('{"segredo":"SALARIO EMPRESA"}', SENHA, aleatorio);
    expect(Buffer.from(bytes).toString('latin1')).not.toContain('SALARIO');
    expect(await decifrar(bytes, SENHA)).toBe('{"segredo":"SALARIO EMPRESA"}');
  });
  test('duas cópias do mesmo conteúdo são diferentes (sal e nonce novos)', async () => {
    const a = await cifrar('x', SENHA, aleatorio);
    const b = await cifrar('x', SENHA, aleatorio);
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(false);
  });
  test('senha errada, arquivo adulterado, arquivo qualquer e senha curta', async () => {
    const bytes = await cifrar('conteudo', SENHA, aleatorio);
    await expect(decifrar(bytes, 'outra senha comprida')).rejects.toMatchObject({ tipo: 'senha-errada' });
    const mexido = bytes.slice();
    mexido[mexido.length - 1] ^= 1;
    await expect(decifrar(mexido, SENHA)).rejects.toMatchObject({ tipo: 'senha-errada' });
    await expect(decifrar(new TextEncoder().encode('um arquivo qualquer, comprido o bastante para passar do cabeçalho inteiro'), SENHA)).rejects.toMatchObject({ tipo: 'nao-e-copia' });
    await expect(cifrar('x', 'curta', aleatorio)).rejects.toMatchObject({ tipo: 'senha-curta' });
    expect(mensagemDaCopia(new ErroCopia('senha-errada'))).toMatch(/Nada foi mudado/);
  });
});

describe('restauração', () => {
  test('aparelho novo recebe exatamente os mesmos números', async () => {
    const origem = await demo();
    const antes = await resumoMes(origem, '2026-12');
    const arquivo = await cifrar(await exportarJSON(origem), SENHA, aleatorio);
    const destino = bancoDeTeste();
    await migrar(destino);
    await garantirCategorias(destino);
    await gravarConfig(destino, 'bloqueio', '1');
    const r = await restaurar(destino, await decifrar(arquivo, SENHA));
    expect(r.movimentacoes).toBe((await contagens(origem)).movimentacoes);
    expect(await resumoMes(destino, '2026-12')).toEqual(antes);
    expect(await lerConfig(destino, 'modo')).toBe('demo');
    // A preferência do aparelho de destino fica.
    expect(await lerConfig(destino, 'bloqueio')).toBe('1');
  });
  test('cópia inválida não altera nada: tudo ou nada', async () => {
    const db = await demo();
    const antes = await contagens(db);
    const c = JSON.parse(await exportarJSON(db));
    c.tabelas.movimentacoes[5].categoria_id = 'categoria-que-nao-existe';
    await expect(restaurar(db, JSON.stringify(c))).rejects.toMatchObject({ tipo: 'conteudo-invalido' });
    await expect(restaurar(db, 'isto não é json')).rejects.toMatchObject({ tipo: 'conteudo-invalido' });
    await expect(restaurar(db, JSON.stringify({ ...c, esquema: 999 }))).rejects.toMatchObject({ tipo: 'versao-mais-nova' });
    await expect(restaurar(db, JSON.stringify({ formato: 'outro' }))).rejects.toMatchObject({ tipo: 'conteudo-invalido' });
    expect(await contagens(db)).toEqual(antes);
  });
  test('coluna ou tabela desconhecida no arquivo é ignorada, nunca executada', async () => {
    const db = await demo();
    const c = JSON.parse(await exportarJSON(db));
    c.tabelas.metas[0]['nome); DROP TABLE metas; --'] = 'x';
    c.tabelas['sqlite_master'] = [{ a: 1 }];
    await restaurar(db, JSON.stringify(c));
    expect((await db.first<{ n: number }>('SELECT COUNT(*) AS n FROM metas'))!.n).toBe(2);
  });
});

describe('migração de banco já em uso', () => {
  test('banco na versão 1 com dados sobe para a atual sem perder nada', async () => {
    const db = bancoDeTeste();
    await migrar(db, MIGRACOES.slice(0, 1));
    await db.run("INSERT INTO categorias (id, nome, cor, icone, natureza) VALUES ('outros', 'Outros', '#fff', 'etiqueta', 'despesa')");
    await db.run("INSERT INTO contas (id, tipo, nome) VALUES ('c1', 'conta', 'Conta')");
    await db.run("INSERT INTO movimentacoes (id, conta_id, chave_dedup, data, descricao, descricao_norm, valor_centavos, natureza, categoria_id, origem, criada_em, atualizada_em) VALUES ('m1', 'c1', 'k1', '2026-12-01', 'X', 'x', -100, 'despesa', 'outros', 'manual', 'a', 'a')");
    expect(await migrar(db)).toEqual(MIGRACOES.slice(1).map((m) => m.versao));
    expect(await versaoDoBanco(db)).toBe(MIGRACOES[MIGRACOES.length - 1].versao);
    expect(await db.first('SELECT id, valor_centavos, operacao, tipo_pagamento FROM movimentacoes')).toEqual({ id: 'm1', valor_centavos: -100, operacao: null, tipo_pagamento: null });
    expect(await db.first('SELECT motivo_revisao FROM contas')).toEqual({ motivo_revisao: null });
  });
});

describe('avisos locais', () => {
  test('fatura 3 dias antes e autorização 7 dias antes, sem valor em dinheiro no texto', async () => {
    const db = await demo();
    await db.run("UPDATE cartoes SET fatura_vence_em = '2027-01-10'");
    await db.run('UPDATE conexoes SET consentimento_expira_em = NULL');
    await db.run("UPDATE conexoes SET consentimento_expira_em = '2027-02-01T12:00:00.000Z' WHERE id = (SELECT id FROM conexoes LIMIT 1)");
    const avisos = await planejarAvisos(db, HOJE);
    expect(avisos.map((a) => [a.id.split('-')[0], a.dia])).toEqual([['fatura', '2027-01-07'], ['autorizacao', '2027-01-25']]);
    expect(avisos.every((a) => !/R\$|\d,\d\d/.test(a.titulo + a.corpo))).toBe(true);
  });
  test('o que já passou do dia do aviso não é agendado', async () => {
    const db = await demo();
    await db.run("UPDATE cartoes SET fatura_vence_em = '2026-12-26'");
    await db.run("UPDATE conexoes SET consentimento_expira_em = '2026-12-28T12:00:00.000Z'");
    expect(await planejarAvisos(db, HOJE)).toEqual([]);
  });
});

describe('contas que se repetem', () => {
  async function comHistorico() {
    const db = bancoDeTeste();
    await migrar(db);
    await garantirCategorias(db);
    const p = new PluggyDeTeste();
    p.pagina = 500;
    p.itens.set('i', { id: 'i', status: 'UPDATED', connector: { name: 'Banco' } });
    p.contasPorItem.set('i', [{ id: 'a', type: 'BANK', number: '1234', name: 'Conta', balance: 0, itemId: 'i' }]);
    const t = [];
    for (const [mes, valor] of [['08', 120], ['09', 121.5], ['10', 119], ['11', 125]] as const) {
      t.push(tx({ description: 'CONDOMINIO EDIFICIO', amount: -valor * 10, date: `2026-${mes}-10T03:00:00.000Z` }));
      t.push(tx({ description: 'PADARIA', amount: -10 - Number(mes), date: `2026-${mes}-03T03:00:00.000Z` }), tx({ description: 'PADARIA', amount: -22, date: `2026-${mes}-17T03:00:00.000Z` }), tx({ description: 'PADARIA', amount: -9, date: `2026-${mes}-25T03:00:00.000Z` }));
    }
    t.push(tx({ description: 'ACADEMIA', amount: -99, date: '2026-10-05T03:00:00.000Z' }), tx({ description: 'ACADEMIA', amount: -99, date: '2026-11-05T03:00:00.000Z' }));
    p.txs.set('a', t);
    await sincronizar(db, p, ['i'], { agora: () => new Date('2026-12-24T15:00:00.000Z'), esperar: async () => {} });
    return db;
  }
  test('mesma descrição em 3+ meses, valor e dia parecidos, vira vencimento previsto', async () => {
    const db = await comHistorico();
    expect(await detectarRecorrencias(db, HOJE)).toBe(1);
    expect(await db.all('SELECT descricao, valor_centavos, dia, detectada FROM recorrencias')).toEqual([{ descricao: 'CONDOMINIO EDIFICIO', valor_centavos: -125000, dia: 10, detectada: 1 }]);
    const v = await proximosVencimentos(db, HOJE, 30);
    expect(v).toEqual([expect.objectContaining({ tipo: 'recorrente', descricao: 'CONDOMINIO EDIFICIO', data: '2027-01-10', valor: 125000, estimado: true })]);
  });
  test('rodar de novo não duplica, e a que a pessoa desligou continua desligada', async () => {
    const db = await comHistorico();
    await detectarRecorrencias(db, HOJE);
    await db.run('UPDATE recorrencias SET ativa = 0');
    await detectarRecorrencias(db, HOJE);
    expect(await db.all('SELECT ativa FROM recorrencias')).toEqual([{ ativa: 0 }]);
  });
});
