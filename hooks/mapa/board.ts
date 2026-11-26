// O quadro do mapa de trabalho, do Mod lot-map (github.com/alexeyw/lot-map, Aleksei Volodin, licença MIT).
// Nesta cópia as contas são puras: recebem o quadro e a hora e devolvem o quadro novo. Quem lê a hora e grava o
// quadro é o arquivo de ganchos (register.tsx), o único que fala com o Claude Code.
import type { Board, Entry, StationId, Status } from '../../types/valores'
import { charged } from './cost'
import type { StepCost } from './cost'
import { clean } from './map'

const KEEP = 80
const CREW = 12
/** Quantas tarefas em segundo plano ainda abertas ficam ao lado das linhas mais novas. */
const HELD = 40

export const quadroVazio = (): Board => ({ entries: [], counts: {} })

export const newId = (now: number): string => `${now.toString(36)}${Math.random().toString(36).slice(2, 7)}`

/** O que der errado no mapa nunca chega à ferramenta, ao turno nem à conversa. */
export async function quietly<T>(work: () => Promise<T>): Promise<T | undefined> {
  try {
    return await work()
  } catch {
    return undefined
  }
}

export type Start = {
  station: StationId
  label: string
  from?: Entry['from']
  status?: Status
  agentId?: string
  mark?: Entry['mark']
  /** Não soma à contagem da estação: uma segunda vista de algo já contado. */
  uncounted?: boolean
  startedAt?: number
  endedAt?: number
  patch?: Partial<Pick<Board, 'model' | 'step' | 'switchedAt'>>
}

/** As linhas mais novas e, ao lado delas, as tarefas em segundo plano ainda abertas, até HELD delas. */
export const kept = (entries: Entry[]): Entry[] => {
  const from = entries.length - KEEP
  if (from <= 0) return entries
  let room = HELD
  const held = new Set<Entry>()
  for (let i = from - 1; i >= 0 && room > 0; i--) {
    const e = entries[i] as Entry
    if (e.status === 'run' && e.task !== undefined) {
      held.add(e)
      room--
    }
  }
  return entries.filter((e, i) => i >= from || held.has(e))
}

const isFault = (status: Status): boolean => status === 'err' || status === 'block'

const oneMore = (faults: Board['faults'], station: StationId): Board['faults'] => ({ ...faults, [station]: (faults?.[station] ?? 0) + 1 })

/** Uma ação começa (ou, com status, acontece de uma vez): a linha nova e o quadro com ela. */
export function comecar(b: Board, now: number, start: Start): { quadro: Board; id: string } {
  const entry: Entry = {
    id: newId(now),
    station: start.station,
    label: clean(start.label),
    from: start.from ?? 'core',
    startedAt: start.startedAt ?? now,
    status: start.status ?? 'run',
    ...(start.status !== undefined ? { endedAt: start.endedAt ?? now } : {}),
    ...(start.agentId !== undefined ? { agentId: start.agentId } : {}),
    ...(start.mark !== undefined ? { mark: start.mark } : {}),
  }
  const quadro: Board = {
    ...b,
    ...start.patch,
    entries: kept([...b.entries, entry]),
    counts: start.uncounted ? b.counts : { ...b.counts, [entry.station]: (b.counts[entry.station] ?? 0) + 1 },
    ...(entry.station === 'memory' && entry.from === 'inbound' && !start.uncounted ? { pushed: (b.pushed ?? 0) + 1 } : {}),
    ...(isFault(entry.status) && entry.station !== 'you' ? { faults: oneMore(b.faults, entry.station) } : {}),
    ...(entry.agentId !== undefined && !(b.agents ?? []).includes(entry.agentId)
      ? { agents: [...(b.agents ?? []), entry.agentId].slice(-CREW) }
      : {}),
  }
  return { quadro, id: entry.id }
}

/** A ação terminou. */
export function terminar(b: Board, now: number, id: string, status: Status, patch?: Pick<Board, 'context'>): Board {
  const open = b.entries.find(e => e.id === id && e.status === 'run')
  return {
    ...b,
    ...patch,
    entries: b.entries.map(e => (e === open ? { ...e, status, endedAt: now } : e)),
    ...(open !== undefined && isFault(status) ? { faults: oneMore(b.faults, open.station) } : {}),
  }
}

/** A chamada deixou trabalho em segundo plano: a linha fica aberta com o id da tarefa. */
export function emSegundoPlano(b: Board, id: string, task: string): Board {
  return { ...b, entries: b.entries.map(e => (e.id === id && e.status === 'run' ? { ...e, task } : e)) }
}

/** A tarefa em segundo plano terminou: a linha fecha, como falha se a tarefa falhou. */
export function encerrar(b: Board, now: number, task: string, status: Status): Board {
  const open = b.entries.find(e => e.task === task && e.status === 'run')
  if (open === undefined) return b
  return {
    ...b,
    entries: b.entries.map(e => (e === open ? { ...e, status, endedAt: now } : e)),
    ...(isFault(status) ? { faults: oneMore(b.faults, open.station) } : {}),
  }
}

/** Fim de um subagente: ele sai da estação Agentes, e chamada dele que não voltou é fechada. */
export function fimDoSubagente(b: Board, now: number, agentId: string): Board {
  return {
    ...b,
    agents: (b.agents ?? []).filter(id => id !== agentId),
    entries: b.entries.map(x => (x.status === 'run' && (x.agentId === agentId || x.task === agentId) ? { ...x, status: 'ok' as const, endedAt: now } : x)),
  }
}

/** Turno interrompido: chamada do turno principal que nunca voltou é fechada. */
export function fecharAbertas(b: Board, now: number): Board {
  return {
    ...b,
    entries: b.entries.map(x => (x.status === 'run' && x.from === 'core' && x.task === undefined ? { ...x, status: 'ok' as const, endedAt: now } : x)),
  }
}

/** Habilidade chamada por comando digitado (/nome): entra como acontecida, se já não estiver aberta. */
export function habilidadeDigitada(b: Board, now: number, label: string): Board {
  if (b.entries.some(x => x.station === 'skills' && x.status === 'run' && x.label === label)) return b
  const entry: Entry = { id: newId(now), station: 'skills', label, from: 'core', startedAt: now, endedAt: now, status: 'ok' }
  return { ...b, entries: kept([...b.entries, entry]), counts: { ...b.counts, skills: (b.counts.skills ?? 0) + 1 } }
}

export type Contexto = { tokens?: number; percent?: number; window?: number; breakdown?: { rawMaxTokens?: number; isAutoCompactEnabled?: boolean } }

/** A janela de compactação, quando ela é menor que a do modelo. */
export function janelaDeCompactacao(context: Contexto | undefined): number | undefined {
  const raw = context?.breakdown?.rawMaxTokens
  return typeof raw === 'number' && raw > 0 && raw < (context?.window ?? 0) && context?.breakdown?.isAutoCompactEnabled !== false ? raw : undefined
}

/** Quanto do contexto já foi usado (o anel do centro) e quantos tokens ele tem. */
export function lerContexto(context: Contexto | undefined, window?: number): { patch: Pick<Board, 'context'>; tokens: number | undefined } {
  const percent = window !== undefined && typeof context?.tokens === 'number' ? Math.min(100, Math.round((context.tokens / window) * 100)) : context?.percent
  return {
    patch: typeof percent === 'number' ? { context: percent } : {},
    tokens: typeof context?.tokens === 'number' ? context.tokens : undefined,
  }
}

/** O quanto um passo do modelo acrescentou ao contexto, posto nas chamadas que ele respondeu. */
export function cobrar(b: Board, cost: StepCost): Board {
  return charged(b, cost.calls, cost.before, cost.after)
}
