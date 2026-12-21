# Sueca Nuggers | Agentes heurísticos HA 1.0

A versão HA é autónoma. Funciona com Python 3.10 ou superior, sem instalar pacotes. Mantém as regras da versão 1.0 e acrescenta decisões determinísticas e registo das partidas. Para correr os exemplos, abrir um terminal na pasta que contém o ficheiro sueca_ha.py.

## Primeira partida

```sh
python sueca_ha.py --partidas 1 --seed 42 --registo minha_partida.jsonl
python -m unittest -v
```

Usar um nome novo para cada registo. O ficheiro exemplo.jsonl mostra a partida deste comando em CPython 3.12.16. Cada linha contém uma ronda completa. A saída do terminal resume a experiência. Sem argumentos jogam-se 100 partidas com três HA.

Na primeira ronda do exemplo, B tem 6C, 5O, 7E, 4E, AC, AE, 6E, 2C, 5E e 2O. Os naipes recebem 53, 71, 48 e 50 pontos heurísticos, respetivamente para copas, espadas, ouros e paus. A passa. B abre com 65, C sobe para 66 e B acaba por ganhar o leilão com 67. B escolhe espadas, descarta 5O, 2C e 2O, fica sem ouros e recebe 2E, JE e KC. Começa pelo ás e pela bisca de espadas. Soma 88, perde 10 com o 7C e ganha 3 pontos de partida.

Os códigos usam a figura seguida do naipe. A, 7, K, J e Q designam ás, bisca, rei, valete e dama. Os naipes C, E, O e P designam copas, espadas, ouros e paus.

## Como decide o HA

Os pesos foram escolhidos à mão. Cada decisão é calculada a partir da informação disponível no momento. Estes valores não são probabilidades calibradas nem estimativas obtidas por treino.

### Leilão e trunfo

A função `avaliar` testa cada naipe como trunfo. Para k trunfos começa em 6 + 6k + 2 × max(0, k − 3). Soma 9 pelo ás de trunfo, 7 pela bisca, 3 pelo rei, 1,5 pelo valete e 1 pela dama. Em cada outro naipe soma os seguintes valores.

| Situação | Bónus |
|---|---:|
| Sem cartas | Menor de k e 4 |
| Ás com até três cartas no naipe, contando o ás | 11 |
| Ás com quatro ou mais cartas | 9 |
| Bisca com ás | 8 |
| Bisca sem ás, acompanhada / isolada | 4 / 1 |
| Rei com ás ou bisca | 2 |

O HA escolhe o naipe com maior nota. Em caso de igualdade usa a ordem C, E, O, P. Para o teto da aposta, subtrai 3 à nota máxima, acrescenta 4 se um rival tiver pelo menos 8 pontos e o HA menos de 8, arredonda para baixo e limita a 115.

Se a menor aposta legal exceder o teto, passa. Se puder chegar aos 10 pontos, escolhe a menor aposta dentro do teto que o permita. Caso contrário escolhe o maior início de escalão legal com pelo menos 3 pontos de folga face ao teto, ou a menor aposta legal quando não houver esse escalão. A heurística de urgência pode aumentar o risco de entregar a vitória aos defensores.

### Trocas

`escolher_descartes` percorre as possibilidades de trocar 0, 1, 2 ou 3 cartas, num total de 176. Elimina cedo as que, mesmo com todos os bónus possíveis, não podem melhorar a melhor opção. Preserva trunfos, ases e biscas. Favorece cartas baixas e naipes que possa esgotar para cortar. Penaliza deixar uma bisca isolada. A mão sem trocas parte de zero. Só troca quando encontra uma melhoria. A escolha ocorre antes de receber as cartas do monte.

### Vazas

A função `jogar` só recebe uma `Vista`. Esta contém a mão do jogador, os seus próprios descartes, o apostador, a aposta, o trunfo, as jogadas públicas e o total do apostador. Não inclui as cartas dos parceiros ou adversários, o baralho nem a semente.

- Ao abrir, o HA procura cartas dominantes. No ataque tenta retirar os trunfos adversários. Na defesa favorece saídas que permitam ao parceiro cortar.
- Em segundo lugar estima o risco de perder a vaza com base nas cartas superiores ainda desconhecidas, na possibilidade de corte e nas faltas de naipe observadas.
- Em último lugar sabe quem ganhará a vaza para cada carta legal. Tenta poupar cartas fortes e carregar o parceiro.
- Quando o total do apostador está entre B − 11 e B + 10, avalia o efeito imediato da vaza na hipótese de cumprir a aposta. Supõe que cada carta desconhecida tem a mesma hipótese de ser a carta do topo e dá mais peso a este efeito nas últimas vazas. A defesa aplica a preferência inversa. O Bullseye só se confirma no fim das dez vazas.

A avaliação é local. Não antecipa sequências completas nem modela as intenções dos outros jogadores. O campo `motivos` é uma etiqueta resumida da ação escolhida. O registo inclui dados privados para análise posterior e não deve ser entregue aos agentes.

## Reproduzir as comparações

```sh
python sueca_ha.py --partidas 1000 --seed 2027
python sueca_ha.py --partidas 1000 --seed 2027 --agentes curta curta curta
python sueca_ha.py --partidas 500 --seed 2027 --agentes HA curta curta --rodar
python sueca_ha.py --partidas 500 --seed 2027 --agentes HA HA curta --rodar
```

Os quatro resumos em JSON são iguais.json, controlo.json, mistos.json e dupla.json, pela ordem dos comandos. A opção --rodar executa três configurações cíclicas por partida pedida. As três rotações de um mesmo índice usam as mesmas distribuições por ronda e lugar. Logo, as 1 500 partidas de cada comparação mista formam 500 grupos de três. Os lugares não são observações independentes.

A política curta passa metade das vezes quando existe aposta legal e, se apostar, escolhe entre os dez valores legais mais baixos. A política uniforme sorteia entre passar e cada aposta legal. Ambas escolhem trunfo, quantidade de trocas, descartes e cartas legais ao acaso. As políticas aleatórias mantêm o comportamento da versão anterior, mas os fluxos de aleatoriedade agora estão separados por ronda e jogador. A mesma semente não recria os baralhos da versão anterior.

| Mesa | Partidas | Rondas | Aposta média | Vitórias do apostador HA | Vitórias do apostador curta |
|---|---:|---:|---:|---:|---:|
| 3 HA | 1 000 | 8 661 | 53,94 | 56,64% | — |
| 3 curta | 1 000 | 5 282 | 62,82 | — | 11,32% |
| 1 HA e 2 curta | 1 500 | 9 340 | 56,96 | 80,30% | 8,69% |
| 2 HA e 1 curta | 1 500 | 11 097 | 54,77 | 72,20% | 5,65% |

A percentagem a solo divide as rondas ganhas como apostador pelas rondas em que a política ficou com a aposta, incluindo as forçadas. A percentagem com vitória divide as vitórias isoladas e partilhadas pelas presenças individuais dessa política. Se dois jogadores empatarem, ambos contam como vencedores. O campo vencedores identifica lugares e não tipos de agente.

O HA único ganhou sozinho 1 280 partidas, partilhou 166 vitórias e perdeu 54. Esta comparação mede a vantagem sobre jogadores aleatórios. Mistura a capacidade de selecionar mãos, apostar, trocar e jogar. Não isola a contribuição de cada uma e não permite inferir a taxa de vitória contra humanos.

## Experiência de licitação 1.1 — quatro perfis

Os quatro perfis partilham a avaliação da mão, escolha do trunfo, descartes e jogo de cartas do HA 1.0. O identificador `HA` continua a designar o perfil equilibrado `HA-B`.

O teto é `min(115, int(nota - desconto - desconto_disputa + urgencia))`, em que o desconto de disputa só se aplica quando já existe uma aposta. A urgência continua a valer 4 quando um rival tem pelo menos 8 pontos e o próprio jogador tem menos de 8. Para saltar voluntariamente um escalão, exige-se uma reserva face ao teto. As regras para tentar fechar a partida continuam comuns.

| Perfil | Desconto | Reserva para salto | Desconto de disputa |
|---|---:|---:|---:|
| HA-B (equilibrado) | 3 | 3 | 0 |
| HA-C (conservador) | 8 | 5 | 0 |
| HA-A (agressivo) | −2 | 0 | 0 |
| HA-D (defensivo) | 3 | 3 | 10 |

Parâmetros definidos antes da avaliação. A semente 303 serviu para verificar a execução do protocolo, sem ajustar os perfis. A semente 2027 serve para verificar a referência HA 1.0 e a 2028 para avaliar os perfis.

```sh
python -B -m unittest -v
python -B experiencia_licitacao.py --seed 2028 --grupos 400 --diretos 200 --workers 6 --saida resultados_novos.json
```

A experiência tem 8 800 partidas distintas. São 400 partidas de controlo, cada uma com três observações por lugar, e 1 200 partidas para cada variante contra dois HA-B (400 índices × 3 lugares). As quatro mesas com três perfis distintos têm 1 200 partidas cada (200 índices × 6 permutações). As distribuições correspondem por índice, ronda e lugar, mesmo quando o leilão ou o fim da partida divergem.

O resultado `resultados_licitacao.json` guarda os parâmetros, a semente, a versão do Python, os índices, a configuração dos lugares, os vencedores, contratos voluntários/forçados, prémios e desempenho por escalão. A métrica principal é a percentagem de presenças com vitória individual ou partilhada. Os intervalos de confiança de 95% da diferença face ao controlo usam 5 000 reamostragens dos 400 índices, mantendo juntas as três observações por lugar.

| Perfil avaliado | Vitórias isoladas | Partilhadas | Derrotas | Vitória total | Diferença face a HA-B (IC 95%) | Contratos por ronda | Sucesso a solo |
|---|---:|---:|---:|---:|---|---:|---:|
| HA-B | 30,67% | 5,33% | 64,00% | 36,00% | referência | 33,33% | 58,81% |
| HA-C | 28,17% | 7,50% | 64,33% | 35,67% | −0,33 pp [−2,67; +2,08] | 24,72% | 68,24% |
| HA-A | 24,17% | 3,50% | 72,33% | 27,67% | −8,33 pp [−10,58; −6,08] | 44,40% | 43,18% |
| HA-D | 26,58% | 6,92% | 66,50% | 33,50% | −2,50 pp [−4,50; −0,50] | 21,78% | 65,13% |

| Mesa de três perfis | HA-B | HA-C | HA-A | HA-D |
|---|---:|---:|---:|---:|
| B, C, A | 46,17% | 44,75% | 26,58% | — |
| B, C, D | 37,58% | 35,92% | — | 35,17% |
| B, A, D | 46,08% | — | 28,42% | 42,83% |
| C, A, D | — | 48,25% | 26,75% | 44,25% |

Nesta comparação, o aumento da frequência e altura das apostas do HA-A não compensou a redução de sucesso a solo. O HA-C seleciona contratos com maior sucesso, mas participa menos como apostador e recebe prémios menores. A sua taxa de vitória em partida é compatível com a do HA-B. O HA-D também ganhou mais contratos proporcionalmente, mas teve uma taxa de vitória em partida inferior à do controlo. Estes resultados dizem respeito aos parâmetros testados, aos adversários heurísticos e à métrica de vitória incluindo empates.

## Experiência de licitação 1.2 — influência do marcador

Ver [EXPERIENCIA_MARCADOR.md](EXPERIENCIA_MARCADOR.md) para a calibração probabilística, limiares em função da aposta e do marcador, e resultados de 27 200 partidas distintas. HA-P, que estima a probabilidade de vencer a partida a partir do marcador real, atingiu 44,50% contra um HA-B e um HA-C, face a 39,77% para a mesma política com o marcador congelado em 0–0–0. A consulta interativa dos limiares está disponível em `experiencia_marcador.py consulta` e o perfil pode ser escolhido com `--agentes HA-P HA-B HA-C` no simulador.

## Experiência de licitação 1.3 — distribuição dos limiares

Consulta o [relatório completo](EXPERIENCIA_LIMIARES.md). Foram simulados todos os 1 000 marcadores com 5 000 distribuições comuns e realizadas 100 000 partidas completas adicionais. A amostra de 50 000 partidas de avaliação observou todos os marcadores e registou 1 083 668 decisões e 8 368 307 alternativas. A mediana do limiar para a menor aposta legal foi 42%, com 50% central entre 37% e 48%. A nova estimativa do valor do marcador/passar não melhorou de forma mensurável o HA-P na comparação emparelhada de 15 000 pares. Os resultados estão em `resultados_limiares.json` e `distribuicoes_marcador.json`.
