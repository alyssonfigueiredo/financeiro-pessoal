// Monta o index.html único a partir de src/ (a atualização com um toque das
// cópias instaladas só baixa o index.html, por isso não há vários arquivos).
// Uso: node montar.mjs
import fs from 'node:fs';
const aqui = new URL('./', import.meta.url);
export function montar() {
  const ler = p => fs.readFileSync(new URL(p, aqui), 'utf8');
  const partes = fs.readdirSync(new URL('src/', aqui)).filter(n => n.endsWith('.js')).sort();
  return ler('src/base.html').replace('/*__CODIGO__*/\n', () => partes.map(n => ler('src/' + n)).join(''));
}
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  fs.writeFileSync(new URL('index.html', aqui), montar());
  console.log('index.html montado');
}
