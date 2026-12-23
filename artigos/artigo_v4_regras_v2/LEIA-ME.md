# Artigo v4 — Desenho Científico das Regras v2.0 (Fase 3 · Exp. 3.2)

Seguimento direto do [Artigo v3 (Fase 2 — PIMC)](../artigo_v3_pimc/sueca_nuggers_v3_pimc.pdf), apresentando todo o funil de otimização de regras da **Experiência 3.2** (>550 000 partidas simuladas + 1 600 partidas completas com `PIMC-Vaza`):

* **Documento:** `sueca_nuggers_v4_regras.tex` → `sueca_nuggers_v4_regras.pdf`
* **Figuras vetoriais:** `figuras/fig1_etapa1_alavancas.pdf` a `fig4_etapa3_pimc_finalistas.pdf` (geradas diretamente de `resultados/exp3_2_regras/resultados_etapa*.json` por `gerar_figuras.py`).

## Como regenerar do zero

```sh
python -B artigos/artigo_v4_regras_v2/gerar_figuras.py
pdflatex -interaction=nonstopmode -output-directory=artigos/artigo_v4_regras_v2 artigos/artigo_v4_regras_v2/sueca_nuggers_v4_regras.tex
pdflatex -interaction=nonstopmode -output-directory=artigos/artigo_v4_regras_v2 artigos/artigo_v4_regras_v2/sueca_nuggers_v4_regras.tex
```
