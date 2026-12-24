import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { CORES_CATEGORIA, ICONES_CATEGORIA, apagarCategoria, ehCategoriaDaPessoa, gravarCategoria } from '@/core/classificacao/aplicar';
import { listarCategorias, type LinhaCategoria } from '@/core/consultas';
import { useConsulta, useDados } from '@/dados/Provedor';
import { cor } from '@/tema/cores';
import { Icone } from '@/ui/Icone';
import { Botao, Campo, Cartao, Etiqueta, Ladrilho, Leitura, Secao, T, Tela } from '@/ui/base';

const TIPO = { despesa: 'Despesa', receita: 'Receita', neutro: 'Não conta no mês' } as const;

function Pilula({ texto, marcada, aoTocar }: { texto: string; marcada: boolean; aoTocar: () => void }) {
  return (
    <Pressable onPress={aoTocar} accessibilityRole="radio" accessibilityState={{ selected: marcada }} accessibilityLabel={texto} style={{ minHeight: 44, paddingHorizontal: 16, justifyContent: 'center', borderRadius: 22, borderWidth: 1, borderColor: marcada ? cor.destaque : cor.linha, backgroundColor: marcada ? cor.destaqueSuave : cor.s2 }}>
      <T v="pequeno" style={{ color: marcada ? cor.destaque : cor.tinta }}>
        {texto}
      </T>
    </Pressable>
  );
}

/** Formulário de categoria. Recriado (key) a cada categoria aberta, para começar com os valores dela. */
function Formulario({ inicial, aoTerminar }: { inicial: LinhaCategoria | null; aoTerminar: (recado: string | null) => void }) {
  const { db, avisar } = useDados();
  const [nome, setNome] = useState(inicial?.nome ?? '');
  const [natureza, setNatureza] = useState<'despesa' | 'receita' | 'neutro'>(inicial?.natureza ?? 'despesa');
  const [tinta, setTinta] = useState(inicial && CORES_CATEGORIA.includes(inicial.cor) ? inicial.cor : CORES_CATEGORIA[0]);
  const [icone, setIcone] = useState(inicial && ICONES_CATEGORIA.includes(inicial.icone) ? inicial.icone : ICONES_CATEGORIA[0]);
  const [apagando, setApagando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const fazer = async (acao: () => Promise<string>) => {
    setOcupado(true);
    setErro(null);
    try {
      const recado = await acao();
      await avisar();
      aoTerminar(recado);
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
      setOcupado(false);
    }
  };

  return (
    <Cartao style={{ gap: 14 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Ladrilho icone={icone} tinta={tinta} tamanho={52} />
        <T v="subtitulo" style={{ flex: 1 }}>
          {nome.trim() || 'Nova categoria'}
        </T>
      </View>
      <Campo rotulo="Nome" value={nome} onChangeText={setNome} maxLength={30} placeholder="ex.: Pets" />
      {inicial ? (
        <T v="pequeno">Tipo: {TIPO[inicial.natureza]}. O tipo não muda depois de criada.</T>
      ) : (
        <View style={{ gap: 6 }}>
          <T v="pequeno">Tipo</T>
          <View style={{ flexDirection: 'row', gap: 8 }} accessibilityRole="radiogroup">
            <Pilula texto="Despesa" marcada={natureza === 'despesa'} aoTocar={() => setNatureza('despesa')} />
            <Pilula texto="Receita" marcada={natureza === 'receita'} aoTocar={() => setNatureza('receita')} />
            <Pilula texto="Não conta" marcada={natureza === 'neutro'} aoTocar={() => setNatureza('neutro')} />
          </View>
          {natureza === 'neutro' ? <T v="pequeno">Para o que passa pela sua conta mas não é seu: gasto de outra pessoa, dinheiro que vai e volta. Fica fora de receita e de despesa.</T> : null}
        </View>
      )}
      <View style={{ gap: 6 }}>
        <T v="pequeno">Cor</T>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }} accessibilityRole="radiogroup">
          {CORES_CATEGORIA.map((c, i) => (
            <Pressable key={c} onPress={() => setTinta(c)} accessibilityRole="radio" accessibilityState={{ selected: tinta === c }} accessibilityLabel={'Cor ' + (i + 1)} style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: tinta === c ? cor.tinta : 'transparent' }}>
              <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: c }} />
            </Pressable>
          ))}
        </View>
      </View>
      <View style={{ gap: 6 }}>
        <T v="pequeno">Ícone</T>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }} accessibilityRole="radiogroup">
          {ICONES_CATEGORIA.map((n) => (
            <Pressable key={n} onPress={() => setIcone(n)} accessibilityRole="radio" accessibilityState={{ selected: icone === n }} accessibilityLabel={'Ícone ' + n} style={{ width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: icone === n ? cor.destaqueSuave : cor.s2, borderWidth: 1, borderColor: icone === n ? cor.destaque : cor.linha }}>
              <Icone nome={n} tamanho={20} tinta={icone === n ? cor.destaque : cor.tinta2} />
            </Pressable>
          ))}
        </View>
      </View>
      {erro ? (
        <T v="pequeno" style={{ color: cor.neg }}>
          {erro}
        </T>
      ) : null}
      <Botao texto={inicial ? 'Salvar' : 'Criar categoria'} ocupado={ocupado} desativado={nome.trim().length < 2} aoTocar={() => void fazer(async () => { await gravarCategoria(db, { id: inicial?.id, nome, natureza, cor: tinta, icone }); return inicial ? 'Categoria alterada.' : 'Categoria criada. Ela já aparece ao corrigir uma movimentação e nos orçamentos.'; })} />
      {inicial ? (
        apagando ? (
          <>
            <T v="pequeno" style={{ color: cor.neg }}>
              Apagar “{inicial.nome}”? As movimentações dela voltam para a classificação automática, e as regras e o orçamento dela são apagados.
            </T>
            <Botao texto="Sim, apagar categoria" tipo="perigo" icone="lixo" ocupado={ocupado} aoTocar={() => void fazer(async () => { const r = await apagarCategoria(db, inicial.id); return 'Categoria apagada. ' + r.movimentacoes + (r.movimentacoes === 1 ? ' movimentação foi reclassificada.' : ' movimentações foram reclassificadas.'); })} />
          </>
        ) : (
          <Botao texto="Apagar categoria" tipo="secundario" aoTocar={() => setApagando(true)} desativado={ocupado} />
        )
      ) : null}
      <Botao texto="Cancelar" tipo="secundario" aoTocar={() => aoTerminar(null)} desativado={ocupado} />
    </Cartao>
  );
}

/** Categorias de partida (fixas) e as que a pessoa criou. */
export default function Categorias() {
  const q = useConsulta(listarCategorias, []);
  const [aberta, setAberta] = useState<LinhaCategoria | 'nova' | null>(null);
  const [recado, setRecado] = useState<string | null>(null);
  const fechar = (r: string | null) => {
    setAberta(null);
    setRecado(r);
  };
  return (
    <Tela titulo="Categorias" semNav direita={<Botao texto="Fechar" tipo="secundario" aoTocar={() => router.back()} />}>
      {recado ? (
        <Cartao style={{ borderColor: cor.pos }}>
          <T v="forte">{recado}</T>
        </Cartao>
      ) : null}
      {aberta ? (
        <Formulario key={aberta === 'nova' ? 'nova' : aberta.id} inicial={aberta === 'nova' ? null : aberta} aoTerminar={fechar} />
      ) : (
        <Botao texto="Nova categoria" icone="mais" aoTocar={() => { setRecado(null); setAberta('nova'); }} />
      )}
      <Leitura q={q}>
        {(cats) => {
          const minhas = cats.filter((k) => ehCategoriaDaPessoa(k.id));
          const fixas = cats.filter((k) => !ehCategoriaDaPessoa(k.id));
          const linha = (k: LinhaCategoria, minha: boolean) => (
            <Cartao key={k.id} aoTocar={minha ? () => { setRecado(null); setAberta(k); } : undefined} rotulo={minha ? 'Editar categoria ' + k.nome : undefined} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <Ladrilho icone={k.icone} tinta={k.cor} />
              <T v="forte" style={{ flex: 1 }}>
                {k.nome}
              </T>
              <Etiqueta texto={TIPO[k.natureza]} tom={k.natureza === 'receita' ? 'pos' : k.natureza === 'despesa' ? 'neg' : 'neutro'} />
            </Cartao>
          );
          return (
            <>
              <Secao titulo="Suas categorias">
                {minhas.length === 0 ? <T v="pequeno">Você ainda não criou nenhuma. Toque em “Nova categoria”.</T> : minhas.map((k) => linha(k, true))}
              </Secao>
              <Secao titulo="Categorias do app">
                <T v="pequeno">Vêm com o app e não podem ser apagadas.</T>
                {fixas.map((k) => linha(k, false))}
              </Secao>
            </>
          );
        }}
      </Leitura>
    </Tela>
  );
}
