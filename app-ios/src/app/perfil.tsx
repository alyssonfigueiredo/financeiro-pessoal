import { router } from 'expo-router';
import { useState } from 'react';

import { escolher } from '@/arquivos/io';
import { aplicarPerfil, lerPerfil, resumoDoPerfil, type Perfil, type ResultadoPerfil } from '@/core/perfil';
import { useDados } from '@/dados/Provedor';
import { cor } from '@/tema/cores';
import { Botao, Campo, Cartao, T, Tela } from '@/ui/base';

const plural = (n: number, um: string, varios: string) => n + ' ' + (n === 1 ? um : varios);

/** Importa um perfil: categorias, regras, orçamentos e contas de uma pessoa, de um arquivo que só ela tem. */
export default function ImportarPerfil() {
  const { db, avisar } = useDados();
  const [texto, setTexto] = useState('');
  const [lido, setLido] = useState<Perfil | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [feito, setFeito] = useState<ResultadoPerfil | null>(null);

  const ler = (bruto: string) => {
    setFeito(null);
    try {
      setLido(lerPerfil(bruto));
      setErro(null);
    } catch (e) {
      setLido(null);
      setErro(e instanceof Error ? e.message : String(e));
    }
  };
  const aplicar = async () => {
    if (!lido) return;
    setOcupado(true);
    setErro(null);
    try {
      const r = await aplicarPerfil(db, lido);
      await avisar();
      setFeito(r);
      setLido(null);
      setTexto('');
    } catch (e) {
      setErro('Nada foi alterado. ' + (e instanceof Error ? e.message : String(e)));
    } finally {
      setOcupado(false);
    }
  };

  return (
    <Tela titulo="Importar perfil" semNav direita={<Botao texto="Fechar" tipo="secundario" aoTocar={() => router.back()} />}>
      <T v="pequeno" style={{ lineHeight: 19 }}>
        Um perfil é um arquivo com o seu jeito de organizar: categorias, regras, orçamentos e quais contas são suas. Ele fica só neste aparelho e não vai para lugar nenhum.
      </T>
      {!lido && !feito ? (
        <Cartao>
          <Botao
            texto="Escolher arquivo"
            icone="nuvem"
            aoTocar={() =>
              void escolher()
                .then((b) => {
                  if (b) ler(new TextDecoder().decode(b));
                })
                .catch(() => setErro('Não foi possível abrir o arquivo.'))
            }
          />
          <Campo rotulo="Ou cole o conteúdo aqui" value={texto} onChangeText={setTexto} multiline autoCapitalize="none" spellCheck={false} style={{ minHeight: 110, textAlignVertical: 'top' }} />
          <Botao texto="Ler o perfil" tipo="secundario" desativado={!texto.trim()} aoTocar={() => ler(texto)} />
        </Cartao>
      ) : null}
      {erro ? (
        <Cartao style={{ borderColor: cor.neg }}>
          <T v="forte">Não deu para importar</T>
          <T v="pequeno" style={{ lineHeight: 19 }}>
            {erro}
          </T>
        </Cartao>
      ) : null}
      {lido ? (
        <Cartao>
          <T v="forte">{lido.nome ? 'Perfil “' + lido.nome + '”' : 'Perfil lido'}</T>
          {resumoDoPerfil(lido).map((l) => (
            <T key={l} v="pequeno" style={{ lineHeight: 19 }}>
              {l}
            </T>
          ))}
          <T v="pequeno" style={{ lineHeight: 19 }}>
            Regras e categorias com o mesmo nome são atualizadas, não duplicadas. O que você corrigiu à mão, uma a uma, não muda. Dá para apagar cada regra depois em Minhas regras.
          </T>
          <Botao texto="Aplicar perfil" ocupado={ocupado} aoTocar={() => void aplicar()} />
          <Botao texto="Cancelar" tipo="secundario" desativado={ocupado} aoTocar={() => setLido(null)} />
        </Cartao>
      ) : null}
      {feito ? (
        <Cartao style={{ borderColor: cor.pos }}>
          <T v="forte">Perfil aplicado</T>
          <T v="pequeno" style={{ lineHeight: 19 }}>
            {[plural(feito.categoriasCriadas, 'categoria criada', 'categorias criadas'), plural(feito.regras, 'regra gravada', 'regras gravadas'), plural(feito.orcamentos, 'orçamento', 'orçamentos'), plural(feito.contas, 'conta ajustada', 'contas ajustadas'), plural(feito.excecoes, 'exceção aplicada', 'exceções aplicadas')].join(' · ')}
          </T>
          <T v="pequeno">{plural(feito.mudaram, 'movimentação mudou', 'movimentações mudaram')} de classificação agora.</T>
          {feito.pendencias.length ? (
            <>
              <T v="forte" style={{ color: cor.aviso }}>
                Ficou para depois
              </T>
              {feito.pendencias.map((x) => (
                <T key={x} v="pequeno" style={{ lineHeight: 19 }}>
                  {x}
                </T>
              ))}
            </>
          ) : null}
          <Botao texto="Ver minhas regras" tipo="secundario" icone="filtro" aoTocar={() => router.replace('/regras')} />
        </Cartao>
      ) : null}
    </Tela>
  );
}
