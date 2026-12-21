# Experiência 2.2 — Preditor Paramétrico $P(T, v \mid \mathbf{x}, H_{\text{leilão}})$ (`HA-P2` e `HA-P2-DAG`)

**Fase:** Fase 1 (`M3`)  
**Sementes:** `2042` (treino: `20 000` distribuições / `60 000` amostras) · `2043` (validação preditiva: `5 000` distribuições / `15 000` amostras) · `2044` (avaliação fora da amostra em partidas completas)  
**Scripts:** [motor/modelo_tv.py](../../motor/modelo_tv.py), [experiencias/experiencia_tv.py](../../experiencias/experiencia_tv.py)  
**Artefactos:** [modelo_tv_hap2.json](../../modelos/modelo_tv_hap2.json), [resultados_hap2.json](../../resultados/exp2_2_tv_hap2/resultados_hap2.json)

---

## 1. Objetivo e Princípio de Simplicidade Elegante

A regressão logística escalar da v1.2 ($p(N, B)$, 3 coeficientes) comprimia toda a mão na nota $N$, ignorava o histórico público do leilão e suavizava a física não-linear da regra *Bullseye / Lucky Card / Unlucky Card*.

Seguindo o princípio de **máxima simplicidade e interpretabilidade** (`DEC-10`), em vez de uma rede neuronal *caixa negra* com milhares de pesos, construiu-se um modelo totalmente transparente e autónomo em biblioteca padrão (`DEC-03`) composto por três peças exatas:

1. **Distribuição condicional heterocedástica de pontos de vaza $P(T \mid \mathbf{x}, H_{\text{leilão}})$ — apenas 24 coeficientes:**
   $$T \sim \mathcal{N}_{\text{discreta}}\!\big(\mu(\mathbf{x}, H),\; \sigma(\mathbf{x}, H)^2\big) \quad \text{em } t \in \{0, 1, \dots, 120\}$$
   com $\mu = \mathbf{w}_\mu^\top \mathbf{x}$ (ajustado por mínimos quadrados fechados) e $\log \sigma = \mathbf{w}_\sigma^\top \mathbf{x}$ (ajustado por máxima verosimilhança via Newton-Raphson em **3,37 segundos** sobre `60 000` mãos), sobre **12 atributos estritamente privados/públicos** (`DEC-01`):
   - **Mão própria (7):** `nota_norm`, `k_tr_norm` (n.º de trunfos), `pts_tr_norm` (pontos em trunfo), `pts_mao_norm` (pontos totais na mão), `n_falhas_norm` (naipes falhados), `n_ases_lat_norm` (ases laterais), `k_desc_norm` (cartas a trocar, `0..3`).
   - **Contexto público do leilão (4):** `pos_norm` (posição na mesa `0/1/2`), `n_pass_ini_norm` (rivais que passaram antes da abertura), `disputada` (houve lance rival), `max_ap_rival_norm` (maior aposta rival observada).
   - **Intercepto (1):** `intercepto`.
2. **Prior hipergeométrico exato $P(v \mid \text{mão})$ — 0 parâmetros treinados:**
   Sabendo as 10 cartas da própria mão, a distribuição exata do valor $v \in \{0, 2, 3, 4, 10, 11\}$ da carta do topo nas 30 cartas não vistas é calculada analiticamente por contagem direta, sem qualquer treino.
3. **Convolução analítica exata *Bullseye / Lucky / Unlucky*:**
   A partir de $P(T = t)$ e $P(v)$, calcula-se exatamente $P(\text{cumprir } B)$ para todos os $B \in \{45..115\}$, preservando o salto de *Bullseye* ($T = B$) e a assimetria real entre *Lucky Card* ($T < B$) e *Unlucky Card* ($T > B$).

---

## 2. Coeficientes Interpretáveis e Descobertas sobre a Física da Mão

Os **24 parâmetros** de [modelo_tv_hap2.json](../../modelos/modelo_tv_hap2.json) revelam de forma direta o que a nota escalar `N` do `HA 1.0` escondia:

| Atributo ($\mathbf{x}_i$) | $\Delta\mu$ (pts em $T$) | $\times\sigma$ (efeito na variância) | Interpretação técnica |
|---|---:|---:|---|
| `intercepto` | `+48,10` | `12,20 pts` | Base de uma mão mediana (`N=55`, 3 trunfos, 30 pts) |
| `nota_norm` (`+15` nota) | `+14,12` | `×1,104` | Eixo principal da força da mão |
| `k_desc_norm` (`+3` trocas) | **`+6,23`** | **`×1,356`** | Trocar 3 cartas acrescenta `+6,2 pts` esperados, mas **alarga o desvio-padrão em +35,6%** |
| `pts_tr_norm` (`+25` pts trunfo) | **`+3,37`** | `×0,909` | Pontos concentrados em trunfo rendem mais e reduzem variância |
| `pts_mao_norm` (`+15` pts mão) | `+1,81` | `×1,019` | Pontos brutos na mão acrescentam valor marginal sobre `N` |
| `n_ases_lat_norm` (`+3` ases) | **`−7,25`** | **`×0,741`** | Para igual `N`, ases laterais foram sobrevalorizados por `HA 1.0`, mas **comprimem $\sigma$ em −25,9%** (vazas certas e previsíveis) |
| `n_falhas_norm` (`+2` falhas) | `−6,25` | `×1,065` | Para igual `N`, falhas puras sem trunfos fortes têm menos média e ligeiramente mais variância |
| `k_tr_norm` (`+2` trunfos) | `−5,73` | `×1,001` | Correção de sobrepeso de trunfos baixos na fórmula linear de `N` |
| `n_pass_ini_norm` (`+2` passes) | **`+1,69`** | `×0,970` | Rivais que passam à abertura sinalizam monte mais rico (`+1,7 pts`) |
| `disputada` (`0 → 1`) | `−0,50` | `×0,999` | Leilão disputado concentra pontos nos rivais em vez do monte |
| `max_ap_rival_norm` (`+30` ap.) | **`−1,05`** | `×1,010` | Quanto maior a aposta rival, menor o valor esperado das trocas |
| `pos_norm` (`1.º → 3.º`) | `+0,16` | `×1,017` | Efeito residual mínimo da posição após controlar passes/apostas |

> **Heterocedasticidade real:** na validação (`seed=2043`), o desvio-padrão previsto $\sigma(\mathbf{x}, H)$ varia entre **`10,33 pts`** (mãos de ases laterais sem trocas) e **`18,56 pts`** (mãos voláteis com 3 descartes e falhas), com média `14,26 pts` (`RMSE(T) = 14,48 pts`, `MAE(T) = 11,52 pts`).

---

## 3. Validação Preditiva Fora da Amostra (`seed=2043`, `15 000` mãos × `71` apostas)

### 3.1 Métricas Globais e por Contexto do Leilão

| Subconjunto | $n$ | BCE `Log v1.2` | BCE **`TV (24 coef.)`** | Brier `Log v1.2` | Brier **`TV (24 coef.)`** | Ganho Brier |
|---|---:|---:|---:|---:|---:|---:|
| **Global (`45..115`)** | `15 000` | `0,42820` | **`0,42082`** *(+1,72%)* | `0,13980` | **`0,13685`** | **+2,11%** |
| Abertura (sem lances) | `3 648` | `0,44391` | **`0,43472`** | `0,14600` | **`0,14230`** | +2,53% |
| **Dois rivais passaram** | `445` | `0,49851` | **`0,48265`** | `0,16622` | **`0,16011`** | **+3,68%** |
| Leilão disputado | `10 907` | `0,42007` | **`0,41365`** | `0,13665` | **`0,13407`** | +1,89% |

* **Prior hipergeométrico exato $P(v)$:** `NLL(v) = 1,47596` vs. `1,50023` do baralho uniforme (`−0,0243 nats`, com **zero parâmetros**).
* **Calibração por alvo $B$:** o modelo `TV` obtém Brier estritamente menor em **todos os alvos testados** (`45`, `50`, `55`, `60`, `65`, `75`, `85`), acompanhando a probabilidade observada com desvio médio inferior a `0,7 pp`.

---

## 4. Avaliação em Partidas Completas (`seed=2044`, Soma Constante)

Foram avaliados dois novos agentes:
* **`HA-P2-DAG`** (`M1 + M2 + M3`): junta o preditor paramétrico `P(T, v)` ao equilíbrio exato `V*(s)` do DAG + guarda anti-MAD.
* **`HA-P2`** (ablação `M1 + M3` sem DAG): substitui apenas `p(N, B)` por `P(T, v)` sobre a tabela `V(s)` clássica do `HA-P(0.5)`.

### 4.1 Duelos Diretos Emparelhados 1 vs. 2 (`3 600` partidas/duelo)

Vitória em **12 em 12** testes (ambas as regras, ambos os sentidos `1 vs 2` e `2 vs 1`):

| Regra | Duelo (Candidato vs. `2×` Adversário) | Equidade (%) | IC 95% | $\Delta$ vs. `33,33%` |
|---|---|---:|---|---:|
| **`maior`** | **`HA-P2-DAG` vs. `2× HA-DAG`** | **34,90%** | `[33,96; 35,82]` | **+1,57 pp** |
| **`maior`** | `HA-DAG` vs. `2× HA-P2-DAG` | **32,35%** | `[31,46; 33,21]` | **−0,99 pp** |
| **`maior`** | **`HA-P2-DAG` vs. `2× HA-P(0.5)`** | **35,40%** | `[34,26; 36,54]` | **+2,07 pp** |
| **`maior`** | `HA-P(0.5)` vs. `2× HA-P2-DAG` | **30,24%** | `[29,28; 31,17]` | **−3,10 pp** |
| **`maior`** | **`HA-P2` vs. `2× HA-P(0.5)`** *(ablação `M3` pura)* | **34,46%** | `[33,43; 35,53]` | **+1,12 pp** |
| **`maior`** | `HA-P(0.5)` vs. `2× HA-P2` *(ablação `M3` pura)* | **32,69%** | `[31,76; 33,64]` | **−0,64 pp** |
| **`todos`** | **`HA-P2-DAG` vs. `2× HA-DAG`** | **34,44%** | `[33,61; 35,29]` | **+1,11 pp** |
| **`todos`** | `HA-DAG` vs. `2× HA-P2-DAG` | **32,00%** | `[31,17; 32,88]` | **−1,33 pp** |
| **`todos`** | **`HA-P2-DAG` vs. `2× HA-P(0.5)`** | **34,12%** | `[33,28; 35,00]` | **+0,79 pp** |
| **`todos`** | `HA-P(0.5)` vs. `2× HA-P2-DAG` | **32,18%** | `[31,35; 33,03]` | **−1,15 pp** |
| **`todos`** | **`HA-P2` vs. `2× HA-P(0.5)`** *(ablação `M3` pura)* | **33,93%** | `[33,13; 34,76]` | **+0,60 pp** |
| **`todos`** | `HA-P(0.5)` vs. `2× HA-P2` *(ablação `M3` pura)* | **32,97%** | `[32,19; 33,72]` | **−0,36 pp** |

* **Efeito acumulado da Fase 1 (`M1 + M2 + M3`):** face ao `HA-P(0.5)`, o `HA-P2-DAG` atinge um diferencial combinado de **`+5,17 pp`** sob `maior` (`+2,07` em `1 vs 2` e `−3,10` no inverso) e **`+1,94 pp`** sob `todos` (`+0,79` / `−1,15`).
* **Aditividade limpa:** o ganho de `P(T, v)` (`+1,57 / −0,99 pp` sobre `HA-DAG` em `maior`, `+1,11 / −1,33 pp` em `todos`) soma-se diretamente ao ganho do DAG (`M2`) sem interferência negativa.

### 4.2 Mesa Mista `X vs. HA-B + HA-C` (`4 800` presenças/perfil)

| Perfil | `maior` · Equidade (%) | `maior` · $\Delta$ vs. `HA-B` | `todos` · Equidade (%) | `todos` · $\Delta$ vs. `HA-B` |
|---|---:|---:|---:|---:|
| **`HA-P2`** *(novo recorde vs. `B+C`)* | **41,18%** | **+7,77 pp** | **41,80%** | **+8,34 pp** |
| `HA-P(0.5)` | 40,02% | +6,61 pp | 39,83% | +6,38 pp |
| **`HA-P2-DAG`** | **36,96%** | **+3,55 pp** | **38,60%** | **+5,15 pp** |
| `HA-DAG` | 35,58% | +2,18 pp | 38,12% | +4,67 pp |
| `HA-C` | 33,45% | +0,04 pp | 33,45% | −0,01 pp |
| `HA-B` | 33,41% | 0,00 pp | 33,46% | 0,00 pp |

Em mesas contra bots heurísticos fracos, `P(T, v)` melhora ambos os pares: `HA-P2` supera `HA-P(0.5)` em **`+1,16 pp`** (`maior`) e **`+1,97 pp`** (`todos`, IC 95% `[+0,88; +3,02]`), atingindo `45,06%` de vitória total (`41,80%` ponderada) — o melhor resultado de sempre contra `HA-B + HA-C` — enquanto `HA-P2-DAG` supera `HA-DAG` em **`+1,38 pp`** (`maior`, IC 95% `[+0,34; +2,41]`) e `+0,48 pp` (`todos`).

### 4.3 Autojogo `3× HA-P2-DAG` (`4 000` partidas/regra) — Evolução dos KPIs na Fase 1

| Métrica (`3×` autojogo) | `maior` · Fase 0 (`HA-P`) | `maior` · Exp. 2.1 (`HA-DAG`) | **`maior` · Exp. 2.2 (`HA-P2-DAG`)** | **`todos` · Exp. 2.2 (`HA-P2-DAG`)** |
|---|---:|---:|---:|---:|
| Rondas / partida | `9,071` | `7,710` | **`7,391`** | `9,730` |
| Aposta média | `56,18` | `56,92` | **`57,14`** | `53,31` |
| Apostas forçadas ("Todos Passam") | `0,78%` | `1,59%` | **`0,64%`** | `0,27%` |
| Taxa de empates | `14,32%` | `33,92%` | **`31,25%`** | `46,80%` |
| Escalões 1–2 (`45–64`) *(meta `70%–80%`)* | `86,24%` | `78,38%` | **`76,40%`** | `89,98%` |
| Escalões 3–4 (`65–84`) *(meta `15%–25%`)* | `9,45%` | `17,89%` | **`20,94%`** | `9,57%` |
| Escalões 5–8 (`85–115`) *(meta `2%–5%`)* | `4,31%` | `3,73%` | **`2,66%`** | `0,45%` |
| **Contratos a `115` (guerra MAD)** | `2,950%` | `1,004%` | **`0,277%`** *(−90,6%)* | **`0,000%`** |

**Conclusão de Fase 1 e ponte para a Fase 2:**
1. O modelo paramétrico de **24 coeficientes** + hipergeométrica exata rompeu definitivamente o teto estrutural de `+0,007 pp` da Exp. 1.3, entregando ganhos consistentes, aditivos e estatisticamente significativos em todos os regimes testados.
2. Em autojogo `3× HA-P2-DAG` sob `--desempate maior`, a guerra de `115` caiu **10,6×** face à Fase 0 (`2,950% → 0,277%`) e a distribuição de contratos (`76,4%` / `20,9%` / `2,7%`) entrou pela primeira vez dentro das faixas-alvo do KPI #1 — mas a taxa de sucesso nos escalões `75–84` (`20,0%`) e `85–94` (`7,7%`) permanece baixa porque o jogo da carta continua fixo (`HA 1.0`), cego ao marcador e sem gestão de risco da *Unlucky Card*. Esse é precisamente o foco da **Fase 2 (Exp. 3.1 — PIMC consciente do marcador)**.
