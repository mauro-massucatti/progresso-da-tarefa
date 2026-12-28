import type { EngineInterface, Register } from 'claude-code'

import type { Limites, Plano, Vez } from '../types/valores'
import { avancar, concluirTudo, contar, corDaPizza, corDoAnel, duracao, hora, marcar, mosaico, situacaoDe, trocarEtapas } from './logica'
import { COR, corDoUso, linhasRecursos, novosAnteriores, recolhiveis, svgAcoes, svgEstado, svgRecursos, svgTopo, textoAcoes, textoRecursos, novosUsos, renovaEm, retrato, svgUso, textoUso, svgCompacto, svgDetalhe, svgEtapas, textoAlternativo } from './desenho'
import type { LinhaAcao, UsoVisto } from './desenho'
import type { Entry } from '../types/valores'
import { foldRows, formatMs } from './mapa/map'
import { est } from './estado'
import type { Estado } from './estado'
import type { Board, Status } from '../types/valores'
import { cobrar, comecar, emSegundoPlano, encerrar, fecharAbertas, fimDoSubagente, habilidadeDigitada, janelaDeCompactacao, lerContexto, terminar } from './mapa/board'
import type { Contexto, Start } from './mapa/board'
import { stepCosts } from './mapa/cost'
import type { StepCost } from './mapa/cost'
import { TASK_TOOLS, classify, clean, firstLine, keepNewest, memoryIds, shortModel, taskNotice, taskOf } from './mapa/map'
import type { Setup } from './mapa/map'
import { desenharMapa } from './mapa/pane'
import { setupDoMapa } from './mapa/padrao'
import { novoConjunto, novosNomes } from './mapa/pecas'
import type { AvisoDeTarefa, PatchDeContexto } from './mapa/pecas'
import { acaoEmPalavras, anotarRecurso, arquivoGravado, marcarNaEtapa, nomeDoArquivo, recursoDe, registrar } from './acoes'

const PAINEL = 'progresso'
const TITULO = 'Andamento da tarefa'
// Largura pedida para o painel ao lado da conversa (no terminal; no app, a borda pode ser arrastada).
const LARGURA = 64
const MIN = 60_000
const EM_CURSO = (x: Entry) => x.status === 'run'
const COM_ERRO = (x: Entry) => x.status === 'err' || x.status === 'block'
const EM_SEGUNDO_PLANO = (x: Entry) => x.status === 'run' && x.task !== undefined

// As listas de etapas que o Mod acompanha: a do app (abaixo das mensagens) e as do terminal.
const FERRAMENTAS = ['mcp__ccd_turn__update_plan', 'mcp__ccd_turn__wrap_up', 'TodoWrite', 'TaskCreate', 'TaskUpdate'] as const

type Args = { [chave: string]: unknown };
type Eng = EngineInterface;
const lista = (v: unknown): unknown[] => (Array.isArray(v) ? v : typeof v === 'string' ? jsonLista(v) : [])
function jsonLista(s: string): unknown[] {
  try { const v = JSON.parse(s); return Array.isArray(v) ? v : [] } catch { return [] }
}

// Percentual do limite de 5 horas na última resposta, quando o plano informa.
async function usoCincoHoras($: Eng) {
  try {
    const u = await $.session.usage()
    const janela = u.rateLimits.find(x => /five|5/.test(x.kind))
    return janela ? janela.percentUsed : undefined
  } catch { return undefined }
}

// Muda um valor do estado e pede para redesenhar o painel e a faixa.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mudar($: Eng, chave: keyof Estado, fn: (v: any) => unknown) {
  (est as { [k: string]: unknown })[chave] = fn(est[chave])
  $.ui.invalidate('ui.render')
}

// Guarda o andamento fora da sessão, para sobreviver ao fechamento do app.
async function guardar($: Eng) {
  try {
    const id = await $.session.id()
    await $.store.set(`sessao:${id}`, { plano: est.plano, quando: await $.clock.now() })
  } catch { /* guardar é conveniência: falhar não pode atrapalhar a tarefa */ }
}

// Aviso dentro do app.
async function notificar($: Eng, texto: string) {
  $.ui.toast(texto, { timeoutMs: 8000 })
}

// Lê os limites do plano (5 horas e semana) e o gasto da conversa; só grava se algo mudou,
// para não redesenhar o painel à toa.
type Medida = { rateLimits: { kind: string; percentUsed: number; resetsAt?: string }[]; cost?: { usd: number } }
function janelaDe(m: Medida, rx: RegExp) {
  const x = m.rateLimits.find(r => rx.test(r.kind))
  return x ? { pct: x.percentUsed, renova: x.resetsAt } : undefined
}
async function anotarLimites($: Eng, m: Medida) {
  const novo: Limites = { sessao: janelaDe(m, /five|5_?h/), semana: janelaDe(m, /seven|7_?d|week/), custo: m.cost ? Math.round(m.cost.usd * 100) / 100 : undefined, lido: await $.clock.now() }
  const antes = est.limites
  const igual = !!antes && JSON.stringify({ ...antes, lido: 0 }) === JSON.stringify({ ...novo, lido: 0 })
  if (!igual) mudar($, 'limites', () => novo)
}
async function lerLimites($: Eng) {
  try { await anotarLimites($, await $.session.usage()) } catch { /* sem leitura, fica a anterior */ }
}

// Mapa de trabalho, do Mod lot-map (github.com/alexeyw/lot-map, Aleksei Volodin, licença MIT). As contas ficam em
// hooks/mapa/board.ts; aqui, as poucas funções que leem a hora e gravam o quadro.
const CREW_NAMES = 32
const REFUSALS_KEPT = 64

// O que der errado no mapa nunca chega à ferramenta, ao turno nem à conversa.
async function semFalha(trabalho: () => Promise<unknown>) {
  try { await trabalho() } catch { /* o mapa é só para ver */ }
}
async function horaOu($: Eng): Promise<number | undefined> {
  try { return await $.clock.now() } catch { return undefined }
}
async function mapaComecar($: Eng, start: Start): Promise<string | undefined> {
  try {
    const r = comecar(est.board, await $.clock.now(), start)
    mudar($, 'board', () => r.quadro)
    return r.id
  } catch { return undefined }
}
async function mapaTerminar($: Eng, id: string | undefined, status: Status, patch?: PatchDeContexto) {
  if (id === undefined) return
  await semFalha(async () => {
    const agora = await $.clock.now()
    mudar($, 'board', (b: Board) => terminar(b, agora, id, status, patch))
  })
}
function mapaMudar($: Eng, fn: (b: Board) => Board) {
  mudar($, 'board', fn)
}
async function mapaEncerrar($: Eng, task: string, status: Status) {
  await semFalha(async () => {
    const agora = await $.clock.now()
    mudar($, 'board', (b: Board) => encerrar(b, agora, task, status))
  })
}
async function mapaContexto($: Eng, janela?: number) {
  let c: Contexto | undefined
  try { c = (await $.session.usage()).context as Contexto } catch { c = undefined }
  return lerContexto(c, janela)
}
async function mapaJanela($: Eng) {
  let c: Contexto | undefined
  try { c = (await $.session.usage({ breakdown: 'summary' })).context as Contexto } catch { c = undefined }
  return janelaDeCompactacao(c)
}
function mapaCobrar($: Eng, cost: StepCost | undefined) {
  if (cost !== undefined) mudar($, 'board', (b: Board) => cobrar(b, cost))
}
// O que um gancho de configuração acrescentou ao contexto: aparece como o gancho agindo e, com registros, como memória.
async function notarContexto($: Eng, context: readonly string[] | undefined, quando: string, setup: Setup) {
  const { t } = setup
  const text = (context ?? []).join('\n')
  if (text.trim() === '') return
  const ids = setup.hookRecords ? memoryIds(text) : []
  if (ids.length === 0) {
    await mapaComecar($, { station: 'hooks', label: t.addedContext(quando), status: 'ok' })
    return
  }
  await mapaComecar($, { station: 'hooks', label: t.addedMemory(quando), status: 'ok' })
  const shown = ids.slice(0, 6).map(id => `#${id}`).join(' ')
  await mapaComecar($, { station: 'memory', label: t.records(ids.length, `${shown}${ids.length > 6 ? ' …' : ''}`), from: 'inbound', status: 'ok' })
}

export const register: Register = (on, options) => {
  const setup = setupDoMapa((options ?? {}) as { [chave: string]: unknown })
  const { t } = setup
  const refused = novoConjunto()
  let lastModel: string | undefined
  let modelKey = 'model'
  let compactionWindow: number | undefined
  let measuredFor: string | undefined
  const costs = stepCosts(setup.contextCost)
  let pasted: AvisoDeTarefa
  const crew = novosNomes()

  if (setup.subagentNames) {
    on('agent.spawn', async ($, e, next) => {
      const started = await next(e)
      try {
        const name = clean(e.description, 40)
        if (started.agentId !== undefined && name !== '') {
          crew.set(started.agentId, name)
          keepNewest(crew, CREW_NAMES)
        }
      } catch {
        // Nome que não se guarda não atrapalha o subagente.
      }
      return started
    })
  }

  on('turn.step', async function* ($, e, next) {
    const isMain = e.agentId === undefined
    if (isMain && lastModel !== e.model) {
      const before = lastModel
      lastModel = e.model
      void semFalha(() => $.store.set(modelKey, e.model))
      if (before !== undefined) {
        const now = await horaOu($)
        await mapaComecar($, {
          station: 'model',
          label: `${shortModel(before)} → ${shortModel(e.model)}`,
          status: 'ok',
          mark: 'switch',
          uncounted: true,
          ...(now !== undefined ? { patch: { switchedAt: now } } : {}),
        })
      }
    }
    const answered = isMain ? costs.stepStarted() : []
    const id = await mapaComecar($, {
      station: 'model',
      label: `${shortModel(e.model)} · ${t.step(e.index + 1)}${isMain ? '' : ` · ${crew.get(e.agentId ?? '') ?? t.subagent}`}`,
      from: isMain ? 'core' : 'agents',
      ...(isMain ? { patch: { model: clean(e.model, 60), step: e.index + 1 } } : { agentId: e.agentId }),
    })
    try {
      return yield* next(e)
    } finally {
      if (isMain) {
        if (setup.contextWindow === 'compaction' && measuredFor !== e.model) {
          measuredFor = e.model
          compactionWindow = await mapaJanela($)
        }
        const context = await mapaContexto($, compactionWindow)
        await mapaTerminar($, id, 'ok', context.patch)
        mapaCobrar($, costs.stepEnded(answered, context.tokens))
      } else {
        await mapaTerminar($, id, 'ok')
      }
    }
  })

  if (setup.guardedHooks) {
    on('classic.PreToolUse', async ($, e, next) => {
      const startedAt = (await horaOu($)) ?? 0
      const decided = await next(e)
      const endedAt = (await horaOu($)) ?? startedAt
      if (decided.deny !== undefined) {
        if (e.tool_use_id !== undefined) {
          refused.add(e.tool_use_id)
          keepNewest(refused, REFUSALS_KEPT)
        }
        await mapaComecar($, { station: 'hooks', label: (setup.hookReasons ? firstLine(decided.deny) : '') || t.stopped(e.tool), status: 'block', startedAt })
      } else if (decided.ask !== undefined) {
        await mapaComecar($, { station: 'hooks', label: t.askedPermission(e.tool), status: 'ok', startedAt, endedAt })
      } else if (endedAt - startedAt >= 400) {
        await mapaComecar($, { station: 'hooks', label: t.checkBefore(e.tool), status: 'ok', startedAt, endedAt })
      }
      return decided
    })
    on('classic.UserPromptSubmit', async ($, e, next) => {
      const result = await next(e)
      await notarContexto($, result.additionalContext, t.toMessage, setup)
      return result
    })
    on('classic.SessionStart', async ($, e, next) => {
      const result = await next(e)
      await notarContexto($, result.additionalContext, t.atStart, setup)
      return result
    })
    on('skill.prompt', async ($, e, next) => {
      const result = await next(e)
      await semFalha(async () => {
        const agora = await $.clock.now()
        mapaMudar($, b => habilidadeDigitada(b, agora, clean(e.skill)))
      })
      return result
    })
    on('session.compact', async ($, e, next) => {
      const id = await mapaComecar($, { station: 'model', label: t.compacting })
      costs.compacted()
      try {
        return await next(e)
      } finally {
        if (e.agentId === undefined && e.trigger !== 'precompute') measuredFor = undefined
        await mapaTerminar($, id, 'ok', (await mapaContexto($, compactionWindow)).patch)
      }
    })
  }

  on('session.start', async ($, e, next) => {
    // Mapa de trabalho: o último modelo usado nesta pasta, para marcar a troca.
    await semFalha(async () => {
      modelKey = `model:${e.cwd}`
      const kept = await $.store.get(modelKey)
      if (lastModel === undefined && typeof kept === 'string') lastModel = kept
    })
    await $.command.register({ name: 'progresso', description: 'Abre ou fecha o painel com o andamento da tarefa' })

    // Sessão retomada: recupera o andamento guardado e apaga o que tiver mais de 14 dias.
    try {
      const id = await $.session.id()
      const agora = await $.clock.now()
      if (!(est.plano)) {
        const salvo = (await $.store.get(`sessao:${id}`)) as { plano?: Plano | null } | undefined
        if (salvo?.plano) await mudar($, 'plano', () => salvo.plano ?? null)
      }
      for (const chave of await $.store.keys()) {
        if (!chave.startsWith('sessao:')) continue
        const v = (await $.store.get(chave)) as { quando?: number } | undefined
        if (!v?.quando || agora - v.quando > 14 * 24 * 60 * MIN) await $.store.delete(chave)
      }
    } catch { /* sem memória guardada, começa vazio */ }

    // A cada 30 segundos: redesenha o relógio.
    await lerLimites($)
    $.clock.every(30_000, () => { $.ui.invalidate('ui.render') })
    return next(e)
  })

  // Limites em tempo real: o motor avisa quando uma janela anda um ponto ou o gasto cresce.
  on('session.measure', async ($, e, next) => {
    if (e.changed.includes('rateLimits') || e.changed.includes('cost')) await anotarLimites($, e)
    return next(e)
  }).catch(($, e, next) => next(e))

  on('prompt.submit', async ($, e, next) => {
    // Mapa de trabalho: aviso de tarefa em segundo plano entregue no meio de um turno.
    if (e.origin !== undefined && e.origin.kind !== 'task-notification') pasted = taskNotice(e.text)
    await semFalha(async () => {
      if (e.origin?.kind !== 'task-notification') return
      const notice = taskNotice(e.text)
      if (notice?.status !== undefined) await mapaEncerrar($, notice.id, notice.status)
    })
    const texto = typeof e.text === 'string' ? e.text : ''
    if (texto && !texto.startsWith('/')) await mudar($, 'ultimoPedido', () => texto)
    await mudar($, 'vez', () => 'claude' as Vez)
    return next(e)
  })

  // De quem é a vez: o turno do Claude começa e termina.
  on('turn.start', async ($, e, next) => {
    // Mapa de trabalho: mensagem nova (ou aviso de tarefa em segundo plano, que não é mensagem da pessoa).
    const lido = e.agentId === undefined ? taskNotice(e.text) : undefined
    const notice = lido !== undefined && lido.id === pasted?.id && lido.status === pasted.status ? undefined : lido
    if (e.agentId === undefined) pasted = undefined
    if (notice !== undefined) {
      if (notice.status !== undefined) await mapaEncerrar($, notice.id, notice.status)
    } else if (e.agentId === undefined && e.text !== '') {
      mapaMudar($, b => (b.faults === undefined ? b : { ...b, faults: {} }))
      await mapaComecar($, { station: 'you', label: t.newMessage, from: 'inbound', status: 'ok' })
    }
    if (e.agentId === undefined) {
      await mudar($, 'turno', () => e.turnId)
      await mudar($, 'vez', () => 'claude' as Vez)
    }
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    // Mapa de trabalho: fim de subagente, ou resposta pronta (ou turno interrompido) no turno principal.
    if (e.agentId !== undefined) {
      const agentId = e.agentId
      await semFalha(async () => {
        const agora = await $.clock.now()
        mapaMudar($, b => fimDoSubagente(b, agora, agentId))
      })
    } else {
      costs.turnEnded()
      await mapaComecar($, {
        station: 'you',
        label: e.isAborted ? t.turnAborted : t.answerReady,
        status: e.isAborted ? 'err' : 'ok',
        ...(e.isAborted ? {} : { mark: 'done' as const }),
      })
      await semFalha(async () => {
        const agora = await $.clock.now()
        mapaMudar($, b => fecharAbertas(b, agora))
      })
    }
    if (e.agentId === undefined) {
      await mudar($, 'turno', () => '')
      const p = est.plano
      if (p && p.etapas.length && !p.concluido) {
        await mudar($, 'vez', () => 'voce' as Vez)
        await mudar($, 'plano', v => (v ? { ...v, fazendo: undefined } : v))
        await notificar($, 'O Claude parou e espera sua resposta.')
      }
      const uso = await usoCincoHoras($)
      if (uso !== undefined) await mudar($, 'plano', v => (v ? { ...v, usoAgora: uso } : v))
      await guardar($)
    }
    return next(e)
  })

  // Toda chamada: o que está sendo feito, na etapa atual, e o que ela produziu.
  on('tool.call', async ($, e, next) => {
    // Mapa de trabalho: o pulso sai quando a chamada começa e volta quando termina.
    let mapaId: string | undefined
    try {
      const seen = classify(e.tool, e as unknown as Args, setup)
      mapaId = await mapaComecar($, { ...seen, ...(e.agentId === undefined ? { from: 'core' as const } : { from: 'agents' as const, agentId: e.agentId }) })
    } catch { mapaId = undefined }
    if (mapaId !== undefined && e.agentId === undefined) costs.called(mapaId)
    const a = e as unknown as Args
    const tool = String(a.tool)
    const frase = acaoEmPalavras(tool, a)
    const p0 = est.plano
    const ativo = !!p0 && !p0.concluido && p0.etapas.length > 0
    const caminho = arquivoGravado(tool, a)
    const existia = tool !== 'Write'
    if (tool === 'AskUserQuestion') await mudar($, 'vez', () => 'pergunta' as Vez)
    if (ativo && frase && p0?.fazendo !== frase) await mudar($, 'plano', v => (v ? { ...v, fazendo: frase } : v))

    const resultado = await next(e).catch(async falha => {
      await mapaTerminar($, mapaId, 'err')
      throw falha
    })
    {
      const wasRefused = resultado.deny !== undefined || (e.tool_use_id !== undefined && refused.delete(e.tool_use_id))
      const task = wasRefused || resultado.isError === true || !TASK_TOOLS.has(e.tool) ? undefined : taskOf(resultado.result)
      if (task !== undefined && mapaId !== undefined) mapaMudar($, b => emSegundoPlano(b, mapaId, task))
      else await mapaTerminar($, mapaId, wasRefused ? 'block' : resultado.isError === true ? 'err' : 'ok')
    }

    if (tool === 'AskUserQuestion') await mudar($, 'vez', () => 'claude' as Vez)
    const negado = 'deny' in resultado && !!resultado.deny
    const rec = recursoDe(tool, a)
    if (rec || negado) {
      const agora = await $.clock.now()
      await mudar($, 'recursos', v => {
        let lista = v
        if (rec && !negado) lista = anotarRecurso(lista, rec, agora, !!resultado.isError)
        if (negado) lista = anotarRecurso(lista, { tipo: 'bloqueio', nome: frase ?? tool }, agora)
        return lista
      })
      if (negado) $.ui.toast(`Barrado: ${frase ?? tool}`, { timeoutMs: 6000 })
      if (rec && ativo && !negado) await mudar($, 'plano', v => (v ? marcarNaEtapa(v, rec) : v))
    }
    if (ativo && frase) {
      const falhou = !negado && !!resultado.isError
      const gravou = !negado && !falhou ? caminho : null
      const agora = await $.clock.now()
      await mudar($, 'plano', v => (v ? registrar(v, frase, gravou, !existia, falhou, agora) : v))
    }
    return resultado
  }).catch(($, e, next) => next(e))

  // A lista de etapas: criada, avançada, marcada ou concluída.
  on('tool.call', { tool: FERRAMENTAS }, async ($, e, next) => {
    const resultado = await next(e)
    if ('deny' in resultado && resultado.deny) return resultado
    const a = e as unknown as Args
    const agora = await $.clock.now()
    const pedido = est.ultimoPedido
    const antes = est.plano
    let depois: Plano | null = antes
    const nome = String(a.tool)

    if (nome.endsWith('update_plan')) {
      const itens = lista(a.items)
      if (itens.length) {
        const novas = itens.map(i => {
          const x = i as Args
          return { nome: String(x.content ?? 'Etapa'), situacao: situacaoDe(x.status) }
        })
        depois = trocarEtapas(antes, novas, agora, pedido, a.scope === 'new_task' || a.scope === 'first_task')
      } else if (antes && a.advance) {
        depois = avancar(antes, agora)
      } else if (antes && (a.done !== undefined || a.start !== undefined)) {
        depois = marcar(antes, lista(a.done).map(Number), a.start === undefined ? undefined : Number(a.start), agora)
      }
    } else if (nome.endsWith('wrap_up')) {
      if (antes && !antes.concluido) depois = concluirTudo(antes, agora)
    } else if (nome === 'TodoWrite') {
      const novas = lista(a.todos).map(i => {
        const x = i as Args
        return { nome: String(x.content ?? 'Etapa'), situacao: situacaoDe(x.status) }
      })
      depois = trocarEtapas(antes, novas, agora, pedido, false)
    } else if (nome === 'TaskCreate') {
      const r = (resultado as { result?: { task?: { id?: string } } }).result
      const base = antes && !antes.concluido ? antes : trocarEtapas(null, [], agora, pedido, true)
      depois = { ...base, etapas: [...base.etapas, { nome: String(a.subject ?? 'Etapa'), situacao: 'falta', id: r?.task?.id }], atualizado: agora }
      delete depois.concluido
    } else if (nome === 'TaskUpdate' && antes) {
      const id = String(a.taskId ?? '')
      const status = a.status
      let etapas = antes.etapas.map(x => ({ ...x }))
      if (status === 'deleted') etapas = etapas.filter(x => x.id !== id)
      else {
        const alvo = etapas.find(x => x.id === id)
        if (alvo && status) {
          const s = situacaoDe(status)
          if (s === 'agora' && !alvo.inicio) alvo.inicio = agora
          if (s === 'feita') { alvo.fim = agora; alvo.inicio = alvo.inicio ?? agora }
          alvo.situacao = s
        }
        if (alvo && typeof a.subject === 'string') alvo.nome = a.subject
      }
      depois = trocarEtapas(antes, etapas.map(x => ({ nome: x.nome, situacao: x.situacao })), agora, pedido, false)
      depois.etapas.forEach((x, i) => { x.id = etapas[i]?.id; x.acoes = etapas[i]?.acoes; x.usou = etapas[i]?.usou })
    }

    if (depois && depois !== antes) {
      const novo = !antes || antes.concluido || antes.inicio !== depois.inicio
      if (novo) {
        const uso = await usoCincoHoras($)
        if (uso !== undefined) depois = { ...depois, usoInicio: uso, usoAgora: uso }
        await mudar($, 'etapaAberta', () => 0)
      }
      if (depois.concluido) depois = { ...depois, fazendo: undefined }
      const final = depois
      await mudar($, 'plano', () => final)
      if (final.concluido && !antes?.concluido) {
        await mudar($, 'vez', () => 'claude' as Vez)
        await notificar($, `Tarefa concluída em ${duracao(final.concluido - final.inicio)}.`)
      }
      if (novo && final.etapas.length >= 2 && !(est.fechadoPelaPessoa)) {
        void $.ui.open({ id: PAINEL, title: TITULO, columns: LARGURA })
      }
      await guardar($)
    }
    return resultado
  }).catch(($, e, next) => next(e))

  on('command.run', { command: 'progresso' }, async $ => {
    const abertos = await $.ui.panes()
    if (abertos.some(p => p.id === PAINEL)) {
      await $.ui.close({ id: PAINEL })
      await mudar($, 'fechadoPelaPessoa', () => true)
      return { text: 'Painel do andamento fechado. Digite /progresso para abrir de novo.' }
    }
    await mudar($, 'fechadoPelaPessoa', () => false)
    await $.ui.open({ id: PAINEL, title: TITULO, columns: LARGURA })
    return { text: 'Painel do andamento aberto.' }
  })

  on('ui.close', async ($, e, next) => {
    if (e.id === PAINEL && e.origin.kind === 'person') await mudar($, 'fechadoPelaPessoa', () => true)
    return next(e)
  })

  // Último desenho de cada superfície: a próxima versão anima a partir dele.
  const anteriores = novosAnteriores()
  const usosAnteriores = novosUsos()

  on('ui.render', { component: 'Pane', requestId: PAINEL }, async ($, e) => {
    const { Box, Text, Button, Select } = $.ui.resolve(e)
    const p = est.plano
    const agora = await $.clock.now()
    const aVez = est.vez
    const recolhido = est.compacto
    const aberta = est.etapaAberta
    const turnoAtual = est.turno
    const quadro = est.board
    // Contexto e modelo entram no bloco de uso, junto do gasto.
    const lim: UsoVisto = { ...(est.limites ?? {}), contexto: quadro.context, modelo: quadro.model ? shortModel(quadro.model) : undefined }
    const segundoPlano = quadro.entries.filter(EM_SEGUNDO_PLANO).length
    const nCurso = quadro.entries.filter(EM_CURSO).length
    const nErros = quadro.entries.filter(COM_ERRO).length
    const filtro = est.filtroAcoes
    const todosRecursos = est.recursosTodos
    const semGraficos = est.graficosOcultos
    const botaoGraficos = (
      <Button key="graficos" plain dimColor label={semGraficos ? 'Mostrar distribuição e tempo' : 'Ocultar distribuição e tempo'}
        onPress={() => mudar($, 'graficosOcultos', v => !v)} />
    )
    const recolhido0 = recolhido && !!p && p.etapas.length > 0

    // Uso do plano: anéis no app, barras no terminal.
    let uso: JSX.Element
    if (e.surface === 'terminal') {
      const { Progress } = $.ui.resolve(e)
      const linha = (nome: string, j: { pct: number; renova?: string } | undefined, semanal: boolean) => j && (
        <Box flexDirection="column">
          <Text>{nome} <Text weight="semibold" color={corDoUso(j.pct)}>{Math.round(j.pct)}%</Text> <Text dimColor>· {renovaEm(j.renova, agora, semanal)}</Text></Text>
          <Progress label={`${nome}: uso do limite`} value={Math.min(100, j.pct)} max={100} valueText={`${Math.round(j.pct)}%`} color={corDoUso(j.pct)} />
        </Box>
      )
      uso = (
        <Box flexDirection="column">
          <Text dimColor>USO DO PLANO</Text>
          {!lim.sessao && !lim.semana && <Text dimColor wrap="wrap">Os limites aparecem depois da primeira resposta.</Text>}
          {linha('Sessão atual', lim.sessao, false)}
          {linha('Semana', lim.semana, true)}
          {lim.custo !== undefined && <Text dimColor>Esta conversa: US$ {lim.custo.toFixed(2).replace('.', ',')}</Text>}
        </Box>
      )
    } else {
      const { Svg } = $.ui.resolve(e)
      const chaveUso = `${e.surface}:${recolhido0 ? 'c' : 'p'}`
      const u = recolhido0 ? svgUso(lim, agora, usosAnteriores.get(chaveUso) ?? null, true) : svgTopo(lim, null, agora, usosAnteriores.get(chaveUso) ?? null, null)
      if (recolhido0 || !p || !p.etapas.length) usosAnteriores.set(chaveUso, 'uso' in u ? u.uso : u.agora)
      uso = <Svg source={u.svg} alt={textoUso(lim, agora)} />
    }

    // Recursos da conversa: o que entrou no trabalho, com os bloqueios primeiro.
    const usados = est.recursos
    let rec: JSX.Element
    if (e.surface === 'terminal') {
      const linhas = linhasRecursos(usados)
      rec = (
        <Box flexDirection="column">
          <Text dimColor>RECURSOS DA CONVERSA</Text>
          {!linhas.length && <Text dimColor wrap="wrap">Nenhum ainda.</Text>}
          {linhas.map(x => <Text color={x.problema ? COR.erro : undefined} wrap="truncate-end">{x.texto}</Text>)}
        </Box>
      )
    } else {
      const { Svg } = $.ui.resolve(e)
      const d = svgRecursos(usados, todosRecursos)
      const nRecolhiveis = recolhiveis(usados).length
      rec = (
        <Box flexDirection="column">
          <Svg source={d.svg} alt={textoRecursos(usados)} />
          {nRecolhiveis > 0 && (
            <Button key="recursos-todos" plain dimColor label={todosRecursos ? 'Recolher os usados uma vez só' : `Mostrar os ${nRecolhiveis} usados uma vez só`}
              onPress={() => mudar($, 'recursosTodos', v => !v)} />
          )}
        </Box>
      )
    }

    // Mapa de trabalho e as últimas ações, desenhados pelo código do lot-map.
    const pecas = $.ui.resolve(e)
    const mapa = desenharMapa(pecas, est.board, agora, setup, e.surface, 'mapa')
    // Últimas ações com filtro: todas, as que seguem em curso e as que deram erro ou foram barradas.
    const regra = filtro === 'curso' ? EM_CURSO : filtro === 'erros' ? COM_ERRO : undefined
    const vazio = filtro === 'curso' ? 'Nenhuma ação em curso.' : 'Nenhuma ação com erro ou barrada.'
    const filtros = (
      <Box flexDirection="row" gap={2} flexWrap="wrap">
        <Button key="filtro-todas" label={filtro === 'todas' ? '● Todas' : 'Todas'} plain dimColor={filtro !== 'todas'} onPress={() => mudar($, 'filtroAcoes', () => 'todas')} />
        <Button key="filtro-curso" label={`${filtro === 'curso' ? '● ' : ''}Em curso ${nCurso}`} plain dimColor={filtro !== 'curso'} onPress={() => mudar($, 'filtroAcoes', () => 'curso')} />
        <Button key="filtro-erros" label={`${filtro === 'erros' ? '● ' : ''}Erros ${nErros}`} plain dimColor={filtro !== 'erros'} onPress={() => mudar($, 'filtroAcoes', () => 'erros')} />
      </Box>
    )
    let registro: JSX.Element
    if (e.surface === 'terminal') {
      registro = (
        <Box flexDirection="column">
          <Text dimColor>ÚLTIMAS AÇÕES</Text>
          {desenharMapa(pecas, est.board, agora, setup, e.surface, 'registro')}
        </Box>
      )
    } else {
      // No app, as ações seguem o desenho das etapas e dos recursos.
      const t = setup.t
      const linhas: LinhaAcao[] = foldRows(regra ? quadro.entries.filter(regra) : quadro.entries, 10, setup.subagentNames).map(row => {
        const x = row.entry
        const situacao: LinhaAcao['situacao'] = x.mark === 'switch' ? 'troca' : x.status === 'run' ? (x.task !== undefined ? 'plano' : 'curso') : x.status === 'ok' ? 'feita' : 'erro'
        const tempo = x.endedAt === undefined ? (x.task !== undefined ? '2º plano' : 'em curso') : row.tookMs > 0 ? formatMs(row.tookMs, t) : ''
        return { situacao, onde: t.stations[x.station], rotulo: x.label, tempo, vezes: row.times }
      })
      const { Svg: SvgAcoes } = $.ui.resolve(e)
      const a = svgAcoes(linhas, regra ? vazio : undefined)
      registro = (
        <Box flexDirection="column">
          <SvgAcoes source={a.svg} alt={textoAcoes(linhas)} />
          {filtros}
        </Box>
      )
    }

    if (!p || !p.etapas.length) {
      return (
        <Box flexDirection="column" gap={1} width={e.surface === 'terminal' ? 34 : undefined} paddingX={e.surface === 'terminal' ? 0 : 'sm'}>
          {uso}
          {mapa}
          <Text weight="semibold">Nenhuma tarefa em andamento</Text>
          <Text dimColor wrap="wrap">O andamento aparece aqui quando o Claude montar a lista de etapas de uma tarefa.</Text>
          {rec}
          {registro}
        </Box>
      )
    }

    const r = retrato(p, agora, aVez)
    const ativa = r.estado !== 'concluida'
    const podeParar = ativa && aVez === 'claude' && !!turnoAtual

    // Controles: recolher ou expandir e parar o Claude.
    const controles = (
      <Box flexDirection="row" gap={1}>
        <Button key="tamanho" label={recolhido ? 'Expandir' : 'Recolher'} onPress={() => mudar($, 'compacto', v => !v)} />
        {podeParar && <Button key="parar" label="Parar o Claude" onPress={async () => { await $.turn.abort({ turnId: turnoAtual }) }} />}
      </Box>
    )

    const arquivos = !recolhido && r.arquivos.length > 0 && (
      <Box flexDirection="column">
        <Text dimColor>ARQUIVOS {r.estado === 'concluida' ? 'ENTREGUES' : 'DA TAREFA'}</Text>
        {r.arquivos.slice(-6).reverse().map(a => (
          <Text key={`arquivo-${a.caminho}`} wrap="truncate-end">{`${a.acao === 'criado' ? 'Novo' : 'Alterado'}: ${nomeDoArquivo(a.caminho)}`}</Text>
        ))}
      </Box>
    )

    const comAcoes = r.etapas.map((x, i) => ({ ...x, n: i + 1 })).filter(x => x.situacao !== 'falta')
    const seletor = !recolhido && comAcoes.length > 0 && (
      // Texto em cima e seletor embaixo, os dois dentro da largura da coluna dos desenhos.
      <Box flexDirection="column" gap={0} alignSelf="flex-start" alignItems="stretch">
        <Text dimColor wrap="wrap">Ver o que foi feito numa etapa</Text>
        <Select key="etapa" value={String(aberta)}
          options={[{ value: '0', label: 'Escolha uma etapa' }, ...comAcoes.map(x => ({ value: String(x.n), label: `${x.n}. ${x.nome.length > 22 ? x.nome.slice(0, 21).trimEnd() + '…' : x.nome}` }))]}
          onSelect={v => { void mudar($, 'etapaAberta', () => Number(v) || 0) }} />
      </Box>
    )

    if (e.surface === 'terminal') {
      const { Raster, Progress } = $.ui.resolve(e)
      const c = contar(p)
      const lado = 14
      const marca = (s: string) => (s === 'feita' ? '✓' : s === 'agora' ? '●' : '○')
      return (
        <Box flexDirection="column" gap={1} width={30}>
          {uso}
          <Box flexDirection="column">
            <Text weight="semibold" color={r.cor}>● {r.rotulo}</Text>
            {(r.aviso ?? r.agora) && <Text wrap="wrap">{r.aviso ?? r.agora}</Text>}
            {r.naEtapa && !r.aviso && <Text dimColor>{r.naEtapa}</Text>}
          </Box>
          <Box flexDirection="column">
            <Text weight="semibold">{r.percentual}% <Text dimColor>· {r.feitas} de {r.total} concluídas</Text></Text>
            <Progress label="Andamento" value={r.feitas} max={Math.max(1, r.total)} valueText={`${r.percentual}%`} color={COR.feita} />
          </Box>
          {!recolhido && (
            <Box flexDirection="column">
              <Text dimColor>DISTRIBUIÇÃO</Text>
              <Raster key="pizza" columns={lado} rows={lado / 2} cells={mosaico(lado, lado / 2, corDaPizza(c, lado))} />
              <Text><Text color={COR.feita}>●</Text> Concluídas {r.feitas}</Text>
              <Text><Text color={COR.agora}>●</Text> Em andamento {r.emCurso}</Text>
              <Text><Text dimColor>●</Text> Pendentes {r.pendentes}</Text>
            </Box>
          )}
          <Box flexDirection="column">
            <Text dimColor>{r.estado === 'concluida' ? 'RESUMO' : 'TEMPO'}</Text>
            {!recolhido && <Raster key="anel" columns={lado} rows={lado / 2} cells={mosaico(lado, lado / 2, corDoAnel(r.tempo.fracao, r.tempo.cor, lado))} />}
            <Text weight="semibold" color={r.tempo.cor}>{r.tempo.valor} {r.tempo.legenda}</Text>
            {!recolhido && r.tempo.linhas.map(l => <Text dimColor wrap="wrap">{l}</Text>)}
          </Box>
          {!recolhido && (
            <Box flexDirection="column">
              <Text dimColor>ETAPAS</Text>
              {r.etapas.slice(0, 10).map(x => (
                <Text color={x.situacao === 'feita' ? COR.feita : x.situacao === 'agora' ? COR.agora : undefined} dimColor={x.situacao === 'falta'} weight={x.situacao === 'agora' ? 'semibold' : 'regular'} wrap="truncate-end">
                  {marca(x.situacao)} {x.nome}{x.duracao ? `  ${x.duracao}` : ''}
                </Text>
              ))}
            </Box>
          )}
          {!recolhido && rec}
          {!recolhido && mapa}
          {!recolhido && registro}
          {arquivos}
          {controles}
        </Box>
      )
    }

    const { Svg } = $.ui.resolve(e)
    const chave = `${e.surface}:${recolhido ? 'c' : 'p'}`
    // O estado (de quem é a vez e a etapa) fica entre o mapa e as etapas, que ele resume;
    // no painel recolhido, que não tem mapa nem etapas, segue no alto.
    const est0 = svgEstado(r, segundoPlano)
    const estado = <Svg source={est0.svg} alt={`${r.rotulo.toLowerCase()}${r.atual ? `, etapa ${r.atual} de ${r.total}` : ''}.${r.aviso ? ` ${r.aviso}` : r.agora ? ` Agora: ${r.agora}.` : ''}${segundoPlano ? ` ${segundoPlano} em segundo plano.` : ''}`} />
    if (recolhido) {
      const d = svgCompacto(r, anteriores.get(chave) ?? null)
      anteriores.set(chave, d.agora)
      return (
        <Box flexDirection="column" gap={1} paddingX="sm">
          {estado}
          {uso}
          <Svg source={d.svg} alt={textoAlternativo(r)} />
          {controles}
        </Box>
      )
    }
    // Os quatro círculos num bloco só: uso da sessão e da semana, distribuição e tempo.
    const chaveTopo = `${e.surface}:p`
    const d = svgTopo(lim, r, agora, usosAnteriores.get(chaveTopo) ?? null, anteriores.get(chave) ?? null, !semGraficos)
    usosAnteriores.set(chaveTopo, d.uso)
    if (d.painel) anteriores.set(chave, d.painel)
    const et = svgEtapas(r)
    const det = aberta ? svgDetalhe(r, aberta) : null
    return (
      <Box flexDirection="column" gap={1} paddingX="sm">
        <Box flexDirection="column">
          <Svg source={d.svg} alt={`${textoUso(lim, agora)} ${textoAlternativo(r)}`} />
          {botaoGraficos}
        </Box>
        {mapa}
        {estado}
        <Svg source={et.svg} alt={`Etapas: ${r.etapas.map((x, i) => `${i + 1}. ${x.nome} (${x.situacao === 'feita' ? 'concluída' : x.situacao === 'agora' ? 'em andamento' : 'pendente'})`).join('; ')}`} />
        {rec}
        {seletor}
        {det && <Svg source={det.svg} alt="O que foi feito na etapa escolhida" />}
        {registro}
        {arquivos}
        {controles}
      </Box>
    )
  })

  // Faixa curta acima da caixa de texto: o mesmo retrato, numa linha.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const p = est.plano
    if (e.props.hasSurvey || !p || !p.etapas.length || p.concluido) return next(e)
    const { Box, Text, Button, Progress } = $.ui.resolve(e)
    const r = retrato(p, await $.clock.now(), est.vez)
    const tempo = `${r.tempo.valor} ${r.tempo.legenda}`
    const texto = r.estado === 'esperando' ? `${r.rotulo.toLowerCase()} · ${r.percentual}%` : `${r.percentual}% · etapa ${r.atual || r.total} de ${r.total} · ${tempo}`
    return (
      <Box flexDirection="row" gap={1} alignItems="center">
        <Box width={14}>
          <Progress label="Andamento" value={r.feitas} max={Math.max(1, r.total)} valueText={`${r.percentual}%`} color={COR.feita} />
        </Box>
        <Text><Text color={r.cor}>●</Text> {texto}</Text>
        <Button key="ver" label="Ver painel" plain onPress={async () => {
          await mudar($, 'fechadoPelaPessoa', () => false)
          await $.ui.open({ id: PAINEL, title: TITULO, columns: LARGURA })
        }} />
      </Box>
    )
  })
}
