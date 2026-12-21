# Sueca Nuggers — experiência 1.2 de licitação e marcador

## Objetivo e protocolo

A métrica principal é a probabilidade de vencer a partida, incluindo vitórias partilhadas. Todos os agentes usam o mesmo HA 1.0 para avaliar a mão, escolher o trunfo, descartar e jogar. Os perfis comparados foram definidos antes da avaliação.

| Perfil | Decisão de licitação |
|---|---|
| HA-B | Desconto de 3 à nota e reserva de 3 para subir de escalão, com a regra original do marcador. |
| HA-C | Desconto de 8 e reserva de 5, com a regra original do marcador. |
| HA-M | Intermédio, com desconto de 5 e reserva de 4, e a mesma regra original do marcador. |
| HA-P0 | Probabilidade de sucesso estimada e maximização do valor da partida como se o marcador fosse sempre 0-0-0. |
| HA-P | Mesmo modelo probabilístico de HA-P0, usando a pontuação real dos três jogadores. |

As decisões de HA-P/HA-P0 usam apenas a nota da mão própria, a aposta e o líder públicos, o marcador e as passagens consecutivas. Durante o jogo de cartas usam a mesma Vista e a mesma heurística dos restantes HA.

## Probabilidade de cumprir uma aposta

Semente de desenvolvimento 2029. Foram jogados 36 000 contratos atribuídos por um protocolo experimental que escolhe com igual probabilidade entre alvos uniformes de 45 a 115 e alvos próximos da nota (desvio uniforme de −20 a +20, limitado ao intervalo legal). Os dois defensores seguem o jogo HA. A amostragem inclui deliberadamente contratos desadequados para reduzir a seleção de mãos causada pelo leilão natural. Ajustou-se uma regressão logística com duas variáveis, nota N e aposta B.

`p = 1 / (1 + exp(-z))`, com `z = -0,453334 + 1,296058 × (N−55)/15 − 1,569871 × (B−55)/15`.

A validação usou 12 000 novos contratos com a semente 2030. A probabilidade média prevista foi 23,58% e a frequência real de vitória 23,73% (Brier 0,1330). Esta média é baixa devido à amostragem de alvos altos, entre outras apostas impraticáveis. As probabilidades condicionais à nota e à aposta são mais relevantes para a decisão.

| Intervalo previsto | Amostras | Previsão média | Observado |
|---|---:|---:|---:|
| 40% a 50% | 1 102 | 44,71% | 44,65% |
| 50% a 60% | 736 | 54,78% | 55,16% |
| 60% a 70% | 599 | 64,41% | 63,27% |
| 70% a 80% | 356 | 74,27% | 75,56% |
| 80% a 90% | 75 | 83,52% | 85,33% |
| 90% a 100% | 14 | 93,43% | 85,71% |

A estimativa é média para mãos com a mesma nota. Ignora diferenças entre essas mãos e a informação adicional que os lances rivais dão sobre cartas desconhecidas. As probabilidades extremas e apostas muito elevadas têm menos vitórias representadas e maior incerteza.

Exemplos das probabilidades de cumprir B, em percentagem.

| Nota da mão | 45 | 55 | 65 | 75 | 85 |
|---:|---:|---:|---:|---:|---:|
| 45 | 43,3 | 21,1 | 8,6 | 3,2 | 1,1 |
| 55 | 64,4 | 38,9 | 18,2 | 7,3 | 2,7 |
| 65 | 81,1 | 60,1 | 34,6 | 15,7 | 6,1 |
| 75 | 91,1 | 78,2 | 55,7 | 30,6 | 13,4 |
| 85 | 96,0 | 89,5 | 74,9 | 51,1 | 26,9 |

## Valor da partida e limiar de vitória a solo

Usaram-se outras 1 200 partidas de desenvolvimento entre HA-B e HA-C (12 220 rondas), estimando a distribuição conjunta do prémio e do resultado do apostador. O valor V do marcador é a probabilidade de o jogador vencer a partida, individualmente ou em empate. Estados terminais valem 1 quando o jogador próprio atinge 10 e 0 quando só os adversários atingem a meta. Nos estados restantes, calcula-se V recursivamente com a distribuição de transições observada, supondo três jogadores simétricos na continuação. O modelo de continuação é estacionário e aproximado.

Para a abertura, estima-se o valor de passar a partir de 14 000 rondas em que um jogador passa sempre. Houve 7 982 observações em que esse jogador teve oportunidade de passar sem existir aposta; a distribuição usada é condicionada pelas passagens anteriores e pela classe da nota da mão. Se já existe aposta, estima-se a probabilidade q de o líder cumprir a aposta, usando resultados naturais voluntários por escalão e classe de nota do defensor, com suavização. Aproxima-se o valor de passar supondo que se mantém o líder e a aposta atuais. O leilão real pode continuar, a defesa pode voltar a licitar e qualquer proposta pode ser ultrapassada. Essas diferenças fazem parte da avaliação em partidas completas.

Para uma proposta B com prémio r, Vganhar é V após somar r ao jogador próprio e Vperder é V após somar r aos dois adversários. Vpassar é a probabilidade de vitória na partida estimada para a alternativa de passar.

`Vapostar = p × Vganhar + (1−p) × Vperder`

`p mínimo = (Vpassar − Vperder) / (Vganhar − Vperder)`

O limiar só é definido quando Vganhar difere de Vperder. O agente avalia o mínimo legal e o início de cada escalão superior e escolhe a proposta de maior Vapostar se superar Vpassar. Com probabilidades monotónicas dentro do escalão, as apostas acima do seu início oferecem o mesmo prémio e menor probabilidade de êxito. Quando p mínimo é inferior a zero, qualquer probabilidade não negativa supera o limiar; quando é superior a um, a proposta não compensa.

Exemplo com uma aposta existente de 54 (prémio 1) e um líder com 60% de probabilidade de a cumprir, assumida para tornar os casos comparáveis. O marcador é (próprio, líder, outro rival). A tabela apresenta limiares mínimos de sucesso a solo.

| Marcador | Subir para 55 (2 pts) | 65 (3 pts) | 75 (4 pts) | 85 (5 pts) |
|---|---:|---:|---:|---:|
| 0–0–0 | 43,2% | 42,5% | 41,2% | 39,7% |
| 7–3–3 | 54,3% | 61,6% | 70,5% | 77,3% |
| 3–7–3 | 34,0% | 27,3% | 19,6% | 15,3% |
| 8–8–3 | 52,1% | 52,1% | 52,1% | 52,1% |
| 9–3–3 | 69,2% | 80,7% | 87,9% | 92,2% |
| 2–9–9 | 0% | 0% | 0% | 0% |

No último caso, passar para um rival que aposta 54 termina a partida em derrota qualquer que seja o resultado da ronda. Apostar permite ainda manter a partida em aberto. No marcador 9–3–3 há maior valor em preservar uma vantagem já adquirida, pelo que o limiar aumenta nos prémios altos.

Abrir o leilão tem outra alternativa de passar. Exemplo: nota 65, primeira decisão, marcador 0–0–0. Os limiares para 45, 55, 65, 75 e 85 são respetivamente 47,3%, 45,8%, 44,2%, 42,5% e 40,9%. A probabilidade a solo prevista também diminui quando a aposta aumenta, e a escolha depende da diferença entre os valores esperados.

## Avaliação em partidas emparelhadas

Semente de avaliação 2031. A simulação teve 27 200 partidas distintas e 36 000 observações do perfil focal. Na comparação principal, cada perfil enfrenta um HA-B e um HA-C em seis ordens de lugares para cada um de 800 índices (4 800 presenças por perfil). Nas mesas homogéneas há três lugares possíveis em cada um de 400 índices (1 200 presenças por perfil e por mesa). Quando dois perfis são idênticos é possível reutilizar uma partida simulada para observar dois jogadores focais. Os intervalos de 95% mantêm juntas todas as observações de um índice num bootstrap de 5 000 reamostragens; são intervalos por comparação, sem ajuste de multiplicidade.

| Perfil | Vitória total contra B+C | Individual | Partilhada | Rondas a solo | Sucesso a solo | Aposta média |
|---|---:|---:|---:|---:|---:|---:|
| HA-B | 35,77% | 30,56% | 5,21% | 38,08% | 56,92% | 52,87 |
| HA-C | 37,15% | 29,62% | 7,52% | 28,14% | 66,26% | 50,14 |
| HA-M | 38,42% | 32,25% | 6,17% | 33,79% | 61,63% | 51,59 |
| HA-P0 | 39,77% | 32,81% | 6,96% | 42,39% | 61,35% | 49,91 |
| HA-P | 44,50% | 36,75% | 7,75% | 44,33% | 58,31% | 50,95 |

| Comparação contra B+C | Diferença emparelhada | IC 95% |
|---|---:|---|
| C − B | +1,38 pp | [+0,04; +2,71] |
| M − B | +2,65 pp | [+1,52; +3,75] |
| M − C | +1,27 pp | [+0,04; +2,52] |
| P0 − B | +4,00 pp | [+2,67; +5,29] |
| P − B | +8,73 pp | [+7,31; +10,10] |
| P − C | +7,35 pp | [+5,98; +8,71] |
| P − P0 | +4,73 pp | [+3,62; +5,85] |

| Perfil | Contra dois B | Contra B+C | Contra dois C |
|---|---:|---:|---:|
| HA-B | 35,67% | 35,77% | 35,17% |
| HA-C | 36,33% | 37,15% | 36,25% |
| HA-M | 38,42% | 38,42% | 37,25% |
| HA-P0 | 39,33% | 39,77% | 39,92% |
| HA-P | 42,50% | 44,50% | 42,58% |

O uso do marcador melhorou o desempenho do agente probabilístico nas três composições. Os contrastes P − P0 foram +3,17 pp [1,17; 5,25] contra dois B, +4,73 pp [3,62; 5,85] contra B+C e +2,67 pp [0,58; 4,83] contra dois C. O perfil intermédio também melhorou as estimativas face aos perfis originais; a diferença para C foi pequena e menos precisa nas mesas homogéneas.

Na mesa B+C, a frequência de rondas em que o agente fica com a aposta varia conforme o marcador.

| Situação no início da ronda | HA-P0 | HA-P | Sucesso a solo HA-P |
|---|---:|---:|---:|
| Nenhum jogador com 8 ou mais | 43,5% | 44,4% | 60,0% |
| Próprio com 8 ou mais, rivais abaixo de 8 | 35,2% | 28,3% | 67,0% |
| Rival com 8 ou mais, próprio abaixo de 8 | 39,1% | 61,7% | 41,6% |
| Próprio e pelo menos um rival com 8 ou mais | 38,1% | 34,1% | 62,7% |

Estas frequências descrevem as partidas de cada política, cujas trajetórias do marcador podem diferir. O contraste emparelhado na vitória final mede diretamente o efeito de utilizar o marcador no algoritmo.

## Decisões contrafactuais emparelhadas

Usou-se a semente independente 2032 e 1 200 partidas iniciais entre B e C. Selecionou-se aleatoriamente, por índice e por comparação, no máximo uma decisão pública onde os perfis em causa discordavam entre apostar e passar. Repetiram-se a mesma distribuição, o mesmo estado de leilão e a mesma continuação, alterando uma única decisão e voltando às políticas de referência B/C após essa ação. A resposta dos rivais pode mudar e o autor da decisão pode ser ultrapassado no leilão ou voltar a licitar depois de passar.

| Discordância | Casos | Vitória após apostar | Vitória após passar | Diferença apostar − passar (IC 95%) |
|---|---:|---:|---:|---|
| B vs C | 1 193 | 31,68% | 30,76% | +0,92 pp [−0,25; +2,18] |
| P vs P0 | 1 145 | 30,04% | 29,43% | +0,61 pp [−0,52; +1,83] |

Seguir a recomendação P em vez da P0 nos segundos casos produziu +0,26 pp [−0,96; +1,48]. Uma única alteração num leilão de uma partida que continua com B/C tem efeito pequeno e estimativas imprecisas. Nos casos em que o apostador manteve exatamente o valor proposto, a probabilidade prevista e a observada foram 51,93% e 52,98% (319 casos B/C), e 36,81% e 37,60% (242 casos P/P0). É uma verificação adicional condicionada a ganhar o leilão, com amostra reduzida. A experiência principal testa a política durante toda a partida e fornece evidência mais direta sobre a sua eficácia global.

## Reprodução e consulta de limiares

O modelo treinado encontra-se em `modelo_licitacao.json`, as partidas completas avaliadas em `resultados_marcador.json` (por observação focal: índice, mesa de adversários, perfil, lugares, lugar focal, presença com vitória e vitória isolada), e a comparação de decisões em `resultados_contrafactuais.json`.

```sh
python -B -m unittest -v
python -B experiencia_marcador.py treinar --modelo modelo_novo.json
python -B experiencia_marcador.py avaliar --modelo modelo_novo.json --saida resultados_novos.json
python -B experiencia_marcador.py contrafactual --modelo modelo_novo.json --grupos 1200 --saida contrafactual_novo.json
python -B experiencia_marcador.py consulta --pontos 3 7 3 --nota 65 --atual 54 --q 0.6
python -B sueca_ha.py --agentes HA-P HA-B HA-C --partidas 500 --seed 2033 --rodar
```

Na consulta, a ordem do marcador é (próprio jogador, líder da aposta, outro rival). Omitir `--atual` simula a decisão de abertura. Por defeito, q é estimado pelo modelo a partir da nota e do escalão, e pode ser fixado com `--q` para estudar cenários. A consulta apresenta a probabilidade de sucesso a solo, o limiar e o valor da partida para cada início de escalão legal e para a menor aposta legal. Os 20 testes passaram e as referências HA 1.0 foram reproduzidas.

HA-P foi o perfil mais eficaz nesta avaliação contra HA-B e HA-C. O estudo sustenta a utilidade de uma licitação dependente do marcador e das probabilidades de sucesso. As estimativas dependem da qualidade do jogo HA, da amostra de desenvolvimento e da aproximação do valor de passar e da continuação da partida.

