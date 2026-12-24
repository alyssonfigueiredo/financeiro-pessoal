import { Stack, router } from 'expo-router';
import * as LocalAuthentication from 'expo-local-authentication';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState, type PropsWithChildren } from 'react';
import { AppState, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { ErroBancoMaisNovo } from '@/core/db/migracoes';
import { ProvedorDeDados, useDados, useEstadoDoBanco } from '@/dados/Provedor';
import { ProvedorSync } from '@/dados/Sincronizacao';
import * as cofre from '@/seguranca/cofre';
import { sessao } from '@/seguranca/sessao';
import { cor } from '@/tema/cores';
import { Botao, Carregando, Ladrilho, T } from '@/ui/base';

SplashScreen.preventAutoHideAsync();

export default function Raiz() {
  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <ProvedorDeDados>
        <Portao />
      </ProvedorDeDados>
    </SafeAreaProvider>
  );
}

function Centro({ children }: PropsWithChildren) {
  return <View style={{ flex: 1, backgroundColor: cor.fundo, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 14 }}>{children}</View>;
}

/** Decide o que aparece: abrindo, erro do banco, boas-vindas, trava ou o app. */
function Portao() {
  const { estado, tentarDeNovo } = useEstadoDoBanco();
  useEffect(() => {
    if (estado.fase !== 'abrindo') void SplashScreen.hideAsync();
  }, [estado.fase]);

  if (estado.fase === 'abrindo') {
    return (
      <Centro>
        <Carregando texto="Abrindo seus dados…" />
      </Centro>
    );
  }
  if (estado.fase === 'erro') {
    const maisNovo = estado.erro instanceof ErroBancoMaisNovo;
    return (
      <Centro>
        <Ladrilho icone="alerta" tinta={cor.neg} tamanho={56} />
        <T v="subtitulo" style={{ textAlign: 'center' }}>
          {maisNovo ? 'Atualize o app' : 'Não foi possível abrir seus dados'}
        </T>
        <T v="pequeno" style={{ textAlign: 'center', lineHeight: 19 }}>
          {estado.erro.message}
        </T>
        {maisNovo ? null : <T v="pequeno" style={{ textAlign: 'center' }}>Nada foi apagado. Tente de novo; se continuar, atualize o app.</T>}
        <Botao texto="Tentar de novo" aoTocar={tentarDeNovo} icone="atualizar" tipo="secundario" />
      </Centro>
    );
  }
  return <ComDados />;
}

function ComDados() {
  const { config } = useDados();
  if (!config.modo) return <BoasVindas />;
  return (
    <Trava>
      <ProvedorSync>
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: cor.fundo } }}>
          <Stack.Screen name="(abas)" />
          <Stack.Screen name="composicao" options={{ presentation: 'modal' }} />
          <Stack.Screen name="movimentacao/[id]" options={{ presentation: 'modal' }} />
          <Stack.Screen name="conectar" options={{ presentation: 'modal' }} />
          <Stack.Screen name="copia" options={{ presentation: 'modal' }} />
          <Stack.Screen name="orcamentos" options={{ presentation: 'modal' }} />
          <Stack.Screen name="meta" options={{ presentation: 'modal' }} />
          <Stack.Screen name="privacidade" options={{ presentation: 'modal' }} />
          <Stack.Screen name="regras" options={{ presentation: 'modal' }} />
          <Stack.Screen name="contas" options={{ presentation: 'modal' }} />
          <Stack.Screen name="perfil" options={{ presentation: 'modal' }} />
          <Stack.Screen name="lancar" options={{ presentation: 'modal' }} />
          <Stack.Screen name="divisoes" options={{ presentation: 'modal' }} />
          <Stack.Screen name="viagem" options={{ presentation: 'modal' }} />
          <Stack.Screen name="gastos" options={{ presentation: 'modal' }} />
          <Stack.Screen name="contas-a-pagar" options={{ presentation: 'modal' }} />
          <Stack.Screen name="calendario" options={{ presentation: 'modal' }} />
          <Stack.Screen name="relatorio" options={{ presentation: 'modal' }} />
          <Stack.Screen name="simulador" options={{ presentation: 'modal' }} />
          <Stack.Screen name="tour" options={{ presentation: 'modal' }} />
          <Stack.Screen name="categorias" options={{ presentation: 'modal' }} />
        </Stack>
      </ProvedorSync>
    </Trava>
  );
}

function BoasVindas() {
  const { entrarNaDemonstracao, comecarVazio } = useDados();
  const [ocupado, setOcupado] = useState<'demo' | 'vazio' | 'conectar' | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const fazer = (qual: 'demo' | 'vazio' | 'conectar', acao: () => Promise<void>) => async () => {
    setOcupado(qual);
    setErro(null);
    try {
      await acao();
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
      setOcupado(null);
    }
  };
  return (
    <Centro>
      <Ladrilho icone="carteira" tinta={cor.destaque} tamanho={72} />
      <T v="titulo" style={{ textAlign: 'center' }}>
        Financeiro Pessoal
      </T>
      <T v="corpo" style={{ textAlign: 'center', color: cor.tinta2, lineHeight: 22 }}>
        Suas finanças ficam neste aparelho. Não há conta para criar, nem servidor nosso: ninguém além de você vê seus dados.
      </T>
      <View style={{ alignSelf: 'stretch', gap: 10, marginTop: 8 }}>
        <Botao texto="Conhecer com dados de demonstração" aoTocar={fazer('demo', entrarNaDemonstracao)} ocupado={ocupado === 'demo'} desativado={ocupado !== null && ocupado !== 'demo'} icone="olho" />
        <Botao texto="Conectar meus bancos" aoTocar={fazer('conectar', async () => { await comecarVazio(); router.push('/conectar'); })} ocupado={ocupado === 'conectar'} desativado={ocupado !== null && ocupado !== 'conectar'} tipo="secundario" icone="banco" />
        <Botao texto="Começar vazio e conectar depois" aoTocar={fazer('vazio', comecarVazio)} ocupado={ocupado === 'vazio'} desativado={ocupado !== null && ocupado !== 'vazio'} tipo="secundario" />
      </View>
      {erro ? (
        <T v="pequeno" style={{ color: cor.neg, textAlign: 'center' }}>
          Não deu certo: {erro}. Toque de novo para tentar.
        </T>
      ) : null}
      <T v="pequeno" style={{ textAlign: 'center' }}>
        Os dados de demonstração são fictícios e podem ser apagados a qualquer momento em Ajustes.
      </T>
    </Centro>
  );
}

/** Face ID ao abrir e ao voltar do segundo plano, quando ligado em Ajustes. */
function Trava({ children }: PropsWithChildren) {
  const { config } = useDados();
  const ligada = config.bloqueio === '1';
  const temCredenciais = config.tem_credenciais === '1';
  const [aberta, setAberta] = useState(false);
  const [mensagem, setMensagem] = useState<string | null>(null);
  const pedindo = useRef(false);

  const pedir = useCallback(async () => {
    if (pedindo.current) return;
    pedindo.current = true;
    try {
      // Com banco conectado, um Face ID só: ler as credenciais do Keychain já prova que é você.
      if (temCredenciais && cofre.persistente) {
        const c = await cofre.ler().catch(() => null);
        if (c) {
          sessao.lembrarCredenciais(c);
          setMensagem(null);
          setAberta(true);
          return;
        }
      }
      const r = await LocalAuthentication.authenticateAsync({ promptMessage: 'Abrir o Financeiro Pessoal' });
      if (r.success) {
        setMensagem(null);
        setAberta(true);
      }
      else setMensagem('Não foi possível confirmar que é você. Toque em Desbloquear para tentar de novo.');
    } catch {
      setMensagem('O aparelho não conseguiu pedir a biometria agora. Toque em Desbloquear para tentar de novo.');
    } finally {
      pedindo.current = false;
    }
  }, [temCredenciais]);

  useEffect(() => {
    // Pedir a biometria é falar com o sistema; o estado só muda depois da resposta.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (ligada && !aberta) void pedir();
  }, [ligada, aberta, pedir]);

  useEffect(() => {
    if (!ligada) return;
    const s = AppState.addEventListener('change', (st) => {
      if (st === 'background') setAberta(false);
    });
    return () => s.remove();
  }, [ligada]);

  if (!ligada || aberta) return <>{children}</>;
  return (
    <Centro>
      <Ladrilho icone="escudo" tinta={cor.destaque} tamanho={64} />
      <T v="subtitulo">App bloqueado</T>
      <T v="pequeno" style={{ textAlign: 'center' }}>
        {mensagem ?? 'Confirmando que é você…'}
      </T>
      <Botao texto="Desbloquear" aoTocar={pedir} icone="escudo" />
    </Centro>
  );
}
