# Protótipo: campo de agulhas (0.3.0)

Protótipo estático aprovado em 30/12/2026. Serve como referência visual; o
código do produto está em `src/ui/`.

Para abrir, na raiz do repositório: `python3 -m http.server -d docs/prototipo-campo-de-agulhas`.

- **Ideia:** uma agulha por token da sessão de exemplo (17.584). O campo se
  ordena em faixas por origem e o desperdício fica amarelo.
- **Upload simulado:** qualquer arquivo abre o exemplo. A tela de JSONL usa dados
  inventados, com aviso.
- **`antes-*.jpg`:** telas da 0.2.0, usadas pelo botão de comparação.

| Protótipo | Produto |
|---|---|
| `cena.js` | `src/ui/field/renderer.ts` e `controller.ts` |
| `style.css` | `src/ui/theme.css` e os CSS Modules |
| `index.html`, `app.js` | `src/ui/Landing.tsx`, `BandRows.tsx`, `FixPreview.tsx` |

As regras que não podem mudar estão em `estilo.json`, na raiz.
