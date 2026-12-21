"""Experiência 2.2: Modelo paramétrico simples P(T, v | x, H_leilão) (HA-P2 e HA-P2-DAG).

Ajusta apenas 24 coeficientes interpretáveis (12 para a média E[T] por Ridge OLS fechado
e 12 para log Std[T] por máxima verosimilhança gaussiana Newton-Raphson) + prior
hipergeométrico exato P(v) (0 parâmetros) + convolução analítica exata Bullseye/Lucky/Unlucky.

Valida calibração preditiva em seed 2043 e avalia fora da amostra em seed 2044 (duelos
diretos emparelhados, mesa mista e auto-jogo 3x HA-P2-DAG).
"""
import argparse
import itertools
import json
import math
import random
import sys
import time
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from statistics import mean

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT / "motor") not in sys.path:
    sys.path.insert(0, str(ROOT / "motor"))

import sueca_ha as s
from dag_equilibrio import AgenteDAG, venceu_contrato
from licitacao_prob import Modelo, probabilidade
from modelo_tv import (
    AgenteHAP2Base,
    AgenteHAP2DAG,
    N_FEATURES,
    NOMES_FEATURES,
    VALORES_TOPO,
    V_TO_IDX,
    ModeloTV,
    extrair_features,
)

PERMS = tuple(itertools.permutations(range(3)))
ALVOS_VAL = (45, 50, 55, 60, 65, 75, 85)


# ---------------------------------------------------------------------------
# 1. Geração paralela de dados (mão + contexto público de leilão + (T, v))
# ---------------------------------------------------------------------------
_GEN_POLS = None


def _init_gen_worker(dados_base, dados_dag_maior, dados_dag_todos):
    global _GEN_POLS
    _GEN_POLS = {
        "HA-P-M": Modelo(dados_base, desempate="maior", soma_constante=True).decidir,
        "HA-P-T": Modelo(dados_base, desempate="todos", soma_constante=True).decidir,
        "HA-DAG-M": AgenteDAG(dados_dag_maior).decidir,
        "HA-DAG-T": AgenteDAG(dados_dag_todos).decidir,
    }


def _simular_t_v(baralho, iniciais, apostador, aposta_ref):
    tr = s.escolher_trunfo(iniciais[apostador])
    ds = s.escolher_descartes(iniciais[apostador], tr)
    k = len(ds)
    v_topo = s.VALOR[baralho[30 + k][0]]
    maos = {j: list(iniciais[j]) for j in s.JOGADORES}
    for c in ds:
        maos[apostador].remove(c)
    maos[apostador].extend(baralho[30:30 + k])
    jogadas, j, t = (), apostador, 0
    for _ in range(10):
        mesa = ()
        for _ in range(3):
            v = s.Vista(j, tuple(maos[j]), apostador, aposta_ref, tr, mesa, jogadas,
                        t, ds if j == apostador else ())
            c, _ = s.jogar(v)
            maos[j].remove(c)
            mesa += ((j, c),)
            j = s.seguinte(j)
        jogadas += mesa
        j = s.ganhar(mesa, tr)
        if j == apostador:
            t += sum(s.VALOR[c[0]] for _, c in mesa)
    return t, v_topo


def _worker_gerar_dados(args):
    seed, inicio, fim = args
    xs, pvs, ts, vs_idx, notas_raw, ctx_tipos = [], [], [], [], [], []
    perfis_pool = (
        ("HA-DAG-M", "HA-DAG-M", "HA-DAG-M"),
        ("HA-DAG-T", "HA-DAG-T", "HA-DAG-T"),
        ("HA-P-M", "HA-P-M", "HA-P-M"),
        ("HA-DAG-M", "HA-B", "HA-C"),
        ("HA-B", "HA-B", "HA-C"),
    )
    alvos_amostra = (45, 45, 45, 55, 55, 55, 65, 65, 75, 85)

    for idx in range(inicio, fim):
        chave = f"{seed}/{idx}"
        rng = random.Random(chave + "/gen")
        d = rng.choice(s.JOGADORES)
        rngs, baralho, abre, sorteado, maos = s.distribuir(chave, d)
        iniciais = {j: tuple(m) for j, m in maos.items()}
        notas = {j: s.planos(iniciais[j]) for j in s.JOGADORES}
        nota_max = {j: max(notas[j].values()) for j in s.JOGADORES}

        fase = idx % 3
        pts = {j: rng.randint(0, 4) if fase == 0 else (rng.randint(3, 7) if fase == 1 else rng.randint(5, 9))
               for j in s.JOGADORES}
        agentes = dict(zip(s.JOGADORES, perfis_pool[idx % len(perfis_pool)]))

        a_vinc, b_vinc, hist, _ = s.leilao(abre, sorteado, agentes, pts, notas, rngs,
                                           politicas=_GEN_POLS, maos=iniciais)

        pos_map = {abre: 0, s.seguinte(abre): 1, s.seguinte(s.seguinte(abre)): 2}
        hist_pub = []
        vistas_por_j = {j: [] for j in s.JOGADORES}
        for passo in hist:
            jog, ap = passo["jogador"], passo["aposta"]
            vistas_por_j[jog].append((pos_map[jog], tuple(hist_pub)))
            hist_pub.append((jog, ap))

        for j in s.JOGADORES:
            if not vistas_por_j[j]:
                continue
            v_esc = vistas_por_j[j][-1] if (j == a_vinc or len(vistas_por_j[j]) == 1 or idx % 2 == 0) else vistas_por_j[j][0]
            pos_j, hp_j = v_esc
            feats, p_v = extrair_features(iniciais[j], nota_max[j], posicao=pos_j, historico=hp_j, eu=j)
            b_ref = b_vinc if j == a_vinc else rng.choice(alvos_amostra)
            t_obs, v_obs = _simular_t_v(baralho, iniciais, j, b_ref)

            ct = 2 if feats[10] > 0.5 else (1 if feats[9] >= 0.99 else 0)
            xs.append(feats)
            pvs.append(p_v)
            ts.append(t_obs)
            vs_idx.append(V_TO_IDX[v_obs])
            notas_raw.append(nota_max[j])
            ctx_tipos.append(ct)

    return (
        np.asarray(xs, dtype=np.float64),
        np.asarray(pvs, dtype=np.float64),
        np.asarray(ts, dtype=np.float64),
        np.asarray(vs_idx, dtype=np.int32),
        np.asarray(notas_raw, dtype=np.float64),
        np.asarray(ctx_tipos, dtype=np.int32),
    )


def gerar_dataset(n_deals, seed, dados_base, dados_dag_maior, dados_dag_todos, workers=10):
    bloco = max(100, n_deals // (workers * 3))
    tarefas = [(seed, i, min(i + bloco, n_deals + 1)) for i in range(1, n_deals + 1, bloco)]
    partes = []
    with ProcessPoolExecutor(
        max_workers=workers,
        initializer=_init_gen_worker,
        initargs=(dados_base, dados_dag_maior, dados_dag_todos),
    ) as pool:
        for res in pool.map(_worker_gerar_dados, tarefas):
            partes.append(res)
    return tuple(np.concatenate([p[k] for p in partes], axis=0) for k in range(6))


# ---------------------------------------------------------------------------
# 2. Ajuste fechado (Ridge OLS para mu + Newton-Raphson MLE para log sigma)
# ---------------------------------------------------------------------------
def ajustar_modelo_parametrico(ds_train, ds_val, lam_mu=5.0, lam_sigma=25.0):
    """Ajusta N(mu(x,H), sigma(x,H)^2) por máxima verosimilhança gaussiana em < 0,1s."""
    X_tr, _, T_tr, _, _, _ = ds_train
    X_va, PV_va, T_va, V_va, N_va, C_va = ds_val

    # 1. Média mu(x) = X @ w_mu via Ridge OLS (não regulariza o intercepto w[0])
    reg_mu = np.eye(N_FEATURES) * lam_mu
    reg_mu[0, 0] = 0.0
    w_mu = np.linalg.solve(X_tr.T @ X_tr + reg_mu, X_tr.T @ T_tr)

    # 2. Log-escala log sigma(x) = X @ w_s via MLE exata:
    #    L(w_s) = sum_i [ X_i w_s + 0.5 * r_i^2 * exp(-2 X_i w_s) ] + 0.5 * lam * ||w_s[1:]||^2
    res2 = (T_tr - X_tr @ w_mu) ** 2
    w_s = np.zeros(N_FEATURES, dtype=np.float64)
    w_s[0] = 0.5 * math.log(max(1.0, float(np.mean(res2))))
    reg_s = np.eye(N_FEATURES) * lam_sigma
    reg_s[0, 0] = 0.0

    for _ in range(12):
        eta = np.clip(X_tr @ w_s, math.log(6.0), math.log(35.0))
        ratio = res2 * np.exp(-2.0 * eta)
        grad = X_tr.T @ (1.0 - ratio) + reg_s @ w_s
        # Hessiana exata: X^T diag(2 * ratio) X + reg_s (sempre definida positiva)
        hess = (X_tr.T * (2.0 * ratio)) @ X_tr + reg_s
        passo = np.linalg.solve(hess, grad)
        w_s -= passo
        if float(np.max(np.abs(passo))) < 1e-7:
            break

    # 1 passo de WLS na média ponderado por 1/sigma_i^2 (Gauss-Markov eficiente)
    inv_var = np.exp(-2.0 * np.clip(X_tr @ w_s, math.log(6.0), math.log(35.0)))
    w_mu = np.linalg.solve((X_tr.T * inv_var) @ X_tr + reg_mu * np.mean(inv_var),
                           (X_tr.T * inv_var) @ T_tr)
    res2 = (T_tr - X_tr @ w_mu) ** 2
    for _ in range(6):
        eta = np.clip(X_tr @ w_s, math.log(6.0), math.log(35.0))
        ratio = res2 * np.exp(-2.0 * eta)
        grad = X_tr.T @ (1.0 - ratio) + reg_s @ w_s
        hess = (X_tr.T * (2.0 * ratio)) @ X_tr + reg_s
        passo = np.linalg.solve(hess, grad)
        w_s -= passo
        if float(np.max(np.abs(passo))) < 1e-7:
            break

    modelo_json = dict(
        versao="tv-hap2-parametrico-2.2",
        features=list(NOMES_FEATURES),
        n_parametros=2 * N_FEATURES,
        n_amostras_treino=int(len(X_tr)),
        n_amostras_val=int(len(X_va)),
        w_mu=[round(float(v), 5) for v in w_mu],
        w_log_sigma=[round(float(v), 5) for v in w_s],
        sigma_min=6.0,
        sigma_max=35.0,
        coeficientes_interpretaveis={
            nome: dict(delta_mu_pts=round(float(m), 3), mult_sigma=round(math.exp(float(s_v)), 4))
            for nome, m, s_v in zip(NOMES_FEATURES, w_mu, w_s)
        },
    )

    # Validação completa fora da amostra (seed 2043) usando inferência stdlib exata
    mod = ModeloTV(modelo_json)
    dados_base = json.loads((ROOT / "modelos" / "modelo_licitacao.json").read_text(encoding="utf-8"))
    coef_log = dados_base["coeficientes"]

    n_va = len(X_va)
    pw_tv = np.zeros((n_va, len(ALVOS_VAL)), dtype=np.float64)
    pw_log = np.zeros((n_va, len(ALVOS_VAL)), dtype=np.float64)
    y_win = np.zeros((n_va, len(ALVOS_VAL)), dtype=np.float64)
    mu_pred = np.zeros(n_va, dtype=np.float64)
    sig_pred = np.zeros(n_va, dtype=np.float64)

    for i in range(n_va):
        f_i = X_va[i].tolist()
        pv_i = PV_va[i].tolist()
        mu_i, sig_i = mod.prever_mu_sigma(f_i)
        mu_pred[i], sig_pred[i] = mu_i, sig_i
        probs_all = mod.prever_probs_features(f_i, pv_i)
        t_i = int(round(T_va[i]))
        v_i = VALORES_TOPO[int(V_va[i])]
        n_i = float(N_va[i])
        for ai, b in enumerate(ALVOS_VAL):
            pw_tv[i, ai] = probs_all[b - 45]
            pw_log[i, ai] = probabilidade(coef_log, n_i, b)
            y_win[i, ai] = 1.0 if venceu_contrato(b, t_i, v_i) else 0.0

    pw_tv_c = np.clip(pw_tv, 1e-6, 1.0 - 1e-6)
    pw_log_c = np.clip(pw_log, 1e-6, 1.0 - 1e-6)
    bce_tv = float(-np.mean(y_win * np.log(pw_tv_c) + (1.0 - y_win) * np.log(1.0 - pw_tv_c)))
    bce_log = float(-np.mean(y_win * np.log(pw_log_c) + (1.0 - y_win) * np.log(1.0 - pw_log_c)))
    brier_tv = float(np.mean((pw_tv_c - y_win) ** 2))
    brier_log = float(np.mean((pw_log_c - y_win) ** 2))

    por_ctx = {}
    for ct_id, nome_ct in ((0, "abertura"), (1, "O2_passaram"), (2, "disputada")):
        mask = (C_va == ct_id)
        if np.sum(mask) > 0:
            por_ctx[nome_ct] = dict(
                n=int(np.sum(mask)),
                bce_tv=round(float(-np.mean(y_win[mask] * np.log(pw_tv_c[mask]) + (1.0 - y_win[mask]) * np.log(1.0 - pw_tv_c[mask]))), 5),
                bce_log=round(float(-np.mean(y_win[mask] * np.log(pw_log_c[mask]) + (1.0 - y_win[mask]) * np.log(1.0 - pw_log_c[mask]))), 5),
                brier_tv=round(float(np.mean((pw_tv_c[mask] - y_win[mask]) ** 2)), 5),
                brier_log=round(float(np.mean((pw_log_c[mask] - y_win[mask]) ** 2)), 5),
            )

    por_alvo = {}
    for ai, b in enumerate(ALVOS_VAL):
        por_alvo[str(b)] = dict(
            obs_pct=round(100.0 * float(np.mean(y_win[:, ai])), 2),
            pred_tv_pct=round(100.0 * float(np.mean(pw_tv_c[:, ai])), 2),
            pred_log_pct=round(100.0 * float(np.mean(pw_log_c[:, ai])), 2),
            brier_tv=round(float(np.mean((pw_tv_c[:, ai] - y_win[:, ai]) ** 2)), 5),
            brier_log=round(float(np.mean((pw_log_c[:, ai] - y_win[:, ai]) ** 2)), 5),
        )

    prior_unif = np.asarray([20, 4, 4, 4, 4, 4], dtype=np.float64) / 40.0
    nll_v_hiper = float(-np.mean(np.log(np.clip(PV_va[np.arange(n_va), V_va], 1e-7, 1.0))))
    nll_v_unif = float(-np.mean(np.log(prior_unif[V_va])))

    diag_val = dict(
        bce_tv=round(bce_tv, 5),
        bce_log_v12=round(bce_log, 5),
        ganho_bce_pct=round(100.0 * (bce_log - bce_tv) / bce_log, 2),
        brier_tv=round(brier_tv, 5),
        brier_log_v12=round(brier_log, 5),
        ganho_brier_pct=round(100.0 * (brier_log - brier_tv) / brier_log, 2),
        mae_t=round(float(np.mean(np.abs(mu_pred - T_va))), 3),
        rmse_t=round(float(np.sqrt(np.mean((mu_pred - T_va) ** 2))), 3),
        sigma_medio=round(float(np.mean(sig_pred)), 2),
        sigma_min_obs=round(float(np.min(sig_pred)), 2),
        sigma_max_obs=round(float(np.max(sig_pred)), 2),
        nll_v_hipergeometrico=round(nll_v_hiper, 5),
        nll_v_baralho_uniforme=round(nll_v_unif, 5),
        por_contexto=por_ctx,
        por_alvo=por_alvo,
    )
    return modelo_json, diag_val


# ---------------------------------------------------------------------------
# 3. Avaliação paralela fora da amostra (seed 2044)
# ---------------------------------------------------------------------------
_EV2_POLS = None
_EV2_DESEMPATE = None


def _init_eval2_worker(dados_base, dados_dag, dados_tv, desempate):
    global _EV2_POLS, _EV2_DESEMPATE
    _EV2_DESEMPATE = desempate
    _EV2_POLS = {
        "HA-P2-DAG": AgenteHAP2DAG(dados_tv, dados_dag).decidir,
        "HA-P2": AgenteHAP2Base(dados_tv, dados_base, desempate=desempate, soma_constante=True).decidir,
        "HA-DAG": AgenteDAG(dados_dag).decidir,
        "HA-P(0.5)": Modelo(dados_base, desempate=desempate, soma_constante=True).decidir,
    }


def _bootstrap_ic(amostras, n_boot=2000, seed=999):
    rng = random.Random(seed)
    n = len(amostras)
    medias = [sum(amostras[rng.randrange(n)] for _ in range(n)) / n for _ in range(n_boot)]
    medias.sort()
    return round(100.0 * medias[int(0.025 * n_boot)], 3), round(100.0 * medias[int(0.975 * n_boot)], 3)


def _worker_duelo2(args):
    seed, inicio, fim, cand, adv = args
    eq_i, tot_i = [], []
    for i in range(inicio, fim):
        se = st = 0.0
        for rot in range(3):
            perfis = [adv, adv, adv]
            perfis[rot] = cand
            ag = dict(zip(s.JOGADORES, perfis))
            vs, _ = s.partida(seed, i, ag, politicas=_EV2_POLS, desempate=_EV2_DESEMPATE)
            j_c = s.JOGADORES[rot]
            if j_c in vs:
                se += 1.0 / len(vs)
                st += 1.0
        eq_i.append(se / 3.0)
        tot_i.append(st / 3.0)
    return eq_i, tot_i


def _worker_mista2(args):
    seed, inicio, fim, perfis = args
    eq_p = {p: [] for p in perfis}
    tot_p = {p: [] for p in perfis}
    for i in range(inicio, fim):
        for p in perfis:
            trio = (p, "HA-B", "HA-C")
            se = st = 0.0
            for perm in PERMS:
                ag = {s.JOGADORES[pos]: trio[perm[pos]] for pos in range(3)}
                vs, _ = s.partida(seed, i, ag, politicas=_EV2_POLS, desempate=_EV2_DESEMPATE)
                j_p = s.JOGADORES[perm.index(0)]
                if j_p in vs:
                    se += 1.0 / len(vs)
                    st += 1.0
            eq_p[p].append(se / 6.0)
            tot_p[p].append(st / 6.0)
    return eq_p, tot_p


def _worker_autojogo2(args):
    seed, inicio, fim = args
    ag = {"A": "HA-P2-DAG", "B": "HA-P2-DAG", "C": "HA-P2-DAG"}
    n_part = n_emp = n_rondas = n_forc = soma_ap = 0
    esc, esc_w = Counter(), Counter()
    for i in range(inicio, fim):
        vs, rs = s.partida(seed, i, ag, politicas=_EV2_POLS, desempate=_EV2_DESEMPATE)
        n_part += 1
        n_rondas += len(rs)
        if len(vs) > 1:
            n_emp += 1
        for r in rs:
            ap = r["aposta"]
            p = s.premio(ap)
            esc[p] += 1
            esc_w[p] += int(r["ganhou"])
            soma_ap += ap
            n_forc += int(r["forcada"])
    return dict(partidas=n_part, empates=n_emp, rondas=n_rondas, forcadas=n_forc,
                soma_ap=soma_ap, esc=dict(esc), esc_w=dict(esc_w))


def avaliar_hap2_regra(dados_base, dados_dag, dados_tv, desempate,
                       seed_eval, n_autojogo, n_duelo, n_mista, workers):
    t0 = time.time()
    print(f"\n=== Avaliação fora da amostra HA-P2 [{desempate}] (seed={seed_eval}) ===", flush=True)
    with ProcessPoolExecutor(
        max_workers=workers,
        initializer=_init_eval2_worker,
        initargs=(dados_base, dados_dag, dados_tv, desempate),
    ) as pool:
        lista_duelos = [
            ("HA-P2-DAG_vs_2xHA-DAG", "HA-P2-DAG", "HA-DAG"),
            ("HA-DAG_vs_2xHA-P2-DAG", "HA-DAG", "HA-P2-DAG"),
            ("HA-P2-DAG_vs_2xHAP05", "HA-P2-DAG", "HA-P(0.5)"),
            ("HAP05_vs_2xHA-P2-DAG", "HA-P(0.5)", "HA-P2-DAG"),
            ("HA-P2_vs_2xHAP05", "HA-P2", "HA-P(0.5)"),
            ("HAP05_vs_2xHA-P2", "HA-P(0.5)", "HA-P2"),
        ]
        duelos = {}
        bloco_d = max(40, n_duelo // (workers * 2))
        for nome, cand, adv in lista_duelos:
            tar_d = [(seed_eval, i, min(i + bloco_d, n_duelo + 1), cand, adv)
                     for i in range(1, n_duelo + 1, bloco_d)]
            eq_l, tot_l = [], []
            for e1, t1 in pool.map(_worker_duelo2, tar_d):
                eq_l.extend(e1)
                tot_l.extend(t1)
            ic_eq = _bootstrap_ic(eq_l, seed=seed_eval + hash(nome) % 10000)
            duelos[nome] = dict(
                candidato=cand, adversario=adv,
                grupos=len(eq_l), partidas=len(eq_l) * 3,
                equidade_pct=round(100.0 * mean(eq_l), 2),
                equidade_ic95=list(ic_eq),
                delta_vs_terco_pp=round(100.0 * (mean(eq_l) - 1.0 / 3.0), 2),
                vitoria_total_pct=round(100.0 * mean(tot_l), 2),
            )
            print(f"  Duelo {nome:22s}: eq={duelos[nome]['equidade_pct']:.2f}% "
                  f"IC95={ic_eq} (delta={duelos[nome]['delta_vs_terco_pp']:+.2f} pp)", flush=True)

        perfis_mista = ("HA-P2-DAG", "HA-P2", "HA-DAG", "HA-P(0.5)", "HA-B", "HA-C")
        bloco_m = max(30, n_mista // (workers * 2))
        tar_m = [(seed_eval + 100, i, min(i + bloco_m, n_mista + 1), perfis_mista)
                 for i in range(1, n_mista + 1, bloco_m)]
        eq_m = {p: [] for p in perfis_mista}
        tot_m = {p: [] for p in perfis_mista}
        for ed, td in pool.map(_worker_mista2, tar_m):
            for p in perfis_mista:
                eq_m[p].extend(ed[p])
                tot_m[p].extend(td[p])
        mista = {}
        for p in perfis_mista:
            diff_dag = [eq_m[p][i] - eq_m["HA-DAG"][i] for i in range(len(eq_m[p]))]
            diff_hap = [eq_m[p][i] - eq_m["HA-P(0.5)"][i] for i in range(len(eq_m[p]))]
            diff_hab = [eq_m[p][i] - eq_m["HA-B"][i] for i in range(len(eq_m[p]))]
            mista[p] = dict(
                grupos=len(eq_m[p]), presencas=len(eq_m[p]) * 6,
                equidade_pct=round(100.0 * mean(eq_m[p]), 2),
                equidade_ic95=list(_bootstrap_ic(eq_m[p], seed=seed_eval + 1000 + len(p))),
                vitoria_total_pct=round(100.0 * mean(tot_m[p]), 2),
                delta_vs_hab_pp=round(100.0 * mean(diff_hab), 2),
                delta_vs_hap05_pp=round(100.0 * mean(diff_hap), 2),
                delta_vs_hap05_ic95=list(_bootstrap_ic(diff_hap, seed=seed_eval + 2000 + len(p))),
                delta_vs_dag_pp=round(100.0 * mean(diff_dag), 2),
                delta_vs_dag_ic95=list(_bootstrap_ic(diff_dag, seed=seed_eval + 3000 + len(p))),
            )
            print(f"  Mista {p:10s}: eq={mista[p]['equidade_pct']:.2f}% "
                  f"(vs HA-B: {mista[p]['delta_vs_hab_pp']:+.2f}, "
                  f"vs HA-P0.5: {mista[p]['delta_vs_hap05_pp']:+.2f}, "
                  f"vs HA-DAG: {mista[p]['delta_vs_dag_pp']:+.2f})", flush=True)

        bloco_a = max(100, n_autojogo // (workers * 2))
        tar_a = [(seed_eval + 200, i, min(i + bloco_a, n_autojogo + 1))
                 for i in range(1, n_autojogo + 1, bloco_a)]
        tp = te = tr = tf = ta = 0
        esc_t, esc_wt = Counter(), Counter()
        for res in pool.map(_worker_autojogo2, tar_a):
            tp += res["partidas"]
            te += res["empates"]
            tr += res["rondas"]
            tf += res["forcadas"]
            ta += res["soma_ap"]
            esc_t.update(res["esc"])
            esc_wt.update(res["esc_w"])
        autojogo = dict(
            partidas=tp, rondas=tr,
            rondas_por_partida=round(tr / tp, 3),
            aposta_media=round(ta / tr, 2),
            forcadas_pct=round(100.0 * tf / tr, 3),
            empates_pct=round(100.0 * te / tp, 2),
            escaloes={
                str(r): dict(
                    n=esc_t[r],
                    pct=round(100.0 * esc_t[r] / tr, 3),
                    sucesso_pct=round(100.0 * esc_wt[r] / esc_t[r], 2) if esc_t[r] else None,
                )
                for r in range(1, 9)
            },
            faixas_pct=dict(
                esc_1_2=round(100.0 * (esc_t[1] + esc_t[2]) / tr, 2),
                esc_3_4=round(100.0 * (esc_t[3] + esc_t[4]) / tr, 2),
                esc_5_8=round(100.0 * sum(esc_t[r] for r in range(5, 9)) / tr, 3),
                esc_8_115=round(100.0 * esc_t[8] / tr, 3),
            ),
        )
        print(f"  Auto-jogo 3x HA-P2-DAG [{desempate}]: r/p={autojogo['rondas_por_partida']}, "
              f"ap={autojogo['aposta_media']}, emp={autojogo['empates_pct']}%, "
              f"esc1-2={autojogo['faixas_pct']['esc_1_2']}%, 115={autojogo['faixas_pct']['esc_8_115']}%", flush=True)

    print(f"  Tempo avaliação [{desempate}]: {time.time() - t0:.1f}s", flush=True)
    return dict(duelos=duelos, mista=mista, autojogo=autojogo)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--deals-treino", type=int, default=20000)
    p.add_argument("--deals-val", type=int, default=5000)
    p.add_argument("--seed-treino", type=int, default=2042)
    p.add_argument("--seed-val", type=int, default=2043)
    p.add_argument("--seed-eval", type=int, default=2044)
    p.add_argument("--autojogo", type=int, default=4000)
    p.add_argument("--duelo", type=int, default=1200)
    p.add_argument("--mista", type=int, default=800)
    p.add_argument("--workers", type=int, default=10)
    p.add_argument("--saida-dir", default=str(ROOT / "resultados" / "exp2_2_tv_hap2"))
    p.add_argument("--modelos-dir", default=str(ROOT / "modelos"))
    args = p.parse_args()

    t_ini = time.time()
    modelos_dir = Path(args.modelos_dir)
    saida_dir = Path(args.saida_dir)
    saida_dir.mkdir(parents=True, exist_ok=True)

    dados_base = json.loads((modelos_dir / "modelo_licitacao.json").read_text(encoding="utf-8"))
    dados_dag_maior = json.loads((modelos_dir / "modelo_dag_maior.json").read_text(encoding="utf-8"))
    dados_dag_todos = json.loads((modelos_dir / "modelo_dag_todos.json").read_text(encoding="utf-8"))

    print(f"1. Gerando dataset treino ({args.deals_treino} deals, seed={args.seed_treino}) "
          f"e validação ({args.deals_val} deals, seed={args.seed_val})...", flush=True)
    t0 = time.time()
    ds_train = gerar_dataset(args.deals_treino, args.seed_treino, dados_base, dados_dag_maior, dados_dag_todos, args.workers)
    ds_val = gerar_dataset(args.deals_val, args.seed_val, dados_base, dados_dag_maior, dados_dag_todos, args.workers)
    print(f"   Datasets: treino={len(ds_train[0])}, val={len(ds_val[0])} ({time.time() - t0:.1f}s)", flush=True)

    print("\n2. Ajustando modelo paramétrico N(mu, sigma^2) + P(v) hipergeométrico (24 coeficientes)...", flush=True)
    t0 = time.time()
    modelo_tv, diag_val = ajustar_modelo_parametrico(ds_train, ds_val)
    print(f"   Ajuste + validação em {time.time() - t0:.2f}s | "
          f"BCE: {diag_val['bce_log_v12']} -> {diag_val['bce_tv']} ({diag_val['ganho_bce_pct']:+.2f}%) | "
          f"Brier: {diag_val['brier_log_v12']} -> {diag_val['brier_tv']} ({diag_val['ganho_brier_pct']:+.2f}%) | "
          f"MAE(T)={diag_val['mae_t']} pts, sigma médio={diag_val['sigma_medio']} pts", flush=True)
    for nome, vals in modelo_tv["coeficientes_interpretaveis"].items():
        print(f"     {nome:18s}: delta_mu={vals['delta_mu_pts']:+7.3f} pts | mult_sigma={vals['mult_sigma']:.4f}", flush=True)

    modelo_path = modelos_dir / "modelo_tv_hap2.json"
    with open(modelo_path, "x", encoding="utf-8") as fh:
        json.dump(modelo_tv, fh, ensure_ascii=False, indent=2)
    print(f"   Modelo guardado: {modelo_path}", flush=True)

    res_maior = avaliar_hap2_regra(
        dados_base, dados_dag_maior, modelo_tv, "maior",
        seed_eval=args.seed_eval, n_autojogo=args.autojogo,
        n_duelo=args.duelo, n_mista=args.mista, workers=args.workers,
    )
    res_todos = avaliar_hap2_regra(
        dados_base, dados_dag_todos, modelo_tv, "todos",
        seed_eval=args.seed_eval, n_autojogo=args.autojogo,
        n_duelo=args.duelo, n_mista=args.mista, workers=args.workers,
    )

    relatorio = dict(
        experiencia="2.2-tv-hap2-parametrico",
        seed_treino=args.seed_treino,
        seed_val=args.seed_val,
        seed_eval=args.seed_eval,
        deals_treino=args.deals_treino,
        deals_val=args.deals_val,
        n_autojogo=args.autojogo,
        n_duelo_grupos=args.duelo,
        n_mista_grupos=args.mista,
        duracao_total_s=round(time.time() - t_ini, 1),
        validacao_preditiva=diag_val,
        coeficientes_interpretaveis=modelo_tv["coeficientes_interpretaveis"],
        resultados=dict(maior=res_maior, todos=res_todos),
    )
    res_path = saida_dir / "resultados_hap2.json"
    with open(res_path, "x", encoding="utf-8") as fh:
        json.dump(relatorio, fh, ensure_ascii=False, indent=2)
    print(f"\nConcluído em {relatorio['duracao_total_s']}s! Resultados: {res_path}", flush=True)


if __name__ == "__main__":
    main()
