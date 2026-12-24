// Versão de navegador, só para conferir as telas no desenvolvimento.

export async function entregar(nome: string, conteudo: string | Uint8Array, mime: string): Promise<void> {
  const url = URL.createObjectURL(new Blob([conteudo as BlobPart], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = nome;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function escolher(): Promise<Uint8Array | null> {
  return new Promise((resolver) => {
    const entrada = document.createElement('input');
    entrada.type = 'file';
    entrada.onchange = async () => {
      const f = entrada.files?.[0];
      resolver(f ? new Uint8Array(await f.arrayBuffer()) : null);
    };
    entrada.oncancel = () => resolver(null);
    entrada.click();
  });
}
