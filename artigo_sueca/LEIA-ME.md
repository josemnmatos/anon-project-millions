# Sueca Nuggers — short paper

- `sueca_nuggers_paper.pdf`: artigo de cinco páginas, pronto a partilhar.
- `sueca_nuggers_paper.tex`: texto editável em LaTeX.
- `figuras/*.pdf`: figuras vetoriais já incluídas no artigo.
- `gerar_figuras.py`: código Python que produz as figuras a partir dos JSON originais do projeto (requer Matplotlib, Seaborn e NumPy).

Para compilar a fonte, executar `tectonic sueca_nuggers_paper.tex` nesta pasta, ou `pdflatex sueca_nuggers_paper.tex` numa instalação LaTeX configurada. As figuras vetoriais estão incluídas, pelo que a compilação não requer os dados originais. Para gerar novamente as figuras, colocar esta pasta dentro do projeto original e executar `python gerar_figuras.py`.
