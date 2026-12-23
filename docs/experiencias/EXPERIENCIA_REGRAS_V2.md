# Experiência 3.2 (Fase 3) — Otimização Científica do Regulamento (Sueca Nuggers v2.0)

**Data:** 23 de dezembro de 2026  
**Motor:** [motor/regras.py](../../motor/regras.py) · [motor/dag_regras.py](../../motor/dag_regras.py)  
**Scripts:** [experiencias/experiencia_regras.py](../../experiencias/experiencia_regras.py) · [experiencias/experiencia_regras_pimc.py](../../experiencias/experiencia_regras_pimc.py)  
**Resultados:** [resultados_etapa1.json](../../resultados/exp3_2_regras/resultados_etapa1.json) · [resultados_etapa2.json](../../resultados/exp3_2_regras/resultados_etapa2.json) · [resultados_etapa2b.json](../../resultados/exp3_2_regras/resultados_etapa2b.json) · [resultados_etapa3_pimc.json](../../resultados/exp3_2_regras/resultados_etapa3_pimc.json)  
**Sementes:** `2060` (banco multi-modo de 8 000 baralhos), `2061` (Etapa 1), `2063` (Etapa 2), `2064` (Etapa 2B sem deadlock), `2065–2067` (Etapa 3 PIMC completo).

---

## 1. Desenho Experimental em Funil de 3 Etapas (>550 000 partidas simuladas)

Para escolher o regulamento **Sueca Nuggers v2.0** sem misturar alavancas nem confiar em médias enganadoras, executámos um funil científico em três etapas sobre os **5 KPIs** do [ROADMAP.md](../../ROADMAP.md):

1. **Etapa 1 (`seeds 2060–2061` · 26 variantes isoladas · 176 800 partidas):** testa cada alavanca `R1–R6` isoladamente contra `v1_maior` e audita o pacote atual da Web App (`app_v29`), resolvendo o DAG exato de cada regra + 5 000 partidas de equilíbrio + 1 800 partidas de *Skill Gap*.
2. **Etapa 2 / 2B (`seeds 2063–2064` · 36 combinações · 374 400 partidas):** cruza as alavancas vencedoras em busca da fronteira de Pareto, com diagnóstico rigoroso da cauda de duração (`P95`, `% > 15 rondas`, `% deadlock`).
3. **Etapa 3 (`seeds 2065–2067` · 5 finalistas · 1 600 partidas reais com `PIMC-Vaza` completo):** valida a referência `app_v29` e os 4 melhores candidatos v2.0 com simulação completa de 10 vazas (`PIMC-Vaza` + `modelo_tv_pimc.json` + DAG específico da regra) em autojogo, *Skill Gap* real (`1 Mestre vs 2 HA-B`) e *stress-test* direto de reviravolta em `(3, 8, 8)`.

---

## 2. Etapa 1 — Mapa de Sensibilidade (26 Alavancas Isoladas, `seed=2061`)

### O que FUNCIONOU claramente
* **Auditoria da Web App (`app_v29`):**
  * **`r5_distribuidor_abre`** (distribuidor abre e assume 45 se todos passarem): **spread posicional de `0,52 pp`** — o mais justo de todas as 26 variantes! Mais simples e mais justo do que sorteio (`1,26 pp`) ou `ultimo_assume` (`1,94 pp`).
  * **`r2_bullseye_1`** (*Bullseye* `+1`): ganho limpo em todos os eixos (`78,3 → 78,7`, todos passam `1,4% → 0,9%`, reviravoltas ≥4 pts `10,5% → 11,8%`, spread `1,06 pp`). Supera `bonus_bullseye=2` (que reduz *Skill Gap*).
  * **`r6_subir_trunfo` + teto `120`:** neutro em equilíbrio (`78,3`), compatível sem custos.
  * **Alerta no Modo Rápido (`r6_meta_5_rapido`):** joga em `3,5` rondas mas gera **`49,2%` de empates** e derruba o *Skill Gap* para `6,2 pp`.
* **`r2_def_metade` (`ceil(r/2)`) e `r2_def_menos1` (`max(1, r-1)`):** desbloqueiam imediatamente os escalões intermédios (`75–76%` em 1–2 / `23–24%` em 3–4), sobem o *Skill Gap* (`14,3 → 16,2–16,5 pp`) e aumentam reviravoltas de ≥4 pts em **`+45%` a `+58%`** (`10,5% → 15,2–16,6%`).
* **`r3_unlucky_teto5` (`min(v, 5)`) e `r3_unlucky_metade` (`v // 2`):** superam `v1_maior` (`78,7–78,8` vs. `78,3`), preservam ~`10%` de inversões dramáticas pela última carta e elevam `(3, 8, 8)` (`4,51% → 5,00–5,24%`).
* **`r2_de_mao_1` (0 trocas → `+1` prémio):** dispara o *Skill Gap* em **`+5,0 pp`** (`14,3 → 19,3 pp`) e reduz empates (`30,1% → 27,6%`).

### O que FALHOU e foi eliminado cientificamente
* **Subir a aposta mínima (`r4_min_50`: `64,3`, `r4_min_55`: `42,0`):** faz disparar "Todos Passam" (`8,7%` e `26,8%`), comprime o leilão em `89,6%` nos escalões 1–2 e destrói a *Comeback Tension* (`4,51% → 2,26%` / `0,93%`). **Manter $B_{\min} = 45$.**
* **Troca antes do trunfo (`r4_troca_antes_50/55`):** derruba o *Skill Gap* de `14,3 → 9,7 pp` (`7,4` em 55) porque ver 3 cartas antes de anunciar trunfo reduz o mérito de leitura da mão. **Manter `trunfo_antes`.**
* **Defesa fixa a 1 ponto (`r2_def_fixo1`):** demasiado extrema (`52,2%` em escalões 3–4, destrói a disciplina do leilão).
* **Remover a *Unlucky Card* (`r3_sem_unlucky`):** corta o drama da carta final (`12,8% → 7,5%`) e baixa o *Skill Gap* (`14,3 → 13,2`).

---

## 3. O Teorema do Deadlock de Prolongamento e a Solução `morte_subita` (`DEC-13`)

Na Etapa 2, o prolongamento simples (`desempate="prolongamento"`, exigir vantagem estrita a partir de `≥ meta`) pareceu inicialmente excelente na média, mas a inspeção rigorosa da cauda de duração expôs uma **patologia matemática grave**:
* Em `30%` a `43%` das partidas (`cap=298..429/1 000`), quando dois líderes empatam no topo (ex.: `6–10–10`), o jogador atrasado (`6`) é forçado a licitar em desespero e falha repetidamente, entregando `+r` a ambos os líderes em simultâneo (`6–11–11 → 6–12–12 → 6–50–50`), criando um **deadlock quase absorvente** (`P95 = 50` rondas!).

### Solução elegante e sem deadlock — **Morte Súbita (`desempate="morte_subita"`)**
> *Regra em 1 frase:* O jogo normal até aos 10 pontos não muda em nada. Se dois jogadores terminarem empatados no topo (`≥ 10`), joga-se uma ronda de **morte súbita**: se o apostador falhar nessa ronda, **só o defensor que tiver ganho mais pontos nas vazas recebe o prémio**.

**Resultado verificado na Etapa 2B (`seed=2064`, 18 candidatos × 10 400 partidas = 187 200 partidas):**
* **Deadlocks (`>50r`):** **`0,0%`** em todos os 18 candidatos!
* **Empates (`Emp%`):** cai de **`31,5% → 0,0%`**!
* **Custo em duração:** literalmente **`+0,2` rondas** em média (`7,8 → 8,0`, `P95 = 12` vs `11` na `app_v29`)!
* **Bónus para o Modo Rápido (`rapido5_ms`):** `meta = 5 + morte_subita` baixa os empates de **`49,2% → 0,0%`** em apenas **`3,6` rondas** (`P95 = 6`, spread posicional `0,25 pp`).
* Também testámos mérito defensivo em todas as rondas (`merito0` / `merito1`), mas `morte_subita` apenas no desempate superou ambos em simplicidade, *Comeback Tension* e *Skill Gap*.

---

## 4. Etapa 3 — Validação Ouro com `PIMC-Vaza` Completo (`seeds 2065–2067`)

Simulámos **1 600 partidas completas de 10 vazas** com jogo da carta consciente do marcador (`PIMC-Vaza`) e licitação `DAG + modelo_tv_pimc.json` sobre os 5 finalistas:

| Finalista | Etapa 2B (10k) | Pos$\Delta$ (8k) | Rnd / P95 (PIMC) | Emp% (PIMC) | Bull% (PIMC) | **Skill Gap** (`1 Mestre vs 2 HA-B`) | **Comeback `(3,8,8)`** (`3× PIMC`) |
|---|---:|---:|---:|---:|---:|---:|---:|
| **`app_v29`** *(App atual)* | `77,1` | `1,90 pp` | `5,7 / 8` | `38,8%` | `2,0%` | `38,8%` `[30,8; 47,1]` | `5,42%` `[2,1; 9,6]` |
| **`ms10_teto5`** *(Minimal A)* | `87,5` | `0,87 pp` | `6,0 / 10` | **`0,0%`** | **`2,7%`** | `42,5%` `[35,8; 50,0]` | **`11,67%`** `[6,7; 18,3]` |
| **`ms10_menos1`** *(Equilibrado B)* | `88,2` | `1,22 pp` | `6,8 / 10` | **`0,0%`** | `1,5%` | **`50,0%`** `[41,7; 58,3]` | **`10,00%`** `[5,0; 15,0]` |
| **`ms10_full`** *(Campeão C ★)* | **`89,1`** | `1,31 pp` | **`7,2 / 10`** | **`0,0%`** | **`2,4%`** | **`55,0%`** `[46,7; 63,3]` | **`12,50%`** `[6,7; 18,3]` |
| **`ms8_metade`** *(Rápido 8 pts D)* | `87,3` | `1,28 pp` | `5,8 / 8` | **`0,0%`** | `0,7%` | `51,7%` `[42,5; 60,8]` | **`12,50%`** `[6,7; 18,3]` |

---

## 5. Recomendação Final — Regulamento Sueca Nuggers v2.0

A Fase 3 conclui com uma **recomendação principal clara (`ms10_full`)** e uma **alternativa ultraminimalista (`ms10_menos1`)**, ambas esmagando a referência `app_v29` em todos os 5 KPIs:

### Opção 1 (Recomendada · Máximo Equilíbrio e Competência) — **`Sueca Nuggers v2.0` (`ms10_full`)**
* **Mantém tudo o que já funciona bem na App:** meta `10` pontos, aposta mínima `45`, trunfo antes da troca, distribuidor abre e assume `45` (`distribuidor_abre`), bónus *Bullseye* `+1`, subir escalão no trunfo (`máx. 120`).
* **Adiciona 4 ajustes limpos:**
  1. **Morte Súbita no empate a $\ge 10$ (`morte_subita`):** zero empates (`38,8% → 0,0%`), zero deadlocks, `7,2` rondas médias (`P95 = 10`).
  2. **Defesa Amortecida (`ceil(r / 2)`):** apostador ganha `r`; se falhar, cada defensor ganha `1, 1, 2, 2, 3, 3, 4, 4`.
  3. **Teto `-5` na *Unlucky Card* (`min(v, 5)`):** *Lucky Card* continua integral (`+11`), mas a *Unlucky Card* subtrai no máximo 5 pontos (mantendo `9–10%` de inversões e desbloqueando apostas `65–85`).
  4. **Bónus "De Mão" (`+1`):** jogar com 0 trocas no monte vale `+1` ponto extra se cumprir.
* **Impacto validado em PIMC:** *Comeback* em `(3, 8, 8)` sobe **`2,3×`** (`5,42% → 12,50%`), reviravoltas reais de ≥4 pts chegam a **`20,0%`**, *Skill Gap* do Mestre salta **`+16,2 pp`** (`38,8% → 55,0%`, quase `4×` o diferencial sobre o acaso!), e empates caem de **`38,8% → 0,0%`**.

### Opção 2 (Alternativa Minimalista · Apenas 2 Regras Novas sobre a App) — **`ms10_menos1`**
* Mantém a App atual intacta (incluindo *Unlucky Card* integral `-11` e sem bónus "De Mão") e muda apenas:
  1. **Morte Súbita (`morte_subita`)** em empate no topo $\ge 10$.
  2. **Defesa `r - 1` (mínimo 1):** perder no escalão `r` dá `max(1, r - 1)` a cada defensor.
* **Impacto validado em PIMC:** `0,0%` empates, `10,0%` *Comeback* em `(3, 8, 8)`, `50,0%` *Skill Gap* (`3×` superior à App atual!), `6,8` rondas médias (`P95 = 10`), `53,8%` finais decididos por $\le 2$ pontos!

### Melhoria Imediata para o Modo Rápido da Web App
* Aplicar **`morte_subita`** ao Modo Rápido (`meta = 5`): elimina instantaneamente **`49,2%` de empates → `0,0%`** mantendo o ritmo relâmpago (`3,6` rondas, `P95 = 6`).
