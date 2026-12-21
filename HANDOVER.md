# Sueca Nuggers | Continuação da experiência

**21 de dezembro de 2026 · José Matos · HA 1.0 · Português de Portugal**

O objetivo é estudar o equilíbrio deste jogo original para três pessoas, em particular quando vale a pena assumir a aposta em vez de jogar em dupla. Já existe um motor funcional, com agentes aleatórios e um agente heurístico. A próxima experiência proposta é comparar estilos de licitação entre agentes de competência semelhante.

## Retomar em cinco minutos

1. Extrair o ZIP. O caminho pretendido pelo José é `C:\josem\dev\sueca-n`. A sessão anterior só teve acesso ao ambiente Linux. A extração no Windows ficou por confirmar. Se já existir uma cópia local, verificar alterações antes de substituir ficheiros.
2. Ler `Sueca_Nuggers.md` para as regras e `LEIA-ME.md` para os pesos e a metodologia. O PDF contém o regulamento para consulta. O guia de execução desse regulamento descreve o motor aleatório original.
3. Usar **`sueca_ha.py`** como base de desenvolvimento. É autónomo e inclui as políticas aleatórias. Preservar `sueca_nuggers.py` para reproduzir o primeiro simulador. Ambos funcionam com Python 3.10+ sem pacotes externos.
4. Na pasta extraída, correr os comandos seguintes. Usar um nome de registo que ainda não exista.

```sh
python -m unittest -v
python sueca_ha.py --partidas 1 --seed 42 --registo revisao.jsonl
python sueca_ha.py --partidas 1000 --seed 2027
```

Os 15 testes de `test_ha.py` passaram na preparação deste pacote. Em CPython 3.12.16, comparar a segunda execução com `exemplo.jsonl`. Na primeira ronda, B aposta 67, escolhe espadas, soma 88 e perde 10 com o 7 de copas. Ganha a ronda com 78 e recebe 3 pontos. A terceira execução corresponde a `iguais.json`.

## Regras confirmadas pelo autor

- Baralho de 40 cartas. Força decrescente de A, 7, K, J, Q, 6, 5, 4, 3, 2. Pontos de 11, 10, 4, 3, 2 e zero nas demais. Naipes C, E, O, P para copas, espadas, ouros e paus.
- Distribuir dez cartas a cada jogador, uma de cada vez, no sentido contrário ao dos ponteiros do relógio. O distribuidor roda. Sobram dez cartas em ordem fixa.
- Qualquer jogador pode abrir. Aceitar inteiros de 45 a 115, com aumentos de pelo menos 1 e saltos livres. Passar não elimina o jogador. Duas passagens consecutivas após uma aposta encerram o leilão. Se todos passarem sem aposta, sortear quem assume 45.
- O apostador anuncia o trunfo antes de escolher de uma vez 0 a 3 descartes. Compra igual número de cartas do topo. Depois de k trocas, a carta especial é a de posição k + 1 no monte original, contando a partir de 1.
- O apostador abre a primeira das dez vazas. É obrigatório assistir quando possível. Sem o naipe de saída, qualquer carta é legal. Ganha o trunfo mais forte ou, na sua ausência, a carta mais forte do naipe de saída. O vencedor abre a seguinte.
- B é a aposta e T a soma das vazas do apostador. Se T = B, o Bullseye dá vitória imediata **na ronda**, sem bónus e sem revelar o topo. Se T < B, somar o valor da carta. Se T > B, subtrair. A correção é obrigatória e única. Atingir ou ultrapassar B após a correção dá vitória.
- Prémio por vencedor de `1 + (B - 45) // 10`. Só o apostador pontua se ganhar. Se perder, cada defensor recebe o prémio integral. Ninguém perde pontos. Atualizar os três marcadores em simultâneo. Aos 10 ou mais termina a partida. Se ambos os defensores chegarem à meta, partilham a vitória mesmo com totais diferentes.

O motor sorteia uniformemente o primeiro distribuidor e quem abre cada leilão. O jogador seguinte ao distribuidor recebe a primeira carta. São convenções para simulação.

## Onde intervir

| Código em sueca_ha.py | Função |
|---|---|
| avaliar, planos, escolher_trunfo | Avaliar a força da mão nos quatro naipes e escolher o melhor |
| licitar, leilao | Definir um teto, considerar escalões e marcador, passar ou subir |
| escolher_descartes | Avaliar até 176 conjuntos. Preservar cartas fortes e favorecer vazios |
| Vista.memoria, jogar, sucesso | Inferir faltas de naipe, estimar cortes, apoiar o parceiro e ponderar o alvo |
| ronda, partida, simular | Aplicar regras, gerir sementes, recolher resultados e rodar lugares |

Os pesos do HA foram definidos manualmente. A aproximação perto do alvo trata todas as cartas desconhecidas como equiprováveis para o topo e avalia o efeito imediato da vaza. Não antecipa todas as jogadas futuras. O HA não faz aprendizagem nem pesquisa Monte Carlo.

**Preservar a informação privada.** As decisões devem usar só a mão própria, descartes próprios e informação pública disponível nessa altura. O JSONL completo contém as três mãos, as notas e os tetos privados. Destina-se apenas à análise posterior. Não entregar a semente, o monte, os descartes do adversário ou o registo completo ao agente.

## Resultados de referência

CPython 3.12.16, semente 2027, 5 000 partidas e 34 380 rondas. RA designa a política `curta`, que passa com probabilidade 0,5 quando pode apostar e escolhe entre os dez valores legais mais baixos. A política `uniforme` é outra referência. Usar o mesmo motor ao comparar agentes porque a geração aleatória mudou entre versões.

| Ficheiro | Lugares iniciais | Partidas | Rondas | Aposta média | HA ganha a solo | RA ganha a solo |
|---|---|---:|---:|---:|---:|---:|
| iguais.json | HA HA HA | 1 000 | 8 661 | 53,94 | 56,64% | — |
| controlo.json | curta curta curta | 1 000 | 5 282 | 62,82 | — | 11,32% |
| mistos.json | HA curta curta | 1 500 | 9 340 | 56,96 | 80,30% | 8,69% |
| dupla.json | HA HA curta | 1 500 | 11 097 | 54,77 | 72,20% | 5,65% |

A taxa a solo é condicional às rondas em que o agente foi apostador, incluindo apostas forçadas. Em mistos.json o HA ganhou 1 280 partidas sozinho, partilhou 166 vitórias e perdeu 54. Os 96,4% incluem empates. As mesas mistas usam 500 índices e três rotações com distribuições comuns. Os comandos completos constam do LEIA-ME.

Estas experiências mostram uma vantagem face aos agentes aleatórios. Ainda não isolam o efeito de licitar, escolher trunfo, descartar ou jogar. Os 56,64% entre HA também refletem a seleção das mãos que chegam a vencer o leilão.

## Próxima experiência proposta, por implementar

**Pergunta** — Mantendo a competência nas vazas constante, que estilo de licitação maximiza a probabilidade de vencer a partida?

1. Preservar o HA atual como HA-B (equilibrado) e manter o nome HA como alias. Acrescentar HA-C (conservador), HA-A (agressivo) e HA-D (prefere defender). A primeira comparação deve variar apenas o leilão. Para distinguir HA-D de HA-C, testar uma maior propensão para passar depois de já existir uma aposta. Definir e registar os parâmetros antes da avaliação. Estes perfis e pesos ainda não foram aprovados pelo José.
2. Rever todas as verificações literais de HA no motor, incluindo o cálculo de notas, licitação, escolha de trunfo, troca e jogo. Adicionar testes para garantir que nenhum perfil usa acidentalmente decisões aleatórias. Confirmar que HA-B reproduz a referência para a mesma semente.
3. Comparar primeiro cada variante com dois HA-B nos mesmos lugares e distribuições. Depois testar mesas com três perfis distintos. A opção actual `--rodar` só gera três rotações cíclicas. Com três perfis distintos incluir também a ordem inversa para cobrir as seis permutações.
4. Separar sementes de desenvolvimento e avaliação. Guardar versão, parâmetros, lugares e índice da partida. Ao calcular intervalos de confiança, reamostrar grupos de partidas com a mesma distribuição, mantendo juntas as rotações correspondentes.
5. Reportar vitórias individuais, partilhadas e derrotas por partida, frequência de licitação, contratos ganhos, prémio médio e resultados por escalão. Separar apostas forçadas das voluntárias. Uma taxa de sucesso a solo elevada pode resultar de aceitar apenas mãos excecionais. Para comparar a decisão de passar ou subir diretamente, repetir o mesmo estado de leilão com cada alternativa e manter fixas as políticas seguintes.
6. Só depois ponderar agentes Monte Carlo e aprendizagem por autojogo. Não alterar as regras durante a comparação de estratégias.

## Mensagem para iniciar a nova conversa

> Lê o HANDOVER.md e o LEIA-ME.md do projeto Sueca Nuggers. Confirma que os testes passam e que consegues reproduzir a referência. Vamos continuar com a experiência de estilos de licitação. Preserva o HA atual como controlo, explica os parâmetros escolhidos e compara os perfis em partidas emparelhadas. Mantém as regras e a informação privada de cada jogador.

## Atualização — experiências 1.1 e 1.2 concluídas

O início/continuação deste ficheiro descreve o estado original do HA 1.0, antes da implementação dos perfis. A experiência 1.1 está documentada no LEIA-ME.md e em resultados_licitacao.json (8 800 partidas). A experiência 1.2 está descrita em EXPERIENCIA_MARCADOR.md. Foram avaliadas 27 200 partidas distintas: o HA-P, modelo probabilístico que utiliza o marcador real, foi o melhor entre os perfis testados contra HA-B e HA-C. Contra um B e um C atingiu 44,50% de vitórias, +4,73 pp face ao mesmo modelo com marcador congelado (HA-P0). O HA-M intermédio atingiu 38,42%. O modelo e dados estão preservados em modelo_licitacao.json, resultados_marcador.json e resultados_contrafactuais.json, com sementes 2029 a 2032. O comando `python experiencia_marcador.py consulta --pontos 3 7 3 --nota 65 --atual 54 --q 0.6` consulta os limiares da aposta. O agente está disponível diretamente com `--agentes HA-P HA-B HA-C`. Foram confirmados os 20 testes e as referências originais.

## Atualização — experiência 1.3 concluída

Ver EXPERIENCIA_LIMIARES.md para a análise completa. A grelha estima a probabilidade de vitória para cada um dos 1 000 marcadores com 5 000 distribuições comuns. Foram ainda realizadas 100 000 partidas completas, incluindo 50 000 para observar 1 083 668 decisões, 8 368 307 propostas representativas e todos os marcadores. Em 15 000 pares, a nova estimativa do valor do marcador e de passar teve uma taxa de vitória essencialmente igual à do HA-P de referência. A consulta de qualquer estado está disponível em `python experiencia_limiares.py consulta --pontos 7 3 3 --nota 65 --atual 54 --passagens 1`. Foram preservados os modelos, o registo comprimido e os resumos detalhados.
