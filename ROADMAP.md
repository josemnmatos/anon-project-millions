# Sueca Nuggers — Roadmap de Investigação e Evolução do Jogo (v2.0)

**Última atualização:** 23 de dezembro de 2026  
**Arquitetura do projeto:** Duas vias em paralelo — **Via A (Investigação & Motor Python)** e **Via B (Web App v28 ao vivo)**, onde os resultados da investigação informam as escolhas de regras, bots e *coaching* da app (`DEC-11`).  
**Estado atual:** Fase 3 concluída (`Exp. 3.2` — >550 000 partidas + validação ouro `PIMC-Vaza` nos 5 finalistas; recomendações v2.0 prontas para congelamento: `ms10_full` ou minimalista `ms10_menos1`) · Pronto para congelar v2.0 e avançar para a **Fase 4 (MCCFR + Destilação Humana)**.

---

## 1. Modelo de Trabalho em Duas Vias (Investigação ∥ Web App)

O projeto evoluiu de um pipeline linear ("primeiro resolver tudo em Python, só no fim construir uma interface web") para uma **arquitetura de duas vias paralelas com ciclo de realimentação explícito**:

```text
  VIA A · Investigação — Simulação, Otimização e Teoria do Jogo (motor/, experiencias/, modelos/, artigos/)
     │  • Simulação em grande escala e teoria dos jogos (equilíbrios, DAG, PIMC, MCCFR)
     │  • Otimização científica das regras (KPIs 1–5) e criação de agentes mais fortes
     │  • Exploração criativa: novos algoritmos, análise de estratégia e destilação humana
     │
     ▼  Entrega à App: modelos calibrados (motor/exportar_web.py -> models-data.js),
        recomendações de regras v2.0, novas ideias de IA/coaching (review.js, puzzles.js)
     ▲  Sinal da App: ideias nascidas em mesa real, logs JSONL humanos (exportJSONL),
        duração real e impacto psicológico das mecânicas
     │
  VIA B · Web App Jogável (sueca-nuggers-web/, v28 ao vivo em produção)
        • Multiplayer MQTT/WSS, contas Supabase, PWA offline, treino vs. bots
        • Revisão pós-jogo (review.js), puzzles, conquistas, modo rápido e Arcade
```

**Princípio central (`DEC-11`):**
* A **Via A (Investigação)** é impulsionada pela **simulação, otimização e teoria do jogo** — aprofundar a matemática da Sueca Nuggers, otimizar regras e agentes, e explorar ideias novas com rigor (`DEC-01`–`DEC-03`).
* A **Via B (Web App)** evolui em paralelo em UX, modos sociais e experiências jogáveis (ex.: *Arcade*, *Modo Rápido*), incorporando as melhores descobertas, regras v2.0 e modelos vindos da investigação.

---

## 2. Reavaliação do Roadmap (Dezembro 2026)

A conclusão da Fase 1 (`Exp. 2.1–2.3`) e a chegada rápida da Web App à **v28** alteraram três premissas do plano original:

1. **KPI #1 (Amplitude do leilão) já foi atingido pela IA sem mexer nas regras:**
   * No plano inicial, 96% das apostas estavam comprimidas em `45–64`. Com `HA-P2-DAG` + `--desempate maior` em autojogo (`Exp. 2.2`), a distribuição passou para **`76,4%` (`45–64`) / `20,9%` (`65–84`) / `2,7%` (`85+`)**, já dentro das metas originais (`70–80% / 15–25% / 2–5%`).
   * **O que continua por resolver:** o **KPI #5 (*Comeback Tension*)** permanece crítico (`2,99%` em `3–8–8` sob `maior`, e apenas `3,35%` de reviravoltas a partir de ≥ 4 pontos de atraso na `Exp. 2.3`, longe da meta `8%–12%`), e os contratos `75–84` ainda têm sucesso baixo (`22,65%`) — falta medir quanto disso é defeito das regras vs. limite do jogo de vazas `HA`.
2. **A Web App v28 já está a testar em campo um pacote de regras candidato ("Regras App v28"):**
   * A app introduziu organicamente três alterações face ao regulamento v1.0 do motor Python: **bónus `+1` no *Bullseye* (`V2b`)**, **distribuidor abre o leilão e assume `45` se todos passarem (`V5a` variante)** e **subir de escalão ao declarar trunfo + teto `120` (`R6`)**, além do modo rápido (`meta = 5`).
   * **Implicação dupla:** (a) estes candidatos entram diretamente na grelha científica da Fase 3 para auditar impacto em equilíbrio posicional, *Comeback Tension* e *Skill Gap*; (b) os bots da app (`models-data.js`) ainda usam tabelas treinadas sem `V2b` nem `V5a`, pelo que reexportar modelos alinhados com a regra escolhida é prioridade assim que a Fase 3 feche.
3. **A Fase 5 deixou de ser "construir uma web app no fim":**
   * A interface jogável e o exportador `exportJSONL()` já existem. A Fase 5 passa a ser um **eixo contínuo de telemetria humana e integração na app** (análise de registos humanos, calibração da meta de pontos, exportação de modelos via `motor/exportar_web.py` e alimentação de `review.js` / `puzzles.js`).

### Matriz de Paridade de Regras (Motor Python vs. Web App v28)

| Regra | Motor Python (`motor/sueca_ha.py`) | Web App v28 (`app/js/engine.js`) | Estado na Investigação |
|---|---|---|---|
| **Desempate `maior` (`V1a`)** | Parametrizado (`--desempate {todos,maior}`) | Predefinido (`maior`, configurável) | Validado (`Exp. 1.4–2.3`) |
| **Soma constante (`0,5`)** | Ativo no DAG e `--soma-constante` | Aplicado na avaliação (`review.js`) | Concluído (`M1`) |
| **Bónus *Bullseye* `+1` (`V2b`)** | Não ativo na base v1.0 (`+0`) | Ativo (`BONUS_BULLSEYE = 1`) | A avaliar na Fase 2/3 |
| **Abertura e "Todos Passam" (`V5a`)** | Abertura e 45 forçados por sorteio | Distribuidor abre e assume `45` | A auditar na Fase 3 (risco posicional) |
| **Subir no trunfo / teto `120` (`R6`)** | Teto `115`; sem subida no trunfo | Subida de escalão no trunfo; teto `120` | A auditar na Fase 3 |
| **Meta da partida** | `10` pontos | `10` pontos (Modo Rápido: `5`) | `10` vs `8` vs `5` em Fase 3/5 |
| **Modificadores Arcade** | Fora do núcleo competitivo | 7 modificadores opcionais | Exclusivos do modo casual da app |

---

## 3. Linha de Base e Fase 1 Já Concluídas

- [x] **HA 1.0 (Base):** Motor determinístico sem dependências ([motor/sueca_ha.py](motor/sueca_ha.py)), fronteira de informação privada `Vista` (`DEC-01`) e 96,4% de vitórias contra aleatórios `curta`.
- [x] **Exp. 1.1–1.3 (Exploração de Leilão):** `HA-B` ≈ `HA-C` > `HA-D` ≫ `HA-A`; `HA-P` vence `+8,73 pp` vs. `HA-B` (`+4,73 pp` efeito puro do marcador); resultado nulo da Exp. 1.3 (`+0,0067 pp`) diagnosticou o teto estrutural.
- [x] **Exp. 1.4 (`V1a`) e Exp. 1.5 (Fase 0, 100 000 partidas `3× HA-P`):** `--desempate maior` corta empates em `54%–75%`, mas expôs a guerra suicida até `115` (`2,95%` das rondas), a descalibração de `V(s)` (`MAE 6,81–16,26 pp`) e o défice de *Comeback Tension*.
- [x] **Exp. 2.1 (Fase 1 · `M1 + M2`):** Soma constante + Indução Retroativa no DAG (`S = 27 → 0`) + guarda analítica anti-MAD ([motor/dag_equilibrio.py](motor/dag_equilibrio.py)). Reduziu `MAE` em `8,7×–19,3×`, zerou a guerra `115` em `8–8–9` (`96,5% → 0,0%`) e venceu `10/10` duelos vs. `HA-P`.
- [x] **Exp. 2.2 (Fase 1 · `M3`):** Preditor paramétrico interpretável de 24 coeficientes + $P(v)$ hipergeométrico exato + convolução analítica ([motor/modelo_tv.py](motor/modelo_tv.py), `DEC-10`). Venceu `12/12` duelos fora da amostra, atingiu o alvo do KPI #1 (`76,4% / 20,9% / 2,7%`) e derrubou `115` para `0,277%`.
- [x] **Exp. 2.3 (Anatomia & Artigo v2, `seed=2045`):** Radiografia de `6 000` partidas/regra em equilíbrio (`7,37` rondas médias, `12,26%` de inversões pela carta do monte, `2,18%` *Bullseye*, `5,55%` reentradas, `3,35%` reviravoltas de ≥ 4 pts) + torneio de 7 estilos ([artigos/artigo_v2/](artigos/artigo_v2/)).

---

## 4. Eixo I — Evolução Metodológica do Simulador e da IA

| ID | Estrangulamento | Solução Elegante (`DEC-03`, `DEC-10`) | Impacto no Código | Estado |
|---|---|---|---|---|
| **M1** | Soma variável nos empates | Soma constante ($\sum u_i = 1$; `0,5` em empate exato). | `licitacao_prob.py`, `dag_equilibrio.py`, `sueca_ha.py` | `[x]` Concluído |
| **M2** | Transições contra `HA-B`/`HA-C` | Indução retroativa no DAG (`S = 27 → 0`) + anti-MAD. | [motor/dag_equilibrio.py](motor/dag_equilibrio.py) | `[x]` Concluído |
| **M3** | Regressão logística escalar $p(N, B)$ | $\mathcal{N}(\mu, \sigma^2)$ (24 coef.) + $P(v)$ hipergeométrico + convolução exata. | [motor/modelo_tv.py](motor/modelo_tv.py) | `[x]` Concluído |
| **M4** | Jogo de vazas e trocas cego ao marcador (`HA`) | **PIMC lean em stdlib:** amostragem de $K=24/32$ mundos consistentes + *endgame* exato das últimas 3 vazas otimizando diretamente $\mathbf{V}^*(s')$ do DAG. | [motor/pimc.py](motor/pimc.py) + hooks em [motor/sueca_ha.py](motor/sueca_ha.py) (`Exp. 3.1`: `+11,5 pp` em `maior`, `+15,5 pp` em `B=65`, coligação `4–8–9`). | `[x]` Concluído |

---

## 5. Eixo II — Alavancas de Regras Candidatas para a v2.0

| Eixo | Diagnóstico Atual | Variantes a Testar (parametrizadas) | Estado |
|---|---|---|---|
| **R1. Fim de Partida e Empates** | `V1a` (`maior`) já elimina empates assimétricos, mas ainda restam `32,6%` de empates exatos (ex.: `6–10–10`). | **V1a (`maior`):** já na base comparativa.<br>**V1b (Margem estrita / Prolongamento):** em igualdade exata no topo ≥ 10, jogar ronda(s) extra. | `V1a` `[x]`<br>`V1b` `[ ]` |
| **R2. Risco / Prémio & *Comeback*** | Perder entrega $2r$ aos rivais e quem fica atrás por 4+ pts só recupera em `3,35%` das partidas. | **V2a (Defesa Amortecida):** defesa recebe $\lceil r/2 \rceil$ ou $\max(1, r-1)$.<br>**V2b (Bónus *Bullseye* `+1`):** *já ativo na App v28* — medir efeito com PIMC.<br>**V2c ("De Mão"):** 0 trocas soma `+1` ao prémio sem subir $B$. | `V2b` na app (não validado)<br>Todos `[ ]` em Python |
| **R3. *Unlucky Card* ($T > B$)** | Imunidade ao Ás (`-11`) trava contratos `75–85+`. | **V3a (Teto):** $\min(v, 5)$ ou $\lfloor v/2 \rfloor$ quando $T > B$ (*Lucky* intacta).<br>**V3b (Condicional ao trunfo):** só subtrai se não for trunfo.<br>**V3c (Ablação):** sem *Unlucky Card* (controlo). | `[ ]` |
| **R4. Trunfo/Troca e Mínimo** | Avaliar se subir o piso ou trocar antes do trunfo melhora *Skill Gap* e tensão. | **V4a (Troca antes do trunfo):** com $B_{\min} \in \{50, 55\}$.<br>**V4b (Aposta mínima 50):** mantendo ordem atual. | `[ ]` |
| **R5. Abertura e "Todos Passam"** | Na v1.0 são sorteados; na App v28 o distribuidor abre e assume `45`. | **V5a (Distribuidor assume `45`):** *já ativo na App v28* — auditar viés posicional.<br>**V5b (Ronda Nula com `+1` acumulado):** nova mão com prémio acrescido. | `V5a` na app (não validado)<br>Todos `[ ]` em Python |
| **R6. Mecânicas Nascidas na App** | Subir de escalão ao anunciar trunfo, teto `120` e meta `5` (Modo Rápido). | **V6a (Subir no trunfo + teto `120`):** *já ativo na App v28* — medir valor tático vs. complexidade.<br>**V6b (Meta `8` vs `10` vs `5`):** impacto em duração, *Skill Gap* e *Comeback*. | Na app (não validado)<br>Todos `[ ]` em Python |

---

## 6. Critérios Quantitativos de Qualidade de Jogo (KPIs para a v2.0)

| # | KPI | Meta v2.0 | Estado Atual (`3× HA-P2-DAG`, `maior`) | Prioridade |
|---|---|---|---|---|
| **1** | **Amplitude do leilão** | `70–80%` (`45–64`), `15–25%` (`65–84`), `2–5%` (`85+`) | **`76,4%` / `20,9%` / `2,7%`** | Cumprido (preservar) |
| **2** | **Equilíbrio posicional** | `32,5%–34,2%` por lugar em `(0,0,0)` | **`~33,3%`** (auditar `V5a`!) | Cumprido (vigiar na app) |
| **3** | **Jogo ativo** | "Todos Passam" `< 10%–12%` | **`0,71%`** | Cumprido |
| **4** | **Prémio à competência (*Skill Gap*)** | Maximizar `Forte > Médio > Fraco` | **Excelente** (`+11,5–12,2 pp` só no jogo da carta, `Exp. 3.1`) | Cumprido (preservar) |
| **5** | **Potencial de reviravolta (*Comeback Tension*)** | Equidade em `(3, 8, 8)` ≥ **`8%–12%`** | **`12,50%`** (`ms10_full`) / **`10,00%`** (`ms10_menos1`) em `3× PIMC` *(vs. `5,42%` na App atual)* | **RESOLVIDO na Fase 3!** |

---

## 7. Plano de Execução — Próximas Fases (Via A + Ponte para a Via B)

### Fase 2 — Elevação do Teto Técnico no Jogo da Carta (`Exp. 3.1`) — **CONCLUÍDA**
*Objetivo: Separar limites das regras de limites táticos do `HA` nas trocas e vazas, com um PIMC simples, rápido e 100% em biblioteca padrão (`DEC-03`, `DEC-10`).*

- [x] **Prep 2.0 (Fundações do motor e ponte web):**
  - [x] Estender `Vista` em [motor/sueca_ha.py](motor/sueca_ha.py) com informação estritamente pública (`pontos`, `desempate`, `leilao`, `trocas`) + testes automáticos de privacidade (`DEC-01`).
  - [x] Adicionar hooks limpos de decisão de trunfo, descartes e vazas (`politicas_jogo`) preservando determinismo total.
  - [x] Criar [motor/exportar_web.py](motor/exportar_web.py) para gerar `sueca-nuggers-web/app/js/models-data.js` de forma reproduzível a partir de `modelos/*.json`.
- [x] **Exp. 3.1a — Protótipo e Calibração do PIMC ([motor/pimc.py](motor/pimc.py), `seed 2050`):**
  - [x] Amostrador exato de mundos consistentes com cartas vistas, descartes próprios e falhas de naipe + expectativa analítica exata sobre o monte restante.
  - [x] Avaliação híbrida calibrada: rollout consciente de coligações nas vazas 1–7 + **solver alpha-beta exato** nas últimas 3 vazas (`d=3` superou `d=4` evitando *strategy fusion*, 35% mais rápido), otimizando diretamente $\mathbf{V}^*(s')$ do DAG.
  - [x] Ablação de descartes (`PIMC-Vaza` vs. `PIMC`): comprovou que quase 100% do ganho vem do jogo de vazas + *endgame* exato (`DEC-12`).
- [x] **Exp. 3.1b — Benchmark Estratificado & Impacto Tático ([EXPERIENCIA_PIMC.md](docs/experiencias/EXPERIENCIA_PIMC.md), `seeds 2051–2055`):**
  - [x] Partidas emparelhadas (`1 260` partidas, `HA-P2-DAG` fixo): **`+11,50 pp`** (`PIMC-Vaza` `maior`, `44,83%`), **`+12,17 pp`** (`todos`, `45,50%`), e `2 PIMC vs 1 HA` esmaga `HA` para `25,33%`.
  - [x] Contratos estratificados (`45–85`): `3× PIMC` sobe significativamente todos os escalões `55–85` (`+8,0`, **`+15,5`**, `+8,0`, `+4,0 pp`) e o bónus *Bullseye `+1`* da App sobe *Bullseyes* de `1,70% → 3,07%` (`4,67%` em `B=65`).
  - [x] Dilema defensivo `4–8–9` sob `maior`: `B` inverte espontaneamente de lado (`7,8 → 18,5 pts` entregues a `A`), elevando sobrevivência de `A` de `31,7% → 67,3%` (`3× PIMC`) e duplicando a própria equidade de `B` (`4,47% → 9,50%`).
  - [x] Recalibrado [modelos/modelo_tv_pimc.json](modelos/modelo_tv_pimc.json) (`Brier -8,60%`, `BCE -8,80%` em `3× PIMC`).

### Fase 3 — Auditoria das Regras da App & Seleção Científica da v2.0 (`Exp. 3.2`) — **CONCLUÍDA (Aguarda aprovação final v2.0)**
*Objetivo: Auditar as regras da App (`V1a`, `V2b`, `V5a`, `V6a/b`), testar sistematicamente `R1–R6`, resolver o défice de Comeback Tension (KPI #5) e propor o **Regulamento v2.0**.*

- [x] **Exp. 3.2a — Varridela Isolada + Combinatória no DAG (`seeds 2060–2064`, >550 000 partidas):**
  - [x] Parametrizado todo o espaço `R1–R6` em [motor/regras.py](motor/regras.py) e [motor/dag_regras.py](motor/dag_regras.py).
  - [x] Auditadas 26 variantes isoladas (`seed=2061`): validados `distribuidor_abre` (`0,52 pp`) e `bonus_bullseye=+1`; rejeitados `min_aposta=50/55` e `troca_antes`.
  - [x] Descoberto o **Deadlock de Prolongamento** (`30%–43%` de partidas em loop `6–50–50`) e resolvido com **`morte_subita`** (`0,0%` deadlocks, `0,0%` empates, `+0,2` rondas, `DEC-13`).
  - [x] Otimizadas 18 combinações sem deadlock (`seed=2064`, `187 200` partidas), destacando `ms10_full` (`89,1/100`), `ms10_menos1` (`88,2/100`), `ms10_teto5` (`87,5/100`), `ms8_metade` (`87,3/100`) e `rapido5_ms` (`0,0%` empates no Modo Rápido).
- [x] **Exp. 3.2b — Validação Ouro com `PIMC-Vaza` Completo (`seeds 2065–2067`, `1 600` partidas reais):**
  - [x] Validados os 5 finalistas em autojogo `3× PIMC`, *Skill Gap* (`1 Mestre vs 2 HA-B`) e *stress-test* `(3, 8, 8)` ([EXPERIENCIA_REGRAS_V2.md](docs/experiencias/EXPERIENCIA_REGRAS_V2.md)): **`ms10_full`** vence em todos os KPIs (`12,5%` comeback, `55,0%` Skill Gap, `0,0%` empates, `7,2` rondas `P95=10`); **`ms10_menos1`** é a alternativa minimalista (`10,0%` comeback, `50,0%` Skill Gap, `0,0%` empates, `6,8` rondas).
- [ ] **Decisão do autor & Congelamento Oficial v2.0:** escolher entre **`ms10_full`** (recomendado) e **`ms10_menos1`** (minimalista), publicar `docs/regulamento/Sueca_Nuggers_v2.md` e exportar `models-data.js` atualizado para a Web App.

### Fase 4 — Equilíbrio de Leilão (MCCFR) e Destilação para Humanos (`Exp. 4.1`) — **PRÓXIMA**
*Objetivo: Aproximar o Equilíbrio de Nash da v2.0 (incluindo bluffs e slow-play nas 5,55% de reentradas) e transformar o resultado num guia de bolso e motor de coaching para a app.*

- [ ] **Exp. 4.1a — MCCFR compacto no leilão v2.0 (`seeds 2070–2074`):**
  - [ ] Resolver o leilão com reentradas via MCCFR sobre abstração limpa de mão/marcador e medir *NashConv* (explorabilidade).
- [ ] **Exp. 4.1b — Destilação Humana & Integração no Coach da App (`seeds 2075–2079`):**
  - [ ] Extrair fórmula simples de mão ($N_{\text{humano}}$) + matriz `3 × 3` de marcador retendo **85%–90%** do ganho do agente ótimo.
  - [ ] Alimentar diretamente a Web App: melhorar o avaliador pós-jogo (`review.js`), gerar novos `puzzles.js` temáticos e atualizar o guia estratégico / Artigo v3.

### Fase 5 (Contínua · Via B) — Telemetria Humana e Ciclo de Produto
*Objetivo: Usar a Web App v28+ como laboratório empírico contínuo com jogadores reais.*

- [ ] **Exp. 5.1 — Análise de Partidas Humanas (`exportJSONL`, `seeds 2080–2089`):**
  - [ ] Criar script de ingestão em `experiencias/` para analisar registos `.jsonl` exportados da Web App (`versao: "web-1.0"`).
  - [ ] Medir duração real das partidas (meta `10` vs `8` vs Modo Rápido `5`), erros cognitivos humanos mais frequentes face ao bot ótimo e perceção da *Lucky/Unlucky Card* e do *Bullseye +1*.
  - [ ] Fechar o ciclo: devolver descobertas empíricas à Via A (regras/modelos) e à Via B (dicas, balanceamento e UX).

---

## 8. Invariantes Metodológicos e Registo de Sementes

### Regras de Higiene Experimental
1. **Privacidade estrita (`DEC-01`):** Nenhum agente pode ler mãos alheias, descartes de terceiros, cartas do monte ou sementes do gerador.
2. **Isolamento de fatores (`DEC-07`):** Nunca alterar simultaneamente a força do agente de jogo e uma regra do jogo na mesma comparação sem o respetivo controlo fatorial.
3. **Emparelhamento e criação exclusiva (`DEC-02`):** Distribuições comuns emparelhadas, 6 permutações em mesas heterogéneas, bootstrap agrupado por distribuição e escrita exclusiva (`open(..., "x")`).
4. **Simplicidade e transparência (`DEC-03`, `DEC-10`):** Núcleo em Python 3.10+ stdlib e modelos interpretáveis exportáveis para `sueca-nuggers-web/app/js/models-data.js`.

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
| `2039` | Exp. 1.5 (Fase 0) — Base em autojogo `3× HA-P` (`100 000` partidas emparelhadas) | Usada |
| `2040`–`2041` | Exp. 2.1 (Fase 1) — Banco `(T, v)` de 10 000 deals (`2040`) e avaliação `HA-DAG` (`2041`) | Usadas |
| `2042`–`2044` | Exp. 2.2 (Fase 1) — Treino (`2042`), validação (`2043`) e avaliação `HA-P2` / `HA-P2-DAG` (`2044`) | Usadas |
| `2045` | Exp. 2.3 (Fase 1 / Artigo v2) — Anatomia de partidas em equilíbrio e 7 estilos (`resultados_anatomia.json`) | Usada |
| `2046`–`2049` | *Reservadas* — Margem livre da Fase 1 | Livre |
| `2050`–`2055` | Exp. 3.1 (Fase 2) — Calibração PIMC (`2050`), duelos (`2051`), estratificados (`2052`), dilema `4–8–9` (`2053`) e recalibração `modelo_tv_pimc` (`2054`–`2055`) | Usadas |
| `2056`–`2059` | *Reservadas* — Margem livre da Fase 2 | Livre |
| `2060`–`2067` | Exp. 3.2 (Fase 3) — Banco multi-modo (`2060`), Etapa 1 (`2061`), Etapas 2/2B (`2063`–`2064`) e Validação PIMC (`2065`–`2067`) | Usadas |
| `2068`–`2069` | *Reservadas* — Margem livre da Fase 3 (treino final dos modelos v2.0 após congelamento) | Livre |
| `2070`–`2079` | *Reservadas* — Fase 4 (`Exp. 4.1` MCCFR e Destilação Humana) | Livre |
| `2080`–`2089` | *Reservadas* — Fase 5 (`Exp. 5.1` Telemetria e Benchmarks Humanos) | Livre |
