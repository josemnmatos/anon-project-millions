# Notas para Artigos e Documentação — Sueca Nuggers

Guia de referência rápida para transformar os resultados do repositório em artigos científicos, relatórios técnicos ou material de apresentação do jogo, garantindo rastreabilidade exata até aos ficheiros JSON originais.

---

## 1. O que já está escrito

### Artigo v1 — Short Paper (Exp. 1.0–1.3)
Localização: [artigos/artigo_v1_short_paper/](../artigos/artigo_v1_short_paper/)
* [sueca_nuggers_paper.pdf](../artigos/artigo_v1_short_paper/sueca_nuggers_paper.pdf) / [sueca_nuggers_paper.tex](../artigos/artigo_v1_short_paper/sueca_nuggers_paper.tex) — nota preliminar de 5 páginas cobrindo:
  1. Regras da v1.0.
  2. Resultados das **Exp. 1.0, 1.1, 1.2 e 1.3** (`HA-B/C/M/P0/P`, modelo logístico, `44,50%` contra `B+C`, limiar mediano `42%` em 1,08M decisões e resultado nulo `+0,007 pp` do Modelo 1.3).
  3. Figuras vetoriais reproduzíveis por [gerar_figuras.py](../artigos/artigo_v1_short_paper/gerar_figuras.py) (`perfis.pdf`, `limiares.pdf`, `diferencas.pdf`).

### Artigo v2 — Regras de desempate, equilíbrio no marcador e anatomia real do jogo (Exp. 1.4, Fase 0 e Exp. 2.1–2.3)
Localização: [artigos/artigo_v2/](../artigos/artigo_v2/)
* [sueca_nuggers_v2.pdf](../artigos/artigo_v2/sueca_nuggers_v2.pdf) / [sueca_nuggers_v2.tex](../artigos/artigo_v2/sueca_nuggers_v2.tex) — artigo completo em linguagem clara e autocontida cobrindo:
  1. Regras explicadas do zero (hierarquia das cartas, 70% dos pontos nos Ases e Setes, leilão, vazas/falhas/corte, *Bullseye/Lucky/Unlucky*, tabela dos 8 escalões e `todos` vs. `maior`).
  2. Tabela completa dos 9 perfis simulados e guia simples de 8 conceitos técnicos e notação (`pp` vs. `%`, soma constante, autojogo, DAG/220 estados, anti-MAD, heterocedasticidade/hipergeométrica, sementes/IC 95%, `MAE`/Brier).
  3. Resultados completos das **Exp. 1.4**, **Fase 0 / Exp. 1.5**, **Exp. 2.1 (`HA-DAG`)**, **Exp. 2.2 (`HA-P2` / `HA-P2-DAG`)** e **Exp. 2.3 (anatomia de 102 874 rondas em equilíbrio e comparação de 7 estilos de jogo, semente 2045)**.
  4. Discussão e **8 regras práticas** traduzidas para jogadores humanos à mesa.
  5. Seis figuras vetoriais reproduzíveis por [gerar_figuras.py](../artigos/artigo_v2/gerar_figuras.py) (`fig1` a `fig6`).

---

## 2. Material novo pronto para o próximo artigo (ou extensão do v1)

Desde a publicação do *short paper* v1, foram produzidos **três blocos inéditos de evidência forte**:

### Bloco A — Impacto da regra de desempate por maior pontuação (`V1a`: `--desempate maior`)
* **Tese narrativa:** Na v1.0, atribuir vitória integral a ambos os defensores com ≥ 10 mesmo em totais desiguais (`4–10–11`) gera empates artificiais e incentiva passividade. Exigir a pontuação máxima resolve o problema sem desequilibrar estilos.
* **Números-chave verificáveis** ([resultados_desempate.json](../resultados/exp1_4_desempate/resultados_desempate.json)):
  * Redução de empates em mesas homogéneas: `3× HA-B` `10,2% → 4,4%` (`−56,9%`), `3× HA-C` `7,4% → 3,4%` (`−54,1%`), `3× curta` `30,7% → 11,3%` (`−63,2%`).
  * Invariância na métrica de soma constante (`ponderada_pct`) contra `B+C`: todos os 5 perfis variam entre `−0,09` e `+0,11 pp` (IC 95% cobre 0); `HA-P` mantém `+6,56 pp` ponderados sobre `HA-B`.
  * Caso exemplar `8–4–9` (aposta `55` do jogador `4`): limiar $p_{\min}$ cai de **`62,6%` para `18,1%` (−44,5 pp)**.

### Bloco B — Fenómenos emergentes em autojogo `3× HA-P` (100 000 partidas, Fase 0)
* **Tese narrativa:** Avaliar agentes fortes apenas contra heurísticas fixas (`B+C`) oculta dinâmicas críticas de teoria de jogos que só emergem quando todos os três jogadores otimizam o marcador.
* **Quatro descobertas publicáveis** ([resultados_base_hap.json](../resultados/fase0_base_hap/resultados_base_hap.json)):
  1. **Inflação de empates sob utilidade não-constante:** `3× HA-P` sob `todos` termina empatado em **`56,43%`** das partidas (`[56,03; 56,86]`), reduzido para **`14,32%`** (`−42,11 pp`) sob `maior`.
  2. **Patologia da "Guerra de 115" em agentes míopes:** sob `maior`, a ausência de modelação da resposta rival gera uma espiral de sobrelicitação entre os dois jogadores atrasados até à aposta máxima `115`, que salta **326×** (`0,009% → 2,95%` das rondas, `13 366` contratos com `0,02%` de sucesso) e entrega **`99,62%`** de vitória ao líder em `9–4–8` (onde `V_modelo` previa `71,82%`).
  3. **Dilema defensivo (`4–8–9`):** sob `maior`, em **`53,06%`** das partidas `3× HA-P` (`6,12%` das rondas) ocorre uma situação em que derrotar o apostador faz o defensor atrasado perder imediatamente a partida — provando que a defesa em Sueca Nuggers deixa de ser puramente cooperativa no fim da partida.
  4. **Diagnóstico quantitativo de *game design* (KPIs):** embora o equilíbrio posicional (`~33,3%`) e o jogo ativo (`0,8%` "Todos Passam") sejam excelentes, o jogo sofre de **baixa amplitude de leilão** (`<10,2%` em `65–84`) e de **baixo potencial de reviravolta** (`Comeback Tension` em `3–8–8`: `3,69%` `todos` / `2,83%` `maior`, face à meta `8%–12%`).

### Bloco C — Equilíbrio de Leilão no DAG + Preditor Paramétrico $P(T, v)$ (Fase 1, Exp. 2.1 e 2.2)
* **Tese narrativa:** Remover os três estrangulamentos da arquitetura v1 (`soma constante`, `indução retroativa exata no DAG em autojogo` e `modelo paramétrico de 24 coeficientes para P(T, v)`) rompe o teto nulo da Exp. 1.3 (`+0,007 pp`) sem recorrer a caixas negras pesadas.
* **Quatro descobertas publicáveis** ([resultados_dag.json](../resultados/exp2_1_dag/resultados_dag.json), [resultados_hap2.json](../resultados/exp2_2_tv_hap2/resultados_hap2.json)):
  1. **Calibração exata em autojogo (`8,7×–19,3×` menor erro):** o solver retroativo no DAG reduz o MAE ponderado de `V(s)` de `6,81 → 0,78 pp` (`maior`) e `16,26 → 0,84 pp` (`todos`), vencendo **10/10** duelos contra `HA-P`.
  2. **Cura da guerra MAD vs. armadilha de extorsão em `4–8–9`:** a guarda subjogo-perfeita anti-MAD zera a guerra de `115` em `8–8–9` (`96,5% → 0,0%`, equidade dos `8` sobe `8×`), mas os `6,3%` residuais em `4–8–9` provam uma **armadilha de extorsão intrínseca** à regra `maior` (o líder `9` pode abrir `55+` para forçar o suicídio de `4`).
  3. **Equilíbrio vs. Exploração:** em mesas contra bots fixos (`B+C`), o `HA-P` explorador supera inicialmente o `HA-DAG` (`40,16%` vs. `35,52%`), mas perde consistentemente em confronto direto (`31,31%` vs. `34,85%`) — ilustrando empiricamente a diferença entre melhor resposta a adversários fracos e equilíbrio em autojogo.
  4. **Elegância paramétrica em `P(T, v)`:** apenas **24 coeficientes** ($\mathcal{N}(\mu, \sigma^2)$) + hipergeométrica exata $P(v)$ (0 parâmetros) + convolução analítica vencem **12 em 12** duelos (`+2,07 / −3,10 pp` vs. `HA-P(0.5)` e `+1,57 / −0,99 pp` vs. `HA-DAG` sob `maior`), batem o recorde contra `B+C` (`HA-P2`: `41,80%` `todos` / `41,18%` `maior`) e reduzem a guerra de `115` em autojogo `3× HA-P2-DAG` para **`0,277%`** (`−90,6%` face à Fase 0), colocando a amplitude de leilão (`76,4%` / `20,9%` / `2,7%`) dentro das metas do KPI #1.

---

## 3. Mapa Direto de Citação (`Facto → Ficheiro → Campo JSON`)

| Facto / Tabela | Ficheiro JSON | Chaves principais |
|---|---|---|
| Desempenho 5 perfis vs `B+C` (v1.0) | `resultados/exp1_2_marcador/resultados_marcador.json` | `mesas["HA-B/HA-C"]`, `diferencas_pp["HA-B/HA-C"]` |
| Limiares `HA-P vs B+C` (1,08M dec.) | `resultados/exp1_3_limiares/resultados_limiares.json` | `distribuicoes["minimo/..."]`, `distribuicoes["premio/..."]` |
| Resultado nulo Modelo 1.3 (+0,007 pp) | `resultados/exp1_3_limiares/resultados_nova_politica.json` | `diferenca_pp`, `ic95` |
| Análise `V(s)` e cenário `8–4–9` (`todos` vs `maior`) | `resultados/exp1_4_desempate/resultados_desempate.json` | `analise_modelo.maiores_quedas`, `analise_modelo.cenarios` |
| Perfis vs `B+C` sob `todos` e `maior` + ponderada | `resultados/exp1_4_desempate/resultados_desempate.json` | `bc_todos`, `bc_maior`, `diferencas_bc` |
| KPIs base `3× HA-P` (100k partidas) | `resultados/fase0_base_hap/resultados_base_hap.json` | `todos.kpis_roadmap`, `maior.kpis_roadmap` |
| Guerra de `115` e contratos por escalão | `resultados/fase0_base_hap/resultados_base_hap.json` | `todos.contratos.por_escalao`, `maior.contratos.por_escalao` |
| Calibração empírica `V_modelo` vs `V_emp` | `resultados/fase0_base_hap/resultados_base_hap.json` | `todos.marcadores.ancoras`, `maior.marcadores.ancoras` |
| Distribuição de limiares em `3× HA-P` (8,9M dec.) | `resultados/fase0_base_hap/resultados_base_hap.json` | `todos.limiares`, `maior.limiares` |
| Contraste emparelhado `maior − todos` (50 blocos) | `resultados/fase0_base_hap/resultados_base_hap.json` | `diferenca_maior_menos_todos` |
| Calibração `V*(s)` e duelos `HA-DAG` (`10/10`) | `resultados/exp2_1_dag/resultados_dag.json` | `resultados.{maior,todos}.autojogo`, `duelos`, `mista` |
| Validação preditiva e coeficientes `P(T, v)` (24 coef.) | `resultados/exp2_2_tv_hap2/resultados_hap2.json` | `validacao_preditiva`, `coeficientes_interpretaveis` |
| Duelos `12/12`, mistas e autojogo `HA-P2` / `HA-P2-DAG` | `resultados/exp2_2_tv_hap2/resultados_hap2.json` | `resultados.{maior,todos}.{duelos,mista,autojogo}` |
| Anatomia de partidas, 6 destinos da última carta e 7 estilos | `resultados/exp2_3_anatomia/resultados_anatomia.json` | `autojogo_equilibrio.{maior,todos}`, `comparacao_estilos_maior` |

---

## 4. Ideias de Figuras para o Próximo Artigo (v2)

1. **Figura de Patologia de Autojogo (Fase 0 → Fase 1):** barras lado a lado comparando `HA-P` míope (`todos` vs. `maior`), `HA-DAG` (`Exp. 2.1`) e `HA-P2-DAG` (`Exp. 2.2`): taxa de empates, contratos a `115` (`2,95% → 1,00% → 0,28%`) e MAE de `V(s)` em `8–4–9` e `9–8–8`.
2. **Mapa de Calor / Curva do Limiar por Fase (`todos` vs. `maior`):** mostrar a queda abrupta do limiar mediano em desvantagem nas fases `7–8` (`30% → 10%`) e `9` (`18% → 0%`) e o colapso do caso "ambos terminam" (`62% → 0%`).
3. **Painel de Coeficientes Interpretáveis ($\Delta\mu$ e $\times\sigma$) de `HA-P2`:** mostrar visualmente como as trocas (`+6,2 pts`, `×1,36 σ`) e os ases laterais (`×0,74 σ`) moldam a heterocedasticidade real do jogo com apenas 24 parâmetros.
4. **Radar / Painel dos 5 KPIs (v1.0 → Fase 1 → v2.0):** comparação visual antes (Fase 0), após equilíbrio de leilão (Fase 1) e depois da otimização de regras (Fase 3), destacando amplitude do leilão (`65–84` e `85+`) e *Comeback Tension* em `(3, 8, 8)`.
