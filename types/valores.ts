export type Situacao = 'feita' | 'agora' | 'falta'
export type Etapa = {
  nome: string
  situacao: Situacao
  id?: string
  inicio?: number
  fim?: number
  acoes?: string[] // o que foi feito durante a etapa, em palavras comuns
  usou?: string[]  // habilidades, conectores e assistentes usados na etapa
}
export type Arquivo = { caminho: string; acao: 'criado' | 'alterado'; quando: number }
export type Erro = { quando: number; oque: string }
export type Plano = {
  tarefa: string
  etapas: Etapa[]
  inicio: number
  atualizado: number
  concluido?: number
  arquivos?: Arquivo[]
  erros?: Erro[]
  fazendo?: string     // a ação em curso, em palavras comuns
  usoInicio?: number   // percentual do limite de 5 horas quando a tarefa começou
  usoAgora?: number    // o mesmo percentual na última leitura
}
// De quem é a vez: o Claude trabalhando, o Claude esperando uma resposta sua.
export type Vez = 'claude' | 'voce' | 'pergunta'

// Uso do plano: a janela de 5 horas (a "sessão atual" do Claude) e a semanal, com o gasto da conversa.
export type Janela = { pct: number; renova?: string }
export type Limites = { sessao?: Janela; semana?: Janela; custo?: number; lido: number }
// Recursos da conversa: o que entrou no trabalho e o que foi barrado.
export type TipoRecurso = 'skill' | 'conector' | 'agente' | 'bloqueio' | 'autorizacao'
export type Recurso = { tipo: TipoRecurso; nome: string; vezes: number; falhas?: number; ultima: number }

// Mapa de trabalho, do Mod lot-map (Aleksei Volodin, licença MIT).
export type StationId =
  | 'you' | 'model' | 'memory' | 'files' | 'shell'
  | 'web' | 'browser' | 'agents' | 'skills' | 'hooks'
  // As IAs de fora que o Claude chama, do Andamento da tarefa.
  | 'gemini' | 'chatgpt' | 'notebooklm'

export type Status = 'run' | 'ok' | 'err' | 'block'

/** One action on the map. Labels carry names and record numbers, never the text of a memory. */
export type Entry = {
  id: string
  station: StationId
  label: string
  /** Where the pulse starts: the core, the agents station, or the station itself (a signal coming in). */
  from: 'core' | 'agents' | 'inbound'
  startedAt: number
  endedAt?: number
  status: Status
  /** The subagent whose loop made the call; absent for the main loop. */
  agentId?: string
  /** The background task the call started; the row stays open until that task reports back. */
  task?: string
  /** A moment the map marks: the model changed, or the answer is ready. */
  mark?: 'switch' | 'done'
  /** With `contextCost`: about how many tokens the context grew by with this call's answer. A number, never content. */
  tokens?: number
  /** The growth was one step's, shared evenly with the other calls of that step: shown with `~`. */
  shared?: boolean
}

export type Board = {
  entries: Entry[]
  counts: Partial<Record<StationId, number>>
  model?: string
  step?: number
  /** How many of the memory station's count a hook brought unasked. */
  pushed?: number
  /** Errors and refusals per station since the person's last message. */
  faults?: Partial<Record<StationId, number>>
  /** Subagents whose loops are still going. */
  agents?: string[]
  /** How full the context window is, 0 to 100. */
  context?: number
  /** With `contextCost`: about how many tokens each station's calls added to the context this session. */
  spent?: Partial<Record<StationId, number>>
  /** When the model last changed. */
  switchedAt?: number
  /** The row of the feed the person opened to read whole: its entry's id. */
  open?: string
  /** The editor's pane folded to its line of now; kept between sessions as well. */
  minimized?: boolean
  /** How wide the editor draws the map, in CSS pixels; absent, as wide as the pane. Kept between sessions as well. */
  zoom?: number
}
