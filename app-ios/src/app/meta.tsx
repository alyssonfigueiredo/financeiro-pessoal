import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { apagarMeta, gravarMeta, listarMetas, type LinhaMeta } from '@/core/consultas';
import { dinheiro, lerDinheiro } from '@/core/dinheiro';
import { useConsulta, useDados } from '@/dados/Provedor';
import { cor } from '@/tema/cores';
import { Botao, Campo, Cartao, Leitura, T, Tela, Vazio } from '@/ui/base';

const semCifrao = (c: number) => dinheiro(c).replace('R$', '').trim();

/** Cria ou edita uma meta. O valor guardado é informado pela pessoa: o app não adivinha. */
export default function Meta() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const q = useConsulta(async (d) => (id ? ((await listarMetas(d)).find((m) => m.id === id) ?? null) : null), [id]);
  return (
    <Tela titulo={id ? 'Editar meta' : 'Nova meta'} semNav direita={<Botao texto="Fechar" tipo="secundario" aoTocar={() => router.back()} />}>
      {id ? <Leitura q={q}>{(m) => (m ? <Formulario meta={m} /> : <Vazio titulo="Meta não encontrada" texto="Ela pode ter sido apagada." />)}</Leitura> : <Formulario meta={null} />}
    </Tela>
  );
}

function Formulario({ meta }: { meta: LinhaMeta | null }) {
  const id = meta?.id;
  const { db, avisar } = useDados();
  const [nome, setNome] = useState(meta?.nome ?? '');
  const [alvo, setAlvo] = useState(meta ? semCifrao(meta.alvo_centavos) : '');
  const [guardado, setGuardado] = useState(meta ? semCifrao(meta.guardado_centavos) : '');
  const [prazo, setPrazo] = useState(meta?.prazo ? meta.prazo.slice(5, 7) + '/' + meta.prazo.slice(0, 4) : '');
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [apagando, setApagando] = useState(false);

  const salvar = async () => {
    const a = lerDinheiro(alvo);
    const g = guardado.trim() ? lerDinheiro(guardado) : 0;
    const p = prazo.trim().match(/^(\d{1,2})\/(\d{4})$/);
    if (a === null) return setErro('Informe o valor da meta, por exemplo 10.000,00.');
    if (g === null) return setErro('O valor já guardado não é um número válido.');
    if (prazo.trim() && !p) return setErro('Escreva o prazo como mês/ano, por exemplo 12/2027.');
    setOcupado(true);
    setErro(null);
    try {
      await gravarMeta(db, { id, nome, alvo_centavos: a, guardado_centavos: g, prazo: p ? p[2] + '-' + p[1].padStart(2, '0') : null });
      await avisar();
      router.back();
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
      setOcupado(false);
    }
  };

  return (
    <>
      <Cartao style={{ gap: 14 }}>
        <Campo rotulo="Nome" value={nome} onChangeText={setNome} placeholder="Reserva de emergência" />
        <Campo rotulo="Valor da meta" value={alvo} onChangeText={setAlvo} keyboardType="decimal-pad" placeholder="10.000,00" />
        <Campo rotulo="Já guardado" value={guardado} onChangeText={setGuardado} keyboardType="decimal-pad" placeholder="0,00" ajuda="Você atualiza este valor quando guardar mais." />
        <Campo rotulo="Prazo (opcional)" value={prazo} onChangeText={setPrazo} keyboardType="numbers-and-punctuation" placeholder="12/2027" ajuda="Com prazo, o app calcula quanto guardar por mês." />
      </Cartao>
      {erro ? (
        <Cartao style={{ borderColor: cor.neg }}>
          <T v="forte">{erro}</T>
        </Cartao>
      ) : null}
      <Botao texto="Salvar" aoTocar={() => void salvar()} ocupado={ocupado} />
      {id ? (
        apagando ? (
          <Botao texto="Sim, apagar esta meta" tipo="perigo" icone="lixo" aoTocar={() => void apagarMeta(db, id).then(avisar).then(() => router.back())} />
        ) : (
          <Botao texto="Apagar meta" tipo="secundario" aoTocar={() => setApagando(true)} />
        )
      ) : null}
    </>
  );
}
