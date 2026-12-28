import { COMANDOS_DAS_IAS } from './ias'
import { setupFrom } from './map'

// Escolhas do Andamento da tarefa: português do Brasil, o vault como memória, nome dos subagentes, motivo dos
// bloqueios e o quanto cada chamada pesou no contexto. As opções do próprio Mod, se houver, vêm por cima.
export const PADRAO = {
  language: 'pt',
  memoryServers: ['memory', 'mcp-obsidian', 'qmd', 'graphify'],
  commandStations: COMANDOS_DAS_IAS,
  subagentNames: true,
  hookReasons: true,
  contextCost: true,
  // Sem fundo próprio, para o mapa assentar no painel; laranja do Claude, argila e oliva, sem azul.
  background: 'transparent',
  colors: ['accent=#D97757', 'active=#E8956F', 'error=#E5484D', 'memory=#D9A441', 'memoryActive=#E8BE6A'],
}

export const setupDoMapa = (options: Readonly<Record<string, unknown>> = {}) => setupFrom({ ...PADRAO, ...options })

