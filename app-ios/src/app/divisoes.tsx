import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { dinheiro } from '@/core/dinheiro';
import { baixarPorPix, listarDivisoes, saldosPorPessoa, textoCobranca } from '@/core/divisao';
import { useConsulta, useDados } from '@/dados/Provedor';
import { cor } from '@/tema/cores';
import { CartaoDivisao } from '@/ui/Divisoes';
import { Botao, Cartao, Leitura, Secao, T, Tela, ValorGrande, Vazio, useOculto } from '@/ui/base';
import { compartilharTexto } from '@/ui/compartilhar';

/** Gastos divididos com quem não usa o app: quem deve quanto, cobrar e dar baixa. */
export default function Divisoes() {
  const { db, avisar } = useDados();
  const oculto = useOculto();
  const q = useConsulta(listarDivisoes, []);
  const [recado, setRecado] = useState<{ texto: string; erro?: boolean } | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const conferir = async () => {
    setOcupado(true);
    setRecado(null);
    try {
      const r = await baixarPorPix(db);
      await avisar();
      const baixas = r.baixadas.length ? r.baixadas.map((b) => b.pessoa + ' (' + dinheiro(b.valor_centavos) + ')').join(', ') + (r.baixadas.length === 1 ? ' pagou.' : ' pagaram.') : 'Nenhuma entrada no extrato bate com as partes em aberto.';
      setRecado({ texto: baixas + (r.ambiguas ? ' ' + r.ambiguas + (r.ambiguas === 1 ? ' parte tem' : ' partes têm') + ' mais de uma entrada possível: marque à mão.' : '') });
    } catch (e) {
      setRecado({ texto: e instanceof Error ? e.message : String(e), erro: true });
    } finally {
      setOcupado(false);
    }
  };

  return (
    <Tela titulo="Divisões" semNav direita={<Botao texto="Fechar" tipo="secundario" aoTocar={() => router.back()} />}>
      <Leitura q={q}>
        {(divisoes) => {
          const saldos = saldosPorPessoa(divisoes);
          const total = saldos.reduce((s, x) => s + x.deve_centavos, 0);
          if (divisoes.length === 0) return <Vazio icone="dividir" titulo="Nenhum gasto dividido" texto="Abra um gasto no Extrato e toque em “Dividir com outras pessoas”. Nos seus totais passa a contar só a sua parte." acao="Ir para o Extrato" aoTocar={() => router.replace('/extrato')} />;
          return (
            <>
              <Cartao>
                <T v="rotulo">{total > 0 ? 'Você tem a receber' : 'Tudo acertado'}</T>
                <ValorGrande c={total} tamanho={34} />
                <T v="pequeno">Soma das partes em aberto, listadas abaixo.</T>
              </Cartao>
              {recado ? (
                <Cartao style={{ borderColor: recado.erro ? cor.neg : cor.pos }}>
                  <T v="forte">{recado.texto}</T>
                </Cartao>
              ) : null}
              {saldos.length > 0 ? (
                <Secao titulo="Quem deve">
                  {saldos.map((s) => (
                    <Cartao key={s.pessoa}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                        <View style={{ flex: 1, gap: 2 }}>
                          <T v="forte">{s.pessoa}</T>
                          <T v="pequeno">
                            {s.abertas} {s.abertas === 1 ? 'parte em aberto' : 'partes em aberto'}
                          </T>
                        </View>
                        <T v="forte">{oculto ? '•••' : dinheiro(s.deve_centavos)}</T>
                      </View>
                      <Botao
                        texto={'Cobrar ' + s.pessoa.split(' ')[0]}
                        tipo="secundario"
                        icone="dividir"
                        aoTocar={() =>
                          void compartilharTexto(textoCobranca(s.pessoa, divisoes))
                            .then((r) => setRecado(r === 'copiado' ? { texto: 'Texto da cobrança copiado. Cole na conversa com ' + s.pessoa.split(' ')[0] + '.' } : null))
                            .catch(() => setRecado({ texto: 'Não foi possível abrir o compartilhamento.', erro: true }))
                        }
                      />
                    </Cartao>
                  ))}
                  <Botao texto="Conferir Pix recebidos" icone="entra" ocupado={ocupado} aoTocar={() => void conferir()} />
                  <T v="pequeno" style={{ lineHeight: 19 }}>
                    Procura no extrato uma entrada do mesmo valor, na data do gasto ou depois, com o primeiro nome da pessoa. Só dá baixa quando há uma única possível; essa entrada deixa de contar como receita.
                  </T>
                </Secao>
              ) : null}
              <Secao titulo={'Gastos divididos (' + divisoes.length + ')'}>
                {divisoes.map((d) => (
                  <CartaoDivisao key={d.id} d={d} comTitulo />
                ))}
              </Secao>
            </>
          );
        }}
      </Leitura>
    </Tela>
  );
}
