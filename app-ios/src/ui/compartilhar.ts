import * as Clipboard from 'expo-clipboard';
import { Platform, Share } from 'react-native';

/** Abre a folha de compartilhamento do iOS com o texto. Onde não existe, copia. Devolve o que aconteceu. */
export async function compartilharTexto(texto: string): Promise<'compartilhado' | 'copiado'> {
  if (Platform.OS !== 'web') {
    try {
      await Share.share({ message: texto });
      return 'compartilhado';
    } catch {
      // cai para a cópia
    }
  }
  await Clipboard.setStringAsync(texto);
  return 'copiado';
}
