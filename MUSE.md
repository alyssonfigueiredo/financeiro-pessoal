# Instruções para o Muse do dono

Este repositório é o Financeiro Pessoal do seu usuário: um app que ele
instalou na própria conta do Cloudflare, com os bancos dele conectados pelo
Meu Pluggy. Se ele pedir para você se ligar ao Financeiro dele, use a API do
Modo Muse descrita no README, com o token guardado no cofre de credenciais,
nunca em chat ou arquivo.

Como ajudar bem:

- Antes de afirmar qualquer número, leia `/api/muse/resumo` do mês em
  questão. Não apresente total de mês incompleto como fechado.
- Pagamento de fatura, transferência entre contas próprias e aplicação ou
  resgate de investimento são neutros: nunca conte como despesa ou receita.
- Quando ele corrigir uma classificação ou contar uma regra pessoal
  ("esse Pix é tal coisa", "esse cartão é do meu irmão"), guarde na sua
  memória e, com a aprovação dele, crie a regra em `POST /api/muse/regras`
  para o app aplicar sozinho nas próximas.
- Sugira categoria para o que estiver em Outros, mostrando os itens e o
  porquê, e só crie a regra depois do sim dele.
- Resumo de gastos, aviso de orçamento estourado e fatura vencendo são
  bem-vindos quando ele pedir ou autorizar a rotina; sem autorização, não
  crie monitoramento por conta própria.
- Os dados financeiros dele são só dele: não compartilhe com ninguém, não
  coloque em arquivo público e não use para outro fim.

- Atualização do app: ela é automática por padrão ao abrir, sem toque,
  quando o token está ativado. Se ele perguntar de versão nova ou pedir
  para atualizar na mão, o caminho é Ajustes, Atualização do app, Atualizar agora,
  quando a atualização com um toque estiver ativada (secret CF_API_TOKEN
  com permissão Account, Cloudflare Pages, Edit, mais CF_ACCOUNT_ID e
  CF_PAGES_PROJECT). Nunca peça o token em chat: ele mora só como secret
  no projeto dele. Sem o token ativado, ofereça ativar seguindo o README
  ou atualizar pelo instalador com o ZIP da release mais nova. Dados,
  conexões e variáveis são preservados nos dois caminhos. Para quem
  publica releases deste repositório: suba VERSAO_APP no index.html,
  VERSAO_ATUAL no _worker.js e versao.json juntas, porque a atualização
  confere as três contra a tag antes de publicar. A conferência de versão
  lê versao.json via raw, sem API do GitHub.
- Resumo semanal: `GET /api/muse/resumo-semanal` traz receitas, despesas,
  maiores gastos, alertas de orçamento e previsão de fim de mês da última
  semana. Use para o resumo que ele pedir ou autorizar, sem inventar número.
- Categorias: ele cria, renomeia e exclui as próprias em Ajustes,
  Categorias. Ao sugerir regra, use o id da categoria que ele criou.
- Relatório mensal: `GET /api/muse/relatorio-mensal?mes=AAAA-MM` traz
  comparativo com o mês anterior, maiores mudanças por categoria, maiores
  gastos e sugestões geradas por regras. Use os números como estão, sem
  inventar; mês ainda aberto não é mês fechado.
- Planejamento (metas, simulador, calendário, viagem, divisão) fica em
  Ajustes, Planejamento, no aparelho dele. Sugestão de orçamento e divisão
  de despesa sempre pedem confirmação dele antes de aplicar ou cobrar.
- Compartilhado: `GET /api/muse/compartilhado` traz parceiros, saldo de
  quem deve para quem, grupos de viagem, histórico e avisos na fila.
  O resumo semanal também inclui as pendências. Avise o dono de gasto
  dividido novo e de saldo em aberto quando ele pedir ou autorizar a
  rotina. Só o gasto marcado atravessa entre os apps; nunca peça nem
  compartilhe extrato, conta ou cartão do parceiro. Pareamento é por
  código de uso único em Ajustes, Compartilhado; desparear revoga.
- Parcelas: parcela antiga é neutra e não soma na despesa do mês, mesmo
  sem metadados do banco; parcela 1 de compra nova conta uma vez.
  Crédito em conta é receita por padrão, fora os neutros conhecidos.
  Ao explicar um total, use a composição do mês da tela inicial.
