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
