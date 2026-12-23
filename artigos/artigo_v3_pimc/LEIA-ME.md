# Artigo v3 — Jogo da Carta Consciente do Marcador (Fase 2 · PIMC)

Seguimento direto do [Artigo v2](../artigo_v2/sueca_nuggers_v2.pdf), focado na **Experiência 3.1** (Fase 2 do `ROADMAP.md`):

* **Documento:** `sueca_nuggers_v3_pimc.tex` → `sueca_nuggers_v3_pimc.pdf`
* **Figuras vetoriais:** `figuras/fig1_forca_pimc.pdf` a `fig4_recalibracao_tv.pdf` (geradas diretamente de `resultados/exp3_1_pimc/resultados_pimc.json` por `gerar_figuras.py`).

## Como regenerar tudo do zero

```sh
python -B artigos/artigo_v3_pimc/gerar_figuras.py
pdflatex -interaction=nonstopmode -output-directory=artigos/artigo_v3_pimc artigos/artigo_v3_pimc/sueca_nuggers_v3_pimc.tex
pdflatex -interaction=nonstopmode -output-directory=artigos/artigo_v3_pimc artigos/artigo_v3_pimc/sueca_nuggers_v3_pimc.tex
```
