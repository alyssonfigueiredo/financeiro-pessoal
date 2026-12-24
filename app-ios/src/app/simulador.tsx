import { router } from 'expo-router';
import { useState } from 'react';

import { dinheiro, lerDinheiro } from '@/core/dinheiro';
import { simularParcelada, sobraMedia } from '@/core/planejar';
import { useConsulta, useDados } from '@/dados/Provedor';
import { cor } from '@/tema/cores';
import { Botao, Campo, Cartao, Leitura, T, Tela, ValorGrande } from '@/ui/base';

/** Quanto pesa uma compra parcelada no mês, contra a sobra média. Nada é gravado. */
export default function Simulador() {
  const { hoje } = useDados();
  const q = useConsulta((d) => sobraMedia(d, hoje), [hoje]);
  const [valor, setValor] = useState('');
  const [parcelas, setParcelas] = useState('10');
  const [juros, setJuros] = useState('');
  const v = lerDinheiro(valor);
  const n = /^\d{1,3}$/.test(parcelas.trim()) ? Number(parcelas) : NaN;
  const j = juros.trim() ? Number(juros.trim().replace(',', '.')) : 0;
  const valido = v !== null && v > 0 && n >= 1 && n <= 120 && Number.isFinite(j) && j >= 0 && j <= 30;
  const s = valido ? simularParcelada(v, n, j) : null;

  return (
    <Tela titulo="Simular parcelada" semNav direita={<Botao texto="Fechar" tipo="secundario" aoTocar={() => router.back()} />}>
      <Cartao style={{ gap: 14 }}>
        <Campo rotulo="Valor da compra" value={valor} onChangeText={setValor} keyboardType="decimal-pad" placeholder="3.000,00" />
        <Campo rotulo="Número de parcelas" value={parcelas} onChangeText={setParcelas} keyboardType="number-pad" maxLength={3} placeholder="10" />
        <Campo rotulo="Juros ao mês, em % (opcional)" value={juros} onChangeText={setJuros} keyboardType="decimal-pad" placeholder="0" ajuda="Vazio: parcelado sem juros." />
      </Cartao>
      {s ? (
        <Leitura q={q}>
          {(sobra) => {
            const depois = sobra ? sobra.media - s.parcela : null;
            return (
              <Cartao style={depois !== null && depois < 0 ? { borderColor: cor.neg } : undefined}>
                <T v="rotulo">{n} parcelas de</T>
                <ValorGrande c={s.parcela} tamanho={34} />
                <T v="pequeno">
                  Total {dinheiro(s.total)}
                  {s.juros > 0 ? ', sendo ' + dinheiro(s.juros) + ' de juros (parcelas iguais, tabela Price).' : ', sem juros.'}
                </T>
                {sobra ? (
                  <T v="forte" style={depois! < 0 ? { color: cor.neg } : undefined}>
                    {depois! >= 0 ? 'Sua sobra média de ' + dinheiro(sobra.media) + ' cairia para ' + dinheiro(depois!) + ' por mês.' : sobra.media > 0 ? 'A parcela é maior que a sua sobra média de ' + dinheiro(sobra.media) + ': faltariam ' + dinheiro(-depois!) + ' por mês.' : 'Você já fecha o mês no negativo, em média ' + dinheiro(-sobra.media) + '. A parcela aumentaria a falta.'}
                  </T>
                ) : (
                  <T v="pequeno">Sem mês fechado com dados, ainda não dá para comparar com a sua sobra.</T>
                )}
                {sobra ? <T v="pequeno">Sobra média {sobra.meses === 1 ? 'do último mês fechado' : 'dos últimos ' + sobra.meses + ' meses fechados'}: receitas menos despesas.</T> : null}
              </Cartao>
            );
          }}
        </Leitura>
      ) : (
        <T v="pequeno">Informe o valor e as parcelas (até 120). A simulação não grava nada.</T>
      )}
    </Tela>
  );
}
