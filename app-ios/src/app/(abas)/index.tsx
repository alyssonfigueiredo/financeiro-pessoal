import { router } from 'expo-router';
import { Pressable, ScrollView, View } from 'react-native';

import { confirmarConta, curvaGastoAcumulado, gastosPorCategoria, listarContas, listarMovimentacoes, mesesComDados, resumoMes, totaisContas, type LinhaConta } from '@/core/consultas';
import { MESES, dataPorExtenso } from '@/core/datas';
import { dinheiro } from '@/core/dinheiro';
import { useConsulta, useDados } from '@/dados/Provedor';
import { useSync } from '@/dados/Sincronizacao';
import { cor, raio } from '@/tema/cores';
import { Icone } from '@/ui/Icone';
import { Barra, Botao, Cartao, Etiqueta, Ladrilho, Leitura, Secao, T, Tela, Valor, ValorGrande, Vazio, useOculto } from '@/ui/base';
import { listarDivisoes, saldosPorPessoa } from '@/core/divisao';
import { resumoViagem, viagemAtiva } from '@/core/viagem';
import { CurvaAcumulada, FaixaEstado, LinhaMovimentacao, SeletorMes, useMes } from '@/ui/pecas';

const TIPO_CONTA = { conta: 'Conta', cartao: 'Fatura atual', investimento: 'Investido', manual: 'Dinheiro' } as const;

export default function Inicio() {
  const { hoje, definir, db, avisar } = useDados();
  const sync = useSync();
  const oculto = useOculto();
  const meses = useConsulta(mesesComDados, []);
  const sel = useMes(meses.dados);
  const { mes } = sel;
  const q = useConsulta(
    async (d) => ({
      resumo: await resumoMes(d, mes),
      curva: await curvaGastoAcumulado(d, mes, hoje),
      categorias: await gastosPorCategoria(d, mes),
      contas: await listarContas(d),
      totais: await totaisContas(d),
      recentes: await listarMovimentacoes(d, { mes, limite: 5 }),
      aReceber: saldosPorPessoa(await listarDivisoes(d)),
      viagem: await (async () => {
        const v = await viagemAtiva(d);
        return v ? { v, r: await resumoViagem(d, v, hoje) } : null;
      })(),
    }),
    [mes, hoje],
  );
  const nomeMes = MESES[Number(mes.slice(5, 7)) - 1];

  const decidir = async (c: LinhaConta, entra: boolean) => {
    await confirmarConta(db, c.id, entra);
    await avisar();
  };

  return (
    <Tela>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <View style={{ gap: 2, flex: 1 }}>
          <T v="titulo" accessibilityRole="header">
            Olá
          </T>
          <T v="pequeno">{dataPorExtenso(hoje)}</T>
        </View>
        <Pressable
          onPress={() => definir('ocultar_valores', oculto ? null : '1')}
          accessibilityRole="switch"
          accessibilityState={{ checked: oculto }}
          accessibilityLabel="Ocultar valores"
          hitSlop={8}
          style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: cor.s1, borderWidth: 1, borderColor: cor.linha, alignItems: 'center', justifyContent: 'center' }}>
          <Icone nome={oculto ? 'olho-off' : 'olho'} />
        </Pressable>
      </View>
      <FaixaEstado />
      <Botao texto="Lançar" tipo="secundario" icone="mais" aoTocar={() => router.push('/lancar')} />

      <Leitura q={q}>
        {({ resumo, curva, categorias, contas, totais, recentes, aReceber, viagem }) => {
          const semNada = contas.length === 0 && resumo.qtdReceitas + resumo.qtdDespesas + resumo.qtdNeutros === 0 && (meses.dados?.length ?? 0) === 0;
          if (semNada) {
            return (
              <Vazio
                icone="banco"
                titulo="Ainda não há dados aqui"
                texto={sync.estado.rodando ? 'A importação está em andamento. As movimentações aparecem aqui assim que chegarem.' : sync.conectado ? 'As credenciais estão guardadas, mas nada foi importado ainda. Puxe a tela para baixo para atualizar.' : 'Conecte seus bancos pelo Pluggy Passport, com as suas próprias credenciais. Leva uns dois minutos.'}
                acao={sync.conectado ? (sync.estado.rodando ? undefined : 'Atualizar agora') : 'Conectar bancos'}
                aoTocar={() => (sync.conectado ? void sync.atualizar() : router.push('/conectar'))}
              />
            );
          }
          const gastoHoje = curva[curva.length - 1]?.acumulado ?? 0;
          const aguardando = contas.filter((c) => !c.confirmada);
          return (
            <>
              <View style={{ backgroundColor: cor.hero, borderRadius: 26, borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)', padding: 18, gap: 10 }}>
                <SeletorMes {...sel} />
                <T v="rotulo">{(resumo.sobra >= 0 ? 'Sobrou em ' : 'Faltou em ') + nomeMes}</T>
                <ValorGrande c={Math.abs(resumo.sobra)} tinta={resumo.sobra >= 0 ? cor.tinta : cor.neg} />
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <T v="pequeno">Gasto acumulado no mês</T>
                  {resumo.orcamentoTotal > 0 ? <T v="pequeno">{oculto ? 'orçamento oculto' : 'orçamento ' + dinheiro(resumo.orcamentoTotal)}</T> : null}
                </View>
                <CurvaAcumulada pontos={curva} mes={mes} orcamento={resumo.orcamentoTotal} />
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <T v="pequeno">Gasto até o dia {curva[curva.length - 1]?.dia ?? 1}:</T>
                  <Valor c={gastoHoje} />
                  {resumo.orcamentoTotal > 0 ? <T v="pequeno">{Math.round((gastoHoje / resumo.orcamentoTotal) * 100)}% do orçamento</T> : null}
                </View>
              </View>

              <View style={{ flexDirection: 'row', gap: 12 }}>
                <Cartao style={{ flex: 1 }} rotulo="Entrou no mês. Abre as entradas" aoTocar={() => router.push({ pathname: '/composicao', params: { tipo: 'receitas', mes } })}>
                  <T v="rotulo">Entrou</T>
                  <Valor c={resumo.receitas} style={{ fontSize: 20, fontWeight: '800' }} />
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Icone nome="entra" tamanho={16} tinta={cor.pos} />
                    <T v="pequeno">{resumo.qtdReceitas} {resumo.qtdReceitas === 1 ? 'entrada' : 'entradas'}</T>
                  </View>
                </Cartao>
                <Cartao style={{ flex: 1 }} rotulo="Saiu no mês. Abre as despesas" aoTocar={() => router.push({ pathname: '/composicao', params: { tipo: 'despesas', mes } })}>
                  <T v="rotulo">Saiu</T>
                  <Valor c={resumo.despesas} style={{ fontSize: 20, fontWeight: '800' }} />
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Icone nome="sai" tamanho={16} tinta={cor.neg} />
                    <T v="pequeno">{resumo.qtdDespesas} {resumo.qtdDespesas === 1 ? 'despesa' : 'despesas'}</T>
                  </View>
                </Cartao>
              </View>

              {resumo.qtdNeutros > 0 ? (
                <Cartao rotulo="Movimentações que não contam no mês" aoTocar={() => router.push({ pathname: '/composicao', params: { tipo: 'neutros', mes } })} style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <Ladrilho icone="neutro" tinta={cor.tinta2} />
                  <View style={{ flex: 1 }}>
                    <T v="forte">{resumo.qtdNeutros} {resumo.qtdNeutros === 1 ? 'movimentação não conta' : 'movimentações não contam'} no mês</T>
                    <T v="pequeno">Pagamento de fatura, giro entre suas contas, aplicação e parcela antiga.</T>
                  </View>
                  <Icone nome="seta-d" tamanho={18} tinta={cor.tinta3} />
                </Cartao>
              ) : null}

              {aguardando.map((c) => (
                <Cartao key={c.id} style={{ borderColor: cor.aviso }}>
                  <Etiqueta texto="Precisa da sua decisão" tom="aviso" />
                  <T v="forte">{c.nome}</T>
                  <T v="pequeno">
                    {c.motivo_revisao ? c.motivo_revisao + '.' : 'Esta conta ' + (c.titularidade === 'conjunta' ? 'é conjunta' : 'pode não ser só sua') + '.'} Ela está fora dos totais até você decidir. {c.tipo === 'cartao' ? 'Fatura em aberto informada pelo banco:' : 'Saldo informado pelo banco:'} {oculto ? 'oculto' : dinheiro(c.saldo_centavos ?? 0)}.
                  </T>
                  <T v="pequeno">Dá para mudar depois em Contas, Gerenciar.</T>
                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    <View style={{ flex: 1 }}>
                      <Botao texto="Somar aos totais" aoTocar={() => void decidir(c, true)} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Botao texto="Manter fora" aoTocar={() => void decidir(c, false)} tipo="secundario" />
                    </View>
                  </View>
                </Cartao>
              ))}

              {viagem ? (
                <Cartao rotulo={'Viagem ' + viagem.v.destino + '. Abre o modo viagem'} aoTocar={() => router.push('/viagem')} style={viagem.r.restante !== null && viagem.r.restante < 0 ? { borderColor: cor.neg } : undefined}>
                  <T v="rotulo">Viagem: {viagem.v.destino}</T>
                  <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
                    <Valor c={viagem.r.gasto} />
                    <T v="pequeno">
                      {viagem.r.restante === null ? 'gastos no período' : viagem.r.restante < 0 ? 'gastos: teto estourado' : oculto ? 'gastos' : 'gastos · restam ' + dinheiro(viagem.r.restante)}
                    </T>
                  </View>
                  {viagem.v.teto_total_centavos ? <Barra parte={viagem.r.gasto} total={viagem.v.teto_total_centavos} tinta={viagem.r.restante! < 0 ? cor.neg : cor.destaque} /> : null}
                </Cartao>
              ) : null}
              {aReceber.length > 0 ? (
                <Cartao rotulo="A receber de gastos divididos. Abre as divisões" aoTocar={() => router.push('/divisoes')}>
                  <T v="rotulo">A receber de gastos divididos</T>
                  <Valor c={aReceber.reduce((t, x) => t + x.deve_centavos, 0)} />
                  <T v="pequeno" numberOfLines={1}>
                    {aReceber.map((x) => x.pessoa.split(' ')[0]).join(', ')}
                  </T>
                </Cartao>
              ) : null}

              {contas.length > 0 ? (
                <Secao titulo="Contas" acao="Gerenciar" aoTocar={() => router.push('/contas')}>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingRight: 4 }} style={{ marginHorizontal: -16, paddingHorizontal: 16 }}>
                    <View style={{ width: 190, backgroundColor: cor.destaque, borderRadius: raio.g, padding: 16, gap: 8 }}>
                      <T v="rotulo" style={{ color: cor.destaqueTinta }}>
                        Total em contas
                      </T>
                      <ValorGrande c={totais.emContas} tamanho={24} tinta={cor.destaqueTinta} />
                      <T v="pequeno" style={{ color: cor.destaqueTinta }}>
                        {totais.qtdContas} {totais.qtdContas === 1 ? 'conta' : 'contas'}, cartões à parte
                      </T>
                    </View>
                    {contas.map((c) => (
                      <Cartao
                        key={c.id}
                        style={{ width: 190, opacity: c.no_total ? 1 : 0.6 }}
                        rotulo={c.nome}
                        aoTocar={() => (c.tipo === 'cartao' ? router.push('/cartoes') : router.push({ pathname: '/composicao', params: { tipo: 'conta', contaId: c.id, mes, titulo: c.nome } }))}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                          <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: c.cor ?? cor.tinta3 }} />
                          <T v="pequeno" numberOfLines={1} style={{ flex: 1 }}>
                            {c.nome}
                          </T>
                        </View>
                        {c.saldo_centavos === null ? <T v="forte">Sem saldo informado</T> : <ValorGrande c={c.tipo === 'cartao' ? -c.saldo_centavos : c.saldo_centavos} tamanho={22} />}
                        <T v="pequeno">{c.no_total ? TIPO_CONTA[c.tipo] : 'Fora dos totais'}</T>
                      </Cartao>
                    ))}
                  </ScrollView>
                </Secao>
              ) : null}

              {categorias.length > 0 ? (
                <Secao titulo="Para onde foi" acao="Ver gastos" aoTocar={() => router.push('/gastos')}>
                  <Cartao>
                    {categorias.slice(0, 5).map((k) => (
                      <Pressable
                        key={k.id}
                        onPress={() => router.push({ pathname: '/composicao', params: { tipo: 'categoria', categoriaId: k.id, mes, titulo: k.nome } })}
                        accessibilityRole="button"
                        accessibilityLabel={k.nome}
                        style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 }}>
                        <Ladrilho icone={k.icone} tinta={k.cor} tamanho={36} />
                        <View style={{ flex: 1, gap: 6 }}>
                          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                            <T v="forte">{k.nome}</T>
                            <Valor c={k.gasto} />
                          </View>
                          <Barra parte={k.gasto} total={k.orcamento ?? resumo.despesas} tinta={k.cor} />
                        </View>
                      </Pressable>
                    ))}
                  </Cartao>
                </Secao>
              ) : null}

              <Secao titulo="Últimas movimentações" acao="Ver extrato" aoTocar={() => router.push('/extrato')}>
                {recentes.length > 0 ? (
                  <Cartao style={{ gap: 0 }}>
                    {recentes.map((m) => (
                      <LinhaMovimentacao key={m.id} m={m} comData />
                    ))}
                  </Cartao>
                ) : (
                  <Vazio titulo={'Nada em ' + nomeMes} texto="Não há movimentações neste mês. Use as setas para ver outro mês." />
                )}
              </Secao>
            </>
          );
        }}
      </Leitura>
    </Tela>
  );
}
