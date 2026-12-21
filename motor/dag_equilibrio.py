"""Indução retroativa exata no DAG do marcador (S=27 -> 0) em soma constante.

Resolve o valor exato V*(s) dos 220 estados canónicos (a <= b <= c em 0..9) em auto-jogo
de 3 agentes idênticos, sem viés da política de referência HA-B/HA-C, com guarda analítica
subjogo-perfeita contra escaladas suicidas (MAD até 115) e fronteira estrita de informação
privada.
"""
import gzip
import json
import math
import random
import sys
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(Path(__file__).resolve().parent) not in sys.path:
    sys.path.insert(0, str(Path(__file__).resolve().parent))

import sueca_ha as s
from licitacao_prob import Modelo, classe_nota, estado, probabilidade

ESCALOES_BASE = tuple(range(45, 116, 10))  # (45, 55, 65, 75, 85, 95, 105, 115)


def canonico_com_ordem(pontos):
    """Devolve (estado_ordenado, ordem) tal que estado_ordenado[k] == pontos[ordem[k]]."""
    ordem = sorted(range(3), key=lambda i: pontos[i])
    return (pontos[ordem[0]], pontos[ordem[1]], pontos[ordem[2]]), tuple(ordem)


def pagamento_terminal(pontos, desempate="maior", soma_constante=True):
    """Vetor (u0, u1, u2) em estados terminais (max >= 10), com soma constante=1.0 por defeito."""
    topo = max(pontos)
    if topo < 10:
        return None
    if desempate == "maior":
        vencedores = [j for j in range(3) if pontos[j] == topo]
    else:
        vencedores = [j for j in range(3) if pontos[j] >= 10]
    w = (1.0 / len(vencedores)) if soma_constante else 1.0
    return tuple(w if j in vencedores else 0.0 for j in range(3))


def _sigmoid(z):
    if z >= 0.0:
        return 1.0 / (1.0 + math.exp(-z))
    ez = math.exp(z)
    return ez / (1.0 + ez)


def _p_tabela_nota(coef, nota):
    b0 = coef[0] + coef[1] * ((nota - 55.0) / 15.0)
    c2 = coef[2] / 15.0
    return tuple(_sigmoid(b0 + c2 * (b - 55.0)) for b in range(45, 116))


def simular_lote_banco(args):
    """Simula um bloco de distribuições completas, guardando (T, v) por (apostador, escalão)."""
    seed, inicio, fim = args
    lote = []
    for idx in range(inicio, fim):
        chave = f"{seed}/{idx}"
        rng_d = random.Random(chave + "/d")
        d = rng_d.choice(s.JOGADORES)
        _, baralho, abre, sorteado, maos = s.distribuir(chave, d)
        iniciais = {j: tuple(m) for j, m in maos.items()}
        notas = [round(max(s.planos(iniciais[j]).values()), 2) for j in s.JOGADORES]
        abre_i = s.JOGADORES.index(abre)
        sort_i = s.JOGADORES.index(sorteado)

        tv_por_apostador = []
        for a in s.JOGADORES:
            tr = s.escolher_trunfo(iniciais[a])
            ds = s.escolher_descartes(iniciais[a], tr)
            k = len(ds)
            topo_carta = baralho[30 + k]
            v_topo = s.VALOR[topo_carta[0]]
            mao_base = {j: list(iniciais[j]) for j in s.JOGADORES}
            for c in ds:
                mao_base[a].remove(c)
            mao_base[a].extend(baralho[30:30 + k])

            ts = []
            for b in ESCALOES_BASE:
                maos_run = {j: list(mao_base[j]) for j in s.JOGADORES}
                jogadas, j, t = (), a, 0
                for _ in range(10):
                    mesa = ()
                    for _ in range(3):
                        v = s.Vista(j, tuple(maos_run[j]), a, b, tr, mesa, jogadas,
                                    t, ds if j == a else ())
                        c, _ = s.jogar(v)
                        maos_run[j].remove(c)
                        mesa += ((j, c),)
                        j = s.seguinte(j)
                    jogadas += mesa
                    j = s.ganhar(mesa, tr)
                    if j == a:
                        t += sum(s.VALOR[c[0]] for _, c in mesa)
                ts.append(t)
            tv_por_apostador.append([v_topo, ts])
        lote.append([abre_i, sort_i, notas, tv_por_apostador])
    return lote


def gerar_banco_tv(n_deals=10000, seed=2040, workers=8, bloco=250):
    """Gera um banco de n_deals distribuições com pares (T, v) por (apostador, escalão)."""
    tarefas = [
        (seed, i, min(i + bloco, n_deals + 1))
        for i in range(1, n_deals + 1, bloco)
    ]
    deals = []
    with ProcessPoolExecutor(max_workers=workers) as pool:
        for lote in pool.map(simular_lote_banco, tarefas):
            deals.extend(lote)
    return dict(versao="banco-tv-1.0", seed=seed, n_deals=len(deals), deals=deals)


def guardar_banco_tv(banco, caminho):
    """Guarda o banco (T, v) em JSON comprimido (.json.gz) com criação exclusiva."""
    caminho = Path(caminho)
    caminho.parent.mkdir(parents=True, exist_ok=True)
    with open(caminho, "xb") as fh:
        with gzip.GzipFile(fileobj=fh, mode="wb", compresslevel=6) as gz:
            gz.write(json.dumps(banco, separators=(",", ":")).encode("utf-8"))


def carregar_banco_tv(caminho):
    """Carrega um banco (T, v) guardado em .json.gz ou .json."""
    caminho = Path(caminho)
    if caminho.suffix == ".gz":
        with gzip.open(caminho, "rt", encoding="utf-8") as fh:
            return json.load(fh)
    with open(caminho, "r", encoding="utf-8") as fh:
        return json.load(fh)


def venceu_contrato(b, t, v_topo):
    """Aplica a regra Bullseye / Lucky / Unlucky a um par (T, v)."""
    if t == b:
        return True
    f = (t + v_topo) if t < b else (t - v_topo)
    return f >= b


def tabela_transicoes_estado(pts, valores_dag, desempate, soma_constante):
    """Pré-calcula o vetor de equidade (v0, v1, v2) para (apostador 0..2, premio 1..8, ganhou 0/1)."""
    tab = {}
    for a in range(3):
        for r in range(1, 9):
            for ganhou in (False, True):
                novo = estado(pts, a, r, ganhou)
                term = pagamento_terminal(novo, desempate, soma_constante)
                if term is not None:
                    tab[(a, r, ganhou)] = term
                else:
                    canon, ordem = canonico_com_ordem(novo)
                    vc = valores_dag[canon]
                    v_out = [0.0, 0.0, 0.0]
                    for k, orig_idx in enumerate(ordem):
                        v_out[orig_idx] = vc[k]
                    tab[(a, r, ganhou)] = tuple(v_out)
    return tab


def _simetrizar_grupos(pts):
    grupos = defaultdict(list)
    for j, p in enumerate(pts):
        grupos[p].append(j)
    return list(grupos.values())


def _construir_tabelas_passe(obs_defesa, obs_abertura):
    """Pré-calcula q(classe_nota, r) e distribuição de abertura(classe_nota, passos)."""
    # Classes de nota típicas: 0..25 (notas 0..125)
    q_tab = {}
    for r in range(1, 9):
        n_tot = g_tot = 0.0
        for _, p, g, n in obs_defesa:
            d = abs(p - r)
            if d > 1:
                continue
            peso = 1.0 if d == 0 else 0.25
            n_tot += peso * n
            g_tot += peso * n * g
        prior = (g_tot + 10.0 * 0.60) / (n_tot + 10.0)
        for nc in range(0, 26):
            n_loc = g_loc = 0.0
            for nota_c, p, g, n in obs_defesa:
                d = abs(p - r)
                if d > 1:
                    continue
                peso = (1.0 if d == 0 else 0.25) * max(0.0, 1.0 - abs(nota_c - nc) / 3.0)
                if peso > 0.0:
                    n_loc += peso * n
                    g_loc += peso * n * g
            q_tab[(nc, r)] = (g_loc + 20.0 * prior) / (n_loc + 20.0)

    ab_tab = {}
    for passos in range(3):
        glob = Counter()
        for _, ps, eu_ap, p, g, n in obs_abertura:
            if ps == passos:
                glob[(eu_ap, p, g)] += n
        tot_g = glob.total()
        for nc in range(0, 26):
            loc = Counter()
            for nota_c, ps, eu_ap, p, g, n in obs_abertura:
                if ps != passos:
                    continue
                peso = max(0.0, 1.0 - abs(nota_c - nc) / 3.0)
                if peso > 0.0:
                    loc[(eu_ap, p, g)] += peso * n
            for k, n in glob.items():
                loc[k] += 20.0 * n / tot_g
            tot_l = loc.total()
            ab_tab[(nc, passos)] = tuple((eu_ap, p, bool(g), val / tot_l)
                                         for (eu_ap, p, g), val in loc.items())

    # Sucesso incondicional médio por escalão (para avaliar retaliação forçada)
    q_medio_r = {}
    for r in range(1, 9):
        q_medio_r[r] = q_tab[(11, r)]  # nota ~55 (mão mediana)
    return q_tab, ab_tab, q_medio_r


def _tabela_anti_mad(trans, q_medio_r):
    """Identifica pares (j, r) que condenam um rival k à derrota certa (V_k==0) se passar.

    Quando um rival k tem V_k(win)==0 e V_k(lose)==0 face a (j, r) com r < 8, mas ainda
    tem V_k(k, 8, True) > 0, k tem estratégia estritamente dominante de sobrelicitar (j, r)
    (ou escalar até 115). Devolve um teto realista de equidade para j ao propor (j, r).
    """
    teto = {}
    for j in range(3):
        outros = [k for k in range(3) if k != j]
        for r in range(1, 8):
            tetos_k = []
            for k in outros:
                if (trans[(j, r, True)][k] <= 1e-9
                        and trans[(j, r, False)][k] <= 1e-9
                        and trans[(k, 8, True)][k] > 1e-9):
                    # k vai obrigatoriamente sobrelicitar (j, r)!
                    # Caso 1: escalada até 115 (k perde 115 quase sempre -> j recebe trans[(k, 8, False)][j])
                    v_mad = trans[(k, 8, False)][j]
                    # Caso 2: k sobrelicita no escalão r (ex. 56) e j cede (só se j não ficar condenado!)
                    if trans[(k, r, True)][j] > 1e-9 or trans[(k, r, False)][j] > 1e-9:
                        # Se j ceder a k no escalão r, k joga com sucesso típico de mão média (ou menos)
                        qk = min(0.45, q_medio_r[r])
                        v_ceder = qk * trans[(k, r, True)][j] + (1.0 - qk) * trans[(k, r, False)][j]
                        tetos_k.append(max(v_mad, v_ceder))
                    else:
                        # Ambos condenados -> guerra total até 115 garantida
                        tetos_k.append(v_mad)
            if tetos_k:
                teto[(j, r)] = min(tetos_k)
    return teto


def decidir_dag(j, nota, p_arr, atual, lider, passos, trans, q_tab, ab_tab, anti_mad,
                usar_anti_mad=True):
    """Decisão de licitação usando V*(s) exato do DAG + guarda analítica anti-MAD."""
    minimo = 45 if atual is None else atual + 1
    if minimo > 115:
        return None
    nc = max(0, min(25, classe_nota(nota)))

    # 1. Valor de passar
    if atual is not None:
        r_at = (atual - 45) // 10 + 1
        q = q_tab[(nc, r_at)]
        melhor_v = q * trans[(lider, r_at, True)][j] + (1.0 - q) * trans[(lider, r_at, False)][j]
    else:
        o0 = 1 if j == 0 else 0
        o1 = 2 if j != 2 else 1
        vp = 0.0
        for eu_ap, r_ab, g_ab, freq in ab_tab[(nc, passos)]:
            if eu_ap:
                vp += freq * trans[(j, r_ab, g_ab)][j]
            else:
                vp += 0.5 * freq * (trans[(o0, r_ab, g_ab)][j] + trans[(o1, r_ab, g_ab)][j])
        melhor_v = vp

    # 2. Candidatos legais: mínimo legal + inícios de escalões superiores
    r_min = (minimo - 45) // 10 + 1
    escolha = None

    # Mínimo legal
    p_solo = p_arr[minimo - 45]
    val = p_solo * trans[(j, r_min, True)][j] + (1.0 - p_solo) * trans[(j, r_min, False)][j]
    if usar_anti_mad and (j, r_min) in anti_mad:
        val = min(val, anti_mad[(j, r_min)])
    if val > melhor_v + 1e-12:
        melhor_v, escolha = val, minimo

    # Inícios de escalões superiores
    for r in range(r_min + 1, 9):
        b = 45 + 10 * (r - 1)
        p_solo = p_arr[b - 45]
        val = p_solo * trans[(j, r, True)][j] + (1.0 - p_solo) * trans[(j, r, False)][j]
        if usar_anti_mad and (j, r) in anti_mad:
            val = min(val, anti_mad[(j, r)])
        if val > melhor_v + 1e-12:
            melhor_v, escolha = val, b

    return escolha


def simular_leilao_dag(deal, p_deal, trans, q_tab, ab_tab, anti_mad, usar_anti_mad=True):
    """Simula um leilão completo de 3 agentes DAG idênticos no banco pré-calculado."""
    abre, sort_i, notas, tv = deal
    atual = None
    lider = None
    passos = 0
    j = abre

    while True:
        ap = decidir_dag(j, notas[j], p_deal[j], atual, lider, passos,
                         trans, q_tab, ab_tab, anti_mad, usar_anti_mad=usar_anti_mad)
        if ap is None:
            passos += 1
            if atual is None and passos == 3:
                lider, atual = sort_i, 45
                forcada = True
                break
            if atual is not None and passos == 2:
                forcada = False
                break
        else:
            atual, lider, passos = ap, j, 0
            if atual == 115:
                forcada = False
                break
        j = (j + 1) % 3

    r = (atual - 45) // 10 + 1
    v_topo, ts = tv[lider]
    ganhou = venceu_contrato(atual, ts[r - 1], v_topo)
    eq = trans[(lider, r, ganhou)]
    return lider, atual, r, ganhou, forcada, eq


# Estado global por worker
_W_DEALS = None
_W_P_DEALS = None
_W_Q_TAB = None
_W_AB_TAB = None
_W_Q_MEDIO = None
_W_DESEMPATE = None
_W_SOMA_CONSTANTE = None
_W_ANTI_MAD = None


def _init_worker_dag(deals, coef, obs_defesa, obs_abertura, desempate, soma_constante, usar_anti_mad):
    global _W_DEALS, _W_P_DEALS, _W_Q_TAB, _W_AB_TAB, _W_Q_MEDIO
    global _W_DESEMPATE, _W_SOMA_CONSTANTE, _W_ANTI_MAD
    _W_DEALS = deals
    _W_DESEMPATE = desempate
    _W_SOMA_CONSTANTE = soma_constante
    _W_ANTI_MAD = usar_anti_mad
    _W_Q_TAB, _W_AB_TAB, _W_Q_MEDIO = _construir_tabelas_passe(obs_defesa, obs_abertura)
    cache = {}
    p_deals = []
    for deal in deals:
        ps = []
        for n in deal[2]:
            if n not in cache:
                cache[n] = _p_tabela_nota(coef, n)
            ps.append(cache[n])
        p_deals.append(tuple(ps))
    _W_P_DEALS = p_deals


def _resolver_estado_dag(args):
    """Avalia V*(pts) em auto-jogo exato sobre todos os negócios do banco (T, v)."""
    pts, valores_futuros = args
    deals = _W_DEALS
    p_deals = _W_P_DEALS
    trans = tabela_transicoes_estado(pts, valores_futuros, _W_DESEMPATE, _W_SOMA_CONSTANTE)
    anti_mad = _tabela_anti_mad(trans, _W_Q_MEDIO) if _W_ANTI_MAD else {}
    grupos = _simetrizar_grupos(pts)

    soma_eq = [0.0, 0.0, 0.0]
    esc8 = 0
    forc = 0
    soma_ap = 0
    n_deals = len(deals)
    for d_idx, deal in enumerate(deals):
        _, atual, _, _, forcada, eq = simular_leilao_dag(
            deal, p_deals[d_idx], trans, _W_Q_TAB, _W_AB_TAB, anti_mad, usar_anti_mad=_W_ANTI_MAD
        )
        soma_eq[0] += eq[0]
        soma_eq[1] += eq[1]
        soma_eq[2] += eq[2]
        soma_ap += atual
        if atual == 115:
            esc8 += 1
        if forcada:
            forc += 1

    v_raw = [x / n_deals for x in soma_eq]
    v_sym = list(v_raw)
    for grp in grupos:
        m_g = sum(v_raw[j] for j in grp) / len(grp)
        for j in grp:
            v_sym[j] = m_g
    if _W_SOMA_CONSTANTE:
        tot = sum(v_sym)
        if tot > 0:
            v_sym = [x / tot for x in v_sym]

    return (
        pts,
        tuple(round(x, 6) for x in v_sym),
        dict(
            v=[round(x, 6) for x in v_sym],
            esc8_pct=round(100.0 * esc8 / n_deals, 3),
            forc_pct=round(100.0 * forc / n_deals, 3),
            aposta_media=round(soma_ap / n_deals, 2),
            anti_mad_pares=len(anti_mad),
        ),
    )


def _recolher_estatisticas_autojogo(banco, dados_dag, n_amostras_estado=60):
    """Recolhe observações de defesa e abertura em auto-jogo 3× AgenteDAG no banco (T, v).

    Substitui as tabelas antigas oriundas de HA-B/HA-C pelas estatísticas reais de auto-jogo
    do próprio agente DAG ao longo de todo o espaço de marcadores.
    """
    ag = AgenteDAG(dados_dag)
    deals = banco["deals"]
    n_deals = len(deals)
    obs_def = Counter()
    obs_ab = Counter()

    # Amostrar estados representativos do DAG ponderados por frequência natural (0..9)
    estados_amostra = [
        (0, 0, 0), (0, 0, 1), (0, 1, 1), (0, 1, 2), (1, 1, 2),
        (1, 2, 2), (1, 2, 3), (2, 2, 3), (2, 3, 4), (2, 4, 4),
        (2, 4, 5), (3, 4, 5), (3, 4, 6), (3, 5, 6), (3, 5, 7),
        (4, 5, 6), (4, 5, 7), (4, 6, 7), (4, 6, 8), (5, 6, 7),
        (5, 6, 8), (5, 7, 8), (6, 7, 8), (6, 8, 8), (6, 8, 9),
        (7, 8, 9), (8, 8, 9), (8, 9, 9), (9, 9, 9), (4, 8, 9),
    ]
    p_cache = {}
    coef = dados_dag["coeficientes"]
    for s_idx, pts in enumerate(estados_amostra):
        trans = ag._trans(pts)
        anti_mad = ag._anti_mad(pts)
        inicio = (s_idx * n_amostras_estado) % n_deals
        for k in range(n_amostras_estado):
            deal = deals[(inicio + k) % n_deals]
            notas = deal[2]
            p_deal = []
            for n in notas:
                if n not in p_cache:
                    p_cache[n] = _p_tabela_nota(coef, n)
                p_deal.append(p_cache[n])
            # Correr leilão registando decisões de abertura e defesa
            abre, sort_i, _, tv = deal
            atual = None
            lider = None
            passos = 0
            j = abre
            reg_ab = []
            reg_def = []
            while True:
                nc = max(0, min(25, classe_nota(notas[j])))
                ap = decidir_dag(j, notas[j], p_deal[j], atual, lider, passos,
                                 trans, ag.q_tab, ag.ab_tab, anti_mad, usar_anti_mad=ag.usar_anti_mad)
                if atual is None and ap is None:
                    reg_ab.append((j, nc, passos))
                elif atual is not None and ap is None:
                    reg_def.append((nc, (atual - 45) // 10 + 1))
                if ap is None:
                    passos += 1
                    if atual is None and passos == 3:
                        lider, atual = sort_i, 45
                        break
                    if atual is not None and passos == 2:
                        break
                else:
                    atual, lider, passos = ap, j, 0
                    if atual == 115:
                        break
                j = (j + 1) % 3
            r = (atual - 45) // 10 + 1
            v_topo, ts = tv[lider]
            ganhou = int(venceu_contrato(atual, ts[r - 1], v_topo))
            for j_ab, nc_ab, ps_ab in reg_ab:
                obs_ab[(nc_ab, ps_ab, int(lider == j_ab), r, ganhou)] += 1
            for nc_d, r_d in reg_def:
                if r_d == r:
                    obs_def[(nc_d, r, ganhou)] += 1

    defesa = [[nc, r, g, cnt] for (nc, r, g), cnt in sorted(obs_def.items())]
    abertura = [[nc, ps, eu_ap, r, g, cnt] for (nc, ps, eu_ap, r, g), cnt in sorted(obs_ab.items())]
    return defesa, abertura


def resolver_dag(banco, dados_modelo, desempate="maior", soma_constante=True,
                 usar_anti_mad=True, ciclos_externos=2, workers=8):
    """Executa indução retroativa exata de S=27 até S=0 sobre os 220 estados canónicos.

    No ciclo 1 usa as tabelas de passe do modelo base; no ciclo 2 recalibra as tabelas
    de defesa e abertura a partir do próprio auto-jogo 3× AgenteDAG (eliminando o viés
    da política de referência HA-B/HA-C).
    """
    por_soma = defaultdict(list)
    for a in range(10):
        for b in range(a, 10):
            for c in range(b, 10):
                por_soma[a + b + c].append((a, b, c))

    coef = dados_modelo["coeficientes"]
    obs_defesa = dados_modelo["defesa"]
    obs_abertura = dados_modelo["abertura"]
    resultado = None

    for ciclo in range(1, ciclos_externos + 1):
        valores = {}
        diagnostico = {}
        with ProcessPoolExecutor(
            max_workers=workers,
            initializer=_init_worker_dag,
            initargs=(banco["deals"], coef, obs_defesa, obs_abertura,
                      desempate, soma_constante, usar_anti_mad),
        ) as pool:
            for soma in range(27, -1, -1):
                estados_s = por_soma[soma]
                tarefas = [(pts, valores) for pts in estados_s]
                for pts, v_eq, diag in pool.map(_resolver_estado_dag, tarefas):
                    valores[pts] = v_eq
                    diagnostico["-".join(map(str, pts))] = diag
        print(f"  DAG [{desempate}] ciclo {ciclo}/{ciclos_externos} concluído "
              f"(4-8-9={diagnostico['4-8-9']['v']}, 8-8-9={diagnostico['8-8-9']['v']})", flush=True)

        resultado = dict(
            versao="dag-2.1",
            desempate=desempate,
            soma_constante=soma_constante,
            usar_anti_mad=usar_anti_mad,
            ciclos_externos=ciclo,
            seed_banco=banco["seed"],
            n_deals=banco["n_deals"],
            coeficientes=coef,
            defesa=obs_defesa,
            abertura=obs_abertura,
            valores={"-".join(map(str, k)): list(v) for k, v in sorted(valores.items())},
            diagnostico=diagnostico,
        )
        if ciclo < ciclos_externos:
            n_am = min(500, max(100, banco["n_deals"] // 20))
            obs_defesa, obs_abertura = _recolher_estatisticas_autojogo(banco, resultado, n_amostras_estado=n_am)

    return resultado


class AgenteDAG:
    """Agente jogável diretamente em sueca_ha.py a partir de um modelo DAG resolvido."""

    def __init__(self, dados_dag):
        self.desempate = dados_dag["desempate"]
        self.soma_constante = dados_dag["soma_constante"]
        self.usar_anti_mad = dados_dag.get("usar_anti_mad", True)
        self.coef = dados_dag["coeficientes"]
        self.valores = {
            tuple(map(int, k.split("-"))): tuple(v)
            for k, v in dados_dag["valores"].items()
        }
        self.q_tab, self.ab_tab, self.q_medio_r = _construir_tabelas_passe(
            dados_dag["defesa"], dados_dag["abertura"]
        )
        self._trans_cache = {}
        self._mad_cache = {}
        self._p_cache = {}

    def _p_arr(self, nota):
        chave = round(nota, 2)
        if chave not in self._p_cache:
            self._p_cache[chave] = _p_tabela_nota(self.coef, chave)
        return self._p_cache[chave]

    def v_estado(self, pontos):
        """Devolve o vetor (v0, v1, v2) para qualquer marcador ordenado (p0, p1, p2)."""
        term = pagamento_terminal(pontos, self.desempate, self.soma_constante)
        if term is not None:
            return term
        canon, ordem = canonico_com_ordem(pontos)
        vc = self.valores[canon]
        v_out = [0.0, 0.0, 0.0]
        for k, orig_idx in enumerate(ordem):
            v_out[orig_idx] = vc[k]
        return tuple(v_out)

    def _trans(self, canon):
        if canon not in self._trans_cache:
            self._trans_cache[canon] = tabela_transicoes_estado(
                canon, self.valores, self.desempate, self.soma_constante
            )
        return self._trans_cache[canon]

    def _anti_mad(self, canon):
        if canon not in self._mad_cache:
            self._mad_cache[canon] = (
                _tabela_anti_mad(self._trans(canon), self.q_medio_r)
                if self.usar_anti_mad else {}
            )
        return self._mad_cache[canon]

    def decidir(self, vista):
        """Compatível com sueca_ha.VistaLicitacao (informação estritamente privada)."""
        minimo = 45 if vista.atual is None else vista.atual + 1
        if minimo > 115:
            return None
        eu_orig = s.JOGADORES.index(vista.eu)
        canon, ordem = canonico_com_ordem(vista.pontos)
        pos_no_canon = [0, 0, 0]
        for k, orig_idx in enumerate(ordem):
            pos_no_canon[orig_idx] = k

        j = pos_no_canon[eu_orig]
        lider = None if vista.lider is None else pos_no_canon[s.JOGADORES.index(vista.lider)]
        return decidir_dag(
            j, vista.nota, self._p_arr(vista.nota), vista.atual, lider, vista.passagens,
            self._trans(canon), self.q_tab, self.ab_tab, self._anti_mad(canon),
            usar_anti_mad=self.usar_anti_mad,
        )
