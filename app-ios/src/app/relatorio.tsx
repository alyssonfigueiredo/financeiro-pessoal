import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { mesesComDados } from '@/core/consultas';
import { dataCurta, rotuloMes, somarMes } from '@/core/datas';
import { dinheiro } from '@/core/dinheiro';
import { relatorioMes, textoRelatorio } from '@/core/planejar';
import { useConsulta } from '@/dados/Provedor';
import { cor } from '@/tema/cores';
import { Barra, Botao, Cartao, Leitura, Secao, T, Tela, Valor, ValorGrande, Vazio, useOculto } from '@/ui/base';
import { compartilharTexto } from '@/ui/compartilhar';
import { LinhaMovimentacao, SeletorMes, useMes } from '@/ui/pecas';

/** Fechamento do mês: o que entrou, saiu e sobrou, contra o mês anterior e contra o orçamento. */
export default function Relatorio() {
  const oculto = useOculto();
  const meses = useConsulta(mesesComDados, []);
  const sel = useMes(meses.dados);
  const { mes } = sel;
  const q = useConsulta((d) => relatorioMes(d, mes), [mes]);
  const [recado, setRecado] = useState<string | null>(null);
  const v = (c: number) => (oculto ? '•••' : dinheiro(c));
  const contra = (agora: number, antes: number, bomSeMenor: boolean) => {
    if (antes === 0 && agora === 0) return null;
    const d = agora - antes;
    return (
      <T v="pequeno" style={{ color: d === 0 ? cor.tinta2 : d < 0 === bomSeMenor ? cor.pos : cor.neg }}>
        {d === 0 ? 'igual ao mês anterior' : (d > 0 ? '+' : '-') + v(Math.abs(d)) + ' sobre ' + rotuloMes(somarMes(mes, -1)).split(' ')[0]}
      </T>
    );
  };

  return (
    <Tela titulo="Fechamento" semNav direita={<Botao texto="Fechar" tipo="secundario" aoTocar={() => router.back()} />}>
      <View style={{ alignSelf: 'flex-start' }}>
        <SeletorMes {...sel} />
      </View>
      <Leitura q={q}>
        {(r) =>
          r.resumo.qtdReceitas + r.resumo.qtdDespesas === 0 ? (
            <Vazio icone="lista" titulo={'Nada em ' + rotuloMes(mes)} texto="Sem receita nem despesa neste mês, não há o que fechar." />
          ) : (
            <>
              <Cartao rotulo="Abre as despesas do mês" aoTocar={() => router.push({ pathname: '/composicao', params: { tipo: 'despesas', mes } })}>
                <T v="rotulo">{r.resumo.sobra >= 0 ? 'Sobrou em ' : 'Faltou em '}{rotuloMes(mes)}</T>
                <ValorGrande c={Math.abs(r.resumo.sobra)} tamanho={34} />
                {r.poupanca !== null && r.resumo.sobra > 0 ? <T v="pequeno">{r.poupanca}% do que entrou ficou com você.</T> : null}
                <View style={{ flexDirection: 'row', gap: 12 }}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <T v="pequeno">Entrou</T>
                    <Valor c={r.resumo.receitas} />
                    {contra(r.resumo.receitas, r.anterior.receitas, false)}
                  </View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <T v="pequeno">Saiu</T>
                    <Valor c={r.resumo.despesas} />
                    {contra(r.resumo.despesas, r.anterior.despesas, true)}
                  </View>
                </View>
              </Cartao>

              {r.estouros.length > 0 ? (
                <Cartao style={{ borderColor: cor.neg }}>
                  <T v="forte">Passou do orçamento em {r.estouros.length === 1 ? '1 categoria' : r.estouros.length + ' categorias'}</T>
                  {r.estouros.map((k) => (
                    <T key={k.id} v="pequeno">
                      {k.nome}: {v(k.gasto)} de {v(k.orcamento!)} ({v(k.gasto - k.orcamento!)} a mais)
                    </T>
                  ))}
                </Cartao>
              ) : null}

              {r.duplicatas.length > 0 ? (
                <Secao titulo="Confira: cobrança repetida?">
                  {r.duplicatas.map((d) => (
                    <Cartao key={d.chave} rotulo={'Abre a cobrança de ' + d.descricao} aoTocar={() => router.push({ pathname: '/movimentacao/[id]', params: { id: d.ids[0] } })}>
                      <T v="forte">
                        {d.descricao} · {d.ids.length}x {v(d.valor_centavos)}
                      </T>
                      <T v="pequeno">
                        {dataCurta(d.data)} · {d.conta_nome}. Mesmo valor, mesmo dia, mesma descrição. Pode ser compra feita duas vezes de propósito.
                      </T>
                    </Cartao>
                  ))}
                </Secao>
              ) : null}

              {r.categorias.length > 0 ? (
                <Secao titulo="Por categoria">
                  <Cartao style={{ gap: 14 }}>
                    {r.categorias.map((k) => (
                      <View key={k.id} style={{ gap: 4 }}>
                        <View style={{ flexDirection: 'row', gap: 8 }}>
                          <T v="forte" style={{ flex: 1 }} numberOfLines={1}>
                            {k.nome}
                          </T>
                          <T v="forte">{v(k.gasto)}</T>
                        </View>
                        {k.orcamento !== null ? <Barra parte={k.gasto} total={k.orcamento} tinta={k.cor} /> : null}
                        <T v="pequeno" style={{ color: k.variacao > 0 ? cor.neg : k.variacao < 0 ? cor.pos : cor.tinta2 }}>
                          {k.anterior === 0 ? 'sem gasto no mês anterior' : k.variacao === 0 ? 'igual ao mês anterior' : (k.variacao > 0 ? '+' : '-') + v(Math.abs(k.variacao)) + ' sobre o mês anterior'}
                          {k.orcamento !== null ? ' · orçamento ' + v(k.orcamento) : ''}
                        </T>
                      </View>
                    ))}
                  </Cartao>
                </Secao>
              ) : null}

              {r.maiores.length > 0 ? (
                <Secao titulo="Maiores gastos">
                  <Cartao style={{ paddingVertical: 6 }}>
                    {r.maiores.map((m) => (
                      <LinhaMovimentacao key={m.id} m={m} comData />
                    ))}
                  </Cartao>
                </Secao>
              ) : null}

              {recado ? (
                <Cartao style={{ borderColor: cor.pos }}>
                  <T v="forte">{recado}</T>
                </Cartao>
              ) : null}
              <Botao texto="Compartilhar resumo em texto" tipo="secundario" aoTocar={() => void compartilharTexto(textoRelatorio(r)).then((x) => setRecado(x === 'copiado' ? 'Resumo copiado.' : null))} />
              <T v="pequeno">O texto sai do app só quando você escolhe para onde mandar.</T>
            </>
          )
        }
      </Leitura>
    </Tela>
  );
}
