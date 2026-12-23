# Registo de Decisões — Sueca Nuggers

Documento de registo de decisões técnicas, metodológicas e de *game design* (formato ADR simplificado), para rastrear o **porquê** de cada escolha ao redigir artigos e futuras versões do regulamento.

---

## DEC-01 · Fronteira estrita de informação privada (`Vista` / `VistaLicitacao`)
* **Data / Origem:** Base `HA 1.0`
* **Estado:** Invariante permanente
* **Decisão:** Os agentes recebem exclusivamente objetos imutáveis (`Vista` para vazas; `VistaLicitacao` para leilão) contendo a mão própria, os próprios descartes e o histórico público. Mãos adversárias, monte oculto, descartes de terceiros e sementes nunca são expostos ao agente.
* **Evidência / Verificação:** Validado automaticamente em [tests/test_ha.py](../tests/test_ha.py) (`test_memoria_e_privacidade`, `test_vistas_reais`, `test_politica_experimental_ve_so_informacao_publica`).
* **Consequência:** Qualquer extensão futura (ex.: passar `pontos` e `desempate` à `Vista` na Fase 2 para o PIMC) tem de preservar este isolamento e manter testes automáticos de privacidade.

## DEC-02 · Protocolo de emparelhamento, rotações e separação de sementes
* **Data / Origem:** Exp. 1.1 e 1.2
* **Estado:** Invariante permanente
* **Decisão:** Comparações entre estratégias ou variantes de regras utilizam sempre **distribuições comuns emparelhadas** por índice/ronda/lugar, cobrindo todas as 6 permutações em mesas com três perfis distintos, com **sementes disjuntas** para treino, validação e avaliação, bootstrap agrupado por índice de distribuição e escrita exclusiva (`open(..., "x")`) nos resultados.
* **Consequência:** Elimina variância de baralho e evita sobreajuste acidental. O registo completo de sementes usadas e reservadas mantém-se no [ROADMAP.md](../ROADMAP.md).

## DEC-03 · Motor autónomo em biblioteca padrão preservando o simulador original
* **Data / Origem:** Base `HA 1.0`
* **Estado:** Ativa
* **Decisão:** Manter [motor/sueca_ha.py](../motor/sueca_ha.py) e [motor/licitacao_prob.py](../motor/licitacao_prob.py) em Python 3.10+ sem dependências externas, preservando [motor/sueca_nuggers.py](../motor/sueca_nuggers.py) inalterado como referência histórica do primeiro simulador aleatório.
* **Consequência:** Reprodutibilidade trivial em qualquer ambiente. Modelos ML futuros (ex.: LightGBM na Exp. 2.2) devem ficar isolados nos módulos de treino/experiência, preferencialmente exportando artefactos portáveis para `modelos/`.

## DEC-04 · Manter `HA-P` (Exp. 1.2) como referência face à grelha da Exp. 1.3
* **Data / Origem:** Exp. 1.3
* **Estado:** Ativa até conclusão da Fase 1
* **Decisão:** Apesar da grelha de 1 000 marcadores e do modelo contrafactual de passar da Exp. 1.3 oferecerem maior resolução descritiva dos limiares, a comparação emparelhada de 15 000 pares mostrou diferença nula (`+0,0067 pp`, IC 95% `[−0,52; +0,53]`). Manteve-se `HA-P` (`modelos/modelo_licitacao.json`) como referência de linha de base.
* **Consequência:** Motivou o diagnóstico do teto estrutural e a mudança de abordagem para o Roadmap v2.0 (soma constante + DAG em autojogo + `P(T, v)` + PIMC).

## DEC-05 · Introdução parametrizada do desempate por maior pontuação (`--desempate maior`, variante `V1a`)
* **Data / Origem:** Proposta do autor · Exp. 1.4
* **Estado:** Implementada em modo parametrizado (`todos` continua predefinido para compatibilidade v1.0; candidata forte para v2.0)
* **Contexto:** Na v1.0, quando dois defensores chegam a ≥ 10 na mesma ronda com totais diferentes (ex.: `4–10–11`), ambos vencem em empate.
* **Decisão:** Adicionar `--desempate {todos,maior}` em `motor/sueca_ha.py`, `motor/licitacao_prob.py` e nos scripts de experiência. No modo `maior`, vence apenas quem tiver `pontos[j] == max(pontos)` ao atingir ≥ 10; o empate só persiste em igualdade exata (ex.: `4–10–10`). A regra de ninguém perder pontos mantém-se intacta.
* **Evidência:** Na Exp. 1.4 e Fase 0, reduz empates em `54%–75%` (`3× HA-P`: `56,43% → 14,32%`) sem distorcer o equilíbrio na métrica ponderada (`maior − todos ≈ 0 pp` em todos os perfis).
* **Consequência / Atenção:** Introduz divergência de interesses entre defensores perto do fim ("dilema `4–8–9`"), exigindo modelação consciente do marcador nas vazas (Fase 2) e equilíbrio de leilão em autojogo (Fase 1) para evitar a espiral suicida até `115`.

## DEC-06 · Executar Fase 0 em autojogo `3× HA-P` (100 000 partidas) antes da Fase 1
* **Data / Origem:** Exp. 1.5 (semente `2039`)
* **Estado:** Concluída
* **Decisão:** Antes de alterar o motor para soma constante e DAG, medir uma amostra altamente significativa de autojogo simétrico `3× HA-P` para fixar distribuições, limiares e KPIs iniciais sob `todos` e `maior`.
* **Evidência / Retorno:** Descobriu fenómenos invisíveis em mesas contra `B+C`: a **guerra suicida até `115`** (`2,95%` das rondas sob `maior`, 326× mais frequente), o erro real de `V_modelo` (`MAE 16,26 pp` em `todos` e `>30 pp` em estados finais de `maior`) e o défice crítico de **Comeback Tension** (`2,83%–3,69%` em `3–8–8`).

## DEC-07 · Separar melhoria de IA (Fases 1–2) da escolha final de regras (Fase 3)
* **Data / Origem:** [ROADMAP.md](../ROADMAP.md)
* **Estado:** Aprovada
* **Decisão:** Corrigir primeiro a avaliação (soma constante `0,5`), o equilíbrio de leilão (DAG + `P(T, v)`) e o jogo da carta (PIMC) antes de congelar o regulamento **Sueca Nuggers v2.0**. Desacoplar o armazenamento de pares `(T, v)` da função de pontuação para testar variantes de regras (`R1–R5`) rapidamente e validar o Top 3 com PIMC completo contra os 5 KPIs.
* **Consequência:** Evita escolher regras que apenas compensam defeitos de um bot fraco ou míope.

## DEC-08 · Organização do repositório em diretórios funcionais preservando nomes canónicos
* **Data / Origem:** Preparação pré-Fase 1
* **Estado:** Concluída
* **Decisão:** Organizar a raiz em `motor/`, `experiencias/`, `tests/`, `modelos/`, `resultados/`, `docs/` e `artigos/`, preservando os nomes originais dos scripts e JSONs para manter rastreabilidade total com artigos e relatórios anteriores.
* **Consequência:** `python -B -m unittest -v` descobre e executa todos os testes a partir da raiz; os scripts resolvem caminhos padrão relativos à raiz do projeto.

## DEC-09 · Indução retroativa exata no DAG + guarda analítica anti-MAD em vez de *Fictitious Play* por estado
* **Data / Origem:** Fase 1 · Exp. 2.1 (`motor/dag_equilibrio.py`)
* **Estado:** Concluída
* **Contexto:** Uma primeira tentativa de resolver cada um dos 220 estados canónicos com tabelas próprias de resposta rival (`~426 000` parâmetros via *Fictitious Play*) sofreu sobreajuste severo sobre bancos finitos e perdeu em duelos diretos contra `HA-P`.
* **Decisão:** Manter a parametrização mínima e sem sobreajuste: (1) resolver apenas o vetor exato $\mathbf{V}^*(s)$ nos 220 estados canónicos de $S=27 \to 0$ em soma constante ($\sum u_i = 1$) com 2 ciclos externos de recalibração global de `defesa`/`abertura` em autojogo; e (2) adicionar uma guarda analítica subjogo-perfeita (`_tabela_anti_mad`) que identifica deterministicamente propostas $(j, r)$ que condenam um adversário $k$ a $V_k = 0$ em ambos os ramos (impondo retaliação forçada até `115`).
* **Evidência:** Reduziu o MAE de `V(s)` em `8,7×` (`maior`) e `19,3×` (`todos`), eliminou `100%` da guerra suicida em `8–8–9` (`96,52% → 0,00%`), venceu **10 em 10** duelos diretos contra `HA-P` e revelou o fenómeno genuíno de extorsão residual (`6,33%`) em `4–8–9` sob `maior`.

## DEC-10 · Modelo paramétrico interpretável de 24 coeficientes + hipergeométrica exata em vez de MLP
* **Data / Origem:** Fase 1 · Exp. 2.2 (`motor/modelo_tv.py`) · Preferência explícita do autor por simplicidade e elegância
* **Estado:** Concluída
* **Contexto:** Uma abordagem inicial com MLP de 2 camadas (`~4 800` pesos em `numpy`) revelou-se desnecessariamente complexa e opaca para o problema.
* **Decisão:** Substituir a MLP por um modelo estatístico elegante, 100% em biblioteca padrão (`DEC-03`), com apenas **24 coeficientes interpretáveis** ($\mu(\mathbf{x}, H)$ por mínimos quadrados fechados + $\log \sigma(\mathbf{x}, H)$ por Newton-Raphson MLE em `3,37 s`), combinado com o **prior hipergeométrico exato $P(v)$** sobre as 30 cartas não vistas (`0` parâmetros) e a **convolução analítica exata** da regra *Bullseye / Lucky / Unlucky*.
* **Evidência:** Superou a regressão logística v1.2 em todos os contextos e alvos (Brier `+2,11%`, BCE `+1,72%`), venceu **12 em 12** duelos fora da amostra (`HA-P2-DAG` e `HA-P2` contra `HA-DAG` e `HA-P(0.5)`), estabeleceu o novo recorde contra `B+C` (`41,80%` / `41,18%`) e manteve transparência total sobre a física do jogo (ex.: trocas `+35,6%` em $\sigma$, ases laterais `−25,9%` em $\sigma$).

## DEC-11 · Arquitetura de duas vias paralelas (Investigação ∥ Web App)
* **Data / Origem:** Dezembro 2026 · Evolução da Web App para v28 em paralelo com o Roadmap v2.0
* **Estado:** Ativa
* **Contexto:** A Web App (`sueca-nuggers-web/`) evoluiu rapidamente para um produto completo em produção (v28: multiplayer MQTT/WSS, contas Supabase, PWA, revisão pós-jogo, puzzles, Arcade) e começou a experimentar alterações de regras diretamente no jogo real (`BONUS_BULLSEYE = 1`, distribuidor abre e assume `45`, subida de escalão ao declarar trunfo, teto `120`, modo rápido a `5` pontos).
* **Decisão:** Formalizar o repositório em **duas vias paralelas com governança clara**:
  1. **Via A (Investigação — `motor/`, `experiencias/`, `modelos/`, `artigos/`):** preserva o núcleo rigoroso em stdlib (`DEC-01`–`DEC-03`), avança o Roadmap (Fase 2 PIMC → Fase 3 auditoria de regras → Fase 4 MCCFR/destilação) e **informa as escolhas oficiais da Web App** através de evidência quantitativa (KPIs 1–5) e exportação reproduzível de modelos (`motor/exportar_web.py` → `sueca-nuggers-web/app/js/models-data.js`).
  2. **Via B (Web App — `sueca-nuggers-web/`):** continua a iterar em UX, funcionalidades sociais e modos casuais, servindo simultaneamente de laboratório empírico contínuo (Fase 5) cujas hipóteses de regras e registos `.jsonl` alimentam a Via A.
  3. **Rastreio explícito de paridade:** qualquer divergência temporária de regras entre `motor/sueca_ha.py` e `app/js/engine.js` fica documentada na Matriz de Paridade do [ROADMAP.md](../ROADMAP.md) até ser validada ou harmonizada na Fase 3.
* **Consequência:** A Web App não bloqueia a investigação nem a investigação bloqueia a app; decisões de regras v2.0 e pesos dos bots passam a ter uma ponte explícita e auditável entre as duas vias.

## DEC-12 · Arquitetura PIMC híbrida (`d=3` + `PIMC-Vaza` determinístico nas trocas)
* **Data / Origem:** Fase 2 · Exp. 3.1 ([motor/pimc.py](../motor/pimc.py), [EXPERIENCIA_PIMC.md](experiencias/EXPERIENCIA_PIMC.md))
* **Estado:** Concluída
* **Contexto:** Era necessário elevar o teto tático do jogo da carta mantendo `DEC-01` (privacidade estrita), `DEC-03` (biblioteca padrão) e `DEC-10` (simplicidade/velocidade para experiências com milhares de partidas).
* **Decisão:**
  1. Usar avaliação híbrida: rollout rápido consciente de coligações nas vazas 1–7 (`K=24`) + **solver alpha-beta exato de 2 coligações** (com tabela de transposição e poda de cartas equivalentes) nas últimas **3 vazas** (`d=3`, `K=32`), otimizando diretamente $\mathbf{V}^*(s')$ do DAG sobre a expectativa analítica exata do monte restante.
  2. Para benchmarks em larga escala (Fase 3), preferir **`PIMC-Vaza`** (descartes determinísticos do `HA` + vazas PIMC): na ablação `seed=2051`, `PIMC-Vaza` superou descartes por rollout com `K=32` (`44,83%` vs. `42,22%`) sendo `22%` mais rápido, confirmando que quase todo o ganho tático reside nas vazas e no *endgame* exato.
  3. Recalibrar o preditor paramétrico em [modelos/modelo_tv_pimc.json](../modelos/modelo_tv_pimc.json) (`Brier -8,60%`, `BCE -8,80%` sob `3× PIMC`).
* **Evidência:** `+11,50 pp` (`maior`) e `+12,17 pp` (`todos`) em partidas completas com licitação fixa, `+15,5 pp` em contratos `B=65` sob `3× PIMC`, e inversão espontânea de coligação no dilema `4–8–9` (`31,7% → 67,3%` sobrevivência de `A`; equidade de `B` duplicada `4,47% → 9,50%`).

## DEC-13 · Morte Súbita sem deadlock (`morte_subita`) e finalistas Sueca Nuggers v2.0
* **Data / Origem:** Fase 3 · Exp. 3.2 ([motor/regras.py](../motor/regras.py), [EXPERIENCIA_REGRAS_V2.md](experiencias/EXPERIENCIA_REGRAS_V2.md))
* **Estado:** Concluída (aguarda aprovação final do autor entre `ms10_full` e `ms10_menos1`)
* **Contexto:** Ao testar o prolongamento simples (`V1b`) em empate no topo $\ge 10$, a inspeção da cauda de duração revelou um deadlock matemático em `30%–43%` das partidas (`6–10–10 → 6–11–11 → 6–50–50`) porque o jogador atrasado falha repetidamente e alimenta ambos os líderes por igual.
* **Decisão:**
  1. Rejeitar prolongamento simétrico, `min_aposta >= 50` (esmaga *Comeback* e dispara *Todos Passam*) e `ordem_troca = troca_antes` (corta *Skill Gap* em um terço).
  2. Validar e manter da Web App: `distribuidor_abre` (`0,52 pp` spread posicional — mais justo de todas as variantes), `bonus_bullseye = +1` e `subir_trunfo` (`máx. 120`).
  3. Introduzir **`morte_subita`** (na ronda de desempate em igualdade $\ge$ meta, se o apostador falhar, só o defensor com mais pontos nas vazas pontua): elimina `100%` dos empates (`38,8% → 0,0%`) com **`0,0%` deadlocks** e apenas `+0,2` rondas médias (e corrige os `49,2%` de empates do Modo Rápido `meta=5`).
  4. Propor dois finalistas validados com `PIMC-Vaza` completo: **`ms10_full`** (campeão global: `morte_subita + defesa ceil(r/2) + Unlucky teto 5 + De Mão +1`, `12,5%` *Comeback* em `(3,8,8)`, `55,0%` *Skill Gap*) e **`ms10_menos1`** (alternativa minimalista: `morte_subita + defesa max(1, r-1)`, `10,0%` *Comeback*, `50,0%` *Skill Gap*).

---

## Decisões em Aberto (a resolver nas Fases 2–5)

| Tema | Opções em avaliação | Fase prevista |
|---|---|---|
| Regra definitiva de fim de partida (`R1`) | `V1a` (`--desempate maior` + `0,5` em empate exato) vs. `V1b` (prolongamento em empate exato — ainda `32,6%` em `Exp. 2.3`) | Fase 3 |
| *Comeback Tension* e escalões altos (`R2–R4`) | Defesa amortecida (`V2a`), bónus *Bullseye* `+1` (`V2b`, já na App v28), "De Mão" (`V2c`), teto *Unlucky Card* (`V3a`), troca antes do trunfo (`V4a`), $B_{\min}=50$ (`V4b`) | Fase 3 |
| Abertura e "Todos Passam" (`R5`) | Sorteio v1.0 vs. distribuidor abre e assume `45` (`V5a`, já na App v28 — auditar viés posicional) vs. acumulação (`V5b`) | Fase 3 |
| Mecânicas nascidas na App v28 (`R6`) | Subir de escalão ao declarar trunfo + teto `120` (`V6a`); meta de pontos `10` vs `8` vs Modo Rápido `5` (`V6b`) | Fases 3 e 5 |
| Sincronização de bots da Web App | Re-treinar e exportar `models-data.js` alinhado com o Regulamento v2.0 final (e eventual PIMC leve para o cliente) | Fases 2–3 |
