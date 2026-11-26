# ControlDeck

Runtime local que automatiza **navegador** (Playwright) e **desktop Windows** (UI Automation) com uma regra central: se o alvo não for exatamente o esperado, **não age**.

Projeto pessoal, criado depois de problemas repetidos com conectores de navegador em automações reais: reconexões, chamadas de vários segundos e sessões que diziam estar conectadas enquanto as ações falhavam.

## O problema

Automação de interface costuma fazer "acha algo parecido → pega o primeiro → clica". Quando a página muda entre olhar e clicar, o clique cai no lugar errado — e numa tela com botão de pagar ou apagar isso é grave.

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
| clique importante | exige confirmação explícita (`x-controldeck-confirm: yes`) e validação da mudança |
| janelas e controles do desktop | por `ref`, revalidados na hora; nada fora do monitor mais à direita |
| popup | não rouba a aba ativa |
| fila de ações | uma automação por vez, para duas não brigarem pela mesma tela |

A API escuta só em `127.0.0.1` e toda rota (menos `/api/health`) exige o cabeçalho `x-controldeck-token` com um token aleatório gerado a cada execução.

```text
src/server.js          API Express, token, fila
src/browser.js         Playwright: observação, refs, impressão digital, validação
src/desktop_bridge.py  UI Automation do Windows (processo Python separado)
src/safety.js          classificação de risco do alvo
src/validator.js       validação das ações recebidas
```

## Como rodar (Windows)

```powershell
npm install
py -3.11 -m pip install -r requirements-windows.txt
npm test                              # 45 testes
npm run test:browser-smoke            # abre um navegador de verdade
py -3.11 tests\windows_desktop_smoke.py   # só leitura: lista monitores e janelas
npm start                             # imprime a URL e o token da sessão
```

## Testes

`npm test` roda 45 testes com `node:test`:

| Arquivo | Testes | O que verifica |
|---|---|---|
| `safety.test.js` | 13 | classificação de risco dos alvos |
| `browser_logic.test.js` | 8 | lógica de refs e validação |
| `validator.test.js` | 4 | formato das ações |
| `queue.test.js` | 2 | fila serializada |
| `static.test.js` | 18 | **procuram trechos no código-fonte** (ex.: que `eval` está desligado); protegem contra remoção acidental, mas não executam o comportamento |

Os smoke tests de navegador e desktop rodam à parte, na máquina Windows.

## Limitações

- Só Windows para a parte de desktop.
- `static/index.html` não é servido pelo servidor e não manda o token; está registrado na [demanda 001](demandas/001-painel-e-testes-de-texto/README.md).
- Comparação do token não é em tempo constante (risco baixo: só escuta em `127.0.0.1`).

## O que eu aprendi

- **Falhar fechado é uma escolha de projeto.** É mais fácil escrever automação que "sempre faz alguma coisa"; a parte difícil é decidir quando não fazer nada.
- **Tempo entre olhar e agir é onde mora o bug.** Impressão digital do elemento e revisão do DOM resolvem o caso em que a página muda no meio.
- **Servidor local precisa de autenticação.** O token em cabeçalho próprio impede que uma página aberta no navegador chame a API.
- **Teste que procura texto não é teste de comportamento.** Serve de alarme, mas não prova que a regra funciona; deixei isso explícito em vez de somar no total.

## Para quem for mexer

Regras em [`AGENTS.md`](AGENTS.md); histórico e decisões em [`docs/`](docs/historico.md).
