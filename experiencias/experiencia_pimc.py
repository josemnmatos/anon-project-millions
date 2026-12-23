"""Experiência 3.1 (Fase 2): Agente PIMC Consciente do Marcador no Jogo da Carta.

Separa limites reais das regras de limites táticos do `HA` nas trocas e vazas (ROADMAP Fase 2),
mantendo a licitação fixa (`HA-P2-DAG`) nas comparações de força (DEC-07) e respeitando
estritamente a privacidade (`DEC-01`) e sementes disjuntas (`DEC-02`).

Quatro blocos experimentais (sementes reservadas 2051-2055):
  Bloco A (seed 2051): Duelos emparelhados de partidas completas (1 PIMC vs 2 HA em `maior`
      e `todos`, 2 PIMC vs 1 HA em `maior`, e ablação PIMC-Vaza com descartes HA).
  Bloco B (seed 2052): Estudo estratificado por escalão (45, 55, 65, 75, 85) em contratos
      emparelhados: 3× HA vs. PIMC-ataque vs. 3× PIMC, mais 3× PIMC com bónus Bullseye +1.
  Bloco C (seed 2053): Dilema defensivo em (4, 8, 9) sob `maior` (aposta 55, r=2):
      3× HA vs. B=PIMC vs. 3× PIMC.
  Bloco D (seeds 2054-2055): Recalibração do preditor P(T, v) sobre jogo forte 3× PIMC
      (`modelos/modelo_tv_pimc.json`) e comparação fora da amostra vs. `modelo_tv_hap2.json`.
"""
import argparse
import json
import math
import random
import sys
import time
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from statistics import mean, pstdev

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
for _p in (ROOT / "motor", ROOT / "experiencias"):
    if str(_p) not in sys.path:
        sys.path.insert(0, str(_p))

import sueca_ha as s
from dag_equilibrio import venceu_contrato
from experiencia_tv import ALVOS_VAL, ajustar_modelo_parametrico
from modelo_tv import (
    AgenteHAP2DAG,
    NOMES_FEATURES,
    VALORES_TOPO,
    V_TO_IDX,
    ModeloTV,
    extrair_features,
    prob_cumprir_de_tv,
)
from pimc import AgentePIMC, equidade_estado, carregar_valores_dag

ESCALOES_ESTRAT = (45, 55, 65, 75, 85)


def bootstrap_media_ic(valores, n_boot=2000, seed=777):
    """IC 95% bootstrap agrupado por índice de distribuição (DEC-02)."""
    n = len(valores)
    if n == 0:
        return (0.0, 0.0, 0.0)
    rng = random.Random(seed)
    medias = []
    for _ in range(n_boot):
        acc = 0.0
        for _ in range(n):
            acc += valores[rng.randrange(n)]
        medias.append(acc / n)
    medias.sort()
    return (
        sum(valores) / n,
        medias[int(0.025 * n_boot)],
        medias[int(0.975 * n_boot)],
    )


def _simular_contrato_direto(baralho, iniciais, apostador, aposta, pontos, desempate,
                             politicas_jogo=None, bonus_bullseye=0):
    """Simula um único contrato já atribuído com `politicas_jogo` (mantendo DEC-01)."""
    maos = {j: list(iniciais[j]) for j in s.JOGADORES}
    pontos_pub = tuple(pontos[x] for x in s.JOGADORES)
    fn_tr = s._hook_jogo(politicas_jogo, apostador, "escolher_trunfo")
    fn_ds = s._hook_jogo(politicas_jogo, apostador, "escolher_descartes")
    if fn_tr is not None:
        tr = fn_tr(s.VistaTroca(apostador, iniciais[apostador], aposta, None, pontos_pub, desempate, ()))
    else:
        tr = s.escolher_trunfo(iniciais[apostador])
    if fn_ds is not None:
        ds = tuple(fn_ds(s.VistaTroca(apostador, iniciais[apostador], aposta, tr, pontos_pub, desempate, ())))
    else:
        ds = s.escolher_descartes(iniciais[apostador], tr)

    k = len(ds)
    for c in ds:
        maos[apostador].remove(c)
    maos[apostador].extend(baralho[30:30 + k])

    jogadas, j, t = (), apostador, 0
    pts_dados_por = Counter()
    for _ in range(10):
        mesa = ()
        for _ in range(3):
            v = s.Vista(
                j, tuple(maos[j]), apostador, aposta, tr, mesa, jogadas,
                t, ds if j == apostador else (),
                pontos=pontos_pub, desempate=desempate, leilao=(), trocas=k,
            )
            fn_j = s._hook_jogo(politicas_jogo, j, "jogar")
            c, _ = fn_j(v) if fn_j is not None else s.jogar(v)
            maos[j].remove(c)
            mesa += ((j, c),)
            j = s.seguinte(j)
        jogadas += mesa
        venc = s.ganhar(mesa, tr)
        if venc == apostador:
            for jog_c, c_m in mesa:
                val = s.VALOR[c_m[0]]
                t += val
                if jog_c != apostador:
                    pts_dados_por[jog_c] += val
        j = venc

    topo = None if t == aposta else baralho[30 + k]
    tipo, final, ganhou = s.resolver(aposta, t, topo)
    v_topo = 0 if topo is None else s.VALOR[topo[0]]
    return dict(
        total=t,
        tipo=tipo,
        final=final,
        ganhou=ganhou,
        v_topo=v_topo,
        trocas=k,
        bullseye=(t == aposta),
        bonus_bullseye=(bonus_bullseye if t == aposta else 0),
        pts_dados_por=dict(pts_dados_por),
    )


# ---------------------------------------------------------------------------
# BLOCO A — Duelos emparelhados de partidas completas (seed 2051)
# ---------------------------------------------------------------------------
_W_DAG_M = None
_W_DAG_T = None
_W_TV = None


def _init_worker(dag_m, dag_t, tv):
    global _W_DAG_M, _W_DAG_T, _W_TV
    _W_DAG_M = dag_m
    _W_DAG_T = dag_t
    _W_TV = tv


def _worker_duelo(args):
    seed, inicio, fim, tipos, desempate, pimc_kw = args
    dag = _W_DAG_M if desempate == "maior" else _W_DAG_T
    bidder = AgenteHAP2DAG(_W_TV, dag)
    pol_lic = {t: bidder.decidir for t in set(tipos)}

    ag_pimc = AgentePIMC(dag, desempate=desempate, seed=seed * 1000 + inicio, **pimc_kw)
    pol_jogo = {}
    for t in set(tipos):
        if t.startswith("PIMC"):
            pol_jogo[t] = ag_pimc

    eq_por_deal = []
    stats = {
        t: dict(eq=0.0, isoladas=0, empates=0, presencas=0, solo=0, solo_ok=0, bull=0,
                def_rondas=0, def_stops=0, trocas=Counter())
        for t in set(tipos)
    }
    total_rondas = 0

    for i in range(inicio, fim):
        deal_eq_pimc = 0.0
        deal_pres_pimc = 0
        for desloc in range(3):
            agentes = dict(zip(s.JOGADORES, tipos[desloc:] + tipos[:desloc]))
            vs, rs = s.partida(
                seed, i, agentes, politicas=pol_lic,
                desempate=desempate, politicas_jogo=pol_jogo,
            )
            total_rondas += len(rs)
            w = 1.0 / len(vs)
            for j in s.JOGADORES:
                tp = agentes[j]
                stats[tp]["presencas"] += 1
                if tp.startswith("PIMC"):
                    deal_pres_pimc += 1
                if j in vs:
                    stats[tp]["eq"] += w
                    if tp.startswith("PIMC"):
                        deal_eq_pimc += w
                    if len(vs) == 1:
                        stats[tp]["isoladas"] += 1
                    else:
                        stats[tp]["empates"] += 1
            for r in rs:
                a = r["apostador"]
                ta = agentes[a]
                stats[ta]["solo"] += 1
                stats[ta]["solo_ok"] += int(r["ganhou"])
                stats[ta]["bull"] += int(r["tipo"] == "Bullseye")
                stats[ta]["trocas"][len(r["descarte"])] += 1
                for j in s.JOGADORES:
                    if j != a:
                        td = agentes[j]
                        stats[td]["def_rondas"] += 1
                        stats[td]["def_stops"] += int(not r["ganhou"])
        eq_por_deal.append(deal_eq_pimc / deal_pres_pimc)

    return eq_por_deal, stats, total_rondas


def correr_duelo(pool, nome, seed, n_deals, tipos, desempate, pimc_kw, workers):
    t0 = time.perf_counter()
    bloco = max(5, math.ceil(n_deals / (workers * 2)))
    tarefas = [
        (seed, i, min(i + bloco, n_deals + 1), tipos, desempate, pimc_kw)
        for i in range(1, n_deals + 1, bloco)
    ]
    eq_deals = []
    agg = {}
    tot_r = 0
    for deq, st, r in pool.map(_worker_duelo, tarefas):
        eq_deals.extend(deq)
        tot_r += r
        for tp, d in st.items():
            if tp not in agg:
                agg[tp] = dict(eq=0.0, isoladas=0, empates=0, presencas=0, solo=0, solo_ok=0,
                               bull=0, def_rondas=0, def_stops=0, trocas=Counter())
            for k in ("eq", "isoladas", "empates", "presencas", "solo", "solo_ok", "bull", "def_rondas", "def_stops"):
                agg[tp][k] += d[k]
            agg[tp]["trocas"].update(d["trocas"])

    dt = time.perf_counter() - t0
    m, lo, hi = bootstrap_media_ic(eq_deals, seed=seed + 17)
    resumo = dict(
        nome=nome,
        desempate=desempate,
        tipos=list(tipos),
        n_deals=n_deals,
        partidas=n_deals * 3,
        rondas=tot_r,
        duracao_s=round(dt, 2),
        pimc_equidade_pct=round(100.0 * m, 2),
        pimc_ic95_pct=[round(100.0 * lo, 2), round(100.0 * hi, 2)],
        delta_vs_33_pp=round(100.0 * m - 100.0 / 3.0, 2),
        por_perfil={},
    )
    for tp, d in agg.items():
        resumo["por_perfil"][tp] = dict(
            presencas=d["presencas"],
            equidade_pct=round(100.0 * d["eq"] / d["presencas"], 2),
            isoladas_pct=round(100.0 * d["isoladas"] / d["presencas"], 2),
            empates_pct=round(100.0 * d["empates"] / d["presencas"], 2),
            solo_rondas=d["solo"],
            solo_sucesso_pct=round(100.0 * d["solo_ok"] / max(1, d["solo"]), 2),
            bullseye_pct=round(100.0 * d["bull"] / max(1, d["solo"]), 2),
            defesa_stop_pct=round(100.0 * d["def_stops"] / max(1, d["def_rondas"]), 2),
            trocas={str(k): v for k, v in sorted(d["trocas"].items())},
        )
    print(
        f"[Bloco A] {nome:26s} | {dt:5.1f}s | PIMC eq={resumo['pimc_equidade_pct']:5.2f}% "
        f"[{resumo['pimc_ic95_pct'][0]:.2f}, {resumo['pimc_ic95_pct'][1]:.2f}] "
        f"({resumo['delta_vs_33_pp']:+5.2f} pp)",
        flush=True,
    )
    return resumo


# ---------------------------------------------------------------------------
# BLOCO B — Contratos estratificados por escalão (seed 2052)
# ---------------------------------------------------------------------------
def _worker_estratificado(args):
    seed, inicio, fim, n_bull_max, pimc_kw = args
    dag = _W_DAG_M
    ag_pimc = AgentePIMC(dag, desempate="maior", seed=seed * 1000 + inicio, **pimc_kw)
    ag_bull = AgentePIMC(dag, desempate="maior", bonus_bullseye=1,
                         seed=seed * 1000 + 50000 + inicio, **pimc_kw)
    pts_base = dict(A=3, B=3, C=3)

    registos = {b: [] for b in ESCALOES_ESTRAT}
    reg_bull = {b: [] for b in ESCALOES_ESTRAT}

    for idx in range(inicio, fim):
        chave = f"{seed}/{idx}"
        rng = random.Random(chave + "/est")
        d = rng.choice(s.JOGADORES)
        _, baralho, _, _, maos = s.distribuir(chave, d)
        iniciais = {j: tuple(m) for j, m in maos.items()}
        # Escolher o jogador com a mão mais forte como apostador natural (realista para escalões altos)
        notas = {j: max(s.planos(iniciais[j]).values()) for j in s.JOGADORES}
        a = max(s.JOGADORES, key=notas.__getitem__)

        for b in ESCALOES_ESTRAT:
            r_ha = _simular_contrato_direto(baralho, iniciais, a, b, pts_base, "maior", None)
            r_atk = _simular_contrato_direto(baralho, iniciais, a, b, pts_base, "maior", {a: ag_pimc})
            r_all = _simular_contrato_direto(baralho, iniciais, a, b, pts_base, "maior",
                                             {j: ag_pimc for j in s.JOGADORES})
            registos[b].append((
                r_ha["total"], int(r_ha["ganhou"]), r_ha["tipo"], r_ha["trocas"],
                r_atk["total"], int(r_atk["ganhou"]), r_atk["tipo"], r_atk["trocas"],
                r_all["total"], int(r_all["ganhou"]), r_all["tipo"], r_all["trocas"],
            ))
            if idx <= n_bull_max:
                r_b1 = _simular_contrato_direto(
                    baralho, iniciais, a, b, pts_base, "maior",
                    {j: ag_bull for j in s.JOGADORES}, bonus_bullseye=1,
                )
                reg_bull[b].append((
                    r_b1["total"], int(r_b1["ganhou"]), r_b1["tipo"], r_b1["trocas"],
                ))
    return registos, reg_bull


def _resumir_modo(tuplos, off):
    n = len(tuplos)
    ts = [x[off] for x in tuplos]
    oks = [x[off + 1] for x in tuplos]
    tipos = Counter(x[off + 2] for x in tuplos)
    trocas = Counter(x[off + 3] for x in tuplos)
    lucky_salvo = sum(1 for x in tuplos if x[off + 2] == "Lucky" and x[off + 1] == 1)
    unlucky_afund = sum(1 for x in tuplos if x[off + 2] == "Unlucky" and x[off + 1] == 0)
    return dict(
        n=n,
        t_medio=round(mean(ts), 2),
        t_std=round(pstdev(ts), 2),
        sucesso_pct=round(100.0 * sum(oks) / n, 2),
        bullseye_pct=round(100.0 * tipos["Bullseye"] / n, 2),
        lucky_salvo_pct=round(100.0 * lucky_salvo / n, 2),
        unlucky_afundado_pct=round(100.0 * unlucky_afund / n, 2),
        trocas_media=round(sum(k * v for k, v in trocas.items()) / n, 2),
        trocas_dist={str(k): round(100.0 * trocas[k] / n, 1) for k in range(4)},
    )


def correr_estratificado(pool, seed, n_deals, n_bull, pimc_kw, workers):
    t0 = time.perf_counter()
    bloco = max(10, math.ceil(n_deals / (workers * 2)))
    tarefas = [
        (seed, i, min(i + bloco, n_deals + 1), n_bull, pimc_kw)
        for i in range(1, n_deals + 1, bloco)
    ]
    all_reg = {b: [] for b in ESCALOES_ESTRAT}
    all_bull = {b: [] for b in ESCALOES_ESTRAT}
    for reg, rb in pool.map(_worker_estratificado, tarefas):
        for b in ESCALOES_ESTRAT:
            all_reg[b].extend(reg[b])
            all_bull[b].extend(rb[b])
    dt = time.perf_counter() - t0

    por_escalao = {}
    for b in ESCALOES_ESTRAT:
        rows = all_reg[b]
        d_atk = [r[5] - r[1] for r in rows]
        d_all = [r[9] - r[1] for r in rows]
        m_atk, lo_atk, hi_atk = bootstrap_media_ic(d_atk, seed=seed + b)
        m_all, lo_all, hi_all = bootstrap_media_ic(d_all, seed=seed + b + 100)
        por_escalao[str(b)] = dict(
            ha_3x=_resumir_modo(rows, 0),
            pimc_atk_vs_ha=_resumir_modo(rows, 4),
            pimc_3x=_resumir_modo(rows, 8),
            pimc_3x_bullseye_plus1=_resumir_modo(all_bull[b], 0),
            delta_atk_vs_ha_pp=round(100.0 * m_atk, 2),
            delta_atk_ic95_pp=[round(100.0 * lo_atk, 2), round(100.0 * hi_atk, 2)],
            delta_3xpimc_vs_ha_pp=round(100.0 * m_all, 2),
            delta_3xpimc_ic95_pp=[round(100.0 * lo_all, 2), round(100.0 * hi_all, 2)],
        )
        e = por_escalao[str(b)]
        print(
            f"[Bloco B] B={b} | 3xHA={e['ha_3x']['sucesso_pct']:5.2f}% (bull {e['ha_3x']['bullseye_pct']:.2f}%) | "
            f"PIMC-atk={e['pimc_atk_vs_ha']['sucesso_pct']:5.2f}% ({e['delta_atk_vs_ha_pp']:+5.2f}pp) | "
            f"3xPIMC={e['pimc_3x']['sucesso_pct']:5.2f}% ({e['delta_3xpimc_vs_ha_pp']:+5.2f}pp, bull {e['pimc_3x']['bullseye_pct']:.2f}%) | "
            f"3xPIMC(B+1) bull={e['pimc_3x_bullseye_plus1']['bullseye_pct']:.2f}%",
            flush=True,
        )
    return dict(seed=seed, n_deals_por_escalao=n_deals, n_bull_plus1=n_bull, duracao_s=round(dt, 2), por_escalao=por_escalao)


# ---------------------------------------------------------------------------
# BLOCO C — Dilema defensivo 4-8-9 sob `maior` (seed 2053)
# ---------------------------------------------------------------------------
def _worker_dilema_489(args):
    seed, inicio, fim, pimc_kw = args
    dag = _W_DAG_M
    v_dag = carregar_valores_dag(dag)
    ag_pimc = AgentePIMC(dag, desempate="maior", seed=seed * 1000 + inicio, **pimc_kw)
    pts = dict(A=4, B=8, C=9)
    aposta = 55  # r=2: se A falha -> (4, 10, 11) e C ganha 1.0 (B=0.0!)
    eq_win = equidade_estado((6, 8, 9), v_dag, "maior", True)
    eq_lose = equidade_estado((4, 10, 11), v_dag, "maior", True)

    out = {"ha_3x": [], "b_pimc": [], "pimc_3x": []}
    for idx in range(inicio, fim):
        chave = f"{seed}/{idx}"
        _, baralho, _, _, maos = s.distribuir(chave, "C")
        iniciais = {j: tuple(m) for j, m in maos.items()}
        for modo, pol in (
            ("ha_3x", None),
            ("b_pimc", {"B": ag_pimc}),
            ("pimc_3x", {"A": ag_pimc, "B": ag_pimc, "C": ag_pimc}),
        ):
            r = _simular_contrato_direto(baralho, iniciais, "A", aposta, pts, "maior", pol)
            eq = eq_win if r["ganhou"] else eq_lose
            out[modo].append((
                int(r["ganhou"]),
                r["total"],
                r["pts_dados_por"].get("B", 0),
                r["pts_dados_por"].get("C", 0),
                eq[0], eq[1], eq[2],
            ))
    return out


def correr_dilema_489(pool, seed, n_deals, pimc_kw, workers):
    t0 = time.perf_counter()
    bloco = max(10, math.ceil(n_deals / (workers * 2)))
    tarefas = [(seed, i, min(i + bloco, n_deals + 1), pimc_kw) for i in range(1, n_deals + 1, bloco)]
    agg = {"ha_3x": [], "b_pimc": [], "pimc_3x": []}
    for part in pool.map(_worker_dilema_489, tarefas):
        for k in agg:
            agg[k].extend(part[k])
    dt = time.perf_counter() - t0

    res = dict(seed=seed, n_deals=n_deals, marcador=[4, 8, 9], aposta=55, duracao_s=round(dt, 2), modos={})
    for modo, rows in agg.items():
        n = len(rows)
        ok_m, ok_lo, ok_hi = bootstrap_media_ic([r[0] for r in rows], seed=seed + len(modo))
        res["modos"][modo] = dict(
            sucesso_A_pct=round(100.0 * ok_m, 2),
            sucesso_A_ic95_pct=[round(100.0 * ok_lo, 2), round(100.0 * ok_hi, 2)],
            t_medio_A=round(mean(r[1] for r in rows), 2),
            pts_cedidos_por_B=round(mean(r[2] for r in rows), 2),
            pts_cedidos_por_C=round(mean(r[3] for r in rows), 2),
            equidade_A_pct=round(100.0 * mean(r[4] for r in rows), 2),
            equidade_B_pct=round(100.0 * mean(r[5] for r in rows), 2),
            equidade_C_pct=round(100.0 * mean(r[6] for r in rows), 2),
        )
        m = res["modos"][modo]
        print(
            f"[Bloco C] 4-8-9 {modo:8s} | A cumpre={m['sucesso_A_pct']:5.2f}% | "
            f"T={m['t_medio_A']:5.2f} | B cede={m['pts_cedidos_por_B']:5.2f} pts vs C={m['pts_cedidos_por_C']:5.2f} | "
            f"V=({m['equidade_A_pct']:.2f}%, {m['equidade_B_pct']:.2f}%, {m['equidade_C_pct']:.2f}%)",
            flush=True,
        )
    return res


# ---------------------------------------------------------------------------
# BLOCO D — Recalibração de P(T, v) com dados de 3× PIMC (seeds 2054-2055)
# ---------------------------------------------------------------------------
def _worker_gerar_tv_pimc(args):
    seed, inicio, fim, pimc_kw = args
    dag = _W_DAG_M
    bidder = AgenteHAP2DAG(_W_TV, dag)
    pol_lic = {"P2D": bidder.decidir}
    ag_pimc = AgentePIMC(dag, desempate="maior", seed=seed * 1000 + inicio, **pimc_kw)
    pol_jogo_all = {j: ag_pimc for j in s.JOGADORES}

    xs, pvs, ts, vs_idx, notas_raw, ctx_tipos = [], [], [], [], [], []
    alvos_amostra = (45, 45, 55, 55, 65, 65, 75, 85)

    for idx in range(inicio, fim):
        chave = f"{seed}/{idx}"
        rng = random.Random(chave + "/tvp")
        d = rng.choice(s.JOGADORES)
        rngs, baralho, abre, sorteado, maos = s.distribuir(chave, d)
        iniciais = {j: tuple(m) for j, m in maos.items()}
        notas = {j: s.planos(iniciais[j]) for j in s.JOGADORES}
        nota_max = {j: max(notas[j].values()) for j in s.JOGADORES}

        fase = idx % 3
        pts = {j: rng.randint(0, 4) if fase == 0 else (rng.randint(3, 7) if fase == 1 else rng.randint(5, 9))
               for j in s.JOGADORES}
        agentes = dict.fromkeys(s.JOGADORES, "P2D")
        a_vinc, b_vinc, hist, _ = s.leilao(abre, sorteado, agentes, pts, notas, rngs,
                                           politicas=pol_lic, maos=iniciais)

        pos_map = {abre: 0, s.seguinte(abre): 1, s.seguinte(s.seguinte(abre)): 2}
        hist_pub = []
        vistas_por_j = {j: [] for j in s.JOGADORES}
        for passo in hist:
            jog, ap = passo["jogador"], passo["aposta"]
            vistas_por_j[jog].append((pos_map[jog], tuple(hist_pub)))
            hist_pub.append((jog, ap))

        # Avaliar o vencedor do leilão + 1 outro jogador (para cobrir também apostas não ganhas)
        outro = s.seguinte(a_vinc) if (idx % 2 == 0) else s.seguinte(s.seguinte(a_vinc))
        for j in (a_vinc, outro):
            if not vistas_por_j[j]:
                continue
            pos_j, hp_j = vistas_por_j[j][-1]
            feats, p_v = extrair_features(iniciais[j], nota_max[j], posicao=pos_j, historico=hp_j, eu=j)
            b_ref = b_vinc if j == a_vinc else rng.choice(alvos_amostra)
            r = _simular_contrato_direto(baralho, iniciais, j, b_ref, pts, "maior", pol_jogo_all)
            ct = 2 if feats[10] > 0.5 else (1 if feats[9] >= 0.99 else 0)
            xs.append(feats)
            pvs.append(p_v)
            ts.append(r["total"])
            vs_idx.append(V_TO_IDX[r["v_topo"]])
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


def _avaliar_modelo_tv_dataset(modelo, ds):
    X, PV, T, V_idx, _, _ = ds
    n = len(T)
    brier_tot = bce_tot = 0.0
    eps = 1e-12
    for i in range(n):
        probs = modelo.prever_probs_features(tuple(X[i]), tuple(PV[i]))
        t_i = int(round(T[i]))
        v_i = VALORES_TOPO[int(V_idx[i])]
        for b in ALVOS_VAL:
            y = 1.0 if venceu_contrato(b, t_i, v_i) else 0.0
            p = max(eps, min(1.0 - eps, probs[b - 45]))
            brier_tot += (p - y) ** 2
            bce_tot += -(y * math.log(p) + (1.0 - y) * math.log(1.0 - p))
    denom = n * len(ALVOS_VAL)
    return dict(
        brier=round(brier_tot / denom, 5),
        bce=round(bce_tot / denom, 5),
        t_medio=round(float(np.mean(T)), 2),
        t_std=round(float(np.std(T)), 2),
    )


def correr_recalibracao_tv(pool, seed_tr, n_deals_tr, seed_va, n_deals_va, pimc_kw, dados_tv_ha, workers):
    t0 = time.perf_counter()

    def _gerar(seed, n_d):
        bloco = max(10, math.ceil(n_d / (workers * 2)))
        tarefas = [(seed, i, min(i + bloco, n_d + 1), pimc_kw) for i in range(1, n_d + 1, bloco)]
        partes = list(pool.map(_worker_gerar_tv_pimc, tarefas))
        return tuple(np.concatenate([p[k] for p in partes], axis=0) for k in range(6))

    ds_tr = _gerar(seed_tr, n_deals_tr)
    ds_va = _gerar(seed_va, n_deals_va)
    dados_pimc, _ = ajustar_modelo_parametrico(ds_tr, ds_va, lam_mu=5.0, lam_sigma=25.0)
    dados_pimc["versao"] = "tv-pimc-3.1"
    dados_pimc["seed_treino"] = seed_tr
    dados_pimc["seed_val"] = seed_va

    m_pimc = ModeloTV(dados_pimc)
    m_ha = ModeloTV(dados_tv_ha)
    ev_pimc = _avaliar_modelo_tv_dataset(m_pimc, ds_va)
    ev_ha = _avaliar_modelo_tv_dataset(m_ha, ds_va)
    dt = time.perf_counter() - t0
    print(
        f"[Bloco D] Recalibração P(T,v) em 3xPIMC ({len(ds_tr[2])} tr / {len(ds_va[2])} val) em {dt:.1f}s | "
        f"Brier HA={ev_ha['brier']:.5f} -> PIMC={ev_pimc['brier']:.5f} | "
        f"BCE HA={ev_ha['bce']:.5f} -> PIMC={ev_pimc['bce']:.5f}",
        flush=True,
    )
    return dados_pimc, dict(
        seed_treino=seed_tr,
        seed_val=seed_va,
        n_amostras_treino=int(len(ds_tr[2])),
        n_amostras_val=int(len(ds_va[2])),
        duracao_s=round(dt, 2),
        avaliacao_val_3xpimc=dict(modelo_ha=ev_ha, modelo_pimc=ev_pimc),
        diferenca_coeficientes={
            nome: dict(
                mu_ha=round(dados_tv_ha["w_mu"][i], 4),
                mu_pimc=round(dados_pimc["w_mu"][i], 4),
                delta_mu=round(dados_pimc["w_mu"][i] - dados_tv_ha["w_mu"][i], 4),
                log_sigma_ha=round(dados_tv_ha["w_log_sigma"][i], 4),
                log_sigma_pimc=round(dados_pimc["w_log_sigma"][i], 4),
            )
            for i, nome in enumerate(NOMES_FEATURES)
        },
    )


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--workers", type=int, default=8)
    p.add_argument("--saida-resultados", default=str(ROOT / "resultados" / "exp3_1_pimc" / "resultados_pimc.json"))
    p.add_argument("--saida-modelo", default=str(ROOT / "modelos" / "modelo_tv_pimc.json"))
    p.add_argument("--rapido", action="store_true", help="Modo smoke-test reduzido")
    args = p.parse_args()

    dag_m = json.loads((ROOT / "modelos" / "modelo_dag_maior.json").read_text(encoding="utf-8"))
    dag_t = json.loads((ROOT / "modelos" / "modelo_dag_todos.json").read_text(encoding="utf-8"))
    tv_ha = json.loads((ROOT / "modelos" / "modelo_tv_hap2.json").read_text(encoding="utf-8"))

    pimc_full = dict(k_vaza=24, k_fim=32, k_troca=32, profundidade_exata=3, profundidade_rollout=0,
                     usar_pimc_troca=True, usar_pimc_trunfo=True)
    pimc_vaza = dict(k_vaza=24, k_fim=32, k_troca=0, profundidade_exata=3, profundidade_rollout=0,
                     usar_pimc_troca=False, usar_pimc_trunfo=False)
    pimc_tv = dict(k_vaza=16, k_fim=24, k_troca=0, profundidade_exata=3, profundidade_rollout=0,
                   usar_pimc_troca=False, usar_pimc_trunfo=False)

    t_ini = time.perf_counter()
    with ProcessPoolExecutor(
        max_workers=args.workers,
        initializer=_init_worker,
        initargs=(dag_m, dag_t, tv_ha),
    ) as pool:
        if args.rapido:
            n_a1, n_a2, n_b, n_b1, n_c, n_d_tr, n_d_va = 20, 15, 30, 15, 30, 60, 25
        else:
            n_a1, n_a2, n_b, n_b1, n_c, n_d_tr, n_d_va = 120, 100, 200, 150, 300, 1000, 350

        bloco_a = [
            correr_duelo(pool, "1_PIMC_vs_2_HA_maior", 2051, n_a1, ("PIMC", "HA", "HA"), "maior", pimc_full, args.workers),
            correr_duelo(pool, "2_PIMC_vs_1_HA_maior", 2051, n_a2, ("PIMC", "PIMC", "HA"), "maior", pimc_full, args.workers),
            correr_duelo(pool, "1_PIMC_vs_2_HA_todos", 2051, n_a2, ("PIMC", "HA", "HA"), "todos", pimc_full, args.workers),
            correr_duelo(pool, "1_PIMC_Vaza_vs_2_HA_maior", 2051, n_a2, ("PIMC-Vaza", "HA", "HA"), "maior", pimc_vaza, args.workers),
        ]
        bloco_b = correr_estratificado(pool, 2052, n_b, n_b1, pimc_full, args.workers)
        bloco_c = correr_dilema_489(pool, 2053, n_c, pimc_full, args.workers)
        modelo_tv_pimc, bloco_d = correr_recalibracao_tv(
            pool, 2054, n_d_tr, 2055, n_d_va, pimc_tv, tv_ha, args.workers,
        )

    dur_total = round(time.perf_counter() - t_ini, 2)
    resumo = dict(
        experiencia="3.1-pimc-fase2",
        versao_pimc="pimc-1.0",
        config_pimc_full=pimc_full,
        config_pimc_vaza=pimc_vaza,
        duracao_total_s=dur_total,
        bloco_a_duelos=bloco_a,
        bloco_b_estratificado=bloco_b,
        bloco_c_dilema_489=bloco_c,
        bloco_d_recalibracao_tv=bloco_d,
    )

    p_res = Path(args.saida_resultados)
    p_res.parent.mkdir(parents=True, exist_ok=True)
    with open(p_res, "x", encoding="utf-8") as fh:
        json.dump(resumo, fh, indent=2, ensure_ascii=False)

    p_mod = Path(args.saida_modelo)
    p_mod.parent.mkdir(parents=True, exist_ok=True)
    with open(p_mod, "x", encoding="utf-8") as fh:
        json.dump(modelo_tv_pimc, fh, indent=2, ensure_ascii=False)

    print(f"Concluído em {dur_total:.1f}s -> {p_res} e {p_mod}", flush=True)


if __name__ == "__main__":
    main()
