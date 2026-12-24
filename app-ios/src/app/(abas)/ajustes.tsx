import Constants from 'expo-constants';
import * as LocalAuthentication from 'expo-local-authentication';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Switch, View } from 'react-native';

import { cancelarAvisos, pedirPermissao, reagendarAvisos } from '@/avisos/agendar';
import { reclassificar } from '@/core/classificacao/aplicar';
import { contagens, listarConexoes } from '@/core/consultas';
import { dataCurta, diasEntre, horaDe } from '@/core/datas';
import { VERSAO_ESQUEMA } from '@/core/db/migracoes';
import { estadoDaConexao } from '@/core/pluggy/mensagens';
import { removerConexao } from '@/core/sync/sincronizar';
import { useConsulta, useDados } from '@/dados/Provedor';
import { useSync } from '@/dados/Sincronizacao';
import { cor } from '@/tema/cores';
import { Botao, Cartao, Etiqueta, Leitura, Secao, T, Tela } from '@/ui/base';
import { FaixaEstado } from '@/ui/pecas';

function Chave({ titulo, texto, valor, aoMudar, desativada }: { titulo: string; texto: string; valor: boolean; aoMudar: (v: boolean) => void; desativada?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, opacity: desativada ? 0.5 : 1 }}>
      <View style={{ flex: 1, gap: 2 }}>
        <T v="forte">{titulo}</T>
        <T v="pequeno">{texto}</T>
      </View>
      <Switch value={valor} onValueChange={aoMudar} disabled={desativada} accessibilityLabel={titulo} trackColor={{ true: cor.destaque, false: cor.s3 }} thumbColor="#fff" />
    </View>
  );
}

function Confirmar({ pergunta, sim, acao, ocupado, aoConfirmar, aoCancelar }: { pergunta: string; sim: string; acao: () => Promise<void>; ocupado: boolean; aoConfirmar: (acao: () => Promise<void>) => void; aoCancelar: () => void }) {
  return (
    <View style={{ gap: 10 }}>
      <T v="forte" style={{ color: cor.neg }}>
        {pergunta}
      </T>
      <Botao texto={sim} tipo="perigo" icone="lixo" aoTocar={() => aoConfirmar(acao)} ocupado={ocupado} />
      <Botao texto="Cancelar" tipo="secundario" aoTocar={aoCancelar} desativado={ocupado} />
    </View>
  );
}

const TOM = { 'em-dia': 'pos', atualizando: 'aviso', parcial: 'aviso', 'precisa-acao': 'neg', falhou: 'neg' } as const;

export default function Ajustes() {
  const { db, config, definir, hoje, avisar, entrarNaDemonstracao, apagarTudoEVoltar } = useDados();
  const sync = useSync();
  const q = useConsulta(async (d) => ({ n: await contagens(d), conexoes: await listarConexoes(d) }), []);
  const [biometria, setBiometria] = useState<'verificando' | 'ok' | 'sem-aparelho' | 'sem-cadastro'>('verificando');
  const [aviso, setAviso] = useState<string | null>(null);
  const [confirmando, setConfirmando] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const demo = config.modo === 'demo';

  useEffect(() => {
    (async () => {
      try {
        if (!(await LocalAuthentication.hasHardwareAsync())) return setBiometria('sem-aparelho');
        setBiometria((await LocalAuthentication.isEnrolledAsync()) ? 'ok' : 'sem-cadastro');
      } catch {
        setBiometria('sem-aparelho');
      }
    })();
  }, []);

  const mudarTrava = async (ligar: boolean) => {
    setAviso(null);
    // Ligar ou desligar pede a biometria: quem pegar o aparelho aberto não muda a trava.
    const r = await LocalAuthentication.authenticateAsync({ promptMessage: ligar ? 'Ligar a trava do app' : 'Desligar a trava do app' }).catch(() => ({ success: false as const }));
    if (!r.success) return setAviso('A trava não mudou: não foi possível confirmar que é você.');
    await definir('bloqueio', ligar ? '1' : null);
  };

  const mudarAvisos = async (ligar: boolean) => {
    setAviso(null);
    if (!ligar) {
      await cancelarAvisos();
      return definir('avisos', null);
    }
    if (!(await pedirPermissao())) return setAviso('O iPhone não permitiu notificações para este app. Libere em Ajustes do iPhone, Notificações.');
    await definir('avisos', '1');
    const n = await reagendarAvisos(db);
    setAviso(n ? n + (n === 1 ? ' aviso agendado.' : ' avisos agendados.') : 'Avisos ligados. Nada para agendar agora.');
  };

  const mudarParcelas = async (ligar: boolean) => {
    await definir('parcelas_no_mes', ligar ? '1' : null);
    const r = await reclassificar(db);
    await avisar();
    setAviso(r.mudaram ? r.mudaram + ' movimentações foram reclassificadas.' : null);
  };

  const executar = async (acao: () => Promise<void>, falha: string) => {
    setOcupado(true);
    setAviso(null);
    try {
      await acao();
      setConfirmando(null);
    } catch (e) {
      setAviso(falha + ': ' + (e instanceof Error ? e.message : String(e)));
    } finally {
      setOcupado(false);
    }
  };

  const pedido = { ocupado, aoConfirmar: (acao: () => Promise<void>) => void executar(acao, 'Não foi possível concluir'), aoCancelar: () => setConfirmando(null) };

  return (
    <Tela titulo="Ajustes">
      <FaixaEstado />

      <Secao titulo="Bancos conectados">
        <Leitura q={q}>
          {({ conexoes }) => (
            <>
              {conexoes.length === 0 ? (
                <Cartao>
                  <T v="forte">Nenhum banco conectado</T>
                  <T v="pequeno">Conecte pelo Pluggy Passport, com as suas próprias credenciais. O app fala só com a Pluggy, direto deste iPhone.</T>
                </Cartao>
              ) : (
                conexoes.map((x) => {
                  const dias = x.consentimento_expira_em ? diasEntre(hoje, x.consentimento_expira_em.slice(0, 10)) : null;
                  const estado = x.estado ? estadoDaConexao({ status: x.estado, executionStatus: x.estado_execucao }) : null;
                  return (
                    <Cartao key={x.id}>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <T v="forte" style={{ flex: 1 }}>
                          {x.instituicao}
                        </T>
                        {demo ? <Etiqueta texto="fictício" tom="aviso" /> : estado ? <Etiqueta texto={estado.titulo} tom={TOM[estado.saude]} /> : null}
                      </View>
                      {!demo && estado && estado.saude !== 'em-dia' ? <T v="pequeno">{estado.texto}</T> : null}
                      <T v="pequeno">
                        {x.qtdContas} {x.qtdContas === 1 ? 'conta' : 'contas'}
                        {x.ultima_sync_em ? ' · lida pelo app em ' + dataCurta(x.ultima_sync_em.slice(0, 10)) + ' às ' + horaDe(x.ultima_sync_em) : ''}
                      </T>
                      {x.fonte_atualizada_em ? <T v="pequeno">Banco consultado pela Pluggy em {dataCurta(x.fonte_atualizada_em.slice(0, 10))} às {horaDe(x.fonte_atualizada_em)}</T> : null}
                      {x.falhas_seguidas > 0 ? (
                        <T v="pequeno" style={{ color: cor.aviso }}>
                          {x.falhas_seguidas} {x.falhas_seguidas === 1 ? 'tentativa falhou' : 'tentativas seguidas falharam'}
                          {x.proxima_tentativa_em ? '. Próxima tentativa automática depois das ' + horaDe(x.proxima_tentativa_em) : ''}
                        </T>
                      ) : null}
                      {dias !== null ? (
                        <T v="pequeno" style={dias <= 30 ? { color: cor.aviso } : undefined}>
                          {dias >= 0 ? 'Autorização vale até ' + dataCurta(x.consentimento_expira_em!.slice(0, 10)) + ' (' + dias + ' dias)' : 'Autorização venceu em ' + dataCurta(x.consentimento_expira_em!.slice(0, 10))}
                        </T>
                      ) : null}
                      {demo ? null : confirmando === 'remover-' + x.id ? (
                        <Confirmar {...pedido} pergunta={'Remover ' + x.instituicao + ' e apagar as contas e movimentações que vieram dela?'} sim="Sim, remover" acao={async () => { await removerConexao(db, x.id); await avisar(); }} />
                      ) : (
                        <Botao texto="Remover esta conexão" tipo="secundario" aoTocar={() => setConfirmando('remover-' + x.id)} />
                      )}
                    </Cartao>
                  );
                })
              )}
              {demo ? (
                <Cartao>
                  <T v="pequeno">No modo demonstração os bancos são fictícios. Para usar os seus, conecte pelo Passport: os dados fictícios são apagados antes.</T>
                  <Botao texto="Conectar meus bancos" icone="banco" aoTocar={() => router.push('/conectar')} />
                </Cartao>
              ) : sync.conectado ? (
                <Cartao>
                  <Botao texto={sync.estado.rodando ? 'Atualizando…' : 'Atualizar agora'} icone="atualizar" aoTocar={() => void sync.atualizar()} ocupado={sync.estado.rodando} />
                  <Botao texto="Adicionar conexão" tipo="secundario" icone="mais" aoTocar={() => router.push({ pathname: '/conectar', params: { modo: 'adicionar' } })} />
                  <Botao texto="Trocar credenciais" tipo="secundario" aoTocar={() => router.push('/conectar')} />
                  {confirmando === 'desconectar' ? (
                    <Confirmar {...pedido} pergunta="Apagar as credenciais do Keychain? Os dados já importados ficam, mas o app para de atualizar." sim="Sim, apagar credenciais" acao={sync.esquecerCredenciais} />
                  ) : (
                    <Botao texto="Apagar credenciais" tipo="secundario" aoTocar={() => setConfirmando('desconectar')} />
                  )}
                  <T v="pequeno">O app atualiza ao abrir, ao voltar para ele e quando você puxa a tela para baixo. Não há atualização em segundo plano: a chave só é liberada com você, por biometria.</T>
                </Cartao>
              ) : (
                <Botao texto="Conectar bancos" icone="banco" aoTocar={() => router.push('/conectar')} />
              )}
            </>
          )}
        </Leitura>
      </Secao>

      <Secao titulo="Segurança">
        <Cartao>
          <Chave
            titulo="Pedir Face ID para abrir"
            texto={
              biometria === 'ok'
                ? 'O app pede sua biometria ao abrir e ao voltar do segundo plano.'
                : biometria === 'sem-cadastro'
                  ? 'Cadastre Face ID ou Touch ID nos Ajustes do iPhone para usar a trava.'
                  : biometria === 'sem-aparelho'
                    ? 'Este aparelho não tem biometria disponível.'
                    : 'Verificando a biometria do aparelho…'
            }
            valor={config.bloqueio === '1'}
            aoMudar={(v) => void mudarTrava(v)}
            desativada={biometria !== 'ok'}
          />
          <Chave titulo="Ocultar valores" texto="Troca todos os valores por pontos, em todas as telas." valor={config.ocultar_valores === '1'} aoMudar={(v) => void definir('ocultar_valores', v ? '1' : null)} />
        </Cartao>
      </Secao>

      <Secao titulo="Do seu jeito">
        <Cartao>
          <T v="pequeno">Você escolhe quais contas e cartões são seus, cria categorias e ensina regras. Tudo fica só neste aparelho.</T>
          <Botao texto="Contas e cartões" tipo="secundario" icone="banco" aoTocar={() => router.push('/contas')} />
          <Botao texto="Minhas regras" tipo="secundario" icone="filtro" aoTocar={() => router.push('/regras')} desativado={demo} />
          <Botao texto="Minhas categorias" tipo="secundario" icone="etiqueta" aoTocar={() => router.push('/categorias')} desativado={demo} />
          <Botao texto="Importar perfil" tipo="secundario" icone="nuvem" aoTocar={() => router.push('/perfil')} desativado={demo} />
          <Botao texto="Como usar o app" tipo="secundario" icone="olho" aoTocar={() => router.push('/tour')} />
          {demo ? <T v="pequeno">Regras, categorias e perfil ficam disponíveis com os seus dados, fora da demonstração.</T> : null}
        </Cartao>
      </Secao>

      <Secao titulo="Cartões e parcelas">
        <Cartao>
          <Chave
            titulo="Contar cada parcela no mês da fatura"
            texto="Desligado, a compra parcelada conta inteira no mês da compra e as parcelas seguintes não contam de novo."
            valor={config.parcelas_no_mes === '1'}
            aoMudar={(v) => void mudarParcelas(v)}
            desativada={demo}
          />
          <Chave
            titulo="Ocultar parcelas futuras estimadas"
            texto="Tira da tela Cartões o total das parcelas a vencer. A escolha é mantida nas atualizações do app."
            valor={config.ocultar_parcelas_futuras === '1'}
            aoMudar={(v) => void definir('ocultar_parcelas_futuras', v ? '1' : null)}
          />
        </Cartao>
      </Secao>

      <Secao titulo="Avisos">
        <Cartao>
          <Chave
            titulo="Avisar de fatura e de autorização vencendo"
            texto="Notificação local, 3 dias antes da fatura e 7 dias antes de a autorização do banco vencer. Sem valores no texto e sem servidor de notificação."
            valor={config.avisos === '1'}
            aoMudar={(v) => void mudarAvisos(v)}
            desativada={demo}
          />
        </Cartao>
      </Secao>

      <Secao titulo="Seus dados">
        <Cartao>
          <Leitura q={q}>
            {({ n }) => (
              <T v="pequeno">
                Neste aparelho: {n.movimentacoes} movimentações, {n.contas} contas, {n.conexoes} conexões{demo ? ', todas fictícias' : ''}. Nada disso sai do aparelho, a não ser que você exporte.
              </T>
            )}
          </Leitura>
          <Botao texto="Exportar, cópia de segurança e restauração" tipo="secundario" icone="baixar" aoTocar={() => router.push('/copia')} />
          {demo ? (
            <T v="pequeno">Você está no modo demonstração. Sair dele apaga os dados fictícios e volta para a tela de boas-vindas.</T>
          ) : (
            <Botao texto="Ver com dados de demonstração" tipo="secundario" icone="olho" aoTocar={() => void entrarNaDemonstracao()} desativado={(q.dados?.n.movimentacoes ?? 0) > 0 || sync.conectado} />
          )}
          {!demo && ((q.dados?.n.movimentacoes ?? 0) > 0 || sync.conectado) ? <T v="pequeno">A demonstração só entra com o app vazio, para nunca sobrescrever dado seu.</T> : null}
          {confirmando === 'apagar' ? (
            <Confirmar
              {...pedido}
              pergunta={demo ? 'Sair da demonstração e apagar os dados fictícios?' : 'Apagar todas as movimentações, contas, regras, preferências e as credenciais guardadas neste aparelho? Não dá para desfazer.'}
              sim={demo ? 'Sim, sair da demonstração' : 'Sim, apagar tudo'}
              acao={async () => {
                await cancelarAvisos().catch(() => undefined);
                await sync.esquecerCredenciais();
                await apagarTudoEVoltar();
              }}
            />
          ) : (
            <Botao texto={demo ? 'Sair da demonstração' : 'Apagar tudo'} tipo="perigo" icone="lixo" aoTocar={() => setConfirmando('apagar')} />
          )}
        </Cartao>
      </Secao>

      {aviso ? (
        <Cartao style={{ borderColor: cor.aviso }}>
          <T v="forte">{aviso}</T>
        </Cartao>
      ) : null}

      <Secao titulo="Sobre">
        <Cartao>
          <T v="pequeno">Financeiro Pessoal {Constants.expoConfig?.version ?? ''} · esquema de dados {VERSAO_ESQUEMA}</T>
          <T v="pequeno">Gratuito e de código aberto. Sem conta, sem servidor nosso, sem anúncio e sem coleta de dados.</T>
          <Botao texto="Privacidade" tipo="secundario" icone="escudo" aoTocar={() => router.push('/privacidade')} />
        </Cartao>
      </Secao>
    </Tela>
  );
}
