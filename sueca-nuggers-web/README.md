# Sueca Nuggers — Web App (Online + Practice Mode + PWA)

Web app responsiva e instalável (PWA, PC e telemóvel) para jogar **Sueca Nuggers** online entre amigos ou em *Practice Mode* offline contra os bots oficiais treinados na via de investigação do repositório (`motor/`, `modelos/`).

Funciona **sem build step e sem dependências externas de CDN** (HTML/CSS/JS puro + cliente MQTT 3.1.1 nativo sobre WebSocket seguro WSS com failover automático entre 3 brokers + sincronização opcional de contas e presença via Supabase em `cloud.js`).

> **Arquitetura em duas vias (`DEC-11`):** Esta pasta constitui a **Via B (Web App)** do projeto, evoluindo em paralelo com a **Via A (Investigação em `motor/` e `experiencias/`)**. Os resultados da investigação informam as decisões oficiais de regras (v2.0), o *coaching* pós-jogo e os pesos dos bots (`app/js/models-data.js`, gerados via `python -B motor/exportar_web.py`). Ver a **Matriz de Paridade de Regras** em [../ROADMAP.md](../ROADMAP.md).

---

## Estrutura do Projeto

```text
sueca-nuggers-web/
├── app/                         # ★ Pasta publicável (Vercel / Netlify / Cloudflare Pages)
│   ├── index.html               # Entrada principal (Menu, Lobby Online, Mesa, Modais)
│   ├── manifest.webmanifest     # Manifesto PWA instalável
│   ├── sw.js                    # Service Worker offline (cache sueca-nuggers-vN)
│   ├── icons/                   # Ícones PWA (192×192, 512×512)
│   ├── css/styles.css           # Disposição responsiva (PC e telemóvel)
│   ├── css/pixel.css            # Estilo pixel/indie, por cima do styles.css
│   └── js/
│       ├── models-data.js       # Pesos treinados (exportados por motor/exportar_web.py)
│       ├── engine.js            # Motor autoritativo das regras (base sueca_ha.py + regras app + Arcade)
│       ├── bots.js              # Bots oficiais: HA-P2-DAG, HA-DAG, HA-B, HA-C, HA-A
│       ├── review.js            # Revisão pós-jogo estilo Chess.com + gráfico de probabilidade
│       ├── puzzles.js           # Puzzles diários e treino relâmpago
│       ├── net.js               # Practice local + Multiplayer MQTT/WSS (host-authoritative + ECDH)
│       ├── look.js              # Preferências, pixel art das cartas, versos e mesas animadas
│       ├── audio.js             # Músicas e efeitos sonoros (sintetizados, sem ficheiros)
│       ├── ui.js                # Controlador da interface e animações
│       ├── brawl-art.js         # Figuras do baralho secreto (SVG cartoon)
│       ├── chat.js              # Conversa cifrada na sala de espera
│       ├── customize.js         # Janela "Personalizar"
│       ├── falas.js             # Catálogo e deck de falas (teclas 1 a 8)
│       ├── i18n.js              # Dicionário português-inglês
│       ├── conquistas.js        # Catálogo e regras das 40+ conquistas
│       ├── amigos.js            # Amigos, convites e estado online (Supabase + MQTT cifrado)
│       ├── cloud.js             # Contas na nuvem e presença via Supabase (PostgREST + RLS)
│       ├── conta.js             # Contas locais/nuvem, vitórias, histórico, Noite de Sueca e palpites
│       └── perfil.js            # Perfil dos outros jogadores: conquistas, amizade, silenciar, tirar da mesa
├── verify.html                  # Suite de testes automáticos JS
├── serve.ps1                    # Servidor local rápido em PowerShell
├── COMO_JOGAR_E_PUBLICAR.md     # Guia simples para publicar grátis online
└── README.md                    # Este ficheiro
```

---

## Como trabalhar neste projeto no Antigravity

1. Extrai esta pasta e abre-a como **Workspace** no Antigravity (*File → Open Folder*).
2. Para pré-visualizar localmente no browser:
   - Faz duplo clique em `app/index.html` (funciona logo offline para *Practice Mode*), **ou**
   - Com Python instalado, corre `python -m http.server 8765 --bind 127.0.0.1` nesta pasta e abre `http://127.0.0.1:8765/app/`.
3. Para correr os testes automáticos das regras e bots: abre `http://127.0.0.1:8765/verify.html` (ou `verify.html` diretamente no browser) — todos os testes devem aparecer a verde (`PASS`).

## Notas técnicas para colaboradores / agentes

- **Privacidade estrita:** `MatchController.getSanitizedView(viewerSeat)` em `app/js/engine.js` nunca expõe mãos adversárias nem cartas ocultas do monte aos clientes convidados; por defeito `showPoints = false` (pontos das vazas ocultos durante a ronda, como na sueca de mesa).
- **Compatibilidade com `file://`:** Os scripts usam `<script src="...">` clássicos (em vez de ES modules) para que qualquer pessoa possa abrir `app/index.html` diretamente sem CORS nem build step.
- **Atualizar pesos dos bots (ponte Investigação → App):** `app/js/models-data.js` é gerado a partir de `modelos/modelo_tv_hap2.json`, `modelos/modelo_dag_maior.json` e `modelos/modelo_dag_todos.json` (sem `diagnostico`, ~24 KB) através de `python -B motor/exportar_web.py`.
- **Cache e PWA ao publicar:** `app/index.html` e `app/sw.js` usam um parâmetro `?v=N` (e `CACHE_NAME = "sueca-nuggers-vN"`). Sempre que publicarem alterações, aumentem esse número em todos os ficheiros de `index.html` e `sw.js` em sincronia; senão, quem já instalou a PWA pode ficar com ficheiros antigos em cache.
- **Juntar cores, padrões ou músicas:** basta acrescentar uma entrada em `TABLE_COLORS`, `BACK_COLORS` ou `PAPERS` (`look.js`), ou em `TRACKS` (`audio.js`); aparecem sozinhas na janela Personalizar. As escolhas ficam em `localStorage`, por jogador.
- **Retomar partidas:** o treino é guardado em `localStorage` a cada jogada (`MatchController.restore` em `engine.js`). Online, um convidado que recarregue a página volta à sua cadeira; se o anfitrião sair, a sala fecha.
- **Contas (Local + Nuvem Supabase):** As contas funcionam offline em `localStorage` (hash PBKDF2) e sincronizam opcionalmente com Supabase (`cloud.js`, tabelas `player_accounts` e `friend_presence` protegidas por RLS). Nota: o login usa emails sintéticos derivados do nome de utilizador sem envio de email, pelo que não existe recuperação automática de palavra-passe. "Guardar/Carregar cópia" (`mergeAccounts` em `conta.js`) mantém portabilidade manual. Não mudem os nomes das chaves do `localStorage`.
- **Línguas:** `i18n.js` tem o dicionário português-inglês. Textos novos escrevem-se em português dentro de `T("...")` e juntam-se ao dicionário; o que lá não estiver aparece em português. Na rede viaja sempre o português.
- **Conquistas:** cada uma é uma entrada em `LIST` (`conquistas.js`); as de carreira usam o histórico já guardado, as outras são avaliadas no fim de cada vaza, ronda ou partida.
- **Amigos:** não há servidor nem base de dados. O código de amigo de cada conta gera o tópico e a chave que cifra a presença; quem tem o código consegue ver essa pessoa online. Os pedidos só chegam com os dois ligados ao mesmo tempo (são reenviados sozinhos). Na sala, o anfitrião pode convidar os amigos online (mensagem `INV` com o código da sala). A ligação só existe depois de a pessoa abrir a página Amigos pela primeira vez.
- **Leilão:** quem abre é o distribuidor (`opener` em `engine.js`), que roda a cada ronda.
- **45 obrigatórios:** se todos passarem, joga a 45 o distribuidor (o "D" na mesa), em vez do sorteio do regulamento. Ao longo da partida cabe o mesmo a cada um, porque o distribuidor roda; os bots não têm esta regra em conta.
- **Tempo por jogada:** `turnSeconds` (0 = sem limite) corre no anfitrião ou no treino. Quando acaba, `_timeUp` em `net.js` passa no leilão, não troca cartas e, no trunfo e nas vazas, usa a decisão do bot Equilibrado.
- **Modo rápido:** `FAST` em `net.js` (5 pontos, 5 s por carta, 10 s para o resto). A meta passa em `config.meta`; os bots recebem o marcador somado de 5, porque só conhecem partidas até 10. Contam para o histórico, mas não para as conquistas de vitórias.
- **Ausentes (online):** à 4.ª vaza seguida sem jogar, a pessoa sai e o bot Equilibrado joga por ela; pode voltar uma vez e, se falhar mais 2 seguidas, fica fora dessa partida. O anfitrião não sai, porque a partida corre no browser dele: o bot joga por ele até voltar. À 4.ª aposta falhada fica-se fora do leilão dessa ronda (`banFromAuction`).
- **Mesas públicas:** não há servidor. O anfitrião anuncia a mesa num tópico comum do seu broker e quem abre "Entrar" escuta os três (`watchPublic` em `net.js`). O nome do anfitrião e o código dessas mesas são públicos.
- **Perfis e pedidos de amizade à mesa:** os perfis vão cifrados com a chave da sala; o pedido leva o código de amigo cifrado só para quem o recebe (`sendFriend` em `net.js`, `ask`/`receive` em `amigos.js`).
- **Conversa da sala:** só existe antes de a partida começar. As mensagens passam pelos brokers públicos cifradas com uma chave da sala, entregue a cada convidado por ECDH (`RoomCipher` em `net.js`); não ficam guardadas.
- **Falas:** para juntar falas, acrescentem-nas ao `CATALOG` em `falas.js` (máximo de 40 caracteres).
- **Bullseye:** o acerto direto (T = B) vale o prémio normal mais 1 ponto (`BONUS_BULLSEYE` em `engine.js`); acertar por causa da Lucky/Unlucky Card não dá extra. No registo, `premio` já inclui o extra e `bonus_bullseye` indica-o. As tabelas treinadas dos bots são anteriores a esta regra.
- **Subir a aposta:** quem ganha o leilão pode subir para um escalão acima ao escolher o trunfo (`applyTrump(seat, suit, raiseTo)`). No registo, `aposta` é o valor final e `subiu_de` (só existe se houve subida) é o valor com que ganhou o leilão. Os bots também sobem (`decideRaise` em `bots.js`), só quando isso melhora o valor esperado no marcador, com as tabelas do estudo. As decisões de licitar, trocar e jogar não mudaram.
- **Exportação JSONL (Fase 5):** No fim de cada partida, o anfitrião pode descarregar o registo `.jsonl` compatível com a análise em Python do projeto original.
