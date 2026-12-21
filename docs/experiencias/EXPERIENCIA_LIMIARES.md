# Sueca Nuggers — experiência 1.3: distribuição dos limiares de licitação

## Questão

Calcular o limiar mínimo de probabilidade de cumprir uma aposta para todas as fases da partida e do leilão, considerando o marcador, o prémio e a possibilidade de passar. O limiar estudado aplica-se às decisões de licitação anteriores à primeira vaza. Depois do leilão, o contrato está fixado. O objetivo é maximizar a probabilidade de vencer a partida, incluindo vitórias partilhadas.

## Dimensão e desenho da experiência

Usou-se a mesa fixa A=HA-P (agente focal), B=HA-B, C=HA-C. A ordem dos adversários é fixa nesta experiência; as distribuições, quem abre o leilão e o primeiro distribuidor são sorteados. As heurísticas de trunfo, troca e jogo de cartas são iguais às das experiências anteriores. A distribuição dos resultados refere-se a esta composição e orientação de mesa.

| Etapa | Semente | Amostra |
|---|---:|---|
| Grelha de todos os marcadores | 2034 | 1 000 marcadores × 5 000 distribuições comuns = 5 000 000 leilões |
| Estimar a consequência de passar | 2035 | 20 000 partidas, 206 172 rondas e 434 137 decisões de licitação com replay de passar |
| Observar limiares em partidas naturais | 2036 | 50 000 partidas, 514 049 rondas, 1 083 668 decisões do HA-P e 8 368 307 alternativas legais analisadas |
| Comparar a estratégia de referência com a nova | 2037 | 15 000 pares, 30 000 partidas e 313 104 rondas |

Total adicional de 100 000 partidas completas e 1 033 325 rondas, além da experiência da grelha de 5 milhões de leilões. Os leilões da grelha não são 5 milhões de observações de cartas independentes. Usam as mesmas 5 000 distribuições em todos os marcadores para controlar o efeito do baralho. Quando a distribuição, o apostador e a aposta são idênticos, o jogo de cartas é determinístico e reutiliza-se o desfecho do contrato. Foram jogados efetivamente 46 643 contratos distintos na grelha.

### 1. Valor simulado de todos os marcadores

Todos os estados não terminais (A,B,C) com cada pontuação entre 0 e 9 foram enumerados. Para cada estado, simularam-se os leilões, vazas e resultado com as políticas HA-P/HA-B/HA-C originais, obtendo a distribuição de probabilidade de 48 tipos de transição (3 apostadores × 8 prémios × 2 resultados).

A partir das transições simuladas, calculou-se recursivamente V(s), a probabilidade de o agente focal vencer a partida a partir do marcador s, seguindo a política de referência. Os estados terminais valem 1 se o focal atingir pelo menos 10 pontos, mesmo em empate, e 0 se apenas os adversários chegarem à meta. Todas as transições aumentam algum marcador e nenhuma pontuação diminui, pelo que a recorrência termina. Cada ronda usa um baralho independente. A orientação inicial da distribuição não altera a distribuição marginal de mãos, pois o baralho é uniforme.

O valor simulado em 0–0–0 é 44,46% (IC 95% de 40,88% a 48,64%). Para estimar a incerteza de Monte Carlo, agruparam-se as distribuições em 20 blocos de 250 e fizeram-se 200 reamostragens dos blocos comuns aos 1 000 marcadores, preservando a dependência entre estados. Na amostra natural independente de 50 000 partidas, o HA-P venceu 43,44% (34,84% individual e 8,60% partilhada).

| Marcador (A, B, C) | V(s) simulado |
|---|---:|
| 0–0–0 | 44,46% |
| 7–3–3 | 87,98% |
| 3–7–3 | 15,78% |
| 8–8–3 | 59,15% |
| 9–3–3 | 97,88% |
| 2–9–9 | 1,12% |

### 2. Valor de passar simulado por contrafactual

A segunda amostra contém partidas completas com os três agentes de referência. Em cada decisão de A repetiu-se apenas a ação de passar, com a mesma chave e distribuição de cartas e com a política normal após essa ação. Quando a ação original já era passar, o resultado original é reutilizado. O leilão pode prosseguir, qualquer agente pode voltar a licitar e A pode acabar por assumir um contrato ou ser forçado.

As transições após passar foram agrupadas por escalão da aposta atual, identidade do líder, número de passagens consecutivas, classe da nota da mão (5 pontos), fase do marcador e posição relativa. Fases: 0–3, 4–6, 7–8 e 9, de acordo com o maior marcador. Posição: em vantagem, empatado com o rival mais pontuado, ou em desvantagem. Uma estimativa hierárquica usa observações das classes de nota contíguas com peso 0,5 e adiciona 40 pseudo-observações nas duas etapas de suavização. Para contextos nunca observados mantém-se a estimativa de passar da experiência 1.2. Nenhuma decisão usa informação privada de terceiros.

Em 425 046 decisões naturais de passar na amostra independente, o valor médio previsto após a ação foi 47,22%. O valor médio calculado a partir das transições que realmente ocorreram foi 47,15%. Esta validação utiliza o mesmo V(s) estimado na grelha, pelo que mede a previsão do próximo estado e não uma calibração independente de toda a partida.

A probabilidade de ganhar a solo continua a usar o modelo logístico de 1.2. Em 219 632 decisões naturais em que o apostador manteve exatamente o contrato proposto até ao fim do leilão, o sucesso previsto foi 57,85% e o observado 58,59%. Por escalão, a previsão para 45–54 foi 59,49% e observou-se 62,11%; para 55–64 foi 59,26% e observou-se 57,10%. As probabilidades de apostas altas têm pouca evidência empírica de contratos efetivamente aceites.

### 3. Cálculo do limiar

`p_min = (V_passar − V_perder) / (V_ganhar − V_perder)`

V_ganhar e V_perder são os valores após ganhar/perder a aposta, somando o prémio ao apostador ou aos dois defensores. V_passar pondera os possíveis resultados após passar a partir do modelo contrafactual. Verificou-se que V_ganhar > V_perder em todos os 8 000 pares de marcador e prémio. O limiar revela a probabilidade mínima a solo que iguala o valor de passar; inferior a 0 significa que qualquer probabilidade não negativa supera o limiar, superior a 1 significa que nenhuma probabilidade é suficiente. Um limiar de 0 não garante que uma aposta seja prudente, porque outras propostas podem ter maior valor esperado.

São analisados o mínimo legal e os inícios dos escalões superiores. Dentro de um escalão, o prémio e o limiar mantêm-se para o mesmo estado de leilão. O modelo logístico tem probabilidade decrescente com a aposta, pelo que a menor proposta legal desse escalão domina as restantes para o cálculo de valor. O registo tem uma linha para cada uma destas alternativas. Um limiar é uma estimativa contrafactual se a proposta se tornar o contrato. A avaliação em partidas completas incorpora a possibilidade de sofrer uma subida adversária, voltar a licitar ou passar de novo.

## Distribuições observadas nas 50 000 partidas naturais

A amostra atingiu **todos os 1 000 marcadores**. Por decisão de licitação, avaliou-se uma unidade de observação para o mínimo legal, independentemente do número de alternativas de prémio. Para as distribuições por escalão, cada alternativa legal representativa de um prémio conta separadamente. Os histogramas têm resolução de 1 ponto percentual; os quantis estão saturados a 0 e 100 e truncados à classe de 1 pp. As massas abaixo de 0 e acima de 100 são guardadas separadamente. No mínimo legal, foram observadas 180 abaixo de 0% e 376 acima de 100%, em 1 083 668 decisões.

### Fase da partida (máximo do marcador) e posição

| Fase | Decisões | P5 | P25 | Mediana | P75 | P95 |
|---|---:|---:|---:|---:|---:|---:|
| 0–3 | 402 567 | 34% | 38% | 41% | 45% | 59% |
| 4–6 | 354 778 | 30% | 37% | 42% | 47% | 60% |
| 7–8 | 239 572 | 17% | 34% | 43% | 50% | 65% |
| 9 | 86 751 | 14% | 36% | 48% | 57% | 75% |
| Todas | 1 083 668 | 28% | 37% | 42% | 48% | 62% |

| Fase | Mediana em vantagem | Empatado | Desvantagem | P5 desvantagem |
|---|---:|---:|---:|---:|
| 0–3 | 44% | 42% | 40% | 32% |
| 4–6 | 46% | 44% | 39% | 28% |
| 7–8 | 49% | 47% | 35% | 8% |
| 9 | 53% | 51% | 39% | 0% |

A dispersão aumenta à medida que a partida progride. Quando algum jogador tem 7 ou 8 pontos, o limiar mediano de A é 49% se estiver à frente e 35% se estiver atrás, com uma cauda baixa importante na desvantagem. Com algum jogador a 9, as medianas são 53% e 39%, respetivamente.

Por ordem cronológica, o limiar mediano foi 41% nas rondas 1 a 4, 42% nas rondas 5 a 8, 43–45% nas rondas 9 a 12 e 46–48% nas rondas 13 a 17. Observaram-se rondas até à 21, com 255 decisões na ronda 18, 81 na 19, 13 na 20 e uma na 21. As estimativas das últimas rondas têm amostras progressivamente menores.

### Fase do leilão

| Fase | Decisões | P5 | Mediana | P95 |
|---|---:|---:|---:|---:|
| Abertura (ainda sem aposta) | 304 512 | 29% | 46% | 70% |
| Abertura, menos de duas passagens | 269 370 | 28% | 45% | 71% |
| Abertura, passar provoca sorteio | 35 142 | 43% | 57% | 69% |
| Disputa (já existe aposta) | 779 156 | 27% | 41% | 56% |
| Disputa, nenhuma passagem desde a aposta | 387 573 | 28% | 39% | 53% |
| Disputa, passar fecha o leilão | 391 583 | 26% | 43% | 59% |

O custo de oportunidade de passar muda durante o leilão. Quando passar na abertura provoca a aposta forçada de 45, a mediana é de 57%; quando disputar a aposta está em causa com outra oportunidade em aberto, é de 39%.

### Consequências de terminar a partida (na menor aposta legal)

| Consequência | Decisões | P5 | Mediana | P95 |
|---|---:|---:|---:|---:|
| Nenhum resultado termina a partida | 951 904 | 30% | 42% | 60% |
| Só ganhar a aposta termina | 46 689 | 35% | 54% | 74% |
| Só perder a aposta termina | 62 455 | 0% | 32% | 60% |
| Ganhar ou perder termina | 22 620 | 35% | 53% | 83% |

### Escalão da aposta (todas as propostas representativas legais)

| Aposta | Prémio | P5 | Mediana | P95 | Prob. solo média | Prob. superior ao limiar |
|---|---:|---:|---:|---:|---:|---:|
| 45–54 | 1 | 31% | 42% | 62% | 50,06% | 63,95% |
| 55–64 | 2 | 28% | 45% | 64% | 33,05% | 23,71% |
| 65–74 | 3 | 20% | 45% | 74% | 17,00% | 5,32% |
| 75–84 | 4 | 15% | 44% | 81% | 7,38% | 1,74% |
| 85–94 | 5 | 11% | 43% | 84% | 2,88% | 0,84% |
| 95–104 | 6 | 9% | 43% | 86% | 1,06% | 0,59% |
| 105–114 | 7 | 8% | 43% | 86% | 0,38% | 0,52% |
| 115 | 8 | 7% | 43% | 87% | 0,13% | 0,49% |

Os limiares medianos por escalão são próximos, mas a dispersão aumenta com o prémio. As maiores apostas são raramente vantajosas porque a probabilidade estimada de as cumprir decresce rapidamente. A distribuição condicionada às apostas efetivamente feitas é diferente da distribuição de todas as alternativas, devido à seleção estratégica. O HA-P original fez 501 544 propostas no escalão 1, 132 499 no 2, 21 223 no 3, 3 005 no 4, 337 no 5 e 14 no 6; não fez propostas de escalão 7 ou 8. São atos de licitação, não contratos finais.

| Prémio efetivamente licitado | Mediana do limiar | 50% central |
|---|---:|---|
| 1 | 43% | 39–48% |
| 2 | 44% | 35–51% |
| 3 | 21% | 8–37% |
| 4 | 2% | 0–10% |
| 5 | 0% | 0–1% |

O limiar reduzido das apostas altas efetivamente feitas reflete a seleção de situações de urgência e o modelo original do agente. Estar disposto a assumir um contrato de emergência não significa que a probabilidade de o cumprir seja elevada. A alternativa com maior valor esperado pode ser um contrato menor.

### Grelha de cenários igualmente ponderados

Além das frequências observadas, calculou-se uma distribuição sintética com todos os marcadores pesados igualmente, ambos os líderes rivais, escalões de aposta atual e proposta, fixando a probabilidade de sucesso do líder atual em 40%, 60% ou 80%. Esta distribuição responde a uma pergunta diferente da distribuição natural. Na abertura usaram-se as notas 35, 45, 55, 65, 75 e 85 e as 0, 1 ou 2 passagens prévias, calculando o limiar para todos os prémios. Os resumos encontram-se em `grelha_uniforme` no JSON dos resultados.

## A política com a nova estimativa foi mais eficaz?

Em 15 000 pares de partidas independentes com a mesma distribuição e adversários, o HA-P original venceu 43,0867% e a política que maximiza o valor com a grelha e o modelo de passar novos venceu 43,0933%. A diferença emparelhada é +0,0067 pp (IC 95% de −0,52 a +0,53 pp). Uma única vitória adicional em 15 000 pares. A taxa individual desceu de 34,88% a 33,96%, acompanhada de mais vitórias partilhadas. As duas políticas escolheram ações diferentes em 112 355 das 1 083 668 decisões naturais do HA-P (10,37%).

A simulação mais detalhada permite compreender a distribuição dos limiares e a influência do marcador com maior resolução, mas não demonstrou uma melhoria de desempenho global nesta comparação. Mantém-se HA-P como referência experimental.

## Reproduzir e consultar

```sh
python -B -m unittest -v
python -B experiencia_limiares.py grelha --workers 8
python -B experiencia_limiares.py passe --workers 4
python -B experiencia_limiares.py avaliar --workers 8 --partidas 50000
python -B experiencia_limiares.py comparar --workers 4 --partidas 15000 --saida resultados_nova_politica.json
python -B experiencia_limiares.py detalhar --saida distribuicoes_marcador.json
python -B experiencia_limiares.py consulta --pontos 7 3 3 --nota 65 --atual 54 --passagens 1
```

As saídas usam criação exclusiva para preservar os resultados anteriores. É necessário escolher novos caminhos através de `--grelha`, `--passe-modelo`, `--saida` e `--registo` se se repetirem as etapas de produção.

| Ficheiro | Conteúdo |
|---|---|
| `modelo_marcador_simulado.json` | Transições simuladas nos 1 000 marcadores, valores V(s), blocos e 200 réplicas bootstrap |
| `modelo_passe_simulado.json` | Contagens das transições contrafactuais de passar agrupadas por informação disponível |
| `resultados_limiares.json` | Histogramas, quantis, cruzamentos por etapa/posição/aposta e validações |
| `distribuicoes_marcador.json` | Histogramas e quantis por cada um dos 1 000 marcadores efetivamente observados |
| `registo_limiares.csv.gz` | 8 368 307 alternativas, cada linha com o marcador, a ronda, o estado do leilão, a previsão e o limiar |
| `resultados_nova_politica.json` | 15 000 pares e intervalo de confiança da comparação da política nova |

Os intervalos apresentados na consulta referem-se à variação de Monte Carlo dos valores da grelha mantendo o modelo de passar e a regressão logística fixos. As distribuições observadas descrevem a variabilidade dos limiares, não intervalos de confiança de cada percentil. A informação adicional sobre as mãos rivais revelada pelas apostas e as reações a uma proposta específica continuam modeladas de forma aproximada. Os 22 testes passaram e as contagens dos ficheiros coincidem.
