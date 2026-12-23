"""Experiência 3.2 — Etapa 3 (Fase 3): Validação Ouro com PIMC-Vaza Completo.

Valida os 5 finalistas selecionados nas Etapas 1 e 2 usando simulação completa de 10 vazas
(`motor/regras.py`) com jogo da carta consciente do marcador (`PIMC-Vaza`) e licitação
calibrada no DAG específico de cada regra + `modelo_tv_pimc.json` (sementes 2065-2067):

  Finalistas avaliados:
    1. app_v29       — Web App atual (referência a bater)
    2. ms10_teto5    — Minimalista A: App v29 + morte súbita + Unlucky teto 5
    3. ms10_menos1   — Equilibrado B: App v29 + morte súbita + defesa max(1, r-1)
    4. ms10_full     — Estratégico C (#1 Etapa 2B): App v29 + morte súbita + defesa ceil(r/2) + De Mão +1 + teto 5
    5. ms8_metade    — Dinâmico D: meta 8 + morte súbita + defesa ceil(r/2) + App v29

  Três testes em sementes virgens:
    Teste 3A (seed 2065): Autojogo de alto nível 3× (DAG-PIMC + PIMC-Vaza), 90 partidas/finalista
    Teste 3B (seed 2066): Skill Gap real (1 Mestre [DAG+PIMC-Vaza] vs 2 Médios [HA-B+HA]), 135 partidas/finalista
    Teste 3C (seed 2067): Stress-test direto de Comeback Tension em (3,8,8) [ou (2,6,6) em meta=8], 120 partidas/finalista
"""
import argparse
import dataclasses
import json
import math
import random
import sys
import time
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from statistics import mean, median

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT / "motor") not in sys.path:
    sys.path.insert(0, str(ROOT / "motor"))

import sueca_ha as s
import regras as rg
from dag_equilibrio import canonico_com_ordem
from dag_regras import (
    _ajustar_linear_mu_sigma,
    _anti_mad_regra,
    _precomputar_probs_banco,
    _tabela_transicoes_regra,
    carregar_banco_fase3,
    probs_cumprir_e_bull_regra,
    resolver_dag_regra,
)
from modelo_tv import ModeloTV, distribuicao_normal_discreta, extrair_features
from pimc import AgentePIMC

OUT_DIR = ROOT / "resultados" / "exp3_2_regras"
BANCO_PATH = OUT_DIR / "banco_fase3_2060.json.gz"


def finalistas_etapa3():
    app_base = dict(bonus_bullseye=1, aposta_max=120, todos_passam="distribuidor_abre", subir_trunfo=True)
    return [
        rg.REGRAS_APP_V29,
        rg.RegrasJogo(nome="ms10_teto5", meta=10, desempate="morte_subita", unlucky_modo="teto5", **app_base),
        rg.RegrasJogo(nome="ms10_menos1", meta=10, desempate="morte_subita", defesa_premio="menos1", **app_base),
        rg.RegrasJogo(nome="ms10_full", meta=10, desempate="morte_subita", defesa_premio="metade",
                      bonus_de_mao=1, unlucky_modo="teto5", **app_base),
        rg.RegrasJogo(nome="ms8_metade", meta=8, desempate="morte_subita", defesa_premio="metade", **app_base),
    ]


class LicitadorDAGRegra:
    """Agente de licitação HA-P2-DAG generalizado para qualquer `RegrasJogo` + `modelo_tv_pimc`."""

    def __init__(self, modelo_tv, valores_dag, q_def, regras):
        self.tv = modelo_tv
        self.valores = valores_dag
        self.q_def = q_def
        self.regras = regras
        self._cache_est = {}

    def _get_est(self, pts):
        meta = self.regras.meta
        em_ms = (self.regras.desempate == "morte_subita" and max(pts) >= meta)
        if self.regras.desempate in ("prolongamento", "morte_subita") and max(pts) >= meta:
            topo = max(pts)
            delta = topo - (meta - 1)
            pts_eff = tuple(max(0, p - delta) for p in pts)
        else:
            pts_eff = pts
        canon, ordem = canonico_com_ordem(pts_eff)
        key = (canon, em_ms)
        cached = self._cache_est.get(key)
        if cached is None:
            tr = _tabela_transicoes_regra(canon, self.valores, self.regras, em_morte_subita=em_ms)
            am = _anti_mad_regra(tr, self.q_def, self.regras.max_escalao)
            v_ab = [0.0, 0.0, 0.0]
            for j in range(3):
                acc = 0.0
                for k in range(3):
                    u_w, _, _, u_l = tr[(k, 1)]
                    acc += (self.q_def[1] * u_w[j] + (1.0 - self.q_def[1]) * u_l[j]) / 3.0
                v_ab[j] = acc
            cached = (tr, am, v_ab)
            self._cache_est[key] = cached
        tr_c, am_c, vab_c = cached
        if ordem == (0, 1, 2):
            return tr_c, am_c, vab_c
        inv = [0, 0, 0]
        for k, orig in enumerate(ordem):
            inv[orig] = k
        unm = lambda vec: (vec[inv[0]], vec[inv[1]], vec[inv[2]])
        tr_r = {(ordem[a], r): tuple(unm(x) for x in tup) for (a, r), tup in tr_c.items()}
        am_r = {(ordem[a], r): val for (a, r), val in am_c.items()}
        vab_r = [vab_c[inv[0]], vab_c[inv[1]], vab_c[inv[2]]]
        return tr_r, am_r, vab_r

    def decidir(self, vista):
        minimo = self.regras.min_aposta if vista.atual is None else vista.atual + 1
        if minimo > self.regras.aposta_max:
            return None
        eu = s.JOGADORES.index(vista.eu)
        tr_r, am_r, vab_r = self._get_est(vista.pontos)
        if vista.atual is not None:
            lider = s.JOGADORES.index(vista.lider)
            r_l = rg.premio_base(vista.atual, self.regras)
            u_w, _, _, u_l = tr_r[(lider, r_l)]
            q = self.q_def.get(r_l, 0.50)
            melhor_val = q * u_w[eu] + (1.0 - q) * u_l[eu]
        else:
            melhor_val = vab_r[eu]

        feats, p_v = extrair_features(vista.mao, vista.nota, vista.posicao, vista.historico, vista.eu)
        mu, sig = self.tv.prever_mu_sigma(feats)
        p_t = distribuicao_normal_discreta(mu, sig)

        cands = [minimo] + [lim for lim in self.regras.limiares if lim > minimo]
        melhor_b = None
        for b in cands:
            r = rg.premio_base(b, self.regras)
            if (eu, r) in am_r:
                val = am_r[(eu, r)]
            else:
                u_w, u_b, _, u_l = tr_r[(eu, r)]
                p_w, p_b = probs_cumprir_e_bull_regra(p_t, p_v, b, self.regras)
                val = p_b * u_b[eu] + (p_w - p_b) * u_w[eu] + (1.0 - p_w) * u_l[eu]
            if val > melhor_val + 1e-12:
                melhor_val = val
                melhor_b = b
        return melhor_b

    def decidir_subida(self, seat, mao, b_atual, pontos_pub, leilao_pub, regras):
        eu = s.JOGADORES.index(seat)
        tr_r, am_r, _ = self._get_est(pontos_pub)
        nota = max(s.planos(mao).values())
        feats, p_v = extrair_features(mao, nota, 0, leilao_pub, seat)
        mu, sig = self.tv.prever_mu_sigma(feats)
        p_t = distribuicao_normal_discreta(mu, sig)

        r0 = rg.premio_base(b_atual, regras)
        u_w0, u_b0, _, u_l0 = tr_r[(eu, r0)]
        pw0, pb0 = probs_cumprir_e_bull_regra(p_t, p_v, b_atual, regras)
        best_v = pb0 * u_b0[eu] + (pw0 - pb0) * u_w0[eu] + (1.0 - pw0) * u_l0[eu]
        best_b = None
        for lim in regras.limiares:
            if lim > b_atual:
                rc = rg.premio_base(lim, regras)
                if (eu, rc) in am_r:
                    continue
                u_wc, u_bc, _, u_lc = tr_r[(eu, rc)]
                pwc, pbc = probs_cumprir_e_bull_regra(p_t, p_v, lim, regras)
                vc = pbc * u_bc[eu] + (pwc - pbc) * u_wc[eu] + (1.0 - pwc) * u_lc[eu]
                if vc > best_v + 1e-12:
                    best_v = vc
                    best_b = lim
        return best_b


def bootstrap_ic(vals, n_boot=2000, seed=99):
    n = len(vals)
    if not n:
        return (0.0, 0.0, 0.0)
    rng = random.Random(seed)
    ms = []
    for _ in range(n_boot):
        ms.append(sum(vals[rng.randrange(n)] for _ in range(n)) / n)
    ms.sort()
    return (sum(vals) / n, ms[int(0.025 * n_boot)], ms[int(0.975 * n_boot)])


# ---------------------------------------------------------------------------
# Workers paralelos para Testes 3A, 3B e 3C
# ---------------------------------------------------------------------------
_TV_PIMC = None


def _init_pimc_worker(dados_tv_pimc):
    global _TV_PIMC
    _TV_PIMC = ModeloTV(dados_tv_pimc)


def _worker_3a_autojogo(args):
    regra_dict, valores_ser, q_def, seed, inicio, fim = args
    regra = rg.RegrasJogo(**regra_dict)
    valores = {tuple(k): tuple(v) for k, v in valores_ser}
    lic = LicitadorDAGRegra(_TV_PIMC, valores, q_def, regra)
    pimc = AgentePIMC(
        valores, regras=regra, k_vaza=16, k_fim=24, k_troca=0,
        profundidade_exata=3, profundidade_rollout=0,
        usar_pimc_troca=False, usar_pimc_trunfo=False,
        seed=seed * 1000 + inicio,
    )
    agentes = dict.fromkeys(s.JOGADORES, "MESTRE")
    pols = {"MESTRE": lic.decidir}
    pol_j = {"MESTRE": pimc}
    pol_s = {"MESTRE": lic.decidir_subida}

    durs = []
    emp_ex = 0
    finais_ap = 0
    rev3 = rev4 = 0
    esc = Counter()
    rondas_tot = bull = inv = forc = sub = ok_solo = dm = 0
    eq_pos_ab = [0.0, 0.0, 0.0]

    for i in range(inicio, fim):
        vs, rs = rg.partida_regras(seed, i, agentes, regra, pols, pol_j, pol_s)
        durs.append(len(rs))
        if len(vs) > 1:
            emp_ex += 1
        pts_f = sorted(rs[-1]["depois"].values(), reverse=True)
        if pts_f[0] - pts_f[1] <= 2:
            finais_ap += 1
        a0 = rs[0]["abertura"]
        pos_map = {a0: 0, s.seguinte(a0): 1, s.seguinte(s.seguinte(a0)): 2}
        w = 1.0 / len(vs)
        for ch in vs:
            eq_pos_ab[pos_map[ch]] += w
        max_def = {j: 0 for j in s.JOGADORES}
        for r in rs:
            if r.get("ronda_nula"):
                continue
            rondas_tot += 1
            esc[rg.premio_base(r["aposta"], regra)] += 1
            bull += int(r["bullseye"])
            forc += int(r["forcada"])
            sub += int(r["subiu_de"] is not None)
            dm += int(r["de_mao"])
            ok_solo += int(r["ganhou"])
            if not r["bullseye"] and ((r["total"] < r["aposta"] and r["ganhou"]) or (r["total"] > r["aposta"] and not r["ganhou"])):
                inv += 1
            tp = max(r["antes"].values())
            for j in s.JOGADORES:
                max_def[j] = max(max_def[j], tp - r["antes"][j])
        if any(max_def[ch] >= 3 for ch in vs):
            rev3 += 1
        if any(max_def[ch] >= 4 for ch in vs):
            rev4 += 1

    return dict(
        durs=durs, emp_ex=emp_ex, finais_ap=finais_ap, rev3=rev3, rev4=rev4,
        esc=dict(esc), rondas_tot=rondas_tot, bull=bull, inv=inv, forc=forc,
        sub=sub, ok_solo=ok_solo, dm=dm, eq_pos_ab=eq_pos_ab,
    )


def _worker_3b_skill(args):
    regra_dict, valores_ser, q_def, seed, inicio, fim = args
    regra = rg.RegrasJogo(**regra_dict)
    valores = {tuple(k): tuple(v) for k, v in valores_ser}
    lic = LicitadorDAGRegra(_TV_PIMC, valores, q_def, regra)
    pimc = AgentePIMC(
        valores, regras=regra, k_vaza=16, k_fim=24, k_troca=0,
        profundidade_exata=3, profundidade_rollout=0,
        usar_pimc_troca=False, usar_pimc_trunfo=False,
        seed=seed * 1000 + inicio,
    )
    pols = {"MESTRE": lic.decidir}
    pol_j = {"MESTRE": pimc}
    pol_s = {"MESTRE": lic.decidir_subida}

    eq_deals = []
    for i in range(inicio, fim):
        acc = 0.0
        for desloc in range(3):
            tipos = ("MESTRE", "HA-B", "HA-B")
            rot = tipos[desloc:] + tipos[:desloc]
            agentes = dict(zip(s.JOGADORES, rot))
            m_seat = s.JOGADORES[rot.index("MESTRE")]
            vs, _ = rg.partida_regras(seed, i, agentes, regra, pols, pol_j, pol_s)
            if m_seat in vs:
                acc += 1.0 / len(vs)
        eq_deals.append(acc / 3.0)
    return eq_deals


def _worker_3c_comeback(args):
    regra_dict, valores_ser, q_def, seed, inicio, fim = args
    regra = rg.RegrasJogo(**regra_dict)
    valores = {tuple(k): tuple(v) for k, v in valores_ser}
    lic = LicitadorDAGRegra(_TV_PIMC, valores, q_def, regra)
    pimc = AgentePIMC(
        valores, regras=regra, k_vaza=16, k_fim=24, k_troca=0,
        profundidade_exata=3, profundidade_rollout=0,
        usar_pimc_troca=False, usar_pimc_trunfo=False,
        seed=seed * 1000 + inicio,
    )
    agentes = dict.fromkeys(s.JOGADORES, "MESTRE")
    pols = {"MESTRE": lic.decidir}
    pol_j = {"MESTRE": pimc}
    pol_s = {"MESTRE": lic.decidir_subida}

    meta = regra.meta
    pts_init = (max(0, round(0.3 * meta)), meta - 2, meta - 2)  # (3,8,8) em meta=10; (2,6,6) em meta=8
    eq_atrasado = []
    rondas_cb = []

    for i in range(inicio, fim):
        chave = f"{seed}/{i}"
        d = random.Random(chave).choice(s.JOGADORES)
        pontos = dict(zip(s.JOGADORES, pts_init))
        bonus_acum = 0
        for r_idx in range(1, 35):
            dados = rg.ronda_regras(
                f"{chave}/{r_idx}", d, pontos, agentes, regra,
                politicas=pols, politicas_jogo=pol_j, politicas_subida=pol_s,
                bonus_acum=bonus_acum,
            )
            pontos = dados["depois"]
            bonus_acum = dados["bonus_acum_prox"]
            if not dados["ronda_nula"]:
                vs = rg.vencedores_regra(pontos, regra)
                if vs:
                    eq_atrasado.append((1.0 / len(vs)) if "A" in vs else 0.0)
                    rondas_cb.append(r_idx)
                    break
            d = s.seguinte(d)
        else:
            eq_atrasado.append(0.0)
            rondas_cb.append(35)
    return eq_atrasado, rondas_cb


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--workers", type=int, default=8)
    p.add_argument("--n-auto", type=int, default=80, help="Partidas 3x PIMC autojogo por finalista")
    p.add_argument("--n-skill-deals", type=int, default=40, help="Deals x 3 rotações = 120 partidas Skill Gap")
    p.add_argument("--n-comeback", type=int, default=120, help="Partidas de stress-test a partir de (3,8,8)")
    p.add_argument("--saida", default=str(OUT_DIR / "resultados_etapa3_pimc.json"))
    args = p.parse_args()

    t0_all = time.perf_counter()
    banco = carregar_banco_fase3(BANCO_PATH)
    mods = (
        _ajustar_linear_mu_sigma(banco, 0),
        _ajustar_linear_mu_sigma(banco, 1),
        _ajustar_linear_mu_sigma(banco, 2),
    )
    dados_tv_pimc = json.loads((ROOT / "modelos" / "modelo_tv_pimc.json").read_text(encoding="utf-8"))
    finais = finalistas_etapa3()

    print(f"=== Etapa 3: Validação Ouro com PIMC-Vaza ({len(finais)} finalistas) ===", flush=True)
    resultados = []

    with ProcessPoolExecutor(
        max_workers=args.workers,
        initializer=_init_pimc_worker,
        initargs=(dados_tv_pimc,),
    ) as pool:
        for reg in finais:
            t_r = time.perf_counter()
            probs = _precomputar_probs_banco(banco["deals"], reg, *mods)
            valores, q_def = resolver_dag_regra(reg, banco, probs, n_deals_dag=2400)
            valores_ser = [(list(k), list(v)) for k, v in valores.items()]
            reg_d = dataclasses.asdict(reg)

            # 3A: Autojogo 3x PIMC
            step_a = max(5, math.ceil(args.n_auto / args.workers))
            t_a = [(reg_d, valores_ser, q_def, 2065, i, min(i + step_a, args.n_auto + 1))
                   for i in range(1, args.n_auto + 1, step_a)]
            durs = []
            emp_ex = fin_ap = rev3 = rev4 = r_tot = bull = inv = forc = sub = ok_s = dm = 0
            esc = Counter()
            eq_pos = [0.0, 0.0, 0.0]
            for part in pool.map(_worker_3a_autojogo, t_a):
                durs.extend(part["durs"])
                emp_ex += part["emp_ex"]; fin_ap += part["finais_ap"]
                rev3 += part["rev3"]; rev4 += part["rev4"]
                r_tot += part["rondas_tot"]; bull += part["bull"]; inv += part["inv"]
                forc += part["forc"]; sub += part["sub"]; ok_s += part["ok_solo"]; dm += part["dm"]
                esc.update(part["esc"])
                for k in range(3):
                    eq_pos[k] += part["eq_pos_ab"][k]

            # 3B: Skill Gap 1 Mestre (DAG+PIMC) vs 2 Médios (HA-B+HA)
            step_b = max(3, math.ceil(args.n_skill_deals / args.workers))
            t_b = [(reg_d, valores_ser, q_def, 2066, i, min(i + step_b, args.n_skill_deals + 1))
                   for i in range(1, args.n_skill_deals + 1, step_b)]
            skill_deals = []
            for part in pool.map(_worker_3b_skill, t_b):
                skill_deals.extend(part)
            sk_m, sk_lo, sk_hi = bootstrap_ic(skill_deals, seed=2066)

            # 3C: Comeback stress test em (3,8,8) [ou (2,6,6) em meta=8]
            step_c = max(5, math.ceil(args.n_comeback / args.workers))
            t_c = [(reg_d, valores_ser, q_def, 2067, i, min(i + step_c, args.n_comeback + 1))
                   for i in range(1, args.n_comeback + 1, step_c)]
            cb_vals = []
            cb_rondas = []
            for ev, rc in pool.map(_worker_3c_comeback, t_c):
                cb_vals.extend(ev)
                cb_rondas.extend(rc)
            cb_m, cb_lo, cb_hi = bootstrap_ic(cb_vals, seed=2067)

            n_a = len(durs)
            durs_s = sorted(durs)
            p95 = durs_s[int(0.95 * (n_a - 1))]
            e12 = 100.0 * (esc[1] + esc[2]) / max(1, r_tot)
            e34 = 100.0 * (esc[3] + esc[4]) / max(1, r_tot)
            e5p = 100.0 * sum(v for k, v in esc.items() if k >= 5) / max(1, r_tot)
            dt_r = round(time.perf_counter() - t_r, 1)

            item = dict(
                nome=reg.nome,
                regras=reg_d,
                duracao_s=dt_r,
                autojogo_3x_pimc=dict(
                    partidas=n_a,
                    rondas=r_tot,
                    rondas_media=round(mean(durs), 2),
                    rondas_mediana=round(median(durs), 1),
                    rondas_p95=int(p95),
                    empates_pct=round(100.0 * emp_ex / n_a, 2),
                    finais_apertados_pct=round(100.0 * fin_ap / n_a, 2),
                    reviravolta_3pts_pct=round(100.0 * rev3 / n_a, 2),
                    reviravolta_4pts_pct=round(100.0 * rev4 / n_a, 2),
                    esc12_pct=round(e12, 2),
                    esc34_pct=round(e34, 2),
                    esc5p_pct=round(e5p, 2),
                    sucesso_solo_pct=round(100.0 * ok_s / max(1, r_tot), 2),
                    bullseye_pct=round(100.0 * bull / max(1, r_tot), 2),
                    inversao_carta_pct=round(100.0 * inv / max(1, r_tot), 2),
                    todos_passam_pct=round(100.0 * forc / max(1, r_tot), 2),
                    de_mao_pct=round(100.0 * dm / max(1, r_tot), 2),
                    subiu_trunfo_pct=round(100.0 * sub / max(1, r_tot), 2),
                    pos_abertura_pct=[round(100.0 * x / n_a, 2) for x in eq_pos],
                ),
                skill_mestre_vs_2hab=dict(
                    n_deals=len(skill_deals),
                    partidas=len(skill_deals) * 3,
                    equidade_mestre_pct=round(100.0 * sk_m, 2),
                    ic95_pct=[round(100.0 * sk_lo, 2), round(100.0 * sk_hi, 2)],
                    delta_vs_33_pp=round(100.0 * sk_m - 100.0 / 3.0, 2),
                ),
                comeback_stress_3x_pimc=dict(
                    marcador_inicial=[max(0, round(0.3 * reg.meta)), reg.meta - 2, reg.meta - 2],
                    partidas=len(cb_vals),
                    equidade_atrasado_pct=round(100.0 * cb_m, 2),
                    ic95_pct=[round(100.0 * cb_lo, 2), round(100.0 * cb_hi, 2)],
                    rondas_restantes_media=round(mean(cb_rondas), 2),
                ),
            )
            resultados.append(item)
            a = item["autojogo_3x_pimc"]
            sk = item["skill_mestre_vs_2hab"]
            cb = item["comeback_stress_3x_pimc"]
            print(
                f"{reg.nome:14s} ({dt_r:5.1f}s) | Rnd {a['rondas_media']:4.1f}/P95={a['rondas_p95']:2d} Emp={a['empates_pct']:4.1f}% | "
                f"E12/34/5+={a['esc12_pct']:4.1f}/{a['esc34_pct']:4.1f}/{a['esc5p_pct']:3.1f} Bull={a['bullseye_pct']:3.1f}% | "
                f"Skill(Mestre)={sk['equidade_mestre_pct']:5.1f}% [{sk['ic95_pct'][0]:.1f},{sk['ic95_pct'][1]:.1f}] | "
                f"Comeback={cb['equidade_atrasado_pct']:5.2f}% [{cb['ic95_pct'][0]:.1f},{cb['ic95_pct'][1]:.1f}]",
                flush=True,
            )

    pacote = dict(
        experiencia="3.2-etapa3-validacao-pimc",
        seeds=dict(autojogo=2065, skill=2066, comeback=2067),
        duracao_total_s=round(time.perf_counter() - t0_all, 2),
        finalistas=resultados,
    )
    p_out = Path(args.saida)
    p_out.parent.mkdir(parents=True, exist_ok=True)
    with open(p_out, "x", encoding="utf-8") as fh:
        json.dump(pacote, fh, indent=2, ensure_ascii=False)
    print(f"Concluído em {pacote['duracao_total_s']:.1f}s -> {p_out}", flush=True)


if __name__ == "__main__":
    main()
