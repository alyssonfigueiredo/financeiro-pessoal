import { Pressable, View } from 'react-native';

import type { LinhaCategoria } from '@/core/consultas';
import { cor } from '@/tema/cores';
import { T } from './base';

/** Categorias em pílulas, uma marcada por vez. */
export function EscolhaCategoria({ categorias, marcada, aoEscolher }: { categorias: LinhaCategoria[]; marcada: string | null; aoEscolher: (k: LinhaCategoria) => void }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }} accessibilityRole="radiogroup">
      {categorias.map((k) => {
        const sim = marcada === k.id;
        return (
          <Pressable
            key={k.id}
            onPress={() => aoEscolher(k)}
            accessibilityRole="radio"
            accessibilityState={{ selected: sim }}
            accessibilityLabel={k.nome}
            style={{ minHeight: 44, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 22, borderWidth: 1, borderColor: sim ? cor.destaque : cor.linha, backgroundColor: sim ? cor.destaqueSuave : cor.s2 }}>
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: k.cor }} />
            <T v="pequeno" style={{ color: sim ? cor.destaque : cor.tinta }}>
              {k.nome}
            </T>
          </Pressable>
        );
      })}
    </View>
  );
}
