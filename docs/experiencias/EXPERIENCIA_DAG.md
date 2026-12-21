# Experiência 2.1 — Soma Constante e Indução Retroativa Exata no DAG (`HA-DAG`)

**Fase:** Fase 1 (`M1 + M2`)  
**Sementes:** `2040` (banco de 10 000 distribuições `(T, v)`) · `2041` (avaliação fora da amostra)  
**Scripts:** [motor/dag_equilibrio.py](../../motor/dag_equilibrio.py), [experiencias/experiencia_dag.py](../../experiencias/experiencia_dag.py)  
**Artefactos:** [banco_tv_2040.json.gz](../../resultados/exp2_1_dag/banco_tv_2040.json.gz), [modelo_dag_maior.json](../../modelos/modelo_dag_maior.json), [modelo_dag_todos.json](../../modelos/modelo_dag_todos.json), [resultados_dag.json](../../resultados/exp2_1_dag/resultados_dag.json)

---

## 1. Objetivo e Metodologia

Esta experiência corrige em simultâneo os dois primeiros estrangulamentos estruturais do [ROADMAP.md](../../ROADMAP.md):

1. **M1 — Soma constante ($\sum u_i = 1$):** em estados terminais ($\max s_i \ge 10$), vitórias isoladas valem `(1, 0, 0)` e empates a dois valem `(0, 0.5, 0.5)` (propaga-se também para `Modelo(..., soma_constante=True)` em [motor/licitacao_prob.py](../../motor/licitacao_prob.py), preservando `soma_constante=False` por defeito para compatibilidade v1.0).
2. **M2 — Indução Retroativa Exata no DAG ($S = 27 \to 0$) em autojogo:**
   - Gera-se um banco reutilizável de **10 000 distribuições completas** (`seed=2040`) com pares `(T, v)` por `(apostador, escalão)` usando o jogo de vazas `HA 1.0`.
   - Como em todas as rondas há contrato ($r \ge 1$), a soma de pontos do marcador $S = s_0 + s_1 + s_2$ cresce estritamente ($\Delta S \in \{+r, +2r\}$), formando um **Grafo Acíclico Dirigido (DAG)** sobre os **220 estados canónicos** $a \le b \le c \in \{0..9\}$.
   - Resolve-se $\mathbf{V}^*(a, b, c)$ de trás para a frente ($S = 27 \to 0$) com **3 agentes idênticos em autojogo**, executando **2 ciclos externos**: no ciclo 2, as tabelas globais de defesa e abertura (antes oriundas de `HA-B/HA-C`) são recalibradas a partir do próprio autojogo `3× HA-DAG`.
   - **Guarda analítica anti-MAD (subjogo-perfeita):** sempre que um lance candidato $(j, r < 8)$ deixa um adversário $k$ estritamente condenado à derrota quer $j$ ganhe quer perca ($\max(V_k(\text{ganha}), V_k(\text{perde})) = 0$, mantendo $V_k(k, 8, \text{ganha}) > 0$), reconhece-se que $k$ tem estratégia dominante de sobrelicitar até `115`, avaliando-se esse lance pelo seu teto realista pós-retaliação.

---

## 2. Calibração Exata de $\mathbf{V}^*(s)$ e Autojogo `3× HA-DAG` (10 000 partidas/regra, `seed=2041`)

### 2.1 Comparação Global vs. Fase 0 (`3× HA-P`, `seed=2039`)

| Métrica (`3×` autojogo) | `todos` · Fase 0 (`HA-P`) | `todos` · Exp. 2.1 (`HA-DAG`) | `maior` · Fase 0 (`HA-P`) | `maior` · Exp. 2.1 (`HA-DAG`) |
|---|---:|---:|---:|---:|
| **MAE ponderado `V_modelo` vs `V_emp_pond`** | `16,26 pp` | **`0,84 pp`** *(−94,8%)* | `6,81 pp` | **`0,78 pp`** *(−88,5%)* |
| Rondas / partida | `9,475` | `10,212` | `9,071` | `7,710` |
| Aposta média | `54,25` | `52,78` | `56,18` | `56,92` |
| Apostas forçadas ("Todos Passam") | `0,82%` | `0,92%` | `0,78%` | `1,59%` |
| Taxa de empates (iguais / desiguais) | `56,43%` (`13,7 / 42,8`) | `51,91%` (`12,3 / 39,6`) | `14,32%` (`14,3 / 0,0`) | `33,92%` (`33,9 / 0,0`) |
| Contratos nos escalões 1–2 (`45–64`) | `88,66%` | `90,59%` | `86,24%` | `78,38%` |
| Contratos nos escalões 3–4 (`65–84`) | `10,20%` | `8,53%` | `9,45%` | `17,89%` |
| **Contratos a `115` (escalão 8 — guerra MAD)** | `0,009%` | **`0,000%`** | `2,950%` | **`1,004%`** *(−66%)* |

> **Nota sobre o salto dos empates exatos sob `maior` (`14,3% → 33,9%`):** na Fase 0 (`HA-P` míope), os jogadores em `8–8–9` e `4–8–9` suicidavam-se a `115` e entregavam vitórias isoladas imediatas ao líder (`9`). Com o `HA-DAG`, os jogadores recusam a guerra suicida e disputam racionalmente o escalão 1 (`45–54`), atingindo com frequência `8–9–9` e finais em igualdade exata `10–10` (`33,92%`).

### 2.2 Estados Críticos sob `--desempate maior` (Efeito da Guarda Anti-MAD)

| Estado `(a–b–c)` | Fase 0 (`3× HA-P`) `V_emp_pond` | Exp. 2.1 `HA-DAG` sem anti-MAD | **Exp. 2.1 `HA-DAG` com anti-MAD** | `V_emp_pond` fora da amostra (`seed=2041`) | Taxa `115` no DAG (`sem → com` anti-MAD) |
|---|---|---|---|---|---|
| `0–0–0` | `33,3 / 33,3 / 33,3` | `33,3 / 33,3 / 33,3` | **`33,3 / 33,3 / 33,3`** | `33,4 / 33,3 / 33,3` (`n=10 000`) | `0,0% → 0,0%` |
| `3–8–8` | `2,8 / 48,6 / 48,6` | `3,5 / 48,2 / 48,2` | **`3,0 / 48,5 / 48,5`** | `3,4 / 48,0 / 48,6` (`n=433`) | `0,0% → 0,0%` |
| `4–8–9` | `0,0 / 0,4 / 99,6` | `0,6 / 3,5 / 96,0` | **`2,3 / 12,8 / 84,9`** | `2,8 / 12,1 / 85,1` (`n=141`) | `58,4% → 6,3%` |
| `8–8–9` | `2,1 / 2,1 / 95,7` | `0,2 / 0,2 / 99,5` | **`16,8 / 16,8 / 66,3`** | `10,8 / 10,8 / 78,4` (`n=51`) | **`96,5% → 0,0%`** |
| `8–9–9` | `24,9 / 37,5 / 37,5` | `25,9 / 37,1 / 37,1` | **`24,9 / 37,5 / 37,5`** | `24,8 / 37,6 / 37,6` (`n=113`) | `0,0% → 0,0%` |

**Descoberta estrutural sobre `--desempate maior`:**
- Em **`8–8–9`**, a guarda anti-MAD elimina totalmente a guerra de `115` (**`96,5% → 0,0%`**) e multiplica por **8×** a equidade de cada jogador com 8 pontos (`2,1% → 16,8%`).
- Em **`4–8–9`**, a guerra de `115` cai **9×** (`58,4% → 6,3%`) e a equidade do jogador com 8 pontos sobe **35×** (`0,38% → 12,8%`). Os `6,3%` residuais de `115` em `4–8–9` não são um erro do bot, mas uma **armadilha real de extorsão (kingmaker)** própria da regra `maior`: quando o líder (`9`) abre com `55+`, o jogador com `4` fica com `0,0` quer `9` ganhe (`4–8–11`) quer `9` perca (`6–10–9`), pelo que `9` pode provocar o suicídio de `4` até `115` para garantir vitória quase certa. Este facto será crucial na Fase 3 ao comparar `V1a (maior)` com `V1b (margem de 2)`.

---

## 3. Duelos Diretos Emparelhados 1 vs. 2 (`3 600` partidas/duelo, `seed=2041`)

Em **todos os 10 duelos diretos** (ambas as regras, ambos os sentidos `1 vs 2` e `2 vs 1`), o `HA-DAG` supera estritamente o `HA-P(0.5)`, o `HA-P(1.0)` e a ablação sem anti-MAD na métrica de soma constante ($\frac{1}{3} = 33,33\%$):

| Regra | Duelo (Candidato vs. `2×` Adversário) | Equidade (%) | IC 95% | $\Delta$ vs. `33,33%` |
|---|---|---:|---|---:|
| **`maior`** | **`HA-DAG` vs. `2× HA-P(0.5)`** | **34,85%** | `[33,86; 35,90]` | **+1,51 pp** |
| **`maior`** | `HA-P(0.5)` vs. `2× HA-DAG` | **31,31%** | `[30,46; 32,21]` | **−2,03 pp** |
| **`maior`** | **`HA-DAG` vs. `2× HA-P(1.0)`** | **34,60%** | `[33,57; 35,67]` | **+1,26 pp** |
| **`maior`** | `HA-P(1.0)` vs. `2× HA-DAG` | **31,54%** | `[30,65; 32,39]` | **−1,79 pp** |
| **`maior`** | **`HA-DAG` vs. `2× HA-DAG(sem anti-MAD)`** | **33,86%** | `[33,14; 34,54]` | **+0,53 pp** |
| **`maior`** | `HA-DAG(sem anti-MAD)` vs. `2× HA-DAG` | **29,56%** | `[28,69; 30,46]` | **−3,78 pp** |
| **`todos`** | **`HA-DAG` vs. `2× HA-P(0.5)`** | **34,03%** | `[33,19; 34,83]` | **+0,69 pp** |
| **`todos`** | `HA-P(0.5)` vs. `2× HA-DAG` | **32,38%** | `[31,53; 33,18]` | **−0,96 pp** |
| **`todos`** | **`HA-DAG` vs. `2× HA-P(1.0)`** | **34,51%** | `[33,71; 35,39]` | **+1,18 pp** |
| **`todos`** | `HA-P(1.0)` vs. `2× HA-DAG` | **32,40%** | `[31,61; 33,24]` | **−0,93 pp** |

---

## 4. Mesa Mista `X vs. HA-B + HA-C` (`4 800` presenças/perfil) — Equilíbrio vs. Exploração

| Perfil | `maior` · Equidade (%) | `maior` · $\Delta$ vs. `HA-B` | `todos` · Equidade (%) | `todos` · $\Delta$ vs. `HA-B` |
|---|---:|---:|---:|---:|
| `HA-P(0.5)` | **40,16%** | +6,67 pp | **39,76%** | +6,27 pp |
| `HA-P(1.0)` | 39,80% | +6,31 pp | 39,59% | +6,10 pp |
| **`HA-DAG`** | **35,52%** | **+2,03 pp** | **38,20%** | **+4,71 pp** |
| `HA-B` | 33,49% | 0,00 pp | 33,49% | 0,00 pp |
| `HA-C` | 33,21% | −0,28 pp | 33,27% | −0,22 pp |

**Interpretação de Teoria de Jogos (confirmação empírica da crítica `M2`):**
O `HA-P` foi calibrado exclusivamente sobre partidas de `HA-B` e `HA-C`, funcionando na prática como uma **melhor resposta exploradora contra bots heurísticos fixos** (que subestimam o marcador e disputam pouco). Quando confrontado com agentes fortes (`HA-DAG`), o `HA-P` perde consistentemente (**−3,54 pp** de diferencial líquido sob `maior` e **−1,65 pp** sob `todos`), enquanto o `HA-DAG` mantém calibração exata (`MAE < 0,85 pp`) em autojogo racional.
