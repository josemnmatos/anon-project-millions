# Caderno Mestre de Experiências — Sueca Nuggers

Registo cronológico e estruturado de todas as experiências computacionais do projeto, concebido para consulta rápida na escrita de artigos, relatórios e documentação do regulamento.

---

## Tabela Síntese

| ID | Nome | Fase | Semente(s) | Dimensão | Script | Dados principais | Relatório detalhado |
|---|---|---|---|---|---|---|---|
| **Exp. 1.0** | Referência `HA 1.0` vs. aleatórios | Base | `42`, `2027` | 5 000 partidas (34 380 rondas) | [sueca_ha.py](../motor/sueca_ha.py) | `resultados/referencia_ha1/*.json` | [LEIA-ME.md](../LEIA-ME.md) |
| **Exp. 1.1** | Estilos fixos de licitação (`B/C/A/D`) | Base | `303`, `2028` | 8 800 partidas | [experiencia_licitacao.py](../experiencias/experiencia_licitacao.py) | [resultados_licitacao.json](../resultados/exp1_1_licitacao/resultados_licitacao.json) | [LEIA-ME.md](../LEIA-ME.md) |
| **Exp. 1.2** | Probabilidade e marcador (`HA-P` vs `HA-P0`) | Base | `2029–2032` | 48 000 contratos + 27 200 partidas + 2 338 contrafactuais | [experiencia_marcador.py](../experiencias/experiencia_marcador.py) | [modelo_licitacao.json](../modelos/modelo_licitacao.json), [resultados_marcador.json](../resultados/exp1_2_marcador/resultados_marcador.json) | [EXPERIENCIA_MARCADOR.md](experiencias/EXPERIENCIA_MARCADOR.md) |
| **Exp. 1.3** | Distribuição de limiares nos 1 000 estados | Base | `2034–2037` | 5M leilões na grelha + 100 000 partidas (1,08M decisões) | [experiencia_limiares.py](../experiencias/experiencia_limiares.py) | [resultados_limiares.json](../resultados/exp1_3_limiares/resultados_limiares.json), [registo_limiares.csv.gz](../resultados/exp1_3_limiares/registo_limiares.csv.gz) | [EXPERIENCIA_LIMIARES.md](experiencias/EXPERIENCIA_LIMIARES.md) |
| **Exp. 1.4** | Variante `V1a`: `--desempate todos` vs. `maior` | Base / Regras | `2038` | 4 000 homogéneas + 28 800 partidas vs. `B+C` | [experiencia_desempate.py](../experiencias/experiencia_desempate.py) | [resultados_desempate.json](../resultados/exp1_4_desempate/resultados_desempate.json) | [EXPERIENCIA_DESEMPATE.md](experiencias/EXPERIENCIA_DESEMPATE.md) |
| **Exp. 1.5** | **Fase 0:** Linha de base em autojogo `3× HA-P` | Fase 0 | `2039` | 100 000 partidas emparelhadas (927 296 rondas · 8,92M decisões) | [experiencia_base_hap.py](../experiencias/experiencia_base_hap.py) | [resultados_base_hap.json](../resultados/fase0_base_hap/resultados_base_hap.json) | [EXPERIENCIA_FASE0_HAP.md](experiencias/EXPERIENCIA_FASE0_HAP.md) |
| **Exp. 2.1** | **Fase 1 (`M1+M2`):** Soma constante + DAG retroativo (`HA-DAG`) | Fase 1 | `2040–2041` | Banco 10 000 deals + 20 000 autojogo + 36 000 duelos + 48 000 mistas | [experiencia_dag.py](../experiencias/experiencia_dag.py) | [modelo_dag_maior.json](../modelos/modelo_dag_maior.json), [modelo_dag_todos.json](../modelos/modelo_dag_todos.json), [resultados_dag.json](../resultados/exp2_1_dag/resultados_dag.json) | [EXPERIENCIA_DAG.md](experiencias/EXPERIENCIA_DAG.md) |
| **Exp. 2.2** | **Fase 1 (`M3`):** Preditor paramétrico $P(T, v)$ (`HA-P2` / `HA-P2-DAG`) | Fase 1 | `2042–2044` | 60k treino + 15k val + 43 200 duelos + 57 600 mistas + 8 000 autojogo | [experiencia_tv.py](../experiencias/experiencia_tv.py) | [modelo_tv_hap2.json](../modelos/modelo_tv_hap2.json), [resultados_hap2.json](../resultados/exp2_2_tv_hap2/resultados_hap2.json) | [EXPERIENCIA_TV_HAP2.md](experiencias/EXPERIENCIA_TV_HAP2.md) |
| **Exp. 2.3** | **Fase 1 (Artigo v2):** Anatomia de partidas em equilíbrio e 7 estilos | Fase 1 | `2045` | 12 000 autojogo + 33 600 estilos (`44 244` + `58 630` rondas) | [experiencia_anatomia.py](../experiencias/experiencia_anatomia.py) | [resultados_anatomia.json](../resultados/exp2_3_anatomia/resultados_anatomia.json) | [Artigo v2](../artigos/artigo_v2/sueca_nuggers_v2.pdf) |
| **Exp. 3.1** | **Fase 2 (`M4`):** PIMC consciente do marcador no jogo da carta | Fase 2 | `2050–2055` | 1 260 partidas + 3 750 estratificados + 900 dilema `4–8–9` + 2 700 recalib. | [experiencia_pimc.py](../experiencias/experiencia_pimc.py) | [resultados_pimc.json](../resultados/exp3_1_pimc/resultados_pimc.json), [modelo_tv_pimc.json](../modelos/modelo_tv_pimc.json) | [EXPERIENCIA_PIMC.md](experiencias/EXPERIENCIA_PIMC.md) |
| **Exp. 3.2** | **Fase 3:** Otimização científica de regras (`R1–R6` → v2.0) | Fase 3 | `2060–2067` | 26 isoladas + 36 combinações (>550k partidas) + 1 600 partidas `PIMC-Vaza` | [experiencia_regras.py](../experiencias/experiencia_regras.py), [experiencia_regras_pimc.py](../experiencias/experiencia_regras_pimc.py) | `resultados/exp3_2_regras/resultados_etapa*.json` | [EXPERIENCIA_REGRAS_V2.md](experiencias/EXPERIENCIA_REGRAS_V2.md) |

---

## Fichas Individuais das Experiências

### Exp. 1.0 — Motor Heurístico `HA 1.0` vs. Agentes Aleatórios
* **Pergunta:** O agente heurístico determinístico respeita rigorosamente a informação privada e domina políticas aleatórias de controlo?
* **Setup:** Semente `2027` (CPython 3.12.16). Quatro mesas: `3× HA` (1 000), `3× curta` (1 000), `1 HA + 2 curta` (1 500 = 500×3 rotações), `2 HA + 1 curta` (1 500).
* **Resultados-chave:**
  * `1 HA vs 2 curta`: `HA` venceu **96,4%** das partidas (1 280 isoladas + 166 partilhadas, 54 derrotas) e **80,30%** das rondas a solo (vs. `8,69%` de `curta`).
  * `3× HA`: aposta média `53,94`, sucesso a solo `56,64%`.
* **Limitações:** Mistura competência de licitação, escolha de trunfo, trocas e jogo de vazas; não isola a estratégia de leilão.
* **Desbloqueou:** Exp. 1.1 (fixar jogo de cartas `HA` e variar apenas a licitação).

---

### Exp. 1.1 — Estilos Fixos de Licitação (`HA-B`, `HA-C`, `HA-A`, `HA-D`)
* **Pergunta:** Mantendo o jogo da carta constante, que perfil fixo (equilibrado, conservador, agressivo ou defensivo) maximiza a vitória na partida?
* **Setup:** Semente `2028`. 8 800 partidas emparelhadas (400 grupos contra `2× HA-B` + 200 grupos × 6 permutações em 4 mesas de três perfis distintos).
* **Resultados-chave (contra `2× HA-B`):**
  * `HA-B` (controlo): **36,00%** vitória total (`33,33%` rondas a solo, `58,81%` sucesso).
  * `HA-C` (conservador): **35,67%** (`−0,33 pp`, IC 95% `[−2,67; +2,08]`) — menos contratos (`24,72%`), maior sucesso (`68,24%`).
  * `HA-D` (defensivo): **33,50%** (`−2,50 pp`, IC 95% `[−4,50; −0,50]`).
  * `HA-A` (agressivo): **27,67%** (`−8,33 pp`, IC 95% `[−10,58; −6,08]`) — sobrelicitar destrói o sucesso a solo (`43,18%`).
* **Limitações:** Regras de marcador demasiado rudimentares (apenas bónus fixo `+4` quando rival ≥ 8).
* **Desbloqueou:** Exp. 1.2 (modelar explicitamente a probabilidade de cumprir e o valor do marcador).

---

### Exp. 1.2 — Probabilidade de Sucesso e Influência do Marcador (`HA-P` vs. `HA-P0`)
* **Pergunta:** Usar uma regressão logística calibrada $p(N, B)$ e o valor recursivo do marcador $V(s)$ supera perfis heurísticos fixos? Quanto do ganho vem especificamente de ler o marcador?
* **Setup:** Treino logístico em 36 000 contratos aleatorizados (`2029`), validação em 12 000 (`2030`, Brier `0,1330`), transições em 1 200 partidas `B/C` + 14 000 aberturas (`2029`), avaliação em 27 200 partidas (`2031`, 4 800 presenças/perfil contra `B+C`), contrafactuais de decisão única (`2032`).
* **Resultados-chave (contra `HA-B + HA-C`):**
  * `HA-P` (com marcador): **44,50%** (`+8,73 pp` vs. `HA-B`, `+7,35 pp` vs. `HA-C`).
  * `HA-P0` (marcador congelado em `0–0–0`): **39,77%** (`+4,00 pp` vs. `HA-B`).
  * Efeito puro do marcador (`HA-P − HA-P0`): **`+4,73 pp`** `[+3,62; +5,85]` contra `B+C`, `+3,17 pp` contra `2× B`, `+2,67 pp` contra `2× C`.
  * Adaptação comportamental: quando um rival tem ≥ 8 e o próprio < 8, `HA-P` sobe a taxa de contratos para `61,7%` (vs. `39,1%` do `HA-P0`); quando está à frente (≥ 8 vs. < 8), reduz para `28,3%`.
* **Limitações:** `V(s)` assumia transições estacionárias de `B/C` e vitória partilhada com peso `1,0`; regressão logística usa apenas o escalar $N$.
* **Desbloqueou:** Exp. 1.3 (medir os limiares reais em todos os 1 000 estados do marcador) e o *short paper* v1.

---

### Exp. 1.3 — Distribuição dos Limiares nos 1 000 Marcadores
* **Pergunta:** Qual é a distribuição real dos limiares mínimos de sucesso $p_{\min}$ em todas as fases do jogo, e refinar `V(s)` e `V_passar` por simulação explícita melhora o `HA-P`?
* **Setup:** Mesa fixa `A=HA-P, B=HA-B, C=HA-C`. Grelha nos 1 000 marcadores × 5 000 distribuições comuns (`2034`, 46 643 contratos distintos), replay contrafactual de passar em 20 000 partidas (`2035`), 50 000 partidas naturais (`2036`, 1 083 668 decisões e 8 368 307 alternativas em `registo_limiares.csv.gz`), comparação emparelhada de 15 000 pares (`2037`).
* **Resultados-chave:**
  * Mediana global de $p_{\min}$ na menor aposta legal: **42%** (P25–P75: `37%–48%`, P5–P95: `28%–62%`).
  * Fase `7–8`: mediana `49%` em vantagem vs. `35%` em desvantagem (P5 desvantagem `8%`); fase `9`: `53%` vs. `39%` (P5 `0%`).
  * **Resultado nulo decisivo:** política refinada vs. `HA-P` original em 15 000 pares deu **`+0,0067 pp`** `[−0,52; +0,53]` (uma única vitória de diferença em 15 000 pares!).
* **Diagnóstico estrutural:** O teto já não estava na aproximação de `V(s)` contra `B+C`, mas nos 4 estrangulamentos detalhados no [ROADMAP.md](../ROADMAP.md).
* **Desbloqueou:** Refinamento das regras (Exp. 1.4) e arquitetura do Roadmap v2.0.

---

### Exp. 1.4 — Variante `V1a`: Desempate por Maior Pontuação (`todos` vs. `maior`)
* **Pergunta:** Substituir empates assimétricos (ex.: `4–10–11`) por vitória isolada do marcador mais alto (`--desempate maior`) reduz empates sem distorcer o equilíbrio entre estilos?
* **Setup:** Semente `2038`. Análise exata de `V(s)` nos 1 000 estados + 4 mesas homogéneas (1 000 partidas cada) + competição de 5 perfis contra `B+C` (800 grupos × 6 permutações = 4 800 presenças/perfil), avaliando tanto vitória total (`1,0`) como **soma constante (`0,5` nos empates)**.
* **Resultados-chave:**
  * Empates caem **54%–70%** em todas as mesas (`3× HA-B`: `10,2% → 4,4%`; `3× curta`: `30,7% → 11,3%`; `3× HA-P`: **`57,8% → 17,5%`**).
  * Na métrica de soma constante (`ponderada_pct`), a mudança `maior − todos` é estatisticamente **zero** para todos os 5 perfis (`−0,09` a `+0,11 pp`), mantendo `HA-P` claramente no topo (`42,04%` total / `40,16%` pond.).
  * Cenário crítico `8–4–9` (aposta 55 do `4`): limiar de sobrelicitação cai de **`62,6%` para `18,1%` (−44,5 pp)**.
  * Quantifica pela primeira vez o **dilema defensivo** (o defensor atrasado perde a partida se a defesa vencer a ronda): `7,8%–9,8%` nas mesas heurísticas, `14,8%` em `HA-P vs B+C`, `52,4%` em `3× HA-P`.
* **Desbloqueou:** Exp. 1.5 (estudo em grande escala de `3× HA-P` antes da Fase 1).

---

### Exp. 1.5 (Fase 0) — Linha de Base em Autojogo `3× HA-P` (100 000 partidas)
* **Pergunta:** Quais são as distribuições, limiares, tendências, erros de `V(s)` e KPIs reais quando **três agentes `HA-P`** jogam entre si sob `todos` e sob `maior`?
* **Setup:** Semente `2039`. 50 000 partidas emparelhadas × 2 regras (**100 000 partidas**, 927 296 rondas, 8,92M decisões, 50 blocos de 1 000 para IC 95%). Todos os 550 estados canónicos visitados (`999/1 000` e `998/1 000` estados).
* **Resultados-chave:**
  * **Patologia da "Guerra de 115" sob `maior`:** contratos a `115` disparam **326×** (`41 → 13 366` rondas = `2,95%` do jogo, `0,02%` sucesso); lances de desespero sobem de `7,47%` para `26,07%`. Dois jogadores atrasados entram em espiral suicida de `+1` por serem míopes quanto à resposta rival, entregando `99,62%` de vitória ao líder em `9–4–8` e `95,74%` em `9–8–8`.
  * **Descalibração de `V_modelo` em autojogo:** MAE ponderado de `16,26 pp` (`todos`, `56,43%` de empates) e `6,81 pp` (`maior`, `14,32%` de empates, com erros > 30 pp em `8–4–9` e `9–8–8`).
  * **Limiares em autojogo:** mediana global `39%` (`todos`) vs. `38%` (`maior`, média cai `38,9% → 34,3%`; na fase `9` mediana desaba de `37%` para **`3%`**, e em `9_desvantagem` para **`0%`**).
  * **Benchmark dos KPIs:** Posicional (`~33,3%`) e Todos Passam (`0,8%`) cumpridos; **Amplitude** (`88,7% / 86,2%` em `45–64`, `<10,2%` em `65–84`) abaixo da meta; **Comeback Tension** em alerta vermelho (`3,69%` `todos` / `2,83%` `maior` em `3–8–8`, contra meta `8%–12%`).
* **Desbloqueou:** Evidência direta e linha de base precisa para arrancar a **Fase 1** (`Exp. 2.1`: Soma Constante `0,5` + Indução Retroativa no DAG).

---

### Exp. 2.1 (Fase 1 · `M1 + M2`) — Soma Constante e Indução Retroativa Exata no DAG (`HA-DAG`)
* **Pergunta:** Resolver o valor exato $\mathbf{V}^*(s)$ por indução retroativa ($S=27 \to 0$) em autojogo sob soma constante ($\sum u_i = 1$), com guarda analítica anti-MAD, elimina a descalibração e a guerra suicida até `115` detetadas na Fase 0?
* **Setup:** Banco reutilizável de `10 000` distribuições `(T, v)` (`seed=2040`, [banco_tv_2040.json.gz](../resultados/exp2_1_dag/banco_tv_2040.json.gz)); resolução exata nos 220 estados canónicos com 2 ciclos externos de recalibração em autojogo; avaliação fora da amostra (`seed=2041`) em `10 000` partidas de autojogo/regra, 10 duelos `1 vs 2` (`3 600` partidas cada) e mesas mistas vs. `B+C` (`4 800` presenças/perfil).
* **Resultados-chave:**
  * **Calibração de $\mathbf{V}^*(s)$:** MAE ponderado cai **`8,7×`** em `maior` (`6,81 → 0,78 pp`) e **`19,3×`** em `todos` (`16,26 → 0,84 pp`).
  * **Eliminação da guerra MAD:** em `8–8–9` cai de **`96,5% → 0,0%`** (equidade dos `8` sobe `8×`, `2,1% → 16,8%`); em `4–8–9` cai `9×` (`58,4% → 6,3%`, revelando uma armadilha real de extorsão do líder `9` sob `maior`).
  * **Domínio em duelos diretos:** `HA-DAG` vence **10 em 10** duelos (`+1,51 / −2,03 pp` vs. `HA-P(0.5)` sob `maior`; `+0,69 / −0,96 pp` sob `todos`).
  * **Equilíbrio vs. exploração:** contra bots fracos (`B+C`), `HA-P(0.5)` ainda explora melhor (`40,16%` vs. `35,52%`), confirmando que `HA-P` estava sobreajustado a adversários fixos.
* **Desbloqueou:** Exp. 2.2 (substituir $p(N, B)$ por $P(T, v \mid \mathbf{x}, H_{\text{leilão}})$).

---

### Exp. 2.2 (Fase 1 · `M3`) — Preditor Paramétrico $P(T, v \mid \mathbf{x}, H_{\text{leilão}})$ (`HA-P2` e `HA-P2-DAG`)
* **Pergunta:** Um modelo paramétrico mínimo e interpretável (24 coeficientes para $\mathcal{N}(\mu, \sigma^2)$ + $P(v)$ hipergeométrico exato de 0 parâmetros + convolução analítica *Bullseye/Lucky/Unlucky*) supera $p(N, B)$ tanto em calibração como em força de jogo?
* **Setup:** Treino em `20 000` distribuições (`60 000` amostras, `seed=2042`), validação em `5 000` (`15 000` amostras, `seed=2043`), avaliação fora da amostra (`seed=2044`) em 12 duelos `1 vs 2` (`3 600` partidas cada), mesas mistas vs. `B+C` (`4 800` presenças/perfil) e `4 000` partidas de autojogo `3× HA-P2-DAG` por regra.
* **Resultados-chave:**
  * **Validação preditiva:** ajusta em `3,37 s`; reduz BCE em **`+1,72%`** (`0,4282 → 0,4208`) e Brier em **`+2,11%`** (`0,1398 → 0,1369`, chegando a `+3,68%` quando 2 rivais passam); `P(v)` hipergeométrico melhora `NLL(v)` (`1,5002 → 1,4760`) sem qualquer parâmetro treinado.
  * **Coeficientes interpretáveis:** mostra que trocar 3 cartas soma `+6,23 pts` mas aumenta $\sigma$ em `+35,6%`; ases laterais comprimem $\sigma$ em `−25,9%`; passes rivais somam `+1,69 pts` e apostas rivais subtraem até `−1,55 pts`.
  * **Força em jogo (`12/12` duelos ganhos):** `HA-P2-DAG` bate `HA-DAG` (`+1,57 / −0,99 pp` em `maior`, `+1,11 / −1,33 pp` em `todos`) e `HA-P(0.5)` (`+2,07 / −3,10 pp` em `maior`, `+0,79 / −1,15 pp` em `todos`). A ablação `HA-P2` bate `HA-P(0.5)` nos duelos e estabelece novo recorde contra `B+C`: **`41,80%`** (`todos`) e **`41,18%`** (`maior`).
  * **Autojogo `3× HA-P2-DAG` sob `maior`:** contratos a `115` caem para **`0,277%`** (`−90,6%` face à Fase 0) e a distribuição por escalões entra no alvo do KPI #1 (`76,4%` / `20,9%` / `2,7%`).
* **Desbloqueou:** Exp. 2.3 (anatomia de partidas reais para o Artigo v2) e Fase 2 (Exp. 3.1 — PIMC consciente do marcador no jogo da carta).

---

### Exp. 2.3 (Fase 1 · Artigo v2) — Anatomia Real das Partidas e Ecologia de Estilos
* **Pergunta:** Como decorre na prática uma partida em equilíbrio `3× HA-P2-DAG` (ritmo, leilão, peso da última carta, rendimento das cartas e trocas) e por que razão diferentes estilos de jogador funcionam ou colapsam?
* **Setup:** Semente virgem `2045` ([resultados_anatomia.json](../resultados/exp2_3_anatomia/resultados_anatomia.json)): `6 000` partidas de autojogo `3× HA-P2-DAG` em `maior` (`44 244` rondas) + `6 000` emparelhadas em `todos` (`58 630` rondas), mais comparação emparelhada de 7 estilos (`curta`, `HA-A`, `HA-D`, `HA-C`, `HA-B`, `HA-P2-DAG`, `HA-P2`) contra `HA-B + HA-C` (`3 000` partidas/estilo) e contra `2× HA-P2-DAG` (`1 800` partidas/estilo).
* **Resultados-chave:**
  * **Ritmo e reviravoltas (`maior`):** duração média **`7,37` rondas** (mediana `7`, 90% entre `5` e `10`, vs. `9,77` em `todos`); `72,4%` de leilões disputados (`5,6%` com reentrada); quem chega primeiro aos 5 pts vence `71,2%` e aos 8 pts `80,7%`; `19,8%` das partidas têm reviravolta de $\ge 2$ pts (mas só `3,4%` de $\ge 4$ pts).
  * **Peso exato da última carta:** inverte o vencedor das 10 vazas em **`12,26%`** das rondas (`16,12%` em `45–54`), com `6,95%` de salvamentos pela *Lucky Card*, `5,31%` de derrotas pela *Unlucky Card* e `2,18%` de *Bullseye* exato.
  * **Rendimento das cartas e trocas:** ter **Ás + 7 de trunfo** rende `61,5 pts` nas vazas (`+14,4 pts` face a trunfos sem Ás nem 7, `47,1 pts`); passar de `0` a `3` ases laterais sobe $T$ de `48,6 → 64,4 pts` e o cumprimento de `36,4% → 68,0%`; **trocar 3 cartas** (feito em `74,0%` dos contratos) traz `+7,15 pts` líquidos (`9,36` comprados vs. `2,21` descartados) e pelo menos um trunfo, Ás ou Sete em **`76,5%`** das trocas.
  * **Ecologia de estilos:** o agressivo `HA-A` colapsa (`26,4%` vs `B+C`, `21,9%` vs fortes) por oferecer `9,47` pontos/partida aos rivais; os fixos passivos/equilibrados (`HA-D/B/C`) aguentam `30,1%–33,3%` contra `B+C` mas desabam para **`22,7%–26,3%`** contra `2× HA-P2-DAG`; e o próprio `HA-P2` sem DAG cai para **`30,94%`** (`IC 95% [29,72; 32,17]`) contra `2× HA-P2-DAG`.
* **Desbloqueou:** Síntese completa e guias humanos do [Artigo v2](../artigos/artigo_v2/sueca_nuggers_v2.pdf) e transição limpa para a Fase 2 (PIMC).

---

### Exp. 3.1 (Fase 2 · `M4`) — Agente PIMC Consciente do Marcador no Jogo da Carta
* **Pergunta:** Quanto ganho técnico existe no jogo de vazas e trocas ao substituir o `HA` cego ao marcador por um PIMC consciente de $\mathbf{V}^*(s')$? Os contratos altos (`55–85`) falham por culpa das regras ou do `HA`? E como reagem os jogadores fortes ao bónus *Bullseye `+1`* e ao dilema defensivo `4–8–9`?
* **Setup:** Sementes `2050–2055` ([resultados_pimc.json](../resultados/exp3_1_pimc/resultados_pimc.json), [motor/pimc.py](../motor/pimc.py)): calibração `d=3` vs `d=4` (`2050`), 1 260 partidas completas emparelhadas com licitação fixa `HA-P2-DAG` (`2051`), 1 000 contratos estratificados `45–85` × 3 regimes + 750 com bónus *Bullseye `+1`* (`2052`), 300 contratos no dilema `(4, 8, 9)` sob `maior` (`2053`), e recalibração de `P(T, v)` em 2 000 treino / 700 val `3× PIMC` (`2054–2055`).
* **Resultados-chave:**
  * **Salto massivo em partidas completas (`HA-P2-DAG` fixo):** `1 PIMC-Vaza vs 2 HA (maior)` atinge **`44,83%`** `[41,17; 48,67]` (`+11,50 pp`); `1 PIMC vs 2 HA (todos)` atinge **`45,50%`** (`+12,17 pp`, solo `71,4%` vs `56,5%`); `2 PIMC vs 1 HA (maior)` esmagam o `HA` isolado para **`25,33%`** (`37,33%` cada PIMC). A ablação mostrou que quase 100% do ganho vem das vazas + *endgame* exato de 3 vazas (`PIMC-Vaza` superou descartes ruidosos com `K=32`).
  * **Desbloqueio dos escalões altos (`3× PIMC` vs `3× HA`):** cumprimento sobe significativamente em todos os escalões `55–85`: **`55`: `+8,0 pp`** (`49,0% → 57,0%`), **`65`: `+15,5 pp`** (`25,5% → 41,0%`), **`75`: `+8,0 pp`** (`15,0% → 23,0%`), **`85`: `+4,0 pp`** (`6,5% → 10,5%`).
  * **Bónus *Bullseye `+1`* (App v28):** eleva a taxa de *Bullseye* de `1,20%` (`3× HA`) e `1,70%` (`3× PIMC +0`) para **`3,07%`** (`4,67%` em `B=65`), comprovando expressão tática real sem desiquilibrar o jogo.
  * **Coligação emergente no dilema `4–8–9` (`maior`):** `B = PIMC` mais do que duplica os pontos entregues a `A` (`7,81 → 18,50 pts`), eleva o cumprimento de `A` de **`31,7% → 62,3%`** (**`67,3%`** sob `3× PIMC`) e **mais do que duplica a própria equidade de `B`** (`4,47% → 9,50%`).
  * **Recalibração `modelo_tv_pimc.json`:** reduz Brier em **`-8,60%`** (`0,1762 → 0,1610`) e BCE em **`-8,80%`** (`0,5315 → 0,4847`) em `3× PIMC`, revelando que jogadores fortes extraem `+5,36 pts` adicionais das trocas e `+3,49 pts` das honras em trunfo.
* **Desbloqueou:** Fase 3 (`Exp. 3.2` — Auditoria formal das regras da App v28 e otimização científica da Sueca Nuggers v2.0 com especial foco em *Comeback Tension* KPI #5).

---

### Exp. 3.2 (Fase 3) — Otimização Científica do Regulamento (Seleção da Sueca Nuggers v2.0)
* **Pergunta:** Qual a combinação de regras (`R1–R6`) que maximiza em simultâneo equilíbrio posicional, amplitude do leilão, ritmo sem empates, *Skill Gap* e *Comeback Tension* (KPI #5), mantendo a simplicidade jogável à mesa?
* **Setup:** Sementes `2060–2067` ([EXPERIENCIA_REGRAS_V2.md](experiencias/EXPERIENCIA_REGRAS_V2.md)). Funil em 3 etapas: banco multi-modo de 8 000 baralhos (`2060`); Etapa 1 com 26 alavancas isoladas + `app_v29` (`176 800` partidas, `2061`); Etapa 2/2B com 36 combinações (`374 400` partidas, `2063–2064`); Etapa 3 de validação ouro com `1 600` partidas completas em `PIMC-Vaza` nos 5 finalistas (`2065–2067`).
* **Resultados-chave:**
  * **Teorema do Deadlock de Prolongamento (`DEC-13`):** prolongamento simples cria deadlocks (`6–10–10 → 6–50–50`) em `30%–43%` das partidas. Resolvido de forma elegante com **`morte_subita`** (na ronda de desempate, só o defensor com mais pontos nas vazas pontua se o apostador falhar): **`0,0%` deadlocks**, **`0,0%` empates** (`38,8% → 0,0%`) com apenas `+0,2` rondas médias (`P95 = 10–12`).
  * **Auditoria da App v29:** `distribuidor_abre` foi a regra mais justa de todas (`0,52 pp` spread) e `bonus_bullseye = +1` deu ganho limpo; já `min_aposta = 50/55` e `troca_antes` foram rejeitados (esmagam *Comeback* e *Skill Gap*).
  * **Campeões validados com `PIMC-Vaza` completo:**
    * **`ms10_full`** (`App v29 + morte_subita + defesa ceil(r/2) + De Mão +1 + Unlucky teto 5`): **#1 global (`89,1/100`)**, `0,0%` empates, `7,2` rondas (`P95 = 10`), **`12,50%`** *Comeback* em `(3, 8, 8)` (`2,3×` a App!), **`55,0%`** *Skill Gap* do Mestre (`+16,2 pp` acima da App!).
    * **`ms10_menos1`** (alternativa minimalista — só `morte_subita` + defesa `max(1, r-1)`): **`88,2/100`**, `0,0%` empates, `6,8` rondas (`P95 = 10`), **`10,00%`** *Comeback* em `(3, 8, 8)`, **`50,0%`** *Skill Gap*.
  * **Modo Rápido (`meta=5`):** `morte_subita` reduz os empates de **`49,2% → 0,0%`** em `3,6` rondas (`P95 = 6`).
* **Desbloqueou:** Decisão final do autor sobre o congelamento oficial da **Sueca Nuggers v2.0** (`ms10_full` vs. `ms10_menos1`) e arranque da **Fase 4** (MCCFR + Destilação Humana sobre a v2.0).
