# Experiência 3.1 (Fase 2) — Agente PIMC Consciente do Marcador

**Data:** 23 de dezembro de 2026  
**Script:** [experiencias/experiencia_pimc.py](../../experiencias/experiencia_pimc.py) · **Motor:** [motor/pimc.py](../../motor/pimc.py)  
**Resultados:** [resultados/exp3_1_pimc/resultados_pimc.json](../../resultados/exp3_1_pimc/resultados_pimc.json) · **Modelo recalibrado:** [modelos/modelo_tv_pimc.json](../../modelos/modelo_tv_pimc.json)  
**Sementes:** `2050` (ablação de calibração), `2051` (duelos de partidas), `2052` (contratos estratificados), `2053` (dilema `4–8–9`), `2054–2055` (recalibração $P(T, v)$).

---

## 1. Pergunta Científica e Desenho Experimental

A Fase 1 (`Exp. 2.1–2.3`) resolveu o equilíbrio do leilão (`HA-P2-DAG`), mas manteve o jogo da carta fixo no heurístico `HA 1.0`, que é cego ao marcador e trata todos os contratos com o mesmo nível de risco. A **Fase 2 (`M4`)** isola exclusivamente o jogo da carta (`DEC-07`: licitação fixa em `HA-P2-DAG`) para responder a quatro perguntas:

1. **Quanto ganha um jogador consciente do marcador no jogo da carta?** (Bloco A: `1 260` partidas completas emparelhadas, `seed=2051`).
2. **Os contratos altos (`55–85`) falham porque as regras os esmagam ou porque o `HA` joga mal as cartas?** E qual o impacto do bónus **Bullseye `+1`** da Web App? (Bloco B: `1 000` contratos estratificados × 3 regimes + `750` com bónus `+1`, `seed=2052`).
3. **Um agente consciente do marcador descobre espontaneamente a inversão de coligação no dilema defensivo `4–8–9` sob `--desempate maior`?** (Bloco C: `300` contratos emparelhados em `(4, 8, 9)`, `seed=2053`).
4. **Como mudam os 24 coeficientes interpretáveis de $P(T, v)$ quando os três jogadores jogam fortemente (`3× PIMC`)?** (Bloco D: `2 000` treino / `700` validação, `seeds 2054–2055`).

### Arquitetura do `AgentePIMC` (`DEC-01`, `DEC-03`, `DEC-10`)
* **Privacidade estrita:** consome apenas `Vista` (`mao`, `descartes` próprios, `jogadas`, `mesa`, `pontos`, `desempate`, `leilao`, `trocas`) e `VistaTroca`.
* **Equidade exata do DAG $\mathbf{V}^*(s')$:** em vez de maximizar pontos de vaza $T$, otimiza diretamente o vetor de equidade de partida $(\mathbf{u}_{\text{win}}, \mathbf{u}_{\text{bull}}, \mathbf{u}_{\text{lose}})$ de `modelo_dag_*.json`, integrando analiticamente a distribuição exata das cartas restantes no monte (*Bullseye / Lucky / Unlucky*, sem ruído de sorteio da carta do topo).
* **Avaliação híbrida calibrada (`seed=2050`):** nas vazas 1–7 executa rollouts rápidos conscientes de coligação (`K = 24` mundos consistentes com as falhas de naipe); nas **últimas 3 vazas** (`profundidade_exata = 3`, `K = 32` mundos) resolve o subjogo **exatamente** por alpha-beta de 2 coligações (ou Max-N quando há divergência com bónus Bullseye) + tabela de transposição + poda de cartas equivalentes. A ablação `seed=2050` mostrou `d=3` (`48,47%`, `30,3 ms/ronda`) superior e 35% mais rápido do que `d=4` (`46,94%`, `44,0 ms/ronda`), evitando *strategy fusion* na 7.ª vaza.

---

## 2. Bloco A — Força em Partidas Completas Emparelhadas (`seed=2051`)

Mantendo a licitação **idêntica** (`HA-P2-DAG`) para todos os jogadores na mesa (`3` rotações por distribuição; IC 95% bootstrap agrupado por distribuição):

| Duelo (`seed=2051`) | Partidas | Equidade PIMC | IC 95% | $\Delta$ vs. 33,33% | Solo PIMC vs. HA | Defesa Stop PIMC vs. HA | Bullseye PIMC vs. HA |
|---|---:|---:|---|---:|---:|---:|---:|
| **`1 PIMC-Vaza` vs. `2 HA` (`maior`)** | 300 | **44,83%** | `[41,17; 48,67]` | **+11,50 pp** | `56,44%` vs `47,30%` | `52,70%` vs `48,17%` | `2,66%` vs `1,63%` |
| **`1 PIMC` vs. `2 HA` (`todos`)** | 300 | **45,50%** | `[41,67; 49,67]` | **+12,17 pp** | `71,43%` vs `56,49%` | `43,51%` vs `36,28%` | `3,13%` vs `1,86%` |
| **`1 PIMC` vs. `2 HA` (`maior`)** | 360 | **42,22%** | `[37,78; 46,53]` | **+8,89 pp** | `53,35%` vs `48,49%` | `51,51%` vs `49,06%` | `2,66%` vs `1,67%` |
| **`2 PIMC` vs. `1 HA` (`maior`)** | 300 | **37,33%** *(cada)* | `[35,75; 38,92]` | **+4,00 pp** *(HA: `25,33%`)* | `56,19%` vs `50,85%` | `46,49%` vs `43,81%` | `2,62%` vs `1,58%` |

**Descobertas-chave do Bloco A:**
* **Salto massivo de competência (*Skill Gap*, KPI #4):** substituir apenas o jogo de vazas produz o maior ganho desde a `Exp. 1.0` (`+8,9` a `+12,2 pp` em 1 vs. 2; em 2 vs. 1 o jogador `HA` isolado cai para **`25,33%`**). O `PIMC` melhora simultaneamente o **ataque** (`+4,9` a `+14,9 pp` em cumprimento) e a **defesa** (`+2,5` a `+7,2 pp` em paragens), e faz **~60% mais Bullseyes** em jogo natural.
* **Ablação das trocas (`PIMC-Vaza` vs. `PIMC`):** manter os descartes determinísticos do `HA` (`PIMC-Vaza`: **`44,83%`** em `67,5 s`, vitórias isoladas `33,0%` vs. `13,7%` do `HA`) superou rollouts de descarte com `K=32` (`42,22%` em `86,2 s`) sendo 22% mais rápido. Com apenas 32 mundos antes de ver qualquer carta jogada, o ruído Monte Carlo nas trocas penaliza ligeiramente face à heurística determinística de descartes (`DEC-12`).

---

## 3. Bloco B — Contratos Estratificados (`45` a `85`) e Bónus Bullseye `+1` (`seed=2052`)

Em `200` distribuições comuns (atribuídas ao jogador com maior nota da mesa, `pts=(3,3,3)`, `maior`), cada contrato foi jogado nas mesmas cartas por `3× HA`, `PIMC-ataque vs. 2× HA`, `3× PIMC` e (`n=150`) `3× PIMC` com **bónus Bullseye `+1`** (regra App v28):

| Escalão | `3× HA` Sucesso ($T$ médio) | `PIMC-atk` vs. `HA` | `3× PIMC` Sucesso ($T$ médio) | $\Delta$ `3× PIMC − 3× HA` [IC 95%] | Bullseye `3× HA` | Bullseye `3× PIMC (+0)` | Bullseye `3× PIMC (+1)` |
|---:|---:|---:|---:|---|---:|---:|---:|
| **45** | `77,0%` (`54,9`) | `81,0%` (`+4,0 pp`) | **`76,5%`** (`56,6`) | `-0,5 pp` `[-8,5; +6,5]` | `2,50%` | `2,50%` | **`3,33%`** |
| **55** | `49,0%` (`54,9`) | `66,0%` (`+17,0 pp`) | **`57,0%`** (`57,2`) | **`+8,0 pp`** `[+0,5; +16,0]` | `1,50%` | `2,00%` | **`3,33%`** |
| **65** | `25,5%` (`54,9`) | `41,5%` (`+16,0 pp`) | **`41,0%`** (`59,0`) | **`+15,5 pp`** `[+8,0; +23,0]` | `0,00%` | `2,50%` | **`4,67%`** |
| **75** | `15,0%` (`54,9`) | `21,0%` (`+6,0 pp`) | **`23,0%`** (`58,8`) | **`+8,0 pp`** `[+2,0; +14,0]` | `2,00%` | `1,50%` | **`2,67%`** |
| **85** | `6,5%` (`54,9`) | `13,5%` (`+7,0 pp`) | **`10,5%`** (`57,7`) | **`+4,0 pp`** `[+0,5; +8,0]` | `0,00%` | `0,00%` | **`1,33%`** |
| **Média** | `34,6%` (`54,9`) | `44,6%` (`+10,0 pp`) | **`41,6%`** (`57,9`) | **`+7,0 pp`** | `1,20%` | `1,70%` | **`3,07%`** |

**Descobertas-chave do Bloco B:**
1. **Os contratos `55–85` estavam artificialmente esmagados pelo `HA`:** sob `3× HA`, o apostador faz literalmente a mesma média `T = 54,9` quer tenha apostado `45` ou `85`. Com `3× PIMC`, o cumprimento sobe **estatisticamente de forma significativa em todos os escalões de 55 a 85** — com destaque para **`B=65` (`25,5% → 41,0%`, +15,5 pp, +61% relativo)**, **`B=75` (`15,0% → 23,0%`, +53% relativo)** e **`B=85` (`6,5% → 10,5%`, +62% relativo)**! Em `B=45`, defesa forte compensa ataque forte (`-0,5 pp`).
2. **O bónus Bullseye `+1` da Web App cria expressão tática real sem partir o jogo:** a taxa média de Bullseye salta de `1,20%` (`3× HA`) e `1,70%` (`3× PIMC +0`) para **`3,07%`** (`3× PIMC +1`, chegando a **`4,67%`** em `B=65`), comprovando que jogadores fortes caçam deliberadamente $T = B$ nas últimas 3 vazas quando existe incentivo de marcador.

---

## 4. Bloco C — O Dilema Defensivo `4–8–9` sob `--desempate maior` (`seed=2053`)

Em `300` distribuições emparelhadas no marcador `(A=4, B=8, C=9)` com `A` a jogar uma aposta de `55` ($r = 2$: se `A` falha, o marcador vai a `(4, 10, 11)` e `C` vence isoladamente `1,0`, condenando `B` a `0,0`!):

| Regime (`seed=2053`, `n=300`) | `A` Cumpre `55` [IC 95%] | $T$ médio de `A` | Pontos cedidos por `B` | Pontos cedidos por `C` | Equidade $V_A$ | Equidade $V_B$ | Equidade $V_C$ |
|---|---:|---:|---:|---:|---:|---:|---:|
| **`3× HA`** (cego ao marcador) | `31,67%` `[26,7; 36,7]` | `45,35` | `7,81 pts` | `7,72 pts` | `2,20%` | `4,47%` | `93,33%` |
| **`B = PIMC`** (`A, C = HA`) | **`62,33%`** `[57,3; 67,7]` | `59,97` | **`18,50 pts`** | `9,20 pts` | `4,33%` | **`8,80%`** | `86,87%` |
| **`3× PIMC`** (todos conscientes) | **`67,33%`** `[62,3; 72,7]` | `60,06` | **`17,60 pts`** | `10,81 pts` | **`4,67%`** | **`9,50%`** | **`85,82%`** |

**Descoberta-chave do Bloco C:**
* Em `3× HA`, `B` ajuda cegamente `C` a vencer a partida (`B` cede os mesmos `7,8 pts` que `C` e morre com `4,47%` de equidade).
* Assim que `B` passa a otimizar $\mathbf{V}^*(s')$, **`B` inverte espontaneamente de lado**, mais do que duplicando os pontos entregues a `A` (`7,81 → 18,50 pts`), duplicando a sobrevivência de `A` (`31,7% → 62,3%`, e **`67,3%`** sob `3× PIMC`) e **mais do que duplicando a sua própria equidade de vitória (`4,47% → 9,50%`)** enquanto retira `7,5 pp` ao líder `C`!
* **Implicação de *game design*:** sob `--desempate maior`, esta coligação temporária emergente `2 vs. 1` contra o líder atua como **mecanismo natural de *Comeback Tension*** (KPI #5) e riqueza tática para humanos à mesa!

---

## 5. Bloco D — Recalibração de $P(T, v)$ sob Jogo Forte `3× PIMC` (`seeds 2054–2055`)

Treinado em `2 000` amostras (`seed=2054`) e validado fora da amostra em `700` contratos `3× PIMC` (`seed=2055`), o novo modelo [modelos/modelo_tv_pimc.json](../../modelos/modelo_tv_pimc.json) reduz substancialmente o erro face ao modelo antigo treinado em `HA`:

* **Brier Score (`700` val `3× PIMC`):** `0,17615` (`modelo_tv_hap2`) → **`0,16100`** (`modelo_tv_pimc`, **`-8,60%`** de erro!).
* **Binary Cross-Entropy (BCE):** `0,53146` → **`0,48469`** (**`-8,80%`** de erro!).

### O que muda na física das mãos quando todos jogam como `PIMC`?

| Atributo (normalizado) | $\Delta\mu$ em `HA` | $\Delta\mu$ em `3× PIMC` | Deslocamento | Interpretação Real à Mesa |
|---|---:|---:|---:|---|
| **`k_desc_norm`** (trocar 3 cartas) | `+6,23 pts` | **`+11,58 pts`** | **`+5,36 pts`** | Jogadores fortes extraem quase o **dobro** do valor da troca (e cortam a penalização em $\log\sigma$ de `+0,305 → +0,136`)! |
| **`pts_tr_norm`** (honras em trunfo) | `+3,37 pts` | **`+6,85 pts`** | **`+3,49 pts`** | Controlo de Ás/7/Rei de trunfo rende muito mais com gestão de entradas e *endgame* exato. |
| **`k_tr_norm`** (n.º de trunfos) | `-5,73 pts` | **`-2,55 pts`** | **`+3,18 pts`** | A fórmula `avaliar()` subvalorizava menos o comprimento de trunfo sob jogo forte do que sob `HA`. |
| **`n_ases_lat_norm`** (Ases laterais) | `-7,25 pts` | **`-4,28 pts`** | **`+2,97 pts`** | Jogadores fortes encaixam Ases laterais limpos antes de serem cortados. |
| **`n_pass_ini_norm`** (passes rivais) | `+1,69 pts` | **`+4,27 pts`** | **`+2,58 pts`** | Quando os rivais passam, o ataque forte castiga a fraqueza da defesa com muito maior eficiência. |
| **`n_falhas_norm`** (falhas laterais) | `-6,25 pts` | **`-8,20 pts`** | **`-1,95 pts`** | Contra defesas fortes (`PIMC`) que destrunfam cedo, falhas nuas valem menos do que `avaliar()` assume. |

---

## 6. Próximo Passo Desbloqueado

Com a **Fase 2 concluída**, sabemos agora que:
1. O jogo tem uma margem enorme de competência nas vazas (`+11,5 pp` em equidade de partida).
2. Contratos `65–85` ganham `+4` a `+15,5 pp` reais sob `3× PIMC`.
3. O bónus Bullseye `+1` da App v28 duplica a frequência de Bullseyes de forma saudável (`1,7% → 3,1%`), e o dilema `4–8–9` sob `maior` produz coligações emergentes muito ricas.

Isto desbloqueia a **Fase 3 (`Exp. 3.2`)**: auditar formalmente o pacote de regras da App (`V1a`, `V2b`, `V5a`, `V6a/b`) e testar alavancas para o **KPI #5 (*Comeback Tension*)** — nomeadamente `V2a` (defesa amortecida), `V2c` ("De Mão"), `V3a` (teto *Unlucky Card*), `V1b` (prolongamento em empate exato) e `V4a/b` — antes de congelar o **Regulamento Sueca Nuggers v2.0**.
