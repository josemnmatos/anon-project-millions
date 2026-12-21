# Sueca Nuggers — Fase 0: Linha de Base em Autojogo `3× HA-P`

**Semente:** `2039` · **Amostra:** 50 000 partidas emparelhadas por regra (**100 000 partidas completas**, 927 296 rondas e 8 922 933 decisões de licitação)  
**Dados completos:** `resultados_base_hap.json` · **Script:** `experiencia_base_hap.py`

## Objetivo

Estabelecer uma linha de base estatisticamente robusta em **autojogo simétrico (`3× HA-P`)** antes de iniciar a Fase 1 do [ROADMAP.md](ROADMAP.md). Ao contrário das experiências 1.2 e 1.3 (onde um `HA-P` explorava `HA-B` e `HA-C`), esta experiência mede distribuições, limiares, tendências, calibração empírica de `V(s)` e os KPIs de qualidade de jogo quando **todos os três jogadores** usam o modelo probabilístico dependente do marcador — comparando emparelhadamente `--desempate todos` (v1.0) e `--desempate maior` (V1a).

---

## 1. Resumo Global e Contraste Emparelhado (`maior − todos`)

| Indicador | `todos` (50 000 partidas) | `maior` (50 000 partidas) | Diferença `maior − todos` (IC 95%) |
|---|---:|---:|---:|
| Rondas totais | 473 747 | 453 549 | — |
| Decisões de licitação | 4 125 366 | 4 797 567 | — |
| Duração média (rondas) | 9,475 `[9,458; 9,492]` | 9,071 `[9,056; 9,086]` | **−0,404** `[−0,414; −0,393]` |
| Duração P5 / Mediana / P95 / Máx | 6 / 9 / 13 / 19 | 6 / 9 / 13 / 19 | — |
| **Partidas empatadas** | **56,43%** `[56,03; 56,86]` | **14,32%** `[13,97; 14,67]` | **−42,11 pp** `[−42,61; −41,62]` |
| — Empates c/ totais iguais / desiguais | 13,68% / 42,75% | 14,32% / 0,00% | — |
| Aposta média | 54,25 `[54,24; 54,27]` | 56,18 `[56,15; 56,21]` | **+1,92** `[+1,90; +1,95]` |
| Prémio médio por ronda | 1,721 | 1,917 | +0,196 |
| Sucesso a solo global | 54,82% | 53,28% | −1,54 pp |
| Rondas "Todos Passam" (forçadas) | 0,82% `[0,80; 0,85]` | 0,78% `[0,75; 0,81]` | −0,04 pp `[−0,06; −0,03]` |
| Contratos no escalão ≥ 3 (`65–115`) | 11,34% `[11,27; 11,41]` | 13,76% `[13,69; 13,84]` | +2,42 pp `[+2,37; +2,48]` |
| Lances de desespero (`prob < 25%`) | 7,47% | **26,07%** | +18,60 pp |
| Partidas c/ dilema defensivo (`4–8–9`) | 47,80% `[47,37; 48,26]` | **53,06%** `[52,60; 53,52]` | +5,26 pp `[+4,82; +5,70]` |
| Limiar médio mínimo legal | 38,90% `[38,88; 38,92]` | 34,34% `[34,28; 34,41]` | **−4,56 pp** `[−4,61; −4,50]` |

---

## 2. Diagnóstico dos KPIs do Roadmap (Linha de Base Fase 0)

| KPI (meta v2.0) | `3× HA-P` (`todos`) | `3× HA-P` (`maior`) | Veredito Fase 0 |
|---|---|---|---|
| **KPI #1 — Amplitude do leilão**<br>(`45–64`: 70–80% / `65–84`: 15–25% / `85+`: 2–5%) | `88,66%` / `10,20%` / `1,14%` | `86,24%` / `9,45%` / `4,31%`* | **Abaixo da meta:** escalões `65–84` ficam <10,2%. Os `4,31%` em `85+` sob `maior` são artificiais (ver §4). |
| **KPI #2 — Equilíbrio posicional**<br>(lugares A/B/C em `32,5%–34,2%` ponderados) | `33,30%` / `33,28%` / `33,42%` | `33,22%` / `32,96%` / `33,82%` | **Cumprido:** equilíbrio perfeito entre lugares e entre 1.º/2.º/3.º a abrir o leilão (`33,5% / 33,4% / 33,1%`). |
| **KPI #3 — Jogo ativo**<br>("Todos Passam" `< 10%–12%`) | `0,82%` | `0,78%` | **Cumprido com folga** (em `3× HA-P`, quase todas as rondas têm leilão ativo; `77,5%–78,1%` disputadas). |
| **KPI #4 — *Skill Gap*** | — | — | A medir a partir das Fases 1–2 (`HA-P2` / `PIMC` vs. `HA-P` / `HA-B`). |
| **KPI #5 — *Comeback Tension***<br>(em `3–8–8`, equidade `≥ 8%–12%`) | `3,69%` pond. (`5,27%` tot., `n=664`) | **`2,83%`** pond. (`3,68%` tot., `n=653`) | **Alerta vermelho:** muito abaixo da meta. No agregado `0..3 vs 8..9` (`n>5 200`), cai para `1,59%` (`todos`) e **`0,76%`** (`maior`). |

---

## 3. Distribuição de Contratos, Resoluções e Calibração Logística

### Contratos por escalão

| Escalão | Aposta | `todos`: % rondas | `todos`: sucesso | `maior`: % rondas | `maior`: sucesso | `maior`: prob. prevista |
|---:|---|---:|---:|---:|---:|---:|
| 1 | 45–54 | 44,10% | 60,09% | 42,30% | 59,97% | 54,86% |
| 2 | 55–64 | 44,56% | 55,49% | 43,93% | 55,65% | 56,92% |
| 3 | 65–74 | 8,15% | 39,61% | 7,46% | 41,71% | 43,55% |
| 4 | 75–84 | 2,06% | 15,97% | 1,99% | 15,33% | 15,91% |
| 5 | 85–94 | 0,71% | 4,51% | 0,72% | 4,55% | 4,49% |
| 6 | 95–104 | 0,37% | 1,10% | 0,56% | 0,98% | 1,19% |
| 7 | 105–114 | 0,05% | 0,81% | 0,09% | 0,00% | 0,31% |
| **8** | **115** | **0,009%** (41) | **0,00%** | **2,95%** (13 366) | **0,02%** | **0,20%** |

* **Resoluções (`todos` / `maior`):** *Unlucky Card* `51,37% / 49,87%`, *Lucky Card* `46,54% / 48,09%`, *Bullseye* `2,09% / 2,04%`.
* **Trocas:** 3 cartas em `70,9%–71,1%` das rondas, 2 cartas em `20,2%–20,4%`, 1 carta em `7,5%`, 0 cartas em `1,23%`.
* **Viés da regressão logística $p(N, B)$ em autojogo:** no escalão 1 o modelo **subestima** o sucesso real em **+5,0 pp** (`55,0%` previsto vs. `60,0%` observado); nas faixas `20%–90%` subestima consistentemente entre `+0,9` e `+2,4 pp`, mas nos escalões 2 e 3 sobreestima em `1,3–1,8 pp` (efeito de seleção competitiva quando rivais também têm mãos fortes). Confirma a prioridade da correção **M3**.

---

## 4. Descoberta Crítica da Fase 0: A "Guerra de 115" e a Descalibração de `V(s)`

O autojogo `3× HA-P` revelou duas patologias estruturais que a avaliação anterior contra `HA-B + HA-C` escondia:

### A. Espiral suicida até `115` sob `--desempate maior`
Sob `maior`, os contratos de **aposta máxima `115`** dispararam **326×** (de `41` para **`13 366` rondas**, quase **3% de todo o jogo**, com sucesso de `0,02%`), e os lances de desespero (`prob < 25%`) subiram de `7,47%` para **`26,07%`**.

**Mecanismo:** Em marcadores como `(4, 8, 9)` ou `(8, 8, 9)`, os **dois jogadores atrasados** têm `V_passar ≈ 0` se deixarem a ronda acabar com prémio ≥ 2 para o líder a `9`. Como o `HA-P` atual avalia `passar` assumindo que o leilão termina de imediato e não modela a retaliação do outro jogador desesperado, os dois sobem `+1` alternadamente até `115` — entregando **8 pontos gratuitos** ao líder a `9`, que passa tranquilamente e vence quase sempre.

### B. Erro maciço entre `V_modelo(s)` e a equidade empírica real `V_emp(s)`
Os 550 estados canónicos foram todos observados (`999/1 000` estados em `todos`, `998/1 000` em `maior`). O erro médio absoluto ponderado de `V_modelo` face a `V_emp_total` é **`16,26 pp`** em `todos` e **`6,81 pp`** em `maior`:

| Marcador `(eu, r1, r2)` | `todos`: `V_mod` vs `V_emp_tot` (`pond`) | `maior`: `V_mod` vs `V_emp_tot` (`pond`) |
|---|---:|---:|
| `0–0–0` (`n=150 000`) | 36,19% vs **52,14%** (33,33%) | 34,72% vs **38,11%** (33,33%) |
| `7–3–3` (`n≈965`) | 82,62% vs **96,04%** (74,85%) | 81,89% vs **95,87%** (93,06%) |
| `8–3–8` (`n≈1 317`) | 56,81% vs **94,88%** (48,16%) | 54,98% vs **91,04%** (48,58%) |
| **`8–4–9`** (`n≈890`) | 38,79% vs **93,07%** (47,44%) | 31,37% vs **0,51%** (0,32%) |
| **`9–4–8`** (`n≈890`) | 71,82% vs **95,58%** (49,40%) | 71,82% vs **99,62%** (99,43%) |
| **`9–8–8`** (`n≈815`) | 62,31% vs **55,18%** (34,97%) | 62,31% vs **95,74%** (95,64%) |
| `3–8–8` (`n≈658`) | 1,43% vs **5,27%** (3,69%) | 1,01% vs **3,68%** (2,83%) |

* **Em `todos`:** em `8–4–9`, o jogador com `8` ganha `93,1%` das vezes (em empate com o `9`), apesar de `V_modelo` prever `38,8%` (**−54,3 pp** de erro).
* **Em `maior`:** no mesmo estado `8–4–9`, o jogador com `8` desaba para **`0,51%`** (**+30,9 pp** de erro) enquanto o `9` sobe para **`99,62%`** — consequência direta da guerra de `115` entre o `4` e o `8`.

Isto valida de forma inequívoca a **Fase 1 do Roadmap**: resolver `V(s)` por **Indução Retroativa no DAG em soma constante (`0,5`) com 3 agentes em equilíbrio de autojogo** é indispensável antes de otimizar qualquer regra.

---

## 5. Distribuições de Limiares (`p_min` na menor aposta legal)

### Por fase do marcador e posição relativa

| Fase / Posição | `todos`: Mediana (P25–P75) | `todos`: P5 / P95 | `maior`: Mediana (P25–P75) | `maior`: P5 / P95 |
|---|---:|---:|---:|---:|
| **Global** (`4,13M` / `4,77M` dec.) | **39%** (35–43) | 15 / 53 | **38%** (32–42) | 0 / 53 |
| Fase `0–3` | 40% (38–42) | 34 / 46 | 40% (37–42) | 34 / 45 |
| Fase `4–6` | 39% (35–43) | 29 / 49 | 39% (34–43) | 27 / 49 |
| Fase `7–8` | 37% (28–45) | 3 / 64 | **32%** (4–44) | 0 / 64 |
| — `7–8` vantagem / desvantagem | 48% / 30% | 35–73 / 1–44 | 48% / **10%** | 34–74 / **0–40** |
| Fase `9` | 37% (12–55) | 0 / 80 | **3%** (0–40) | 0 / 73 |
| — `9` vantagem / desvantagem | 56% / 18% | 36–86 / 0–58 | 48% / **0%** | 34–84 / **0–30** |

### Por fase do leilão e consequência terminal

| Contexto | `todos`: Mediana (média) | `maior`: Mediana (média) |
|---|---:|---:|
| Abertura (< 2 passagens) | 41% (40,4%) | 41% (40,1%) |
| Abertura (2 passagens → força sorteio) | 55% (53,4%) | 54% (53,0%) |
| Disputa aberta (0 passagens) | 39% (38,4%) | 38% (35,0%) |
| Disputa que fecha leilão (1 passagem) | 39% (37,2%) | 37% (28,9%) |
| Nenhum resultado termina a partida | 39% (39,2%) | 39% (38,9%) |
| Só ganhar termina a partida | 56% (57,1%) | 57% (57,9%) |
| Só perder termina a partida | 9% (13,1%) | **4%** (8,2%) |
| **Ambos terminam a partida** | **62%** (61,7%) | **0%** (20,0%) |

---

## Reprodução

```sh
python -B experiencia_base_hap.py --partidas 50000 --bloco 1000 --workers 10 --saida resultados_base_hap_novo.json
```
