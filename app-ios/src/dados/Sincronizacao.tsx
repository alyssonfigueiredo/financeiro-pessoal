import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type PropsWithChildren } from 'react';
import { AppState } from 'react-native';

import { reagendarAvisos } from '@/avisos/agendar';
import { gravarConfig } from '@/core/db/config';
import { ErroPluggy, autenticar, criarApi, type Buscar } from '@/core/pluggy/cliente';
import { mensagemDoErro, type Mensagem } from '@/core/pluggy/mensagens';
import type { ApiPluggy } from '@/core/pluggy/tipos';
import { detectarRecorrencias } from '@/core/sync/recorrencias';
import { sincronizar, type Progresso, type ResultadoSync } from '@/core/sync/sincronizar';
import * as cofre from '@/seguranca/cofre';
import { sessao } from '@/seguranca/sessao';
import { ErroCofre, type Credenciais } from '@/seguranca/tipos';
import { useDados } from './Provedor';

// Sincroniza ao abrir o app, ao voltar para ele e quando a pessoa puxa a tela.
// Não há sincronização em segundo plano: a chave fica atrás da biometria e só
// a pessoa, com o app aberto, pode liberá-la.

const INTERVALO_AUTOMATICO = 15 * 60 * 1000;

const buscar: Buscar = (url, opcoes) => fetch(url, opcoes);

export interface EstadoSync {
  rodando: boolean;
  progresso: Progresso | null;
  erro: Mensagem | null;
  ultimo: ResultadoSync | null;
}

interface Sync {
  estado: EstadoSync;
  /** Há credenciais guardadas e o app está com dados próprios. */
  conectado: boolean;
  atualizar(itemIds?: string[]): Promise<void>;
  /** Devolve a API autenticada, pedindo a biometria se preciso. */
  obterApi(): Promise<ApiPluggy>;
  /** Troca credenciais por apiKey sem guardar nada: usado pelo assistente para validar. */
  testar(c: Credenciais): Promise<ApiPluggy>;
  guardarCredenciais(c: Credenciais): Promise<void>;
  esquecerCredenciais(): Promise<void>;
}

const Contexto = createContext<Sync | null>(null);

export function mensagemDe(e: unknown): Mensagem {
  if (e instanceof ErroCofre) {
    if (e.tipo === 'sem-biometria') return { titulo: 'Cadastre Face ID ou Touch ID', texto: 'As credenciais só podem ser guardadas atrás da biometria. Cadastre nos Ajustes do iPhone e tente de novo.', acao: 'nenhuma' };
    return { titulo: 'Não foi possível ler as credenciais guardadas', texto: 'A biometria foi cancelada, ou mudou desde que você conectou (nesse caso o iPhone invalida a chave). Tente de novo; se continuar, conecte de novo em Ajustes.', acao: 'tentar' };
  }
  return mensagemDoErro(e);
}

export function ProvedorSync({ children }: PropsWithChildren) {
  const { db, config, avisar } = useDados();
  const [estado, setEstado] = useState<EstadoSync>({ rodando: false, progresso: null, erro: null, ultimo: null });
  const rodando = useRef(false);
  const emCurso = useRef<Promise<void> | null>(null);
  const conectado = config.tem_credenciais === '1' && config.modo === 'proprio';

  const obterApi = useCallback(async (): Promise<ApiPluggy> => {
    const pronta = sessao.apiKey();
    if (pronta) return criarApi({ buscar }, pronta);
    const c = sessao.credenciais() ?? (await cofre.ler());
    if (!c) throw new ErroCofre('ilegivel');
    sessao.lembrarCredenciais(c);
    const chave = await autenticar({ buscar }, c.clientId, c.clientSecret);
    sessao.lembrarApiKey(chave);
    return criarApi({ buscar }, chave);
  }, []);

  const testar = useCallback(async (c: Credenciais) => {
    const chave = await autenticar({ buscar }, c.clientId, c.clientSecret);
    return criarApi({ buscar }, chave);
  }, []);

  const atualizar = useCallback(
    async (itemIds?: string[]) => {
      if (rodando.current) {
        // Pedido geral repetido não acumula. Pedido com conexões novas espera a vez: nunca é descartado.
        if (!itemIds) return emCurso.current ?? undefined;
        await emCurso.current?.catch(() => undefined);
        if (rodando.current) return;
      }
      rodando.current = true;
      let terminar: () => void = () => undefined;
      emCurso.current = new Promise<void>((r) => (terminar = r));
      setEstado((s) => ({ ...s, rodando: true, erro: null, progresso: { fase: 'descobrindo', conexao: null, conta: null, novas: 0, atualizadas: 0 } }));
      const aoProgredir = (p: Progresso) => setEstado((s) => ({ ...s, progresso: p }));
      try {
        let r: ResultadoSync;
        try {
          r = await sincronizar(db, await obterApi(), itemIds ?? null, { aoProgredir });
        } catch (e) {
          // A chave temporária venceu no meio: pede outra e continua de onde parou.
          if (!(e instanceof ErroPluggy) || e.tipo !== 'chave-vencida') throw e;
          sessao.esquecerApiKey();
          r = await sincronizar(db, await obterApi(), itemIds ?? null, { aoProgredir });
        }
        await detectarRecorrencias(db, new Date().toISOString().slice(0, 10));
        setEstado({ rodando: false, progresso: null, erro: null, ultimo: r });
        if (config.avisos === '1') await reagendarAvisos(db).catch(() => undefined);
      } catch (e) {
        setEstado((s) => ({ ...s, rodando: false, progresso: null, erro: mensagemDe(e) }));
      } finally {
        rodando.current = false;
        emCurso.current = null;
        terminar();
        await avisar();
      }
    },
    [db, obterApi, avisar, config.avisos],
  );

  const guardarCredenciais = useCallback(
    async (c: Credenciais) => {
      await cofre.guardar(c);
      sessao.lembrarCredenciais(c);
      await gravarConfig(db, 'tem_credenciais', '1');
      await avisar();
    },
    [db, avisar],
  );

  const esquecerCredenciais = useCallback(async () => {
    sessao.esquecerTudo();
    await cofre.apagar().catch(() => undefined);
    await gravarConfig(db, 'tem_credenciais', null);
    await avisar();
  }, [db, avisar]);

  // Ao abrir e ao voltar para o app, se a última atualização tem mais de 15 minutos.
  const ultima = config.ultima_sync_em;
  const talvez = useCallback(() => {
    if (!conectado || rodando.current) return;
    if (ultima && Date.now() - Date.parse(ultima) < INTERVALO_AUTOMATICO) return;
    void atualizar();
  }, [conectado, ultima, atualizar]);
  const talvezRef = useRef(talvez);
  useEffect(() => {
    talvezRef.current = talvez;
  }, [talvez]);
  useEffect(() => {
    talvezRef.current();
    const s = AppState.addEventListener('change', (st) => {
      if (st === 'active') talvezRef.current();
      // Fora da tela, nada sensível fica na memória.
      if (st === 'background') sessao.esquecerTudo();
    });
    return () => s.remove();
  }, [conectado]);

  const valor = useMemo<Sync>(() => ({ estado, conectado, atualizar, obterApi, testar, guardarCredenciais, esquecerCredenciais }), [estado, conectado, atualizar, obterApi, testar, guardarCredenciais, esquecerCredenciais]);
  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}

export function useSync(): Sync {
  const s = useContext(Contexto);
  if (!s) throw new Error('useSync fora do ProvedorSync');
  return s;
}

/** Para peças que também aparecem antes de o app estar aberto. */
export function useSyncOpcional(): Sync | null {
  return useContext(Contexto);
}
