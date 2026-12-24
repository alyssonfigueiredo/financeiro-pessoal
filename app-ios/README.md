# Financeiro Pessoal para iOS

App nativo (Expo / React Native, TypeScript) nascido da versão web deste repositório. Vive só nesta pasta: nada fora de `app-ios/` foi alterado.

## Princípios

- Sem servidor nosso, sem conta, sem telemetria. A única chamada de rede é para `api.pluggy.ai`, com as credenciais do Pluggy Passport da própria pessoa.
- Client ID e Client Secret ficam só no Keychain, atrás de biometria, sem sair do aparelho (`src/seguranca/cofre.ts`).
- SQLite local é a fonte da verdade, com migrações versionadas (`src/core/db/migracoes.ts`).
- Todo total abre as movimentações que o formam.
- Sem sincronização em segundo plano: a chave só é liberada com a pessoa presente.

## Estrutura

- `src/core`: regras puras, sem React: banco, consultas, cliente Pluggy, sincronização, classificação, cópia de segurança, avisos. Roda igual no app (expo-sqlite) e nos testes (node:sqlite).
- `src/app`: telas (expo-router). `src/ui`, `src/tema`: componentes e cores.
- `src/dados`: ligação entre telas, banco e sincronização.
- `testes`: Jest. `ferramentas/conferir-web.mjs`: percorre o app inteiro em navegador contra uma Pluggy simulada.
- `docs/privacidade.md`: texto da página de privacidade (a tela do app é gerada dele).

## Conferir

```bash
npm install
```

```bash
npx tsc --noEmit && npx expo lint && npx jest
```

```bash
npx expo export -p web && node ferramentas/conferir-web.mjs
```

## Rodar no iPhone

Precisa de build de desenvolvimento (Keychain com biometria não funciona no Expo Go), feito com EAS e conta Apple Developer paga. Os perfis estão em `eas.json`. No seu computador, dentro de `app-ios/`:

```bash
npx eas-cli login
```

```bash
npx eas-cli device:create
```

```bash
npx eas-cli build --profile development --platform ios
```

O primeiro build pergunta o identificador do app (bundle identifier) e grava em `app.json`. Depois de instalar pelo link que o EAS mostra:

```bash
npx expo start --dev-client
```

Publicação na App Store depende de autorização do dono do projeto e da Pluggy.

## O que ainda não existe

- Backup automático em iCloud/CloudKit e divisão de despesas via CloudKit (não há módulo Expo oficial; exige código nativo e Mac).
- Widget e Atalhos (exigem alvos nativos).
- Lançamento manual de movimentações.
