// Gerado por ferramentas/gerar-privacidade.mjs a partir de docs/privacidade.md. Não edite à mão.
export const PRIVACIDADE: { tipo: 'titulo' | 'secao' | 'item' | 'texto'; texto: string }[] = [
  {
    "tipo": "titulo",
    "texto": "Privacidade do Financeiro Pessoal"
  },
  {
    "tipo": "texto",
    "texto": "Última revisão: dezembro de 2026."
  },
  {
    "tipo": "secao",
    "texto": "Em uma frase"
  },
  {
    "tipo": "texto",
    "texto": "Seus dados financeiros ficam no seu iPhone. Nós não temos servidor, não temos conta de usuário e não recebemos nenhum dado seu."
  },
  {
    "tipo": "secao",
    "texto": "O que o app guarda, e onde"
  },
  {
    "tipo": "item",
    "texto": "Movimentações, contas, cartões, categorias, orçamentos, metas e preferências: em um banco de dados SQLite dentro do app, no seu aparelho."
  },
  {
    "tipo": "item",
    "texto": "Client ID e Client Secret do Pluggy Passport: só no Keychain do iOS, protegidos por Face ID ou Touch ID, marcados para não sair deste aparelho (não entram em backup do iCloud nem migram para outro iPhone). Nunca são gravados no banco de dados, em registro de erro ou em arquivo de exportação."
  },
  {
    "tipo": "secao",
    "texto": "Com quem o app fala pela internet"
  },
  {
    "tipo": "texto",
    "texto": "Com um endereço só: api.pluggy.ai, da Pluggy, para ler os dados bancários que você autorizou no Pluggy Passport, usando as suas credenciais. A conversa é direta entre o seu iPhone e a Pluggy. O tratamento dos dados pela Pluggy segue a política de privacidade dela."
  },
  {
    "tipo": "texto",
    "texto": "O botão “Abrir o Passport” abre o site da Pluggy no navegador. Fora isso, o app não acessa nenhum outro endereço."
  },
  {
    "tipo": "secao",
    "texto": "O que o app não faz"
  },
  {
    "tipo": "item",
    "texto": "Não cria conta, não pede e-mail, não pede senha nossa."
  },
  {
    "tipo": "item",
    "texto": "Não coleta estatística de uso, não tem rastreador, não tem anúncio."
  },
  {
    "tipo": "item",
    "texto": "Não vende, não compartilha e não envia seus dados para nós nem para terceiros."
  },
  {
    "tipo": "item",
    "texto": "Não atualiza em segundo plano: só com o app aberto por você."
  },
  {
    "tipo": "secao",
    "texto": "Notificações"
  },
  {
    "tipo": "texto",
    "texto": "São locais: calculadas e agendadas no próprio aparelho, sem servidor de notificação. O texto não traz valores em dinheiro."
  },
  {
    "tipo": "secao",
    "texto": "Exportação e cópia de segurança"
  },
  {
    "tipo": "texto",
    "texto": "Só acontecem quando você pede. A cópia de segurança é cifrada com uma senha que só você conhece (XChaCha20-Poly1305, chave derivada por scrypt); sem a senha ninguém abre o arquivo, nem nós. A planilha (CSV) e o JSON saem sem cifra, e o app avisa disso antes. Você escolhe onde salvar."
  },
  {
    "tipo": "secao",
    "texto": "Como apagar tudo"
  },
  {
    "tipo": "texto",
    "texto": "Em Ajustes, “Apagar tudo” remove o banco de dados, as preferências e as credenciais do Keychain. Apagar o app do iPhone faz o mesmo com o banco de dados. Para encerrar o acesso do lado da Pluggy, revogue o acesso via API no Pluggy Passport."
  },
  {
    "tipo": "secao",
    "texto": "Código aberto"
  },
  {
    "tipo": "texto",
    "texto": "O código do app é público. Qualquer pessoa pode conferir o que está escrito aqui."
  }
];
