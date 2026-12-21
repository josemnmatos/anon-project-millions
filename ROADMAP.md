# Sueca Nuggers — Roadmap para Estratégia Ótima e Regulamento v2.0

**Última atualização:** 21 de dezembro de 2026  
**Estado atual:** Fase 1 completa (Exp. 2.1 DAG + Soma Constante e Exp. 2.2 `HA-P2` / `HA-P2-DAG`, `M1 + M2 + M3` concluídos) · Pronto para iniciar Fase 2 (PIMC consciente do marcador)

---

## 1. Diagnóstico e Visão Geral

As experiências exploratórias (1.0 a 1.4) validaram o motor `HA 1.0`, demonstraram o peso decisivo do marcador na licitação (`HA-P`) e confirmaram a eficácia da regra de **desempate por maior pontuação (`--desempate maior`, variante V1a)**. Em simultâneo, expuseram dois limites claros que exigem evolução coordenada antes de fechar a **Sueca Nuggers v2.0**:

1. **Teto estrutural da arquitetura atual de IA:**
   * Na Exp. 1.3, substituir a aproximação de `V(s)` e de passar por 5 milhões de leilões simulados rendeu apenas **+0,007 pp** — sinal de que o estrangulamento já não está na resolução da grelha, mas na política de fundo fixa (`HA-B`/`HA-C`), na recompensa de soma não-constante, na compressão da mão numa nota escalar $N$ sem contexto do leilão e no jogo de vazas fixo e cego ao marcador.
   * Na Exp. 1.4, mesas homogéneas `3× HA-P` produziram **57,8% de empates** sob a regra v1.0 (`todos`), caindo para **17,5%** com `--desempate maior` — confirmando empiricamente como atribuir `1,0` a ambos os vencedores num empate cria utilidade artificial na defesa, e revelando que em **52,4%** das partidas `3× HA-P` surge um *dilema defensivo* (tipo `4–8–9`) onde os interesses dos dois defensores divergem.
2. **Compressão do leilão nas regras v1.0:**
   * Cerca de **96% das propostas** concentram-se nos dois primeiros escalões (`45–64`), deixando a faixa `65–115` praticamente inativa devido à duplicação do risco para a defesa ($r$ vs. $2r$) e à penalização máxima de 11 pontos da *Unlucky Card*.

**Objetivo duplo deste roadmap:**
* **Científico / IA:** Aproximar o Equilíbrio de Nash do jogo através de recompensas de soma constante, indução retroativa exata no DAG do marcador, modelação da distribuição conjunta $(T, v)$ e jogo da carta por PIMC/ISMCTS + MCCFR, destilando no final uma heurística humana de bolso.
* **Game Design (v2.0):** Avaliar isolada e combinadamente 5 alavancas de regras contra **5 KPIs quantitativos**, sem misturar mudanças de IA com mudanças de regulamento.

---

## 2. Linha de Base Já Concluída (Fase 0)

- [x] **HA 1.0 (Base):** Motor determinístico sem dependências externas ([motor/sueca_ha.py](motor/sueca_ha.py)), fronteira de informação privada `Vista` e 96,4% de vitórias contra agentes aleatórios `curta`.
- [x] **Exp. 1.1 — Estilos fixos de licitação (8 800 partidas):** `HA-B` (36,00%) ≈ `HA-C` (35,67%) > `HA-D` (33,50%) ≫ `HA-A` (27,67%) ([docs/CADERNO_EXPERIENCIAS.md](docs/CADERNO_EXPERIENCIAS.md)).
- [x] **Exp. 1.2 — Probabilidade e marcador (27 200 partidas):** `HA-P` atinge 44,50% contra `B+C` (+8,73 pp face a `HA-B`, +4,73 pp face a `HA-P0` sem marcador) ([docs/experiencias/EXPERIENCIA_MARCADOR.md](docs/experiencias/EXPERIENCIA_MARCADOR.md)).
- [x] **Exp. 1.3 — Distribuição dos limiares (grelha de 1 000 estados + 100 000 partidas):** Limiar mediano de 42% na menor aposta legal; teto de +0,007 pp face ao `HA-P` ([docs/experiencias/EXPERIENCIA_LIMIARES.md](docs/experiencias/EXPERIENCIA_LIMIARES.md)).
- [x] **Exp. 1.4 — Variante V1a `--desempate maior` (semente 2038):** Implementada de forma parametrizada no motor e modelos; reduz empates em 54%–70%, preserva a equidade na métrica de soma constante (`ponderada_pct`) e quantifica a frequência do dilema defensivo `4–8–9` ([docs/experiencias/EXPERIENCIA_DESEMPATE.md](docs/experiencias/EXPERIENCIA_DESEMPATE.md)).
- [x] **Exp. 1.5 — Linha de base em autojogo `3× HA-P` (semente 2039, 100 000 partidas emparelhadas):** Estabeleceu distribuições, limiares (~8,9M decisões), calibração empírica de `V(s)` e os KPIs iniciais sob `todos` e `maior` ([docs/experiencias/EXPERIENCIA_FASE0_HAP.md](docs/experiencias/EXPERIENCIA_FASE0_HAP.md)). Principais alertas detetados para a Fase 1:
  - **Guerra de licitação até `115` sob `maior`:** `2,95%` das rondas (13 366 contratos, `0,02%` sucesso) terminam em `115` por espiral suicida entre dois jogadores atrasados sem modelação da resposta rival (`lances_desespero = 26,1%`).
  - **Descalibração maciça de `V_modelo(s)` em autojogo:** MAE de `16,26 pp` (`todos`) e `6,81 pp` (`maior`, com erros >30 pp em `8–4–9` e `9–8–8`).
  - **KPI #5 (*Comeback Tension*) em alerta vermelho:** em `(3,8,8)`, a equidade ponderada é apenas `3,69%` (`todos`) e `2,83%` (`maior`), muito abaixo da meta de `8%–12%`.
  - **KPI #1 (Amplitude):** `88,66%` (`todos`) / `86,24%` (`maior`) em `45–64`; contratos reais em `65–84` abaixo de `10,2%`. **KPI #2 (Posicional)** e **KPI #3 (Todos Passam ~0,8%)** já cumpridos.

---

## 3. Eixo I — Quatro Correções Metodológicas no Simulador e na IA

| ID | Estrangulamento Atual | Correção Estrutural | Impacto no Código | Estado |
|---|---|---|---|---|
| **M1** | **Soma variável nos empates:** vitória partilhada dá `1,0` a cada defensor ($\sum u_i = 2$), incentivando jogo passivo perto do fim. | **Soma constante ($\sum u_i = 1$):** vitória isolada `(1, 0, 0)`; empate exato a dois `(0, 0.5, 0.5)` (combinado com `V1a`, empates com totais distintos já dão `(0, 0, 1)`). | `soma_constante=True` propagado a [motor/licitacao_prob.py](motor/licitacao_prob.py), [motor/dag_equilibrio.py](motor/dag_equilibrio.py) e CLI `--soma-constante` em [motor/sueca_ha.py](motor/sueca_ha.py). | `[x]` Concluído |
| **M2** | **Transições estimadas contra `HA-B`/`HA-C`:** `V(s)` reflete exploração de adversários fixos e exige dezenas de milhares de partidas completas. | **Indução Retroativa Exata no DAG ($S = 27 \to 0$):** como $r \ge 1$, a soma $S = s_0+s_1+s_2$ cresce estritamente em todas as rondas ($\Delta S \in \{+r, +2r\}$). Resolver de `(9,9,9)` até `(0,0,0)` com **3 agentes idênticos em autojogo** + guarda analítica anti-MAD. | Implementado em [motor/dag_equilibrio.py](motor/dag_equilibrio.py) e validado na Exp. 2.1 (`MAE` reduzido `8,7×–19,3×`, `10/10` duelos ganhos vs. `HA-P`). | `[x]` Concluído |
| **M3** | **Regressão logística $p(N, B)$:** resume a mão a um escalar $N$, ignora informação das apostas rivais e alisa a não-linearidade de *Bullseye / Lucky / Unlucky*. | **Preditor conjunto paramétrico $P(T, v \mid \mathbf{x}, H_{\text{leilão}})$:** 12 atributos interpretáveis (mão + leilão público) → Gaussiana discreta heterocedástica $\mathcal{N}(\mu, \sigma^2)$ (24 coeficientes) + prior hipergeométrico exato $P(v)$ (0 parâmetros) + convolução analítica exata *Bullseye/Lucky/Unlucky*. | Implementado em biblioteca padrão em [motor/modelo_tv.py](motor/modelo_tv.py) (`HA-P2` e `HA-P2-DAG`); `12/12` duelos ganhos e novo recorde contra `B+C` (`41,80%` / `41,18%`). | `[x]` Concluído |
| **M4** | **Jogo de vazas e trocas fixos (`HA`):** não adapta o risco da linha de jogo ao nível de $B$ (45 vs. 80), não conta cartas para o monte final com precisão e coopera cegamente na defesa mesmo em dilema `4–8–9`. | **PIMC / ISMCTS consciente do marcador:** amostrar $K \in [20, 40]$ mundos compatíveis com falhas de naipe e inferência do leilão; otimizar diretamente a equidade $\mathbf{V}(s_{\text{final}})$ do DAG na troca e nas vazas (ou troca + últimas 5 vazas para velocidade). | Estender `Vista` em [motor/sueca_ha.py](motor/sueca_ha.py) com `pontos` e `desempate` (respeitando privacidade estrita) + novo agente `motor/pimc.py`. | `[ ]` Pendente |

---

## 4. Eixo II — Cinco Alavancas de Regras Candidatas para a v2.0

| Eixo de Regra | Problema Diagnosticado na v1.0 | Variantes a Testar (parametrizadas) | Estado |
|---|---|---|---|
| **R1. Fim de Partida e Empates** | Empate integral a qualquer dupla $\ge 10$ inflaciona jogo passivo nos `8–9` pontos. | **V1a (`--desempate maior`):** Vence quem tiver maior pontuação total ao atingir $\ge 10$; empate (`0.5` cada) só em igualdade exata de pontos.<br>**V1b (Margem estrita / Prolongamento):** Exigir vantagem estrita no topo; em igualdade $\ge 10$, jogar ronda(s) extra. | `V1a` `[x]` Implementada<br>`V1b` `[ ]` Pendente |
| **R2. Risco / Prémio nos Escalões Altos** | Perder no escalão $r$ entrega $r + r = 2r$ pontos aos adversários, travando subidas acima de 64. | **V2a (Defesa Amortecida):** Apostador ganha $r$; se perder, cada defensor recebe $\lceil r/2 \rceil$ ou $\max(1, r-1)$.<br>**V2b (Bónus *Bullseye*):** Cumprir com $T = B$ exato paga $r + 1$.<br>**V2c ( Jogo "De Mão"):** Prescindir de trocas (0 cartas) sobe o prémio em $+1$ sem subir $B$. | `[ ]` Pendente |
| **R3. Penalização da *Unlucky Card* ($T > B$)** | Estar imune ao Ás ($-11$) numa aposta de 85 exige fazer 96/120 pontos (80% do baralho). | **V3a (Teto / Amortecimento):** Subtrair no máximo $\min(v, 5)$ ou $\lfloor v/2 \rfloor$ quando $T > B$ (*Lucky Card* intacta).<br>**V3b (Condicional ao Naipe):** Só subtrai se não for trunfo (ou só se for trunfo).<br>**V3c (Ablação):** Sem *Unlucky Card* (controlo experimental). | `[ ]` Pendente |
| **R4. Ordem Trunfo/Troca e Aposta Mínima** | Anunciar trunfo antes da troca aumenta variância; $B_{\min}=45$ é demasiado acessível. | **V4a (Troca antes do Trunfo):** Comprar 3 do topo, descartar 3 e só depois anunciar trunfo, combinando com $B_{\min} \in \{50, 55\}$.<br>**V4b (Subida simples):** Manter ordem atual com $B_{\min} = 50$. | `[ ]` Pendente |
| **R5. Regra de "Todos Passam"** | Sorteio arbitrário de 45 pode decidir partidas em `9–9–9` sem decisão humana. | **V5a (Obrigação Posicional):** Se os dois primeiros passarem, o 3.º jogador assume obrigatoriamente 45 (ou 40 a valer $r=1$).<br>**V5b (Ronda Nula com Acumulação):** Nova distribuição com $+1$ ponto extra acumulado para a ronda seguinte *(com limite de acumulações para preservar o DAG finito)*. | `[ ]` Pendente |

---

## 5. Critérios Quantitativos de Qualidade de Jogo (KPIs para a v2.0)

Qualquer variante candidata na Fase 3 será avaliada face à v1.0 segundo cinco metas objetivas:

1. **Amplitude do leilão:** Baixar a concentração nos escalões 1–2 (`45–64`) de ~96% para **70%–80%**, obtendo **15%–25%** de contratos intermédios (`65–84`) e **2%–5%** de contratos altos (`85+`).
2. **Equilíbrio posicional:** Em `(0, 0, 0)`, equidade de vitória dos lugares 1, 2 e 3 contida em **32,5%–34,2%** ($\sum = 100\%$).
3. **Jogo ativo:** Frequência de rondas "Todos Passam" **< 10%–12%**.
4. **Prémio à competência (*Skill Gap*):** Maximizar o diferencial de equidade `Agente Forte > Agente Médio > Agente Fraco`, garantindo que a carta do topo não dilui o mérito técnico.
5. **Potencial de reviravolta (*Comeback Tension*):** Em desvantagens severas como `(3, 8, 8)`, o jogador atrasado conservar **$\ge 8\%–12\%$** de equidade de vitória (evitando partidas mortas a meio).

---

## 6. Plano de Execução por Fases (Controlo de Progresso)

### Arranque Imediato — 3 Passos Práticos de Maior Retorno
- [x] **Passo A:** Atualizar a recompensa terminal em [motor/licitacao_prob.py](motor/licitacao_prob.py) e nas métricas padrão para **soma constante** (`0.5` em empates exatos), comparando lado a lado `todos` vs. `maior` (`V1a`).
- [x] **Passo B:** Construir o *solver* de **Indução Retroativa no DAG ($S = 27 \to 0$)** com 3 agentes probabilísticos idênticos em autojogo e banco fixo de distribuições com pares $(T, v)$ pré-guardados ([banco_tv_2040.json.gz](resultados/exp2_1_dag/banco_tv_2040.json.gz)).
- [ ] **Passo C:** Correr sobre esse banco de $(T, v)$ uma primeira varridela rápida de regras (`V1a` + `V2a` defesa amortecida + `V3a` teto na *Unlucky Card* + `V4b` $B_{\min}=50$) para verificar o desbloqueio dos escalões `65–115` *(reutilizável diretamente na Fase 3)*.

---

### Fase 1 — Novo Motor de Equilíbrio de Leilão (Regras base + `V1a`) — **CONCLUÍDA**
*Objetivo: Eliminar o viés da política de referência `HA-B`/`HA-C`, a soma variável e a nota escalar $N$.*

- [x] **Exp. 2.1 — Soma Constante + Indução Retroativa no DAG** ([EXPERIENCIA_DAG.md](docs/experiencias/EXPERIENCIA_DAG.md))
  - [x] Gerado banco fixo reutilizável de 10 000 distribuições completas com desfechos `(T, v)` (`seed=2040`).
  - [x] Implementada resolução exata $S = 27 \to 0$ em 220 estados canónicos com 3 agentes simétricos + guarda analítica anti-MAD ([motor/dag_equilibrio.py](motor/dag_equilibrio.py)).
  - [x] Validada redução de `MAE` em `8,7×` (`maior`, `0,78 pp`) e `19,3×` (`todos`, `0,84 pp`), eliminação total da guerra de `115` em `8–8–9` (`96,5% → 0,0%`) e `10/10` vitórias em duelos diretos contra `HA-P` (`seed=2041`).
- [x] **Exp. 2.2 — Preditor Paramétrico $P(T, v \mid \mathbf{x}, H_{\text{leilão}})$ (`HA-P2` e `HA-P2-DAG`)** ([EXPERIENCIA_TV_HAP2.md](docs/experiencias/EXPERIENCIA_TV_HAP2.md))
  - [x] Extraídos 12 atributos interpretáveis (mão própria + histórico público) respeitando `DEC-01` ([motor/modelo_tv.py](motor/modelo_tv.py)).
  - [x] Ajustado modelo heterocedástico $\mathcal{N}(\mu, \sigma^2)$ (24 coeficientes) + $P(v)$ hipergeométrico exato (0 parâmetros) + convolução analítica (`seed=2042/2043`, Brier `+2,11%`, BCE `+1,72%`).
  - [x] Avaliados `HA-P2-DAG` e `HA-P2` fora da amostra (`seed=2044`): **12/12** duelos diretos ganhos (`+2,07 / −3,10 pp` vs. `HA-P(0.5)` e `+1,57 / −0,99 pp` vs. `HA-DAG` sob `maior`), novo recorde contra `B+C` (`41,80%` / `41,18%`) e redução da guerra de `115` para `0,277%`.

### Fase 2 — Elevação do Teto Técnico no Jogo da Carta
*Objetivo: Separar limitações reais das regras de limitações táticas das heurísticas `HA` nas trocas e vazas.*

- [ ] **Exp. 3.1 — Agente PIMC / ISMCTS Consciente do Marcador**
  - [ ] Passar o marcador público `pontos` (e regra de `desempate`) à `Vista` sem violar a privacidade de cartas ocultas.
  - [ ] Implementar PIMC ($K \approx 30$ mundos compatíveis com falhas de naipe e leilão) otimizando $\mathbf{V}(s_{\text{final}})$ do DAG na escolha de trunfo, descartes e vazas críticas.
  - [ ] Simular 20 000 contratos estratificados por escalão (`45`, `55`, `65`, `75`, `85+`) e medir:
    - Subida da taxa de cumprimento nos escalões `55–85+`.
    - Frequência de *Bullseye* deliberado no ataque e de defesa anti-*Bullseye*.
    - Comportamento tático espontâneo no dilema defensivo `4–8–9` sob `--desempate maior`.
  - [ ] Re-calibrar o preditor $P(T, v)$ com os dados gerados pelo jogador PIMC.

### Fase 3 — Otimização Científica das Regras (Seleção da Sueca Nuggers v2.0)
*Objetivo: Testar sistematicamente os eixos R1–R5 e congelar o regulamento v2.0.*

- [ ] **Exp. 3.2 — Grelha de Variantes de Regras contra os 5 KPIs**
  - [ ] Avaliar rapidamente no DAG (reutilizando $(T, v)$ sempre que a mecânica de vazas/trocas não muda): `R1` (`V1a`, `V1b`), `R2` (`V2a`, `V2b`, `V2c`), `R3` (`V3a`, `V3b`, `V3c`), `R4` (`V4b`) e `R5` (`V5a`, `V5b`).
  - [ ] Simular especificamente `V4a` (troca antes do trunfo), que altera a geração de $(T, v)$.
  - [ ] Validar o **Top 3 de combinações de regras** com simulação PIMC completa em semente virgem e pontuar os 5 KPIs.
  - [ ] Aprovar e congelar o documento oficial **Regulamento Sueca Nuggers v2.0**.

### Fase 4 — Equilíbrio Final (MCCFR) e Destilação para Humanos
*Objetivo: Medir quão perto estamos do Equilíbrio de Nash na v2.0 e traduzir a política ótima num guia de bolso.*

- [ ] **Exp. 4.1a — Equilíbrio de Leilão por MCCFR**
  - [ ] Resolver o leilão completo com reentradas (*slow-play* e apostas de bloqueio) via *Monte Carlo CFR*.
  - [ ] Medir a explorabilidade (*NashConv*) da estratégia obtida.
- [ ] **Exp. 4.1b — Destilação em Heurística Humana de Bolso**
  - [ ] Ajustar regressão esparsa (LASSO) / árvore rasa às decisões do agente MCCFR para obter:
    1. Uma fórmula simples de avaliação de mão ($N_{\text{humano}}$).
    2. Uma tabela `3 × 3` de ajuste pelo marcador (Início / Meio / Fim × Vantagem / Empate / Desvantagem).
  - [ ] Validar a heurística destilada no simulador (meta: reter **85%–90%** do ganho do agente ótimo face ao `HA-B`).

### Fase 5 — Validação Empírica com Jogadores Humanos
*Objetivo: Confirmar fluidez, duração real e impacto psicológico das regras v2.0 à mesa.*

- [ ] **Exp. 5.1 — Plataforma Web e Ensaio com Pessoas**
  - [ ] Construir interface web leve ligada ao motor Python (1 humano + 2 bots ou 3 humanos) com registo JSONL de decisões.
  - [ ] Medir duração real até aos 10 pontos (alvo: **15–25 min**; testar meta aos 8 pontos se exceder 35 min).
  - [ ] Analisar desvios humanos face aos limiares ótimos do MCCFR e perceção subjetiva da *Lucky / Unlucky Card* e do desempate `V1a`.

---

## 7. Invariantes Metodológicos e Registo de Sementes

### Regras de Higiene Experimental
1. **Privacidade estrita:** Nenhum agente pode ler mãos alheias, descartes de terceiros, cartas do monte ou sementes do gerador.
2. **Isolamento de fatores:** Nunca alterar simultaneamente a força do agente de jogo e uma regra do jogo na mesma comparação sem o respetivo controlo fatorial.
3. **Emparelhamento e criação exclusiva:** Usar distribuições comuns por índice/lugar com rotações completas (6 permutações em mesas heterogéneas), bootstrap por índice de distribuição e escrita exclusiva (`open(..., "x")`) nos ficheiros de resultados.

### Registo de Sementes (Prevenção de Reutilização)

| Semente(s) | Utilização | Estado |
|---|---|---|
| `42`, `58558` | Exemplos unitários e partida ilustrativa do regulamento v1.0 | Usadas |
| `303` | Verificação técnica de protocolo (pré-Exp. 1.1) | Usada |
| `2027` | Referência base `HA 1.0` (`iguais.json`, `controlo.json`, `mistos.json`, `dupla.json`) | Usada |
| `2028` | Exp. 1.1 — Quatro perfis heurísticos (`resultados_licitacao.json`) | Usada |
| `2029`–`2033` | Exp. 1.2 — Treino (`2029`), validação (`2030`), avaliação (`2031`), contrafactual (`2032`) e demo (`2033`) | Usadas |
| `2034`–`2037` | Exp. 1.3 — Grelha (`2034`), passe (`2035`), 50k naturais (`2036`) e comparação 15k (`2037`) | Usadas |
| `2038` | Exp. 1.4 — Comparação parametrizada `--desempate todos` vs. `maior` (`resultados_desempate.json`) | Usada |
| `2039` | Exp. 1.5 (Fase 0) — Base em autojogo `3× HA-P` (`100 000` partidas emparelhadas, `resultados_base_hap.json`) | Usada |
| `2040`–`2041` | Exp. 2.1 (Fase 1) — Banco `(T, v)` de 10 000 distribuições (`2040`) e avaliação fora da amostra `HA-DAG` (`2041`) | Usadas |
| `2042`–`2044` | Exp. 2.2 (Fase 1) — Treino (`2042`), validação (`2043`) e avaliação fora da amostra `HA-P2` / `HA-P2-DAG` (`2044`) | Usadas |
| `2045` | Exp. 2.3 (Fase 1 / Artigo v2) — Anatomia de partidas em equilíbrio e comparação de 7 estilos (`resultados_anatomia.json`) | Usada |
| `2046`–`2049` | *Reservadas* — Margem livre da Fase 1 | Livre |
| `2050`–`2059` | *Reservadas* — Fase 2 (Exp. 3.1 PIMC / ISMCTS) | Livre |
| `2060`–`2069` | *Reservadas* — Fase 3 (Exp. 3.2 Otimização de Regras v2.0) | Livre |
| `2070`–`2079` | *Reservadas* — Fase 4 (Exp. 4.1 MCCFR e Destilação Humana) | Livre |
| `2080`–`2089` | *Reservadas* — Fase 5 (Exp. 5.1 Ensaios e Benchmarks Humanos) | Livre |
