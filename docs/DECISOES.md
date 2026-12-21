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

---

## Decisões em Aberto (a resolver nas Fases 1–5)

| Tema | Opções em avaliação | Fase prevista |
|---|---|---|
| Regra definitiva de fim de partida (`R1`) | `V1a` (`--desempate maior` + `0,5` em empate exato) vs. `V1b` (prolongamento em empate) | Fase 3 |
| Desbloqueio dos escalões `65–115` e *Comeback Tension* (`R2–R4`) | Defesa amortecida (`V2a`), bónus *Bullseye* (`V2b`), "De Mão" (`V2c`), teto *Unlucky Card* (`V3a`), troca antes do trunfo (`V4a`), $B_{\min}=50$ (`V4b`) | Fase 3 |
| Regra de "Todos Passam" (`R5`) | Sorteio atual vs. obrigação posicional (`V5a`) vs. acumulação (`V5b`) | Fase 3 |
| Meta de pontos em jogo humano | 10 pontos vs. 8 pontos (consoante duração real ficar acima de 35 min) | Fase 5 |
