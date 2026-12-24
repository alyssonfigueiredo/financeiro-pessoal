import { TabList, TabSlot, TabTrigger, Tabs, type TabTriggerSlotProps } from 'expo-router/ui';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { cor } from '@/tema/cores';
import { Icone } from '@/ui/Icone';

const ABAS = [
  { nome: 'index', href: '/', rotulo: 'Início', icone: 'home' },
  { nome: 'extrato', href: '/extrato', rotulo: 'Extrato', icone: 'lista' },
  { nome: 'cartoes', href: '/cartoes', rotulo: 'Cartões', icone: 'cartao' },
  { nome: 'planejamento', href: '/planejamento', rotulo: 'Planejar', icone: 'alvo' },
  { nome: 'ajustes', href: '/ajustes', rotulo: 'Ajustes', icone: 'ajustes' },
] as const;

function BotaoAba({ icone, rotulo, isFocused, onPress, onLongPress }: TabTriggerSlotProps & { icone: string; rotulo: string }) {
  return (
    <Pressable onPress={onPress} onLongPress={onLongPress} accessibilityRole="tab" accessibilityLabel={rotulo} accessibilityState={{ selected: !!isFocused }} style={StyleSheet.flatten([e.aba, isFocused && e.abaAtiva])}>
      <Icone nome={icone} tamanho={22} tinta={isFocused ? cor.destaque : cor.tinta2} />
      <Text style={{ fontSize: 11, fontWeight: '600', color: isFocused ? cor.tinta : cor.tinta2 }} numberOfLines={1}>
        {rotulo}
      </Text>
    </Pressable>
  );
}

/** Navegação flutuante em pílula, como na versão genérica. */
export default function Abas() {
  const margens = useSafeAreaInsets();
  return (
    <Tabs>
      <View style={{ flex: 1, backgroundColor: cor.fundo }}>
        <TabSlot />
      </View>
      <TabList asChild>
        <View style={StyleSheet.flatten([e.pilula, { bottom: Math.max(margens.bottom, 10) }])} accessibilityRole="tablist">
          {ABAS.map((a) => (
            <TabTrigger key={a.nome} name={a.nome} href={a.href} asChild>
              <BotaoAba icone={a.icone} rotulo={a.rotulo} />
            </TabTrigger>
          ))}
        </View>
      </TabList>
    </Tabs>
  );
}

const e = StyleSheet.create({
  pilula: {
    position: 'absolute', left: 12, right: 12, maxWidth: 480, alignSelf: 'center', flexDirection: 'row', gap: 2, padding: 6, borderRadius: 30,
    borderWidth: 1, borderColor: cor.linha2, backgroundColor: 'rgba(18,21,27,0.94)',
    shadowColor: '#000', shadowOpacity: 0.42, shadowRadius: 18, shadowOffset: { width: 0, height: 14 }, elevation: 12,
  },
  aba: { flex: 1, height: 54, borderRadius: 24, alignItems: 'center', justifyContent: 'center', gap: 5 },
  abaAtiva: { backgroundColor: cor.destaqueSuave },
});
