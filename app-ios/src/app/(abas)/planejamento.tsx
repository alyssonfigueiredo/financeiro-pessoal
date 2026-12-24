import { router } from 'expo-router';
import { Pressable, View } from 'react-native';

import { aporteMensal, gastosPorCategoria, listarMetas, proximosVencimentos, resumoMes } from '@/core/consultas';
import { dataCurta, diasEntre, rotuloMes } from '@/core/datas';
import { useConsulta, useDados } from '@/dados/Provedor';
import { cor } from '@/tema/cores';
import { Barra, Botao, Cartao, Etiqueta, Ladrilho, Leitura, Secao, T, Tela, Valor, Vazio } from '@/ui/base';
import { FaixaEstado } from '@/ui/pecas';

export default function Planejamento() {
  const { hoje } = useDados();
  const mes = hoje.slice(0, 7);
  const q = useConsulta(
    async (d) => ({
      resumo: await resumoMes(d, mes),
      categorias: await gastosPorCategoria(d, mes),
      metas: await listarMetas(d),
      vencimentos: await proximosVencimentos(d, hoje, 30),
    }),
    [mes, hoje],
  );
  return (
    <Tela titulo="Planejar">
      <FaixaEstado />
      <Leitura q={q}>
        {({ resumo, categorias, metas, vencimentos }) => {
          const comOrcamento = categorias.filter((k) => k.orcamento !== null);
          const gastoOrcado = comOrcamento.reduce((s, k) => s + k.gasto, 0);
          const totalVenc = vencimentos.reduce((s, v) => s + v.valor, 0);
          return (
            <>
              <Secao titulo={'Orçamento de ' + rotuloMes(mes)} acao="Editar" aoTocar={() => router.push('/orcamentos')}>
                {comOrcamento.length === 0 ? (
                  <Vazio icone="pizza" titulo="Nenhum orçamento definido" texto="Com um limite por categoria, o app mostra quanto já foi e avisa antes de estourar." />
                ) : (
                  <Cartao>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      <T v="pequeno">Gasto nas categorias com orçamento</T>
                      <View style={{ flexDirection: 'row', gap: 4, alignItems: 'center' }}>
                        <Valor c={gastoOrcado} />
                        <T v="pequeno">de</T>
                        <Valor c={resumo.orcamentoTotal} style={{ color: cor.tinta2 }} />
                      </View>
                    </View>
                    <Barra parte={gastoOrcado} total={resumo.orcamentoTotal} />
                    {comOrcamento.map((k) => {
                      const passou = k.gasto > (k.orcamento ?? 0);
                      return (
                        <Pressable
                          key={k.id}
                          onPress={() => router.push({ pathname: '/composicao', params: { tipo: 'categoria', categoriaId: k.id, mes, titulo: k.nome } })}
                          accessibilityRole="button"
                          accessibilityLabel={k.nome}
                          style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 }}>
                          <Ladrilho icone={k.icone} tinta={k.cor} tamanho={36} />
                          <View style={{ flex: 1, gap: 6 }}>
                            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                              <T v="forte" style={{ flex: 1 }} numberOfLines={1}>
                                {k.nome}
                              </T>
                              {passou ? <Etiqueta texto="estourou" tom="aviso" /> : null}
                              <Valor c={k.gasto} />
                            </View>
                            <Barra parte={k.gasto} total={k.orcamento ?? 0} tinta={k.cor} />
                            <View style={{ flexDirection: 'row', gap: 4, alignItems: 'center' }}>
                              <T v="pequeno">{passou ? 'passou' : 'restam'}</T>
                              <Valor c={Math.abs((k.orcamento ?? 0) - k.gasto)} style={{ fontSize: 13, color: cor.tinta2 }} />
                              <T v="pequeno">de</T>
                              <Valor c={k.orcamento ?? 0} style={{ fontSize: 13, color: cor.tinta2 }} />
                            </View>
                          </View>
                        </Pressable>
                      );
                    })}
                  </Cartao>
                )}
              </Secao>

              <Secao titulo="Metas" acao="Nova meta" aoTocar={() => router.push('/meta')}>
                {metas.length === 0 ? (
                  <Vazio icone="alvo" titulo="Nenhuma meta ainda" texto="Uma meta tem nome, valor e prazo. O app calcula quanto guardar por mês para chegar lá." />
                ) : (
                  metas.map((m) => {
                    const aporte = aporteMensal(m, mes);
                    return (
                      <Cartao key={m.id} aoTocar={() => router.push({ pathname: '/meta', params: { id: m.id } })} rotulo={'Editar meta ' + m.nome}>
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10 }}>
                          <T v="forte" style={{ flex: 1 }}>
                            {m.nome}
                          </T>
                          <T v="pequeno">{Math.min(100, Math.floor((m.guardado_centavos / m.alvo_centavos) * 100))}%</T>
                        </View>
                        <Barra parte={m.guardado_centavos} total={m.alvo_centavos} tinta={cor.pos} />
                        <View style={{ flexDirection: 'row', gap: 4, alignItems: 'center', flexWrap: 'wrap' }}>
                          <Valor c={m.guardado_centavos} />
                          <T v="pequeno">de</T>
                          <Valor c={m.alvo_centavos} style={{ color: cor.tinta2 }} />
                        </View>
                        {aporte !== null && m.prazo ? (
                          <View style={{ flexDirection: 'row', gap: 4, alignItems: 'center', flexWrap: 'wrap' }}>
                            <T v="pequeno">{aporte === 0 ? 'Meta alcançada.' : 'Para chegar até ' + rotuloMes(m.prazo) + ', guarde'}</T>
                            {aporte > 0 ? <Valor c={aporte} style={{ fontSize: 13 }} /> : null}
                            {aporte > 0 ? <T v="pequeno">por mês</T> : null}
                          </View>
                        ) : null}
                      </Cartao>
                    );
                  })
                )}
              </Secao>

              <Secao titulo="Ferramentas">
                <Cartao>
                  <Botao texto="Gastos por categoria e por mês" tipo="secundario" icone="alvo" aoTocar={() => router.push('/gastos')} />
                  <Botao texto="Divisões de despesa" tipo="secundario" icone="dividir" aoTocar={() => router.push('/divisoes')} />
                  <Botao texto="Modo viagem" tipo="secundario" icone="aviao" aoTocar={() => router.push('/viagem')} />
                  <Botao texto="Contas a pagar" tipo="secundario" icone="calendario" aoTocar={() => router.push('/contas-a-pagar')} />
                  <Botao texto="Calendário do mês" tipo="secundario" icone="calendario" aoTocar={() => router.push('/calendario')} />
                  <Botao texto="Fechamento do mês" tipo="secundario" icone="lista" aoTocar={() => router.push('/relatorio')} />
                  <Botao texto="Simular compra parcelada" tipo="secundario" icone="cartao" aoTocar={() => router.push('/simulador')} />
                  <Botao texto="Lançar à mão" tipo="secundario" icone="mais" aoTocar={() => router.push('/lancar')} />
                </Cartao>
              </Secao>

              <Secao titulo="Próximos 30 dias">
                {vencimentos.length === 0 ? (
                  <Vazio icone="calendario" titulo="Nada previsto" texto="Contas recorrentes e faturas de cartão dos próximos 30 dias aparecem aqui." />
                ) : (
                  <Cartao>
                    {vencimentos.map((v) => (
                      <View key={v.id + v.data} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 }}>
                        <View style={{ width: 48, alignItems: 'center' }}>
                          <T v="forte">{dataCurta(v.data)}</T>
                          <T v="pequeno">{diasEntre(hoje, v.data) === 0 ? 'hoje' : diasEntre(hoje, v.data) + ' d'}</T>
                        </View>
                        <View style={{ flex: 1 }}>
                          <T v="forte" numberOfLines={1}>
                            {v.descricao}
                          </T>
                          <T v="pequeno" numberOfLines={1}>
                            {v.tipo === 'fatura' ? (v.estimado ? 'fatura, estimada pelas compras' : 'fatura, valor informado pelo banco') : 'recorrente, valor previsto' + (v.conta_nome ? ' · ' + v.conta_nome : '')}
                          </T>
                        </View>
                        <Valor c={v.valor} />
                      </View>
                    ))}
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', borderTopWidth: 1, borderTopColor: cor.linha, paddingTop: 10 }}>
                      <T v="forte">Total previsto</T>
                      <Valor c={totalVenc} />
                    </View>
                  </Cartao>
                )}
              </Secao>
            </>
          );
        }}
      </Leitura>
    </Tela>
  );
}
