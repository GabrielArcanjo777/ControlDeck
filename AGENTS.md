# AGENTS.md

## Contexto

Runtime local de automação de navegador e desktop Windows. Ele **age na máquina do usuário**: clica, digita, move janelas.

**Regra cardinal:** na dúvida, recusa. Nenhuma mudança pode fazer uma ação acontecer com alvo ambíguo, sem `ref` atual, sem token ou fora do monitor permitido.

## Pode

- corrigir bugs, ampliar testes (de preferência de comportamento, não de texto)
- melhorar mensagens de erro e documentação

## Não pode

- reativar `eval` arbitrário
- remover token, confirmação de ação importante, validação pós-ação ou o limite de monitor
- abrir a API para fora de `127.0.0.1`
- rodar os smoke tests de desktop numa máquina que não seja a de teste

## Escala para humano quando

- a mudança toca `safety.js`, a checagem de token ou o desktop bridge
- um teste de segurança falha e a causa não é óbvia

## Pronto

`npm test` verde (skill [`verificar`](.agents/skills/verificar/SKILL.md)); se mexeu em navegador/desktop, os smoke tests na máquina Windows; linha em `docs/historico.md`.
