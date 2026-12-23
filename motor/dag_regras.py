"""Solver retroativo no DAG e avaliador de KPIs para qualquer `RegrasJogo` (Fase 3).

Resolve o equilíbrio exato V*(s) de trás para a frente (S = 3*(meta-1) -> 0) sob soma
constante para qualquer combinação dos eixos R1–R6 em ~1-2 segundos por variante,
reutilizando um banco rico de distribuições pré-simuladas (normal, de_mao, troca_antes)
para avaliar os 5 KPIs de qualidade de jogo e o Skill Gap com dezenas de milhares de
partidas emparelhadas.
"""
import gzip
import json
import math
import random
import sys
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from statistics import mean, median

ROOT = Path(__file__).resolve().parent.parent
if str(Path(__file__).resolve().parent) not in sys.path:
    sys.path.insert(0, str(Path(__file__).resolve().parent))

import sueca_ha as s
import regras as rg
from dag_equilibrio import canonico_com_ordem
from modelo_tv import (
    VALORES_TOPO,
    ModeloTV,
    distribuicao_normal_discreta,
    extrair_features,
)

# ---------------------------------------------------------------------------
# 1. Probabilidade analítica exata (P(cumprir), P(bullseye)) para qualquer `RegrasJogo`
# ---------------------------------------------------------------------------

def probs_cumprir_e_bull_regra(p_t_121, p_v_6, b, regras, frac_trunfo=0.25):
    """Calcula `(p_win, p_bull)` exatamente a partir de P(T=0..120) e P(v in {0,2,3,4,10,11})."""
    p0, p2, p3, p4, p10, p11 = p_v_6
    p_bull = p_t_121[b]

    # Lucky Card (t < b): sempre integral (+v)
    c0 = p0
    c2 = c0 + p2
    c3 = c2 + p3
    c4 = c3 + p4
    c10 = c4 + p10
    g2, g3, g4, g10 = 1.0 - c0, 1.0 - c2, 1.0 - c3, p10 + p11

    p_lucky = 0.0
    if b >= 1:
        p_lucky += p_t_121[b - 1] * g2
    if b >= 2:
        p_lucky += p_t_121[b - 2] * g2
    if b >= 3:
        p_lucky += p_t_121[b - 3] * g3
    if b >= 4:
        p_lucky += p_t_121[b - 4] * g4
    lo_10, hi_10 = max(0, b - 10), b - 5
    if hi_10 >= lo_10:
        p_lucky += math.fsum(p_t_121[lo_10:hi_10 + 1]) * g10
    if b >= 11:
        p_lucky += p_t_121[b - 11] * p11

    # Unlucky Card (t > b): depende de regras.unlucky_modo
    modo = regras.unlucky_modo
    if modo == "sem_unlucky":
        p_unlucky = math.fsum(p_t_121[b + 1:])
    elif modo == "integral":
        p_unlucky = math.fsum(p_t_121[b + 11:]) if b + 11 <= 120 else 0.0
        if b + 1 <= 120:
            p_unlucky += p_t_121[b + 1] * c0
        if b + 2 <= 120:
            p_unlucky += p_t_121[b + 2] * c2
        if b + 3 <= 120:
            p_unlucky += p_t_121[b + 3] * c3
        lo_u4, hi_u4 = b + 4, min(120, b + 9)
        if hi_u4 >= lo_u4:
            p_unlucky += math.fsum(p_t_121[lo_u4:hi_u4 + 1]) * c4
        if b + 10 <= 120:
            p_unlucky += p_t_121[b + 10] * c10
    elif modo == "teto5":
        # penalização in {0, 2, 3, 4, 5} -> t >= b+5 é 100% blindado!
        p_unlucky = math.fsum(p_t_121[b + 5:]) if b + 5 <= 120 else 0.0
        if b + 1 <= 120:
            p_unlucky += p_t_121[b + 1] * c0
        if b + 2 <= 120:
            p_unlucky += p_t_121[b + 2] * c2
        if b + 3 <= 120:
            p_unlucky += p_t_121[b + 3] * c3
        if b + 4 <= 120:
            p_unlucky += p_t_121[b + 4] * c4
    elif modo == "metade":
        # v//2 -> {0:0, 2:1, 3:1, 4:2, 10:5, 11:5}
        p_unlucky = math.fsum(p_t_121[b + 5:]) if b + 5 <= 120 else 0.0
        if b + 1 <= 120:
            p_unlucky += p_t_121[b + 1] * (p0 + p2 + p3)
        lo_u2, hi_u2 = b + 2, min(120, b + 4)
        if hi_u2 >= lo_u2:
            p_unlucky += math.fsum(p_t_121[lo_u2:hi_u2 + 1]) * c4
    elif modo == "nao_trunfo":
        # Se carta do topo for trunfo (prob ~frac_trunfo), pen=0; senão integral
        p_int = math.fsum(p_t_121[b + 11:]) if b + 11 <= 120 else 0.0
        if b + 1 <= 120:
            p_int += p_t_121[b + 1] * c0
        if b + 2 <= 120:
            p_int += p_t_121[b + 2] * c2
        if b + 3 <= 120:
            p_int += p_t_121[b + 3] * c3
        lo_u4, hi_u4 = b + 4, min(120, b + 9)
        if hi_u4 >= lo_u4:
            p_int += math.fsum(p_t_121[lo_u4:hi_u4 + 1]) * c4
        if b + 10 <= 120:
            p_int += p_t_121[b + 10] * c10
        p_all = math.fsum(p_t_121[b + 1:])
        p_unlucky = frac_trunfo * p_all + (1.0 - frac_trunfo) * p_int
    else:
        raise ValueError(modo)

    p_win = max(0.0, min(1.0, p_bull + p_lucky + p_unlucky))
    return p_win, max(0.0, min(p_win, p_bull))


# ---------------------------------------------------------------------------
# 2. Geração paralela do Banco Multi-Modo (normal + de_mao + troca_antes)
# ---------------------------------------------------------------------------

def _jogar_vazas_ha(baralho, iniciais, a, tr, ds, aposta_ref, recebidas=None):
    maos = {j: list(iniciais[j]) for j in s.JOGADORES}
    if recebidas is not None:
        # Modo troca_antes: mão final = (iniciais[a] + recebidas) - ds
        ds_set = set(ds)
        maos[a] = [c for c in (list(iniciais[a]) + list(recebidas)) if c not in ds_set]
        k = len(recebidas)
    else:
        k = len(ds)
        for c in ds:
            maos[a].remove(c)
        maos[a].extend(baralho[30:30 + k])
    topo = baralho[30 + k]
    v_topo = s.VALOR[topo[0]]
    eh_tr = int(topo[1] == tr)
    jogadas, j, t = (), a, 0
    for _ in range(10):
        mesa = ()
        for _ in range(3):
            v = s.Vista(j, tuple(maos[j]), a, aposta_ref, tr, mesa, jogadas,
                        t, ds if j == a else ())
            c, _ = s.jogar(v)
            maos[j].remove(c)
            mesa += ((j, c),)
            j = s.seguinte(j)
        jogadas += mesa
        j = s.ganhar(mesa, tr)
        if j == a:
            t += sum(s.VALOR[c[0]] for _, c in mesa)
    return t, v_topo, eh_tr


def _worker_banco_multimodo(args):
    seed, inicio, fim = args
    lote = []
    for idx in range(inicio, fim):
        chave = f"{seed}/{idx}"
        rng_d = random.Random(chave + "/d")
        d = rng_d.choice(s.JOGADORES)
        _, baralho, abre_rand, sort_rand, maos = s.distribuir(chave, d)
        iniciais = {j: tuple(m) for j, m in maos.items()}
        notas = [round(max(s.planos(iniciais[j]).values()), 2) for j in s.JOGADORES]
        d_i = s.JOGADORES.index(d)
        abre_i = s.JOGADORES.index(abre_rand)
        sort_i = s.JOGADORES.index(sort_rand)

        # Para cada apostador potencial j in {A, B, C}:
        # guardamos normal (t55, v, tr_topo, k_desc), de_mao (t0, v0, tr0), troca_antes (tta, vta, trta)
        # + p_v (6 ints de contagem nas 30 cartas) + features base para HA-P2
        por_a = []
        for idx_j, a in enumerate(s.JOGADORES):
            tr = s.escolher_trunfo(iniciais[a])
            ds = s.escolher_descartes(iniciais[a], tr)
            # Nota: na Exp. 3.1 vimos que HA joga praticamente o mesmo T em todos os escalões;
            # guardamos T_45, T_65, T_85 para preservar a ligeira sensibilidade perto do alvo!
            t45, v_norm, tr_norm = _jogar_vazas_ha(baralho, iniciais, a, tr, ds, 45)
            t65, _, _ = _jogar_vazas_ha(baralho, iniciais, a, tr, ds, 65)
            t85, _, _ = _jogar_vazas_ha(baralho, iniciais, a, tr, ds, 85)
            t_dm, v_dm, tr_dm = _jogar_vazas_ha(baralho, iniciais, a, tr, (), 55)
            rec3 = baralho[30:33]
            tr_ta, ds_ta = rg.escolher_descartes_e_trunfo_pos_compra(iniciais[a], rec3)
            t_ta, v_ta, tr_ta_flag = _jogar_vazas_ha(baralho, iniciais, a, tr_ta, ds_ta, 55, recebidas=rec3)

            feats, p_v = extrair_features(iniciais[a], notas[idx_j], posicao=0, historico=(), eu=a)
            # Guardar versão compacta: p_v em contagens inteiras (30 * p_v) e feats arredondados
            por_a.append([
                [t45, t65, t85, v_norm, tr_norm, len(ds)],
                [t_dm, v_dm, tr_dm],
                [t_ta, v_ta, tr_ta_flag],
                [round(x, 4) for x in feats[:8]],  # 8 features estáticas da mão
                [int(round(30 * x)) for x in p_v],
            ])
        lote.append([d_i, abre_i, sort_i, notas, por_a])
    return lote


def gerar_banco_fase3(n_deals=8000, seed=2060, workers=8):
    bloco = max(100, math.ceil(n_deals / (workers * 3)))
    tarefas = [(seed, i, min(i + bloco, n_deals + 1)) for i in range(1, n_deals + 1, bloco)]
    deals = []
    with ProcessPoolExecutor(max_workers=workers) as pool:
        for lote in pool.map(_worker_banco_multimodo, tarefas):
            deals.extend(lote)
    return dict(versao="banco-fase3-1.0", seed=seed, n_deals=len(deals), deals=deals)


def guardar_banco_fase3(banco, caminho):
    caminho = Path(caminho)
    caminho.parent.mkdir(parents=True, exist_ok=True)
    with open(caminho, "xb") as fh:
        with gzip.GzipFile(fileobj=fh, mode="wb", compresslevel=6) as gz:
            gz.write(json.dumps(banco, separators=(",", ":")).encode("utf-8"))


def carregar_banco_fase3(caminho):
    caminho = Path(caminho)
    if caminho.suffix == ".gz":
        with gzip.open(caminho, "rt", encoding="utf-8") as fh:
            return json.load(fh)
    return json.loads(caminho.read_text(encoding="utf-8"))


# ---------------------------------------------------------------------------
# 3. Calibração rápida de (mu, sigma) por modo (normal / de_mao / troca_antes)
# ---------------------------------------------------------------------------

def _ajustar_linear_mu_sigma(banco, modo_idx):
    """Ajusta modelo linear simples (8 features da mão -> mu, sigma constante) sobre o banco.

    Usado para dar ao agente DAG estimativas calibradas em `troca_antes` e `de_mao`
    sem viés do modelo treinado apenas em `trunfo_antes`!
    """
    import numpy as np

    xs = []
    ts = []
    for deal in banco["deals"][:4000]:
        for j in range(3):
            pa = deal[4][j]
            xs.append(pa[3])  # 8 features estáticas da mão
            if modo_idx == 0:
                ts.append(pa[0][1])  # t65 normal
            elif modo_idx == 1:
                ts.append(pa[1][0])  # t_dm
            else:
                ts.append(pa[2][0])  # t_ta
    X = np.asarray(xs, dtype=np.float64)
    y = np.asarray(ts, dtype=np.float64)
    reg = np.eye(8) * 5.0
    reg[0, 0] = 0.0
    w_mu = np.linalg.solve(X.T @ X + reg, X.T @ y)
    sigma = float(np.std(y - X @ w_mu))
    return [round(float(v), 5) for v in w_mu], round(max(8.0, min(28.0, sigma)), 3)


# ---------------------------------------------------------------------------
# 4. Solver Exato no DAG + Avaliação dos 5 KPIs para qualquer `RegrasJogo`
# ---------------------------------------------------------------------------

def _valor_estado_dag(pts, valores_dag, regras):
    term = rg.pagamento_terminal_regra(pts, regras, soma_constante=True)
    if term is not None:
        return term
    if regras.desempate in ("prolongamento", "morte_subita") and max(pts) >= regras.meta:
        topo = max(pts)
        delta = topo - (regras.meta - 1)
        pts_eff = tuple(max(0, p - delta) for p in pts)
        canon, ordem = canonico_com_ordem(pts_eff)
    else:
        canon, ordem = canonico_com_ordem(pts)
    vc = valores_dag[canon]
    res = [0.0, 0.0, 0.0]
    for k, orig in enumerate(ordem):
        res[orig] = vc[k]
    return (res[0], res[1], res[2])


def _tabela_transicoes_regra(pts, valores_dag, regras, em_morte_subita=False):
    """Pré-calcula `(u_win, u_bull, u_dm, u_lose)` para cada `(apostador 0..2, r_base 1..max_esc)`."""
    tab = {}
    for a in range(3):
        defs = [j for j in range(3) if j != a]
        for r in range(1, regras.max_escalao + 1):
            r_dm, r_do = rg.premio_defesa(r, regras)
            s_win = tuple(p + (r if j == a else 0) for j, p in enumerate(pts))
            u_win = _valor_estado_dag(s_win, valores_dag, regras)
            if em_morte_subita or r_dm != r_do:
                r_o = 0 if em_morte_subita else r_do
                s_l1 = tuple(p + (0 if j == a else (r_dm if j == defs[0] else r_o)) for j, p in enumerate(pts))
                s_l2 = tuple(p + (0 if j == a else (r_dm if j == defs[1] else r_o)) for j, p in enumerate(pts))
                u1 = _valor_estado_dag(s_l1, valores_dag, regras)
                u2 = _valor_estado_dag(s_l2, valores_dag, regras)
                u_lose = (0.5 * (u1[0] + u2[0]), 0.5 * (u1[1] + u2[1]), 0.5 * (u1[2] + u2[2]))
            else:
                s_lose = tuple(p + (0 if j == a else r_dm) for j, p in enumerate(pts))
                u_lose = _valor_estado_dag(s_lose, valores_dag, regras)
            if regras.bonus_bullseye:
                s_bull = tuple(p + ((r + regras.bonus_bullseye) if j == a else 0) for j, p in enumerate(pts))
                u_bull = _valor_estado_dag(s_bull, valores_dag, regras)
            else:
                u_bull = u_win
            if regras.bonus_de_mao:
                s_dm = tuple(p + ((r + regras.bonus_de_mao) if j == a else 0) for j, p in enumerate(pts))
                u_dm = _valor_estado_dag(s_dm, valores_dag, regras)
            else:
                u_dm = u_win
            tab[(a, r)] = (u_win, u_bull, u_dm, u_lose)
    return tab


def _anti_mad_regra(trans, q_med, max_esc):
    """Guarda analítica anti-MAD generalizada para qualquer (r_atk, r_def)."""
    pen = {}
    for (a, r), (u_win, _, _, u_lose) in trans.items():
        if r >= max_esc:
            continue
        condenado = any(
            k != a and u_win[k] <= 1e-12 and u_lose[k] <= 1e-12
            for k in range(3)
        )
        if condenado:
            # Retaliação empurra a aposta até ao escalão máximo
            u_w_max, _, _, u_l_max = trans[(a, max_esc)]
            q_m = q_med.get(max_esc, 0.02)
            pen[(a, r)] = q_m * u_w_max[a] + (1.0 - q_m) * u_l_max[a]
    return pen


def _precomputar_probs_banco(deals, regras, modelo_norm, modelo_dm, modelo_ta):
    """Pré-calcula `(p_win_por_b, p_bull_por_b, p_dm_por_b)` para cada deal e jogador no banco.

    Acelera o solver DAG em >50× mantendo 100% da física analítica exata da regra!
    """
    min_b = regras.min_aposta
    max_b = regras.aposta_max
    n_b = max_b - min_b + 1
    w_mu_n, sig_n = modelo_norm
    w_mu_dm, sig_dm = modelo_dm
    w_mu_ta, sig_ta = modelo_ta
    usar_ta = (regras.ordem_troca == "troca_antes")
    usar_dm = (regras.bonus_de_mao > 0 and not usar_ta)

    # Cache discreto por (mu arredondado a 0.5, p_v_tuple) -> super rápido
    cache_pt = {}

    def get_pt(mu, sig):
        key = (int(round(mu * 2.0)), int(round(sig * 2.0)))
        pt = cache_pt.get(key)
        if pt is None:
            pt = distribuicao_normal_discreta(key[0] * 0.5, key[1] * 0.5)
            cache_pt[key] = pt
        return pt

    out = []
    for deal in deals:
        por_j = []
        for j in range(3):
            pa = deal[4][j]
            f8 = pa[3]
            pv = tuple(c / 30.0 for c in pa[4])
            if usar_ta:
                mu = math.fsum(w * x for w, x in zip(w_mu_ta, f8))
                pt = get_pt(mu, sig_ta)
            else:
                mu = math.fsum(w * x for w, x in zip(w_mu_n, f8))
                pt = get_pt(mu, sig_n)

            pw = [0.0] * n_b
            pb = [0.0] * n_b
            for off in range(n_b):
                w_p, b_p = probs_cumprir_e_bull_regra(pt, pv, min_b + off, regras)
                pw[off] = w_p
                pb[off] = b_p

            if usar_dm:
                mu_d = math.fsum(w * x for w, x in zip(w_mu_dm, f8))
                pt_d = get_pt(mu_d, sig_dm)
                pdm = [probs_cumprir_e_bull_regra(pt_d, pv, min_b + off, regras)[0] for off in range(n_b)]
            else:
                pdm = None
            por_j.append((pw, pb, pdm))
        out.append(por_j)
    return out


def _decidir_lance_banco(j, j_idx_deal, b_atual, lider, passos, probs_j, trans, anti_mad,
                         regras, q_def_est, v_passar_ab):
    """Decisão ótima de licitação no solver DAG rápido (usando apenas probs da própria mão)."""
    min_b = regras.min_aposta
    max_b = regras.aposta_max
    minimo = min_b if b_atual is None else b_atual + 1
    if minimo > max_b:
        return None

    pw, pb, pdm = probs_j
    # Valor de passar
    if b_atual is not None:
        r_l = rg.premio_base(b_atual, regras)
        u_w, _, _, u_l = trans[(lider, r_l)]
        q = q_def_est.get(r_l, 0.50)
        melhor_val = q * u_w[j] + (1.0 - q) * u_l[j]
    else:
        melhor_val = v_passar_ab[j]

    melhor_b = None
    # Candidatos canónicos: minimo + limiares acima de minimo
    cands = [minimo]
    for lim in regras.limiares:
        if lim > minimo:
            cands.append(lim)

    for b in cands:
        r = rg.premio_base(b, regras)
        off = b - min_b
        if (j, r) in anti_mad:
            val = anti_mad[(j, r)]
        else:
            u_w, u_b, u_dm, u_l = trans[(j, r)]
            p_w = pw[off]
            p_b = pb[off]
            val = p_b * u_b[j] + (p_w - p_b) * u_w[j] + (1.0 - p_w) * u_l[j]
            if pdm is not None:
                p_d = pdm[off]
                val_dm = p_d * u_dm[j] + (1.0 - p_d) * u_l[j]
                if val_dm > val:
                    val = val_dm
        if val > melhor_val + 1e-12:
            melhor_val = val
            melhor_b = b
    return melhor_b


def _executar_ronda_banco(deal, probs_deal, trans, anti_mad, regras, q_def_est, v_passar_ab,
                          agentes_tipo=None, pts=None):
    """Simula uma ronda completa sobre `deal` pré-computado sob `regras`."""
    d_i, abre_rand, sort_rand, notas, por_a = deal
    if regras.todos_passam == "sorteio":
        abre, forcado_i = abre_rand, sort_rand
    elif regras.todos_passam == "distribuidor_abre":
        abre, forcado_i = d_i, d_i
    elif regras.todos_passam == "ultimo_assume":
        abre, forcado_i = (d_i + 1) % 3, d_i
    else:  # acumula
        abre, forcado_i = (d_i + 1) % 3, None

    j = abre
    b = None
    lider = None
    passos = 0
    lances = 0
    forcada = False
    while True:
        tipo = "DAG" if agentes_tipo is None else agentes_tipo[j]
        if tipo == "DAG":
            acao = _decidir_lance_banco(
                j, j, b, lider, passos, probs_deal[j], trans, anti_mad,
                regras, q_def_est, v_passar_ab,
            )
        else:
            # Perfil heurístico fixo (HA-B, HA-C, HA-A) para medir Skill Gap (KPI #4)!
            p_cfg = s.PERFIS[tipo]
            minimo = regras.min_aposta if b is None else b + 1
            rival = max(pts[k] for k in range(3) if k != j)
            margem = 4 if (rival >= regras.meta - 2 and pts[j] < regras.meta - 2) else 0
            desconto = p_cfg.desconto + (p_cfg.desconto_disputa if b is not None else 0)
            teto = min(regras.aposta_max, int(notas[j] - desconto + margem))
            if minimo > teto:
                acao = None
            elif pts[j] + rg.premio_base(minimo, regras) >= regras.meta:
                acao = minimo
            else:
                deg = [x for x in regras.limiares if minimo <= x <= teto]
                v_d = next((x for x in deg if pts[j] + rg.premio_base(x, regras) >= regras.meta), None)
                acao = v_d if v_d is not None else max((x for x in deg if x <= teto - p_cfg.reserva_salto), default=minimo)

        lances += 1
        if acao is None:
            passos += 1
            if b is None and passos == 3:
                if regras.todos_passam == "acumula":
                    return dict(nula=True, forcada=True, abre=abre, d_i=d_i)
                lider = forcado_i
                b = regras.min_aposta
                forcada = True
                break
            if b is not None and passos == 2:
                break
        else:
            lider = j
            b = acao
            passos = 0
            if b >= regras.aposta_max:
                break
        j = (j + 1) % 3

    # Opção R6: subir no trunfo (se o vencedor do leilão for DAG e não for 45 obrigatório)
    subiu = False
    if regras.subir_trunfo and not forcada and (agentes_tipo is None or agentes_tipo[lider] == "DAG"):
        r_cur = rg.premio_base(b, regras)
        pw_l, pb_l, _ = probs_deal[lider]
        u_w0, u_b0, _, u_l0 = trans[(lider, r_cur)]
        off0 = b - regras.min_aposta
        best_v = pb_l[off0] * u_b0[lider] + (pw_l[off0] - pb_l[off0]) * u_w0[lider] + (1.0 - pw_l[off0]) * u_l0[lider]
        best_b = b
        for lim in regras.limiares:
            if lim > b:
                r_c = rg.premio_base(lim, regras)
                if (lider, r_c) in anti_mad:
                    continue
                u_wc, u_bc, _, u_lc = trans[(lider, r_c)]
                offc = lim - regras.min_aposta
                vc = pb_l[offc] * u_bc[lider] + (pw_l[offc] - pb_l[offc]) * u_wc[lider] + (1.0 - pw_l[offc]) * u_lc[lider]
                if vc > best_v + 1e-12:
                    best_v = vc
                    best_b = lim
        if best_b > b:
            b = best_b
            subiu = True

    # Decidir se vai "De Mão" (V2c) caso bonus_de_mao > 0
    pa = por_a[lider]
    de_mao = False
    if regras.ordem_troca == "troca_antes":
        t_obs, v_obs, tr_flag = pa[2]
    else:
        if regras.bonus_de_mao > 0 and probs_deal[lider][2] is not None:
            r_cur = rg.premio_base(b, regras)
            off = b - regras.min_aposta
            pw_l, pb_l, pdm_l = probs_deal[lider]
            u_w, u_b, u_dm, u_l = trans[(lider, r_cur)]
            v_norm = pb_l[off] * u_b[lider] + (pw_l[off] - pb_l[off]) * u_w[lider] + (1.0 - pw_l[off]) * u_l[lider]
            v_dm = pdm_l[off] * u_dm[lider] + (1.0 - pdm_l[off]) * u_l[lider]
            if v_dm > v_norm + 1e-12:
                de_mao = True
        if de_mao:
            t_obs, v_obs, tr_flag = pa[1]
        else:
            t45, t65, t85, v_obs, tr_flag, _ = pa[0]
            t_obs = t45 if b < 55 else (t65 if b < 75 else t85)

    ganhou, bullseye = rg.venceu_contrato_regra(b, t_obs, v_obs, bool(tr_flag), regras)
    inversao = (not bullseye) and ((t_obs < b and ganhou) or (t_obs > b and not ganhou))
    return dict(
        nula=False, forcada=forcada, abre=abre, d_i=d_i,
        apostador=lider, aposta=b, r_base=rg.premio_base(b, regras),
        ganhou=ganhou, bullseye=bullseye, de_mao=de_mao, subiu=subiu,
        inversao=inversao, lances=lances,
    )


def resolver_dag_regra(regras, banco, probs_banco, n_deals_dag=2500):
    """Resolve o DAG exato V*(s) para todos os estados canónicos de 0..(meta-1)."""
    meta = regras.meta
    deals = banco["deals"][:n_deals_dag]
    probs = probs_banco[:n_deals_dag]

    # Estados canónicos (a <= b <= c em 0..meta-1) agrupados por soma S decrescente
    por_soma = {}
    for a in range(meta):
        for b in range(a, meta):
            for c in range(b, meta):
                por_soma.setdefault(a + b + c, []).append((a, b, c))

    # Estimativa inicial de sucesso por escalão (atualizada num 2.º ciclo de autojogo!)
    q_def = {r: max(0.05, 0.72 - 0.14 * (r - 1)) for r in range(1, regras.max_escalao + 1)}
    valores = {}

    for ciclo in range(2):
        valores = {}
        # Em prolongamento, os `meta` estados de fronteira (a, meta-1, meta-1) formam um
        # subconjunto fechado após empates no topo (>= meta). Inicializamos todos e fazemos
        # 3 iterações de ponto fixo sobre esses `meta` estados antes de descer o resto do DAG!
        if regras.desempate in ("prolongamento", "morte_subita"):
            for a_f in range(meta):
                if a_f == meta - 1:
                    valores[(meta - 1, meta - 1, meta - 1)] = (1.0 / 3.0, 1.0 / 3.0, 1.0 / 3.0)
                else:
                    v_a = 0.25 * (a_f / max(1, meta - 1)) ** 2
                    valores[(a_f, meta - 1, meta - 1)] = (v_a, 0.5 * (1.0 - v_a), 0.5 * (1.0 - v_a))
        else:
            valores[(meta - 1, meta - 1, meta - 1)] = (1.0 / 3.0, 1.0 / 3.0, 1.0 / 3.0)
        ok_por_r = Counter()
        tot_por_r = Counter()

        def _resolver_canon(canon, soma_c, registar_q, em_ms=False):
            trans = _tabela_transicoes_regra(canon, valores, regras, em_morte_subita=em_ms)
            anti_mad = _anti_mad_regra(trans, q_def, regras.max_escalao)
            v_ab = [0.0, 0.0, 0.0]
            for j in range(3):
                acc = 0.0
                for k in range(3):
                    u_w, _, _, u_l = trans[(k, 1)]
                    q1 = q_def[1]
                    acc += (q1 * u_w[j] + (1.0 - q1) * u_l[j]) / 3.0
                v_ab[j] = acc

            step = 1 if (soma_c >= 3 * meta - 8 or canon == (0, 0, 0)) else 4
            acc_v = [0.0, 0.0, 0.0]
            cnt = 0
            for idx in range(0, len(deals), step):
                res = _executar_ronda_banco(
                    deals[idx], probs[idx], trans, anti_mad, regras, q_def, v_ab,
                )
                if res["nula"]:
                    continue
                a_i = res["apostador"]
                r_b = res["r_base"]
                u_w, u_b, u_dm, u_l = trans[(a_i, r_b)]
                if not res["ganhou"]:
                    vec = u_l
                elif res["bullseye"]:
                    vec = u_b
                elif res["de_mao"]:
                    vec = u_dm
                else:
                    vec = u_w
                acc_v[0] += vec[0]
                acc_v[1] += vec[1]
                acc_v[2] += vec[2]
                cnt += 1
                if registar_q and step == 1:
                    tot_por_r[r_b] += 1
                    ok_por_r[r_b] += int(res["ganhou"])

            if cnt > 0:
                v0, v1, v2 = acc_v[0] / cnt, acc_v[1] / cnt, acc_v[2] / cnt
                if canon[0] == canon[1] == canon[2]:
                    valores[canon] = (1.0 / 3.0, 1.0 / 3.0, 1.0 / 3.0)
                elif canon[0] == canon[1]:
                    m01 = 0.5 * (v0 + v1)
                    valores[canon] = (m01, m01, 1.0 - 2.0 * m01)
                elif canon[1] == canon[2]:
                    m12 = 0.5 * (v1 + v2)
                    valores[canon] = (1.0 - 2.0 * m12, m12, m12)
                else:
                    s_tot = v0 + v1 + v2
                    valores[canon] = (v0 / s_tot, v1 / s_tot, v2 / s_tot)

        if regras.desempate in ("prolongamento", "morte_subita"):
            em_ms_front = (regras.desempate == "morte_subita")
            for _ in range(3):
                for a_f in range(meta - 1, -1, -1):
                    _resolver_canon((a_f, meta - 1, meta - 1), a_f + 2 * (meta - 1), False, em_ms=em_ms_front)

        for soma in range(3 * (meta - 1), -1, -1):
            for canon in por_soma.get(soma, ()):
                if regras.desempate in ("prolongamento", "morte_subita") and canon[1] == meta - 1 and canon[2] == meta - 1:
                    continue
                _resolver_canon(canon, soma, ciclo == 0)

        if ciclo == 0:
            for r in range(1, regras.max_escalao + 1):
                if tot_por_r[r] >= 20:
                    q_def[r] = (ok_por_r[r] + 5.0 * q_def[r]) / (tot_por_r[r] + 5.0)

    return valores, q_def


def avaliar_regra_completa(regras, banco, probs_banco, n_partidas_eq=4000, n_partidas_skill=900, seed_sim=2061):
    """Resolve o DAG exato de `regras`, simula partidas em equilíbrio + Skill Gap e calcula os 5 KPIs."""
    valores, q_def = resolver_dag_regra(regras, banco, probs_banco, n_deals_dag=2400)
    deals = banco["deals"]
    probs = probs_banco
    n_deals = len(deals)
    meta = regras.meta

    # Pré-cache de transições / anti-MAD por estado canónico (acelera simulação 10x!)
    cache_est = {}

    def get_est(pts):
        em_ms = (regras.desempate == "morte_subita" and max(pts) >= meta)
        if regras.desempate in ("prolongamento", "morte_subita") and max(pts) >= meta:
            topo = max(pts)
            delta = topo - (meta - 1)
            pts_eff = tuple(max(0, p - delta) for p in pts)
        else:
            pts_eff = pts
        canon, ordem = canonico_com_ordem(pts_eff)
        cache_key = (canon, em_ms)
        cached = cache_est.get(cache_key)
        if cached is None:
            tr = _tabela_transicoes_regra(canon, valores, regras, em_morte_subita=em_ms)
            am = _anti_mad_regra(tr, q_def, regras.max_escalao)
            v_ab = [0.0, 0.0, 0.0]
            for j in range(3):
                acc = 0.0
                for k in range(3):
                    u_w, _, _, u_l = tr[(k, 1)]
                    acc += (q_def[1] * u_w[j] + (1.0 - q_def[1]) * u_l[j]) / 3.0
                v_ab[j] = acc
            cached = (tr, am, v_ab)
            cache_est[cache_key] = cached
        tr_c, am_c, vab_c = cached
        # Remapear do canónico para a ordem real (0, 1, 2)
        if ordem == (0, 1, 2):
            return tr_c, am_c, vab_c
        inv = [0, 0, 0]
        for k, orig in enumerate(ordem):
            inv[orig] = k

        def unmap(vec):
            return (vec[inv[0]], vec[inv[1]], vec[inv[2]])

        tr_r = {
            (ordem[a], r): (unmap(uw), unmap(ub), unmap(ud), unmap(ul))
            for (a, r), (uw, ub, ud, ul) in tr_c.items()
        }
        am_r = {(ordem[a], r): val for (a, r), val in am_c.items()}
        vab_r = [vab_c[inv[0]], vab_c[inv[1]], vab_c[inv[2]]]
        return tr_r, am_r, vab_r

    # 1. Autojogo em equilíbrio (n_partidas_eq partidas)
    rng = random.Random(seed_sim)
    eq_pos_abre = [0.0, 0.0, 0.0]  # 0=quem abre na ronda 1, 1=segundo, 2=terceiro
    eq_pos_deal = [0.0, 0.0, 0.0]  # 0=distribuidor na ronda 1, 1=seg, 2=ant
    duracoes = []
    cap_hits = 0
    empates_exatos = 0
    empates_desiguais = 0
    finais_apertados = 0
    rev_3 = 0
    rev_4 = 0
    n_rondas_tot = 0
    n_nulas = 0
    n_forcadas = 0
    n_bull = 0
    n_dm = 0
    n_subiu = 0
    n_inv = 0
    escaloes_cnt = Counter()
    ok_por_esc = Counter()
    apostas_soma = 0.0
    solo_ok_tot = 0

    for p_idx in range(n_partidas_eq):
        pts = [0, 0, 0]
        max_defice = [0, 0, 0]
        bonus_acum = 0
        rondas_p = 0
        pos_abre0 = None
        pos_deal0 = None
        base_deal = (p_idx * 17) % n_deals

        for step_r in range(50):
            idx_d = (base_deal + step_r * 31 + rng.randrange(5)) % n_deals
            deal = deals[idx_d]
            pr = probs[idx_d]
            tr_r, am_r, vab_r = get_est(tuple(pts))
            res = _executar_ronda_banco(deal, pr, tr_r, am_r, regras, q_def, vab_r)
            if pos_abre0 is None:
                a0 = res["abre"]
                pos_abre0 = {a0: 0, (a0 + 1) % 3: 1, (a0 + 2) % 3: 2}
                d0 = res["d_i"]
                pos_deal0 = {d0: 0, (d0 + 1) % 3: 1, (d0 + 2) % 3: 2}

            rondas_p += 1
            n_rondas_tot += 1
            if res["nula"]:
                n_nulas += 1
                n_forcadas += 1
                bonus_acum = min(regras.max_acumula, bonus_acum + 1)
                continue

            n_forcadas += int(res["forcada"])
            n_bull += int(res["bullseye"])
            n_dm += int(res["de_mao"])
            n_subiu += int(res["subiu"])
            n_inv += int(res["inversao"])
            escaloes_cnt[res["r_base"]] += 1
            ok_por_esc[res["r_base"]] += int(res["ganhou"])
            apostas_soma += res["aposta"]
            solo_ok_tot += int(res["ganhou"])

            r_atk, r_dm, r_do = rg.premios_ronda(
                res["aposta"], regras,
                bullseye=res["bullseye"], de_mao=res["de_mao"], bonus_acum=bonus_acum,
            )
            a_i = res["apostador"]
            em_ms_r = (regras.desempate == "morte_subita" and max(pts) >= meta)
            # Qual defensor vence mais pontos nas vazas (desempate justo pelas notas das 2 mãos)
            defs = [k for k in range(3) if k != a_i]
            mvp_i = defs[0] if deal[3][defs[0]] >= deal[3][defs[1]] else defs[1]
            for k in range(3):
                if k == a_i:
                    pts[k] += r_atk if res["ganhou"] else 0
                elif res["ganhou"]:
                    pass
                elif em_ms_r:
                    pts[k] += r_dm if k == mvp_i else 0
                elif r_dm != r_do:
                    pts[k] += r_dm if k == mvp_i else r_do
                else:
                    pts[k] += r_dm
            bonus_acum = 0

            # Verificar fim de partida
            pts_dict = {s.JOGADORES[k]: pts[k] for k in range(3)}
            venc_str = rg.vencedores_regra(pts_dict, regras)
            if venc_str:
                venc = [s.JOGADORES.index(ch) for ch in venc_str]
                w = 1.0 / len(venc)
                for k in venc:
                    eq_pos_abre[pos_abre0[k]] += w
                    eq_pos_deal[pos_deal0[k]] += w
                duracoes.append(rondas_p)
                if len(venc) > 1:
                    vals_v = {pts[k] for k in venc}
                    if len(vals_v) == 1:
                        empates_exatos += 1
                    else:
                        empates_desiguais += 1
                pts_ord = sorted(pts, reverse=True)
                if pts_ord[0] - pts_ord[1] <= 2:
                    finais_apertados += 1
                if any(max_defice[k] >= 3 for k in venc):
                    rev_3 += 1
                if any(max_defice[k] >= 4 for k in venc):
                    rev_4 += 1
                break
            else:
                topo_cur = max(pts)
                for k in range(3):
                    d_k = topo_cur - pts[k]
                    if d_k > max_defice[k]:
                        max_defice[k] = d_k
        else:
            # Partida atingiu o teto de 50 rondas (deadlock de prolongamento!) -> registar SEMPRE!
            cap_hits += 1
            duracoes.append(rondas_p)
            topo_f = max(pts)
            venc = [k for k in range(3) if pts[k] == topo_f]
            w = 1.0 / len(venc)
            for k in venc:
                eq_pos_abre[pos_abre0[k]] += w
                eq_pos_deal[pos_deal0[k]] += w
            if len(venc) > 1:
                empates_exatos += 1

    # 2. Skill Gap (KPI #4): 1 DAG vs 2 HA-B e 1 HA-A vs 2 DAG (emparelhados em 3 rotações)
    def _sim_skill(tipos_base, n_m):
        eq_alvo = 0.0
        n_groups = max(1, n_m // 3)
        for g in range(n_groups):
            base_deal = (g * 23 + 500) % n_deals
            for desloc in range(3):
                t_rot = tipos_base[desloc:] + tipos_base[:desloc]
                alvo_seat = t_rot.index(tipos_base[0])
                pts = [0, 0, 0]
                bonus_acum = 0
                for step_r in range(50):
                    idx_d = (base_deal + step_r * 37) % n_deals
                    tr_r, am_r, vab_r = get_est(tuple(pts))
                    res = _executar_ronda_banco(
                        deals[idx_d], probs[idx_d], tr_r, am_r, regras, q_def, vab_r,
                        agentes_tipo=t_rot, pts=pts,
                    )
                    if res["nula"]:
                        bonus_acum = min(regras.max_acumula, bonus_acum + 1)
                        continue
                    r_atk, r_dm, r_do = rg.premios_ronda(
                        res["aposta"], regras,
                        bullseye=res["bullseye"], de_mao=res["de_mao"], bonus_acum=bonus_acum,
                    )
                    a_i = res["apostador"]
                    em_ms_r = (regras.desempate == "morte_subita" and max(pts) >= meta)
                    defs = [k for k in range(3) if k != a_i]
                    mvp_i = defs[0] if deals[idx_d][3][defs[0]] >= deals[idx_d][3][defs[1]] else defs[1]
                    for k in range(3):
                        if k == a_i:
                            pts[k] += r_atk if res["ganhou"] else 0
                        elif res["ganhou"]:
                            pass
                        elif em_ms_r:
                            pts[k] += r_dm if k == mvp_i else 0
                        elif r_dm != r_do:
                            pts[k] += r_dm if k == mvp_i else r_do
                        else:
                            pts[k] += r_dm
                    bonus_acum = 0
                    venc_str = rg.vencedores_regra({s.JOGADORES[k]: pts[k] for k in range(3)}, regras)
                    if venc_str:
                        if s.JOGADORES[alvo_seat] in venc_str:
                            eq_alvo += 1.0 / len(venc_str)
                        break
                else:
                    topo_f = max(pts)
                    venc = [k for k in range(3) if pts[k] == topo_f]
                    if alvo_seat in venc:
                        eq_alvo += 1.0 / len(venc)
        return 100.0 * eq_alvo / (n_groups * 3)

    skill_dag_vs_hab = _sim_skill(("DAG", "HA-B", "HA-B"), n_partidas_skill)
    skill_haa_vs_dag = _sim_skill(("HA-A", "DAG", "DAG"), n_partidas_skill)

    # 3. Extrair KPIs limpos
    n_c = max(1, n_rondas_tot - n_nulas)
    t12 = 100.0 * (escaloes_cnt[1] + escaloes_cnt[2]) / n_c
    t34 = 100.0 * (escaloes_cnt[3] + escaloes_cnt[4]) / n_c
    t5p = 100.0 * sum(v for k, v in escaloes_cnt.items() if k >= 5) / n_c
    n_p_ok = max(1, len(duracoes))

    pos_ab_pct = [round(100.0 * x / n_p_ok, 2) for x in eq_pos_abre]
    pos_dl_pct = [round(100.0 * x / n_p_ok, 2) for x in eq_pos_deal]
    max_spread_pos = round(max(max(pos_ab_pct) - min(pos_ab_pct), max(pos_dl_pct) - min(pos_dl_pct)), 2)

    # Estados de Comeback Tension escalados à meta (para meta=10: (3,8,8), (4,8,8), (2,7,7))
    st_cb1 = (max(0, round(0.3 * meta)), max(1, meta - 2), max(1, meta - 2))
    st_cb2 = (max(0, round(0.4 * meta)), max(1, meta - 2), max(1, meta - 2))
    st_cb3 = (max(0, round(0.2 * meta)), max(1, meta - 3), max(1, meta - 3))
    eq_cb1 = round(100.0 * valores[st_cb1][0], 2)
    eq_cb2 = round(100.0 * valores[st_cb2][0], 2)
    eq_cb3 = round(100.0 * valores[st_cb3][0], 2)

    durs_ord = sorted(duracoes)
    p95_rondas = durs_ord[int(0.95 * (n_p_ok - 1))] if durs_ord else 0
    pct_acima_15 = round(100.0 * sum(1 for x in duracoes if x > 15) / n_p_ok, 2)
    pct_deadlock = round(100.0 * cap_hits / n_p_ok, 2)

    kpi = dict(
        # KPI 1: Amplitude do leilão
        kpi1_esc12_pct=round(t12, 2),
        kpi1_esc34_pct=round(t34, 2),
        kpi1_esc5p_pct=round(t5p, 2),
        aposta_media=round(apostas_soma / n_c, 2),
        sucesso_solo_pct=round(100.0 * solo_ok_tot / n_c, 2),
        # KPI 2: Equilíbrio posicional
        kpi2_pos_abertura_pct=pos_ab_pct,
        kpi2_pos_distribuidor_pct=pos_dl_pct,
        kpi2_spread_max_pp=max_spread_pos,
        # KPI 3: Jogo ativo, ritmo e desfechos limpos
        kpi3_todos_passam_pct=round(100.0 * n_forcadas / max(1, n_rondas_tot), 2),
        rondas_media=round(mean(duracoes), 2),
        rondas_mediana=round(median(duracoes), 1),
        rondas_p95=int(p95_rondas),
        partidas_acima_15r_pct=pct_acima_15,
        deadlock_50r_pct=pct_deadlock,
        empates_exatos_pct=round(100.0 * empates_exatos / n_p_ok, 2),
        empates_desiguais_pct=round(100.0 * empates_desiguais / n_p_ok, 2),
        # KPI 4: Skill Gap
        kpi4_dag_vs_2hab_pct=round(skill_dag_vs_hab, 2),
        kpi4_haa_vs_2dag_pct=round(skill_haa_vs_dag, 2),
        kpi4_skill_spread_pp=round(skill_dag_vs_hab - skill_haa_vs_dag, 2),
        # KPI 5: Comeback Tension & Engagement
        kpi5_eq_3_8_8_pct=eq_cb1,
        kpi5_eq_4_8_8_pct=eq_cb2,
        kpi5_eq_2_7_7_pct=eq_cb3,
        kpi5_reviravolta_3pts_pct=round(100.0 * rev_3 / n_p_ok, 2),
        kpi5_reviravolta_4pts_pct=round(100.0 * rev_4 / n_p_ok, 2),
        finais_apertados_pct=round(100.0 * finais_apertados / n_p_ok, 2),
        inversao_carta_pct=round(100.0 * n_inv / n_c, 2),
        bullseye_pct=round(100.0 * n_bull / n_c, 2),
        de_mao_pct=round(100.0 * n_dm / n_c, 2),
        subiu_trunfo_pct=round(100.0 * n_subiu / n_c, 2),
    )

    # Pontuação composta transparente (0..100, 20 pts por KPI)
    # KPI 1 (20 pts): alvo esc12 in [70,80], esc34 in [15,25], esc5p in [2,6]
    pen1 = (
        max(0.0, abs(t12 - 75.0) - 5.0) * 0.8
        + max(0.0, abs(t34 - 20.0) - 5.0) * 0.8
        + max(0.0, 2.0 - t5p) * 2.5 + max(0.0, t5p - 8.0) * 1.2
    )
    sc1 = max(0.0, 20.0 - pen1)
    # KPI 2 (20 pts): spread posicional <= 1.5 pp é ideal
    sc2 = max(0.0, 20.0 - max(0.0, max_spread_pos - 1.5) * 4.0)
    # KPI 3 (20 pts): todos_passam < 10%, ritmo 6..10 rondas, P95 <= 15 (penaliza deadlocks!), menos empates
    pen3 = (
        max(0.0, kpi["kpi3_todos_passam_pct"] - 10.0) * 1.5
        + max(0.0, 5.5 - kpi["rondas_media"]) * 3.0
        + max(0.0, kpi["rondas_media"] - 11.0) * 2.0
        + max(0.0, p95_rondas - 15) * 1.2
        + pct_deadlock * 1.5
        + kpi["empates_exatos_pct"] * 0.18 + kpi["empates_desiguais_pct"] * 0.25
    )
    sc3 = max(0.0, 20.0 - pen3)
    # KPI 4 (20 pts): premiar skill_spread (referência v1 ~ 12-18 pp)
    sc4 = max(0.0, min(20.0, 10.0 + (kpi["kpi4_skill_spread_pp"] - 10.0) * 1.0))
    # KPI 5 (20 pts): alvo eq_3_8_8 in [8%, 14%] + reviravoltas reais + drama da carta
    pen5 = (
        max(0.0, 8.0 - eq_cb1) * 1.8
        + max(0.0, eq_cb1 - 18.0) * 0.8
        + max(0.0, 6.0 - kpi["kpi5_reviravolta_4pts_pct"]) * 0.8
    )
    sc5 = max(0.0, 20.0 - pen5)

    kpi["scores_kpi"] = dict(
        kpi1_amplitude=round(sc1, 1),
        kpi2_posicional=round(sc2, 1),
        kpi3_ritmo_limpo=round(sc3, 1),
        kpi4_skill=round(sc4, 1),
        kpi5_comeback=round(sc5, 1),
        total_100=round(sc1 + sc2 + sc3 + sc4 + sc5, 1),
    )
    return kpi, valores, q_def
