// Andamento da tarefa: as três IAs de fora com estação própria no mapa, e como cada chamada se reconhece.
// Um só lugar decide, para o mapa, a frase do que está sendo feito e os recursos contarem o mesmo.
// Nada aqui toca o motor.

export type Ia = 'gemini' | 'chatgpt' | 'notebooklm'

const SERVIDORES: ReadonlySet<string> = new Set<Ia>(['gemini', 'chatgpt', 'notebooklm'])

/** De qual das três IAs é o conector, pelo nome com que ele foi registrado. */
export function iaDe(servidor: string): Ia | undefined {
  return SERVIDORES.has(servidor) ? (servidor as Ia) : undefined
}

/** Os comandos de terminal de cada uma, no formato de `commandStations`. */
export const COMANDOS_DAS_IAS = ['notebooklm=notebooklm', 'codex=chatgpt']
