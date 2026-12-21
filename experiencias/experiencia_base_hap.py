"""Fase 0 (Base 3x HA-P): distribuições, limiares e tendências em autojogo emparelhado."""
import argparse
import json
import math
import random
import sys
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor
from functools import lru_cache
from pathlib import Path
from statistics import mean

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT / "motor") not in sys.path:
    sys.path.insert(0, str(ROOT / "motor"))

import sueca_ha as s
from licitacao_prob import Modelo, classe_nota, estado

SEED = 2039
FASES = ("0-3", "4-6", "7-8", "9")
POSICOES = ("vantagem", "empatado", "desvantagem")
LEILAO_FASES = ("abertura_livre", "abertura_forca", "disputa_aberta", "disputa_fecha")
CONSEQUENCIAS = ("nenhum", "so_ganhar", "so_perder", "ambos")


def fase_marcador(pontos):
    m = max(pontos)
    if m <= 3:
        return "0-3"
    if m <= 6:
        return "4-6"
    if m <= 8:
        return "7-8"
    return "9"


def posicao_relativa(p0, rmax):
    if p0 > rmax:
        return "vantagem"
    if p0 == rmax:
        return "empatado"
    return "desvantagem"


def nova_hist():
    # indices 0..100 (1 pp cada), 101 (<0), 102 (>100), 103 (indefinido)
    return [0] * 104


def juntar_hist(a, b):
    for idx in range(104):
        a[idx] += b[idx]


def registar_limiar(hist, lim):
    if lim is None:
        hist[103] += 1
    elif lim < 0.0:
        hist[101] += 1
    elif lim > 1.0:
        hist[102] += 1
    else:
        hist[min(100, int(lim * 100))] += 1


def resumir_hist(hist):
    validos = sum(hist[:103])
    indef = hist[103]
    total = validos + indef
    if validos == 0:
        return dict(n=0, indefinidos=indef)
    # Distribuicao cumulativa saturada a [0, 100] (igual a Exp. 1.3)
    contagens = [hist[101] + hist[0]] + hist[1:100] + [hist[100] + hist[102]]
    def quantil(q):
        alvo = q * validos
        acum = 0
        for v, c in enumerate(contagens):
            acum += c
            if acum >= alvo:
                return v
        return 100
    soma = sum(v * c for v, c in enumerate(contagens))
    return dict(
        n=validos,
        indefinidos=indef,
        total=total,
        abaixo_0=hist[101],
        acima_100=hist[102],
        media_pct=round(soma / validos, 2),
        p5=quantil(0.05),
        p10=quantil(0.10),
        p25=quantil(0.25),
        mediana=quantil(0.50),
        p75=quantil(0.75),
        p90=quantil(0.90),
        p95=quantil(0.95),
        histograma=contagens,
    )


def criar_v_tabela(modelo):
    """Tabela plana O(1) para V(p0, p1, p2) com p em 0..17."""
    # p0 in 0..17, r1 <= r2 in 0..17
    tab = {}
    for p0 in range(18):
        for r1 in range(18):
            for r2 in range(r1, 18):
                tab[(p0, r1, r2)] = modelo.v((p0, r1, r2))
    return tab


MODELOS = {}
POLITICAS = {}
VTABS = {}


def preparar(dados):
    global MODELOS, POLITICAS, VTABS
    for modo in ("todos", "maior"):
        m = Modelo(dados, desempate=modo)
        m.v((0, 0, 0))
        orig_vp = m.valor_passar

        @lru_cache(maxsize=150000)
        def vp_cached(pontos, classe, atual_base, lider, passos, _orig=orig_vp):
            return _orig(pontos, classe * 5, atual_base, lider, passos)

        def vp_wrap(p, n, b, l, k, _fn=vp_cached):
            base = None if b is None else 45 + 10 * (s.premio(b) - 1)
            return _fn(p, classe_nota(n), base, l, k if b is None else 0)

        m.valor_passar = vp_wrap
        MODELOS[modo] = m
        POLITICAS[modo] = {"HA-P": lru_cache(maxsize=150000)(m.decidir)}
        VTABS[modo] = criar_v_tabela(m)


def acumulador_vazio():
    return dict(
        partidas=0,
        rondas=0,
        rondas_hist=Counter(),
        vencedores=Counter(),
        empates_total=0,
        empates_igual=0,
        empates_desigual=0,
        vitorias_lugar_total=Counter(),
        vitorias_lugar_pond=Counter(),
        vitorias_lugar_iso=Counter(),
        vitorias_lugar_part=Counter(),
        # Contratos e leilao
        contratos_escalao=Counter(),
        ganhos_escalao=Counter(),
        contratos_vol_escalao=Counter(),
        ganhos_vol_escalao=Counter(),
        contratos_forcados=0,
        ganhos_forcados=0,
        apostas_hist=Counter(),
        soma_apostas=0,
        soma_premios=0,
        resolucoes=Counter(),
        trocas=Counter(),
        soma_T=0,
        soma_T_menos_B=0,
        # Calibracao logistica em autojogo
        calib_prob_n=Counter(),
        calib_prob_prev=defaultdict(float),
        calib_prob_obs=Counter(),
        calib_esc_n=Counter(),
        calib_esc_prev=defaultdict(float),
        calib_esc_obs=Counter(),
        # Dinamica de leilao e posicao de abertura
        decisoes_total=0,
        lances_total=0,
        rondas_disputadas=0,
        rondas_reentrada=0,
        abertura_contratos=Counter(),
        abertura_ganhos=Counter(),
        dilema_rondas=0,
        dilema_partidas=0,
        dilema_apostador_ganhou=0,
        desespero_lances=0,
        # Estados canonicos visitados: (p0, rmin, rmax) -> [n, v_total, v_pond]
        estados_visitas=Counter(),
        estados_v_total=Counter(),
        estados_v_pond=defaultdict(float),
        estados_1000=Counter(),
        # Histogramas de limiares (minimo legal)
        hist_global=nova_hist(),
        hist_fase={k: nova_hist() for k in FASES},
        hist_fase_pos={f"{f}_{p}": nova_hist() for f in FASES for p in POSICOES},
        hist_leilao={k: nova_hist() for k in LEILAO_FASES},
        hist_conseq={k: nova_hist() for k in CONSEQUENCIAS},
        hist_acao={"passou": nova_hist(), "apostou": nova_hist()},
        hist_escalao_rep={k: nova_hist() for k in range(1, 9)},
        hist_escalao_licitado={k: nova_hist() for k in range(1, 9)},
        rep_prob_soma=defaultdict(float),
        rep_prob_n=Counter(),
        rep_acima_limiar=Counter(),
        # Blocos para IC 95% (emparelhados por bloco de partidas)
        blocos=[],
    )


def processar_bloco(args):
    seed, inicio, fim = args
    ag = dict.fromkeys(s.JOGADORES, "HA-P")
    res = {modo: acumulador_vazio() for modo in ("todos", "maior")}

    for modo in ("todos", "maior"):
        acc = res[modo]
        modelo = MODELOS[modo]
        pol = POLITICAS[modo]
        vtab = VTABS[modo]
        v_fn = vtab.__getitem__
        prob_fn = modelo.prob
        vp_fn = modelo.valor_passar

        bloco_empates = 0
        bloco_rondas = 0
        bloco_forcadas = 0
        bloco_esc3plus = 0
        bloco_dilema_p = 0
        bloco_aposta_soma = 0
        bloco_vA_pond = 0.0
        bloco_vB_pond = 0.0
        bloco_vC_pond = 0.0
        bloco_limiar_soma = 0.0
        bloco_limiar_n = 0

        for i in range(inicio, fim):
            vs, rondas = s.partida(seed, i, ag, politicas=pol, desempate=modo)
            acc["partidas"] += 1
            nr = len(rondas)
            acc["rondas"] += nr
            bloco_rondas += nr
            acc["rondas_hist"][nr] += 1
            acc["vencedores"][vs] += 1

            pf = rondas[-1]["depois"]
            eh_empate = len(vs) > 1
            if eh_empate:
                acc["empates_total"] += 1
                bloco_empates += 1
                if len({pf[j] for j in vs}) == 1:
                    acc["empates_igual"] += 1
                else:
                    acc["empates_desigual"] += 1

            peso = 1.0 / len(vs)
            ganhou_tot = {j: (1 if j in vs else 0) for j in s.JOGADORES}
            ganhou_pond = {j: (peso if j in vs else 0.0) for j in s.JOGADORES}
            for j in vs:
                acc["vitorias_lugar_total"][j] += 1
                acc["vitorias_lugar_pond"][j] += peso
                if eh_empate:
                    acc["vitorias_lugar_part"][j] += 1
                else:
                    acc["vitorias_lugar_iso"][j] += 1
            bloco_vA_pond += ganhou_pond["A"]
            bloco_vB_pond += ganhou_pond["B"]
            bloco_vC_pond += ganhou_pond["C"]

            teve_dilema = False
            for r in rondas:
                antes = r["antes"]
                pA, pB, pC = antes["A"], antes["B"], antes["C"]
                acc["estados_1000"][(pA, pB, pC)] += 1

                # Registar visita canonica e outcome real da partida para cada jogador
                for j, pj, r1, r2 in (
                    ("A", pA, pB, pC),
                    ("B", pB, pA, pC),
                    ("C", pC, pA, pB),
                ):
                    canon = (pj, r1, r2) if r1 <= r2 else (pj, r2, r1)
                    acc["estados_visitas"][canon] += 1
                    acc["estados_v_total"][canon] += ganhou_tot[j]
                    acc["estados_v_pond"][canon] += ganhou_pond[j]

                # Estatisticas de contrato e resolucao
                a = r["apostador"]
                b = r["aposta"]
                pr = r["premio"]
                g = int(r["ganhou"])
                acc["contratos_escalao"][pr] += 1
                acc["ganhos_escalao"][pr] += g
                if r["forcada"]:
                    acc["contratos_forcados"] += 1
                    acc["ganhos_forcados"] += g
                    bloco_forcadas += 1
                else:
                    acc["contratos_vol_escalao"][pr] += 1
                    acc["ganhos_vol_escalao"][pr] += g
                if pr >= 3:
                    bloco_esc3plus += 1
                acc["apostas_hist"][b] += 1
                acc["soma_apostas"] += b
                bloco_aposta_soma += b
                acc["soma_premios"] += pr
                acc["resolucoes"][r["tipo"]] += 1
                acc["trocas"][len(r["descarte"])] += 1
                acc["soma_T"] += r["total"]
                acc["soma_T_menos_B"] += r["total"] - b

                # Posicao de abertura (0=abre, 1=segundo, 2=terceiro)
                abre = r["abertura"]
                ordem_abre = (abre, s.seguinte(abre), s.seguinte(s.seguinte(abre)))
                pos_a = ordem_abre.index(a)
                acc["abertura_contratos"][pos_a] += 1
                acc["abertura_ganhos"][pos_a] += g

                # Calibracao da probabilidade prevista do apostador no contrato final
                nota_a = max(r["notas"][a].values())
                prob_a = prob_fn(nota_a, b)
                faixa = min(9, int(prob_a * 10))
                acc["calib_prob_n"][faixa] += 1
                acc["calib_prob_prev"][faixa] += prob_a
                acc["calib_prob_obs"][faixa] += g
                acc["calib_esc_n"][pr] += 1
                acc["calib_esc_prev"][pr] += prob_a
                acc["calib_esc_obs"][pr] += g

                # Dilema defensivo
                defs = [antes[j] for j in s.JOGADORES if j != a]
                if defs[0] != defs[1] and min(defs) + pr >= 10:
                    teve_dilema = True
                    acc["dilema_rondas"] += 1
                    acc["dilema_apostador_ganhou"] += g

                # Reconstituir decisoes do leilao para limiares e dinamica
                notas_max = {j: max(r["notas"][j].values()) for j in s.JOGADORES}
                atual, lider, passos = None, None, 0
                n_lances_ronda = 0
                passou_antes = set()
                teve_reentrada = False
                pts_tup = (pA, pB, pC)
                fase_m = fase_marcador(pts_tup)

                for lance in r["leilao"]:
                    j = lance["jogador"]
                    ap = lance["aposta"]
                    acc["decisoes_total"] += 1
                    if ap is not None:
                        acc["lances_total"] += 1
                        n_lances_ronda += 1
                        if j in passou_antes:
                            teve_reentrada = True
                    else:
                        passou_antes.add(j)

                    minimo = 45 if atual is None else atual + 1
                    if minimo <= 115:
                        eu_idx = 0 if j == "A" else (1 if j == "B" else 2)
                        if eu_idx == 0:
                            p_ord = (pA, pB, pC)
                            lid_idx = None if lider is None else (1 if lider == "B" else 2)
                        elif eu_idx == 1:
                            p_ord = (pB, pA, pC)
                            lid_idx = None if lider is None else (1 if lider == "A" else 2)
                        else:
                            p_ord = (pC, pA, pB)
                            lid_idx = None if lider is None else (1 if lider == "A" else 2)

                        nota_j = notas_max[j]
                        vp = vp_fn(p_ord, nota_j, atual, lid_idx, passos)

                        p0, p1, p2 = p_ord
                        rmax = p1 if p1 >= p2 else p2
                        pos_rel = posicao_relativa(p0, rmax)

                        # Limiar na menor aposta legal
                        pr_min = s.premio(minimo)
                        w1, w2 = (p1, p2) if p1 <= p2 else (p2, p1)
                        vg = v_fn((p0 + pr_min, w1, w2))
                        l1, l2 = p1 + pr_min, p2 + pr_min
                        if l1 > l2:
                            l1, l2 = l2, l1
                        vp_lose = v_fn((p0, l1, l2))
                        diff_v = vg - vp_lose
                        lim_min = None if abs(diff_v) < 1e-12 else (vp - vp_lose) / diff_v

                        registar_limiar(acc["hist_global"], lim_min)
                        registar_limiar(acc["hist_fase"][fase_m], lim_min)
                        registar_limiar(acc["hist_fase_pos"][f"{fase_m}_{pos_rel}"], lim_min)

                        if atual is None:
                            lf = "abertura_forca" if passos == 2 else "abertura_livre"
                        else:
                            lf = "disputa_fecha" if passos == 1 else "disputa_aberta"
                        registar_limiar(acc["hist_leilao"][lf], lim_min)

                        fim_g = p0 + pr_min >= 10
                        fim_p = rmax + pr_min >= 10
                        cq = "ambos" if (fim_g and fim_p) else ("so_ganhar" if fim_g else ("so_perder" if fim_p else "nenhum"))
                        registar_limiar(acc["hist_conseq"][cq], lim_min)
                        registar_limiar(acc["hist_acao"]["passou" if ap is None else "apostou"], lim_min)

                        if lim_min is not None:
                            bloco_limiar_soma += min(1.0, max(0.0, lim_min))
                            bloco_limiar_n += 1

                        # Escaloes representativos legais (minimo + incios superiores)
                        esc_min = pr_min
                        lim_por_esc = {esc_min: lim_min}
                        p_sol_min = prob_fn(nota_j, minimo)
                        registar_limiar(acc["hist_escalao_rep"][esc_min], lim_min)
                        acc["rep_prob_soma"][esc_min] += p_sol_min
                        acc["rep_prob_n"][esc_min] += 1
                        if lim_min is not None and p_sol_min > lim_min:
                            acc["rep_acima_limiar"][esc_min] += 1

                        for esc in range(esc_min + 1, 9):
                            b_esc = 45 + 10 * (esc - 1)
                            vg_e = v_fn((p0 + esc, w1, w2))
                            e1, e2 = p1 + esc, p2 + esc
                            if e1 > e2:
                                e1, e2 = e2, e1
                            vl_e = v_fn((p0, e1, e2))
                            dv_e = vg_e - vl_e
                            lim_e = None if abs(dv_e) < 1e-12 else (vp - vl_e) / dv_e
                            lim_por_esc[esc] = lim_e
                            registar_limiar(acc["hist_escalao_rep"][esc], lim_e)
                            p_sol_e = prob_fn(nota_j, b_esc)
                            acc["rep_prob_soma"][esc] += p_sol_e
                            acc["rep_prob_n"][esc] += 1
                            if lim_e is not None and p_sol_e > lim_e:
                                acc["rep_acima_limiar"][esc] += 1

                        if ap is not None:
                            esc_ap = s.premio(ap)
                            registar_limiar(acc["hist_escalao_licitado"][esc_ap], lim_por_esc[esc_ap])
                            if prob_fn(nota_j, ap) < 0.25:
                                acc["desespero_lances"] += 1

                    if ap is None:
                        passos += 1
                    else:
                        atual, lider, passos = ap, j, 0

                if n_lances_ronda >= 2:
                    acc["rondas_disputadas"] += 1
                if teve_reentrada:
                    acc["rondas_reentrada"] += 1

            if teve_dilema:
                acc["dilema_partidas"] += 1
                bloco_dilema_p += 1

        n_b = fim - inicio
        acc["blocos"].append(dict(
            inicio=inicio,
            n=n_b,
            rondas=bloco_rondas,
            empates_pct=100.0 * bloco_empates / n_b,
            rondas_media=bloco_rondas / n_b,
            aposta_media=bloco_aposta_soma / bloco_rondas,
            forcadas_pct=100.0 * bloco_forcadas / bloco_rondas,
            esc3plus_pct=100.0 * bloco_esc3plus / bloco_rondas,
            dilema_partidas_pct=100.0 * bloco_dilema_p / n_b,
            vA_pond_pct=100.0 * bloco_vA_pond / n_b,
            vB_pond_pct=100.0 * bloco_vB_pond / n_b,
            vC_pond_pct=100.0 * bloco_vC_pond / n_b,
            limiar_medio_pct=100.0 * bloco_limiar_soma / bloco_limiar_n if bloco_limiar_n else 0.0,
        ))
    return res


def juntar_acumuladores(dest, orig):
    for k in (
        "partidas", "rondas", "empates_total", "empates_igual", "empates_desigual",
        "contratos_forcados", "ganhos_forcados", "soma_apostas", "soma_premios",
        "soma_T", "soma_T_menos_B", "decisoes_total", "lances_total",
        "rondas_disputadas", "rondas_reentrada", "dilema_rondas", "dilema_partidas",
        "dilema_apostador_ganhou", "desespero_lances",
    ):
        dest[k] += orig[k]
    for k in (
        "rondas_hist", "vencedores", "vitorias_lugar_total", "vitorias_lugar_iso",
        "vitorias_lugar_part", "contratos_escalao", "ganhos_escalao",
        "contratos_vol_escalao", "ganhos_vol_escalao", "apostas_hist",
        "resolucoes", "trocas", "calib_prob_n", "calib_prob_obs",
        "calib_esc_n", "calib_esc_obs", "abertura_contratos", "abertura_ganhos",
        "estados_visitas", "estados_v_total", "estados_1000", "rep_prob_n", "rep_acima_limiar",
    ):
        dest[k].update(orig[k])
    for k in ("vitorias_lugar_pond", "calib_prob_prev", "calib_esc_prev", "estados_v_pond", "rep_prob_soma"):
        for sk, sv in orig[k].items():
            dest[k][sk] += sv
    juntar_hist(dest["hist_global"], orig["hist_global"])
    for mapa in ("hist_fase", "hist_fase_pos", "hist_leilao", "hist_conseq", "hist_acao",
                 "hist_escalao_rep", "hist_escalao_licitado"):
        for sk, h in orig[mapa].items():
            juntar_hist(dest[mapa][sk], h)
    dest["blocos"].extend(orig["blocos"])


def ic95_blocos(valores):
    n = len(valores)
    if n < 2:
        m = valores[0] if n else 0.0
        return [round(m, 3), round(m, 3)]
    rng = random.Random(20390)
    amostras = sorted(mean(rng.choices(valores, k=n)) for _ in range(4000))
    return [round(amostras[100], 3), round(amostras[3899], 3)]


def resumir_modo(acc, dados, modo):
    m = Modelo(dados, desempate=modo)
    n_p = acc["partidas"]
    n_r = acc["rondas"]
    blocos = sorted(acc["blocos"], key=lambda x: x["inicio"])

    # Quantis de duracao em rondas
    r_ord = sorted(acc["rondas_hist"].items())
    def q_rondas(q):
        alvo = q * n_p
        ac = 0
        for r, c in r_ord:
            ac += c
            if ac >= alvo:
                return r
        return r_ord[-1][0]

    # Escaloes
    escaloes = {}
    for esc in range(1, 9):
        c = acc["contratos_escalao"][esc]
        g = acc["ganhos_escalao"][esc]
        cv = acc["contratos_vol_escalao"][esc]
        gv = acc["ganhos_vol_escalao"][esc]
        cn = acc["calib_esc_n"][esc]
        escaloes[str(esc)] = dict(
            contratos=c,
            pct_rondas=round(100 * c / n_r, 3),
            sucesso_pct=round(100 * g / c, 2) if c else None,
            voluntarios=cv,
            sucesso_vol_pct=round(100 * gv / cv, 2) if cv else None,
            prob_prevista_pct=round(100 * acc["calib_esc_prev"][esc] / cn, 2) if cn else None,
            prob_observada_pct=round(100 * acc["calib_esc_obs"][esc] / cn, 2) if cn else None,
        )

    c_12 = acc["contratos_escalao"][1] + acc["contratos_escalao"][2]
    c_34 = acc["contratos_escalao"][3] + acc["contratos_escalao"][4]
    c_58 = sum(acc["contratos_escalao"][e] for e in range(5, 9))

    # Calibracao por faixa de probabilidade
    calib_prob = {}
    for f in range(10):
        n = acc["calib_prob_n"][f]
        if n:
            calib_prob[f"{f*10}-{(f+1)*10}%"] = dict(
                n=n,
                previsto_pct=round(100 * acc["calib_prob_prev"][f] / n, 2),
                observado_pct=round(100 * acc["calib_prob_obs"][f] / n, 2),
                erro_pp=round(100 * (acc["calib_prob_obs"][f] - acc["calib_prob_prev"][f]) / n, 2),
            )

    # Estados-ancora e KPI Comeback Tension
    ancoras_lista = [
        (0, 0, 0), (3, 3, 3), (5, 5, 5), (7, 3, 3), (3, 3, 7),
        (8, 3, 8), (3, 8, 8), (8, 4, 9), (9, 4, 8), (4, 8, 9),
        (9, 3, 3), (8, 8, 8), (9, 8, 8), (8, 9, 9), (9, 9, 9),
    ]
    ancoras = {}
    for est in ancoras_lista:
        canon = (est[0], min(est[1], est[2]), max(est[1], est[2]))
        n = acc["estados_visitas"][canon]
        v_mod = m.v(canon)
        ancoras["-".join(map(str, est))] = dict(
            canonico=list(canon),
            visitas=n,
            v_modelo_pct=round(100 * v_mod, 2),
            v_emp_total_pct=round(100 * acc["estados_v_total"][canon] / n, 2) if n else None,
            v_emp_pond_pct=round(100 * acc["estados_v_pond"][canon] / n, 2) if n else None,
            erro_modelo_vs_emp_total_pp=round(100 * (v_mod - acc["estados_v_total"][canon] / n), 2) if n else None,
        )

    # Erro global de calibracao do modelo V(s) ponderado pelas visitas
    erro_abs_total = 0.0
    erro_abs_pond = 0.0
    v_vis_total = 0
    for canon, n in acc["estados_visitas"].items():
        v_mod = m.v(canon)
        erro_abs_total += n * abs(v_mod - acc["estados_v_total"][canon] / n)
        erro_abs_pond += n * abs(v_mod - acc["estados_v_pond"][canon] / n)
        v_vis_total += n

    # Comeback agregado: p0 <= 3 e ambos os rivais >= 8 (ou max rival >= 8)
    cb_n = cb_tot = 0
    cb_pond = 0.0
    for (p0, r1, r2), n in acc["estados_visitas"].items():
        if p0 <= 3 and r1 >= 8 and r2 >= 8:
            cb_n += n
            cb_tot += acc["estados_v_total"][(p0, r1, r2)]
            cb_pond += acc["estados_v_pond"][(p0, r1, r2)]

    # Top 15 estados canonicos mais visitados
    top_estados = [
        dict(
            estado=list(c),
            visitas=n,
            v_modelo_pct=round(100 * m.v(c), 2),
            v_emp_total_pct=round(100 * acc["estados_v_total"][c] / n, 2),
            v_emp_pond_pct=round(100 * acc["estados_v_pond"][c] / n, 2),
        )
        for c, n in acc["estados_visitas"].most_common(15)
    ]

    # Escaloes representativos (limiares + prob media + acima do limiar)
    limiares_rep = {}
    for esc in range(1, 9):
        rh = resumir_hist(acc["hist_escalao_rep"][esc])
        rn = acc["rep_prob_n"][esc]
        rh["prob_solo_media_pct"] = round(100 * acc["rep_prob_soma"][esc] / rn, 2) if rn else None
        rh["prob_acima_limiar_pct"] = round(100 * acc["rep_acima_limiar"][esc] / rn, 2) if rn else None
        limiares_rep[str(esc)] = rh

    return dict(
        desempate=modo,
        partidas=n_p,
        rondas=n_r,
        decisoes=acc["decisoes_total"],
        lances=acc["lances_total"],
        duracao_rondas=dict(
            media=round(n_r / n_p, 3),
            ic95=ic95_blocos([b["rondas_media"] for b in blocos]),
            p5=q_rondas(0.05),
            mediana=q_rondas(0.50),
            p95=q_rondas(0.95),
            max=r_ord[-1][0],
            distribuicao={str(k): v for k, v in r_ord},
        ),
        empates=dict(
            total_pct=round(100 * acc["empates_total"] / n_p, 2),
            ic95=ic95_blocos([b["empates_pct"] for b in blocos]),
            igual_pct=round(100 * acc["empates_igual"] / n_p, 2),
            desigual_pct=round(100 * acc["empates_desigual"] / n_p, 2),
            vencedores=dict(acc["vencedores"]),
        ),
        kpis_roadmap=dict(
            kpi1_amplitude_45_64_pct=round(100 * c_12 / n_r, 2),
            kpi1_amplitude_65_84_pct=round(100 * c_34 / n_r, 2),
            kpi1_amplitude_85_115_pct=round(100 * c_58 / n_r, 2),
            kpi1_esc3plus_ic95=ic95_blocos([b["esc3plus_pct"] for b in blocos]),
            kpi2_lugar_A_pond_pct=round(100 * acc["vitorias_lugar_pond"]["A"] / n_p, 2),
            kpi2_lugar_B_pond_pct=round(100 * acc["vitorias_lugar_pond"]["B"] / n_p, 2),
            kpi2_lugar_C_pond_pct=round(100 * acc["vitorias_lugar_pond"]["C"] / n_p, 2),
            kpi2_lugar_A_total_pct=round(100 * acc["vitorias_lugar_total"]["A"] / n_p, 2),
            kpi2_lugar_B_total_pct=round(100 * acc["vitorias_lugar_total"]["B"] / n_p, 2),
            kpi2_lugar_C_total_pct=round(100 * acc["vitorias_lugar_total"]["C"] / n_p, 2),
            kpi3_todos_passam_pct=round(100 * acc["contratos_forcados"] / n_r, 2),
            kpi3_todos_passam_ic95=ic95_blocos([b["forcadas_pct"] for b in blocos]),
            kpi5_comeback_3_8_8=ancoras["3-8-8"],
            kpi5_comeback_0a3_vs_8a9=dict(
                visitas=cb_n,
                v_emp_total_pct=round(100 * cb_tot / cb_n, 2) if cb_n else None,
                v_emp_pond_pct=round(100 * cb_pond / cb_n, 2) if cb_n else None,
            ),
        ),
        contratos=dict(
            aposta_media=round(acc["soma_apostas"] / n_r, 2),
            aposta_media_ic95=ic95_blocos([b["aposta_media"] for b in blocos]),
            premio_medio=round(acc["soma_premios"] / n_r, 3),
            sucesso_global_pct=round(100 * sum(acc["ganhos_escalao"].values()) / n_r, 2),
            sucesso_voluntario_pct=round(100 * sum(acc["ganhos_vol_escalao"].values()) / sum(acc["contratos_vol_escalao"].values()), 2),
            sucesso_forcado_pct=round(100 * acc["ganhos_forcados"] / acc["contratos_forcados"], 2) if acc["contratos_forcados"] else None,
            por_escalao=escaloes,
            resolucoes_pct={k: round(100 * v / n_r, 2) for k, v in acc["resolucoes"].items()},
            trocas_pct={str(k): round(100 * v / n_r, 2) for k, v in sorted(acc["trocas"].items())},
            T_medio=round(acc["soma_T"] / n_r, 2),
            T_menos_B_medio=round(acc["soma_T_menos_B"] / n_r, 2),
        ),
        dinamica_leilao=dict(
            decisoes_por_ronda=round(acc["decisoes_total"] / n_r, 2),
            lances_por_ronda=round(acc["lances_total"] / n_r, 2),
            rondas_disputadas_pct=round(100 * acc["rondas_disputadas"] / n_r, 2),
            rondas_reentrada_pct=round(100 * acc["rondas_reentrada"] / n_r, 2),
            lances_desespero_pct=round(100 * acc["desespero_lances"] / acc["lances_total"], 2),
            por_posicao_abertura={
                str(pos + 1): dict(
                    contratos_pct=round(100 * acc["abertura_contratos"][pos] / n_r, 2),
                    sucesso_pct=round(100 * acc["abertura_ganhos"][pos] / acc["abertura_contratos"][pos], 2),
                )
                for pos in range(3)
            },
            dilema_defensivo=dict(
                partidas_pct=round(100 * acc["dilema_partidas"] / n_p, 2),
                partidas_ic95=ic95_blocos([b["dilema_partidas_pct"] for b in blocos]),
                rondas_pct=round(100 * acc["dilema_rondas"] / n_r, 2),
                apostador_ganhou_pct=round(100 * acc["dilema_apostador_ganhou"] / acc["dilema_rondas"], 2) if acc["dilema_rondas"] else None,
            ),
        ),
        calibracao_logistica=calib_prob,
        marcadores=dict(
            estados_1000_observados=len(acc["estados_1000"]),
            estados_canonicos_observados=len(acc["estados_visitas"]),
            mae_v_modelo_vs_emp_total_pp=round(100 * erro_abs_total / v_vis_total, 2),
            mae_v_modelo_vs_emp_pond_pp=round(100 * erro_abs_pond / v_vis_total, 2),
            ancoras=ancoras,
            top_15_visitados=top_estados,
        ),
        limiares=dict(
            global_minimo=resumir_hist(acc["hist_global"]),
            limiar_medio_ic95=ic95_blocos([b["limiar_medio_pct"] for b in blocos]),
            por_fase={k: resumir_hist(h) for k, h in acc["hist_fase"].items()},
            por_fase_posicao={k: resumir_hist(h) for k, h in acc["hist_fase_pos"].items()},
            por_leilao={k: resumir_hist(h) for k, h in acc["hist_leilao"].items()},
            por_consequencia={k: resumir_hist(h) for k, h in acc["hist_conseq"].items()},
            por_acao={k: resumir_hist(h) for k, h in acc["hist_acao"].items()},
            por_escalao_representativo=limiares_rep,
            por_escalao_licitado={str(k): resumir_hist(h) for k, h in acc["hist_escalao_licitado"].items()},
        ),
    )


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--modelo", type=Path, default=ROOT / "modelos" / "modelo_licitacao.json")
    p.add_argument("--seed", type=int, default=SEED)
    p.add_argument("--partidas", type=int, default=50000, help="Partidas emparelhadas por regra de desempate")
    p.add_argument("--bloco", type=int, default=1000, help="Tamanho do bloco para paralelismo e bootstrap")
    p.add_argument("--workers", type=int, default=10)
    p.add_argument("--saida", type=Path, default=ROOT / "resultados" / "fase0_base_hap" / "resultados_base_hap.json")
    args = p.parse_args()
    if args.saida.exists():
        p.error("O ficheiro de saída já existe.")

    dados = json.loads(args.modelo.read_text(encoding="utf-8"))
    tarefas = [
        (args.seed, i, min(i + args.bloco, args.partidas + 1))
        for i in range(1, args.partidas + 1, args.bloco)
    ]
    totais = {modo: acumulador_vazio() for modo in ("todos", "maior")}

    print(f"Fase 0 (3x HA-P): {args.partidas} partidas emparelhadas x 2 regras ({len(tarefas)} blocos)...", flush=True)
    with ProcessPoolExecutor(max_workers=args.workers, initializer=preparar, initargs=(dados,)) as pool:
        for idx, parcial in enumerate(pool.map(processar_bloco, tarefas), 1):
            for modo in ("todos", "maior"):
                juntar_acumuladores(totais[modo], parcial[modo])
            if idx % 5 == 0 or idx == len(tarefas):
                print(f"  {min(idx * args.bloco, args.partidas)}/{args.partidas} pares concluídos", flush=True)

    # Diferencas emparelhadas (maior - todos) por bloco
    b_t = sorted(totais["todos"]["blocos"], key=lambda x: x["inicio"])
    b_m = sorted(totais["maior"]["blocos"], key=lambda x: x["inicio"])
    dif_emparelhada = {}
    for campo in ("empates_pct", "rondas_media", "aposta_media", "forcadas_pct",
                  "esc3plus_pct", "dilema_partidas_pct", "limiar_medio_pct"):
        ds = [bm[campo] - bt[campo] for bt, bm in zip(b_t, b_m)]
        dif_emparelhada[campo] = dict(media=round(mean(ds), 3), ic95=ic95_blocos(ds))

    resultado = dict(
        versao="fase0-3xHAP-1.0",
        python=s.sys.version.split()[0],
        modelo=args.modelo.name,
        seed=args.seed,
        partidas_por_regra=args.partidas,
        partidas_totais=args.partidas * 2,
        blocos=len(tarefas),
        todos=resumir_modo(totais["todos"], dados, "todos"),
        maior=resumir_modo(totais["maior"], dados, "maior"),
        diferenca_maior_menos_todos=dif_emparelhada,
    )
    with args.saida.open("x", encoding="utf-8") as f:
        json.dump(resultado, f, ensure_ascii=False, indent=2)
    print("Guardado em:", args.saida, flush=True)


if __name__ == "__main__":
    main()
