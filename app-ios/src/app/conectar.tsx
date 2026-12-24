import * as Clipboard from 'expo-clipboard';
import * as Linking from 'expo-linking';
import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { View } from 'react-native';

import { garantirCategorias } from '@/core/db/categorias-padrao';
import { apagarTudo, gravarConfig, lerConfig } from '@/core/db/config';
import { ehUuid, lerColagem, mascarar } from '@/core/pluggy/colagem';
import type { ApiPluggy } from '@/core/pluggy/tipos';
import { avancar, validarConexoes, type Evento, type Passo } from '@/core/pluggy/validacao';
import { useDados } from '@/dados/Provedor';
import { mensagemDe, useSync } from '@/dados/Sincronizacao';
import * as cofre from '@/seguranca/cofre';
import { cor } from '@/tema/cores';
import { Botao, Campo, Carregando, Cartao, Etiqueta, Ladrilho, T, Tela } from '@/ui/base';
import { FaixaEstado } from '@/ui/pecas';

const PASSPORT = 'https://passport.pluggy.ai';
type Conferir = Extract<Passo, { passo: 'conferir' }>;

function Item({ n, children }: { n: number; children: string }) {
  return (
    <View style={{ flexDirection: 'row', gap: 12 }}>
      <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: cor.destaqueSuave, alignItems: 'center', justifyContent: 'center' }}>
        <T v="pequeno" style={{ color: cor.destaque, fontWeight: '700' }}>
          {n}
        </T>
      </View>
      <T v="corpo" style={{ flex: 1, lineHeight: 21 }}>
        {children}
      </T>
    </View>
  );
}

/** Assistente de conexão com o Pluggy Passport. Com `modo=adicionar`, só inclui conexões novas nas credenciais já guardadas. */
export default function Conectar() {
  const { modo } = useLocalSearchParams<{ modo?: string }>();
  const adicionar = modo === 'adicionar';
  const { db, config, avisar } = useDados();
  const sync = useSync();
  const [passo, setPasso] = useState<Passo>(adicionar ? { passo: 'colar' } : { passo: 'explicar' });
  const [texto, setTexto] = useState('');
  const [limpou, setLimpou] = useState(false);
  // As credenciais em conferência vivem só aqui, na memória da tela, até serem guardadas no Keychain.
  const conferido = useRef<Conferir | null>(null);
  const lidas = useRef<{ clientId: string; clientSecret: string } | null>(null);
  const despachar = (e: Evento) => setPasso((p) => avancar(p, e, conferido.current ?? undefined));
  const semBiometria = !cofre.podeGuardar();

  const receber = (bruto: string) => {
    const c = lerColagem(bruto);
    // O bloco colado sai da memória da tela assim que é lido.
    setTexto('');
    if (adicionar) {
      const itemIds = [c.clientId, c.clientSecret, ...c.itemIds].filter((x): x is string => Boolean(x && /^[0-9a-f-]{36}$/i.test(x)));
      if (!itemIds.length) return setPasso({ passo: 'colar', aviso: 'Não encontrei nenhum itemId no texto. No Passport, em Conexões na API, copie o itemId que aparece embaixo do banco.' });
      const p: Conferir = { passo: 'conferir', clientId: '', clientSecret: '', itemIds, ordemPresumida: false };
      conferido.current = p;
      return setPasso(p);
    }
    // Credenciais já lidas e só faltava o itemId: a pessoa não precisa colar o segredo de novo
    // (o Passport só mostra o secret uma vez).
    const antes = lidas.current;
    if (antes && !(c.clientId && c.clientSecret)) {
      const itemIds = [...new Set([c.clientId, c.clientSecret, ...c.itemIds].filter((x): x is string => Boolean(x && ehUuid(x))).map((x) => x.toLowerCase()))].filter((x) => x !== antes.clientId);
      c.clientId = antes.clientId;
      c.clientSecret = antes.clientSecret;
      c.itemIds = itemIds;
      c.ordemPresumida = false;
    }
    if (c.clientId && c.clientSecret && !c.itemIds.length) {
      lidas.current = { clientId: c.clientId, clientSecret: c.clientSecret };
      return setPasso({ passo: 'colar', aviso: 'Credenciais lidas (Client ID ' + mascarar(c.clientId) + '). Falta o itemId: no Passport, em Conexões na API, copie o itemId que aparece embaixo de cada banco e cole só ele aqui. Não precisa colar o secret de novo.' });
    }
    const proximo = avancar({ passo: 'colar' }, { tipo: 'colou', ...c });
    if (proximo.passo === 'conferir') lidas.current = null;
    conferido.current = proximo.passo === 'conferir' ? proximo : null;
    setPasso(proximo);
  };

  const colarDaArea = async () => {
    const bruto = await Clipboard.getStringAsync().catch(() => '');
    if (!bruto.trim()) return setPasso({ passo: 'colar', aviso: 'A área de transferência está vazia. Copie os dados no Passport e volte aqui.' });
    receber(bruto);
    // O segredo não fica na área de transferência depois de lido.
    await Clipboard.setStringAsync('').catch(() => undefined);
    setLimpou(true);
  };

  const trocar = () => {
    if (passo.passo !== 'conferir') return;
    const p = avancar(passo, { tipo: 'trocar-id-e-segredo' }) as Conferir;
    conferido.current = p;
    setPasso(p);
  };

  const validar = async () => {
    const c = conferido.current;
    if (!c) return;
    setPasso(c); // vindo da tela de erro, volta à conferência antes de validar de novo
    despachar({ tipo: 'validar' });
    try {
      const api: ApiPluggy = adicionar ? await sync.obterApi() : await sync.testar({ clientId: c.clientId, clientSecret: c.clientSecret });
      despachar({ tipo: 'credenciais-ok', total: c.itemIds.length });
      const validacao = await validarConexoes(api, c.itemIds, (feitas, total) => despachar({ tipo: 'avancou', feitas, total }));
      despachar({ tipo: 'validou', validacao });
    } catch (e) {
      despachar({ tipo: 'falhou', mensagem: mensagemDe(e) });
    }
  };

  const guardar = async () => {
    const c = conferido.current;
    if (!c || passo.passo !== 'resultado') return;
    const ids = passo.validacao.conexoes.filter((x) => x.ok).map((x) => x.itemId);
    despachar({ tipo: 'guardar' });
    try {
      if (config.modo === 'demo') {
        // Dado fictício e dado real nunca se misturam.
        const bloqueio = await lerConfig(db, 'bloqueio');
        await apagarTudo(db);
        await garantirCategorias(db);
        if (bloqueio) await gravarConfig(db, 'bloqueio', bloqueio);
      }
      await gravarConfig(db, 'modo', 'proprio');
      if (!adicionar) await sync.guardarCredenciais({ clientId: c.clientId, clientSecret: c.clientSecret });
      conferido.current = null;
      await avisar();
      setPasso({ passo: 'pronto', conexoes: ids.length });
      void sync.atualizar(ids);
    } catch (e) {
      despachar({ tipo: 'falhou', mensagem: mensagemDe(e) });
    }
  };

  const fechar = <Botao texto="Fechar" tipo="secundario" aoTocar={() => router.back()} />;

  return (
    <Tela titulo={adicionar ? 'Adicionar conexão' : 'Conectar bancos'} semNav direita={passo.passo === 'validando' || passo.passo === 'guardando' ? undefined : fechar}>
      {passo.passo === 'explicar' ? (
        <>
          <Cartao>
            <T v="forte">Como funciona</T>
            <T v="pequeno" style={{ lineHeight: 19 }}>
              O app lê seus dados direto da Pluggy, com as suas próprias credenciais do Pluggy Passport. Não existe servidor nosso no meio: a conversa é só entre este iPhone e api.pluggy.ai.
            </T>
          </Cartao>
          <Cartao style={{ gap: 14 }}>
            <Item n={1}>Entre no Pluggy Passport e conecte seus bancos na Carteira.</Item>
            <Item n={2}>Abra “Acesso via API”, escolha as conexões e toque em “Criar acesso”.</Item>
            <Item n={3}>Copie o Client ID e o Client Secret. O secret só aparece uma vez.</Item>
            <Item n={4}>Em “Conexões na API”, espere aparecer “Disponível na API” e copie o itemId embaixo de cada banco.</Item>
            <Item n={5}>Volte aqui e cole tudo de uma vez. O app separa cada dado sozinho.</Item>
            <Botao texto="Abrir o Passport" tipo="secundario" icone="seta-d" aoTocar={() => void Linking.openURL(PASSPORT)} />
          </Cartao>
          <Cartao>
            <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
              <Ladrilho icone="escudo" tinta={cor.pos} />
              <T v="pequeno" style={{ flex: 1, lineHeight: 19 }}>
                As credenciais ficam só no Keychain deste iPhone, atrás do Face ID. Não vão para backup, para outro aparelho nem para nenhum lugar além da Pluggy.
              </T>
            </View>
            {!cofre.persistente ? <T v="pequeno" style={{ color: cor.aviso }}>Versão de navegador, só para desenvolvimento: aqui as credenciais ficam na memória e somem ao recarregar.</T> : null}
          </Cartao>
          {semBiometria ? (
            <Cartao style={{ borderColor: cor.aviso }}>
              <T v="forte">Cadastre Face ID ou Touch ID primeiro</T>
              <T v="pequeno">Sem biometria o app não guarda credenciais. Cadastre nos Ajustes do iPhone e volte.</T>
            </Cartao>
          ) : (
            <Botao texto="Já tenho os dados" aoTocar={() => despachar({ tipo: 'comecar' })} />
          )}
        </>
      ) : null}

      {passo.passo === 'colar' ? (
        <>
          <Cartao>
            <T v="forte">{adicionar ? 'Cole o itemId da nova conexão' : 'Cole o que você copiou do Passport'}</T>
            <T v="pequeno" style={{ lineHeight: 19 }}>
              {adicionar ? 'Pode colar mais de um. O app usa as credenciais que já estão guardadas.' : 'Pode colar a tela inteira: o app encontra o Client ID, o Client Secret e os itemIds no meio do texto.'}
            </T>
            <Botao texto="Colar da área de transferência" icone="copiar" aoTocar={() => void colarDaArea()} />
            <Campo rotulo="Ou cole aqui" value={texto} onChangeText={setTexto} multiline autoCapitalize="none" spellCheck={false} style={{ minHeight: 110, textAlignVertical: 'top' }} />
            <Botao texto="Ler o texto" tipo="secundario" aoTocar={() => receber(texto)} desativado={!texto.trim()} />
          </Cartao>
          {passo.aviso ? (
            <Cartao style={{ borderColor: cor.aviso }}>
              <T v="forte">{passo.aviso.startsWith('Credenciais lidas') ? 'Falta só o itemId' : 'Faltou alguma coisa'}</T>
              <T v="pequeno" style={{ lineHeight: 19 }}>
                {passo.aviso}
              </T>
            </Cartao>
          ) : null}
        </>
      ) : null}

      {passo.passo === 'conferir' ? (
        <>
          <Cartao>
            <T v="forte">Confira o que o app encontrou</T>
            {adicionar ? null : (
              <>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <T v="pequeno">Client ID</T>
                  <T v="forte">{mascarar(passo.clientId)}</T>
                </View>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <T v="pequeno">Client Secret</T>
                  <T v="forte">{mascarar(passo.clientSecret)}</T>
                </View>
              </>
            )}
            {passo.itemIds.map((id, i) => (
              <View key={id} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <T v="pequeno">Conexão {i + 1} (itemId)</T>
                <T v="forte">{mascarar(id)}</T>
              </View>
            ))}
            {limpou ? <T v="pequeno">A área de transferência foi limpa.</T> : null}
          </Cartao>
          {passo.ordemPresumida ? (
            <Cartao style={{ borderColor: cor.aviso }}>
              <T v="pequeno" style={{ lineHeight: 19 }}>
                O texto não tinha os nomes dos campos, então o app presumiu a ordem: primeiro o Client ID, depois o Client Secret, depois as conexões. Se a validação recusar, toque em “Trocar ID e segredo”.
              </T>
              <Botao texto="Trocar ID e segredo" tipo="secundario" aoTocar={trocar} />
            </Cartao>
          ) : null}
          <Botao texto="Validar com a Pluggy" aoTocar={() => void validar()} />
          <Botao texto="Colar de novo" tipo="secundario" aoTocar={() => despachar({ tipo: 'voltar' })} />
        </>
      ) : null}

      {passo.passo === 'validando' ? (
        <Cartao>
          <Carregando texto={passo.etapa === 'credenciais' ? 'Conferindo as credenciais com a Pluggy…' : 'Conferindo as conexões: ' + passo.feitas + ' de ' + passo.total + '…'} />
        </Cartao>
      ) : null}

      {passo.passo === 'resultado' ? (
        <>
          {passo.validacao.conexoes.map((x) => (
            <Cartao key={x.itemId} style={x.ok ? undefined : { borderColor: cor.neg }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <T v="forte" style={{ flex: 1 }}>
                  {x.instituicao ?? 'Conexão ' + mascarar(x.itemId)}
                </T>
                <Etiqueta texto={x.ok ? (x.estado?.saude === 'em-dia' ? 'pronta' : (x.estado?.titulo ?? 'encontrada')) : 'não encontrada'} tom={!x.ok ? 'neg' : x.estado?.saude === 'em-dia' ? 'pos' : 'aviso'} />
              </View>
              {x.ok ? (
                <T v="pequeno">
                  {x.contas} {x.contas === 1 ? 'conta' : 'contas'} e {x.cartoes} {x.cartoes === 1 ? 'cartão' : 'cartões'}
                  {x.estado && x.estado.saude !== 'em-dia' ? '. ' + x.estado.texto : ''}
                </T>
              ) : (
                <T v="pequeno" style={{ lineHeight: 19 }}>
                  {x.problema?.titulo}. {x.problema?.texto}
                </T>
              )}
            </Cartao>
          ))}
          {config.modo === 'demo' && passo.validacao.validas > 0 ? (
            <Cartao style={{ borderColor: cor.aviso }}>
              <T v="pequeno">Ao continuar, os dados fictícios da demonstração são apagados e entram os seus.</T>
            </Cartao>
          ) : null}
          {passo.validacao.validas > 0 ? (
            <Botao texto={adicionar ? 'Importar' : 'Guardar e importar'} aoTocar={() => void guardar()} icone="escudo" />
          ) : (
            <Cartao style={{ borderColor: cor.aviso }}>
              <T v="forte">Nenhuma conexão pôde ser usada</T>
              <T v="pequeno">Confira os itemIds no Passport, em Acesso via API, Conexões na API, e cole de novo.</T>
            </Cartao>
          )}
          <Botao texto="Voltar e corrigir" tipo="secundario" aoTocar={() => despachar({ tipo: 'voltar' })} />
        </>
      ) : null}

      {passo.passo === 'guardando' ? (
        <Cartao>
          <Carregando texto="Guardando as credenciais no Keychain…" />
        </Cartao>
      ) : null}

      {passo.passo === 'erro' ? (
        <>
          <Cartao style={{ borderColor: cor.neg }}>
            <Ladrilho icone="alerta" tinta={cor.neg} />
            <T v="forte">{passo.mensagem.titulo}</T>
            <T v="pequeno" style={{ lineHeight: 19 }}>
              {passo.mensagem.texto}
            </T>
          </Cartao>
          <Botao texto="Tentar de novo" aoTocar={() => (conferido.current ? void validar() : despachar({ tipo: 'voltar' }))} icone="atualizar" />
          <Botao texto="Voltar e corrigir" tipo="secundario" aoTocar={() => despachar({ tipo: 'voltar' })} />
          {passo.mensagem.acao === 'novo-segredo' || passo.mensagem.acao === 'abrir-passport' || passo.mensagem.acao === 'conferir-conexao' ? <Botao texto="Abrir o Passport" tipo="secundario" icone="seta-d" aoTocar={() => void Linking.openURL(PASSPORT)} /> : null}
        </>
      ) : null}

      {passo.passo === 'pronto' ? (
        <>
          <Cartao>
            <Ladrilho icone="check" tinta={cor.pos} />
            <T v="forte">
              {passo.conexoes} {passo.conexoes === 1 ? 'conexão guardada' : 'conexões guardadas'}
            </T>
            <T v="pequeno" style={{ lineHeight: 19 }}>
              A importação do histórico começou. Pode fechar esta tela: se o app for fechado no meio, ela continua de onde parou na próxima abertura.
            </T>
            <FaixaEstado />
            {sync.estado.ultimo && !sync.estado.rodando && !sync.estado.erro ? <T v="pequeno">{sync.estado.ultimo.novas} movimentações importadas.</T> : null}
            {!sync.estado.rodando
              ? sync.estado.ultimo?.conexoes
                  .filter((x) => x.problema)
                  .map((x) => (
                    <T key={x.itemId} v="pequeno" style={{ color: cor.aviso }}>
                      {x.instituicao}: {x.problema!.titulo}. {x.problema!.texto}
                    </T>
                  ))
              : null}
          </Cartao>
          <Botao texto="Ver meus dados" aoTocar={() => router.replace('/')} />
        </>
      ) : null}
    </Tela>
  );
}
