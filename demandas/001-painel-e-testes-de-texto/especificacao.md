# Especificação

## Problemas

1. `static/index.html` existe, mas `src/server.js` não serve arquivos estáticos, e a função `api()` da página não envia `x-controldeck-token`. Se fosse servida, toda chamada levaria 401.
2. Quando a demanda foi aberta, 18 dos 45 testes (`tests/static.test.js`) só verificam que um texto existe no código-fonte. Uma regra pode quebrar sem que esses testes percebam, desde que o texto continue lá.

## Objetivo

Ou o painel funciona (servido e autenticado) ou sai do repositório; e cada regra crítica tem pelo menos um teste que a executa.

## Critério de aceite

1. Decisão registrada em `docs/decisoes.md` sobre o painel.
2. Para "eval desligado", "popup não rouba aba" e "API só em 127.0.0.1", um teste que executa o comportamento.

## Risco

Servir o painel exige entregar o token à página sem expô-lo a outras origens.
