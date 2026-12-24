# Perfil

Um perfil é um arquivo JSON com o jeito de uma pessoa organizar as finanças. Ela importa em
Ajustes → Do seu jeito → Importar perfil. O arquivo fica com a pessoa; o app público não traz
perfil de ninguém, e nenhum perfil real entra neste repositório.

```json
{
  "formato": "financeiro-pessoal-perfil",
  "versao": 1,
  "nome": "Exemplo",
  "categorias": [{ "nome": "Terapia", "tipo": "despesa" }, { "nome": "Do Beltrano", "tipo": "neutro" }],
  "contas": [{ "final": "9999", "nome": "Cartão do Beltrano", "minha": false }],
  "regras": [
    { "contem": "pix recebido", "categoria": "Do Beltrano", "sentido": "entrada", "reserva": true },
    { "contem": "ciclano", "categoria": "Compras", "trata": "abate" },
    { "contem": "doutora exemplo", "categoria": "Terapia" }
  ],
  "orcamentos": [{ "categoria": "Terapia", "valor": 1000 }],
  "excecoes": [{ "data": "2026-12-18", "valor": 500, "contem": "beltrano", "categoria": "Receita", "trata": "receita" }]
}
```

- `categorias.tipo`: `despesa`, `receita` ou `neutro` (fora de receita e de despesa).
- `contas`: pelo final de 4 dígitos. `minha: false` tira a conta ou o cartão de todos os totais.
- `regras.contem`: trecho da descrição, sem diferença de maiúsculas e acentos, mínimo de 3 letras.
- `regras.sentido`: `entrada` ou `saida`; sem ele, vale para os dois.
- `regras.trata`: `abate` (entrada que diminui a despesa da categoria: reembolso), `receita` ou `neutro`.
- `regras.valores`: lista de valores em reais; a regra só vale para eles (ex.: `[60, 120]`). Com valores, `contem` pode faltar.
- `regras.onde`: `conta` ou `cartao`; sem ele, vale para os dois.
- O trecho é procurado na descrição e no nome de quem está do outro lado, sem contar pontuação.
- `regras.reserva`: só vale quando nenhuma outra regra bate.
- Entre regras que batem, vence a de descrição igual, depois o trecho mais longo, depois a que tem sentido, depois a que tem valor.
- `excecoes`: correção pontual de uma movimentação, por data, valor (negativo para saída) e trecho. Vence qualquer regra.
- `valor` em reais, com ponto decimal.

Importar é tudo ou nada, e importar duas vezes não duplica. Categoria citada pelo nome precisa
existir no app ou estar em `categorias`.
