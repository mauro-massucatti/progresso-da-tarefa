# Andamento da tarefa (progresso-da-tarefa)

Mod do Claude Code que mostra, em linguagem simples, quanto da tarefa em andamento na sessão já foi feito e quanto falta.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/tela-escuro.png">
  <img alt="Painel do Mod com dados fictícios: uma tarefa em andamento, com os quatro círculos, o mapa de trabalho em treze estações, o estado da tarefa, as etapas, os recursos da conversa e as últimas ações; ao lado, o painel recolhido aguardando você e o detalhe de uma etapa" src="docs/tela-claro.png">
</picture>

Tema claro: [docs/tela-claro.png](docs/tela-claro.png). Tema escuro: [docs/tela-escuro.png](docs/tela-escuro.png).

## O que aparece

Uma coluna estreita (cerca de 300 px), lida de cima para baixo, desenhada com a paleta da Anthropic (dourado para concluída, laranja do Claude para em andamento, kraft para esperando você, cinzas quentes para o resto; nenhum azul):

1. **Estado**, entre o mapa de trabalho e as etapas (no painel recolhido e no terminal, no alto): em andamento, aguardando você (o Claude parou e espera sua resposta) ou concluída, e a etapa da vez ("Etapa 4 de 5"). Logo abaixo, em palavras comuns, o que está sendo feito agora ("Consultando o STJ", "Escrevendo Parecer.docx"), há quanto tempo na etapa atual, quantas ações deram erro e foram refeitas e quantas tarefas seguem em segundo plano.
2. **Percentual e barra**: etapas concluídas sobre o total, um único cálculo usado em todo o Mod. A barra mostra o feito e, em laranja claro, a etapa em andamento.
3. **Pizza**: concluídas, em andamento e pendentes, com a tabela das quantidades logo abaixo.
4. **Círculo do tempo**, com o mesmo traço da barra: a previsão de término pelo ritmo das etapas já concluídas; antes da primeira terminar, o tempo decorrido; concluída, a duração total.
5. **Etapas**: linha do tempo vertical com as concluídas, a atual em destaque e as próximas.
6. **Faixa acima da caixa de texto**: uma linha com o percentual, a etapa e o tempo, e o botão "Ver painel"; quando a vez é sua, ela avisa.
7. **Arquivos entregues**: cada arquivo criado ou alterado na tarefa, listado pelo nome.
8. **Resumo ao concluir**: horário de início e fim, etapas, arquivos, ações com erro e quanto do limite de 5 horas a tarefa usou.
9. **Uso do plano**, no alto do painel: dois anéis com o percentual já usado da sessão atual (limite de 5 horas) e da semana, quando cada um renova e o gasto da conversa, atualizados sempre que mudam.
10. **Recursos da conversa**: as habilidades (skills), os conectores (MCP) e os assistentes que o Claude usou, com quantas vezes e quantas chamadas falharam. O que foi barrado vem primeiro e também gera um aviso na tela. Em "Ver o que foi feito numa etapa", a lista "Usou" mostra os recursos daquela etapa.
11. **Mapa de trabalho**, logo abaixo dos quatro círculos (uso da sessão, uso da semana, distribuição e tempo, num bloco só): uma árvore de três colunas com o Claude no nó do meio e treze estações em volta (Modelo, Memória, Habilidades, Rede, Arquivos, Terminal, Gemini, NotebookLM, ChatGPT, Agentes, Ganchos, Navegador e Você). Cada ação manda um pulso do centro até a sua estação e de volta; erro e bloqueio ficam em vermelho. Gemini, ChatGPT e NotebookLM acendem quando o Claude chama um conector (MCP) registrado com o nome `gemini`, `chatgpt` ou `notebooklm`, ou os comandos de terminal `notebooklm` e `codex` (este conta como ChatGPT); abrir o site deles continua em Navegador. No fim do painel, as "Últimas ações", no mesmo desenho das etapas e dos recursos, com filtros Todas, Em curso e Erros. No terminal o mapa aparece em texto (contagem por estação e linha do agora).
12. **Aparência**: o painel usa uma letra e uma paleta só: dourado para estrutura e o que está concluído, terracota para atividade e vermelho para erro e limite quase no fim. Os recursos usados uma vez só se recolhem numa linha quando a lista cresce, e um botão oculta a distribuição e o tempo.

## Botões no painel

No fim do painel, juntos: "Recolher" (reduz o painel a percentual, círculo e etapa atual) e "Parar o Claude" (interrompe o trabalho em curso). Acima deles, "Ver o que foi feito numa etapa" mostra a lista do que o Claude fez na etapa escolhida, e os arquivos criados ou alterados na tarefa aparecem listados pelo nome.

## Avisos

Aviso na tela do Claude Code quando a tarefa termina e quando o Claude para esperando você.

## Memória entre sessões

O andamento fica guardado por sessão (por até 14 dias): retomar uma sessão traz o painel como estava.

Todos os indicadores saem de um só retrato do estado, então mudam juntos. Ao concluir, estimativas e barras de andamento dão lugar à duração total.

O painel abre sozinho quando o Claude monta uma lista com duas ou mais etapas (se você o fechou, não volta a abrir sozinho na mesma sessão).

## Comandos

`/progresso` abre ou fecha o painel.

## De onde vêm os dados

Da lista de etapas que o Claude mantém na sessão: a do app (abaixo das mensagens, na aba Code) e a do terminal (TodoWrite, TaskCreate e TaskUpdate).

## O que o Mod lê, guarda e faz

1. **Ganchos nas chamadas de ferramenta (`tool.call`).** O Mod observa toda chamada de ferramenta da sessão, inclusive as de servidores MCP e de comandos do terminal, só para ler o nome da ferramenta, o nome da habilidade ou do assistente chamado e o caminho do arquivo gravado, e com isso escrever em português o que está sendo feito ("Consultando o STJ", "Escrevendo Parecer.docx"), listar os arquivos da tarefa e contar os recursos usados e as chamadas barradas. Nunca guarda o conteúdo das chamadas. Ele repassa cada chamada sem alterá-la, sem bloqueá-la e sem responder no lugar da ferramenta. Nas cinco ferramentas da lista de etapas (`mcp__ccd_turn__update_plan`, `mcp__ccd_turn__wrap_up`, `TodoWrite`, `TaskCreate`, `TaskUpdate`) ele lê as etapas e a situação de cada uma.
2. **Pedido e turnos (`prompt.submit`, `turn.start`, `turn.complete`).** Guarda o texto do seu último pedido para dar nome à tarefa e percebe quando o Claude parou esperando você. Não altera o pedido.
3. **Limites de uso.** Lê o percentual já usado dos limites de 5 horas e semanal da sua conta, a data de renovação de cada um e o gasto da conversa, que o próprio Claude Code informa, para mostrar quanto a tarefa e a semana consumiram. Não lê nem usa senha, chave ou token.
4. **Memória.** Guarda o andamento de cada sessão no armazenamento do próprio Mod no Claude Code, por até 14 dias, e apaga o que for mais antigo.
5. **Mapa de trabalho.** Para o mapa, o Mod também observa os passos do modelo (o nome do modelo e o número do passo), o início e o fim dos subagentes, os ganchos das suas configurações que barram ou acrescentam contexto, as habilidades digitadas como comando e a compactação da conversa. De cada ação guarda só um rótulo curto (nome da ferramenta, do arquivo, do servidor ou do comando), nunca o conteúdo. Lê do Claude Code quanto do contexto está ocupado, para o anel do centro e o peso de cada chamada. Guarda entre sessões só o nome do último modelo usado em cada pasta.
6. **O que ele não faz.** Não acessa a rede, não envia dados a lugar nenhum, não executa programas, não chama ferramentas por conta própria e não decide permissões: tudo o que ele lê fica no painel, no seu computador. O botão "Parar o Claude" só interrompe o turno em curso quando você o aperta.

## Onde funciona

Terminal e aba Code do app Desktop (no terminal, a pizza e o círculo são desenhados com blocos coloridos), e o painel também na extensão do VS Code. Não aparece no Chat nem no Cowork.

## Instalar

No terminal, na caixa de texto do Claude Code:

```
/plugin install progresso-da-tarefa --marketplace mauro-massucatti/progresso-da-tarefa
```

Responda `y` para adicionar o marketplace e escolha o escopo. Pelo shell:

```bash
claude plugin install progresso-da-tarefa --marketplace mauro-massucatti/progresso-da-tarefa
```

No app Desktop, onde `/plugin` não funciona: clique em + ao lado da caixa de texto, depois Plugins, Add marketplace com `mauro-massucatti/progresso-da-tarefa` e Add plugin.

## Licença

O mapa de trabalho vem do Mod [lot-map](https://github.com/alexeyw/lot-map), de Aleksei Volodin (licença MIT, versão 0.14.1), em `hooks/mapa/` com a licença original. Nesta cópia foi adaptado: português do Brasil, sem painel nem comando próprios, sem o desenho do mapa em imagem ou braile no terminal, e com as contas separadas do acesso ao Claude Code.


MIT. Veja [LICENSE](LICENSE).

A seção "Recursos da conversa" foi inspirada no Mod [Session Activity](https://github.com/tinesoft/claude-mods/tree/main/mods/session-activity), de Tine Kondo (licença MIT); o código aqui é próprio.
