import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { dataCurta, mesDe } from '@/core/datas';
import { dinheiro, lerDinheiro } from '@/core/dinheiro';
import { apagarContaAPagar, gravarContaAPagar, listarContasAPagar, marcarContaPaga, pausarContaAPagar, type ContaAPagar } from '@/core/planejar';
import { useConsulta, useDados } from '@/dados/Provedor';
import { cor } from '@/tema/cores';
import { Botao, Campo, Cartao, Etiqueta, Leitura, Secao, T, Tela, ValorGrande, Vazio, useOculto } from '@/ui/base';

const ESTADO = { paga: ['paga', 'pos'], atrasada: ['atrasada', 'neg'], 'a-vencer': ['a vencer', 'aviso'], pausada: ['pausada', 'neutro'] } as const;

function Formulario({ inicial, aoTerminar }: { inicial: ContaAPagar | null; aoTerminar: () => void }) {
  const { db, avisar } = useDados();
  const [nome, setNome] = useState(inicial?.descricao ?? '');
  const [valor, setValor] = useState(inicial ? dinheiro(inicial.valor_centavos).replace('R$', '').trim() : '');
  const [dia, setDia] = useState(inicial ? String(inicial.dia) : '');
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const salvar = async () => {
    const v = lerDinheiro(valor);
    if (v === null || v <= 0) return setErro('Informe o valor, por exemplo 1.200,00.');
    if (!/^\d{1,2}$/.test(dia.trim())) return setErro('Informe o dia do vencimento, de 1 a 31.');
    setOcupado(true);
    setErro(null);
    try {
      await gravarContaAPagar(db, { id: inicial?.id, descricao: nome, valor_centavos: v, dia: Number(dia), categoriaId: inicial?.categoria_id });
      await avisar();
      aoTerminar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
      setOcupado(false);
    }
  };
  return (
    <Cartao style={{ gap: 14 }}>
      <T v="subtitulo">{inicial ? 'Editar conta' : 'Nova conta a pagar'}</T>
      <Campo rotulo="Nome" value={nome} onChangeText={setNome} maxLength={60} placeholder="ex.: Aluguel" ajuda="Use uma palavra que apareça no extrato quando você paga: assim o app dá baixa sozinho." />
      <Campo rotulo="Valor por mês" value={valor} onChangeText={setValor} keyboardType="decimal-pad" placeholder="1.200,00" />
      <Campo rotulo="Dia do vencimento" value={dia} onChangeText={setDia} keyboardType="number-pad" maxLength={2} placeholder="10" />
      {erro ? (
        <T v="pequeno" style={{ color: cor.neg }}>
          {erro}
        </T>
      ) : null}
      <Botao texto="Salvar conta" ocupado={ocupado} aoTocar={() => void salvar()} />
      <Botao texto="Cancelar" tipo="secundario" desativado={ocupado} aoTocar={aoTerminar} />
    </Cartao>
  );
}

/** Contas fixas do mês: o que já foi pago, o que vence e o que atrasou. */
export default function ContasAPagar() {
  const { db, avisar, hoje } = useDados();
  const oculto = useOculto();
  const q = useConsulta((d) => listarContasAPagar(d, hoje), [hoje]);
  const [editando, setEditando] = useState<string | 'nova' | null>(null);
  const [aberta, setAberta] = useState<string | null>(null);
  const fazer = (acao: Promise<void>) => void acao.then(avisar);
  const v = (c: number) => (oculto ? '•••' : dinheiro(c));

  return (
    <Tela titulo="Contas a pagar" semNav direita={<Botao texto="Fechar" tipo="secundario" aoTocar={() => router.back()} />}>
      <Leitura q={q}>
        {(contas) => {
          if (editando) return <Formulario key={editando} inicial={editando === 'nova' ? null : (contas.find((c) => c.id === editando) ?? null)} aoTerminar={() => setEditando(null)} />;
          const ativas = contas.filter((c) => c.ativa);
          const falta = ativas.filter((c) => c.estado !== 'paga');
          return (
            <>
              {contas.length === 0 ? (
                <Vazio icone="calendario" titulo="Nenhuma conta fixa" texto="Cadastre aluguel, luz, internet. O app também acha sozinho o que se repete todo mês no extrato, depois de três meses de dados." />
              ) : (
                <Cartao>
                  <T v="rotulo">{falta.length ? 'Falta pagar este mês' : 'Tudo pago este mês'}</T>
                  <ValorGrande c={falta.reduce((s, c) => s + c.valor_centavos, 0)} tamanho={34} />
                  <T v="pequeno">
                    {falta.length} de {ativas.length} contas, listadas abaixo.{falta.some((c) => c.estado === 'atrasada') ? ' Há conta atrasada.' : ''}
                  </T>
                </Cartao>
              )}
              <Botao texto="Nova conta a pagar" icone="mais" tipo={contas.length ? 'secundario' : 'primario'} aoTocar={() => setEditando('nova')} />
              {contas.length > 0 ? (
                <Secao titulo="Contas do mês">
                  {contas.map((c) => (
                    <Cartao key={c.id} rotulo={c.descricao + '. Mostra as ações'} aoTocar={aberta === c.id ? undefined : () => setAberta(c.id)}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                        <View style={{ flex: 1, gap: 2 }}>
                          <T v="forte">{c.descricao}</T>
                          <T v="pequeno">
                            vence dia {c.dia} · {v(c.valor_centavos)}
                            {c.detectada ? ' · achada pelo app' : ''}
                          </T>
                        </View>
                        <Etiqueta texto={ESTADO[c.estado][0]} tom={ESTADO[c.estado][1]} />
                      </View>
                      {c.pagamento ? <T v="pequeno">Saída de {v(c.pagamento.valor_centavos)} em {dataCurta(c.pagamento.data)} tem este nome no extrato.</T> : c.marcada ? <T v="pequeno">Você marcou como paga.</T> : null}
                      {aberta === c.id ? (
                        <>
                          {c.pagamento ? <Botao texto="Ver o pagamento" tipo="secundario" aoTocar={() => router.push({ pathname: '/movimentacao/[id]', params: { id: c.pagamento!.id } })} /> : c.ativa ? <Botao texto={c.marcada ? 'Desmarcar pagamento' : 'Marcar como paga'} tipo="secundario" aoTocar={() => fazer(marcarContaPaga(db, c.id, c.marcada ? null : mesDe(hoje)))} /> : null}
                          <Botao texto="Editar" tipo="secundario" icone="lapis" aoTocar={() => setEditando(c.id)} />
                          <Botao texto={c.ativa ? 'Pausar' : 'Retomar'} tipo="secundario" aoTocar={() => fazer(pausarContaAPagar(db, c.id, !c.ativa))} />
                          {c.id.startsWith('rd_') ? null : <Botao texto="Apagar conta" tipo="perigo" icone="lixo" aoTocar={() => fazer(apagarContaAPagar(db, c.id))} />}
                        </>
                      ) : null}
                    </Cartao>
                  ))}
                </Secao>
              ) : null}
            </>
          );
        }}
      </Leitura>
    </Tela>
  );
}
