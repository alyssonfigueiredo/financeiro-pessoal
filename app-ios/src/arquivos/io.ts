import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

/**
 * Entrega um arquivo pela folha de compartilhamento do iOS (Salvar em Arquivos,
 * iCloud Drive, AirDrop...). O arquivo temporário é apagado em seguida.
 */
export async function entregar(nome: string, conteudo: string | Uint8Array, mime: string): Promise<void> {
  const arquivo = new File(Paths.cache, nome);
  if (arquivo.exists) arquivo.delete();
  arquivo.create();
  try {
    await arquivo.write(conteudo);
    await Sharing.shareAsync(arquivo.uri, { mimeType: mime, dialogTitle: nome });
  } finally {
    if (arquivo.exists) arquivo.delete();
  }
}

/** Abre o seletor de arquivos. Devolve null se a pessoa cancelar. */
export async function escolher(): Promise<Uint8Array | null> {
  const r = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, multiple: false });
  if (r.canceled || !r.assets?.length) return null;
  const arquivo = new File(r.assets[0].uri);
  try {
    return await arquivo.bytes();
  } finally {
    if (arquivo.exists) arquivo.delete();
  }
}
