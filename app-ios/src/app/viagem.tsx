import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { dataCampo, dataCurta, lerData } from '@/core/datas';
import { dinheiro, lerDinheiro } from '@/core/dinheiro';
import { apagarViagem, ativarViagem, gravarViagem, listarViagens, resumoViagem, type ResumoViagem, type Viagem } from '@/core/viagem';
import { useConsulta, useDados } from '@/dados/Provedor';
import { cor } from '@/tema/cores';
import { Barra, Botao, Campo, Cartao, Etiqueta, Leitura, Secao, T, Tela, ValorGrande, useOculto } from '@/ui/base';
import { ListaPorDia } from '@/ui/pecas';

const semCifrao = (c: number | null) => (c === null ? '' : dinheiro(c).replace('R$', '').trim());

function Formulario({ inicial, aoTerminar }: { inicial: Viagem | null; aoTerminar: () => void }) {
  const { db, avisar, hoje } = useDados();
  const [destino, setDestino] = useState(inicial?.destino ?? '');
  const [inicio, setInicio] = useState(inicial ? dataCampo(inicial.inicio) : dataCampo(hoje));
  const [fim, setFim] = useState(inicial ? dataCampo(inicial.fim) : '');
  const [total, setTotal] = useState(semCifrao(inicial?.teto_total_centavos ?? null));
  const [diario, setDiario] = useState(semCifrao(inicial?.teto_diario_centavos ?? null));
  const [cambio, setCambio] = useState(semCifrao(inicial?.cambio_centavos ?? null));
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const salvar = async () => {
    const i = lerData(inicio, hoje);
    const f = lerData(fim, hoje);
    const opcional = (t: string) => (t.trim() ? lerDinheiro(t) : 0);
    const [vt, vd, vc] = [opcional(total), opcional(diario), opcional(cambio)];
    if (!i || !f) return setErro('Escreva as datas como dia/mês/ano, por exemplo ' + dataCampo(hoje) + '.');
    if (vt === null || vd === null || vc === null) return setErro('Algum valor não é um número válido. Escreva como 3.000,00.');
    setOcupado(true);
    setErro(null);
    try {
      await gravarViagem(db, { id: inicial?.id, destino, inicio: i, fim: f, teto_total_centavos: vt || null, teto_diario_centavos: vd || null, cambio_centavos: vc || null });
      await avisar();
      aoTerminar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
      setOcupado(false);
    }
  };

  return (
    <Cartao style={{ gap: 14 }}>
      <T v="subtitulo">{inicial ? 'Editar viagem' : 'Nova viagem'}</T>
      <Campo rotulo="Destino" value={destino} onChangeText={setDestino} maxLength={40} placeholder="ex.: Recife" />
      <Campo rotulo="Início" value={inicio} onChangeText={setInicio} keyboardType="numbers-and-punctuation" placeholder="dia/mês/ano" />
      <Campo rotulo="Fim" value={fim} onChangeText={setFim} keyboardType="numbers-and-punctuation" placeholder="dia/mês/ano" />
      <Campo rotulo="Teto total (opcional)" value={total} onChangeText={setTotal} keyboardType="decimal-pad" placeholder="3.000,00" />
      <Campo rotulo="Teto por dia (opcional)" value={diario} onChangeText={setDiario} keyboardType="decimal-pad" placeholder="400,00" ajuda="Vazio: o app usa o teto total dividido pelos dias." />
      <Campo rotulo="Câmbio (opcional)" value={cambio} onChangeText={setCambio} keyboardType="decimal-pad" placeholder="5,80" ajuda="Quantos reais vale uma unidade da moeda de lá. Você informa; o app não busca cotação." />
      {erro ? (
        <T v="pequeno" style={{ color: cor.neg }}>
          {erro}
        </T>
      ) : null}
      <Botao texto={inicial ? 'Salvar viagem' : 'Ativar modo viagem'} ocupado={ocupado} aoTocar={() => void salvar()} />
      <Botao texto="Cancelar" tipo="secundario" desativado={ocupado} aoTocar={aoTerminar} />
    </Cartao>
  );
}

function Conversor({ cambio }: { cambio: number }) {
  const [la, setLa] = useState('');
  const v = la.trim() ? lerDinheiro(la) : null;
  return (
    <Cartao>
      <T v="forte">Quanto é em reais</T>
      <Campo rotulo="Valor na moeda de lá" value={la} onChangeText={setLa} keyboardType="decimal-pad" placeholder="0,00" />
      <T v="pequeno">{v ? 'Cerca de ' + dinheiro(Math.round((v * cambio) / 100)) + ', com o câmbio de ' + dinheiro(cambio) + ' que você informou.' : 'Câmbio informado por você: ' + dinheiro(cambio) + '. Não inclui IOF nem taxa do cartão.'}</T>
    </Cartao>
  );
}

function Ativa({ v, r, aoEditar }: { v: Viagem; r: ResumoViagem; aoEditar: () => void }) {
  const oculto = useOculto();
  const { hoje } = useDados();
  const estourou = r.restante !== null && r.restante < 0;
  const fase = hoje < v.inicio ? 'Começa em ' + dataCurta(v.inicio) : hoje > v.fim ? 'Terminou em ' + dataCurta(v.fim) : 'Dia ' + r.diasPassados + ' de ' + r.dias;
  const m = (c: number) => (oculto ? '•••' : dinheiro(c));
  return (
    <>
      <Cartao style={estourou ? { borderColor: cor.neg } : undefined}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <T v="rotulo" style={{ flex: 1 }}>
            Viagem: {v.destino}
          </T>
          <Etiqueta texto={fase} tom="destaque" />
        </View>
        <ValorGrande c={r.gasto} tamanho={34} />
        <T v="pequeno">
          Gasto de {dataCurta(v.inicio)} a {dataCurta(v.fim)}: soma das {r.itens.length} despesas do período, listadas abaixo.
        </T>
        {v.teto_total_centavos ? (
          <>
            <Barra parte={r.gasto} total={v.teto_total_centavos} tinta={estourou ? cor.neg : cor.destaque} />
            <T v="forte" style={estourou ? { color: cor.neg } : undefined}>
              {estourou ? 'Estourou o teto em ' + m(-r.restante!) : 'Restam ' + m(r.restante!) + ' de ' + m(v.teto_total_centavos)}
            </T>
          </>
        ) : null}
        {r.diasPassados > 0 ? <T v="pequeno">Média de {m(r.mediaDia)} por dia.</T> : null}
        {r.porDiaRestante !== null ? <T v="pequeno">Dá para gastar {m(r.porDiaRestante)} por dia até o fim.</T> : null}
        {r.tetoDiario !== null && r.diasPassados > 0 ? (
          <T v="pequeno" style={r.diasAcimaDoTeto ? { color: cor.aviso } : undefined}>
            Teto por dia de {m(r.tetoDiario)}: {r.diasAcimaDoTeto === 0 ? 'nenhum dia acima.' : r.diasAcimaDoTeto + (r.diasAcimaDoTeto === 1 ? ' dia acima.' : ' dias acima.')}
          </T>
        ) : null}
        <Botao texto="Editar viagem" tipo="secundario" icone="lapis" aoTocar={aoEditar} />
      </Cartao>
      {v.cambio_centavos ? <Conversor cambio={v.cambio_centavos} /> : null}
      {r.itens.length > 0 ? (
        <Secao titulo="Despesas do período">
          <Cartao style={{ paddingVertical: 6 }}>
            <ListaPorDia itens={r.itens} />
          </Cartao>
        </Secao>
      ) : null}
    </>
  );
}

/** Modo viagem: um período com teto de gasto, somado pelas datas das despesas. */
export default function ModoViagem() {
  const { db, avisar, hoje } = useDados();
  const q = useConsulta(
    async (d) => {
      const viagens = await listarViagens(d);
      const ativa = viagens.find((v) => v.ativa) ?? null;
      return { viagens, ativa, resumo: ativa ? await resumoViagem(d, ativa, hoje) : null };
    },
    [hoje],
  );
  const [editando, setEditando] = useState<string | 'nova' | null>(null);
  const [apagando, setApagando] = useState<string | null>(null);

  return (
    <Tela titulo="Modo viagem" semNav direita={<Botao texto="Fechar" tipo="secundario" aoTocar={() => router.back()} />}>
      <Leitura q={q}>
        {({ viagens, ativa, resumo }) => (
          <>
            {editando ? (
              <Formulario key={editando} inicial={editando === 'nova' ? null : (viagens.find((v) => v.id === editando) ?? null)} aoTerminar={() => setEditando(null)} />
            ) : (
              <>
                {ativa && resumo ? <Ativa v={ativa} r={resumo} aoEditar={() => setEditando(ativa.id)} /> : <T v="pequeno" style={{ lineHeight: 19 }}>Defina um período e um teto. O app soma as despesas dessas datas, em todas as suas contas e cartões, e mostra quanto ainda cabe.</T>}
                <Botao texto="Nova viagem" icone="mais" tipo={ativa ? 'secundario' : 'primario'} aoTocar={() => setEditando('nova')} />
                {viagens.length > 0 ? (
                  <Secao titulo="Suas viagens">
                    {viagens.map((v) => (
                      <Cartao key={v.id}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                          <View style={{ flex: 1, gap: 2 }}>
                            <T v="forte">{v.destino}</T>
                            <T v="pequeno">
                              {dataCampo(v.inicio)} a {dataCampo(v.fim)}
                            </T>
                          </View>
                          {v.ativa ? <Etiqueta texto="ativa" tom="destaque" /> : null}
                        </View>
                        <Botao texto={v.ativa ? 'Desativar' : 'Ativar'} tipo="secundario" aoTocar={() => void ativarViagem(db, v.id, !v.ativa).then(avisar)} />
                        {apagando === v.id ? (
                          <Botao texto="Sim, apagar viagem" tipo="perigo" icone="lixo" aoTocar={() => void apagarViagem(db, v.id).then(avisar).then(() => setApagando(null))} />
                        ) : (
                          <Botao texto={'Apagar ' + v.destino} tipo="secundario" aoTocar={() => setApagando(v.id)} />
                        )}
                      </Cartao>
                    ))}
                    <T v="pequeno">Apagar a viagem não apaga nenhuma despesa.</T>
                  </Secao>
                ) : null}
              </>
            )}
          </>
        )}
      </Leitura>
    </Tela>
  );
}
