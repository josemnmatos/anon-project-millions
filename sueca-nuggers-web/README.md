# Sueca Nuggers — Web App (Online + Practice Mode)

Web app responsiva (PC e telemóvel) para jogar **Sueca Nuggers** online entre amigos ou em *Practice Mode* contra os bots oficiais treinados no repositório `anon-project-millions`.

Funciona **sem backend obrigatório, sem build e sem dependências externas de CDN** (HTML/CSS/JS puro + cliente MQTT 3.1.1 nativo sobre WebSocket seguro WSS com failover automático entre 3 brokers).

---

## Estrutura do Projeto

```text
sueca-nuggers-web/
├── app/                         # ★ Pasta publicável (Netlify Drop / GitHub Pages)
│   ├── index.html               # Entrada principal (Menu, Lobby Online, Mesa, Modais)
│   ├── css/styles.css           # Estilos responsivos (PC e telemóvel)
│   └── js/
│       ├── models-data.js       # Pesos treinados (modelo_tv_hap2 + DAG maior/todos)
│       ├── engine.js            # Motor autoritativo das regras (port de motor/sueca_ha.py)
│       ├── bots.js              # Bots oficiais: HA-P2-DAG, HA-DAG, HA-B, HA-C, HA-A
│       ├── net.js               # Practice local + Multiplayer Real-Time (MQTT/WSS host-authoritative)
│       └── ui.js                # Controlador da interface e animações
├── verify.html                  # Suite de testes automáticos (port de tests/test_ha.py)
├── serve.ps1                    # Servidor local leve em Windows PowerShell (porta 8765)
├── COMO_JOGAR_E_PUBLICAR.md     # Guia simples para publicar grátis online
└── README.md                    # Este ficheiro
```

---

## Como trabalhar neste projeto no Antigravity

1. Extrai esta pasta e abre-a como **Workspace** no Antigravity (*File → Open Folder*).
2. Para pré-visualizar localmente no browser:
   - Faz duplo clique em `app/index.html` (funciona logo offline para *Practice Mode*), **ou**
   - Corre `powershell -NoProfile -ExecutionPolicy Bypass -File serve.ps1` e abre `http://127.0.0.1:8765/app/`.
3. Para correr os testes automáticos das regras e bots: abre `http://127.0.0.1:8765/verify.html` (ou `verify.html` diretamente no browser) — todos os testes devem aparecer a verde (`PASS`).

## Notas técnicas para colaboradores / agentes

- **Privacidade estrita:** `MatchController.getSanitizedView(viewerSeat)` em `app/js/engine.js` nunca expõe mãos adversárias nem cartas ocultas do monte aos clientes convidados; por defeito `showPoints = false` (pontos das vazas ocultos durante a ronda, como na sueca de mesa).
- **Compatibilidade com `file://`:** Os scripts usam `<script src="...">` clássicos (em vez de ES modules) para que qualquer pessoa possa abrir `app/index.html` diretamente sem CORS nem build step.
- **Atualizar pesos dos bots:** `app/js/models-data.js` contém os campos essenciais de `modelos/modelo_tv_hap2.json`, `modelos/modelo_dag_maior.json` e `modelos/modelo_dag_todos.json` (sem `diagnostico`, ~24 KB).
- **Exportação JSONL (Fase 5):** No fim de cada partida, o anfitrião pode descarregar o registo `.jsonl` compatível com a análise em Python do projeto original.
