# Opções

## Painel

| Opção | Prós | Contras |
|---|---|---|
| Remover `static/` | some o código morto | perde a interface visual |
| Servir em `/` e pedir o token num campo | simples, token não sai do terminal | o usuário cola o token a cada execução |
| Servir com o token embutido no HTML | sem atrito | qualquer processo local que leia a página pega o token |

Recomendação: a segunda.

## Testes de texto

Manter como alarme barato, mas adicionar testes de comportamento para as regras mais críticas, começando por `eval` desligado (chamar a ação e esperar `EVAL_DISABLED`).
