import type { AppRow, Config, DafCad, AjusteCad, Decision, ItemEdit, RunMeta } from '../model';
import type { Store } from '../store';

/** O que as telas recebem da aplicação. */
export interface Ctx {
  store: Store;
  runs: RunMeta[];
  runId: string;
  rows: AppRow[];
  decisions: Map<string, Decision>;
  me: string;
  canDecide: boolean;
  canPublish: boolean;
  name: (id: string) => string;
  decide: (d: Decision) => Promise<void>;
  undecide: (m: string) => Promise<void>;
  open: (m: string) => void;
  /** Vai para outra aba já com filtros (chaves com o prefixo da aba: p., e., d.). */
  nav: (tab: 'disparos' | 'planejamento' | 'execucao' | 'aderencia', preset: Record<string, string>) => void;
  download: (kind: 'txt' | 'xlsx') => Promise<void>;
  notice: string;
  config: Config;
  items: Map<string, ItemEdit>;
  /** Planejadores MRP dos grupos do usuário (vazio = sem grupo). */
  meus: Set<string>;
  /** Limite de cobertura do disparo (dias de consumo) que vale para o item. */
  limite: (r: AppRow) => number;
  canEditItem: (r: AppRow) => boolean;
  saveItem: (e: ItemEdit) => Promise<void>;
  clearItem: (m: string) => Promise<void>;
  /** Lê uma planilha de DAF (layout do daf.xlsx) e devolve as linhas do cadastro. */
  lerDaf: (f: File) => Promise<DafCad[]>;
  lerCalendario: (f: File) => Promise<Array<{ d: string }>>;
  /** Lê tercerizados.xlsx e devolve os materiais do cadastro que são terceirizados. */
  lerTerc: (f: File, materiais: string[]) => Promise<{ lista: number; terc: string[] }>;
  /** Lê ajustes.xlsx e/ou custo.xlsx; custo só dos materiais do cadastro (ou dos lidos no ajustes). */
  lerAjustes: (f: { ajustes?: File; custo?: File }, materiais: string[], onStep?: (s: string) => void) => Promise<{ rows?: AjusteCad[]; custo?: Array<[string, number]> }>;
  saveConfig: <K extends keyof Config>(k: K, rows: Config[K]) => Promise<void>;
  searchUsers: (q: string) => Promise<Array<{ id: string; name: string }>>;
}
