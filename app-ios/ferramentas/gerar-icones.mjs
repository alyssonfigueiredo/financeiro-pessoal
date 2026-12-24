// Gera src/ui/icones.ts a partir dos ícones da versão genérica (src/25-visual.js),
// para os dois apps usarem o mesmo traço. Uso: node ferramentas/gerar-icones.mjs
import fs from 'node:fs';
const fonte = fs.readFileSync(new URL('../../src/25-visual.js', import.meta.url), 'utf8');
const bloco = fonte.match(/const ICONES = \{([\s\S]*?)\n\};/)[1];
const icones = new Function('return {' + bloco + '}')();
const linhas = Object.entries(icones).map(([k, v]) => '  ' + JSON.stringify(k) + ': ' + JSON.stringify(v) + ',');
fs.writeFileSync(
  new URL('../src/ui/icones.ts', import.meta.url),
  '// Gerado por ferramentas/gerar-icones.mjs a partir de src/25-visual.js. Não edite à mão.\n' +
    '// Traço em grade de 24 x 24.\nexport const ICONES = {\n' + linhas.join('\n') + '\n} as const;\n\nexport type NomeIcone = keyof typeof ICONES;\n',
);
console.log(linhas.length + ' ícones');
