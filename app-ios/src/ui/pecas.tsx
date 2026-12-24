import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Stop } from 'react-native-svg';

import type { LinhaMov, PontoCurva } from '@/core/consultas';
import { dataCurta, diasNoMes, horaDe, rotuloDia, rotuloMesCurto, somarMes } from '@/core/datas';
import { dinheiro } from '@/core/dinheiro';
import { descricaoBonita } from '@/core/texto';
import { useDados } from '@/dados/Provedor';
import { useSyncOpcional } from '@/dados/Sincronizacao';
import { cor, raio } from '@/tema/cores';
import { Icone } from './Icone';
import { Ladrilho, T, Valor } from './base';

/* ---------- mês ---------- */

/** Mês em exibição, limitado aos meses que têm dado (mais o mês atual). */
export function useMes(meses: string[] | undefined) {
  const { hoje } = useDados();
  const atual = hoje.slice(0, 7);
  const [mes, setMes] = useState(atual);
  const primeiro = meses?.[0] && meses[0] < atual ? meses[0] : atual;
  return { mes, setMes, podeVoltar: mes > primeiro, podeAvancar: mes < atual };
}

export function SeletorMes({ mes, setMes, podeVoltar, podeAvancar }: ReturnType<typeof useMes>) {
  const seta = (nome: string, ativo: boolean, delta: number, rotulo: string) => (
    <Pressable onPress={() => ativo && setMes(somarMes(mes, delta))} disabled={!ativo} hitSlop={8} accessibilityRole="button" accessibilityLabel={rotulo} style={{ padding: 6, opacity: ativo ? 1 : 0.25 }}>
      <Icone nome={nome} tamanho={18} />
    </Pressable>
  );
  return (
    <View style={s.seletor}>
      {seta('seta-e', podeVoltar, -1, 'Mês anterior')}
      <T v="forte" style={{ minWidth: 76, textAlign: 'center' }}>
        {rotuloMesCurto(mes)}
      </T>
      {seta('seta-d', podeAvancar, 1, 'Próximo mês')}
    </View>
  );
}

/* ---------- estado dos dados ---------- */

/** Linha de estado sempre visível: de onde vêm os dados e de quando são. */
export function FaixaEstado() {
  const { config } = useDados();
  const sync = useSyncOpcional();
  const demo = config.modo === 'demo';
  const e = sync?.estado;
  if (!demo && e?.rodando) {
    const p = e.progresso;
    const onde = p?.fase === 'importando' ? [p.conexao, p.conta].filter(Boolean).join(' · ') : p?.fase === 'classificando' ? 'organizando as movimentações' : 'falando com a Pluggy';
    return (
      <View style={s.faixa} accessibilityRole="text" accessibilityLiveRegion="polite">
        <ActivityIndicator size="small" color={cor.destaque} />
        <T v="pequeno" style={{ flex: 1 }}>
          Sincronizando · {onde}
          {p && p.novas > 0 ? ' · ' + p.novas + (p.novas === 1 ? ' nova' : ' novas') : ''}
        </T>
      </View>
    );
  }
  if (!demo && e?.erro) {
    return (
      <View style={[s.faixa, { alignItems: 'flex-start' }]} accessibilityRole="alert">
        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: cor.neg, marginTop: 5 }} />
        <View style={{ flex: 1, gap: 2 }}>
          <T v="pequeno" style={{ color: cor.tinta }}>
            Não atualizou: {e.erro.titulo}
          </T>
          <T v="pequeno">
            {e.erro.texto}
            {config.ultima_sync_em ? ' Última atualização às ' + horaDe(config.ultima_sync_em) + '.' : ''}
          </T>
        </View>
        <Pressable onPress={() => void sync?.atualizar()} hitSlop={10} accessibilityRole="button">
          <T v="pequeno" style={{ color: cor.destaque, fontWeight: '600' }}>
            Tentar de novo
          </T>
        </Pressable>
      </View>
    );
  }
  const quando = demo ? config.demo_gerada_em : config.ultima_sync_em;
  const pendencias = !demo && e?.ultimo ? e.ultimo.conexoes.filter((c) => c.problema).length : 0;
  const texto = demo
    ? 'Demonstração · dados fictícios' + (quando ? ' gerados às ' + horaDe(quando) : '')
    : quando
      ? 'Atualizado ' + (quando.slice(0, 10) === new Date().toISOString().slice(0, 10) ? '' : 'em ' + dataCurta(quando.slice(0, 10)) + ' ') + 'às ' + horaDe(quando) + (pendencias ? ' · ' + pendencias + (pendencias === 1 ? ' conexão pede atenção' : ' conexões pedem atenção') : '')
      : sync?.conectado
        ? 'Ainda não sincronizado'
        : 'Nenhum banco conectado ainda';
  return (
    <View style={s.faixa} accessibilityRole="text">
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: demo || pendencias ? cor.aviso : quando ? cor.pos : cor.tinta3 }} />
      <T v="pequeno" style={{ flex: 1 }}>
        {texto}
      </T>
    </View>
  );
}

/* ---------- movimentação ---------- */

export function LinhaMovimentacao({ m, comData }: { m: LinhaMov; comData?: boolean }) {
  const neutro = m.natureza === 'neutro';
  const detalhe = [comData ? dataCurta(m.data) : null, m.parte_centavos !== null && !neutro ? 'sua parte ' + dinheiro(Math.abs(m.parte_centavos)) : null, m.conta_nome, m.parcela_total ? m.parcela_num + '/' + m.parcela_total : null, neutro ? 'não conta no mês' : null].filter(Boolean).join(' · ');
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/movimentacao/[id]', params: { id: m.id } })}
      accessibilityRole="button"
      accessibilityHint="Abre o detalhe"
      style={({ pressed }) => [s.mov, pressed && { opacity: 0.6 }]}>
      <Ladrilho icone={m.categoria_icone} tinta={m.categoria_cor} />
      <View style={{ flex: 1, gap: 2 }}>
        <T v="forte" numberOfLines={1}>
          {descricaoBonita(m.descricao)}
        </T>
        <T v="pequeno" numberOfLines={1}>
          {detalhe}
        </T>
      </View>
      <Valor c={m.valor_centavos} sinal cores style={neutro ? { color: cor.tinta3 } : undefined} />
    </Pressable>
  );
}

/** Lista agrupada por dia, mais recente primeiro. */
export function ListaPorDia({ itens }: { itens: LinhaMov[] }) {
  const { hoje } = useDados();
  const grupos: { data: string; itens: LinhaMov[] }[] = [];
  for (const m of itens) {
    const ultimo = grupos[grupos.length - 1];
    if (ultimo?.data === m.data) ultimo.itens.push(m);
    else grupos.push({ data: m.data, itens: [m] });
  }
  return (
    <View style={{ gap: 14 }}>
      {grupos.map((g) => (
        <View key={g.data} style={{ gap: 2 }}>
          <T v="rotulo">{rotuloDia(g.data, hoje)}</T>
          {g.itens.map((m) => (
            <LinhaMovimentacao key={m.id} m={m} />
          ))}
        </View>
      ))}
    </View>
  );
}

/* ---------- curva de gasto acumulado ---------- */

export function CurvaAcumulada({ pontos, mes, orcamento }: { pontos: PontoCurva[]; mes: string; orcamento: number }) {
  const [largura, setLargura] = useState(0);
  const altura = 120;
  const dias = diasNoMes(mes);
  const fim = pontos[pontos.length - 1];
  const teto = Math.max(orcamento, fim?.acumulado ?? 0, 1);
  const x = (dia: number) => (dias <= 1 ? 0 : ((dia - 1) / (dias - 1)) * largura);
  const y = (v: number) => altura - 6 - (v / teto) * (altura - 14);
  const linha = pontos.map((p, i) => (i ? 'L' : 'M') + x(p.dia).toFixed(1) + ' ' + y(p.acumulado).toFixed(1)).join(' ');
  const area = fim ? linha + ' L' + x(fim.dia).toFixed(1) + ' ' + altura + ' L0 ' + altura + ' Z' : '';
  const descricao = fim ? 'Gasto acumulado até o dia ' + fim.dia : 'Sem gastos no mês';
  return (
    <View onLayout={(ev) => setLargura(ev.nativeEvent.layout.width)} accessible accessibilityRole="image" accessibilityLabel={descricao}>
      {largura > 0 ? (
        <Svg width={largura} height={altura}>
          <Defs>
            <LinearGradient id="preenchimento" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={cor.destaque} stopOpacity="0.32" />
              <Stop offset="1" stopColor={cor.destaque} stopOpacity="0" />
            </LinearGradient>
          </Defs>
          {orcamento > 0 ? <Line x1={0} x2={largura} y1={y(orcamento)} y2={y(orcamento)} stroke={cor.tinta3} strokeWidth={1} strokeDasharray="4 4" /> : null}
          <Line x1={0} x2={largura} y1={altura - 1} y2={altura - 1} stroke={cor.linha2} strokeWidth={1} />
          {fim && pontos.length > 1 ? <Path d={area} fill="url(#preenchimento)" /> : null}
          {fim && pontos.length > 1 ? <Path d={linha} stroke={cor.destaque} strokeWidth={2.5} fill="none" strokeLinejoin="round" strokeLinecap="round" /> : null}
          {fim ? <Circle cx={x(fim.dia)} cy={y(fim.acumulado)} r={5} fill="#fff" stroke={cor.destaque} strokeWidth={2} /> : null}
        </Svg>
      ) : (
        <View style={{ height: altura }} />
      )}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>
        <T v="pequeno">1</T>
        <T v="pequeno">{Math.round(dias / 2)}</T>
        <T v="pequeno">{dias}</T>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  seletor: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: raio.pilula, paddingHorizontal: 6, minHeight: 40, borderWidth: 1, borderColor: cor.linha },
  faixa: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  mov: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, minHeight: 60 },
});
