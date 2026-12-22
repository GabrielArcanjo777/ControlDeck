# Histórico

Tirado do `git log`. Todos os commits são de 09/set/2026.

- `36ea752` início do repositório.
- `4a467f2` … `0496c1b` transferência do código da v3.1 em partes (pacote movido de outra máquina).
- `b5ff49f` README com a motivação e o modelo de segurança da v3.1.
- `7dd1c89` runtime endurecido consolidado (v3.2): refs com impressão digital, validação pós-ação, limite de monitor; 45 testes.
- `9cdce52` remove artefatos da transferência.
- **25/nov/2026** — README em português com a tabela de regras e a composição real dos testes; `AGENTS.md`; `docs/`; CI; demanda 001 (painel órfão e testes que só procuram texto).
- **22/dez/2026**: servidor não cai mais quando falta o Python do desktop; perfil do navegador dentro do projeto em vez de `D:`; `new` funciona depois de fechar a última aba; JSON inválido responde JSON; porta ocupada dá mensagem clara; dependência `ws` (sem uso) removida e `npm audit` zerado; 12 testes de comportamento (57 no total); saem `smoke.js` (chamava rotas que não existem) e `scripts/publish-github.ps1`.
