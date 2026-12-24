import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { listarCategorias, type LinhaCategoria } from '@/core/consultas';
import { dataCampo, lerData } from '@/core/datas';
import { lerDinheiro } from '@/core/dinheiro';
import { contaManual, contasManuais, lancar } from '@/core/manual';
import { useConsulta, useDados } from '@/dados/Provedor';
import { cor } from '@/tema/cores';
import { EscolhaCategoria } from '@/ui/EscolhaCategoria';
import { Botao, Campo, Cartao, Leitura, T, Tela } from '@/ui/base';

function Pilula({ texto, marcada, aoTocar }: { texto: string; marcada: boolean; aoTocar: () => void }) {
  return (
    <Pressable onPress={aoTocar} accessibilityRole="radio" accessibilityState={{ selected: marcada }} accessibilityLabel={texto} style={{ minHeight: 44, paddingHorizontal: 16, justifyContent: 'center', borderRadius: 22, borderWidth: 1, borderColor: marcada ? cor.destaque : cor.linha, backgroundColor: marcada ? cor.destaqueSuave : cor.s2 }}>
      <T v="pequeno" style={{ color: marcada ? cor.destaque : cor.tinta }}>
        {texto}
      </T>
    </Pressable>
  );
}

/** Lançamento feito à mão: dinheiro vivo ou o que o banco não traz. */
export default function Lancar() {
  const { db, avisar, hoje, config } = useDados();
  const q = useConsulta(async (d) => ({ categorias: await listarCategorias(d), contas: await contasManuais(d) }), []);
  const [tipo, setTipo] = useState<'despesa' | 'receita'>('despesa');
  const [valor, setValor] = useState('');
  const [descricao, setDescricao] = useState('');
  const [data, setData] = useState(dataCampo(hoje));
  const [categoria, setCategoria] = useState<LinhaCategoria | null>(null);
  const [conta, setConta] = useState<string | null>(null);
  const [novaConta, setNovaConta] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  if (config.modo === 'demo') {
    return (
      <Tela titulo="Lançar" semNav direita={<Botao texto="Fechar" tipo="secundario" aoTocar={() => router.back()} />}>
        <Cartao>
          <T v="forte">Disponível com os seus dados</T>
          <T v="pequeno">Na demonstração os números são inventados. Saia dela em Ajustes para lançar os seus.</T>
        </Cartao>
      </Tela>
    );
  }

  const salvar = async () => {
    const v = lerDinheiro(valor);
    const d = lerData(data, hoje);
    if (v === null || v <= 0) return setErro('Informe o valor, por exemplo 45,90.');
    if (d === null) return setErro('Escreva a data como dia/mês/ano, por exemplo ' + dataCampo(hoje) + '.');
    if (!categoria) return setErro('Escolha uma categoria.');
    setOcupado(true);
    setErro(null);
    try {
      const contaId = novaConta !== null ? await contaManual(db, novaConta) : (conta ?? undefined);
      await lancar(db, { valor_centavos: v, tipo, descricao, data: d, categoriaId: categoria.id, contaId });
      await avisar();
      router.back();
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
      setOcupado(false);
    }
  };

  return (
    <Tela titulo="Lançar" semNav direita={<Botao texto="Fechar" tipo="secundario" aoTocar={() => router.back()} />}>
      <T v="pequeno" style={{ lineHeight: 19 }}>
        Para dinheiro vivo ou o que o banco não traz. O que passa pelas contas conectadas já chega sozinho: lançar aqui também contaria duas vezes.
      </T>
      <Leitura q={q}>
        {({ categorias, contas }) => (
          <>
            <Cartao style={{ gap: 14 }}>
              <View style={{ flexDirection: 'row', gap: 8 }} accessibilityRole="radiogroup">
                <Pilula texto="Despesa" marcada={tipo === 'despesa'} aoTocar={() => { setTipo('despesa'); setCategoria(null); }} />
                <Pilula texto="Receita" marcada={tipo === 'receita'} aoTocar={() => { setTipo('receita'); setCategoria(null); }} />
              </View>
              <Campo rotulo="Valor" value={valor} onChangeText={setValor} keyboardType="decimal-pad" placeholder="0,00" />
              <Campo rotulo="Descrição" value={descricao} onChangeText={setDescricao} maxLength={80} placeholder={tipo === 'despesa' ? 'ex.: Feira de sábado' : 'ex.: Venda do sofá'} />
              <Campo rotulo="Data" value={data} onChangeText={setData} keyboardType="numbers-and-punctuation" placeholder="dia/mês/ano" />
              <T v="pequeno">Categoria</T>
              <EscolhaCategoria categorias={categorias.filter((k) => k.natureza === tipo || k.natureza === 'neutro')} marcada={categoria?.id ?? null} aoEscolher={setCategoria} />
              {categoria?.natureza === 'neutro' ? <T v="pequeno">Esta categoria não conta no mês: o lançamento fica registrado, fora de receita e de despesa.</T> : null}
              <T v="pequeno">Conta</T>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }} accessibilityRole="radiogroup">
                {contas.length === 0 ? <Pilula texto="Dinheiro" marcada={novaConta === null} aoTocar={() => setNovaConta(null)} /> : contas.map((c, i) => <Pilula key={c.id} texto={c.nome} marcada={novaConta === null && (conta ?? contas[0].id) === c.id} aoTocar={() => { setConta(c.id); setNovaConta(null); void i; }} />)}
                <Pilula texto="Outra…" marcada={novaConta !== null} aoTocar={() => setNovaConta('')} />
              </View>
              {novaConta !== null ? <Campo rotulo="Nome da nova conta" value={novaConta} onChangeText={setNovaConta} maxLength={30} placeholder="ex.: Vale refeição" /> : null}
            </Cartao>
            {erro ? (
              <Cartao style={{ borderColor: cor.neg }}>
                <T v="forte">{erro}</T>
              </Cartao>
            ) : null}
            <Botao texto="Salvar lançamento" aoTocar={() => void salvar()} ocupado={ocupado} />
          </>
        )}
      </Leitura>
    </Tela>
  );
}
