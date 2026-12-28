// Retrato único do andamento e os desenhos do painel.
// Tudo o que o painel, a faixa e o terminal mostram sai de `retrato()`: um só cálculo,
// para que nenhum indicador fique atrás dos outros.
import type { Arquivo, Etapa, Plano, Recurso, TipoRecurso, Vez } from '../types/valores'
import { duracao, estimarRestante, hora } from './logica'

const MIN = 60_000

// Uma paleta só, a mesma do mapa: dourado (estrutura, concluído, uso folgado), laranja do Claude (atividade),
// kraft (esperando você) e vermelho (erro e limite quase no fim), sobre os cinzas quentes.
export const COR = {
  feita: '#D9A441',     // concluída
  agora: '#D97757',     // em andamento (o laranja do Claude)
  espera: '#D4A27F',    // esperando você (kraft)
  erro: '#E5484D',      // ação que deu erro (argila)
} as const

// As cores acima pintam formas (barras, fatias, pontos). Texto colorido usa a variante de cada tema,
// que lê com contraste de pelo menos 4,5:1 sobre o fundo claro e sobre o escuro.
export const TEXTO = {
  claro: { feita: '#86600F', agora: '#A9502F', espera: '#8C5A2B', erro: '#B4232A', apoio: '#6B6A64' },
  escuro: { feita: '#D9A441', agora: '#D97757', espera: '#D4A27F', erro: '#F0696D', apoio: '#9C9A92' },
} as const
const CLASSE_TEXTO: Record<string, string> = { [COR.feita]: 'xf', [COR.agora]: 'xa', [COR.espera]: 'xe', [COR.erro]: 'xr' }
export const classeTexto = (cor: string): string => CLASSE_TEXTO[cor] ?? 't1'

export type Estado = 'aguardando' | 'andamento' | 'esperando' | 'concluida'

export type Retrato = {
  estado: Estado
  rotulo: string
  cor: string
  total: number
  feitas: number
  emCurso: number
  pendentes: number
  percentual: number          // feitas / total, sem meio-termo
  atual: number               // número da etapa da vez (0 se concluída)
  etapas: { nome: string; situacao: 'feita' | 'agora' | 'falta'; duracao?: string; acoes: string[]; usou: string[] }[]
  agora: string | null        // o que o Claude está fazendo, em palavras comuns
  naEtapa: string | null      // há quanto tempo está na etapa atual
  aviso: string | null        // pedido à pessoa quando a vez é dela
  erros: number
  arquivos: Arquivo[]
  uso: number | null          // pontos percentuais do limite de 5 horas gastos na tarefa
  tempo: {
    fracao: number
    valor: string             // número curto no centro do anel
    legenda: string
    cor: string
    linhas: string[]
  }
}

// Duração curta para o centro do anel: sempre cabe.
export function curta(ms: number): string {
  const min = Math.max(0, Math.round(ms / MIN))
  if (min < 1) return '<1 min'
  if (min < 60) return `${min} min`
  const h = Math.floor(min / 60), r = min % 60
  return r ? `${h}h${String(r).padStart(2, '0')}` : `${h} h`
}

const ESPERA: Record<Exclude<Vez, 'claude'>, [string, string]> = {
  voce: ['AGUARDANDO VOCÊ', 'O Claude parou e espera sua resposta na conversa.'],
  pergunta: ['PERGUNTA PARA VOCÊ', 'O Claude fez uma pergunta. Responda na conversa.'],
}

export function retrato(plano: Plano, agora: number, vez: Vez = 'claude'): Retrato {
  const total = plano.etapas.length
  const feitas = plano.etapas.filter(e => e.situacao === 'feita').length
  const emCurso = plano.etapas.filter(e => e.situacao === 'agora').length
  const pendentes = total - feitas - emCurso
  const percentual = total ? Math.round((feitas / total) * 100) : 0
  const idx = plano.etapas.findIndex(e => e.situacao === 'agora')
  const proxima = plano.etapas.findIndex(e => e.situacao === 'falta')
  const atual = idx >= 0 ? idx + 1 : proxima >= 0 ? proxima + 1 : 0
  const etapaAtual: Etapa | undefined = idx >= 0 ? plano.etapas[idx] : undefined
  const etapas = plano.etapas.map(e => ({
    nome: e.nome, situacao: e.situacao, acoes: e.acoes ?? [], usou: e.usou ?? [],
    duracao: e.situacao === 'feita' && e.inicio && e.fim ? curta(e.fim - e.inicio) : undefined,
  }))
  const uso = plano.usoInicio !== undefined && plano.usoAgora !== undefined ? Math.max(0, Math.round(plano.usoAgora - plano.usoInicio)) : null
  const base = {
    total, feitas, emCurso, pendentes, percentual, atual, etapas, uso,
    erros: plano.erros?.length ?? 0, arquivos: plano.arquivos ?? [],
    agora: null as string | null, naEtapa: null as string | null, aviso: null as string | null,
  }

  if (plano.concluido || (total > 0 && feitas === total)) {
    const fim = plano.concluido ?? agora
    const linhas = [`${hora(plano.inicio)} às ${hora(fim)}`, `${total} etapa${total > 1 ? 's' : ''} concluída${total > 1 ? 's' : ''}`]
    if (base.arquivos.length) linhas.push(`${base.arquivos.length} arquivo${base.arquivos.length > 1 ? 's' : ''} entregue${base.arquivos.length > 1 ? 's' : ''}`)
    if (base.erros) linhas.push(base.erros > 1 ? `${base.erros} ações com erro, refeitas` : '1 ação com erro, refeita')
    if (uso) linhas.push(`Usou ${uso}% do limite de 5 h`)
    return {
      ...base, estado: 'concluida', rotulo: 'CONCLUÍDA', cor: COR.feita, percentual: 100, atual: 0,
      tempo: { fracao: 1, valor: curta(fim - plano.inicio), legenda: 'de duração', cor: COR.feita, linhas },
    }
  }

  base.agora = vez === 'claude' ? plano.fazendo ?? null : null
  base.naEtapa = etapaAtual?.inicio ? `há ${duracao(agora - etapaAtual.inicio)} nesta etapa` : null
  if (vez !== 'claude') base.aviso = ESPERA[vez][1]
  const rotuloDe = (normal: Estado, cor: string): { estado: Estado; rotulo: string; cor: string } => {
    if (vez !== 'claude') return { estado: 'esperando', rotulo: ESPERA[vez][0], cor: COR.espera }
    const rotulo = feitas || emCurso ? 'EM ANDAMENTO' : 'AGUARDANDO'
    return { estado: normal, rotulo, cor }
  }
  const usoLinha = uso ? [`Consumo: ${uso}% do limite de 5 h`] : []

  const decorrido = agora - plano.inicio
  const resto = estimarRestante(plano, agora)
  if (resto === null) {
    return {
      ...base, ...rotuloDe('andamento', COR.agora),
      tempo: {
        fracao: 0, valor: curta(decorrido), legenda: 'decorridos', cor: COR.agora,
        linhas: [`Começou às ${hora(plano.inicio)}`, 'A previsão aparece ao fim da primeira etapa', ...usoLinha],
      },
    }
  }
  return {
    ...base, ...rotuloDe('andamento', COR.agora),
    tempo: {
      fracao: decorrido / Math.max(1, decorrido + resto), valor: `~${curta(resto)}`, legenda: 'restantes', cor: COR.agora,
      linhas: [`Término previsto às ${hora(agora + resto)}`, 'Estimativa pelo ritmo atual', ...usoLinha],
    },
  }
}

// Medidas: uma largura de coluna e um traço para barra e anel.
// Largura da coluna em pixels (300 desde a 0.7.0, para acompanhar o mapa de trabalho) e quantos caracteres cabem numa linha.
export const L = 300
const CH = Math.round(L / 7.1)
const TRACO = 7
const DIAM = 100
// Duas colunas iguais: pizza e tempo, sessão e semana, sempre no mesmo lugar e no mesmo tamanho.
const VAO = 16
const COL = (L - VAO) / 2
const CENTROS = [COL / 2, COL + VAO + COL / 2] as const
const MARGEM = 6
const FONTE = `-apple-system, BlinkMacSystemFont, 'Helvetica Neue', Helvetica, Arial, sans-serif`
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const anima = (attr: string, de: string, para: string) =>
  de === para ? '' : `<animate attributeName="${attr}" from="${de}" to="${para}" dur="0.7s" calcMode="spline" keyTimes="0;1" keySplines=".32 .72 0 1" fill="freeze"/>`

// Estilo comum a todos os desenhos: cinzas quentes da Anthropic no tema claro e no escuro.
const ESTILO = `<style>
svg{--t1:#141413;--t2:#3D3D3A;--t3:${TEXTO.claro.apoio};--trilho:#E8E6DC;--pend:#B0AEA5;--fundo:#FAF9F5;--xf:${TEXTO.claro.feita};--xa:${TEXTO.claro.agora};--xe:${TEXTO.claro.espera};--xr:${TEXTO.claro.erro};color-scheme:light dark}
@media (prefers-color-scheme: dark){svg{--t1:#FAF9F5;--t2:#D1CFC5;--t3:${TEXTO.escuro.apoio};--trilho:#3D3D3A;--pend:#6E6C66;--fundo:#262624;--xf:${TEXTO.escuro.feita};--xa:${TEXTO.escuro.agora};--xe:${TEXTO.escuro.espera};--xr:${TEXTO.escuro.erro}}}
text{font-family:${FONTE};font-variant-numeric:tabular-nums}
.t1{fill:var(--t1)}.t2{fill:var(--t2)}.t3{fill:var(--t3)}
.cap{font-size:11px;letter-spacing:.09em;fill:var(--t3);font-weight:600}
.forte{font-weight:600}.p{font-size:13px}.pp{font-size:12px}
.num{font-size:18px;font-weight:600;letter-spacing:-.01em}.pct{font-size:13px;font-weight:500;fill:var(--t3)}
.num2{font-weight:600}.valor{font-weight:600;letter-spacing:-.01em;fill:var(--t1)}
.trilho{fill:var(--trilho)}.trilhoS{stroke:var(--trilho)}.fio{stroke:var(--pend)}
.contorno{stroke:var(--fundo);stroke-width:2.5px}
/* Texto colorido por último, para vencer o cinza de .cap e .t3. */
.xf{fill:var(--xf)}.xa{fill:var(--xa)}.xe{fill:var(--xe)}.xr{fill:var(--xr)}
</style>`
const envolver = (corpo: string, altura: number) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${LARG}" height="${altura}" viewBox="-${MARGEM} 0 ${LARG} ${altura}">${ESTILO}${corpo}</svg>`
export const LARG = L + 2 * MARGEM

export function quebrar(texto: string, porLinha: number, maxLinhas = 2): string[] {
  const palavras = texto.split(/\s+/).filter(Boolean)
  const linhas: string[] = []
  let atual = ''
  for (const p of palavras) {
    if ((atual + ' ' + p).trim().length <= porLinha) atual = (atual + ' ' + p).trim()
    else { if (atual) linhas.push(atual); atual = p }
  }
  if (atual) linhas.push(atual)
  if (linhas.length > maxLinhas) {
    const resto = linhas.slice(maxLinhas - 1).join(' ')
    return [...linhas.slice(0, maxLinhas - 1), resto.length > porLinha ? resto.slice(0, porLinha - 1).trimEnd() + '…' : resto]
  }
  return linhas.map(l => (l.length > porLinha ? l.slice(0, porLinha - 1) + '…' : l))
}

// Bloco de estado: rótulo, posição, o que está acontecendo e, se houver, o que cabe à pessoa.
// Fica num desenho próprio (o painel decide o lugar dele), com um filete na cor do estado à esquerda.
const RECUO = 12
function blocoEstado(r: Retrato, partes: string[], y0: number, segundoPlano = 0): number {
  let y = y0
  const x = RECUO
  const larg = L - RECUO
  const ch = Math.round(larg / 7.1)
  partes.push(`<text x="${x}" y="${y + 11}" class="cap forte ${classeTexto(r.cor)}">${esc(r.rotulo)}</text>`)
  // Sempre "Etapa N de M": é a etapa da vez, e não se confunde com "N de M concluídas" logo abaixo.
  const posicao = r.estado === 'concluida' ? `${r.total} de ${r.total} etapas` : r.atual ? `Etapa ${r.atual} de ${r.total}` : `${r.total} etapas`
  partes.push(`<text x="${L}" y="${y + 11}" text-anchor="end" class="t3 p">${esc(posicao)}</text>`)
  y += 20
  const detalhe = r.aviso ?? r.agora ?? null
  if (detalhe) {
    for (const l of quebrar(detalhe, ch)) {
      partes.push(`<text x="${x}" y="${y + 10}" class="${r.aviso ? 't1 forte' : 't2'} p">${esc(l)}</text>`)
      y += 18
    }
  }
  if (r.naEtapa && !r.aviso) {
    partes.push(`<text x="${x}" y="${y + 10}" class="t3 p">${esc(r.naEtapa)}</text>`)
    y += 18
  }
  if (r.erros && r.estado !== 'concluida') {
    for (const l of quebrar(r.erros > 1 ? `${r.erros} ações deram erro e foram refeitas` : '1 ação deu erro e foi refeita', ch)) {
      partes.push(`<text x="${x}" y="${y + 10}" class="p xr">${esc(l)}</text>`)
      y += 18
    }
  }
  // Tarefas que seguem sozinhas (comando em segundo plano, assistente): explicam as linhas "2º plano" das últimas ações.
  if (segundoPlano > 0) {
    const frase = segundoPlano > 1 ? `${segundoPlano} tarefas seguem em segundo plano` : '1 tarefa segue em segundo plano'
    partes.push(`<circle cx="${x + 4}" cy="${y + 6}" r="3.5" fill="none" stroke-width="1.5" style="stroke:${COR.agora}"/>`)
    partes.push(`<text x="${x + 13}" y="${y + 10}" class="t2 p">${esc(frase)}</text>`)
    y += 18
  }
  partes.unshift(`<rect x="0" y="${y0}" width="3" height="${Math.max(14, y - y0 - 4)}" rx="1.5" style="fill:${r.cor}"/>`)
  return y + 8
}

export function svgEstado(r: Retrato, segundoPlano = 0): { svg: string; altura: number } {
  const partes: string[] = []
  const y = blocoEstado(r, partes, 0, segundoPlano)
  const altura = Math.ceil(y)
  return { svg: envolver(partes.join(''), altura), altura }
}

function blocoPercentual(r: Retrato, partes: string[], y0: number, antes: Anterior | null): number {
  let y = y0
  partes.push(`<text x="0" y="${y + 16}" class="t1 num">${r.percentual}<tspan class="pct">%</tspan></text>`)
  partes.push(`<text x="${L}" y="${y + 16}" text-anchor="end" class="t3 pp">${r.feitas} de ${r.total} concluídas</text>`)
  y += 26
  const feita = r.total ? (r.feitas / r.total) * L : 0
  const emCurso = r.total ? (r.emCurso / r.total) * L : 0
  partes.push(`<rect x="0" y="${y}" width="${L}" height="${TRACO}" rx="${TRACO / 2}" class="trilho"/>`)
  if (emCurso > 0) partes.push(`<rect x="${feita.toFixed(1)}" y="${y}" width="${emCurso.toFixed(1)}" height="${TRACO}" rx="${TRACO / 2}" style="fill:${r.estado === 'esperando' ? COR.espera : COR.agora}" opacity=".55"/>`)
  if (feita > 0) partes.push(`<rect x="0" y="${y}" width="${feita.toFixed(1)}" height="${TRACO}" rx="${TRACO / 2}" style="fill:${COR.feita}">${anima('width', antes ? (antes.barra * L).toFixed(1) : '0', feita.toFixed(1))}</rect>`)
  return y + TRACO + 24
}

// Anel com o texto do centro sempre dentro do círculo: a fonte encolhe se o texto for longo.
function anel(partes: string[], cx: number, cy: number, diam: number, fracao: number, cor: string, valor: string, legenda: string, antes: number | null) {
  const ra = (diam - TRACO) / 2
  const volta = 2 * Math.PI * ra
  const cheio = Math.min(1, Math.max(0, fracao)) * volta
  partes.push(`<circle cx="${cx}" cy="${cy}" r="${ra}" fill="none" class="trilhoS" stroke-width="${TRACO}"/>`)
  if (cheio > 0.5) {
    const de = antes === null ? '0' : (Math.min(1, Math.max(0, antes)) * volta).toFixed(2)
    partes.push(`<circle cx="${cx}" cy="${cy}" r="${ra}" fill="none" style="stroke:${cor}" stroke-width="${TRACO}" stroke-linecap="round" stroke-dasharray="${cheio.toFixed(2)} ${volta.toFixed(2)}" transform="rotate(-90 ${cx} ${cy})">${anima('stroke-dasharray', `${de} ${volta.toFixed(2)}`, `${cheio.toFixed(2)} ${volta.toFixed(2)}`)}</circle>`)
  }
  const interno = (ra - TRACO) * 2 * 0.86
  const tamanho = Math.min(diam / 5.3, interno / Math.max(1, valor.length * 0.58))
  partes.push(`<text x="${cx}" y="${(cy + tamanho * 0.18).toFixed(1)}" text-anchor="middle" class="valor" font-size="${tamanho.toFixed(1)}">${esc(valor)}</text>`)
  if (legenda) partes.push(`<text x="${cx}" y="${(cy + tamanho * 0.18 + 16).toFixed(1)}" text-anchor="middle" class="t3 pp">${esc(legenda)}</text>`)
}

export type Anterior = { barra: number; anel: number }
// Último desenho de cada superfície, para a próxima versão animar a partir dele.
export const novosAnteriores = () => new Map<string, Anterior>()

// Painel completo: estado, percentual, distribuição e tempo (ou resumo, ao concluir).
export type PartePainel = 'tudo' | 'graficos' | 'barra'
export function svgPainel(r: Retrato, antes: Anterior | null, graficos = true, parte: PartePainel = 'tudo'): { svg: string; altura: number; agora: Anterior } {
  const partes: string[] = []
  let y = parte === 'graficos' ? 0 : blocoPercentual(r, partes, 0, antes)
  if (parte === 'barra' && graficos) {
    const altura = Math.ceil(y - 12)
    return { svg: envolver(partes.join(''), altura), altura, agora: { barra: r.total ? r.feitas / r.total : 0, anel: r.tempo.fracao } }
  }
  if (!graficos) {
    // Sem a pizza e o anel (que repetem a barra), o tempo fica numa linha, para a estimativa não se perder.
    partes.push(`<text x="0" y="${y}" class="t1 p forte">${esc(`${r.tempo.valor} ${r.tempo.legenda}`)}</text>`)
    if (r.tempo.linhas[0]) partes.push(`<text x="${L}" y="${y}" text-anchor="end" class="t3 pp">${esc(r.tempo.linhas[0].replace(/^Término previsto às /, 'término às ').replace(/^Começou às /, 'começou às '))}</text>`)
    y += 18
    const altura = Math.ceil(y)
    return { svg: envolver(partes.join(''), altura), altura, agora: { barra: r.total ? r.feitas / r.total : 0, anel: r.tempo.fracao } }
  }
  const titulo = (texto: string) => { partes.push(`<text x="0" y="${y + 10}" class="cap">${esc(texto)}</text>`); y += 22 }

  // Pizza e tempo lado a lado, cada um na sua coluna, com o mesmo diâmetro.
  const [ca, cb] = CENTROS
  const xa = 0, xb = COL + VAO
  partes.push(`<text x="${xa}" y="${y + 10}" class="cap">DISTRIBUIÇÃO</text>`)
  partes.push(`<text x="${xb}" y="${y + 10}" class="cap">${r.estado === 'concluida' ? 'RESUMO' : 'TEMPO'}</text>`)
  y += 22
  const topo = y
  const cx = ca, cy = y + DIAM / 2, raio = DIAM / 2
  const fatias: [number, string, string][] = [
    [r.feitas, COR.feita, 'Concluídas'], [r.emCurso, r.estado === 'esperando' ? COR.espera : COR.agora, 'Em curso'], [r.pendentes, 'var(--pend)', 'Pendentes'],
  ]
  const presentes = fatias.filter(f => f[0] > 0)
  if (!r.total) partes.push(`<circle cx="${cx}" cy="${cy}" r="${raio}" class="trilho"/>`)
  else if (presentes.length === 1) partes.push(`<circle cx="${cx}" cy="${cy}" r="${raio}" style="fill:${(presentes[0] as [number, string, string])[1]}"/>`)
  else {
    // Cada fatia recua meio fio dos dois lados: o vão entre elas tem largura constante até o centro.
    const FIO = 2.5
    let a = -Math.PI / 2
    for (const [n, cor] of fatias) {
      if (!n) continue
      const f = n / r.total
      const b = a + f * 2 * Math.PI
      const meio = (a + b) / 2
      const recuo = Math.min(raio * 0.4, (FIO / 2) / Math.sin(Math.min(Math.PI / 2, (b - a) / 2)))
      const ox = cx + Math.cos(meio) * recuo, oy = cy + Math.sin(meio) * recuo
      const da = Math.asin(Math.min(1, (FIO / 2) / raio))
      const x0 = cx + raio * Math.cos(a + da), y0 = cy + raio * Math.sin(a + da)
      const x1 = cx + raio * Math.cos(b - da), y1 = cy + raio * Math.sin(b - da)
      partes.push(`<path d="M${ox.toFixed(2)},${oy.toFixed(2)} L${x0.toFixed(2)},${y0.toFixed(2)} A${raio},${raio} 0 ${f > 0.5 ? 1 : 0} 1 ${x1.toFixed(2)},${y1.toFixed(2)} Z" style="fill:${cor}"/>`)
      a = b
    }
  }
  anel(partes, cb, cy, DIAM, r.tempo.fracao, r.tempo.cor, r.tempo.valor, r.tempo.legenda, antes?.anel ?? null)

  // Embaixo de cada desenho, o seu texto, na mesma altura nas duas colunas.
  let ya = topo + DIAM + 16
  for (const [n, cor, nome] of fatias) {
    partes.push(`<circle cx="${xa + 4}" cy="${ya + 5}" r="4" style="fill:${cor}"/>`)
    partes.push(`<text x="${xa + 13}" y="${ya + 9}" class="t2 pp">${nome}</text>`)
    partes.push(`<text x="${xa + COL}" y="${ya + 9}" text-anchor="end" class="t1 pp num2">${n}</text>`)
    ya += 18
  }
  let yb = topo + DIAM + 16
  r.tempo.linhas.forEach((linha, i) => {
    for (const parte of quebrar(linha, Math.round(COL / 6.4), 3)) {
      partes.push(`<text x="${cb}" y="${yb + 9}" text-anchor="middle" class="${i === 0 ? 't1' : 't3'} pp">${esc(parte)}</text>`)
      yb += 16
    }
    yb += 3
  })
  y = Math.max(ya, yb)
  y += 6
  const altura = Math.ceil(y)
  return { svg: envolver(partes.join(''), altura), altura, agora: { barra: r.total ? r.feitas / r.total : 0, anel: r.tempo.fracao } }
}

// Linha do tempo das etapas, com a duração das concluídas.
export function svgEtapas(r: Retrato): { svg: string; altura: number } {
  const partes: string[] = []
  let y = 0
  partes.push(`<text x="0" y="${y + 10}" class="cap">ETAPAS</text>`)
  y += 22
  let lista = r.etapas.map((e, i) => ({ ...e, n: i + 1 }))
  let recolhidas = 0
  const primeiraAtiva = lista.findIndex(e => e.situacao !== 'feita')
  if (lista.length > 7 && primeiraAtiva > 1) { recolhidas = primeiraAtiva - 1; lista = lista.slice(recolhidas) }
  const marcas: { y: number; situacao: string }[] = []
  if (recolhidas) {
    marcas.push({ y: y + 6, situacao: 'feita' })
    partes.push(`<text x="20" y="${y + 10}" class="t3 p">${recolhidas} etapa${recolhidas > 1 ? 's' : ''} já concluída${recolhidas > 1 ? 's' : ''}</text>`)
    y += 24
  }
  for (const e of lista.slice(0, 8)) {
    const reserva = e.duracao ? 6 : 0
    const linhas = quebrar(e.nome, CH - 3 - reserva, 3)
    marcas.push({ y: y + 6, situacao: e.situacao })
    const classe = e.situacao === 'agora' ? 't1 p forte' : e.situacao === 'feita' ? 't3 p' : 't2 p'
    linhas.forEach((l, i) => partes.push(`<text x="20" y="${y + 10 + i * 17}" class="${classe}">${esc(l)}</text>`))
    if (e.duracao) partes.push(`<text x="${L}" y="${y + 10}" text-anchor="end" class="t3 pp">${esc(e.duracao)}</text>`)
    y += 8 + linhas.length * 17
  }
  if (lista.length > 8) { partes.push(`<text x="20" y="${y + 10}" class="t3 p">e mais ${lista.length - 8}</text>`); y += 20 }
  const corAgora = r.estado === 'esperando' ? COR.espera : COR.agora
  for (let i = 0; i < marcas.length - 1; i++) {
    const de = marcas[i] as { y: number; situacao: string }, para = marcas[i + 1] as { y: number; situacao: string }
    const verde = de.situacao === 'feita' && para.situacao !== 'falta'
    partes.push(`<line x1="6" y1="${de.y + 7}" x2="6" y2="${para.y - 7}" stroke-width="1.5" ${verde ? `style="stroke:${COR.feita}"` : 'class="fio"'}/>`)
  }
  for (const m of marcas) {
    if (m.situacao === 'feita') {
      partes.push(`<circle cx="6" cy="${m.y}" r="6" style="fill:${COR.feita}"/><path d="M3.4,${m.y} l1.8,1.9 l3.5,-3.8" fill="none" stroke="#FAF9F5" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>`)
    } else if (m.situacao === 'agora') {
      partes.push(`<circle cx="6" cy="${m.y}" r="5.25" fill="none" stroke-width="1.5" style="stroke:${corAgora}"/><circle cx="6" cy="${m.y}" r="2.6" style="fill:${corAgora}"><animate attributeName="opacity" values="1;.35;1" dur="2.4s" repeatCount="indefinite"/></circle>`)
    } else {
      partes.push(`<circle cx="6" cy="${m.y}" r="5.25" fill="none" stroke-width="1.5" class="fio"/>`)
    }
  }
  const altura = Math.ceil(y + 4)
  return { svg: envolver(partes.join(''), altura), altura }
}

// O que foi feito numa etapa escolhida.
export function svgDetalhe(r: Retrato, n: number): { svg: string; altura: number } | null {
  const e = r.etapas[n - 1]
  if (!e) return null
  const partes: string[] = []
  let y = 0
  const situacao = e.situacao === 'feita' ? `Concluída${e.duracao ? ` em ${e.duracao}` : ''}` : e.situacao === 'agora' ? 'Em andamento' : 'Ainda não começou'
  for (const l of quebrar(e.nome, CH)) { partes.push(`<text x="0" y="${y + 10}" class="t1 p forte">${esc(l)}</text>`); y += 18 }
  partes.push(`<text x="0" y="${y + 10}" class="t3 p">${esc(situacao)}</text>`)
  y += 22
  if (e.usou.length) {
    partes.push(`<text x="0" y="${y + 10}" class="cap">USOU</text>`)
    y += 18
    // Quebra entre itens, nunca no meio de um nome, e o separador fica no fim da linha.
    const linhas: string[] = []
    for (const nome of e.usou) {
      const ult = linhas[linhas.length - 1]
      if (ult !== undefined && (ult + ' · ' + nome).length <= CH + 2) linhas[linhas.length - 1] = ult + ' · ' + nome
      else { if (ult !== undefined) linhas[linhas.length - 1] = ult + ' ·'; linhas.push(nome) }
    }
    for (const l of linhas.slice(0, 4)) { partes.push(`<text x="0" y="${y + 10}" class="t2 pp">${esc(l)}</text>`); y += 16 }
    y += 8
  }
  if (!e.acoes.length) { partes.push(`<text x="0" y="${y + 10}" class="t3 p">Nenhuma ação registrada.</text>`); y += 18 }
  for (const a of e.acoes.slice(-8)) {
    partes.push(`<circle cx="3" cy="${y + 6}" r="1.8" class="t3"/>`)
    for (const l of quebrar(a, CH - 2)) { partes.push(`<text x="12" y="${y + 10}" class="t2 p">${esc(l)}</text>`); y += 18 }
  }
  const altura = Math.ceil(y + 6)
  return { svg: envolver(partes.join(''), altura), altura }
}

// Modo compacto: estado, percentual, anel pequeno e a etapa da vez, em um terço da altura.
export function svgCompacto(r: Retrato, antes: Anterior | null): { svg: string; altura: number; agora: Anterior } {
  const partes: string[] = []
  let y = 0
  const d = 84
  const topo = y
  partes.push(`<text x="0" y="${y + 16}" class="t1 num">${r.percentual}<tspan class="pct">%</tspan></text>`)
  partes.push(`<text x="0" y="${y + 44}" class="t3 p">${r.feitas} de ${r.total} concluídas</text>`)
  const largura = L - d - 16
  const feita = r.total ? (r.feitas / r.total) * largura : 0
  const emCurso = r.total ? (r.emCurso / r.total) * largura : 0
  partes.push(`<rect x="0" y="${y + 54}" width="${largura}" height="${TRACO}" rx="${TRACO / 2}" class="trilho"/>`)
  if (emCurso > 0) partes.push(`<rect x="${feita.toFixed(1)}" y="${y + 54}" width="${emCurso.toFixed(1)}" height="${TRACO}" rx="${TRACO / 2}" style="fill:${r.estado === 'esperando' ? COR.espera : COR.agora}" opacity=".55"/>`)
  if (feita > 0) partes.push(`<rect x="0" y="${y + 54}" width="${feita.toFixed(1)}" height="${TRACO}" rx="${TRACO / 2}" style="fill:${COR.feita}">${anima('width', antes ? (antes.barra * largura).toFixed(1) : '0', feita.toFixed(1))}</rect>`)
  anel(partes, L - d / 2, topo + d / 2, d, r.tempo.fracao, r.tempo.cor, r.tempo.valor, '', antes?.anel ?? null)
  partes.push(`<text x="${L - d / 2}" y="${topo + d + 14}" text-anchor="middle" class="t3 pp">${esc(r.tempo.legenda)}</text>`)
  y = topo + d + 22
  const atual = r.etapas.find(e => e.situacao === 'agora')
  if (atual) {
    partes.push(`<text x="0" y="${y + 10}" class="cap">ETAPA ATUAL</text>`)
    y += 20
    for (const l of quebrar(atual.nome, CH)) { partes.push(`<text x="0" y="${y + 10}" class="t1 p forte">${esc(l)}</text>`); y += 18 }
  }
  const altura = Math.ceil(y + 6)
  return { svg: envolver(partes.join(''), altura), altura, agora: { barra: r.total ? r.feitas / r.total : 0, anel: r.tempo.fracao } }
}

export function textoAlternativo(r: Retrato): string {
  return `${r.rotulo.toLowerCase()}: ${r.percentual}% concluído, ${r.feitas} de ${r.total} etapas concluídas, `
    + `${r.emCurso} em andamento, ${r.pendentes} pendentes. Tempo: ${r.tempo.valor} ${r.tempo.legenda}. ${r.tempo.linhas.join('. ')}.`
    + (r.aviso ? ` ${r.aviso}` : '') + (r.agora ? ` Agora: ${r.agora}.` : '')
}

// Uso do plano: dois anéis, a "sessão atual" (janela de 5 horas) e a semana, com quando cada uma renova.
const DIAS = ['dom.', 'seg.', 'ter.', 'qua.', 'qui.', 'sex.', 'sáb.']
export const corDoUso = (pct: number): string => (pct >= 90 ? COR.erro : pct >= 70 ? COR.agora : COR.feita)

export function renovaEm(iso: string | undefined, agora: number, semanal: boolean): string {
  if (!iso) return 'renovação sem data'
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return 'renovação sem data'
  if (ms <= agora) return 'renovando agora'
  if (!semanal || ms - agora < 20 * 60 * MIN) {
    const falta = curta(ms - agora)
    return `renova em ${falta}`
  }
  return `renova ${DIAS[new Date(ms).getDay()]} ${hora(ms)}`
}

export type UsoAnterior = { sessao: number; semana: number }
export type UsoVisto = { sessao?: { pct: number; renova?: string }; semana?: { pct: number; renova?: string }; custo?: number; contexto?: number; modelo?: string }

const usd = (v: number) => `US$ ${v.toFixed(2).replace('.', ',')}`

export function textoUso(u: UsoVisto, agora: number): string {
  const partes: string[] = []
  if (u.sessao) partes.push(`Sessão atual: ${Math.round(u.sessao.pct)}% usado, ${renovaEm(u.sessao.renova, agora, false)}`)
  if (u.semana) partes.push(`Semana: ${Math.round(u.semana.pct)}% usado, ${renovaEm(u.semana.renova, agora, true)}`)
  if (u.custo !== undefined) partes.push(`Esta conversa: ${usd(u.custo)}`)
  if (u.contexto !== undefined) partes.push(`Contexto da conversa: ${Math.round(u.contexto)}% ocupado${u.modelo ? `, modelo ${u.modelo}` : ''}`)
  return partes.length ? `Uso do plano. ${partes.join('. ')}.` : 'Uso do plano ainda sem leitura.'
}

export type ParteUso = 'tudo' | 'aneis' | 'linhas'
export function svgUso(u: UsoVisto, agora: number, antes: UsoAnterior | null, pequeno = false, parte: ParteUso = 'tudo'): { svg: string; altura: number; agora: UsoAnterior } {
  const partes: string[] = []
  let y = 0
  const comAneis = parte !== 'linhas', comLinhas = parte !== 'aneis'
  if (comAneis) {
  // Com os anéis, cada círculo leva o seu título em cima, como a distribuição e o tempo.
  const emAneis = !pequeno && (!!u.sessao || !!u.semana)
  if (emAneis) {
    partes.push(`<text x="0" y="${y + 10}" class="cap">USO DA SESSÃO</text>`)
    partes.push(`<text x="${COL + VAO}" y="${y + 10}" class="cap">USO DA SEMANA</text>`)
  } else partes.push(`<text x="0" y="${y + 10}" class="cap">USO DO PLANO</text>`)
  y += 22
  const janelas: [string, { pct: number; renova?: string } | undefined, boolean, number | null][] = [
    ['Sessão atual', u.sessao, false, antes?.sessao ?? null],
    ['Semana', u.semana, true, antes?.semana ?? null],
  ]
  if (!u.sessao && !u.semana) {
    for (const l of quebrar('Os limites aparecem depois da primeira resposta do Claude nesta conversa.', CH)) {
      partes.push(`<text x="0" y="${y + 10}" class="t3 p">${esc(l)}</text>`); y += 18
    }
  } else if (pequeno) {
    // Recolhido: duas barras curtas, uma por janela.
    for (const [nome, j, semanal, de] of janelas) {
      if (!j) continue
      const pct = Math.min(100, Math.max(0, j.pct))
      partes.push(`<text x="0" y="${y + 10}" class="t2 p">${nome}</text>`)
      partes.push(`<text x="${L}" y="${y + 10}" text-anchor="end" class="t1 p num2">${Math.round(j.pct)}%</text>`)
      y += 16
      const w = (pct / 100) * L
      partes.push(`<rect x="0" y="${y}" width="${L}" height="${TRACO}" rx="${TRACO / 2}" class="trilho"/>`)
      if (w > 0) partes.push(`<rect x="0" y="${y}" width="${w.toFixed(1)}" height="${TRACO}" rx="${TRACO / 2}" style="fill:${corDoUso(j.pct)}">${anima('width', de === null ? '0' : ((Math.min(100, de) / 100) * L).toFixed(1), w.toFixed(1))}</rect>`)
      y += TRACO + 6
      partes.push(`<text x="0" y="${y + 9}" class="t3 pp">${esc(renovaEm(j.renova, agora, semanal))}</text>`)
      y += 20
    }
  } else {
    // Dois anéis lado a lado, cada um com a sua legenda e a renovação embaixo.
    const d = DIAM
    janelas.forEach(([nome, j, semanal, de], i) => {
      const cx = CENTROS[i] as number
      if (!j) {
        partes.push(`<circle cx="${cx}" cy="${y + d / 2}" r="${(d - TRACO) / 2}" fill="none" class="trilhoS" stroke-width="${TRACO}"/>`)
        partes.push(`<text x="${cx}" y="${y + d / 2 + 4}" text-anchor="middle" class="t3 pp">sem leitura</text>`)
      } else {
        anel(partes, cx, y + d / 2, d, j.pct / 100, corDoUso(j.pct), `${Math.round(j.pct)}%`, 'usado', de === null ? null : de / 100)
      }
      void nome
      partes.push(`<text x="${cx}" y="${y + d + 25}" text-anchor="middle" class="t1 pp">${esc(j ? renovaEm(j.renova, agora, semanal) : '')}</text>`)
    })
    y += d + 36
  }
  }
  if (comLinhas && u.custo !== undefined) {
    partes.push(`<text x="0" y="${y + 10}" class="t3 p">Esta conversa</text>`)
    partes.push(`<text x="${L}" y="${y + 10}" text-anchor="end" class="t1 p num2">${usd(u.custo)}</text>`)
    y += 20
  }
  // Contexto: quanto da janela da conversa já está ocupado, com o modelo; antes só no miolo do mapa, em letra miúda.
  if (comLinhas && u.contexto !== undefined) {
    const pct = Math.min(100, Math.max(0, u.contexto))
    partes.push(`<text x="0" y="${y + 10}" class="t3 p">Contexto${u.modelo ? ` · ${esc(u.modelo)}` : ''}</text>`)
    partes.push(`<text x="${L}" y="${y + 10}" text-anchor="end" class="t1 p num2">${Math.round(pct)}%</text>`)
    y += 16
    const w = (pct / 100) * L
    partes.push(`<rect x="0" y="${y}" width="${L}" height="4" rx="2" class="trilho"/>`)
    // Mesmo limiar de cor dos outros limites: oliva, kraft a partir de 70%, argila a partir de 90%.
    if (w > 0) partes.push(`<rect x="0" y="${y}" width="${w.toFixed(1)}" height="4" rx="2" style="fill:${corDoUso(pct)}"/>`)
    y += 12
  }
  const altura = Math.ceil(y + (y ? 4 : 0))
  return { svg: envolver(partes.join(''), altura), altura, agora: { sessao: u.sessao?.pct ?? 0, semana: u.semana?.pct ?? 0 } }
}

// Recursos da conversa: o que foi barrado primeiro, depois autorizações, habilidades, conectores e assistentes.
const GRUPOS: [TipoRecurso, string, string][] = [
  ['bloqueio', 'Barrados', COR.erro],
  ['autorizacao', 'Pediram sua autorização', COR.espera],
  ['skill', 'Habilidades', COR.feita],
  ['conector', 'Conectores', COR.espera],
  ['agente', 'Assistentes', COR.agora],
]
function marca(tipo: TipoRecurso, cor: string, cy: number): string {
  if (tipo === 'skill') return `<rect x="0.5" y="${cy - 4}" width="8" height="8" rx="1.5" style="fill:${cor}"/>`
  if (tipo === 'conector') return `<path d="M4.5,${cy - 5} L9.5,${cy} L4.5,${cy + 5} L-0.5,${cy} Z" style="fill:${cor}"/>`
  if (tipo === 'bloqueio') return `<path d="M4.5,${cy - 5} L9.5,${cy + 4} L-0.5,${cy + 4} Z" style="fill:${cor}"/>`
  if (tipo === 'autorizacao') return `<circle cx="4.5" cy="${cy}" r="3.8" fill="none" stroke-width="1.6" style="stroke:${cor}"/>`
  return `<circle cx="4.5" cy="${cy}" r="4.3" style="fill:${cor}"/>`
}

export function textoRecursos(lista: Recurso[]): string {
  if (!lista.length) return 'Recursos da conversa: nenhum ainda.'
  const partes = GRUPOS.map(([tipo, nome]) => {
    const g = lista.filter(x => x.tipo === tipo)
    return g.length ? `${nome}: ${g.map(x => `${x.nome} (${x.vezes}${x.falhas ? `, ${x.falhas} com falha` : ''})`).join(', ')}` : ''
  }).filter(Boolean)
  return `Recursos da conversa. ${partes.join('. ')}.`
}

// Itens de uso único (sem falha e sem bloqueio) se recolhem numa linha quando a lista passa de RECOLHE_DE itens:
// o que falhou, foi barrado ou se repetiu fica à vista. A pessoa mostra todos com um botão fora do desenho.
export const RECOLHE_DE = 6
// Se tudo fosse de uso único (o comum no começo da conversa), nada se recolhe: a seção nunca fica vazia.
export function recolhiveis(lista: Recurso[]): Recurso[] {
  if (lista.length <= RECOLHE_DE) return []
  const fora = lista.filter(x => x.vezes <= 1 && !x.falhas && x.tipo !== 'bloqueio')
  return fora.length < lista.length ? fora : []
}

export function svgRecursos(lista: Recurso[], todos = false): { svg: string; altura: number; recolhidos: number } {
  const partes: string[] = []
  let y = 0
  partes.push(`<text x="0" y="${y + 10}" class="cap">RECURSOS DA CONVERSA</text>`)
  y += 22
  if (!lista.length) {
    for (const l of quebrar('Habilidades, conectores e assistentes aparecem aqui quando o Claude usar.', CH)) {
      partes.push(`<text x="0" y="${y + 10}" class="t3 p">${esc(l)}</text>`); y += 18
    }
  }
  const fora = new Set(todos ? [] : recolhiveis(lista))
  const visiveis = lista.filter(x => !fora.has(x))
  let mostrados = 0
  const MAX = 14
  for (const [tipo, titulo, cor] of GRUPOS) {
    // Dentro do grupo, o que falhou primeiro; depois o mais usado.
    const g = visiveis.filter(x => x.tipo === tipo).sort((a, b) => (b.falhas ?? 0) - (a.falhas ?? 0) || b.vezes - a.vezes || b.ultima - a.ultima)
    if (!g.length || mostrados >= MAX) continue
    partes.push(`<text x="0" y="${y + 10}" class="pp forte ${tipo === 'bloqueio' ? 'xr' : 't3'}">${esc(titulo)}</text>`)
    y += 19
    for (const x of g) {
      if (mostrados >= MAX) break
      const nome = x.nome.length > CH - 4 ? x.nome.slice(0, CH - 5).trimEnd() + '…' : x.nome
      partes.push(marca(tipo, cor, y + 6))
      partes.push(`<text x="16" y="${y + 10}" class="t2 p">${esc(nome)}</text>`)
      partes.push(`<text x="${L}" y="${y + 10}" text-anchor="end" class="t1 pp num2">×${x.vezes}</text>`)
      y += 19
      if (x.falhas) {
        partes.push(`<text x="16" y="${y + 7}" class="pp xr">${x.falhas > 1 ? `${x.falhas} chamadas falharam` : '1 chamada falhou'}</text>`)
        y += 16
      }
      mostrados++
    }
    y += 8
  }
  if (visiveis.length > mostrados) { partes.push(`<text x="0" y="${y + 10}" class="t3 pp">e mais ${visiveis.length - mostrados}</text>`); y += 18 }
  if (fora.size) {
    partes.push(`<text x="0" y="${y + 10}" class="t3 pp">+ ${fora.size} ${fora.size > 1 ? 'recursos usados uma vez só' : 'recurso usado uma vez só'}</text>`)
    y += 18
  }
  const altura = Math.ceil(y + 2)
  return { svg: envolver(partes.join(''), altura), altura, recolhidos: fora.size }
}

// Topo unido: os quatro círculos num bloco só (uso da sessão e da semana, distribuição e tempo),
// e embaixo deles as linhas de gasto, contexto e andamento.
export function svgTopo(u: UsoVisto, r: Retrato | null, agora: number, antesUso: UsoAnterior | null, antes: Anterior | null, graficos = true): { svg: string; altura: number; uso: UsoAnterior; painel: Anterior | null } {
  const blocos: { svg: string; altura: number }[] = []
  const aneis = svgUso(u, agora, antesUso, false, 'aneis')
  blocos.push(aneis)
  let painel: Anterior | null = null
  if (r && graficos) {
    const g = svgPainel(r, antes, true, 'graficos')
    blocos.push(g)
    painel = g.agora
  }
  const linhas = svgUso(u, agora, antesUso, false, 'linhas')
  if (linhas.altura > 0) blocos.push(linhas)
  // A barra de andamento só entra sem os gráficos: com eles, a distribuição já diz o mesmo.
  if (r && !graficos) {
    const b = svgPainel(r, antes, false, 'barra')
    blocos.push(b)
    painel = b.agora
  }
  let y = 0
  const corpo = blocos.map((b, i) => {
    const dentro = b.svg.replace('<svg ', `<svg x="-${MARGEM}" y="${y}" `)
    y += b.altura + (i < blocos.length - 1 ? 10 : 0)
    return dentro
  }).join('')
  const altura = Math.ceil(y)
  return { svg: envolver(corpo, altura), altura, uso: aneis.agora, painel }
}

// Últimas ações, no mesmo estilo das etapas e dos recursos: marca, nome, o que fez e o tempo à direita.
export type LinhaAcao = { situacao: 'curso' | 'plano' | 'feita' | 'erro' | 'troca'; onde: string; rotulo: string; tempo: string; vezes: number }
export function textoAcoes(linhas: LinhaAcao[]): string {
  return linhas.length ? `Últimas ações: ${linhas.slice(0, 8).map(l => `${l.onde}, ${l.rotulo}${l.situacao === 'erro' ? ' (falhou)' : l.situacao === 'curso' ? ' (em curso)' : l.situacao === 'plano' ? ' (em segundo plano)' : ''}`).join('; ')}.` : 'Últimas ações: nenhuma ainda.'
}
export function svgAcoes(linhas: LinhaAcao[], vazio = 'As ações do Claude aparecem aqui à medida que acontecem.'): { svg: string; altura: number } {
  const partes: string[] = []
  let y = 0
  partes.push(`<text x="0" y="${y + 10}" class="cap">ÚLTIMAS AÇÕES</text>`)
  y += 22
  if (!linhas.length) {
    for (const l of quebrar(vazio, CH)) { partes.push(`<text x="0" y="${y + 10}" class="t3 p">${esc(l)}</text>`); y += 18 }
  }
  const COLUNA_TEMPO = 62
  const ch = Math.round((L - 16 - COLUNA_TEMPO) / 7.1)
  for (const l of linhas) {
    const cor = l.situacao === 'erro' ? COR.erro : l.situacao === 'curso' ? COR.agora : l.situacao === 'plano' ? COR.espera : l.situacao === 'troca' ? COR.agora : 'var(--pend)'
    const cy = y + 6
    if (l.situacao === 'plano') partes.push(`<circle cx="4.5" cy="${cy}" r="3.8" fill="none" stroke-width="1.6" style="stroke:${cor}"/>`)
    else if (l.situacao === 'erro') partes.push(`<path d="M4.5,${cy - 5} L9.5,${cy + 4} L-0.5,${cy + 4} Z" style="fill:${cor}"/>`)
    else if (l.situacao === 'troca') partes.push(`<path d="M4.5,${cy - 5} L9.5,${cy} L4.5,${cy + 5} L-0.5,${cy} Z" style="fill:${cor}"/>`)
    else partes.push(`<circle cx="4.5" cy="${cy}" r="${l.situacao === 'curso' ? 4.3 : 3}" style="fill:${cor}"/>`)
    const classeNome = l.situacao === 'erro' ? 'xr' : l.situacao === 'feita' ? 't2' : 't1'
    partes.push(`<text x="16" y="${y + 10}" class="p ${classeNome}${l.situacao === 'feita' ? '' : ' forte'}">${esc(l.onde)}${l.vezes > 1 ? `<tspan class="t3 pp" style="font-weight:400">  ×${l.vezes}</tspan>` : ''}</text>`)
    partes.push(`<text x="${L}" y="${y + 10}" text-anchor="end" class="pp ${l.situacao === 'erro' ? 'xr' : l.situacao === 'curso' || l.situacao === 'plano' ? 't1 num2' : 't3'}">${esc(l.tempo)}</text>`)
    y += 17
    for (const parte of quebrar(l.rotulo, ch + 8, 2)) {
      partes.push(`<text x="16" y="${y + 9}" class="t3 pp">${esc(parte)}</text>`)
      y += 15
    }
    y += 6
  }
  const altura = Math.ceil(y + 2)
  return { svg: envolver(partes.join(''), altura), altura }
}

export const novosUsos = () => new Map<string, UsoAnterior>()

// Versão em texto, para o terminal: bloqueios primeiro, depois habilidades, conectores e assistentes.
export function linhasRecursos(lista: Recurso[]): { texto: string; problema: boolean }[] {
  const ordem = GRUPOS.map(g => g[0])
  return [...lista]
    .sort((a, b) => ordem.indexOf(a.tipo) - ordem.indexOf(b.tipo) || b.vezes - a.vezes)
    .slice(0, 12)
    .map(x => ({
      texto: `${GRUPOS.find(g => g[0] === x.tipo)?.[1] ?? 'Recurso'}: ${x.nome} ×${x.vezes}${x.falhas ? ` (${x.falhas} com falha)` : ''}`,
      problema: x.tipo === 'bloqueio' || !!x.falhas,
    }))
}
