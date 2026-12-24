import { router } from 'expo-router';
import { View } from 'react-native';

import { cor } from '@/tema/cores';
import { Botao, Cartao, T, Tela } from '@/ui/base';
import { PRIVACIDADE } from '@/ui/privacidade';

export default function Privacidade() {
  const secoes: { titulo: string; blocos: typeof PRIVACIDADE }[] = [];
  for (const b of PRIVACIDADE) {
    if (b.tipo === 'titulo') continue;
    if (b.tipo === 'secao' || !secoes.length) secoes.push({ titulo: b.tipo === 'secao' ? b.texto : '', blocos: b.tipo === 'secao' ? [] : [b] });
    else secoes[secoes.length - 1].blocos.push(b);
  }
  return (
    <Tela titulo="Privacidade" semNav direita={<Botao texto="Fechar" tipo="secundario" aoTocar={() => router.back()} />}>
      {secoes.map((s, i) => (
        <Cartao key={i}>
          {s.titulo ? (
            <T v="forte" accessibilityRole="header">
              {s.titulo}
            </T>
          ) : null}
          {s.blocos.map((b, j) =>
            b.tipo === 'item' ? (
              <View key={j} style={{ flexDirection: 'row', gap: 8 }}>
                <T v="pequeno" style={{ color: cor.destaque }}>
                  •
                </T>
                <T v="pequeno" style={{ flex: 1, lineHeight: 19 }}>
                  {b.texto}
                </T>
              </View>
            ) : (
              <T key={j} v="pequeno" style={{ lineHeight: 19 }}>
                {b.texto}
              </T>
            ),
          )}
        </Cartao>
      ))}
    </Tela>
  );
}
