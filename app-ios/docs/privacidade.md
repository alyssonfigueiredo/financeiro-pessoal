# Privacidade do Financeiro Pessoal

Última revisão: dezembro de 2026.

## Em uma frase

Seus dados financeiros ficam no seu iPhone. Nós não temos servidor, não temos conta de usuário e não recebemos nenhum dado seu.

## O que o app guarda, e onde

- **Movimentações, contas, cartões, categorias, orçamentos, metas e preferências:** em um banco de dados SQLite dentro do app, no seu aparelho.
- **Client ID e Client Secret do Pluggy Passport:** só no Keychain do iOS, protegidos por Face ID ou Touch ID, marcados para não sair deste aparelho (não entram em backup do iCloud nem migram para outro iPhone). Nunca são gravados no banco de dados, em registro de erro ou em arquivo de exportação.

## Com quem o app fala pela internet

Com um endereço só: `api.pluggy.ai`, da Pluggy, para ler os dados bancários que **você** autorizou no Pluggy Passport, usando as **suas** credenciais. A conversa é direta entre o seu iPhone e a Pluggy. O tratamento dos dados pela Pluggy segue a política de privacidade dela.

O botão “Abrir o Passport” abre o site da Pluggy no navegador. Fora isso, o app não acessa nenhum outro endereço.

## O que o app não faz

- Não cria conta, não pede e-mail, não pede senha nossa.
- Não coleta estatística de uso, não tem rastreador, não tem anúncio.
- Não vende, não compartilha e não envia seus dados para nós nem para terceiros.
- Não atualiza em segundo plano: só com o app aberto por você.

## Notificações

São locais: calculadas e agendadas no próprio aparelho, sem servidor de notificação. O texto não traz valores em dinheiro.

## Exportação e cópia de segurança

Só acontecem quando você pede. A cópia de segurança é cifrada com uma senha que só você conhece (XChaCha20-Poly1305, chave derivada por scrypt); sem a senha ninguém abre o arquivo, nem nós. A planilha (CSV) e o JSON saem sem cifra, e o app avisa disso antes. Você escolhe onde salvar.

## Como apagar tudo

Em Ajustes, “Apagar tudo” remove o banco de dados, as preferências e as credenciais do Keychain. Apagar o app do iPhone faz o mesmo com o banco de dados. Para encerrar o acesso do lado da Pluggy, revogue o acesso via API no Pluggy Passport.

## Código aberto

O código do app é público. Qualquer pessoa pode conferir o que está escrito aqui.
