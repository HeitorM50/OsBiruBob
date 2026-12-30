# Codex · perfil de rollout JSONL aceito

A base é o [protocolo Rust v0.104.0](https://github.com/openai/codex/blob/rust-v0.104.0/codex-rs/protocol/src/protocol.rs)
e seus [itens de resposta](https://github.com/openai/codex/blob/rust-v0.104.0/codex-rs/protocol/src/models.rs).
O leitor aceita o campo opcional de escrita do [protocolo estendido](https://github.com/openai/codex/blob/main/codex-rs/protocol/src/protocol.rs).
O perfil cobre arquivos de sessão salvos. A versão local e sua política de persistência
não foram verificadas. Fluxos genéricos de eventos do terminal podem ter outra estrutura.

## Exemplo sintético

```jsonl
{"timestamp":"2026-01-01T00:00:00Z","type":"session_meta","payload":{"id":"s","source":"cli","cwd":"demo"}}
{"timestamp":"2026-01-01T00:00:01Z","type":"turn_context","payload":{"model":"example"}}
{"timestamp":"2026-01-01T00:00:02Z","type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":100,"cached_input_tokens":40,"output_tokens":10},"last_token_usage":{"input_tokens":100,"cached_input_tokens":40,"output_tokens":10}}}}
```

## Registros e origem

Cada envelope tem `timestamp` textual, `type` e `payload` objeto. O tempo válido vira
milissegundos internos. A ordem física prevalece. Antes de `session_meta.payload.id`,
atividade reconhecida fica fora dos totais e gera aviso. Só metadados não bastam.
Origens aceitas são `cli`, `vscode`, `exec`, `appServer` e `app_server`.
O primeiro `payload.cwd` de metadados é a chave privada de projeto. A origem
`subagent` (inclusive `thread_spawn`), uma origem não resolvida e
`forked_from_id` ou `forked_from` ficam fora da agregação, cada qual com seu motivo.
A política pode omitir trabalho novo de uma bifurcação.

## Uso e cobertura

Em `event_msg` de tipo `token_count`, o último `info.total_token_usage` confiável
é cumulativo. Repetições consecutivas e `info: null` não somam. No exemplo a entrada
já inclui os 40 tokens lidos do cache. `reasoning_output_tokens` é parte de
`output_tokens`. `cache_write_input_tokens` só existe quando informado.
`total_tokens` serve de conferência. Subconjuntos incompatíveis e quedas invalidam
as medições afetadas. Um total que chega a `model_context_window` sem partes
compatíveis ou com incremento apenas no total pode ser preenchimento sintético.
Essa detecção é conservadora e depende dos campos salvos. O preenchimento
interrompe comparações. Componentes inalterados conservam o valor anterior.
Se o preenchimento zera entrada e saída, os contadores recomeçam: o valor já medido
vira base e o uso seguinte é somado a ela. O total do provedor fica indisponível.

A cobertura conta instantâneos válidos por campo. Para comparar requisições,
a diferença entre os vetores deve coincidir com `last_token_usage`, inclusive
entrada, leitura de cache e saída. O primeiro vetor precisa ser igual ao último uso.
Uma diferença não verificada interrompe a sequência e não apaga o cumulativo válido.
`verifiedRequests` conta incrementos verificados. O modelo vem de `turn_context.payload.model`.
`compacted` e `context_compacted` interrompem as comparações sem repetir o histórico embutido.

## Ferramentas e falhas

Em `response_item`, `function_call` tem `name`, `call_id` e `arguments` em JSON textual.
`local_shell_call` usa `action` como argumentos e recebe um `function_call_output`.
`custom_tool_call` usa `input` textual comparado literalmente. A saída correspondente
tem o mesmo `call_id`, tipo com sufixo `_output` e campo `output`.
A correlação ignora a ordem de retorno. A detecção de releitura exige
`function_call` com nome `read_file` e `file_path` estruturado. Uma chamada
personalizada de mesmo nome não satisfaz essa condição. Versões recentes executam
quase tudo pela ferramenta personalizada `exec`, sem leitura estruturada nem código de
saída reconhecido. Nelas, releitura, repetição e falha constante ficam indisponíveis.
Um `item_completed` de comando, edição ou MCP encerra releituras, sem afetar o cache.

O evento `exec_command_end` pode complementar uma tentativa pelo ID. A combinação
`completed` e código zero significa sucesso. `failed` com inteiro diferente de zero
significa falha. Para `exec_command` também se reconhece o
[cabeçalho do produtor](https://github.com/openai/codex/blob/main/codex-rs/core/src/tools/context.rs)
desde o início, em ordem de Chunk ID opcional, Wall time em segundos, Process exited
with code, Original token count opcional e delimitador Output. O corpo não determina
o estado. Conflitos, cancelamentos e ausência de evidência ficam desconhecidos.

Aplique UTF-8 sem BOM com LF ou CRLF. A última linha pode terminar sem LF.
Danos isolados produzem aviso, linha e estado parcial. Uma identidade ou formato
conflitante rejeita o arquivo. Veja [limites e recuperação](architecture.md#sessões-jsonl).
