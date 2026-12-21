# Sueca Nuggers — experiência comparativa de desempate (`todos` vs. `maior`)

## Regra avaliada

Na versão 1.0 (`--desempate todos`), quando algum jogador atinge 10 pontos de partida, todos os jogadores com 10 ou mais pontos vencem — permitindo vitórias partilhadas mesmo com totais diferentes (por exemplo, `4–10–11` termina em empate entre o 2.º e o 3.º).

A variante parametrizada (`--desempate maior`) mantém a regra de ninguém perder pontos e o fim da partida assim que `max(pontos) >= 10`, mas declara vencedor(es) apenas quem atingir a **pontuação máxima** (`pontos[j] == max(pontos)`). Assim, `4–10–11` dá vitória isolada ao jogador com 11; o empate só ocorre quando os dois defensores chegam à meta com o mesmo total (ex.: `4–10–10`).

## Protocolo

Semente de avaliação independente `2038`, com distribuições comuns emparelhadas entre as duas regras e criação de políticas a partir de `modelo_licitacao.json`:

1. **Análise estrutural do modelo:** cálculo exato de `V(s)` nos 1 000 marcadores `(0..9)^3` e dos limiares `p_min` em cenários críticos.
2. **Mesas homogéneas emparelhadas:** 1 000 partidas por composição (`3× HA-B`, `3× HA-C`, `3× curta` e `3× HA-P`).
3. **Competição de perfis contra `HA-B + HA-C`:** 800 grupos × 6 permutações = 4 800 presenças por perfil (`HA-B`, `HA-C`, `HA-M`, `HA-P0`, `HA-P`), além do contraste `HA-P_v1` (política da regra `todos` avaliada sob a regra `maior`). Intervalos de confiança de 95% via bootstrap emparelhado de 5 000 reamostragens por grupo.

## 1. Impacto no valor do marcador `V(s)` e nos limiares

Com a regra `maior`, `V(0, 0, 0)` desce de **36,19%** para **34,72%** (−1,47 pp), refletindo a eliminação dos empates assimétricos. Em 900 dos 1 000 estados `V(s)` diminui (média −1,39 pp, mediana −1,29 pp); nos 100 estados em que o jogador próprio tem 9 pontos, `V(s)` mantém-se idêntico (a partir de 9, ninguém pode superá-lo numa ronda defensiva).

As maiores quedas ocorrem quando o próprio está a 8 e pelo menos um rival está a 9:

| Marcador `(próprio, rival 1, rival 2)` | `V` (`todos`) | `V` (`maior`) | Diferença |
|---|---:|---:|---:|
| `(8, 9, 9)` | 25,56% | 13,79% | −11,77 pp |
| `(8, 7, 9)` | 35,91% | 28,41% | −7,50 pp |
| `(8, 6, 9)` | 37,63% | 30,16% | −7,47 pp |
| `(8, 4, 9)` | 38,79% | 31,37% | −7,41 pp |

Nos limiares de licitação (com `q = 60%` para o líder da aposta atual):

| Cenário `(próprio, líder, outro)` | Aposta atual → proposta | `p_min` (`todos`) | `p_min` (`maior`) |
|---|---|---:|---:|
| `0–0–0` | 54 → 55 | 43,2% | 42,9% |
| `7–3–3` | 54 → 55 | 54,3% | 54,4% |
| `3–7–3` | 54 → 55 | 34,0% | 33,1% |
| `8–8–3` | 54 → 55 | 52,1% | 47,7% |
| `9–3–3` | 54 → 55 | 69,2% | 69,2% |
| **`8–4–9`** (líder a 4 aposta 2 pts) | 55 → 56 | **62,6%** | **18,1%** |
| `8–4–9` (líder a 4 aposta 1 pt) | 54 → 55 | 23,1% | 18,6% |
| `9–4–8` (líder a 4 aposta 2 pts) | 55 → 56 | 82,1% | 82,1% |
| `8–4–8` (líder a 4 aposta 2 pts) | 55 → 56 | 72,4% | 71,2% |

Em **`8–4–9`** perante uma aposta de 2 pontos do jogador com 4, passar sob `todos` dava 62,6% de probabilidade de vencer a partida (porque a derrota do apostador gera `10–4–11`, vitória partilhada). Sob `maior`, a derrota do apostador faz o jogador com 8 perder para o de 9, derrubando `V_passar` para 18,1% e o limiar de sobrelicitação em **−44,5 pp**.

## 2. Efeito nas mesas homogéneas (1 000 partidas emparelhadas)

| Mesa | Empates (`todos`) | Empates (`maior`) | Redução relativa | Mudou vencedor | Partidas com dilema defensivo (`maior`) |
|---|---:|---:|---:|---:|---:|
| `3× HA-B` | 10,2% | 4,4% | −56,9% | 5,8% | 9,8% (1,19% rondas) |
| `3× HA-C` | 7,4% | 3,4% | −54,1% | 4,0% | 7,8% (0,64% rondas) |
| `3× curta` | 30,7% | 11,3% | −63,2% | 19,4% | 19,8% (3,75% rondas) |
| **`3× HA-P`** | **57,8%** | **17,5%** | **−69,7%** | **53,0%** | **52,4%** (5,99% rondas) |

*Dilema defensivo* designa uma ronda em que os dois defensores têm pontuações diferentes e ambos atingem ≥ 10 se o apostador perder — isto é, sob `maior`, o defensor atrasado **perde a partida se a defesa derrotar o apostador**.

O efeito em `3× HA-P` é particularmente marcante: sob `todos`, três agentes otimizadores de vitória-com-empate atingiam 57,8% de empates (43,9% desiguais e 13,9% iguais). Com `maior`, os empates caem para 17,5%, a aposta média sobe de 54,31 para 56,17 e a duração média baixa de 9,42 para 9,03 rondas.

## 3. Desempenho dos perfis contra `HA-B + HA-C` (4 800 presenças por perfil)

Inclui-se a **vitória ponderada** (`isoladas + 0,5 × partilhadas`), cuja soma nos três jogadores é exatamente 100% em ambas as regras.

### Regra `todos` (v1.0)

| Perfil | Vitória total | Isoladas | Partilhadas | Ponderada | Aposta média |
|---|---:|---:|---:|---:|---:|
| `HA-B` | 36,65% | 30,56% | 6,08% | 33,60% | 52,88 |
| `HA-C` | 37,79% | 29,40% | 8,40% | 33,59% | 50,09 |
| `HA-M` | 37,81% | 30,83% | 6,98% | 34,32% | 51,60 |
| `HA-P0` | 40,73% | 33,04% | 7,69% | 36,89% | 49,89 |
| `HA-P` | 44,44% | 35,65% | 8,79% | 40,04% | 50,88 |

### Regra `maior` (nova)

| Perfil | Vitória total | Isoladas | Partilhadas | Ponderada | Aposta média |
|---|---:|---:|---:|---:|---:|
| `HA-B` | 34,96% | 32,23% | 2,73% | 33,59% | 52,88 |
| `HA-C` | 35,67% | 31,56% | 4,10% | 33,61% | 50,09 |
| `HA-M` | 35,90% | 32,60% | 3,29% | 34,25% | 51,60 |
| `HA-P0` | 38,42% | 35,17% | 3,25% | 36,79% | 49,90 |
| `HA-P` | 42,04% | 38,27% | 3,77% | 40,16% | 51,21 |
| `HA-P_v1` | 42,08% | 38,29% | 3,79% | 40,19% | 50,88 |

### Diferenças emparelhadas (IC 95%)

| Comparação | `todos` (total) | `maior` (total) | `maior` (ponderada) |
|---|---:|---:|---:|
| `HA-C − HA-B` | +1,15 pp [−0,23; +2,56] | +0,71 pp [−0,65; +2,08] | +0,02 pp [−1,26; +1,31] |
| `HA-M − HA-B` | +1,17 pp [+0,06; +2,25] | +0,94 pp [−0,15; +2,00] | +0,66 pp [−0,39; +1,71] |
| `HA-P0 − HA-B` | +4,08 pp [+2,73; +5,42] | +3,46 pp [+2,15; +4,75] | +3,20 pp [+1,91; +4,48] |
| `HA-P − HA-B` | +7,79 pp [+6,42; +9,17] | +7,08 pp [+5,71; +8,46] | +6,56 pp [+5,25; +7,90] |
| `HA-P − HA-C` | +6,65 pp [+5,31; +7,92] | +6,38 pp [+5,06; +7,62] | +6,54 pp [+5,32; +7,72] |
| `HA-P − HA-P0` | +3,71 pp [+2,67; +4,77] | +3,62 pp [+2,58; +4,67] | +3,36 pp [+2,36; +4,34] |
| `HA-P − HA-P_v1` | — | −0,04 pp [−0,56; +0,50] | −0,03 pp [−0,52; +0,47] |

### Síntese das conclusões

1. **Redução expressiva dos empates sem distorção do equilíbrio:** as vitórias partilhadas caem para menos de metade em todos os perfis (−3,35 a −5,02 pp), as vitórias isoladas aumentam em todos (+1,7 a +2,6 pp), e a vitória ponderada (`maior − todos`) é estatisticamente nula para todos os cinco perfis (entre −0,09 e +0,11 pp).
2. **Hierarquia robusta:** o `HA-P` continua claramente superior (`+7,08 pp` sobre `HA-B`, `+6,38 pp` sobre `HA-C`, `+3,62 pp` sobre `HA-P0`). A pequena vantagem total de `HA-C` sobre `HA-B` atenua-se (+1,15 → +0,71 pp) porque `HA-C` dependia mais de empates defensivos.
3. **Adaptação do `HA-P` contra `B+C` vs. em mesas `3× HA-P`:** contra `HA-B + HA-C`, adaptar `V(s)` à regra `maior` não deu ganho mensurável face ao `HA-P_v1` (−0,04 pp), já que o dilema defensivo surge em apenas 1,59% das rondas (14,81% das partidas) e as transições do modelo continuam baseadas na amostra original. Já em `3× HA-P`, onde o dilema surge em 52,4% das partidas, a regra transforma substancialmente a dinâmica final.
4. **Nota sobre o jogo de vazas:** o motor `HA 1.0` assume cooperação incondicional entre os dois defensores. Sob `maior`, nos ~10%–52% de partidas com dilema defensivo, um jogador humano (ou um agente avançado) pode ter incentivo para **não** derrotar o apostador quando está atrás do seu parceiro de defesa.

## Reprodução e utilização

```sh
python -B -m unittest -v
python -B sueca_ha.py --partidas 1000 --seed 2038 --desempate maior
python -B experiencia_marcador.py consulta --desempate maior --pontos 8 4 9 --nota 65 --atual 55 --q 0.6
python -B experiencia_desempate.py --workers 8 --saida resultados_desempate_novo.json
```
