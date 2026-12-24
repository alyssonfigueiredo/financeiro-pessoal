import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import Svg, { Circle, Rect } from 'react-native-svg';

import { gastosPorCategoria, historicoMeses, maioresGastos, mesesComDados, resumoMes, type GastoCategoria, type MesHistorico } from '@/core/consultas';
import { MESES_CURTOS, rotuloMes } from '@/core/datas';
import { dinheiro } from '@/core/dinheiro';
import { useConsulta } from '@/dados/Provedor';
import { cor } from '@/tema/cores';
import { Botao, Cartao, Leitura, Secao, T, Tela, Valor, Vazio, useOculto } from '@/ui/base';
import { LinhaMovimentacao, SeletorMes, useMes } from '@/ui/pecas';

const LADO = 168;
const TRACO = 22;

/** Rosca: cada fatia é uma categoria, proporcional ao gasto. O total fica no meio. */
function Rosca({ fatias, total }: { fatias: GastoCategoria[]; total: number }) {
  const oculto = useOculto();
  const r = (LADO - TRACO) / 2;
  const volta = 2 * Math.PI * r;
  const inicios = fatias.map((_, i) => fatias.slice(0, i).reduce((t, f) => t + (f.gasto / total) * volta, 0));
  return (
    <View style={{ width: LADO, height: LADO, alignSelf: 'center', alignItems: 'center', justifyContent: 'center' }} accessible accessibilityLabel={'Gasto do mês por categoria. Total ' + (oculto ? 'oculto' : dinheiro(total))}>
      <Svg width={LADO} height={LADO} style={{ position: 'absolute', transform: [{ rotate: '-90deg' }] }}>
        <Circle cx={LADO / 2} cy={LADO / 2} r={r} stroke={cor.s3} strokeWidth={TRACO} fill="none" />
        {fatias.map((f, i) => (
          <Circle key={f.id} cx={LADO / 2} cy={LADO / 2} r={r} stroke={f.cor} strokeWidth={TRACO} fill="none" strokeDasharray={[Math.max((f.gasto / total) * volta - 2, 0.5), volta]} strokeDashoffset={-inicios[i]} />
        ))}
      </Svg>
      <T v="pequeno">Saiu</T>
      <Valor c={total} />
    </View>
  );
}

const ALTURA = 120;

/** Seis meses de entradas e saídas, lado a lado. Tocar no mês leva a ele. */
function SeisMeses({ meses, atual, aoEscolher }: { meses: MesHistorico[]; atual: string; aoEscolher: (mes: string) => void }) {
  const oculto = useOculto();
  const topo = Math.max(1, ...meses.flatMap((m) => [m.receitas, m.despesas]));
  const h = (v: number) => (v <= 0 ? 0 : Math.max(3, Math.round((v / topo) * ALTURA)));
  return (
    <View style={{ flexDirection: 'row', gap: 6 }}>
      {meses.map((m) => (
        <Pressable
          key={m.mes}
          onPress={() => aoEscolher(m.mes)}
          accessibilityRole="button"
          accessibilityLabel={rotuloMes(m.mes) + (oculto ? '' : ': entrou ' + dinheiro(m.receitas) + ', saiu ' + dinheiro(m.despesas))}
          style={{ flex: 1, alignItems: 'center', gap: 6, paddingVertical: 6, borderRadius: 10, backgroundColor: m.mes === atual ? cor.s2 : 'transparent' }}>
          <Svg width={34} height={ALTURA}>
            <Rect x={2} y={ALTURA - h(m.receitas)} width={13} height={h(m.receitas)} rx={3} fill={cor.pos} />
            <Rect x={19} y={ALTURA - h(m.despesas)} width={13} height={h(m.despesas)} rx={3} fill={cor.neg} />
          </Svg>
          <T v="pequeno" style={{ color: m.mes === atual ? cor.tinta : cor.tinta2 }}>
            {MESES_CURTOS[Number(m.mes.slice(5, 7)) - 1]}
          </T>
        </Pressable>
      ))}
    </View>
  );
}

/** Para onde o dinheiro foi: por categoria, mês a mês e as maiores saídas. */
export default function Gastos() {
  const oculto = useOculto();
  const meses = useConsulta(mesesComDados, []);
  const sel = useMes(meses.dados);
  const { mes } = sel;
  const q = useConsulta(async (d) => ({ resumo: await resumoMes(d, mes), categorias: (await gastosPorCategoria(d, mes)).filter((k) => k.gasto > 0), historico: await historicoMeses(d, mes, 6), maiores: await maioresGastos(d, mes, 8) }), [mes]);

  return (
    <Tela titulo="Gastos" semNav direita={<Botao texto="Fechar" tipo="secundario" aoTocar={() => router.back()} />}>
      <View style={{ alignSelf: 'flex-start' }}>
        <SeletorMes {...sel} />
      </View>
      <Leitura q={q}>
        {({ resumo, categorias, historico, maiores }) => (
          <>
            {categorias.length === 0 ? (
              <Vazio icone="alvo" titulo={'Nenhuma despesa em ' + rotuloMes(mes)} texto="Quando houver gastos neste mês, eles aparecem aqui divididos por categoria." />
            ) : (
              <Cartao style={{ gap: 14 }}>
                <Rosca fatias={categorias} total={resumo.despesas} />
                {categorias.map((k) => (
                  <Pressable key={k.id} onPress={() => router.push({ pathname: '/composicao', params: { tipo: 'categoria', mes, categoriaId: k.id } })} accessibilityRole="button" accessibilityLabel={k.nome + '. Abre as movimentações'} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 }}>
                    <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: k.cor }} />
                    <T v="forte" style={{ flex: 1 }} numberOfLines={1}>
                      {k.nome}
                    </T>
                    <T v="pequeno">{Math.round((k.gasto / resumo.despesas) * 100)}%</T>
                    <T v="forte">{oculto ? '•••' : dinheiro(k.gasto)}</T>
                  </Pressable>
                ))}
                <T v="pequeno">As fatias somam o que saiu no mês. Toque numa categoria para ver as movimentações.</T>
              </Cartao>
            )}

            <Secao titulo="Últimos 6 meses">
              <Cartao>
                <SeisMeses meses={historico} atual={mes} aoEscolher={sel.setMes} />
                <View style={{ flexDirection: 'row', gap: 16, justifyContent: 'center' }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: cor.pos }} />
                    <T v="pequeno">Entrou {oculto ? '' : dinheiro(resumo.receitas)}</T>
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: cor.neg }} />
                    <T v="pequeno">Saiu {oculto ? '' : dinheiro(resumo.despesas)}</T>
                  </View>
                </View>
                <T v="pequeno" style={{ textAlign: 'center' }}>
                  Valores de {rotuloMes(mes)}. Toque em outro mês para trocar.
                </T>
              </Cartao>
            </Secao>

            {maiores.length > 0 ? (
              <Secao titulo="Maiores gastos do mês">
                <Cartao style={{ paddingVertical: 6 }}>
                  {maiores.map((m) => (
                    <LinhaMovimentacao key={m.id} m={m} comData />
                  ))}
                </Cartao>
              </Secao>
            ) : null}
          </>
        )}
      </Leitura>
    </Tela>
  );
}
