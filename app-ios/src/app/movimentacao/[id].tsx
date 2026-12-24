import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, Switch, View } from 'react-native';

import { TRECHO_MINIMO, corrigir } from '@/core/classificacao/aplicar';
import { listarCategorias, movimentacao, type LinhaCategoria } from '@/core/consultas';
import type { Natureza } from '@/core/db/tipos';
import { dataPorExtenso } from '@/core/datas';
import { dinheiro } from '@/core/dinheiro';
import { dividir, divisaoDaMovimentacao, repartir } from '@/core/divisao';
import { apagarLancamento } from '@/core/manual';
import { descricaoBonita } from '@/core/texto';
import { useConsulta, useDados } from '@/dados/Provedor';
import { cor } from '@/tema/cores';
import { CartaoDivisao } from '@/ui/Divisoes';
import { EscolhaCategoria } from '@/ui/EscolhaCategoria';
import { Botao, Campo, Cartao, Etiqueta, Ladrilho, Leitura, T, Tela, ValorGrande, Vazio } from '@/ui/base';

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

const CLASSIFICACAO: Record<string, string> = { auto: 'Classificada pelo app', regra: 'Classificada por uma regra sua', manual: 'Corrigida por você', importado: 'Veio classificada do arquivo' };

/** Troca a categoria e, se a pessoa quiser, ensina o app a fazer igual nas parecidas. */
function Corrigir({ id, atual, natureza, descricao, aoFechar }: { id: string; atual: string; natureza: Natureza; descricao: string; aoFechar: (recado: string | null) => void }) {
  const { db, avisar } = useDados();
  const q = useConsulta(listarCategorias, []);
  const [escolha, setEscolha] = useState<LinhaCategoria | null>(null);
  const [ensinar, setEnsinar] = useState(true);
  const [trecho, setTrecho] = useState(descricao);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const salvar = async () => {
    if (!escolha) return;
    setOcupado(true);
    setErro(null);
    try {
      const r = await corrigir(db, id, escolha.id, escolha.natureza, ensinar ? { contem: trecho } : false);
      await avisar();
      aoFechar(r.outras > 0 ? 'Corrigida. Mais ' + r.outras + (r.outras === 1 ? ' parecida mudou' : ' parecidas mudaram') + ' junto.' : 'Corrigida.');
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
      setOcupado(false);
    }
  };
  return (
    <Cartao>
      <T v="forte">Escolha a categoria</T>
      <Leitura q={q}>{(cats) => <EscolhaCategoria categorias={cats} marcada={escolha?.id ?? atual} aoEscolher={setEscolha} />}</Leitura>
      <Pressable onPress={() => router.push('/categorias')} hitSlop={8} accessibilityRole="button">
        <T v="pequeno" style={{ color: cor.destaque, fontWeight: '600' }}>
          Criar outra categoria
        </T>
      </Pressable>
      {escolha && escolha.natureza !== natureza ? <T v="pequeno">Passa a contar como {NATUREZA[escolha.natureza][0].toLowerCase()}.</T> : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <T v="pequeno" style={{ flex: 1 }}>
          Aplicar às parecidas, e às próximas que chegarem
        </T>
        <Switch value={ensinar} onValueChange={setEnsinar} accessibilityLabel="Aplicar às parecidas" trackColor={{ true: cor.destaque, false: cor.s3 }} thumbColor="#fff" />
      </View>
      {ensinar ? (
        <Campo
          rotulo="Vale para toda descrição que contém"
          value={trecho}
          onChangeText={setTrecho}
          autoCapitalize="none"
          ajuda={'Apague o que muda de uma vez para outra (número, data, código). Mínimo de ' + TRECHO_MINIMO + ' letras.'}
        />
      ) : null}
      {erro ? (
        <T v="pequeno" style={{ color: cor.neg }}>
          {erro}
        </T>
      ) : null}
      <Botao texto="Salvar" aoTocar={() => void salvar()} desativado={!escolha} ocupado={ocupado} />
      <Botao texto="Cancelar" tipo="secundario" aoTocar={() => aoFechar(null)} desativado={ocupado} />
    </Cartao>
  );
}

/** Divide o gasto em partes iguais com quem não usa o app. */
function Dividir({ id, total, aoFechar }: { id: string; total: number; aoFechar: (recado: string | null) => void }) {
  const { db, avisar } = useDados();
  const [nomes, setNomes] = useState('');
  const [euEntro, setEuEntro] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const lista = nomes.split(/[,;\n]/).map((x) => x.trim()).filter(Boolean);
  const previa = lista.length ? repartir(total, lista.length, euEntro) : null;
  const salvar = async () => {
    setOcupado(true);
    setErro(null);
    try {
      const d = await dividir(db, id, lista, euEntro);
      await avisar();
      aoFechar('Dividido. Nos seus totais passa a contar só a sua parte: ' + dinheiro(d.minha_centavos) + '.');
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
      setOcupado(false);
    }
  };
  return (
    <Cartao style={{ gap: 14 }}>
      <T v="forte">Dividir com outras pessoas</T>
      <Campo rotulo="Com quem" value={nomes} onChangeText={setNomes} placeholder="ex.: Ana, Bruno" ajuda="Separe os nomes com vírgula. Partes iguais." />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <T v="forte">Eu também entro na conta</T>
          <T v="pequeno">Desligado: o gasto é todo dos outros e eles devolvem tudo.</T>
        </View>
        <Switch value={euEntro} onValueChange={setEuEntro} accessibilityLabel="Eu também entro na conta" trackColor={{ true: cor.destaque, false: cor.s3 }} thumbColor="#fff" />
      </View>
      {previa ? (
        <T v="pequeno">
          Cada um deve {dinheiro(previa.cadaUm[previa.cadaUm.length - 1])}
          {previa.cadaUm[0] !== previa.cadaUm[previa.cadaUm.length - 1] ? ' (ou ' + dinheiro(previa.cadaUm[0]) + ', pelo centavo que sobra)' : ''}. Sua parte: {dinheiro(previa.minha)}.
        </T>
      ) : null}
      {erro ? (
        <T v="pequeno" style={{ color: cor.neg }}>
          {erro}
        </T>
      ) : null}
      <Botao texto="Dividir" ocupado={ocupado} desativado={lista.length === 0} aoTocar={() => void salvar()} />
      <Botao texto="Cancelar" tipo="secundario" desativado={ocupado} aoTocar={() => aoFechar(null)} />
    </Cartao>
  );
}

export default function Movimentacao() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useConsulta((d) => movimentacao(d, id), [id]);
  const { db, avisar } = useDados();
  const [corrigindo, setCorrigindo] = useState(false);
  const div = useConsulta((d) => divisaoDaMovimentacao(d, id), [id]);
  const [dividindo, setDividindo] = useState(false);
  const [apagando, setApagando] = useState(false);
  const atalho = (categoria: string, ensinar: boolean, feito: string) =>
    void corrigir(db, id, categoria, 'neutro', ensinar)
      .then(async (r) => {
        await avisar();
        setRecado(feito + (r.outras > 0 ? ' Mais ' + r.outras + (r.outras === 1 ? ' parecida mudou' : ' parecidas mudaram') + ' junto.' : ''));
      })
      .catch(() => setRecado('Não foi possível marcar. Tente de novo.'));
  const [recado, setRecado] = useState<string | null>(null);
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
                {m.parte_centavos !== null ? <Linha rotulo="Sua parte" valor={dinheiro(Math.abs(m.parte_centavos))} /> : null}
                {m.origem !== 'demo' ? <Linha rotulo="Classificação" valor={CLASSIFICACAO[m.classificacao] ?? m.classificacao} /> : null}
              </Cartao>
              {recado ? (
                <Cartao style={{ borderColor: cor.pos }}>
                  <T v="forte">{recado}</T>
                </Cartao>
              ) : null}
              {div.dados ? <CartaoDivisao d={div.dados} /> : null}
              {dividindo ? <Dividir id={m.id} total={-m.valor_centavos} aoFechar={(r) => { setDividindo(false); if (r) setRecado(r); }} /> : null}
              {m.origem === 'demo' ? null : corrigindo ? (
                <Corrigir id={m.id} atual={m.categoria_id} natureza={m.natureza} descricao={m.descricao.toLowerCase()} aoFechar={(r) => { setCorrigindo(false); setRecado(r); }} />
              ) : (
                <>
                  <Botao texto="Corrigir categoria" tipo="secundario" icone="lapis" aoTocar={() => { setRecado(null); setCorrigindo(true); }} />
                  {m.valor_centavos < 0 && m.categoria_id !== 'a-receber' ? <Botao texto="É gasto de outra pessoa" tipo="secundario" icone="pessoas" aoTocar={() => atalho('a-receber', false, 'Marcada como gasto de outra pessoa: não conta mais nas suas despesas.')} /> : null}
                  {m.valor_centavos < 0 && m.natureza === 'despesa' && !div.dados && !dividindo ? <Botao texto="Dividir com outras pessoas" tipo="secundario" icone="dividir" aoTocar={() => { setRecado(null); setDividindo(true); }} /> : null}
                  {m.origem === 'manual' ? (
                    apagando ? (
                      <Botao texto="Sim, apagar lançamento" tipo="perigo" icone="lixo" aoTocar={() => void apagarLancamento(db, m.id).then(avisar).then(() => router.back()).catch(() => setRecado('Não foi possível apagar.'))} />
                    ) : (
                      <Botao texto="Apagar lançamento" tipo="secundario" icone="lixo" aoTocar={() => setApagando(true)} />
                    )
                  ) : null}
                  {m.valor_centavos > 0 && m.natureza === 'receita' ? (
                    <>
                      <T v="pequeno">Não é receita? Um toque resolve, e vale para as outras com a mesma descrição:</T>
                      <Botao texto="É dinheiro meu, de outra conta minha" tipo="secundario" icone="neutro" aoTocar={() => atalho('transferencia', true, 'Marcada como transferência entre suas contas: não conta como receita.')} />
                      <Botao texto="É reembolso ou devolução de alguém" tipo="secundario" icone="pessoas" aoTocar={() => atalho('a-receber', true, 'Marcada como reembolso: não conta como receita.')} />
                    </>
                  ) : null}
                </>
              )}
            </>
          )
        }
      </Leitura>
    </Tela>
  );
}
