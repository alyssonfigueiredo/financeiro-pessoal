# Racha Fácil, sua cópia

**[Baixar o arquivo do app (ZIP)](https://github.com/alyssonfigueiredo/financeiro-pessoal/releases/latest/download/financeiro-pessoal.zip)**

Baixe, descompacte e siga o passo a passo abaixo. Quem preferir pode usar o
botão verde **Code, Download ZIP** no topo desta página, que baixa o mesmo arquivo.

![Tela inicial do Financeiro](docs/tela-inicial.png)

## Jeito mais rápido: um clique, ou peça ao seu Muse

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/alyssonfigueiredo/financeiro-pessoal)

O botão publica o app na sua conta do Cloudflare. Depois siga os passos 2
a 6 abaixo para fechar o acesso, configurar as variáveis e conectar os bancos.

Se você usa o Muse, copie e cole isto para ele:

> Instala esse Financeiro para mim: https://github.com/alyssonfigueiredo/financeiro-pessoal
> Lê o README, roda o instalador, faz os passos do navegador e só me pede
> login, código e a autorização dos bancos. No fim, liga o Modo Muse e me
> manda o resumo do mês.

## Jeito rápido: instalador automático

Com o Node.js instalado, dentro da pasta descompactada:

```
python3 instalar.py
```

Ele pede seu e-mail, as chaves do Pluggy, um token temporário do
Cloudflare e, se você quiser, o token da atualização com um toque (abaixo),
cria o projeto e o banco, configura as variáveis secretas, publica o app e
fecha o acesso com o Cloudflare Access, só para o seu e-mail. Sobra só
conectar os bancos dentro do app, que o Open Finance exige ser você. Quem
preferir fazer tudo na mão segue o passo a passo abaixo.

Um painel financeiro pessoal que roda no seu iPhone (ou Android), com as
movimentações dos seus bancos entrando sozinhas. Cada pessoa instala a
**própria cópia**: os dados ficam no seu aparelho e no seu servidor, ninguém
mais vê. Não há mensalidade: Cloudflare e Meu Pluggy têm plano gratuito para
esse uso pessoal.

O que ele faz:

- Resumo do mês: receitas, despesas e saldo, clicáveis para abrir o detalhe
- Gastos por categoria contra orçamento, cada categoria clicável
- Movimentações com busca e filtros; toque numa para corrigir a categoria e
  o app aprende a regra para as próximas
- Cartões com compras do mês e parcelas futuras estimadas
- Lançamento manual, backup em JSON e funcionamento offline depois de instalado
- Regras gerais de classificação: pagamento de fatura, transferência entre
  suas contas e aplicação/resgate de investimento não contam como despesa;
  parcela de compra antiga não conta duas vezes

## O que você precisa

1. Uma conta gratuita no Cloudflare (dash.cloudflare.com)
2. Uma conta gratuita no Meu Pluggy (meu.pluggy.ai), com seus bancos
   conectados por lá (é o Open Finance oficial, somente leitura)
3. Cerca de 20 minutos

## Instalação

### 1. Publique o app no seu Cloudflare Pages

No painel do Cloudflare, **Workers & Pages, Create, Pages, Upload assets**.
Crie um projeto chamado `financeiro-pessoal` e envie os arquivos desta pasta
(`index.html`, `manifest.webmanifest`, `sw.js`, `icons/`, `_headers` e
`_worker.js`). Você ganha um endereço tipo `financeiro-pessoal-xxx.pages.dev`.

### 2. Feche o acesso só para você

Antes de usar, proteja o endereço com o Cloudflare Access, senão qualquer
pessoa com o link abre a tela do app:

**Zero Trust, Access, Applications, Add an application, Self-hosted**,
aponte para o domínio do projeto (e `*.seu-projeto.pages.dev` para os
previews), crie uma política **Allow** incluindo só o seu e-mail e ative o
login por código enviado ao e-mail (One-time PIN). Sessão de 30 dias é um
bom valor.

O servidor confere sozinho o token assinado pelo Access: no primeiro acesso
guarda a sua equipe e passa a exigi-lo. Se um dia trocar o nome da equipe no
Cloudflare, crie as variáveis `ACCESS_DOMINIO` (novo-nome.cloudflareaccess.com)
e `ACCESS_AUD` (o *Application Audience* da aplicação).

### 3. Crie o banco de dados da sincronização

**Workers & Pages, D1, Create database**, nome `financeiro-pessoal-db`.
Depois, no seu projeto Pages, **Settings, Functions, D1 database bindings**:
adicione o binding `DB` apontando para esse banco, em produção e preview.

### 4. Configure as variáveis

No projeto Pages, **Settings, Environment variables** (produção):

- `EMAIL_PERMITIDO`: o seu e-mail, o mesmo do Access
- `PLUGGY_CLIENT_ID` e `PLUGGY_CLIENT_SECRET`: como **Secret**, do passo 5
- Para a atualização com um toque (opcional): `CF_API_TOKEN` como **Secret**
  e as variáveis `CF_ACCOUNT_ID` e `CF_PAGES_PROJECT`, como explicado na
  seção Atualização com um toque

### 5. Crie sua aplicação no Pluggy

Em dashboard.pluggy.ai, crie uma aplicação (ex.: Financeiro Pessoal). Em
**Customização, Conectores**, habilite o conector **MeuPluggy**: é ele que
traz, de graça, as contas que você já conectou no Meu Pluggy. Não escolha
banco direto nem Sandbox. Copie o Client ID e o Client Secret para as
variáveis do passo 4. O secret não deve ir para chat, e-mail nem arquivo:
só para a variável secreta.

### 6. Instale no iPhone

Abra o endereço do app no Safari, entre com o código do e-mail, toque em
**Compartilhar, Adicionar à Tela de Início**. Abra pelo ícone novo, toque em
**Começar** e em **Conectar meus bancos**, depois em **Conectar Meu Pluggy**,
e autorize cada conta. Depois toque em **Atualizar pelos bancos agora**.

Pronto: o app atualiza sozinho ao abrir, no máximo a cada 12 horas.

## Atualização

Desde a v2.0.23 a atualização tem duas partes:

- **A tela do app chega sozinha, sem token.** Ao abrir, a sua cópia mostra
  a tela da release oficial mais nova, lida direto deste repositório
  público (com cache no Cloudflare). Basta fechar e reabrir o app. Não
  precisa de token, de conta no GitHub nem de deploy. O login do Access, os
  dados, as conexões, as variáveis e as senhas não mudam: o código da tela
  já é público, e tudo o que é seu continua na sua conta do Cloudflare.
- **O servidor da cópia ainda precisa ser publicado** quando uma versão
  mexe nele (`servidor_minimo` no `versao.json`). Enquanto isso, a sua
  cópia continua na tela que combina com o servidor dela, e a página Você
  avisa. Para publicar, rode o instalador da versão nova
  (`python3 instalar.py`, na mesma cópia, sem apagar nada) ou use a
  atualização com um toque abaixo.

Se o GitHub estiver fora do ar, ou o arquivo da release não conferir com a
versão, a cópia abre a tela instalada, como antes. Em **Você,
Atualização do app** dá para travar a tela na versão atual e soltar
depois; nas Automações, voltar à versão anterior. Quem mantém o repositório
consegue voltar a tela de todo mundo mudando a `tag` no `versao.json`.

**Para quem mantém:** numa versão que muda o `_worker.js`, suba
`servidor_minimo` para a versão nova. Os testes falham se o servidor mudou
e o `servidor_minimo` ficou para trás.

**O que isso muda na confiança:** quem publica uma release neste
repositório passa a mudar a tela de todas as cópias na próxima vez que
elas abrirem, sem a pessoa tocar em nada. Uma release com erro chega a
todos ao mesmo tempo. Se preferir decidir quando atualizar, trave a tela
em Você, Atualização do app.

**Quem instalou antes da v2.0.23** precisa de uma última publicação do
servidor (instalador ou botão Atualizar agora). Depois dela, as mudanças
só de tela chegam sozinhas.

### Atualização com um toque do servidor (opcional)

Com o token ativado, quando uma versão mexer no servidor o app publica
sozinho ao abrir, ou com um toque em **Atualizar agora**: a sua cópia baixa
os arquivos da release oficial e publica o deploy ela mesma. Dados,
conexões com os bancos, variáveis e senhas ficam como estão. Depois,
feche e reabra o app.

Para ligar, uma única vez (o instalador automático já oferece):

1. No Cloudflare, **My Profile, API Tokens, Create Token**, crie um token
   restrito à sua conta com duas permissões: **Account, Cloudflare Pages,
   Edit** (publicar a versão nova) e **Account, Access: Apps and Policies,
   Edit** (desde a v2.0.13, para o app criar sozinho as liberações do
   webhook do Compartilhado e do Modo Muse quando faltarem). Esse token não
   lê seus dados financeiros nem mexe no banco.

   **Risco da segunda permissão:** quem tiver esse token consegue mudar o
   Cloudflare Access da sua conta, inclusive abrir o app sem login. O
   código do app só cria, pelo nome, as duas aplicações separadas de Bypass
   da lista fixa (`api/muse/compartilhado/webhook` e, com Modo Muse,
   `api/muse`); nunca altera nem apaga outra aplicação, nunca toca na
   aplicação principal nem nas políticas dela, e registra o que fez em Dividir, Pessoas e grupos. O token fica só como secret do projeto. Se preferir
   não dar essa permissão, crie as liberações na mão (veja Compartilhado).
2. No seu projeto Pages, **Settings, Variables and secrets** (produção),
   guarde o token como **Secret** com o nome `CF_API_TOKEN` e crie as
   variáveis `CF_ACCOUNT_ID` (o ID da sua conta do Cloudflare) e
   `CF_PAGES_PROJECT` (o nome do projeto, ex.: `financeiro-pessoal`).
3. Publique uma vez para as variáveis valerem (rodar o instalador de novo
   serve, ou um deploy pelo painel). Daí em diante, atualizar é um toque em Você, Atualização do app.

O token fica só como secret no seu projeto: ele nunca aparece no app, no
código nem nas respostas do servidor. Se um dia quiser desligar, apague a
variável `CF_API_TOKEN` e revogue o token no Cloudflare; o app volta a
avisar da versão nova sem o botão, e você atualiza pelo instalador ou
pedindo ao seu Muse.

## Segurança e privacidade

- Nenhum dado financeiro vai no código: o histórico fica no aparelho e as
  movimentações sincronizadas, no seu banco D1
- A API só responde para o e-mail configurado, atrás do Access
- O Pluggy acessa suas contas em modo somente leitura pelo Open Finance;
  você pode revogar quando quiser no Meu Pluggy ou no seu banco
- Faça backup de tempos em tempos em **Você, Backup e exportação**: apagar o
  app apaga os dados do aparelho
- O Client Secret do Pluggy expira em cerca de 180 dias: quando vencer,
  gere outro no Dashboard, atualize a variável secreta e publique de novo

## Sem conectar bancos

Também funciona só com lançamento manual e importação de backup. Nesse caso
dá para pular os passos 3 a 5 e publicar só os arquivos do app.

## Modo Muse (opcional)

Se você usa o Muse, seu assistente pessoal de IA da Meta, dá para ligar o
Muse ao seu Financeiro. Ele passa a ler seu resumo do mês, sugerir categoria
para o que caiu em Outros, criar regras de classificação com a sua aprovação
e te mandar resumo de gastos e avisos. As regras pessoais que ele aprende
ficam na memória do seu Muse e no seu servidor, não no código do app.

Para ligar:

1. No projeto Pages, **Settings, Environment variables**, crie a variável
   secreta `MUSE_TOKEN` com uma senha longa e aleatória inventada por você
   (32 caracteres ou mais). Não compartilhe essa chave com ninguém além do
   seu Muse, pelo cofre de credenciais dele.
2. No Cloudflare Access, crie uma **segunda aplicação separada**, apontando
   só para o caminho `api/muse` do domínio de produção, com uma política
   **Bypass**. É o token que protege essa porta. Nunca coloque o Bypass na
   mesma aplicação do app: ele libera a aplicação inteira, inclusive a tela
   inicial, sem login. O instalador automático já cria as duas aplicações
   separadas.
3. Abra o app uma vez e sincronize, para ele enviar o estado classificado
   ao servidor. Depois disso ele mantém o estado atualizado a cada
   sincronização.
4. No seu Muse, peça para conectar no seu Financeiro informando o endereço
   do app. Ele vai usar estes endereços, sempre com o cabeçalho
   `Authorization: Bearer SUA_CHAVE`:
   - `GET /api/muse/resumo?mes=2026-12` — receitas, despesas, saldo,
     gastos por categoria e orçamentos do mês
   - `GET /api/muse/movimentacoes?mes=2026-12&categoria=outros` —
     movimentações filtradas por mês, categoria e tipo
   - `GET /api/muse/regras` — regras de classificação já criadas
   - `POST /api/muse/regras` com `{"padrao":"trecho da descrição",
     "category":"mercado","kind":"expense"}` — cria uma regra; o app aplica
     na próxima abertura ou sincronização

Exemplos do que pedir ao seu Muse depois de ligado: "resume meus gastos do
mês", "o que caiu em Outros e deveria ter categoria?", "cria uma regra:
compra nesse cartão é do meu irmão, marca como neutro", "me avisa de manhã
se alguma categoria estourar o orçamento".

## Vários aparelhos

O que você lança, corrige, apaga ou planeja passa para os outros aparelhos
logados com o seu e-mail, pelo seu próprio banco D1. Sincroniza ao abrir, ao
voltar para o app e logo depois de cada alteração. Se o mesmo item for mudado
nos dois ao mesmo tempo, vale a alteração sincronizada por último.

## Automações e categorias (v1.8)

- **Categorias suas**: em Você, Categorias, crie categoria com nome, cor
  e orçamento mensal, renomeie, mude cor/orçamento ou exclua. Excluir move
  as movimentações para Outros, com confirmação. Categoria nova aparece na
  hora nos seletores, filtros, tela inicial e regras.
- **Avisos na tela inicial**: duplicata provável, cobrança repetida,
  assinatura que aumentou, orçamento perto ou acima do limite, conta a
  pagar vencendo e fatura fechando/vencendo quando o cartão tem dia de
  fechamento/vencimento informado. Cada aviso pode ser ignorado. São avisos
  dentro do app; não há notificação push, porque isso exigiria um serviço
  externo novo.
- **Previsão até o fim do mês**: saldo atual menos o ritmo de gasto, as
  recorrentes detectadas ainda não vistas e as contas a pagar, com faixa.
  Não inventa receita.
- **Resumo da semana** na tela inicial e, no Modo Muse, em
  `GET /api/muse/resumo-semanal`, com maiores gastos, alertas e previsão.
- **Classificação que aprende**: ao corrigir uma movimentação, o app oferece
  aplicar às parecidas, mostra quantas mudaram e permite desfazer em Você, Automações e alertas. Pessoas recorrentes no Pix aparecem como sugestão, nunca como
  reclassificação silenciosa.
- **Conta a pagar pelo boleto**: cole o texto do e-mail ou boleto em Você, Automações e alertas; o app tenta achar valor, vencimento e descrição e você confirma.
  Foto de comprovante pode ficar anexada ao lançamento manual; o app não lê
  a foto (sem OCR), os campos continuam manuais.
- **Backup automático semanal**: ao sincronizar, uma vez por semana, o app
  guarda uma cópia datada no seu D1 e mantém as últimas 8. Listar e restaurar fica em Você, Automações e alertas, com confirmação antes de substituir os dados
  do aparelho.
- **Atualização automática**: a tela chega sozinha ao abrir, sem token,
  com aviso discreto quando mudou. Quando uma versão mexe no servidor e o
  token está ativado, o app publica o servidor em segundo plano. Em
  Você dá para travar a tela, desligar a publicação automática e voltar
  à versão anterior. Se uma publicação falhar, ele espera um dia antes de
  tentar de novo. Sem o token, nada trava: a página Você diz como publicar
  pelo instalador.
- **Webhook do Pluggy (opcional)**: cadastre no Pluggy a URL mostrada em
  Você, Automações e alertas, `https://SEU-APP.pages.dev/api/webhook/pluggy`. Ao receber o
  evento, o servidor sincroniza as conexões já vinculadas, com trava de
  2 minutos entre disparos. Limite honesto: o corpo do evento não é usado
  nem confiado; ele só dispara a sincronização. Para exigir segredo, guarde
  `PLUGGY_WEBHOOK_SECRET` como secret no Pages e envie o mesmo valor no
  cabeçalho `x-webhook-secret` ou em `?segredo=` na URL cadastrada. Sem
  webhook cadastrado, nada muda: sincroniza ao abrir e pelo botão.
- **Tour guiado**: no primeiro acesso, um tour curto destaca os elementos
  reais da tela, com avançar, voltar e pular. Depois de concluído ou pulado
  ele não aparece de novo; dá para rever em Você, Tour e ajuda.

## Planejamento (v1.9)

Em **Planejar**, e com cartões na tela inicial:

- **Metas**: nome, valor alvo, prazo e já guardado; o app calcula o aporte
  mensal, mostra progresso e previsão de conclusão. Aporte manual em Planejar ou marcando uma movimentação como aporte de meta.
- **Simulador de compra parcelada**: valor, parcelas, entrada e mês inicial;
  mostra impacto mês a mês comparado à previsão de saldo, sem lançar nada.
  Se confirmar, vira contas a pagar previstas.
- **Calendário financeiro**: vencimentos de contas, fechamento e vencimento
  de cartão informados, parcelas futuras, recorrentes previstas e salário
  previsto por cadastro manual ou padrão detectado no extrato.
- **Relatório mensal**: comparativo com o mês anterior, maiores mudanças por
  categoria, maiores gastos e três sugestões por regras claras a partir dos
  dados. No Modo Muse, `GET /api/muse/relatorio-mensal?mes=AAAA-MM`.
- **Gasto fora do padrão**: despesa muito acima da mediana da categoria
  aparece na tela inicial, com ignorar e correção pela movimentação.
- **Previsão de fatura**: com o dia de fechamento informado, soma o ciclo
  atual, parcelas que entram e projeta o fechamento; alerta se passar do
  limite que você definir em Planejar.
- **Orçamento sugerido**: média dos últimos três meses por categoria + 10%,
  com a base do cálculo visível; aplicar tudo ou por categoria, sempre com
  confirmação.
- **Fechamento do mês**: conferência de pendências (Outros, duplicatas,
  contas vencidas) e marca de mês fechado apenas como registro, sem travar
  edição posterior.
- **Exportação**: planilha do mês em CSV compatível com Excel e relatório
  imprimível pelo navegador, para salvar em PDF.
- **Modo viagem**: destino, datas e teto total/diário; gasto por dia,
  restante e dias acima do teto na tela inicial. Câmbio é manual, informado
  por você; o app não busca cotação externa.
- **Divisão de despesa**: toque numa despesa, abra Editar categoria, meta ou apagar,
  toque em Dividir com quem não usa o app e informe as pessoas; o texto e o
  link de cobrança ficam prontos em Planejar, Divisões de despesa. Pix
  recebido compatível baixa a divisão; se houver mais de um candidato do
  mesmo valor, nada baixa sozinho e o app avisa a ambiguidade.

## Compartilhado (v2.0)

Divida gastos com outra pessoa que também usa o Financeiro, tipo Splitwise,
sem servidor central: os dois apps conversam direto um com o outro.

1. Na aba **Dividir**, toque em **Pessoas e grupos**, escreva seu nome e toque em **Gerar
   código para mandar**. Mande o código para a outra pessoa. Vale 24 horas
   e uma vez só.
2. A outra pessoa cola o código no app dela, em Dividir, Pessoas e grupos, e
   toca em **Parear com esse código**. Pronto: os dois ficam ligados.
3. Toque num gasto em **Extrato** e escolha a pessoa em **Dividir com**.
   Divisão igual é o padrão; dá para ajustar a parte da outra pessoa.
   O app dela recebe o aviso sozinho e registra a parte dela.
4. Os dois veem o **saldo líquido**, quem deve para quem, e o histórico.
   O texto do acerto fica pronto para copiar. Quando o Pix do acerto
   entrar na conta de quem recebe, a baixa é automática dos dois lados;
   se houver ambiguidade, nada baixa sozinho.
5. **Grupo de viagem**: junte pessoas pareadas com um teto. Gasto dividido
   no grupo entra igual para todos, com total, gasto por dia e saldo.
6. **Desparear** revoga o pareamento e para os avisos; o histórico local
   continua.

**Liberação do webhook no Access (obrigatória para parear).** O aviso de
um app para o outro chega em `api/muse/compartilhado/webhook`, de servidor
para servidor, sem login. Por isso esse caminho precisa de uma aplicação
própria no Cloudflare Access com política **Bypass**, incluindo Everyone,
separada da aplicação do app. O instalador cria essa aplicação
sozinho, com ou sem Modo Muse, e desde a v2.0.13 a atualização automática
também cria quando faltar, se o token dela tiver a permissão de Access. Quem instalou na mão: Zero Trust, Access,
Applications, Add an application, Self-hosted, nome Financeiro Pessoal
Compartilhado, domínio do seu app e caminho `api/muse/compartilhado/webhook`,
política Bypass com Everyone. Quem já tem o bypass do Modo Muse em
`api/muse` já está coberto. Sem essa liberação, o aviso cai na tela de
login e não chega; desde a v2.0.12 o app não conta isso como pareado, o
Conferir pareamento mostra o passo pronto para mandar à outra pessoa e o
próprio app avisa quando é ele que está barrando.

Privacidade: só atravessa o gasto que você marcar como dividido, com
descrição, valor, data e partes. Nada de extrato, conta ou cartão. Os
avisos são assinados com um segredo do pareamento guardado só no servidor
de cada um; aviso repetido é ignorado e, se o outro app estiver fora, fica
na fila e reenvia sozinho, com estado visível na aba Dividir. No Modo Muse,
`GET /api/muse/compartilhado` traz parceiros, pendências, grupos e
histórico para o Muse avisar; o resumo semanal também inclui as
pendências compartilhadas.

### Telas novas, ajuste de gasto e leitor de cupom (v2.0.19)

Visual novo, com tema escuro, claro ou automático (em Você, Aparência). A
barra de baixo passa a ter cinco abas: Início, Extrato, Cartões, Planejar e
Dividir. Os antigos Ajustes viraram a página **Você**, aberta pelo botão no
canto de cima do Início. O botão de lançar fica no Início (Lançar) e
flutuando no Extrato e em Cartões.

Em **Dividir**, o topo mostra um número só (a receber, a pagar ou tudo
acertado), cada pessoa tem um perfil e os gastos aparecem em cartões: em
aberto, por mês e histórico. Tocar num gasto abre a ficha. Quem recebeu o
gasto pode **Pedir ajuste** ou **Recusar**, com motivo; quem lançou pode
**Corrigir o valor** ou **Cancelar gasto**. Gasto que já entrou em acerto
não muda: lance a diferença como gasto novo. Os dois precisam estar na
v2.0.19 ou mais nova.

**Ler cupom ou nota**: cole o texto do cupom (ou use o Escanear Texto do
iPhone na caixa) e o app separa itens e valores, no aparelho, sem serviço
de fora. Marque de quem é cada item; desconto e taxa de serviço entram na
proporção. Confira a lista antes de dividir: a leitura depende do texto.

Também nesta versão: erro de atualização e de pareamento diz o motivo e o
que fazer, quem gera o código de pareamento vê a outra pessoa aparecer
sozinha, e tocar duas vezes em Dividir não lança o gasto em dobro.

### Acertos, grupos, parcelas e janelas (v2.0.23)

- **Já paguei** avisa o app da outra pessoa e baixa a dívida dos dois lados
  (os dois na v2.0.23; com app antigo do outro lado, vale só no seu até a
  pessoa tocar em Recebi). Pagamento acima do devido fica como crédito e
  abate o próximo gasto.
- **Pix de valor diferente do saldo**: o app não baixa sozinho, pergunta em
  Dividir se é acerto. O app acha o Pix pelo nome da pessoa na descrição.
- **Grupo de três ou mais**: quem recebe um gasto de grupo vê quantas
  pessoas o grupo tem e com quem falta parear, e só divide no grupo depois
  de parear com todos. O centavo que sobra da divisão fica com quem pagou.
- **Gasto dividido conta só a sua parte** nos totais do mês, nas categorias
  e no orçamento. O Extrato segue com o valor cheio e mostra "sua parte".
  O Pix que acerta esse gasto vira neutro, não receita. Vale para o que for
  dividido a partir desta versão; o que já estava dividido não muda.
- **Parcelas do cartão**: em Você, Automações e alertas, a opção "Contar
  cada parcela do cartão no mês da fatura" faz toda parcela entrar como
  despesa do mês em que aparece. Vem desligada, como era antes.
- **Nome novo** (v2.0.38): o app passa a se chamar Racha Fácil na tela, no título e
  nas mensagens. Repositório, projeto no Cloudflare, endereço e dados não mudam.
  No iPhone, o nome embaixo do ícone só muda adicionando à Tela de Início de novo.
- **Vincular a divisão a uma compra** (v2.0.37): em Dividir, o valor digitado à mão
  pode ser ligado a uma movimentação do cartão ou da conta (busca por nome, conta
  ou valor). A compra fica marcada como dividida e só a sua parte conta no mês.
- **Cupom com desconto por item** (v2.0.36): o item sai com o preço final mesmo
  quando a câmera perde o valor dele, joga os valores para a linha de baixo ou
  erra uma letra de "Desconto"; o item de cima não é mais alterado por engano.
- **Leitor de cupom com foto ruim** (v2.0.35): ignora a sujeira que a câmera lê na
  borda do papel, entende desconto por item, tira "1 UN" do nome, corrige dígito
  trocado quando o unitário fecha com o total e cruza as três leituras da foto.
- **Token colado com espaço** (v2.0.34): o servidor ignora espaço e quebra de linha
  nas pontas do `CF_API_TOKEN`, e a mensagem do erro 401 lembra que secret trocado
  só vale depois de publicar de novo.
- **Investimentos por instituição** (v2.0.34): tocar no cartão de investimentos
  vira o cartão e mostra quanto está em cada lugar; outro toque volta ao total.
- **Saldos sem depender de toque** (v2.0.33): se o servidor ainda não tem saldo do
  banco ao abrir, o app sincroniza sozinho; se mesmo assim não vier, aparece um
  cartão "Saldo das contas" para buscar na hora e ver o motivo.
- **Foto e grupo sem espera** (v2.0.33): quando o outro lado atualiza, a foto e o
  grupo que estavam esperando chegam na abertura seguinte do app. O recado de
  falha antiga de atualização some quando o servidor já está em dia.
- **Acertar só o grupo** (v2.0.32): na tela da pessoa, dá para registrar o
  pagamento só de um grupo (a viagem), sem mexer nas outras contas entre os dois.
  Precisa do app atualizado dos dois lados; senão é recusado e nada é registrado.
- **Painel de saldos** (v2.0.32): no visual dos cartões, com o saldo de cada conta
  e o total investido; é lido ao abrir o app.
- **Foto de quem divide com você** (v2.0.32): a foto do perfil vai sozinha, em
  miniatura, para as pessoas pareadas, e aparece no lugar da inicial; trocar ou
  remover a foto atualiza do outro lado. O aviso de grupo criado passa a tentar de
  novo quando o outro lado ainda está numa versão antiga. Mexe no servidor.
- **Grupo aparece para todos** (v2.0.31): criar um grupo em Dividir já avisa as
  pessoas dele; antes o grupo só aparecia do outro lado depois do primeiro gasto.
  Mexe no servidor: os dois lados precisam estar com o servidor atualizado.
- **Salário por portabilidade** (v2.0.30): crédito que o banco marca como "mesma
  titularidade" só é neutro quando existe o débito correspondente em outra conta
  conectada; sem esse par (portabilidade de salário, 13º), entra como receita.
- **Investimentos** (v2.0.29): o painel de saldos ganha um cartão com o total
  investido que o banco conectado informa (saldo líquido, somado por instituição),
  separado do total em contas. Mexe no servidor: atualize o servidor uma vez.
- **Vistoria** (v2.0.28): com o cartão contando no vencimento, os gráficos por dia e a
  previsão de parcelas seguem o mesmo mês do total; o app abre no mês mais recente
  que já chegou; o olho fechado cobre todo valor do Início; saldo que o banco não
  confirma há mais de 10 dias sai do painel; resposta incompleta do servidor de
  divisão não derruba as telas.
- **Leitor de cupom** (v2.0.27): a foto é preparada antes da leitura (tira sombra e
  reflexo) e lida de até três jeitos; nota fiscal com ordem e código do produto
  não confunde mais código com quantidade nem imposto aproximado com item;
  "Limpar tudo" e "Apagar tudo e começar de novo" zeram o que estava guardado.
- **Saldos** (v2.0.27): o Início mostra o saldo que o banco informa em cada conta
  sincronizada e um cartão com o total; fatura de cartão aparece à parte e não
  entra no total. Precisa do servidor desta versão.
- **Mês em que cada coisa conta** (v2.0.27), em Você, Automações, desligado por padrão:
  compra do cartão no mês em que a fatura vence (com o dia de vencimento do cartão,
  digitado, lido da fatura em PDF ou foto, ou informado pelo banco) e salário
  recebido até o 5º dia útil contando no mês anterior.
- **Ocultar parcelas futuras estimadas** (v2.0.26): em Você, Aparência, tira de
  Cartões o total somado das parcelas a vencer; o gráfico mês a mês continua.
  A escolha fica salva e a atualização automática respeita.
- Avisos, confirmações e perguntas usam uma janela do próprio app, e toda
  janela tem um botão de fechar no topo. O ícone acompanha o visual novo.

### Parcelas e receitas (correção da v2.0)

Parcela de compra antiga (2/10, 3/6...) não entra de novo na despesa do
mês: a compra já contou quando foi feita. Isso vale mesmo quando o banco
não manda os metadados da parcela: o app lê a parcela da descrição
(PARC 03/10, PARCELA 3 DE 10, 03/10 no fim) e usa tipo de pagamento e data
da compra quando o Pluggy entrega. Compra parcelada nova, a parcela 1,
conta uma vez no mês da compra. Crédito em conta corrente conta como
receita por padrão, exceto transferência entre suas contas, pagamento de
fatura, aplicação ou resgate e empréstimo. Na tela inicial, o cartão
**Como o mês é composto** abre a mesma conta do topo em linhas: receitas,
saídas de despesa, menos estornos e créditos dentro das despesas, igual às
despesas suas e ao saldo. Gasto de terceiro fica em linha própria, fora das
suas despesas. Movimento neutro aparece separado em entradas, saídas e
diferença, sem somar tudo como gasto, porque transferência entre contas e
aplicação/resgate fazem o mesmo dinheiro girar várias vezes.

### Totais e duplicatas (correção da v2.0.1)

Duplicata provável só avisa com evidência forte: mesma cobrança em minutos
próximos ou a mesma cobrança vinda de fontes diferentes, como banco e
importação. Pedágio, Pix, recarga e compra repetida comum no mesmo dia, em
horários diferentes, não avisam. Sem horário do banco, valor e data iguais
não bastam. Tocar em Ignorar guarda o padrão daquela cobrança repetida.

### Pareamento sem tela morta (correção da v2.0.2)

Ao tocar em Parear, o botão mostra "Aguarde, pareando..." na hora. Se faltar
seu nome ou o código, o campo é destacado, a tela rola até ele e um aviso
visível diz o próximo passo. O código pode ser colado com espaços, quebras
de linha ou como link completo com `?parear=`. Erro de pareamento aparece
em aviso visível com o que fazer em seguida, por exemplo pedir um código
novo quando o código não é reconhecido.

Se um lado mostrar a pessoa pareada e o outro não, abra Dividir, Pessoas e grupos: o estado recarrega do servidor sem cache e o app confere o
pareamento sozinho, recriando o registro que faltar sem código novo. O botão
**Conferir pareamento** faz a mesma conferência na hora e mostra o resultado.

### Tour guiado (v2.0.8)

Botões do tour com o mesmo tamanho e destaque sempre sobre o item mostrado,
mesmo em seção recolhida ou no fim da página.

### Ajustes de layout (v2.0.7)

Botão de lançar centralizado mesmo com aba a mais, folha de lançamento
alinhada no iPhone, tela Dividir começa pelo pareamento e descrições longas
não quebram o layout.

### Novo layout e divisão na movimentação (v2.0.6)

Visual novo, com o botão de lançar no centro da barra e Ajustes no topo, e a
aba **Planejar**. Toque num gasto para dividir ali mesmo; a tela **Dividir**
mostra quem deve para quem. Lançamentos e planejamento passam a sincronizar
entre seus aparelhos, e o app passa a conferir o login do Cloudflare Access.

### Valores e atualização (correção da v2.0.3)

A reclassificação automática só mexe em movimentação automática vinda do
banco. Histórico importado e correção manual nunca são reclassificados.
Transferência entre contas próprias, aplicação, resgate, pagamento de
fatura e parcela antiga são neutros: giro entre contas não vira receita
nem despesa gigante. Quem já tinha valores bagunçados pela regra anterior
tem o reparo automático ao fechar e abrir o app, sem perder correção
manual. O cartão "Como o mês é composto" mostra só receitas, despesas,
saldo e neutros fora da conta; o detalhamento fica atrás de Ver detalhes.

A conferência de versão nova lê o arquivo `versao.json` do repositório,
sem depender da API pública do GitHub, cujo limite sem autenticação
devolvia erro e prendia a atualização automática. Se a conferência
falhar, o app tenta de novo depois, em silêncio.
