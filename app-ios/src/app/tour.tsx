import { router } from 'expo-router';
import { View } from 'react-native';

import { cor } from '@/tema/cores';
import { Botao, Cartao, Ladrilho, T, Tela } from '@/ui/base';

const PASSOS: { icone: string; titulo: string; texto: string; rota?: string; acao?: string }[] = [
  { icone: 'home', titulo: 'Início: quanto sobrou', texto: 'Entrou menos saiu, no mês. Toque em qualquer número para ver as movimentações que o formam. Pagamento de fatura e giro entre suas contas não contam: as compras já contaram.' },
  { icone: 'lista', titulo: 'Extrato: corrija o que estiver errado', texto: 'Abra uma movimentação e toque em Corrigir categoria. Marque para valer nas parecidas e o app aprende a regra.' },
  { icone: 'cartao', titulo: 'Contas e cartões do seu jeito', texto: 'Cartão adicional de outra pessoa ou conta conjunta: diga se entra nos seus totais.', rota: '/contas', acao: 'Abrir contas e cartões' },
  { icone: 'alvo', titulo: 'Planejar', texto: 'Orçamento por categoria, metas, contas a pagar, calendário, fechamento do mês e simulador de parcelada.', rota: '/orcamentos', acao: 'Definir orçamentos' },
  { icone: 'dividir', titulo: 'Dividir um gasto', texto: 'Abra o gasto e toque em Dividir com outras pessoas. Nos seus totais conta só a sua parte, e o app mostra quem ainda deve.', rota: '/divisoes', acao: 'Ver divisões' },
  { icone: 'mais', titulo: 'Dinheiro vivo', texto: 'O que não passa pelo banco você lança à mão.', rota: '/lancar', acao: 'Lançar agora' },
  { icone: 'olho', titulo: 'Seus dados ficam no aparelho', texto: 'Sem conta, sem servidor nosso. O olho no topo do Início esconde os valores. A cópia de segurança cifrada fica em Ajustes.' },
];

/** Como usar o app, em sete cartões. */
export default function Tour() {
  return (
    <Tela titulo="Como usar" semNav direita={<Botao texto="Fechar" tipo="secundario" aoTocar={() => router.back()} />}>
      {PASSOS.map((p) => (
        <Cartao key={p.titulo}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Ladrilho icone={p.icone} tinta={cor.destaque} />
            <T v="forte" style={{ flex: 1 }}>
              {p.titulo}
            </T>
          </View>
          <T v="pequeno" style={{ lineHeight: 19 }}>
            {p.texto}
          </T>
          {p.rota ? <Botao texto={p.acao!} tipo="secundario" aoTocar={() => router.replace(p.rota as never)} /> : null}
        </Cartao>
      ))}
    </Tela>
  );
}
