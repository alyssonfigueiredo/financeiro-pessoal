import { useState } from 'react';
import { Pressable, ScrollView, TextInput, View } from 'react-native';

import { listarContas, listarMovimentacoes, mesesComDados, type FiltroMov } from '@/core/consultas';
import { rotuloMes } from '@/core/datas';
import { useConsulta } from '@/dados/Provedor';
import { cor, raio } from '@/tema/cores';
import { Icone } from '@/ui/Icone';
import { Leitura, T, Tela, Valor, Vazio } from '@/ui/base';
import { FaixaEstado, ListaPorDia, SeletorMes, useMes } from '@/ui/pecas';

const NATUREZAS: { id: FiltroMov['natureza']; rotulo: string }[] = [
  { id: undefined, rotulo: 'Tudo' },
  { id: 'despesa', rotulo: 'Despesas' },
  { id: 'receita', rotulo: 'Receitas' },
  { id: 'neutro', rotulo: 'Não contam' },
];

function Ficha({ texto, ativa, aoTocar }: { texto: string; ativa: boolean; aoTocar: () => void }) {
  return (
    <Pressable
      onPress={aoTocar}
      accessibilityRole="button"
      accessibilityState={{ selected: ativa }}
      style={{ paddingHorizontal: 14, height: 38, justifyContent: 'center', borderRadius: raio.pilula, backgroundColor: ativa ? cor.destaqueSuave : cor.s1, borderWidth: 1, borderColor: ativa ? cor.destaque : cor.linha }}>
      <T v="pequeno" style={{ color: ativa ? cor.tinta : cor.tinta2, fontWeight: '600' }}>
        {texto}
      </T>
    </Pressable>
  );
}

export default function Extrato() {
  const meses = useConsulta(mesesComDados, []);
  const contas = useConsulta(listarContas, []);
  const sel = useMes(meses.dados);
  const [busca, setBusca] = useState('');
  const [natureza, setNatureza] = useState<FiltroMov['natureza']>(undefined);
  const [contaId, setContaId] = useState<string | undefined>(undefined);
  const q = useConsulta((d) => listarMovimentacoes(d, { mes: sel.mes, busca, natureza, contaId }), [sel.mes, busca, natureza, contaId]);
  const filtrando = !!busca.trim() || !!natureza || !!contaId;

  return (
    <Tela titulo="Extrato" direita={<SeletorMes {...sel} />}>
      <FaixaEstado />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: cor.s1, borderRadius: raio.m, borderWidth: 1, borderColor: cor.linha, paddingHorizontal: 14, minHeight: 48 }}>
        <Icone nome="busca" tamanho={18} tinta={cor.tinta2} />
        <TextInput
          value={busca}
          onChangeText={setBusca}
          placeholder="Buscar por descrição ou categoria"
          placeholderTextColor={cor.tinta3}
          accessibilityLabel="Buscar no extrato"
          autoCorrect={false}
          style={{ flex: 1, color: cor.tinta, fontSize: 16, paddingVertical: 10 }}
        />
        {busca ? (
          <Pressable onPress={() => setBusca('')} hitSlop={10} accessibilityRole="button" accessibilityLabel="Limpar busca">
            <Icone nome="x" tamanho={18} tinta={cor.tinta2} />
          </Pressable>
        ) : null}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }} style={{ marginHorizontal: -16, paddingHorizontal: 16 }}>
        {NATUREZAS.map((n) => (
          <Ficha key={n.rotulo} texto={n.rotulo} ativa={natureza === n.id} aoTocar={() => setNatureza(n.id)} />
        ))}
        {(contas.dados ?? []).filter((c) => c.tipo !== 'investimento').map((c) => (
          <Ficha key={c.id} texto={c.nome} ativa={contaId === c.id} aoTocar={() => setContaId(contaId === c.id ? undefined : c.id)} />
        ))}
      </ScrollView>

      {/* A folha: o extrato sobe sobre o fundo, com o topo arredondado. */}
      <View style={{ backgroundColor: cor.s1, borderTopLeftRadius: 28, borderTopRightRadius: 28, borderRadius: raio.g, borderWidth: 1, borderColor: cor.linha, padding: 16, gap: 14, minHeight: 320 }}>
        <View style={{ alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: cor.s3 }} />
        <Leitura q={q}>
          {(itens) =>
            itens.length === 0 ? (
              <Vazio
                icone={filtrando ? 'filtro' : 'lista'}
                titulo={filtrando ? 'Nada com esses filtros' : 'Nada em ' + rotuloMes(sel.mes)}
                texto={filtrando ? 'Nenhuma movimentação do mês combina com a busca e os filtros escolhidos.' : 'Não há movimentações neste mês. Use as setas para ver outro mês.'}
                acao={filtrando ? 'Limpar filtros' : undefined}
                aoTocar={() => { setBusca(''); setNatureza(undefined); setContaId(undefined); }}
              />
            ) : (
              <>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <T v="pequeno">
                    {itens.length} {itens.length === 1 ? 'movimentação' : 'movimentações'}
                  </T>
                  <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
                    <T v="pequeno">soma</T>
                    <Valor c={itens.reduce((s, m) => s + m.valor_centavos, 0)} sinal />
                  </View>
                </View>
                <ListaPorDia itens={itens} />
              </>
            )
          }
        </Leitura>
      </View>
    </Tela>
  );
}
