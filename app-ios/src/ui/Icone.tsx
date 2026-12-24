import Svg, { Path } from 'react-native-svg';

import { cor } from '@/tema/cores';
import { ICONES, type NomeIcone } from './icones';

export type { NomeIcone };

export function Icone({ nome, tamanho = 22, tinta = cor.tinta, traco = 1.8 }: { nome: string; tamanho?: number; tinta?: string; traco?: number }) {
  const d = (ICONES as Record<string, string>)[nome] ?? ICONES.etiqueta;
  return (
    <Svg width={tamanho} height={tamanho} viewBox="0 0 24 24" fill="none" accessibilityElementsHidden importantForAccessibility="no">
      <Path d={d} stroke={tinta} strokeWidth={traco} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}
