# Claude Code · perfil JSONL aceito

O perfil segue o [leitor de transcrições do SDK](https://github.com/anthropics/claude-agent-sdk-python/blob/main/src/claude_agent_sdk/_internal/sessions.py),
a [estrutura de resultados de ferramentas](https://platform.claude.com/docs/en/agents-and-tools/tool-use/handle-tool-calls)
e os [contadores de cache](https://platform.claude.com/docs/en/build-with-claude/prompt-caching).
São referências de estrutura. De históricos reais só foram contados tipos de registro e nomes de campos.
O leitor não procura arquivos no diretório pessoal. Informe um arquivo ou uma pasta de sessões explicitamente.

## Exemplo sintético

```jsonl
{"type":"assistant","sessionId":"s","cwd":"demo","message":{"id":"m","role":"assistant","model":"example","content":[{"type":"tool_use","id":"c","name":"Read","input":{"file_path":"demo.txt"}}],"usage":{"input_tokens":10,"cache_read_input_tokens":20,"cache_creation_input_tokens":3,"output_tokens":5}}}
{"type":"user","sessionId":"s","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"c","content":"ok","is_error":false}]}}
```

## Identidade e ordem

- Cada registro de conversa exige `type` igual a `user` ou `assistant`, `sessionId` não vazio,
  `message.role` igual a `type` e `message.content` textual ou em blocos.
  O primeiro `cwd` de raiz não vazio define o grupo anônimo de projeto.
- A ordem é a do arquivo. `timestamp` válido é convertido internamente para milissegundos.
  `parentUuid` sozinho é histórico normal. `isSidechain: true` e registros com `agentId` sem
  indicação explícita de raiz são excluídos. A descoberta pula diretórios `subagents`.
- `system` com `subtype: compact_boundary` interrompe comparações. O histórico anterior continua
  na conta.
- Registros de controle conhecidos (progresso, fila, títulos, modos, anexos, resumos de hook e
  duração) são ignorados e não separam comparações. A lista fica em `parser/transcript.ts` e foi
  conferida com os tipos presentes em sessões salvas reais, sem copiar conteúdo.
  O anexo `edited_text_file` indica alteração externa e encerra as releituras em curso.
  Um tipo fora da lista ainda separa comparações.

## Contagem e ferramentas

Cada `message.id` de assistente representa uma resposta. Atualizações da mesma resposta podem
acrescentar blocos. O leitor conserva por contador o último valor válido crescente e a posição
da alteração. Repetir uma atualização idêntica não altera os números. Identidade ausente ou
`requestId` conflitante invalida a medição da resposta. Uma queda invalida o contador afetado.

No exemplo, a entrada total tem 33 tokens. A soma usa `input_tokens` (10),
`cache_read_input_tokens` (20) e `cache_creation_input_tokens` (3) uma vez cada.
Detalhes de duração de cache não entram de novo. Sem criação medida, a entrada total fica
indisponível. A parcela sem cache e a saída de `output_tokens` continuam independentes.
A cobertura por campo conta respostas que contribuíram sobre respostas elegíveis.

O ID do bloco `tool_use` identifica a chamada. A ligação com `tool_result.tool_use_id` funciona
mesmo em ordem inversa. `is_error` é opcional na API:
ausente ou falso significa sucesso, verdadeiro significa falha e outro valor fica desconhecido. A ferramenta
`Read` exige `file_path` e a mesma seleção completa para comparar pedidos. O modelo usado
para comparar cache vem de `message.model`. Ambos ficam privados.

## Recuperação

UTF-8 estrito, sem BOM, com LF ou CRLF. Uma última linha válida dispensa LF.
Linhas vazias e tipos desconhecidos têm contadores. Danos locais interrompem inferências e
geram resultado parcial com linha e motivo. Uma segunda identidade, mistura de formatos ou
limite de estado excedido rejeita o arquivo inteiro. Um arquivo só com filhos é excluído.
Veja [os limites e a política de saída](architecture.md#sessões-jsonl).
