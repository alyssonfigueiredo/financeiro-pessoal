import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, Switch, View } from 'react-native';

import { dinheiro } from '@/core/dinheiro';
import { lerValores } from '@/core/valores';
import { TRECHO_MINIMO, criarRegra, esquecerRegra, listarRegras } from '@/core/classificacao/aplicar';
import { listarCategorias, type LinhaCategoria } from '@/core/consultas';
import { useConsulta, useDados } from '@/dados/Provedor';
import { cor } from '@/tema/cores';
import { EscolhaCategoria } from '@/ui/EscolhaCategoria';
import { Botao, Campo, Cartao, Etiqueta, Ladrilho, Leitura, Secao, T, Tela, Vazio } from '@/ui/base';

function Opcao({ texto, marcada, aoTocar }: { texto: string; marcada: boolean; aoTocar: () => void }) {
  return (
    <Pressable onPress={aoTocar} accessibilityRole="radio" accessibilityState={{ selected: marcada }} accessibilityLabel={texto} style={{ minHeight: 44, paddingHorizontal: 14, justifyContent: 'center', borderRadius: 22, borderWidth: 1, borderColor: marcada ? cor.destaque : cor.linha, backgroundColor: marcada ? cor.destaqueSuave : cor.s2 }}>
      <T v="pequeno" style={{ color: marcada ? cor.destaque : cor.tinta }}>
        {texto}
      </T>
    </Pressable>
  );
}

function Liga({ titulo, texto, valor, aoMudar }: { titulo: string; texto: string; valor: boolean; aoMudar: (v: boolean) => void }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <View style={{ flex: 1, gap: 2 }}>
        <T v="forte">{titulo}</T>
        <T v="pequeno">{texto}</T>
      </View>
      <Switch value={valor} onValueChange={aoMudar} accessibilityLabel={titulo} trackColor={{ true: cor.destaque, false: cor.s3 }} thumbColor="#fff" />
    </View>
  );
}

const plural = (n: number) => n + (n === 1 ? ' movimentação' : ' movimentações');

/** As regras que a pessoa ensinou: ver, apagar e criar por trecho da descrição. */
export default function Regras() {
  const { db, avisar } = useDados();
  const q = useConsulta(async (d) => ({ regras: await listarRegras(d), categorias: await listarCategorias(d) }), []);
  const [trecho, setTrecho] = useState('');
  const [escolha, setEscolha] = useState<LinhaCategoria | null>(null);
  const [mais, setMais] = useState(false);
  const [sentido, setSentido] = useState<'' | 'entrada' | 'saida'>('');
  const [onde, setOnde] = useState<'' | 'conta' | 'cartao'>('');
  const [valoresTxt, setValoresTxt] = useState('');
  const [abate, setAbate] = useState(false);
  const [reserva, setReserva] = useState(false);
  const valores = lerValores(valoresTxt);
  const podeAbater = sentido === 'entrada' && escolha?.natureza === 'despesa';
  const [apagando, setApagando] = useState<number | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [recado, setRecado] = useState<{ texto: string; erro: boolean } | null>(null);

  const fazer = async (acao: () => Promise<string>) => {
    setOcupado(true);
    setRecado(null);
    try {
      const texto = await acao();
      await avisar();
      setRecado({ texto, erro: false });
    } catch (e) {
      setRecado({ texto: e instanceof Error ? e.message : String(e), erro: true });
    } finally {
      setOcupado(false);
    }
  };

  return (
    <Tela titulo="Minhas regras" semNav direita={<Botao texto="Fechar" tipo="secundario" aoTocar={() => router.back()} />}>
      <T v="pequeno" style={{ lineHeight: 19 }}>
        Uma regra sua vence a classificação automática do app. Só o que você corrigiu à mão, uma a uma, vence a regra.
      </T>
      <Leitura q={q}>
        {({ regras, categorias }) => (
          <>
            <Secao titulo="Nova regra">
              <Cartao>
                <Campo rotulo="Quando a descrição contém" value={trecho} onChangeText={setTrecho} autoCapitalize="none" placeholder="ex.: uber" ajuda={'Sem diferença entre maiúsculas, minúsculas e acentos. Mínimo de ' + TRECHO_MINIMO + ' letras.'} />
                <T v="pequeno">Vai para a categoria</T>
                <EscolhaCategoria categorias={categorias} marcada={escolha?.id ?? null} aoEscolher={setEscolha} />
                {mais ? (
                  <>
                    <T v="pequeno">Vale para</T>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }} accessibilityRole="radiogroup">
                      <Opcao texto="Entradas e saídas" marcada={sentido === ''} aoTocar={() => setSentido('')} />
                      <Opcao texto="Só entradas" marcada={sentido === 'entrada'} aoTocar={() => setSentido('entrada')} />
                      <Opcao texto="Só saídas" marcada={sentido === 'saida'} aoTocar={() => setSentido('saida')} />
                    </View>
                    <T v="pequeno">Onde</T>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }} accessibilityRole="radiogroup">
                      <Opcao texto="Contas e cartões" marcada={onde === ''} aoTocar={() => setOnde('')} />
                      <Opcao texto="Só em conta" marcada={onde === 'conta'} aoTocar={() => setOnde('conta')} />
                      <Opcao texto="Só em cartão" marcada={onde === 'cartao'} aoTocar={() => setOnde('cartao')} />
                    </View>
                    <Campo rotulo="Só nestes valores (opcional)" value={valoresTxt} onChangeText={setValoresTxt} placeholder="ex.: 60, 120" keyboardType="numbers-and-punctuation" ajuda={valores === null ? 'Não entendi os valores. Escreva como 60, 120 ou 1.200,50.' : 'Deixe vazio para qualquer valor. Separe com vírgula e espaço. Com valores, o trecho da descrição pode ficar vazio.'} />
                    {podeAbater ? <Liga titulo="É reembolso" texto="A entrada diminui a despesa desta categoria, em vez de contar como receita." valor={abate} aoMudar={setAbate} /> : null}
                    <Liga titulo="Regra de reserva" texto="Só vale quando nenhuma outra regra sua bate. Boa para um padrão geral, como “pix recebido”." valor={reserva} aoMudar={setReserva} />
                    <T v="pequeno">Para o que não é seu (gasto de outra pessoa, dinheiro que vai e volta), escolha uma categoria do tipo “Não conta”. Dá para criar uma em Minhas categorias.</T>
                  </>
                ) : (
                  <Botao texto="Mais opções" tipo="secundario" aoTocar={() => setMais(true)} />
                )}
                <Botao
                  texto="Criar regra"
                  desativado={!escolha || valores === null || (trecho.trim().length < TRECHO_MINIMO && !(trecho.trim() === '' && valores.length > 0))}
                  ocupado={ocupado}
                  aoTocar={() =>
                    void fazer(async () => {
                      const r = await criarRegra(db, trecho, escolha!.id, { sentido, onde, valores: valores ?? [], reserva, trata: podeAbater && abate ? 'abate' : undefined });
                      setTrecho('');
                      setEscolha(null);
                      setSentido('');
                      setOnde('');
                      setValoresTxt('');
                      setAbate(false);
                      setReserva(false);
                      return 'Regra criada. ' + (r.mudaram ? plural(r.mudaram) + (r.mudaram === 1 ? ' mudou' : ' mudaram') + ' agora.' : 'Nenhuma movimentação atual mudou; vale para as próximas.');
                    })
                  }
                />
              </Cartao>
            </Secao>

            {recado ? (
              <Cartao style={{ borderColor: recado.erro ? cor.neg : cor.pos }}>
                <T v="forte">{recado.texto}</T>
              </Cartao>
            ) : null}

            <Secao titulo={regras.length ? 'Regras criadas (' + regras.length + ')' : 'Regras criadas'}>
              {regras.length === 0 ? (
                <Vazio icone="filtro" titulo="Nenhuma regra ainda" texto="Crie uma acima, ou abra uma movimentação, toque em Corrigir categoria e deixe ligado “Aplicar às parecidas”." />
              ) : (
                regras.map((r) => (
                  <Cartao key={r.id}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                      <Ladrilho icone={r.categoria_icone} tinta={r.categoria_cor} />
                      <View style={{ flex: 1, gap: 2 }}>
                        <T v="forte">{r.padrao_norm || 'Qualquer descrição'}</T>
                        <T v="pequeno">
                          {r.modo === 'contem' ? 'Descrição contém' : 'Descrição igual'}
                          {r.sentido === 'entrada' ? ' · só entradas' : r.sentido === 'saida' ? ' · só saídas' : ''}
                          {r.onde === 'conta' ? ' · só em conta' : r.onde === 'cartao' ? ' · só em cartão' : ''} · {r.sentido === 'entrada' && r.natureza === 'despesa' ? 'abate a despesa de ' : 'vai para '}
                          {r.categoria_nome}
                          {r.natureza === 'neutro' ? ' · não conta no mês' : ''}
                          {r.valores ? ' · só de ' + (JSON.parse(r.valores) as number[]).map((v) => dinheiro(v)).join(' ou ') : ''}
                          {r.peso < 0 ? ' · regra de reserva' : ''}
                        </T>
                      </View>
                      <Etiqueta texto={String(r.qtd)} tom="neutro" />
                    </View>
                    <T v="pequeno">{r.qtd === 0 ? 'Nenhuma movimentação bate com ela hoje.' : plural(r.qtd) + (r.qtd === 1 ? ' bate' : ' batem') + ' com ela.'}</T>
                    {apagando === r.id ? (
                      <>
                        <T v="pequeno" style={{ color: cor.neg }}>
                          Apagar esta regra? O que ela classificou volta para a classificação automática.
                        </T>
                        <Botao
                          texto="Sim, apagar regra"
                          tipo="perigo"
                          icone="lixo"
                          ocupado={ocupado}
                          aoTocar={() =>
                            void fazer(async () => {
                              const x = await esquecerRegra(db, r.id);
                              setApagando(null);
                              return 'Regra apagada. ' + (x.mudaram ? plural(x.mudaram) + (x.mudaram === 1 ? ' voltou' : ' voltaram') + ' para a classificação automática.' : '');
                            })
                          }
                        />
                        <Botao texto="Cancelar" tipo="secundario" aoTocar={() => setApagando(null)} desativado={ocupado} />
                      </>
                    ) : (
                      <Botao texto="Apagar regra" tipo="secundario" aoTocar={() => setApagando(r.id)} />
                    )}
                  </Cartao>
                ))
              )}
            </Secao>
          </>
        )}
      </Leitura>
    </Tela>
  );
}
