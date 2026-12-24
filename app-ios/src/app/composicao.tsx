import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';

import { composicao, type TipoComposicao } from '@/core/consultas';
import { dataCurta, rotuloMes } from '@/core/datas';
import { useConsulta } from '@/dados/Provedor';
import { cor } from '@/tema/cores';
import { Botao, Cartao, Leitura, T, Tela, ValorGrande, Vazio } from '@/ui/base';
import { ListaPorDia } from '@/ui/pecas';

const TITULOS: Record<TipoComposicao, string> = { receitas: 'Entrou', despesas: 'Saiu', neutros: 'Não contam no mês', categoria: 'Categoria', 'ciclo-cartao': 'Compras do ciclo', conta: 'Conta' };
const EXPLICA: Record<TipoComposicao, string> = {
  receitas: 'Soma das entradas classificadas como receita.',
  despesas: 'Soma das despesas, já descontados estornos lançados como despesa.',
  neutros: 'Dinheiro girando: pagamento de fatura, transferência entre suas contas, aplicação, resgate, estorno e parcela antiga. Não entram em receita nem em despesa. O valor acima é a soma líquida delas.',
  categoria: 'Soma das despesas desta categoria.',
  'ciclo-cartao': 'Tudo o que entrou no cartão desde o último fechamento, menos estornos. Pagamento de fatura não entra.',
  conta: 'Soma líquida das movimentações desta conta no mês. Não é o saldo: o saldo é o que o banco informa.',
};

/** De onde vem um total: o número e, logo abaixo, cada movimentação que o forma. */
export default function Composicao() {
  const p = useLocalSearchParams<{ tipo: TipoComposicao; mes?: string; categoriaId?: string; contaId?: string; de?: string; ate?: string; titulo?: string }>();
  const q = useConsulta((d) => composicao(d, { tipo: p.tipo, mes: p.mes, categoriaId: p.categoriaId, contaId: p.contaId, de: p.de, ate: p.ate }), [p.tipo, p.mes, p.categoriaId, p.contaId, p.de, p.ate]);
  const periodo = p.tipo === 'ciclo-cartao' && p.de && p.ate ? 'depois de ' + dataCurta(p.de) + ' até ' + dataCurta(p.ate) : p.mes ? rotuloMes(p.mes) : '';
  return (
    <Tela titulo={p.titulo ?? TITULOS[p.tipo] ?? 'Detalhe'} semNav direita={<Botao texto="Fechar" tipo="secundario" aoTocar={() => router.back()} />}>
      <Leitura q={q}>
        {({ total, itens }) => (
          <>
            <Cartao>
              <T v="rotulo">{periodo}</T>
              <ValorGrande c={total} tamanho={36} tinta={total < 0 ? cor.neg : cor.tinta} />
              <T v="pequeno">
                {itens.length} {itens.length === 1 ? 'movimentação forma' : 'movimentações formam'} este valor. {EXPLICA[p.tipo]}
              </T>
            </Cartao>
            {itens.length === 0 ? (
              <Vazio titulo="Nenhuma movimentação" texto="Não há nada neste período para compor este valor." />
            ) : (
              <View style={{ backgroundColor: cor.s1, borderRadius: 22, borderWidth: 1, borderColor: cor.linha, padding: 16 }}>
                <ListaPorDia itens={itens} />
              </View>
            )}
          </>
        )}
      </Leitura>
    </Tela>
  );
}
