import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { listarMovimentacoes, mesesComDados } from '@/core/consultas';
import { dataPorExtenso, mesDe, somarMes } from '@/core/datas';
import { dinheiro } from '@/core/dinheiro';
import { calendarioMes, type DiaCalendario } from '@/core/planejar';
import { useConsulta, useDados } from '@/dados/Provedor';
import { cor } from '@/tema/cores';
import { Botao, Cartao, Leitura, Secao, T, Tela, Vazio, useOculto } from '@/ui/base';
import { LinhaMovimentacao, SeletorMes, useMes } from '@/ui/pecas';

const SEMANA = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];

function Casa({ d, maior, hoje, marcado, aoTocar }: { d: DiaCalendario; maior: number; hoje: string; marcado: boolean; aoTocar: () => void }) {
  const oculto = useOculto();
  // Quanto mais gasto no dia, mais forte o fundo.
  const forca = maior > 0 && d.gasto > 0 ? 0.12 + 0.5 * (d.gasto / maior) : 0;
  const partes = [d.gasto > 0 && !oculto ? 'saiu ' + dinheiro(d.gasto) : null, d.entrou > 0 && !oculto ? 'entrou ' + dinheiro(d.entrou) : null, d.vencimentos.length ? d.vencimentos.length + ' a vencer' : null].filter(Boolean);
  return (
    <Pressable onPress={aoTocar} accessibilityRole="button" accessibilityState={{ selected: marcado }} accessibilityLabel={'Dia ' + d.dia + (partes.length ? ': ' + partes.join(', ') : '')} style={{ width: '14.2857%', aspectRatio: 1, padding: 2 }}>
      <View style={{ flex: 1, borderRadius: 10, alignItems: 'center', justifyContent: 'center', gap: 3, backgroundColor: forca ? 'rgba(255,125,110,' + forca.toFixed(2) + ')' : cor.s2, borderWidth: marcado ? 2 : d.data === hoje ? 1 : 0, borderColor: marcado ? cor.destaque : cor.linha2 }}>
        <T v="pequeno" style={{ color: cor.tinta, fontWeight: d.data === hoje ? '800' : '500' }}>
          {d.dia}
        </T>
        <View style={{ flexDirection: 'row', gap: 3, height: 5 }}>
          {d.entrou > 0 ? <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: cor.pos }} /> : null}
          {d.vencimentos.length ? <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: cor.aviso }} /> : null}
        </View>
      </View>
    </Pressable>
  );
}

/** O mês em grade: quanto saiu em cada dia, o que entrou e o que vence. */
export default function CalendarioDoMes() {
  const { hoje } = useDados();
  const oculto = useOculto();
  const meses = useConsulta(mesesComDados, []);
  const base = useMes(meses.dados);
  // O calendário também olha um mês à frente, para os vencimentos.
  const sel = { ...base, podeAvancar: base.mes < somarMes(mesDe(hoje), 1) };
  const { mes } = sel;
  const [dia, setDia] = useState<string | null>(null);
  const q = useConsulta(async (d) => ({ cal: await calendarioMes(d, mes, hoje), movs: await listarMovimentacoes(d, { mes }) }), [mes, hoje]);
  const v = (c: number) => (oculto ? '•••' : dinheiro(c));

  return (
    <Tela titulo="Calendário" semNav direita={<Botao texto="Fechar" tipo="secundario" aoTocar={() => router.back()} />}>
      <View style={{ alignSelf: 'flex-start' }}>
        <SeletorMes {...sel} />
      </View>
      <Leitura q={q}>
        {({ cal, movs }) => {
          const marcado = cal.dias.find((d) => d.data === dia) ?? null;
          const doDia = marcado ? movs.filter((m) => m.data === marcado.data) : [];
          return (
            <>
              <Cartao>
                <View style={{ flexDirection: 'row' }}>
                  {SEMANA.map((s, i) => (
                    <T key={i} v="pequeno" style={{ width: '14.2857%', textAlign: 'center' }}>
                      {s}
                    </T>
                  ))}
                </View>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                  {Array.from({ length: cal.recuo }, (_, i) => (
                    <View key={'r' + i} style={{ width: '14.2857%' }} />
                  ))}
                  {cal.dias.map((d) => (
                    <Casa key={d.data} d={d} maior={cal.maiorGasto} hoje={hoje} marcado={d.data === dia} aoTocar={() => setDia(d.data === dia ? null : d.data)} />
                  ))}
                </View>
                <T v="pequeno">Vermelho mais forte: dia de mais gasto. Ponto verde: entrou dinheiro. Ponto amarelo: conta ou fatura a vencer.</T>
              </Cartao>
              {marcado ? (
                <Secao titulo={dataPorExtenso(marcado.data)}>
                  {marcado.vencimentos.map((x) => (
                    <Cartao key={x.id}>
                      <T v="forte">
                        {x.descricao} · {v(x.valor)}
                      </T>
                      <T v="pequeno">{x.tipo === 'fatura' ? 'Fatura a vencer' : 'Conta a vencer'}{x.estimado ? ' (valor estimado)' : ''}</T>
                    </Cartao>
                  ))}
                  {doDia.length > 0 ? (
                    <Cartao style={{ paddingVertical: 6 }}>
                      {doDia.map((m) => (
                        <LinhaMovimentacao key={m.id} m={m} />
                      ))}
                    </Cartao>
                  ) : marcado.vencimentos.length === 0 ? (
                    <Vazio icone="calendario" titulo="Nada neste dia" texto="Nenhuma movimentação nem vencimento." />
                  ) : null}
                  {marcado.gasto > 0 || marcado.entrou > 0 ? (
                    <T v="pequeno">
                      {marcado.gasto > 0 ? 'Saiu ' + v(marcado.gasto) + '. ' : ''}
                      {marcado.entrou > 0 ? 'Entrou ' + v(marcado.entrou) + '. ' : ''}O que não conta no mês aparece na lista, fora da soma.
                    </T>
                  ) : null}
                </Secao>
              ) : (
                <T v="pequeno">Toque num dia para ver as movimentações e os vencimentos.</T>
              )}
            </>
          );
        }}
      </Leitura>
    </Tela>
  );
}
