import type { PropsWithChildren, ReactNode } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View, type StyleProp, type TextInputProps, type TextStyle, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { dinheiro, partesDinheiro } from '@/core/dinheiro';
import { useDados } from '@/dados/Provedor';
import { useSyncOpcional } from '@/dados/Sincronizacao';
import { ALTURA_NAV, cor, espaco, raio } from '@/tema/cores';
import { Icone } from './Icone';

/* ---------- texto ---------- */

type Variante = 'titulo' | 'subtitulo' | 'corpo' | 'forte' | 'pequeno' | 'rotulo';
const variantes: Record<Variante, TextStyle> = {
  titulo: { fontSize: 26, fontWeight: '700', letterSpacing: -0.5, color: cor.tinta },
  subtitulo: { fontSize: 18, fontWeight: '700', color: cor.tinta },
  corpo: { fontSize: 15, color: cor.tinta },
  forte: { fontSize: 15, fontWeight: '600', color: cor.tinta },
  pequeno: { fontSize: 13, color: cor.tinta2 },
  rotulo: { fontSize: 12, fontWeight: '600', letterSpacing: 0.8, textTransform: 'uppercase', color: cor.tinta2 },
};

export function T({ v = 'corpo', style, children, ...resto }: PropsWithChildren<{ v?: Variante; style?: StyleProp<TextStyle>; numberOfLines?: number; accessibilityRole?: 'header' }>) {
  return (
    <Text style={[variantes[v], style]} {...resto}>
      {children}
    </Text>
  );
}

/* ---------- dinheiro ---------- */

const OCULTO = 'R$ ••••';

export function useOculto(): boolean {
  return useDados().config.ocultar_valores === '1';
}

/** Valor em linha. Respeita o olho fechado. */
export function Valor({ c, style, sinal, cores }: { c: number; style?: StyleProp<TextStyle>; sinal?: boolean; cores?: boolean }) {
  const oculto = useOculto();
  const texto = oculto ? OCULTO : (sinal && c > 0 ? '+' : '') + dinheiro(c);
  const tinta = cores ? (c > 0 ? cor.pos : c < 0 ? cor.tinta : cor.tinta2) : undefined;
  return (
    <Text style={[variantes.forte, { fontVariant: ['tabular-nums'] }, tinta ? { color: tinta } : null, style]} accessibilityLabel={oculto ? 'valor oculto' : undefined}>
      {texto}
    </Text>
  );
}

/** Número grande com os centavos menores, como no hero da versão genérica. */
export function ValorGrande({ c, tamanho = 42, tinta = cor.tinta }: { c: number; tamanho?: number; tinta?: string }) {
  const oculto = useOculto();
  const p = partesDinheiro(c);
  return (
    <Text
      style={{ fontSize: tamanho, lineHeight: tamanho * 1.1, fontWeight: '800', letterSpacing: -1.2, color: tinta, fontVariant: ['tabular-nums'] }}
      numberOfLines={1}
      adjustsFontSizeToFit
      accessibilityLabel={oculto ? 'valor oculto' : dinheiro(c)}>
      {oculto ? OCULTO : p.sinal + p.inteiro}
      {oculto ? null : <Text style={{ fontSize: tamanho * 0.52, fontWeight: '700', opacity: 0.7 }}>{p.fracao}</Text>}
    </Text>
  );
}

/* ---------- estrutura ---------- */

export function Tela({ children, titulo, direita, semNav }: PropsWithChildren<{ titulo?: string; direita?: ReactNode; semNav?: boolean }>) {
  const margens = useSafeAreaInsets();
  const sync = useSyncOpcional();
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: cor.fundo }}
      // Puxar a tela para baixo atualiza com os bancos.
      refreshControl={sync?.conectado && !semNav ? <RefreshControl refreshing={sync.estado.rodando} onRefresh={() => void sync.atualizar()} tintColor={cor.destaque} /> : undefined}
      contentContainerStyle={{ paddingTop: margens.top + 12, paddingHorizontal: espaco.borda, paddingBottom: margens.bottom + (semNav ? 24 : ALTURA_NAV + 16), gap: espaco.entre }}
      keyboardShouldPersistTaps="handled">
      {titulo ? (
        <View style={e.cabecalho}>
          <T v="titulo" accessibilityRole="header">
            {titulo}
          </T>
          {direita}
        </View>
      ) : null}
      {children}
    </ScrollView>
  );
}

export function Cartao({ children, style, aoTocar, rotulo }: PropsWithChildren<{ style?: StyleProp<ViewStyle>; aoTocar?: () => void; rotulo?: string }>) {
  if (!aoTocar) return <View style={[e.cartao, style]}>{children}</View>;
  return (
    <Pressable onPress={aoTocar} accessibilityRole="button" accessibilityLabel={rotulo} style={({ pressed }) => [e.cartao, style, pressed && { opacity: 0.75 }]}>
      {children}
    </Pressable>
  );
}

export function Secao({ titulo, acao, aoTocar, children }: PropsWithChildren<{ titulo: string; acao?: string; aoTocar?: () => void }>) {
  return (
    <View style={{ gap: 8 }}>
      <View style={e.cabecalho}>
        <T v="subtitulo" accessibilityRole="header">
          {titulo}
        </T>
        {acao && aoTocar ? (
          <Pressable onPress={aoTocar} hitSlop={10} accessibilityRole="button">
            <T v="pequeno" style={{ color: cor.destaque, fontWeight: '600' }}>
              {acao}
            </T>
          </Pressable>
        ) : null}
      </View>
      {children}
    </View>
  );
}

export function Botao({ texto, aoTocar, tipo = 'primario', icone, desativado, ocupado }: { texto: string; aoTocar: () => void; tipo?: 'primario' | 'secundario' | 'perigo'; icone?: string; desativado?: boolean; ocupado?: boolean }) {
  const fundo = tipo === 'primario' ? cor.destaque : tipo === 'perigo' ? cor.negSuave : cor.s2;
  const tinta = tipo === 'primario' ? cor.destaqueTinta : tipo === 'perigo' ? cor.neg : cor.tinta;
  return (
    <Pressable
      onPress={aoTocar}
      disabled={desativado || ocupado}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!desativado, busy: !!ocupado }}
      style={({ pressed }) => [e.botao, { backgroundColor: fundo, opacity: desativado ? 0.45 : pressed ? 0.8 : 1 }]}>
      {ocupado ? <ActivityIndicator color={tinta} /> : icone ? <Icone nome={icone} tinta={tinta} tamanho={20} /> : null}
      <Text style={{ color: tinta, fontSize: 16, fontWeight: '700' }}>{texto}</Text>
    </Pressable>
  );
}

export function Ladrilho({ icone, tinta, tamanho = 40 }: { icone: string; tinta: string; tamanho?: number }) {
  return (
    <View style={{ width: tamanho, height: tamanho, borderRadius: tamanho * 0.32, backgroundColor: tinta + '26', alignItems: 'center', justifyContent: 'center' }}>
      <Icone nome={icone} tinta={tinta} tamanho={tamanho * 0.52} />
    </View>
  );
}

export function Barra({ parte, total, tinta = cor.destaque }: { parte: number; total: number; tinta?: string }) {
  const fracao = total > 0 ? Math.min(1, Math.max(0, parte / total)) : 0;
  const passou = total > 0 && parte > total;
  return (
    <View style={{ height: 8, borderRadius: 4, backgroundColor: cor.s3, overflow: 'hidden' }} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(fracao * 100) }}>
      <View style={{ width: `${fracao * 100}%`, height: '100%', borderRadius: 4, backgroundColor: passou ? cor.aviso : tinta }} />
    </View>
  );
}

export function Etiqueta({ texto, tom = 'neutro' }: { texto: string; tom?: 'neutro' | 'pos' | 'neg' | 'aviso' | 'destaque' }) {
  const mapa = { neutro: [cor.s3, cor.tinta2], pos: [cor.posSuave, cor.pos], neg: [cor.negSuave, cor.neg], aviso: [cor.avisoSuave, cor.aviso], destaque: [cor.destaqueSuave, cor.destaque] } as const;
  return (
    <View style={{ alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 4, borderRadius: raio.pilula, backgroundColor: mapa[tom][0] }}>
      <Text style={{ fontSize: 12, fontWeight: '700', color: mapa[tom][1] }}>{texto}</Text>
    </View>
  );
}

/* ---------- estados: carregando, erro, vazio ---------- */

export function Carregando({ texto = 'Carregando…' }: { texto?: string }) {
  return (
    <View style={e.estado} accessibilityRole="progressbar" accessibilityLabel={texto}>
      <ActivityIndicator color={cor.destaque} />
      <T v="pequeno">{texto}</T>
    </View>
  );
}

export function Vazio({ icone = 'lista', titulo, texto, acao, aoTocar }: { icone?: string; titulo: string; texto: string; acao?: string; aoTocar?: () => void }) {
  return (
    <View style={[e.cartao, e.estado]}>
      <Ladrilho icone={icone} tinta={cor.tinta2} tamanho={52} />
      <T v="subtitulo" style={{ textAlign: 'center' }}>
        {titulo}
      </T>
      <T v="pequeno" style={{ textAlign: 'center', lineHeight: 19 }}>
        {texto}
      </T>
      {acao && aoTocar ? <Botao texto={acao} aoTocar={aoTocar} tipo="secundario" /> : null}
    </View>
  );
}

export function Falha({ erro, aoTentar }: { erro: Error; aoTentar: () => void }) {
  return (
    <View style={[e.cartao, e.estado, { borderColor: cor.neg }]} accessibilityRole="alert">
      <Ladrilho icone="alerta" tinta={cor.neg} tamanho={52} />
      <T v="subtitulo" style={{ textAlign: 'center' }}>
        Não foi possível ler os dados
      </T>
      <T v="pequeno" style={{ textAlign: 'center' }}>
        {erro.message}
      </T>
      <Botao texto="Tentar de novo" aoTocar={aoTentar} tipo="secundario" icone="atualizar" />
    </View>
  );
}

/** Campo de texto com rótulo visível. */
export function Campo({ rotulo, ajuda, style, ...resto }: TextInputProps & { rotulo: string; ajuda?: string }) {
  return (
    <View style={{ gap: 6 }}>
      <T v="pequeno">{rotulo}</T>
      <TextInput
        accessibilityLabel={rotulo}
        placeholderTextColor={cor.tinta3}
        autoCorrect={false}
        {...resto}
        style={[{ backgroundColor: cor.s2, borderRadius: raio.p, borderWidth: 1, borderColor: cor.linha, color: cor.tinta, fontSize: 16, paddingHorizontal: 14, paddingVertical: 12, minHeight: 48 }, style]}
      />
      {ajuda ? <T v="pequeno">{ajuda}</T> : null}
    </View>
  );
}

/** Mostra carregando, erro com ação ou o conteúdo. Nunca fica em branco esperando. */
export function Leitura<TDado>({ q, children }: { q: { dados: TDado | undefined; carregando: boolean; erro: Error | null; refazer(): void }; children: (dados: TDado) => ReactNode }) {
  if (q.erro) return <Falha erro={q.erro} aoTentar={q.refazer} />;
  if (q.dados === undefined) return <Carregando />;
  return <>{children(q.dados)}</>;
}

const e = StyleSheet.create({
  cabecalho: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 36 },
  cartao: { backgroundColor: cor.s1, borderRadius: raio.g, borderWidth: 1, borderColor: cor.linha, padding: 16, gap: 10 },
  botao: { minHeight: 52, borderRadius: raio.m, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  estado: { alignItems: 'center', justifyContent: 'center', gap: 10, paddingVertical: 28 },
});
