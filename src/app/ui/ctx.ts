import type { AppRow, Decision, RunMeta } from '../model';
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
  download: (kind: 'txt' | 'xlsx') => Promise<void>;
  notice: string;
}
