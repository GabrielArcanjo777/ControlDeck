# ControlDeck

Runtime local que automatiza **navegador** (Playwright) e **desktop Windows** (UI Automation) com uma regra central: se o alvo não for exatamente o esperado, **não age**.

Projeto pessoal, criado depois de problemas repetidos com conectores de navegador em automações reais: reconexões, chamadas de vários segundos e sessões que diziam estar conectadas enquanto as ações falhavam.

## O problema

Automação de interface costuma fazer "acha algo parecido → pega o primeiro → clica". Quando a página muda entre olhar e clicar, o clique cai no lugar errado. Numa tela com botão de pagar ou apagar, isso é grave.

## Como funciona

```text
observar ──► escolher ref ──► conferir a observação ──► rechecar o elemento exato ──► agir ──► validar a mudança
```

| Regra | Efeito |
|---|---|
| alvo ambíguo ou ausente | recusa |
| escrita no DOM | exige `ref` da observação atual; o elemento é conferido por impressão digital antes de agir |
| elemento trocado ou removido | recusa |
| clique por coordenada | exige screenshot recente, DOM e rolagem inalterados, confirmação e validação depois |
| `eval` de JavaScript arbitrário | desligado |
| clique importante, ou Enter que aciona um botão importante | exige confirmação explícita (`x-controldeck-confirm: yes`) e validação da mudança |
| digitar em botão | recusa; botão só por `click`, com as regras de clique |
| janelas e controles do desktop | por `ref`, revalidados na hora; nada fora do monitor mais à direita |
| popup | não rouba a aba ativa |
| fila de ações | uma automação por vez, para duas não brigarem pela mesma tela |

A API escuta só em `127.0.0.1` e toda rota (menos `/api/health`) exige o cabeçalho `x-controldeck-token` com um token aleatório gerado a cada execução.

```text
src/server.js          API Express, token, fila
src/browser.js         Playwright: observação, refs, impressão digital, validação
src/desktop.js         conversa com o processo Python do desktop
src/desktop_bridge.py  UI Automation do Windows (processo Python separado)
src/safety.js          classificação de risco do alvo
src/validator.js       validação da mudança depois da ação
```

## Como rodar

Precisa de Node.js 20+ e de Chrome, Edge ou Chromium instalado.

No Windows, com navegador e desktop:

```powershell
npm install
py -3.11 -m pip install -r requirements-windows.txt
npm test                              # 66 testes, não abre navegador
npm run test:browser-smoke            # abre um navegador de verdade
py -3.11 tests\windows_desktop_smoke.py   # só leitura: lista monitores e janelas
npm start                             # imprime a URL e o token da sessão
```

No Linux, só o navegador:

```bash
npm install
npm test
CONTROLDECK_DISABLE_DESKTOP=1 CONTROLDECK_HEADLESS=1 npm start
```

Com o servidor no ar, em outro terminal (troque `TOKEN` pelo que apareceu no `npm start`):

```bash
H1="x-controldeck-token: TOKEN"
H2="content-type: application/json"
URL=http://127.0.0.1:4782/api/browser/action

curl -H "$H1" -H "$H2" -d '{"op":"goto","url":"https://example.com"}' $URL
curl -H "$H1" -H "$H2" -d '{"op":"observe"}' $URL    # devolve observationId e um ref (@e1, @e2...) por elemento
curl -H "$H1" -H "$H2" -d '{"op":"click","ref":"@e1","observationId":"obs_..."}' $URL
```

Se o elemento for um botão "Pagar", a mesma chamada de clique devolve isto e não clica:

```json
{"ok":false,"error":"Important action requires explicit confirmation","code":"CONFIRMATION_REQUIRED"}
```

| Variável | Para quê |
|---|---|
| `CONTROLDECK_BROWSER` | caminho do navegador, se ele não estiver no lugar padrão |
| `CONTROLDECK_PROFILE` | pasta do perfil do navegador (padrão: `data/browser-profile`, fora do git) |
| `CONTROLDECK_HEADLESS=1` | navegador sem janela |
| `CONTROLDECK_DISABLE_DESKTOP=1` | desliga a parte de desktop |
| `CONTROLDECK_DESKTOP_DATA` | pasta das capturas do desktop (padrão: `data/desktop`, fora do git) |
| `CONTROLDECK_PYTHON` | Python usado no desktop (padrão: `py -3.11`) |
| `PORT` | porta (padrão: 4782) |

## Testes

`npm test` roda 66 testes com `node:test`:

| Arquivo | Testes | O que verifica |
|---|---|---|
| `safety.test.js` | 13 | classificação de risco dos alvos |
| `browser_logic.test.js` | 17 | refs, validação, Enter em formulário, popup, abas e `eval` desligado, com página simulada |
| `server.test.js` | 6 | API no ar: token, confirmação só pelo cabeçalho, só em `127.0.0.1`, erros |
| `desktop.test.js` | 2 | sem Python ou com o processo morto, a ação é recusada e o servidor continua de pé |
| `desktop_bridge.test.js` | 4 | `desktop_bridge.py` com um Windows de mentira: pasta das capturas e confirmação do Enter (pulados sem Python) |
| `validator.test.js` | 4 | a validação só passa se a página mudou de fato |
| `queue.test.js` | 2 | fila serializada |
| `static.test.js` | 18 | **procuram trechos no código-fonte** (ex.: que `eval` está desligado); protegem contra remoção acidental, mas não executam o comportamento |

Os smoke tests rodam à parte: `npm run test:browser-smoke` abre um navegador de verdade (Windows ou Linux) e o de desktop só roda no Windows.

## Limitações

- A parte de desktop é só para Windows; os testes automáticos dela usam um Windows de mentira.
- O risco é reconhecido por palavras no botão ("pagar", "excluir"...). Botão só com ícone, sem texto nem `aria-label`, não é reconhecido como importante.
- `static/index.html` não é servido pelo servidor e não manda o token; está registrado na [demanda 001](demandas/001-painel-e-testes-de-texto/README.md).
- Comparação do token não é em tempo constante (risco baixo: só escuta em `127.0.0.1`).

## Como foi feito

Programei com ajuda de IA (Claude Code), no código, nos testes e na documentação.

## O que eu aprendi

- **Falhar fechado é uma escolha de projeto.** É mais fácil escrever automação que "sempre faz alguma coisa"; a parte difícil é decidir quando não fazer nada.
- **Tempo entre olhar e agir é onde mora o bug.** Impressão digital do elemento e revisão do DOM resolvem o caso em que a página muda no meio.
- **Servidor local precisa de autenticação.** O token em cabeçalho próprio impede que uma página aberta no navegador chame a API.
- **Teste que procura texto não é teste de comportamento.** Serve de alarme, mas não prova que a regra funciona; deixei isso explícito na tabela acima.

## Para quem for mexer

Regras em [`AGENTS.md`](AGENTS.md); histórico e decisões em [`docs/`](docs/historico.md).
