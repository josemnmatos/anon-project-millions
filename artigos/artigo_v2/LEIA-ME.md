# Sueca Nuggers — Artigo v2 (Regras, Equilíbrio e Anatomia do Jogo)

- `sueca_nuggers_v2.pdf`: artigo académico completo, pronto a ler e partilhar.
- `sueca_nuggers_v2.tex`: código-fonte editável em LaTeX (com regras explicadas do zero, glossário de perfis e guia simples de conceitos técnicos e notação).
- `figuras/*.pdf`: seis figuras vetoriais incluídas no artigo:
  - `fig1_desempate_diagnostico.pdf` — redução de empates (`todos` vs. `maior`) e erro do modelo v1 em autojogo.
  - `fig2_dag_evolucao.pdf` — precisão do marcador no DAG e evolução das faixas de contrato até `3× HA-P2-DAG`.
  - `fig3_coeficientes_tv.pdf` — efeitos legíveis dos 24 coeficientes nos pontos médios ($\Delta\mu$) e na incerteza ($\Delta\sigma$).
  - `fig4_duelos_e_mistas.pdf` — os 12 duelos diretos 1 vs. 2 e o contraste exploração vs. equilíbrio contra `HA-B + HA-C`.
  - `fig5_anatomia_partidas_contratos.pdf` — duração real das partidas e os 6 destinos dos contratos (impacto da última carta).
  - `fig6_cartas_e_estilos.pdf` — rendimento real das cartas do apostador e comparação dos estilos de jogador.
- `gerar_figuras.py`: script Python que produz todas as seis figuras diretamente a partir dos ficheiros JSON oficiais em `resultados/` e `modelos/` (requer Matplotlib, Seaborn e NumPy).

Para compilar o documento a partir da fonte nesta pasta:

```sh
pdflatex sueca_nuggers_v2.tex
pdflatex sueca_nuggers_v2.tex
```

As figuras vetoriais estão incluídas na subpasta `figuras/`, pelo que a compilação não requer os dados originais. Para regenerar as figuras a partir dos JSONs do repositório, executar a partir da raiz do projeto:

```sh
python -B artigos/artigo_v2/gerar_figuras.py
```
