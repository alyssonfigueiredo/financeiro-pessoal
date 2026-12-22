#!/usr/bin/env python3
"""Instalador do Financeiro Pessoal na sua conta do Cloudflare.

Uso:  python3 instalar.py
Ele pede seu e-mail e as chaves do Pluggy, cria o projeto no Cloudflare
Pages, o banco D1, configura as variáveis e publica o app. O que continua
manual só a autorização dos bancos dentro do app, que o Open Finance
exige ser feita pela própria pessoa.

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
import urllib.error
import urllib.request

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



def api_cf(token, metodo, caminho, corpo=None):
    """Chama a API do Cloudflare com o token temporário da pessoa."""
    if SECO:
        print(f"  [seco] {metodo} {caminho}")
        return {}
    req = urllib.request.Request(
        "https://api.cloudflare.com/client/v4" + caminho,
        method=metodo,
        headers={"Authorization": "Bearer " + token,
                 "Content-Type": "application/json"},
        data=json.dumps(corpo).encode() if corpo is not None else None)
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            dados = json.loads(r.read())
    except urllib.error.HTTPError as e:
        dados = json.loads(e.read() or b"{}")
        if not dados.get("success"):
            raise SystemExit(f"A API do Cloudflare recusou {metodo} {caminho}: "
                             f"{dados.get('errors')}. Confira o token e rode de novo.")
    return dados.get("result") or {}


def montar_apps_access(email, dominio, usar_muse):
    """Monta as aplicações do Access.

    São duas aplicações separadas de propósito: uma política bypass na
    mesma aplicação do app libera a aplicação inteira, inclusive a raiz,
    sem login. O bypass do Modo Muse mora numa aplicação própria, com
    destino só no caminho api/muse do domínio de produção, protegido
    pelo token no servidor.
    """
    apps = [{
        "name": "Financeiro Pessoal", "type": "self_hosted",
        "domain": dominio,
        "destinations": [{"type": "public", "uri": dominio},
                         {"type": "public", "uri": "*." + dominio}],
        "session_duration": "720h", "auto_redirect_to_identity": True,
        "policies": [{"name": "Só o dono", "decision": "allow",
                      "include": [{"email": {"email": email}}]}],
    }]
    # Webhook do Compartilhado: o app de quem pareou com você manda o aviso
    # assinado para este caminho, de servidor para servidor, sem login.
    # Sem o bypass, o aviso cai na tela de login do Access e não chega.
    # A assinatura do pareamento é quem protege. Sempre criada, com ou
    # sem Modo Muse; rodar o instalador de novo cria a que faltar.
    apps.append({
        "name": "Financeiro Pessoal Compartilhado", "type": "self_hosted",
        "domain": dominio + "/api/muse/compartilhado/webhook",
        "destinations": [{"type": "public",
                          "uri": dominio + "/api/muse/compartilhado/webhook"}],
        "session_duration": "720h", "auto_redirect_to_identity": False,
        "policies": [{"name": "Compartilhado (assinatura)", "decision": "bypass",
                      "include": [{"everyone": {}}]}],
    })
    if usar_muse:
        apps.append({
            "name": "Financeiro Pessoal Modo Muse", "type": "self_hosted",
            "domain": dominio + "/api/muse",
            "destinations": [{"type": "public",
                              "uri": dominio + "/api/muse"}],
            "session_duration": "720h", "auto_redirect_to_identity": False,
            "policies": [{"name": "Modo Muse (token)", "decision": "bypass",
                          "include": [{"everyone": {}}]}],
        })
    return apps


def configurar_access(token, email, dominio, usar_muse):
    """Fecha o app com Cloudflare Access: só o e-mail do dono entra."""
    contas = api_cf(token, "GET", "/accounts")
    if not contas and not SECO:
        raise SystemExit("Token sem conta do Cloudflare. Confira as permissões.")
    conta = contas[0]["id"] if contas else "conta"
    base = f"/accounts/{conta}/access"
    org = api_cf(token, "GET", base + "/organizations")
    if not org.get("auth_domain"):
        nome = email.split("@")[0].replace(".", "").replace("_", "") or "financeiro"
        org = api_cf(token, "POST", base + "/organizations",
                     {"name": "Financeiro Pessoal",
                      "auth_domain": nome + ".cloudflareaccess.com"})
    idps = api_cf(token, "GET", base + "/identity_providers")
    if not any(i.get("type") == "onetimepin" for i in (idps if isinstance(idps, list) else [])):
        api_cf(token, "POST", base + "/identity_providers",
               {"name": "Código por e-mail", "type": "onetimepin", "config": {}})
    existentes = api_cf(token, "GET", base + "/apps")
    existentes = existentes if isinstance(existentes, list) else []
    for corpo in montar_apps_access(email, dominio, usar_muse):
        existente = next((a for a in existentes
                          if a.get("name") == corpo["name"]), None)
        if existente:
            api_cf(token, "PUT", base + "/apps/" + existente["id"], corpo)
        else:
            api_cf(token, "POST", base + "/apps", corpo)
    return org.get("auth_domain", "")


def montar_env_atualizacao(configs, conta_id, projeto):
    """Mescla CF_ACCOUNT_ID e CF_PAGES_PROJECT nas variáveis do projeto,
    preservando variáveis, bindings e o resto da configuração existente.
    O token em si não entra aqui: ele vai como secret CF_API_TOKEN."""
    configs = json.loads(json.dumps(configs or {}))
    for ambiente in ("production", "preview"):
        cfg = configs.setdefault(ambiente, {})
        variaveis = cfg.setdefault("env_vars", {})
        variaveis["CF_ACCOUNT_ID"] = {"type": "plain_text", "value": conta_id}
        variaveis["CF_PAGES_PROJECT"] = {"type": "plain_text", "value": projeto}
    return configs


def configurar_variaveis_atualizacao(token, conta_id, projeto):
    """Grava CF_ACCOUNT_ID e CF_PAGES_PROJECT no projeto Pages, sem apagar
    variáveis, secrets ou bindings que já existam."""
    caminho = f"/accounts/{conta_id}/pages/projects/{projeto}"
    atual = api_cf(token, "GET", caminho)
    configs = montar_env_atualizacao(atual.get("deployment_configs"),
                                     conta_id, projeto)
    api_cf(token, "PATCH", caminho, {"deployment_configs": configs})


def main():
    print("Financeiro Pessoal: instalador da sua cópia\n")
    if not shutil.which("npx") and not SECO:
        raise SystemExit("Instale o Node.js primeiro (nodejs.org) e rode de novo.")
    email = input("Seu e-mail (o mesmo que vai entrar no app): ").strip()
    pluggy_id = input("Pluggy Client ID (do dashboard.pluggy.ai): ").strip()
    pluggy_secret = getpass.getpass("Pluggy Client Secret (não aparece na tela): ").strip()
    usar_muse = input("Quer ligar o Modo Muse? (s/n): ").strip().lower().startswith("s")
    print("\nPara fechar o acesso automaticamente, crie um token temporário em")
    print("dash.cloudflare.com, My Profile, API Tokens, Create Token, com as")
    print("permissões Account > Access: Apps and Policies > Edit e Account >")
    print("Access: Organizations, Identity Providers, and Groups > Edit.")
    print("Depois de instalar, você pode apagar esse token.")
    token_cf = getpass.getpass("Token do Cloudflare (Enter para pular e fazer na mão): ").strip()
    print("\nAtualização com um toque (opcional, recomendado): com um token")
    print("guardado como secret na sua cópia, o app avisa quando sair versão")
    print("nova e atualiza com um toque nos Ajustes, sem baixar ZIP nem rodar")
    print("o instalador de novo. Crie esse token em dash.cloudflare.com,")
    print("My Profile, API Tokens, Create Token, com duas permissões, só na")
    print("sua conta: Account > Cloudflare Pages > Edit e Account > Access:")
    print("Apps and Policies > Edit. A segunda deixa o app criar sozinho as")
    print("liberações do webhook do Compartilhado e do Modo Muse quando faltarem.")
    print("Diferente do token temporário acima, este fica guardado como secret")
    print("CF_API_TOKEN no seu projeto; ele não aparece no app nem no código.")
    print("Atenção: com essa permissão, quem tiver o token consegue mexer no")
    print("Access da conta. Guarde só como secret e revogue se desconfiar.")
    token_atualizacao = getpass.getpass(
        "Token de atualização (Enter para pular; dá para ativar depois): ").strip()
    conta_id = ""
    if token_atualizacao and not SECO:
        contas = api_cf(token_atualizacao, "GET", "/accounts")
        if not contas:
            raise SystemExit("O token de atualização não enxerga nenhuma conta. "
                             "Confira a permissão Account > Cloudflare Pages > Edit.")
        conta_id = contas[0]["id"]
        print("Conta do token de atualização: " + contas[0].get("name", conta_id))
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
                       ([("MUSE_TOKEN", muse_token)] if usar_muse else []) + \
                       ([("CF_API_TOKEN", token_atualizacao)] if token_atualizacao else []):
        wrangler("pages", "secret", "put", nome, "--project-name", PROJETO,
                 entrada=valor + "\n")

    if token_atualizacao:
        print("\n4b. Ligando a atualização com um toque...")
        if SECO:
            print("  [seco] gravaria CF_ACCOUNT_ID e CF_PAGES_PROJECT no projeto")
        else:
            configurar_variaveis_atualizacao(token_atualizacao, conta_id, PROJETO)
        print("Atualização com um toque ativa: o app avisa nos Ajustes quando")
        print("sair versão nova e atualiza com um toque, preservando seus dados.")

    print("\n5. Publicando de novo, já com as variáveis...")
    wrangler("pages", "deploy", ".", "--project-name", PROJETO)

    dominio = PROJETO + ".pages.dev"
    lista = wrangler("pages", "project", "list", "--json", conferir=False)
    try:
        for proj in json.loads(lista or "[]"):
            nome = proj.get("Project Name") or proj.get("name")
            dominios = proj.get("Project Domains") or proj.get("subdomain") or ""
            if nome == PROJETO and dominios:
                dominio = next((d.strip() for d in dominios.split(",")
                                if d.strip().endswith(".pages.dev")), dominio)
    except Exception:
        pass
    if token_cf:
        print("\n6. Fechando o acesso com o Cloudflare Access...")
        configurar_access(token_cf, email, dominio, usar_muse)
        print("Access configurado: só " + email + " entra, por código no e-mail.")
        print("Pode apagar o token temporário agora, se quiser.")
        print(f"""
Pronto. Falta só conectar os bancos:

Abra https://{dominio} no Safari do iPhone, entre com o código do
e-mail, Compartilhar > Adicionar à Tela de Início. Abra pelo ícone,
toque em Começar agora e conecte seus bancos em Ajustes.
""")
    else:
        print(f"""
Pronto. Agora os dois passos manuais, de segurança:

A. Feche o acesso só para você, no painel do Cloudflare:
   Zero Trust > Access > Applications > Add an application > Self-hosted,
   domínio {dominio}, política Allow incluindo só {email},
   login por código no e-mail.
   Depois crie uma SEGUNDA aplicação separada, só para o caminho
   {dominio}/api/muse/compartilhado/webhook, com política Bypass incluindo
   Everyone, para os avisos do Compartilhado chegarem.
   {"Crie também outra aplicação separada, só para o caminho " + dominio + "/api/muse, com política Bypass (Modo Muse)." if usar_muse else ""}
   Nunca coloque o Bypass na mesma aplicação do app: ele libera o app inteiro sem login.

B. Abra https://{dominio} no Safari do iPhone, entre com o código do
   e-mail, Compartilhar > Adicionar à Tela de Início. Abra pelo ícone,
   toque em Começar agora e conecte seus bancos em Ajustes.
""")
    if not token_atualizacao:
        print("Atualização com um toque ficou desligada. Para ligar depois:")
        print("crie um token com Account > Cloudflare Pages > Edit e Account >")
        print("Access: Apps and Policies > Edit, guarde como")
        print("secret CF_API_TOKEN no projeto e crie as variáveis CF_ACCOUNT_ID")
        print("e CF_PAGES_PROJECT em produção; publique uma vez para valer.")
        print("Os Ajustes do app também explicam o passo a passo.")
    if usar_muse:
        print("Sua chave do Modo Muse (guarde no cofre do seu Muse, não compartilhe):")
        print(muse_token)


if __name__ == "__main__":
    main()
