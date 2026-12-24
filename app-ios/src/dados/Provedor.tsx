import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type PropsWithChildren } from 'react';
import { AppState } from 'react-native';

import { hojeISO } from '@/core/datas';
import { garantirCategorias } from '@/core/db/categorias-padrao';
import { apagarTudo, gravarConfig, lerTodaConfig, type ChaveConfig } from '@/core/db/config';
import { migrar } from '@/core/db/migracoes';
import type { Db } from '@/core/db/tipos';
import { gerarDemonstracao } from '@/core/demo/semente';
import { abrirBanco } from './banco';

type Config = Partial<Record<ChaveConfig, string>>;

interface Dados {
  db: Db;
  /** Sobe a cada escrita: toda consulta ligada a ele é refeita. */
  versao: number;
  config: Config;
  hoje: string;
  avisar(): Promise<void>;
  definir(chave: ChaveConfig, valor: string | null): Promise<void>;
  entrarNaDemonstracao(): Promise<void>;
  comecarVazio(): Promise<void>;
  apagarTudoEVoltar(): Promise<void>;
}

type Estado = { fase: 'abrindo' } | { fase: 'erro'; erro: Error } | { fase: 'pronto'; db: Db };

const Contexto = createContext<Dados | null>(null);
const ContextoEstado = createContext<{ estado: Estado; tentarDeNovo(): void }>({ estado: { fase: 'abrindo' }, tentarDeNovo() {} });

export function ProvedorDeDados({ children }: PropsWithChildren) {
  const [estado, setEstado] = useState<Estado>({ fase: 'abrindo' });
  const [versao, setVersao] = useState(0);
  const [config, setConfig] = useState<Config>({});
  const [hoje, setHoje] = useState(hojeISO());
  const dbRef = useRef<Db | null>(null);

  const abrir = useCallback(async () => {
    try {
      const db = dbRef.current ?? (await abrirBanco());
      dbRef.current = db;
      await migrar(db);
      await garantirCategorias(db);
      setConfig(await lerTodaConfig(db));
      setEstado({ fase: 'pronto', db });
    } catch (e) {
      setEstado({ fase: 'erro', erro: e instanceof Error ? e : new Error(String(e)) });
    }
  }, []);

  useEffect(() => {
    void abrir();
  }, [abrir]);

  // Ao voltar para o app, o dia pode ter virado.
  useEffect(() => {
    const s = AppState.addEventListener('change', (st) => {
      if (st === 'active') setHoje(hojeISO());
    });
    return () => s.remove();
  }, []);

  const tentarDeNovo = useCallback(() => {
    setEstado({ fase: 'abrindo' });
    void abrir();
  }, [abrir]);

  const db = estado.fase === 'pronto' ? estado.db : null;

  const avisar = useCallback(async () => {
    if (!dbRef.current) return;
    setConfig(await lerTodaConfig(dbRef.current));
    setVersao((v) => v + 1);
  }, []);

  const valor = useMemo<Dados | null>(() => {
    if (!db) return null;
    return {
      db, versao, config, hoje, avisar,
      async definir(chave, v) {
        await gravarConfig(db, chave, v);
        await avisar();
      },
      async entrarNaDemonstracao() {
        await gerarDemonstracao(db, hojeISO());
        await avisar();
      },
      async comecarVazio() {
        await gravarConfig(db, 'modo', 'proprio');
        await avisar();
      },
      async apagarTudoEVoltar() {
        await apagarTudo(db);
        await garantirCategorias(db);
        await avisar();
      },
    };
  }, [db, versao, config, hoje, avisar]);

  return (
    <ContextoEstado.Provider value={{ estado, tentarDeNovo }}>
      <Contexto.Provider value={valor}>{children}</Contexto.Provider>
    </ContextoEstado.Provider>
  );
}

export function useEstadoDoBanco() {
  return useContext(ContextoEstado);
}

export function useDados(): Dados {
  const d = useContext(Contexto);
  if (!d) throw new Error('useDados fora do ProvedorDeDados ou antes de o banco abrir');
  return d;
}

export type EstadoConsulta<T> = { dados: T | undefined; carregando: boolean; erro: Error | null; refazer(): void };

/** Lê do SQLite e relê sozinho quando algo é gravado. Mantém o dado anterior durante a releitura. */
export function useConsulta<T>(consulta: (db: Db) => Promise<T>, deps: unknown[]): EstadoConsulta<T> {
  const { db, versao } = useDados();
  const [dados, setDados] = useState<T | undefined>(undefined);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<Error | null>(null);
  const [tentativa, setTentativa] = useState(0);
  useEffect(() => {
    let vivo = true;
    consulta(db)
      .then((r) => {
        if (!vivo) return;
        setDados(r);
        setErro(null);
      })
      .catch((e) => vivo && setErro(e instanceof Error ? e : new Error(String(e))))
      .finally(() => vivo && setCarregando(false));
    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, versao, tentativa, ...deps]);
  return { dados, carregando, erro, refazer: () => setTentativa((t) => t + 1) };
}
