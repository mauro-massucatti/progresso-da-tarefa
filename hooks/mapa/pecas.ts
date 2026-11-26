// Tipos das peças de tela que o arquivo de ganchos entrega ao desenho do mapa (aqui, fora do .tsx).
import type { RenderElement } from 'claude-code'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Peca = (props: any) => RenderElement
export type Pecas = { Box: Peca; Text: Peca; Svg?: Peca }
export type ParteDoMapa = 'mapa' | 'registro'
export type Elemento = RenderElement
export const novosTempos = () => new Map<string, number>()
import type { taskNotice } from './feed'
export type AvisoDeTarefa = ReturnType<typeof taskNotice>
export const novoConjunto = () => new Set<string>()
export const novosNomes = () => new Map<string, string>()
import type { Board } from '../../types/valores'
export type PatchDeContexto = Pick<Board, 'context'>
