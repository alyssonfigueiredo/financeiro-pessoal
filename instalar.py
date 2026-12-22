#!/usr/bin/env python3
"""Instalador do Financeiro Pessoal na sua conta do Cloudflare.

Uso:  python3 instalar.py
Ele pede seu e-mail e as chaves do Pluggy, cria o projeto no Cloudflare
Pages, o banco D1, configura as variáveis e publica o app. O que continua
manual, porque é decisão de segurança sua: fechar o acesso com o
Cloudflare Access (o script mostra o passo a passo no fim) e conectar os
bancos dentro do app.

Requer Node.js instalado (para o Wrangler, a ferramenta do Cloudflare).
Nenhuma chave é salva em arquivo: elas vão direto para as variáveis
secretas do Cloudflare.
"""
import getpass
import json
import secrets
import shutil
import subprocess
import sys

PROJETO = "financeiro-pessoal"
BANCO = "financeiro-pessoal-db"
SECO = "--dry-run" in sys.argv


def rodar(cmd, entrada=None, conferir=True):
    print("\n$ " + " ".join(cmd))
    if SECO:
        return ""
    r = subprocess.run(cmd, input=entrada, capture_output=True, text=True)
    if r.stdout:
        print(r.stdout.strip()[-2000:])
    if conferir and r.returncode != 0:
        print(r.stderr.strip()[-2000:], file=sys.stderr)
        raise SystemExit("Algo falhou no comando acima. Corrija e rode de novo; "
                         "o instalador pode ser repetido sem duplicar o que já existe.")
    return r.stdout


def wrangler(*args, entrada=None, conferir=True):
    return rodar(["npx", "--yes", "wrangler", *args], entrada=entrada, conferir=conferir)


def main():
    print("Financeiro Pessoal: instalador da sua cópia\n")
    if not shutil.which("npx") and not SECO:
        raise SystemExit("Instale o Node.js primeiro (nodejs.org) e rode de novo.")
    email = input("Seu e-mail (o mesmo que vai entrar no app): ").strip()
    pluggy_id = input("Pluggy Client ID (do dashboard.pluggy.ai): ").strip()
    pluggy_secret = getpass.getpass("Pluggy Client Secret (não aparece na tela): ").strip()
    usar_muse = input("Quer ligar o Modo Muse? (s/n): ").strip().lower().startswith("s")
    muse_token = secrets.token_urlsafe(32) if usar_muse else ""

    print("\n1. Entrando na sua conta do Cloudflare (abre o navegador)...")
    wrangler("login")

    print("\n2. Criando o projeto e o banco de dados...")
    wrangler("pages", "project", "create", PROJETO,
             "--production-branch", "main", conferir=False)
    saida = wrangler("d1", "create", BANCO, conferir=False)
    banco_id = ""
    for linha in saida.splitlines():
        if "database_id" in linha:
            banco_id = linha.split("=")[-1].strip().strip('"')
    if not banco_id and not SECO:
        lista = wrangler("d1", "list", "--json")
        for b in json.loads(lista or "[]"):
            if b.get("name") == BANCO:
                banco_id = b.get("uuid", "")
    if not banco_id and not SECO:
        raise SystemExit("Não consegui descobrir o ID do banco D1. Veja com: npx wrangler d1 list")

    print("\n3. Publicando o app...")
    if not SECO:
      with open("wrangler.toml", "w") as f:
        f.write(f'name = "{PROJETO}"\n'
                'compatibility_date = "2026-01-01"\n'
                'pages_build_output_dir = "."\n\n'
                '[[d1_databases]]\n'
                'binding = "DB"\n'
                f'database_name = "{BANCO}"\n'
                f'database_id = "{banco_id}"\n')
    wrangler("pages", "deploy", ".", "--project-name", PROJETO)

    print("\n4. Configurando as variáveis secretas...")
    for nome, valor in [("EMAIL_PERMITIDO", email),
                        ("PLUGGY_CLIENT_ID", pluggy_id),
                        ("PLUGGY_CLIENT_SECRET", pluggy_secret)] + \
                       ([("MUSE_TOKEN", muse_token)] if usar_muse else []):
        wrangler("pages", "secret", "put", nome, "--project-name", PROJETO,
                 entrada=valor + "\n")

    print("\n5. Publicando de novo, já com as variáveis...")
    wrangler("pages", "deploy", ".", "--project-name", PROJETO)

    print(f"""
Pronto. Agora os dois passos manuais, de segurança:

A. Feche o acesso só para você, no painel do Cloudflare:
   Zero Trust > Access > Applications > Add an application > Self-hosted,
   domínio do projeto {PROJETO} (o endereço .pages.dev que apareceu acima),
   política Allow incluindo só {email}, login por código no e-mail.
   {"Na mesma aplicação, adicione uma política Bypass só para o caminho api/muse (Modo Muse)." if usar_muse else ""}

B. Abra o endereço do app no Safari do iPhone, entre com o código do
   e-mail, Compartilhar > Adicionar à Tela de Início. Abra pelo ícone,
   toque em Começar agora e conecte seus bancos em Ajustes.
""")
    if usar_muse:
        print("Sua chave do Modo Muse (guarde no cofre do seu Muse, não compartilhe):")
        print(muse_token)


if __name__ == "__main__":
    main()
