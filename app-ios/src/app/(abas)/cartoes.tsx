import { router } from 'expo-router';
import { View } from 'react-native';

import { resumoCartoes, type ResumoCartao } from '@/core/consultas';
import { dataCurta, diasEntre, horaDe } from '@/core/datas';
import { descricaoBonita } from '@/core/texto';
import { useConsulta, useDados } from '@/dados/Provedor';
import { cor } from '@/tema/cores';
import { Icone } from '@/ui/Icone';
import { Barra, Cartao, Etiqueta, Leitura, Secao, T, Tela, Valor, ValorGrande, Vazio } from '@/ui/base';
import { FaixaEstado } from '@/ui/pecas';

function emDias(hoje: string, data: string) {
  const n = diasEntre(hoje, data);
  return n === 0 ? 'hoje' : n === 1 ? 'amanhã' : n > 0 ? 'em ' + n + ' dias' : 'há ' + -n + ' dias';
}

function UmCartao({ c }: { c: ResumoCartao }) {
  const { hoje, config } = useDados();
  const ocultarParcelas = config.ocultar_parcelas_futuras === '1';
  const usado = c.limite !== null && c.limiteDisponivel !== null ? c.limite - c.limiteDisponivel : null;
  return (
    <View style={{ gap: 12 }}>
      <View style={{ backgroundColor: cor.hero, borderRadius: 26, borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)', padding: 18, gap: 10 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <View style={{ flex: 1 }}>
            <T v="forte">{c.nome}</T>
            <T v="pequeno">{[c.bandeira, c.numero_mascarado].filter(Boolean).join(' · ')}</T>
          </View>
          <Icone nome="cartao" tinta={c.cor ?? cor.destaque} tamanho={28} />
        </View>
        <T v="rotulo">Fatura aberta</T>
        {c.faturaInformada !== null ? <ValorGrande c={c.faturaInformada} tamanho={36} /> : <ValorGrande c={c.comprasDoCiclo} tamanho={36} />}
        <T v="pequeno">
          {c.faturaInformada !== null
            ? 'Valor informado pelo banco' + (c.saldo_em ? ' às ' + horaDe(c.saldo_em) : '')
            : 'O banco não informa a fatura; este é o total das compras do ciclo.'}
        </T>
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          {c.fechaEm ? <Etiqueta texto={'Fecha ' + dataCurta(c.fechaEm) + ' · ' + emDias(hoje, c.fechaEm)} /> : <Etiqueta texto="Dia de fechamento não informado" tom="aviso" />}
          {c.venceEm ? <Etiqueta texto={'Vence ' + dataCurta(c.venceEm)} tom={diasEntre(hoje, c.venceEm) <= 3 ? 'aviso' : 'neutro'} /> : null}
        </View>
        <T v="pequeno">Fatura aberta ainda não é valor devido: só passa a ser cobrada depois do fechamento.</T>
      </View>

      {c.cicloDe && c.cicloAte ? (
        <Cartao
          rotulo="Compras do ciclo aberto. Abre a lista"
          aoTocar={() => router.push({ pathname: '/composicao', params: { tipo: 'ciclo-cartao', contaId: c.conta_id, de: c.cicloDe!, ate: c.cicloAte!, titulo: 'Compras do ciclo' } })}
          style={{ flexDirection: 'row', alignItems: 'center' }}>
          <View style={{ flex: 1, gap: 2 }}>
            <T v="forte">Compras do ciclo</T>
            <T v="pequeno">
              {c.qtdDoCiclo} lançamentos de {dataCurta(c.cicloDe)} até {dataCurta(c.cicloAte)}
            </T>
          </View>
          <Valor c={c.comprasDoCiclo} />
          <Icone nome="seta-d" tamanho={18} tinta={cor.tinta3} />
        </Cartao>
      ) : null}

      {c.limite !== null ? (
        <Cartao>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <T v="forte">Limite</T>
            <Valor c={c.limite} />
          </View>
          {usado !== null ? <Barra parte={usado} total={c.limite} tinta={c.cor ?? cor.destaque} /> : null}
          {c.limiteDisponivel !== null ? (
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <T v="pequeno">Disponível, informado pelo banco</T>
              <Valor c={c.limiteDisponivel} style={{ color: cor.tinta2 }} />
            </View>
          ) : null}
        </Cartao>
      ) : null}

      {c.parcelas.length > 0 && !ocultarParcelas ? (
        <Cartao>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <T v="forte">Parcelas a vencer</T>
            <Etiqueta texto="estimativa" tom="aviso" />
          </View>
          {c.parcelas.map((p) => (
            <View key={p.descricao + p.total} style={{ gap: 6 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10 }}>
                <T v="corpo" numberOfLines={1} style={{ flex: 1 }}>
                  {descricaoBonita(p.descricao)}
                </T>
                <Valor c={p.falta} />
              </View>
              <Barra parte={p.pagas} total={p.total} tinta={cor.tinta2} />
              <View style={{ flexDirection: 'row', gap: 4, alignItems: 'center', flexWrap: 'wrap' }}>
                <T v="pequeno">
                  {p.pagas} de {p.total} pagas · faltam {p.restantes} de
                </T>
                <Valor c={p.valor} style={{ fontSize: 13, color: cor.tinta2 }} />
              </View>
            </View>
          ))}
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', borderTopWidth: 1, borderTopColor: cor.linha, paddingTop: 10 }}>
            <T v="forte">Total a vencer</T>
            <Valor c={c.parcelasFuturasEstimadas} />
          </View>
          <T v="pequeno">Calculado pela última parcela vista de cada compra. Dá para ocultar em Ajustes.</T>
        </Cartao>
      ) : null}
    </View>
  );
}

export default function Cartoes() {
  const { hoje } = useDados();
  const q = useConsulta((d) => resumoCartoes(d, hoje), [hoje]);
  return (
    <Tela titulo="Cartões">
      <FaixaEstado />
      <Leitura q={q}>
        {(cartoes) =>
          cartoes.length === 0 ? (
            <Vazio icone="cartao" titulo="Nenhum cartão por aqui" texto="Quando um banco com cartão de crédito for conectado, a fatura aberta, o limite e as parcelas aparecem nesta tela." />
          ) : (
            <>
              {cartoes.map((c) => (
                <Secao key={c.conta_id} titulo={c.instituicao ?? 'Cartão'}>
                  <UmCartao c={c} />
                </Secao>
              ))}
            </>
          )
        }
      </Leitura>
    </Tela>
  );
}
