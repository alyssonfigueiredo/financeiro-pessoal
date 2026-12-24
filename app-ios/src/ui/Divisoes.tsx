import { useState } from 'react';
import { Switch, View } from 'react-native';

import { dataCurta } from '@/core/datas';
import { dinheiro } from '@/core/dinheiro';
import { apagarDivisao, marcarParte, type Divisao } from '@/core/divisao';
import { useDados } from '@/dados/Provedor';
import { cor } from '@/tema/cores';
import { Botao, Cartao, T, useOculto } from './base';

/** Uma divisão: quem deve quanto, com baixa de um toque. */
export function CartaoDivisao({ d, comTitulo }: { d: Divisao; comTitulo?: boolean }) {
  const { db, avisar } = useDados();
  const oculto = useOculto();
  const [apagando, setApagando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const v = (c: number) => (oculto ? '•••' : dinheiro(c));
  const fazer = (acao: () => Promise<void>) =>
    void acao()
      .then(avisar)
      .catch((e) => setErro(e instanceof Error ? e.message : String(e)));
  return (
    <Cartao>
      {comTitulo ? (
        <View style={{ gap: 2 }}>
          <T v="forte">{d.descricao}</T>
          <T v="pequeno">
            {dataCurta(d.data)} · total {v(d.total_centavos)} · sua parte {v(d.minha_centavos)}
          </T>
        </View>
      ) : (
        <>
          <T v="forte">Dividido com {d.partes.length === 1 ? d.partes[0].pessoa : d.partes.length + ' pessoas'}</T>
          <T v="pequeno">
            Total {v(d.total_centavos)}. Nos seus totais conta só a sua parte: {v(d.minha_centavos)}.
          </T>
        </>
      )}
      {d.partes.map((p) => (
        <View key={p.pessoa} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={{ flex: 1, gap: 2 }}>
            <T v="forte">
              {p.pessoa} · {v(p.valor_centavos)}
            </T>
            <T v="pequeno" style={{ color: p.quitada ? cor.pos : cor.tinta2 }}>
              {p.quitada ? (p.mov_quitacao_id ? 'Pagou: baixa pelo Pix recebido' : 'Pagou') : 'Ainda deve'}
            </T>
          </View>
          <Switch value={p.quitada === 1} onValueChange={(sim) => fazer(() => marcarParte(db, d.id, p.pessoa, sim))} accessibilityLabel={p.pessoa + ' já pagou ' + d.descricao} trackColor={{ true: cor.destaque, false: cor.s3 }} thumbColor="#fff" />
        </View>
      ))}
      {erro ? (
        <T v="pequeno" style={{ color: cor.neg }}>
          {erro}
        </T>
      ) : null}
      {apagando ? (
        <>
          <T v="pequeno" style={{ color: cor.neg }}>
            Desfazer a divisão? O gasto volta a contar inteiro nos seus totais.
          </T>
          <Botao texto="Sim, desfazer divisão" tipo="perigo" icone="lixo" aoTocar={() => fazer(() => apagarDivisao(db, d.id))} />
          <Botao texto="Cancelar" tipo="secundario" aoTocar={() => setApagando(false)} />
        </>
      ) : (
        <Botao texto="Desfazer divisão" tipo="secundario" aoTocar={() => setApagando(true)} />
      )}
    </Cartao>
  );
}
