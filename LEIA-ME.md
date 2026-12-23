# Sueca Nuggers — Motor de Simulação e Investigação

Estudo computacional e web app jogável do jogo de cartas original **Sueca Nuggers** (3 jogadores, 40 cartas, leilão, trocas 0–3, *Bullseye / Lucky Card / Unlucky Card*, meta aos 10 pontos).

O repositório segue uma **arquitetura em duas vias paralelas (`DEC-11`)**:
* **Via A — Investigação: Simulação, Otimização & Teoria do Jogo (`motor/`, `experiencias/`, `modelos/`, `resultados/`, `artigos/`):** núcleo em **Python 3.10+ sem dependências externas** (stdlib apenas), focado na teoria da Sueca Nuggers, otimização científica de regras (KPIs v2.0), criação de agentes avançados (DAG, `P(T,v)`, PIMC, MCCFR) e descobertas estratégicas.
* **Via B — Web App Jogável (`sueca-nuggers-web/`, v28):** aplicação PWA responsiva em produção (multiplayer MQTT/WSS, contas na nuvem Supabase, modo treino offline, revisão pós-jogo, puzzles e modo Arcade). **Os resultados da Via A informam as escolhas de regras, bots (`models-data.js`) e coaching da Via B**, enquanto o jogo real na app alimenta a investigação com hipóteses e registos `.jsonl`.

---

## Estrutura do Repositório

```text
sueca-n/
├── LEIA-ME.md                    # Este guia (mapa do projeto e comandos principais)
├── ROADMAP.md                    # Plano de evolução v1.0 → v2.0 (Fases 0–5, KPIs, sementes)
├── motor/                        # Núcleo do simulador e modelos (stdlib apenas)
│   ├── sueca_ha.py               # Motor autónomo HA 1.0 + --desempate + --soma-constante
│   ├── licitacao_prob.py         # Modelo probabilístico HA-P / HA-P0 / HA-M
│   ├── dag_equilibrio.py         # Solver retroativo no DAG (S=27->0) + anti-MAD (HA-DAG)
│   ├── modelo_tv.py              # Preditor paramétrico P(T,v) 24 coef. (HA-P2 / HA-P2-DAG)
│   ├── pimc.py                   # Agente PIMC consciente do marcador + solver exato de fim de jogo (Fase 2)
│   ├── regras.py                 # Motor parametrizado de variantes de regras R1–R6 (Fase 3)
│   ├── dag_regras.py             # Solver DAG multi-regras e avaliador dos 5 KPIs (Fase 3)
│   ├── exportar_web.py           # Ponte Investigação → App (gera app/js/models-data.js)
│   └── sueca_nuggers.py          # Simulador aleatório original v1.0 (preservado)
├── experiencias/                 # Scripts reproduzíveis das experiências
│   ├── experiencia_licitacao.py  # Exp. 1.1 — Estilos fixos (B, C, A, D)
│   ├── experiencia_marcador.py   # Exp. 1.2 — Probabilidade e marcador (HA-P) + consulta
│   ├── experiencia_limiares.py   # Exp. 1.3 — Grelha 1 000 marcadores + limiares + consulta
│   ├── experiencia_desempate.py  # Exp. 1.4 — Regra V1a (--desempate todos vs. maior)
│   ├── experiencia_base_hap.py   # Exp. 1.5 (Fase 0) — 100 000 partidas em autojogo 3× HA-P
│   ├── experiencia_dag.py        # Exp. 2.1 (Fase 1) — Soma constante + DAG (HA-DAG)
│   ├── experiencia_tv.py         # Exp. 2.2 (Fase 1) — Preditor P(T,v) (HA-P2 / HA-P2-DAG)
│   ├── experiencia_anatomia.py   # Exp. 2.3 (Fase 1) — Anatomia de partidas e 7 estilos
│   ├── experiencia_pimc.py       # Exp. 3.1 (Fase 2) — PIMC consciente do marcador + dilema 4-8-9
│   ├── experiencia_regras.py     # Exp. 3.2 (Fase 3) — Varridela de regras R1–R6 (Etapas 1 e 2/2B)
│   └── experiencia_regras_pimc.py # Exp. 3.2 (Fase 3) — Validação ouro PIMC-Vaza dos finalistas v2.0
├── tests/                        # Testes unitários (regras, privacidade, modelos)
│   └── test_ha.py
├── modelos/                      # Modelos treinados e grelhas serializadas (JSON)
├── resultados/                   # Resultados imutáveis organizados por experiência
│   ├── referencia_ha1/           # Referências HA 1.0 (seed 2027 e exemplo seed 42)
│   ├── exp1_1_licitacao/
│   ├── exp1_2_marcador/
│   ├── exp1_3_limiares/
│   ├── exp1_4_desempate/
│   ├── fase0_base_hap/
│   ├── exp2_1_dag/
│   ├── exp2_2_tv_hap2/
│   ├── exp2_3_anatomia/
│   ├── exp3_1_pimc/
│   └── exp3_2_regras/
├── docs/                         # Regulamento, relatórios, caderno e decisões
│   ├── CADERNO_EXPERIENCIAS.md   # ★ Registo cronológico completo de todas as experiências
│   ├── DECISOES.md               # ★ Registo de decisões técnicas, metodológicas e de regras
│   ├── NOTAS_ARTIGOS.md          # ★ Mapa de evidências e campos JSON para artigos
│   ├── HANDOVER.md               # Histórico de passagem de testemunho
│   ├── regulamento/              # Sueca_Nuggers.md e Sueca_Nuggers.pdf (v1.0)
│   └── experiencias/             # Relatórios detalhados (Exp. 1.2, 1.3, 1.4 e Fase 0)
├── artigos/                      # Artigos científicos e figuras
│   ├── artigo_v1_short_paper/    # Short paper v1 (5 pp., Exp. 1.0–1.3)
│   ├── artigo_v2/                # Artigo v2 completo (Exp. 1.4, Fase 0, Fase 1 e Anatomia)
│   ├── artigo_v3_pimc/           # Artigo v3 (7 pp., Fase 2: PIMC, escalões altos, Bullseye +1 e 4–8–9)
│   └── artigo_v4_regras_v2/      # Artigo v4 (Fase 3: 62 variantes, Morte Súbita e validação PIMC v2.0)
└── sueca-nuggers-web/            # ★ Via B: Web App v28 (Online MQTT/WSS, Supabase, PWA, Bots)
    ├── app/                      # Ficheiros estáticos prontos a alojar (Vercel / Netlify / Cloudflare)
    ├── verify.html               # Suite de testes JS no browser (37 testes)
    └── COMO_JOGAR_E_PUBLICAR.md  # Guia rápido para jogar e publicar
```

### Por onde começar a ler
* **Jogar no browser (Web App):** [sueca-nuggers-web/COMO_JOGAR_E_PUBLICAR.md](sueca-nuggers-web/COMO_JOGAR_E_PUBLICAR.md) · [sueca-nuggers-web/README.md](sueca-nuggers-web/README.md)
* **Regras do jogo:** [docs/regulamento/Sueca_Nuggers.md](docs/regulamento/Sueca_Nuggers.md)
* **Resumo de todas as experiências feitas:** [docs/CADERNO_EXPERIENCIAS.md](docs/CADERNO_EXPERIENCIAS.md)
* **Porquê de cada decisão:** [docs/DECISOES.md](docs/DECISOES.md)
* **Próximos passos (Fases 1–5):** [ROADMAP.md](ROADMAP.md)
* **Escrever artigos / citar números exatos:** [docs/NOTAS_ARTIGOS.md](docs/NOTAS_ARTIGOS.md)

---

## Comandos Rápidos (a partir da raiz do repositório)

```sh
# 1. Correr todos os testes unitários do motor Python
python -B -m unittest -v

# 2. Exportar modelos treinados para a Web App (modelos/*.json -> app/js/models-data.js)
python -B motor/exportar_web.py --verificar

# 3. Simular uma partida com registo JSONL detalhado
python -B motor/sueca_ha.py --partidas 1 --seed 42 --registo minha_partida.jsonl

# 4. Simular agentes probabilísticos e da Fase 1 (HA-P, HA-DAG, HA-P2, HA-P2-DAG)
python -B motor/sueca_ha.py --agentes HA-P HA-B HA-C --partidas 500 --seed 2033 --rodar
python -B motor/sueca_ha.py --agentes HA-P2-DAG HA-DAG HA-P --partidas 500 --seed 2044 --desempate maior --soma-constante --rodar

# 5. Consultar limiares de licitação num marcador arbitrário
python -B experiencias/experiencia_marcador.py consulta --pontos 8 4 9 --nota 65 --atual 55 --q 0.6 --desempate maior
python -B experiencias/experiencia_limiares.py consulta --pontos 7 3 3 --nota 65 --atual 54 --passagens 1
```

Os códigos das cartas combinam figura e naipe: `A, 7, K, J, Q, 6, 5, 4, 3, 2` e `C, E, O, P` (copas, espadas, ouros e paus). Todos os ficheiros de saída usam criação exclusiva (`open(..., "x")`) para nunca sobrescrever resultados anteriores.

---

## Como decide o agente heurístico base (`HA 1.0`)

Os pesos foram escolhidos à mão e cada decisão utiliza exclusivamente informação disponível no momento, sem acesso às cartas ocultas nem à semente.

### Leilão e trunfo
A função `avaliar` testa cada naipe como trunfo. Para $k$ trunfos começa em `6 + 6k + 2 × max(0, k − 3)`, soma `9, 7, 3, 1.5, 1` por `A, 7, K, J, Q` de trunfo e acrescenta controlo lateral nos restantes naipes:

| Situação (naipe lateral) | Bónus |
|---|---:|
| Sem cartas (falha) | `min(k, 4)` |
| Ás com até 3 cartas / 4 ou mais cartas | `11` / `9` |
| Bisca (7) com Ás | `8` |
| Bisca sem Ás, acompanhada / isolada | `4` / `1` |
| Rei com Ás ou Bisca | `2` |

O teto de aposta é `min(115, int(nota - desconto - desconto_disputa + urgencia))`, onde `urgencia = 4` quando um rival tem ≥ 8 pontos e o próprio < 8:

| Perfil | Desconto | Reserva para salto | Desconto de disputa |
|---|---:|---:|---:|
| `HA-B` (`HA`, equilibrado) | 3 | 3 | 0 |
| `HA-C` (conservador) | 8 | 5 | 0 |
| `HA-M` (intermédio, Exp. 1.2) | 5 | 4 | 0 |
| `HA-A` (agressivo) | −2 | 0 | 0 |
| `HA-D` (defensivo) | 3 | 3 | 10 |

Os agentes `HA-P` e `HA-P0` ([motor/licitacao_prob.py](motor/licitacao_prob.py)) substituem estas regras fixas por uma regressão logística $p(N, B)$ e maximização do valor recursivo do marcador $V(s)$.

### Trocas e vazas
* **`escolher_descartes`:** avalia as 176 combinações de trocar 0 a 3 cartas (com poda antecipada), preservando trunfos, ases e biscas, favorecendo falhas para corte e penalizando biscas isoladas.
* **`jogar` (via `Vista`):** recebe apenas a mão própria, descartes próprios e histórico público. Procura cartas dominantes na abertura, estima risco de corte/falhas em 2.º lugar, carrega o parceiro ou poupa cartas em último lugar, e entre `B − 11` e `B + 10` pondera o impacto imediato da vaza face à carta desconhecida do topo.

---

## Resumo das Experiências Concluídas

Para a tabela completa com sementes, amostras, ICs e conclusões detalhadas, consultar [docs/CADERNO_EXPERIENCIAS.md](docs/CADERNO_EXPERIENCIAS.md).

| Experiência | Foco | Resultado principal | Relatório |
|---|---|---|---|
| **Exp. 1.0** | `HA 1.0` vs. aleatório `curta` (5 000 partidas) | `HA` único vence **96,4%** contra `2× curta` (`80,30%` a solo) | `resultados/referencia_ha1/` |
| **Exp. 1.1** | 4 perfis fixos (8 800 partidas) | `HA-B` (36,0%) ≈ `HA-C` (35,7%) > `HA-D` (33,5%) ≫ `HA-A` (27,7%) | [docs/CADERNO_EXPERIENCIAS.md](docs/CADERNO_EXPERIENCIAS.md) |
| **Exp. 1.2** | Modelo probabilístico + marcador (27 200 partidas) | `HA-P` atinge **44,50%** vs. `B+C` (`+8,73 pp` vs. `B`, `+4,73 pp` vs. `HA-P0`) | [docs/experiencias/EXPERIENCIA_MARCADOR.md](docs/experiencias/EXPERIENCIA_MARCADOR.md) |
| **Exp. 1.3** | Grelha de 1 000 estados + 100 000 partidas | Limiar mediano **42%** (`HA-P vs B+C`); refinamento rendeu `+0,007 pp` | [docs/experiencias/EXPERIENCIA_LIMIARES.md](docs/experiencias/EXPERIENCIA_LIMIARES.md) |
| **Exp. 1.4** | Regra `V1a` (`--desempate maior`, 32 800 partidas) | Empates caem **54%–70%** mantendo equidade ponderada idêntica | [docs/experiencias/EXPERIENCIA_DESEMPATE.md](docs/experiencias/EXPERIENCIA_DESEMPATE.md) |
| **Exp. 1.5 (Fase 0)** | Autojogo `3× HA-P` (100 000 partidas, 8,92M decisões) | Base completa dos 5 KPIs; deteta guerra de `115` (`2,95%` em `maior`) e baixa *Comeback Tension* (`2,8%–3,7%` em `3–8–8`) | [docs/experiencias/EXPERIENCIA_FASE0_HAP.md](docs/experiencias/EXPERIENCIA_FASE0_HAP.md) |
| **Exp. 2.1 (Fase 1)** | Soma constante + DAG retroativo (`HA-DAG`) | `MAE` cai `8,7×–19,3×`; zera `115` em `8–8–9` (`96,5% → 0,0%`); vence **10/10** duelos vs. `HA-P` | [docs/experiencias/EXPERIENCIA_DAG.md](docs/experiencias/EXPERIENCIA_DAG.md) |
| **Exp. 2.2 (Fase 1)** | Preditor paramétrico $P(T, v)$ (`HA-P2` / `HA-P2-DAG`) | 24 coef. + hipergeométrica exata; vence **12/12** duelos; novo recorde vs. `B+C` (`41,80%` / `41,18%`); `115` cai para `0,277%` | [docs/experiencias/EXPERIENCIA_TV_HAP2.md](docs/experiencias/EXPERIENCIA_TV_HAP2.md) |
| **Exp. 2.3 (Fase 1)** | Anatomia de partidas e 7 estilos (seed 2045) | Duração `7,37` rondas (`maior`), `12,26%` de inversões pela última carta, `76,5%` de trocas de 3 cartas úteis e colapso dos estilos fixos contra `2× HA-P2-DAG` | [artigos/artigo_v2/sueca_nuggers_v2.pdf](artigos/artigo_v2/sueca_nuggers_v2.pdf) |
| **Exp. 3.1 (Fase 2)** | `PIMC` consciente do marcador + solver exato (seeds 2050–2055) | `PIMC-Vaza` sobe cumprimento nos escalões `65–85` (`+7,4` a `+16,8 pp`), reduz erros críticos no dilema `4–8–9` e gera `modelo_tv_pimc.json` | [artigos/artigo_v3_pimc/sueca_nuggers_v3_pimc.pdf](artigos/artigo_v3_pimc/sueca_nuggers_v3_pimc.pdf) |
| **Exp. 3.2 (Fase 3)** | Otimização científica de regras v2.0 (62 variantes, >550k + 1 600 `PIMC`) | Descoberta do deadlock de prolongamento e da **Morte Súbita** (`0,0%` empates/impasses); `ms10_full` (`89,1`) e `ms10_menos1` (`88,2`) dobram reviravoltas (`10–12,5%`) e elevam `Skill` (`50–55%`) | [artigos/artigo_v4_regras_v2/sueca_nuggers_v4_regras.pdf](artigos/artigo_v4_regras_v2/sueca_nuggers_v4_regras.pdf) |
