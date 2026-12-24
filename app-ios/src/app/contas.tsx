import { router } from 'expo-router';
import { useState } from 'react';
import { Switch, View } from 'react-native';

import { confirmarConta, listarContas, renomearConta, type LinhaConta } from '@/core/consultas';
import { dinheiro } from '@/core/dinheiro';
import { useConsulta, useDados } from '@/dados/Provedor';
import { cor } from '@/tema/cores';
import { Botao, Campo, Cartao, Etiqueta, Leitura, T, Tela, Vazio, useOculto } from '@/ui/base';

const TIPO: Record<string, string> = { conta: 'Conta', cartao: 'Cartão de crédito', investimento: 'Investimento', manual: 'Conta manual' };

function Conta({ c }: { c: LinhaConta }) {
  const { db, avisar } = useDados();
  const oculto = useOculto();
  const [renomeando, setRenomeando] = useState(false);
  const [nome, setNome] = useState(c.nome);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const fazer = async (acao: () => Promise<void>) => {
    setOcupado(true);
    setErro(null);
    try {
      await acao();
      await avisar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    } finally {
      setOcupado(false);
    }
  };
  const cartao = c.tipo === 'cartao';
  const dentro = c.no_total === 1;

  return (
    <Cartao style={!c.confirmada ? { borderColor: cor.aviso } : undefined}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <T v="forte">{c.nome}</T>
          <T v="pequeno">
            {[TIPO[c.tipo] ?? c.tipo, c.instituicao].filter(Boolean).join(' · ')}
            {c.saldo_centavos !== null ? ' · ' + (cartao ? 'fatura em aberto ' : 'saldo ') + (oculto ? 'oculto' : dinheiro(c.saldo_centavos)) : ''}
          </T>
        </View>
        {!c.confirmada ? <Etiqueta texto="decida" tom="aviso" /> : null}
      </View>
      {c.motivo_revisao && !c.confirmada ? <T v="pequeno">{c.motivo_revisao}.</T> : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <T v="forte">{cartao ? 'As compras são minhas' : 'Conta nos meus totais'}</T>
          <T v="pequeno">
            {dentro
              ? cartao
                ? 'As compras deste cartão contam nas suas despesas.'
                : 'O saldo e as movimentações entram nos seus números.'
              : cartao
                ? 'Cartão de outra pessoa: as compras e a fatura dele não contam para você.'
                : 'Fica visível aqui, mas fora de todos os totais.'}
          </T>
        </View>
        <Switch value={dentro} disabled={ocupado} onValueChange={(v) => void fazer(() => confirmarConta(db, c.id, v))} accessibilityLabel={(cartao ? 'As compras são minhas: ' : 'Conta nos meus totais: ') + c.nome} trackColor={{ true: cor.destaque, false: cor.s3 }} thumbColor="#fff" />
      </View>
      {renomeando ? (
        <>
          <Campo rotulo="Nome que aparece no app" value={nome} onChangeText={setNome} maxLength={30} ajuda={c.nome_banco ? 'Deixe vazio para voltar ao nome do banco: ' + c.nome_banco + '.' : undefined} />
          <Botao texto="Salvar nome" ocupado={ocupado} aoTocar={() => void fazer(async () => { await renomearConta(db, c.id, nome); setRenomeando(false); })} />
          <Botao texto="Cancelar" tipo="secundario" desativado={ocupado} aoTocar={() => { setNome(c.nome); setRenomeando(false); }} />
        </>
      ) : (
        <Botao texto="Renomear" tipo="secundario" icone="lapis" aoTocar={() => { setNome(c.nome); setRenomeando(true); }} />
      )}
      {erro ? (
        <T v="pequeno" style={{ color: cor.neg }}>
          {erro}
        </T>
      ) : null}
    </Cartao>
  );
}

/** Cada conta e cartão: se entra nos totais e com que nome aparece. Muda a qualquer hora. */
export default function Contas() {
  const q = useConsulta(listarContas, []);
  return (
    <Tela titulo="Contas e cartões" semNav direita={<Botao texto="Fechar" tipo="secundario" aoTocar={() => router.back()} />}>
      <T v="pequeno" style={{ lineHeight: 19 }}>
        Você decide o que é seu. Dá para mudar a qualquer momento: os totais de todos os meses são refeitos na hora.
      </T>
      <Leitura q={q}>{(contas) => (contas.length === 0 ? <Vazio icone="banco" titulo="Nenhuma conta ainda" texto="As contas e os cartões aparecem aqui depois de conectar um banco." /> : <>{contas.map((c) => <Conta key={c.id + c.nome} c={c} />)}</>)}</Leitura>
    </Tela>
  );
}
