import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';

import { movimentacao } from '@/core/consultas';
import { dataPorExtenso } from '@/core/datas';
import { descricaoBonita } from '@/core/texto';
import { useConsulta } from '@/dados/Provedor';
import { cor } from '@/tema/cores';
import { Botao, Cartao, Etiqueta, Ladrilho, Leitura, T, Tela, ValorGrande, Vazio } from '@/ui/base';

const MOTIVO: Record<string, string> = {
  fatura: 'Pagamento de fatura: as compras já contaram quando foram feitas.',
  transferencia: 'Transferência entre suas próprias contas: o dinheiro só mudou de lugar.',
  investimento: 'Aplicação ou resgate: o dinheiro continua seu.',
  estorno: 'Estorno: anula uma cobrança.',
  'parcela-antiga': 'Parcela de compra antiga: a compra já contou no mês em que foi feita.',
  terceiro: 'Gasto de outra pessoa.',
  emprestimo: 'Empréstimo: não é receita nem despesa.',
};
const NATUREZA = { receita: ['Receita', 'pos'], despesa: ['Despesa', 'neg'], neutro: ['Não conta no mês', 'neutro'] } as const;
const ORIGEM: Record<string, string> = { demo: 'Dado fictício da demonstração', pluggy: 'Veio do banco', manual: 'Lançada por você', importado: 'Importada de arquivo' };

function Linha({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 16, paddingVertical: 4 }}>
      <T v="pequeno">{rotulo}</T>
      <T v="forte" style={{ flex: 1, textAlign: 'right' }}>
        {valor}
      </T>
    </View>
  );
}

export default function Movimentacao() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useConsulta((d) => movimentacao(d, id), [id]);
  return (
    <Tela titulo="Movimentação" semNav direita={<Botao texto="Fechar" tipo="secundario" aoTocar={() => router.back()} />}>
      <Leitura q={q}>
        {(m) =>
          m === null ? (
            <Vazio titulo="Movimentação não encontrada" texto="Ela pode ter sido apagada." acao="Voltar" aoTocar={() => router.back()} />
          ) : (
            <>
              <Cartao style={{ alignItems: 'center', paddingVertical: 24 }}>
                <Ladrilho icone={m.categoria_icone} tinta={m.categoria_cor} tamanho={56} />
                <T v="subtitulo" style={{ textAlign: 'center' }}>
                  {descricaoBonita(m.descricao)}
                </T>
                <ValorGrande c={m.valor_centavos} tamanho={36} tinta={m.natureza === 'receita' ? cor.pos : cor.tinta} />
                <Etiqueta texto={NATUREZA[m.natureza][0]} tom={NATUREZA[m.natureza][1]} />
              </Cartao>
              {m.natureza === 'neutro' && m.motivo_neutro ? (
                <Cartao>
                  <T v="forte">Por que não conta no mês</T>
                  <T v="pequeno">{MOTIVO[m.motivo_neutro] ?? m.motivo_neutro}</T>
                </Cartao>
              ) : null}
              {!m.no_total ? (
                <Cartao style={{ borderColor: cor.aviso }}>
                  <T v="pequeno">Esta conta está fora dos totais, então esta movimentação não entra em nenhum resumo.</T>
                </Cartao>
              ) : null}
              <Cartao>
                <Linha rotulo="Data" valor={dataPorExtenso(m.data)} />
                <Linha rotulo="Conta" valor={m.conta_nome} />
                <Linha rotulo="Categoria" valor={m.categoria_nome} />
                {m.parcela_total ? <Linha rotulo="Parcela" valor={m.parcela_num + ' de ' + m.parcela_total} /> : null}
                {m.data_compra ? <Linha rotulo="Data da compra" valor={dataPorExtenso(m.data_compra)} /> : null}
                {m.contraparte ? <Linha rotulo="Com quem" valor={m.contraparte} /> : null}
                <Linha rotulo="Descrição do banco" valor={m.descricao} />
                <Linha rotulo="Origem" valor={ORIGEM[m.origem] ?? m.origem} />
              </Cartao>
            </>
          )
        }
      </Leitura>
    </Tela>
  );
}
