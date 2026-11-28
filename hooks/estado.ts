// Estado do Mod, em variáveis do próprio arquivo: os ganchos leem e escrevem aqui,
// e cada mudança (mudar, em register.tsx) pede ao Claude Code para redesenhar o painel e a faixa.
import type { Board, Limites, Plano, Recurso, Vez } from '../types/valores'
import { quadroVazio } from './mapa/board'

export const est = {
  plano: null as Plano | null,
  ultimoPedido: '',
  fechadoPelaPessoa: false,
  vez: 'claude' as Vez,
  compacto: false,
  etapaAberta: 0,
  turno: '',
  limites: null as Limites | null,
  recursos: [] as Recurso[],
  // Vistas do painel: filtro das últimas ações, recursos de uso único à vista, gráficos ocultos.
  filtroAcoes: 'todas' as 'todas' | 'curso' | 'erros',
  recursosTodos: false,
  graficosOcultos: false,
  // Quadro do mapa de trabalho (lot-map).
  board: quadroVazio() as Board,
}
export type Estado = typeof est

