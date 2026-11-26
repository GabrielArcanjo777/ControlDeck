# Decisões

## D-001 — Runtime local persistente em vez de extensão de navegador

**Por quê:** extensões e conectores davam reconexão e chamadas de vários segundos. Um processo local com Playwright mantém a sessão e fala direto com o DOM.

## D-002 — Recusar é o padrão

**Por quê:** uma automação que erra o alvo pode clicar em "pagar" ou "apagar". Recusar custa uma nova tentativa; errar pode não ter volta.

## D-003 — Ref com impressão digital, não seletor "parecido"

**Por quê:** entre observar e agir a página pode mudar. O elemento exato (ElementHandle) é conferido por impressão digital antes da ação.

## D-004 — Token em cabeçalho próprio

**Por quê:** um cabeçalho customizado força preflight de CORS, então uma página qualquer aberta no navegador não consegue chamar a API, mesmo em `127.0.0.1`.

## D-005 — Desktop só no monitor mais à direita

**Por quê:** separa a área de automação da área onde a pessoa trabalha; uma ação fora dela é recusada.
