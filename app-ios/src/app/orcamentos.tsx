import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { gravarOrcamento, listarCategorias } from '@/core/consultas';
import { dinheiro, lerDinheiro } from '@/core/dinheiro';
import { orcamentoSugerido } from '@/core/planejar';
import { useConsulta, useDados } from '@/dados/Provedor';
import { cor } from '@/tema/cores';
import { Botao, Campo, Cartao, Ladrilho, Leitura, T, Tela } from '@/ui/base';

/** Limite mensal por categoria de despesa. Campo vazio tira o orçamento. */
export default function Orcamentos() {
  const { db, avisar, hoje } = useDados();
  const sug = useConsulta((d) => orcamentoSugerido(d, hoje), [hoje]);
  const [sugeriu, setSugeriu] = useState<string | null>(null);
  const q = useConsulta(async (d) => (await listarCategorias(d)).filter((k) => k.natureza === 'despesa'), []);
  // Só o que a pessoa digitou; o resto vem do que está salvo.
  const [digitado, setDigitado] = useState<Record<string, string>>({});
  const textoDe = (k: { id: string; orcamento: number | null }) => digitado[k.id] ?? (k.orcamento ? dinheiro(k.orcamento).replace('R$', '').trim() : '');
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  const salvar = async () => {
    if (!q.dados) return;
    const valores: [string, number | null][] = [];
    for (const k of q.dados) {
      const t = textoDe(k).trim();
      const v = t ? lerDinheiro(t) : null;
      if (t && (v === null || v < 0)) return setErro('O valor de ' + k.nome + ' não é um número válido. Use o formato 1.200,00.');
      valores.push([k.id, v]);
    }
    setSalvando(true);
    setErro(null);
    try {
      await db.transacao(async () => {
        for (const [id, v] of valores) await gravarOrcamento(db, id, v);
      });
      await avisar();
      router.back();
    } catch (e) {
      setErro('Não foi possível salvar: ' + (e instanceof Error ? e.message : String(e)));
      setSalvando(false);
    }
  };

  return (
    <Tela titulo="Orçamentos" semNav direita={<Botao texto="Fechar" tipo="secundario" aoTocar={() => router.back()} />}>
      <T v="pequeno">Quanto você quer gastar por mês em cada categoria. Deixe em branco para não acompanhar.</T>
      {sug.dados?.length && q.dados ? (
        <Cartao>
          <Botao
            texto="Sugerir pela média dos últimos meses"
            tipo="secundario"
            aoTocar={() => {
              const vazias = q.dados!.filter((k) => !textoDe(k).trim());
              const novas = Object.fromEntries(vazias.flatMap((k) => { const x = sug.dados!.find((y) => y.categoria_id === k.id); return x ? [[k.id, dinheiro(x.sugerido).replace('R$', '').trim()]] : []; }));
              setDigitado((a) => ({ ...a, ...novas }));
              setSugeriu(Object.keys(novas).length ? Object.keys(novas).length + ' categorias preenchidas. Ajuste e salve.' : 'Nenhuma categoria vazia com gasto nos últimos meses.');
            }}
          />
          <T v="pequeno">{sugeriu ?? 'Preenche só os campos vazios com a sua média de gasto ' + (sug.dados[0].meses === 1 ? 'do último mês fechado' : 'dos últimos ' + sug.dados[0].meses + ' meses fechados') + ', arredondada para cima de 10 em 10 reais. Nada é salvo até você tocar em Salvar.'}</T>
        </Cartao>
      ) : null}
      <Leitura q={q}>
        {(cats) => (
          <Cartao style={{ gap: 14 }}>
            {cats.map((k) => (
              <View key={k.id} style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 12 }}>
                <Ladrilho icone={k.icone} tinta={k.cor} />
                <View style={{ flex: 1 }}>
                  <Campo rotulo={k.nome} value={textoDe(k)} onChangeText={(t) => setDigitado((a) => ({ ...a, [k.id]: t }))} keyboardType="decimal-pad" placeholder="sem orçamento" />
                </View>
              </View>
            ))}
          </Cartao>
        )}
      </Leitura>
      {erro ? (
        <Cartao style={{ borderColor: cor.neg }}>
          <T v="forte">{erro}</T>
        </Cartao>
      ) : null}
      <Botao texto="Salvar orçamentos" aoTocar={() => void salvar()} ocupado={salvando} desativado={!q.dados} />
    </Tela>
  );
}
