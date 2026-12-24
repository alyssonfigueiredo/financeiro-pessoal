// Gera src/ui/privacidade.ts a partir de docs/privacidade.md, para a tela do
// app e a página pública terem sempre o mesmo texto.
import fs from 'node:fs';

const md = fs.readFileSync(new URL('../docs/privacidade.md', import.meta.url), 'utf8');
const blocos = [];
for (const linha of md.split('\n')) {
  const l = linha.trim();
  if (!l) continue;
  const limpo = (s) => s.replace(/\*\*/g, '').replace(/`/g, '');
  if (l.startsWith('# ')) blocos.push({ tipo: 'titulo', texto: limpo(l.slice(2)) });
  else if (l.startsWith('## ')) blocos.push({ tipo: 'secao', texto: limpo(l.slice(3)) });
  else if (l.startsWith('- ')) blocos.push({ tipo: 'item', texto: limpo(l.slice(2)) });
  else blocos.push({ tipo: 'texto', texto: limpo(l) });
}
fs.writeFileSync(
  new URL('../src/ui/privacidade.ts', import.meta.url),
  '// Gerado por ferramentas/gerar-privacidade.mjs a partir de docs/privacidade.md. Não edite à mão.\n' +
    "export const PRIVACIDADE: { tipo: 'titulo' | 'secao' | 'item' | 'texto'; texto: string }[] = " + JSON.stringify(blocos, null, 2) + ';\n',
);
console.log(blocos.length + ' blocos');
