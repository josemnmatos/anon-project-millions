# Sueca Nuggers

**Versão 1.0**

Regulamento para três jogadores e especificação para simulações

## 1. Regras da partida

> Em cada ronda, quem fizer a aposta mais alta joga sozinho contra os outros dois. O apostador tenta atingir o valor anunciado em dez vazas. Se acertar em cheio, ganha de imediato. Caso contrário, uma última carta pode mudar o resultado.

### Objetivo da partida

Cada jogador começa com **0 pontos de partida**. No fim de cada ronda, quem atingir ou ultrapassar **10 pontos** vence. Se os dois defensores atingirem a meta na mesma ronda, empatam em primeiro lugar, mesmo que os seus totais sejam diferentes.

Os **pontos de cartas** servem para avaliar a aposta e recomeçam do zero em cada ronda. Os **pontos de partida** acumulam-se no marcador individual. Uma aposta de 72, por exemplo, vale 3 pontos de partida.

### O baralho de 40 cartas

Cada um dos quatro naipes tem as mesmas dez cartas. A tabela segue a ordem da mais forte para a mais fraca. Entre cartas sem valor, o 6 vence o 5, o 5 vence o 4 e assim sucessivamente.

| Carta | Ás | 7 | Rei | Valete | Dama | 6 | 5 | 4 | 3 | 2 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Código | A | 7 | K | J | Q | 6 | 5 | 4 | 3 | 2 |
| Pontos | 11 | 10 | 4 | 3 | 2 | 0 | 0 | 0 | 0 | 0 |

Os códigos combinam a figura ou o número com o naipe. **C** indica copas, **E** espadas, **O** ouros e **P** paus. Assim, 7O é o sete de ouros e JE é o valete de espadas. Cada naipe vale 30 pontos, num total de 120.

### Preparação e distribuição

Baralham-se as 40 cartas no início de cada ronda. O distribuidor dá uma carta de cada vez no sentido contrário ao dos ponteiros do relógio, até cada jogador ter dez. As dez cartas restantes formam um monte virado para baixo. A ordem do monte mantém-se até ao fim da ronda.

A distribuição roda no mesmo sentido a cada nova ronda. O distribuidor também pode apostar. As equipas formam-se de novo em cada leilão e a dupla joga em conjunto para impedir que o apostador cumpra a aposta.

> **Como consultar este guia.** As três primeiras secções definem as regras. As restantes descrevem as convenções do simulador, uma ronda reproduzível e os testes de implementação.

## 2. Do leilão à primeira carta

A aposta define o objetivo do apostador e o prémio da ronda.

### 1   Fazer uma aposta ou passar

Qualquer jogador pode abrir o leilão. A vez passa no sentido contrário ao dos ponteiros do relógio. A primeira aposta pode ser qualquer número inteiro entre **45 e 115**. Uma nova aposta tem de superar a anterior em pelo menos um ponto, sem ultrapassar 115.

Quem passa pode voltar a apostar se o leilão continuar. Cada nova aposta reinicia a contagem de passagens. **Duas passagens consecutivas após uma aposta** encerram o leilão. Aos 115, os dois adversários só podem passar.

Se os três passarem sem haver uma aposta, sorteia-se um dos três jogadores. Este assume obrigatoriamente a aposta de 45 e o leilão termina.

> **Exemplo.** A passa, B aposta 49, C passa e A aposta 55. B e C passam. A joga sozinho contra B e C, com um objetivo de 55 e um prémio de 2 pontos.

### 2   Determinar o prémio

O prémio depende apenas da última aposta válida. Cada vencedor recebe o valor integral. O total obtido nas vazas ou após a carta final nunca altera o escalão.

| Aposta | Prémio por vencedor | Aposta | Prémio por vencedor |
| --- | --- | --- | --- |
| 45 a 54 | 1 ponto | 85 a 94 | 5 pontos |
| 55 a 64 | 2 pontos | 95 a 104 | 6 pontos |
| 65 a 74 | 3 pontos | 105 a 114 | 7 pontos |
| 75 a 84 | 4 pontos | 115 | 8 pontos |

**Fórmula.** Para uma aposta B, o prémio é 1 + ((B − 45) // 10). Arredonda-se a divisão para baixo. Passar de 54 para 55 aumenta o prémio de 1 para 2 pontos.

### 3   Escolher o trunfo e trocar cartas

O apostador anuncia um dos quatro naipes como trunfo. Em seguida, escolhe de uma só vez entre zero e três cartas da mão e coloca-as de lado. Recebe igual número de cartas do topo do monte, pela ordem em que se encontram. Só o apostador pode trocar.

Os descartes ficam fora do jogo. A carta que ficar no topo do monte só poderá ser revelada após a décima vaza. Se houver três trocas, será a quarta carta do monte original. Sem trocas, será a primeira. O apostador abre a primeira vaza.

## 3. Das vazas ao marcador

A última carta só intervém quando o total das vazas difere da aposta.

### 4   Jogar as dez vazas

Quem abre a vaza pode jogar qualquer carta da mão. Os outros jogam uma carta cada, pela ordem habitual. **É obrigatório assistir**, ou seja, jogar uma carta do naipe de saída sempre que possível. Quem não tiver esse naipe pode jogar qualquer carta, incluindo um trunfo. Não há obrigação de cortar nem de superar uma carta já jogada.

Se houver trunfos na mesa, ganha o trunfo mais forte. Caso contrário, ganha a carta mais forte do naipe de saída. O vencedor recolhe as três cartas e abre a vaza seguinte. A última vaza não dá bónus.

### 5   Resolver a aposta

Após a décima vaza, soma-se o valor das cartas das vazas ganhas pelo apostador. Chame-se **T** a essa soma e **B** à aposta. Quando for preciso revelar o topo do monte, **V** é o valor em pontos dessa carta, independentemente do naipe.

| Condição | Resolução | Ação obrigatória | Total final F |
| --- | --- | --- | --- |
| T = B | Bullseye | O topo fica por revelar. | T |
| T < B | Lucky Card | Revelar e somar o valor. | T + V |
| T > B | Unlucky Card | Revelar e subtrair o valor. | T − V |

> **O apostador ganha se F for igual ou superior a B.** Um Bullseye direto garante a vitória na ronda. Chegar ao valor exato após a correção também dá vitória. Em ambos os casos, paga-se o prémio normal. Nunca se tira uma segunda carta.

Mesmo que a diferença seja superior a 11, revela-se a carta quando T difere de B. Uma carta de valor zero deixa o resultado inalterado. Os descartes e o resto do monte não pontuam.

### 6   Atualizar os três marcadores em simultâneo

Se o apostador ganhar, só ele recebe o prémio. Se perder, cada defensor recebe o prémio completo. Os restantes marcadores mantêm-se. Ninguém perde pontos.

Verificam-se os três totais depois de atribuir todos os pontos. Se ninguém tiver chegado aos 10, o distribuidor muda e inicia-se nova ronda com o baralho completo.

> **Exemplo de empate.** A aposta 75 e perde. Com o marcador inicial (6, 8, 7), B e C recebem 4 pontos cada. A partida termina em (6, 12, 11), com vitória partilhada de B e C.

## 4. Como simular uma partida

Convenções de referência e decisões dos jogadores

> As escolhas desta página permitem repetir uma experiência em computador. Podem mudar entre estudos, desde que se registem as alterações e se respeitem as regras das secções anteriores.

### Estado inicial e informação disponível

**Lugares.** A ordem de jogo é A, B, C, A. Sorteia-se o primeiro distribuidor. O jogador seguinte recebe a primeira carta. Em cada ronda, sorteia-se quem abre o leilão, independentemente do distribuidor. Todos os sorteios entre jogadores são uniformes.

**Baralho.** Antes de baralhar, ordenar os naipes por C, E, O, P e, dentro de cada naipe, as cartas por 2, 3, 4, 5, 6, Q, J, K, 7, A. A posição 0 representa o topo. Dar as posições 0 a 29. Para k trocas, retirar k cartas a partir da posição 30. A carta final ocupa a posição 30 + k.

**Informação pública.** O marcador, o distribuidor, a ordem de jogo, as apostas, o trunfo, o número de trocas e as jogadas são visíveis. Cada jogador conhece a sua mão. Só o apostador conhece os descartes e as cartas recebidas. Nenhuma estratégia pode consultar o monte oculto ou a mão de outro jogador, mesmo que seja seu parceiro.

### Sequência de execução

```
iniciar pontos = [0, 0, 0] e sortear distribuidor
enquanto máximo(pontos) < 10:
    baralhar, distribuir e decidir quem abre o leilão
    obter apostador e aposta B pelo leilão ou pelo sorteio
    anunciar trunfo, descartar k cartas e receber k do topo
    T = 0 e primeiro = apostador
    repetir 10 vezes:
        recolher 3 jogadas legais a partir de primeiro
        primeiro = vencedor da vaza
        se primeiro for o apostador, somar a T o valor da vaza
    obter F pela regra da secção 3 e calcular o prémio de B
    premiar o apostador se F >= B, senão premiar ambos os defensores
    avançar o distribuidor para o lugar seguinte
devolver todos os jogadores com 10 ou mais pontos
```

### Validação de ações

Para cada decisão, apresentar apenas as ações legais. Se uma estratégia externa devolver uma ação inválida, interromper essa execução e registar o estado e a ação. Substituí-la em silêncio alteraria a estratégia em avaliação.

## 5. Uma ronda de princípio a fim

C aposta 72, escolhe espadas e troca uma carta.

A distribui. B recebe a primeira carta, C a segunda e A a terceira. A tabela mostra cada mão na ordem de receção. Para reconstruir o baralho, ler uma coluna de cada vez pela ordem B, C, A e juntar as dez cartas do monte, do topo para o fundo.

| Zona | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| B | 5P | 3C | 3P | 7E | 5C | JC | 7C | 6O | 6C | 4P |
| C | 4E | 2O | 2P | 3E | AC | 7P | 7O | 5E | QO | 6E |
| A | KP | JP | KC | 4O | 6P | 3O | QP | 5O | QE | QC |
| Monte | AE | JE | 2C | AP | JO | AO | 2E | KO | 4C | KE |

**Leilão e troca.** C abre com 72. A e B passam. C anuncia espadas, descarta o 7O e recebe o AE. O JE fica no topo, virado para baixo. O prémio é de 3 pontos.

### Registo das dez vazas

Cada jogada identifica primeiro o jogador e depois a carta. A última coluna acumula apenas os pontos conquistados por C.

| Vaza | 1.ª carta | 2.ª carta | 3.ª carta | Ganha | Valor | Total de C |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | C  ·  2O | A  ·  4O | B  ·  6O | B | 0 | 0 |
| 2 | B  ·  3C | C  ·  AC | A  ·  KC | C | 15 | 15 |
| 3 | C  ·  AE | A  ·  QE | B  ·  7E | C | 23 | 38 |
| 4 | C  ·  4E | A  ·  QC | B  ·  7C | C | 12 | 50 |
| 5 | C  ·  6E | A  ·  QP | B  ·  4P | C | 2 | 52 |
| 6 | C  ·  QO | A  ·  5O | B  ·  5C | C | 2 | 54 |
| 7 | C  ·  7P | A  ·  6P | B  ·  3P | C | 10 | 64 |
| 8 | C  ·  2P | A  ·  KP | B  ·  5P | A | 4 | 64 |
| 9 | A  ·  3O | B  ·  JC | C  ·  3E | C | 3 | 67 |
| 10 | C  ·  5E | A  ·  JP | B  ·  6C | C | 3 | 70 |

**Vaza 9.** A sai a ouros. B já não tem ouros e joga o JC. C também não tem ouros e corta com o 3E. Apesar de valer zero pontos, o trunfo ganha a vaza e C recolhe os 3 pontos do valete.

> **Resultado.** C soma 70 pontos nas vazas. Como 70 é inferior a 72, revela o JE e soma 3. O total final de 73 garante a vitória. O marcador passa de (0, 0, 0) para **(0, 0, 3)**. B distribui na próxima ronda.

## 6. Como correr e validar simulações

Simulador de referência em Python 3.10 ou superior, sem dependências externas

Na pasta do ficheiro **sueca_nuggers.py**, executar o primeiro comando para simular 1 000 partidas. O segundo reproduz a partida da secção 5 e grava uma linha JSON por ronda. Escolher um nome de ficheiro que ainda não exista.

```
python sueca_nuggers.py --partidas 1000 --seed 42
python sueca_nuggers.py --partidas 1 --seed 58558 --politica uniforme --registo r.jsonl
```

### O que os jogadores automáticos fazem

**curta** (predefinida). Se puder apostar, o jogador passa com 50% de probabilidade. Caso aposte, escolhe ao acaso entre os dez valores legais mais baixos, ou entre os que restarem. **uniforme** dá a mesma probabilidade a cada aposta legal e à ação de passar. Se não houver aposta legal, passa sempre.

Em ambas as opções, o trunfo, o número de trocas de 0 a 3, o conjunto a descartar e cada carta legal são escolhidos uniformemente. Estes jogadores servem para testar as regras. Ignoram a força da mão, pelo que as taxas de vitória não estimam o desempenho de jogadores humanos.

### Resultados de referência

Com CPython 3.12.16 e o primeiro comando, as 1 000 partidas deram 5 220 rondas, 576 vitórias do apostador e 661 apostas forçadas. Houve 4 693 Lucky Cards, 501 Unlucky Cards e 26 Bullseyes diretos. O resumo agrupa as vitórias partilhadas em AB, AC e BC.

Para repetir um estudo, guardar a versão do programa e do Python, a política, a semente e o número de partidas. O registo completo contém informação privada e destina-se à análise posterior.

### Casos de teste para uma aposta de 65

| T | Topo | F | Vencedor(es) | Pontos (A, B, C) se A apostar |
| --- | --- | --- | --- | --- |
| 54 | Ás (+11) | 65 | A | (3, 0, 0) |
| 60 | Rei (+4) | 64 | B e C | (0, 3, 3) |
| 65 | Não revelar | 65 | A | (3, 0, 0) |
| 69 | Rei (−4) | 65 | A | (3, 0, 0) |
| 70 | 7 (−10) | 60 | B e C | (0, 3, 3) |
| 75 | 6 (−0) | 75 | A | (3, 0, 0) |

> **Verificações.** As 30 cartas jogadas, os k descartes e as 10 − k cartas do monte após a troca, incluindo a eventual carta revelada, têm de ser distintas e somar 120 pontos. Uma partida dura no máximo 28 rondas. Antes da última, cada jogador pode ter até 9 pontos e cada ronda atribui pelo menos 1 ponto.
