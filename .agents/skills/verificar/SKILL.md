---
name: verificar
description: Roda os testes do ControlDeck e diz quando os smoke tests reais são necessários. Use antes de commit ou PR, e sempre que mexer em regras de segurança, refs, fila ou desktop bridge.
---

# Verificar

```bash
npm test
```

Precisa de `npm install`. Roda em qualquer sistema; não abre navegador nem toca no desktop.

## Quando rodar também os smoke tests (o de desktop, só na máquina Windows de teste)

| Mexeu em | Rode |
|---|---|
| `src/browser.js` | `npm run test:browser-smoke` |
| `src/desktop_bridge.py` | `py -3.11 tests\windows_desktop_smoke.py` (só leitura) |

Ao adicionar uma regra de segurança, prefira um teste que **executa** a regra a um teste em `static.test.js` que só procura o texto no código.

**Pronto quando** `npm test` passa e os smoke tests aplicáveis também.
