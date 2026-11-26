// O painel do mapa de trabalho, do Mod lot-map (github.com/alexeyw/lot-map, Aleksei Volodin, licença MIT), em duas
// partes para o Andamento da tarefa: o mapa com a linha do agora, e o registro das últimas ações. Nesta cópia o desenho
// não fala com o Claude Code: recebe as peças de tela, o quadro e a hora, e devolve a parte pedida.
import type { Board, StationId } from '../../types/valores'
import { LIST_ROWS, STATIONS, describeNow, drawMap, foldRows, formatMs, formatTokens, nowParts } from './map'
import type { Row, Setup } from './map'
import { novosTempos } from './pecas'
import type { Elemento, ParteDoMapa, Pecas } from './pecas'

const TIME_COLUMN = 6
const TIME_AND_COST_COLUMN = 12

export function desenharMapa(
  pecas: Pecas,
  state: Board,
  now: number,
  setup: Setup,
  surface: string,
  parte: ParteDoMapa,
): Elemento {
  const { Box, Text, Svg } = pecas
  const { t } = setup
  const column = Math.max(8, ...Object.values(t.stations).map(name => name.length))
  const size = setup.textSize

  if (parte === 'mapa') {
    const agora = nowParts(state, t)
    const linhaDoAgora = (
      <Box flexDirection="row" gap={1} alignItems="flex-start">
        <Box flexGrow={1} flexShrink={1} minWidth={0}>
          <Text mono size={size} color="text" wrap="truncate-end">
            {agora.what}
          </Text>
        </Box>
        {surface === 'terminal' && agora.meter !== ''
          ? [
              <Box flexShrink={0}>
                <Text mono tabular size={size} dimColor>
                  {agora.meter}
                </Text>
              </Box>,
            ]
          : []}
      </Box>
    )
    if (surface === 'terminal' || Svg === undefined) {
      const sum = (id: StationId): string => (setup.contextCost && (state.spent?.[id] ?? 0) > 0 ? ` +${formatTokens(state.spent?.[id] ?? 0)}` : '')
      const tally = STATIONS.filter(s => (state.counts[s.id] ?? 0) > 0).map(s => `${t.stations[s.id]} ${state.counts[s.id]}${sum(s.id)}`).join(' · ')
      return (
        <Box flexDirection="column">
          {linhaDoAgora}
          <Text dimColor>{tally === '' ? t.noCounts : tally}</Text>
        </Box>
      )
    }
    return (
      <Box flexDirection="column">
        <Svg source={drawMap(state, now, setup)} alt={`${t.title}. ${describeNow(state, t)}`} />
        {linhaDoAgora}
      </Box>
    )
  }

  // Quanto tempo levou cada resposta, da mensagem da pessoa até ela.
  const turnMs = novosTempos()
  let askedAt: number | undefined
  for (const x of state.entries) {
    if (x.station === 'you' && x.from === 'inbound' && x.mark === undefined) askedAt = x.startedAt
    if (x.mark === 'done' && askedAt !== undefined) {
      turnMs.set(x.id, x.startedAt - askedAt)
      askedAt = undefined
    }
  }
  const drawRow = ({ entry, times, tookMs, tokens, isShared }: Row): Elemento => {
    const isSwitch = entry.mark === 'switch'
    const mark = isSwitch ? '◆' : entry.status === 'run' ? '●' : entry.status === 'ok' ? '·' : '✕'
    const whole = turnMs.get(entry.id)
    const took = entry.endedAt === undefined ? t.running : whole !== undefined && whole > 0 ? formatMs(whole, t) : tookMs > 0 ? formatMs(tookMs, t) : '—'
    const isMoment = took === '—'
    const cost = setup.contextCost && tokens !== undefined ? ` ${isShared ? '~' : ''}+${formatTokens(tokens)}` : ''
    const color = entry.status === 'run' ? 'ide' : isSwitch ? 'claude' : entry.status === 'ok' ? undefined : 'error'
    const line = `${mark} ${t.stations[entry.station].padEnd(column)} ${entry.label}${times > 1 ? `  +${times - 1}` : ''}`
    const isDim = entry.status === 'ok' && !isSwitch
    // Nesta cópia a linha longa fica cortada na borda (o original tem um botão que a abre).
    const isOpen = false
    return (
      <Box flexDirection="row" gap={1} alignItems="flex-start">
        <Box flexGrow={1} flexShrink={1} minWidth={0}>
          <Text mono size={size} color={color} dimColor={isDim} wrap={isOpen ? 'wrap' : 'truncate-end'}>
            {line}
          </Text>
        </Box>
        <Box flexShrink={0} minWidth={setup.contextCost ? TIME_AND_COST_COLUMN : TIME_COLUMN} justifyContent="flex-end">
          <Text mono tabular size={size} color={isMoment ? undefined : color} dimColor={isDim || isMoment} wrap="truncate-end">
            {`${took}${cost}`}
          </Text>
        </Box>
      </Box>
    )
  }
  const rows = foldRows(state.entries, LIST_ROWS, setup.subagentNames).map(drawRow)
  return <Box flexDirection="column">{rows.length > 0 ? rows : [<Text dimColor>{t.nothingYet}</Text>]}</Box>
}
