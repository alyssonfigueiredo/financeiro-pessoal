import Constants from 'expo-constants';
import * as LocalAuthentication from 'expo-local-authentication';
import { useEffect, useState } from 'react';
import { Switch, View } from 'react-native';

import { contagens, listarConexoes } from '@/core/consultas';
import { dataCurta, diasEntre, horaDe } from '@/core/datas';
import { VERSAO_ESQUEMA } from '@/core/db/migracoes';
import { useConsulta, useDados } from '@/dados/Provedor';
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

export default function Ajustes() {
  const { config, definir, hoje, entrarNaDemonstracao, apagarTudoEVoltar } = useDados();
  const q = useConsulta(async (d) => ({ n: await contagens(d), conexoes: await listarConexoes(d) }), []);
  const [biometria, setBiometria] = useState<'verificando' | 'ok' | 'sem-aparelho' | 'sem-cadastro'>('verificando');
  const [aviso, setAviso] = useState<string | null>(null);
  const [confirmando, setConfirmando] = useState(false);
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

  const apagar = async () => {
    setOcupado(true);
    setAviso(null);
    try {
      await apagarTudoEVoltar();
    } catch (e) {
      setAviso('Não foi possível apagar: ' + (e instanceof Error ? e.message : String(e)));
      setOcupado(false);
    }
  };

  return (
    <Tela titulo="Ajustes">
      <FaixaEstado />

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

      <Secao titulo="Cartões">
        <Cartao>
          <Chave
            titulo="Ocultar parcelas futuras estimadas"
            texto="Tira da tela Cartões o total das parcelas a vencer. A escolha é mantida nas atualizações do app."
            valor={config.ocultar_parcelas_futuras === '1'}
            aoMudar={(v) => void definir('ocultar_parcelas_futuras', v ? '1' : null)}
          />
        </Cartao>
      </Secao>

      <Secao titulo="Bancos conectados">
        <Leitura q={q}>
          {({ conexoes }) =>
            conexoes.length === 0 ? (
              <Cartao>
                <T v="forte">Nenhum banco conectado</T>
                <T v="pequeno">A conexão pelo Pluggy Passport, com as suas próprias credenciais, chega na próxima versão de teste.</T>
              </Cartao>
            ) : (
              <Cartao>
                {conexoes.map((x) => {
                  const dias = x.consentimento_expira_em ? diasEntre(hoje, x.consentimento_expira_em.slice(0, 10)) : null;
                  return (
                    <View key={x.id} style={{ gap: 4, paddingVertical: 4 }}>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <T v="forte" style={{ flex: 1 }}>
                          {x.instituicao}
                        </T>
                        {demo ? <Etiqueta texto="fictício" tom="aviso" /> : <Etiqueta texto={x.erro_codigo ? 'precisa de ação' : 'em dia'} tom={x.erro_codigo ? 'neg' : 'pos'} />}
                      </View>
                      <T v="pequeno">
                        {x.qtdContas} {x.qtdContas === 1 ? 'conta' : 'contas'}
                        {x.fonte_atualizada_em ? ' · fonte atualizada em ' + dataCurta(x.fonte_atualizada_em.slice(0, 10)) + ' às ' + horaDe(x.fonte_atualizada_em) : ''}
                      </T>
                      {dias !== null ? (
                        <T v="pequeno" style={dias <= 30 ? { color: cor.aviso } : undefined}>
                          Autorização do banco vale até {dataCurta(x.consentimento_expira_em!.slice(0, 10))} ({dias} dias)
                        </T>
                      ) : null}
                    </View>
                  );
                })}
              </Cartao>
            )
          }
        </Leitura>
      </Secao>

      <Secao titulo="Seus dados">
        <Cartao>
          <Leitura q={q}>
            {({ n }) => (
              <T v="pequeno">
                Neste aparelho: {n.movimentacoes} movimentações, {n.contas} contas, {n.conexoes} conexões{demo ? ', todas fictícias' : ''}. Nada disso sai do aparelho.
              </T>
            )}
          </Leitura>
          {demo ? (
            <T v="pequeno">Você está no modo demonstração. Sair dele apaga os dados fictícios e volta para a tela de boas-vindas.</T>
          ) : (
            <Botao texto="Ver com dados de demonstração" tipo="secundario" icone="olho" aoTocar={() => void entrarNaDemonstracao()} desativado={(q.dados?.n.movimentacoes ?? 0) > 0} />
          )}
          {!demo && (q.dados?.n.movimentacoes ?? 0) > 0 ? <T v="pequeno">A demonstração só entra com o app vazio, para nunca sobrescrever dado seu.</T> : null}
          {confirmando ? (
            <View style={{ gap: 10 }}>
              <T v="forte" style={{ color: cor.neg }}>
                {demo ? 'Sair da demonstração e apagar os dados fictícios?' : 'Apagar todas as movimentações, contas, regras e preferências deste aparelho? Não dá para desfazer.'}
              </T>
              <Botao texto={demo ? 'Sim, sair da demonstração' : 'Sim, apagar tudo'} tipo="perigo" icone="lixo" aoTocar={() => void apagar()} ocupado={ocupado} />
              <Botao texto="Cancelar" tipo="secundario" aoTocar={() => setConfirmando(false)} desativado={ocupado} />
            </View>
          ) : (
            <Botao texto={demo ? 'Sair da demonstração' : 'Apagar tudo'} tipo="perigo" icone="lixo" aoTocar={() => setConfirmando(true)} />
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
        </Cartao>
      </Secao>
    </Tela>
  );
}
