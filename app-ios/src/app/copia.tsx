import * as Crypto from 'expo-crypto';
import { router } from 'expo-router';
import { useState } from 'react';

import { entregar, escolher } from '@/arquivos/io';
import { SENHA_MINIMA, cifrar, decifrar, exportarCSV, exportarJSON, mensagemDaCopia, restaurar } from '@/core/copia';
import { garantirCategorias } from '@/core/db/categorias-padrao';
import { useDados } from '@/dados/Provedor';
import { cor } from '@/tema/cores';
import { Botao, Campo, Cartao, Secao, T, Tela } from '@/ui/base';

const hojeNoNome = () => new Date().toISOString().slice(0, 10);

/** Exportação, cópia de segurança cifrada e restauração. */
export default function Copia() {
  const { db, avisar } = useDados();
  const [senha, setSenha] = useState('');
  const [repete, setRepete] = useState('');
  const [senhaAbrir, setSenhaAbrir] = useState('');
  const [arquivo, setArquivo] = useState<Uint8Array | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [recado, setRecado] = useState<{ texto: string; erro: boolean } | null>(null);

  const fazer = async (qual: string, acao: () => Promise<string>) => {
    setOcupado(qual);
    setRecado(null);
    try {
      setRecado({ texto: await acao(), erro: false });
    } catch (e) {
      setRecado({ texto: mensagemDaCopia(e), erro: true });
    } finally {
      setOcupado(null);
    }
  };

  const senhaOk = senha.length >= SENHA_MINIMA && senha === repete;

  return (
    <Tela titulo="Seus dados" semNav direita={<Botao texto="Fechar" tipo="secundario" aoTocar={() => router.back()} />}>
      <Secao titulo="Cópia de segurança cifrada">
        <Cartao>
          <T v="pequeno" style={{ lineHeight: 19 }}>
            Gera um arquivo com tudo o que está no app, cifrado com uma senha que só você sabe. Salve no iCloud Drive, em Arquivos, ou onde preferir. As credenciais do Passport não entram na cópia.
          </T>
          <Campo rotulo={'Senha da cópia (mínimo ' + SENHA_MINIMA + ' caracteres)'} value={senha} onChangeText={setSenha} secureTextEntry autoCapitalize="none" textContentType="newPassword" />
          <Campo rotulo="Repita a senha" value={repete} onChangeText={setRepete} secureTextEntry autoCapitalize="none" textContentType="newPassword" ajuda={repete && senha !== repete ? 'As senhas não são iguais.' : undefined} />
          <T v="pequeno" style={{ color: cor.aviso }}>
            Sem a senha a cópia não abre. Não existe recuperação: ninguém além de você tem essa senha.
          </T>
          <Botao
            texto="Gerar cópia cifrada"
            icone="escudo"
            desativado={!senhaOk}
            ocupado={ocupado === 'cifrada'}
            aoTocar={() =>
              void fazer('cifrada', async () => {
                const bytes = await cifrar(await exportarJSON(db), senha, (n) => Crypto.getRandomBytes(n));
                await entregar('financeiro-pessoal-' + hojeNoNome() + '.fpbackup', bytes, 'application/octet-stream');
                setSenha('');
                setRepete('');
                return 'Cópia gerada. Guarde o arquivo e a senha em lugares diferentes.';
              })
            }
          />
        </Cartao>
      </Secao>

      <Secao titulo="Restaurar uma cópia">
        <Cartao>
          <T v="pequeno" style={{ lineHeight: 19 }}>
            Substitui tudo o que está neste aparelho pelo conteúdo da cópia. Se a cópia não abrir ou estiver danificada, nada é alterado.
          </T>
          <Botao
            texto={arquivo ? 'Arquivo escolhido (' + Math.ceil(arquivo.length / 1024) + ' KB)' : 'Escolher arquivo'}
            tipo="secundario"
            icone="nuvem"
            aoTocar={() =>
              void escolher()
                .then((b) => b && setArquivo(b))
                .catch(() => setRecado({ texto: 'Não foi possível abrir o arquivo.', erro: true }))
            }
          />
          <Campo rotulo="Senha da cópia" value={senhaAbrir} onChangeText={setSenhaAbrir} secureTextEntry autoCapitalize="none" textContentType="password" />
          <Botao
            texto="Restaurar e substituir os dados"
            tipo="perigo"
            desativado={!arquivo || !senhaAbrir}
            ocupado={ocupado === 'restaurar'}
            aoTocar={() =>
              void fazer('restaurar', async () => {
                const r = await restaurar(db, await decifrar(arquivo!, senhaAbrir));
                await garantirCategorias(db);
                await avisar();
                setArquivo(null);
                setSenhaAbrir('');
                return 'Restaurado: ' + r.movimentacoes + ' movimentações em ' + r.contas + ' contas. Para voltar a atualizar com os bancos, conecte de novo em Ajustes.';
              })
            }
          />
        </Cartao>
      </Secao>

      <Secao titulo="Exportar para usar fora do app">
        <Cartao>
          <T v="pequeno" style={{ color: cor.aviso, lineHeight: 19 }}>
            Estes dois arquivos saem sem cifra: quem tiver o arquivo lê suas movimentações. Guarde em lugar seguro.
          </T>
          <Botao texto="Planilha (CSV) das movimentações" tipo="secundario" icone="baixar" ocupado={ocupado === 'csv'} aoTocar={() => void fazer('csv', async () => { await entregar('movimentacoes-' + hojeNoNome() + '.csv', await exportarCSV(db), 'text/csv'); return 'Planilha exportada.'; })} />
          <Botao texto="Tudo em JSON" tipo="secundario" icone="baixar" ocupado={ocupado === 'json'} aoTocar={() => void fazer('json', async () => { await entregar('financeiro-pessoal-' + hojeNoNome() + '.json', await exportarJSON(db), 'application/json'); return 'Arquivo JSON exportado.'; })} />
        </Cartao>
      </Secao>

      {recado ? (
        <Cartao style={{ borderColor: recado.erro ? cor.neg : cor.pos }}>
          <T v="forte">{recado.texto}</T>
        </Cartao>
      ) : null}
    </Tela>
  );
}
