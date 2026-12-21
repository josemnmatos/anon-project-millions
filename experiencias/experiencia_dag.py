"""Experiência 2.1: Soma constante (sum u_i = 1) e Indução Retroativa Exata no DAG (S=27 -> 0).

Pipeline completo:
  1. Gera e guarda o banco reutilizável de 10 000 distribuições (T, v) (seed 2040).
  2. Resolve os 220 estados canónicos do DAG em auto-jogo (ciclos=2) para ambas as regras
     de desempate (`maior` e `todos`), guardando `modelos/modelo_dag_{maior,todos}.json`.
  3. Valida fora da amostra (seed 2041):
     - Auto-jogo homogéneo `3x HA-DAG` (10 000 partidas emparelhadas por regra): calibração
       exata MAE(V_DAG vs V_emp_pond), taxa de empates, duração, escalões, taxa de 115,
       tensão de reviravolta (3,8,8).
     - Duelos diretos emparelhados (1 200 partidas x 3 rotações = 3 600 partidas/duelo):
       `HA-DAG vs 2x HA-P(0.5)`, `HA-P(0.5) vs 2x HA-DAG`,
       `HA-DAG vs 2x HA-P(1.0)`, `HA-P(1.0) vs 2x HA-DAG`,
       e ablação `HA-DAG vs 2x HA-DAG(sem anti-MAD)` sob `maior`.
     - Mesa mista `X vs HA-B + HA-C` (800 grupos x 6 permutações = 4 800 presenças/perfil)
       para `HA-DAG`, `HA-P(0.5)`, `HA-P(1.0)`, `HA-B`, `HA-C`.
"""
import argparse
import itertools
import json
import random
import sys
import time
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from statistics import mean

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT / "motor") not in sys.path:
    sys.path.insert(0, str(ROOT / "motor"))

import sueca_ha as s
from dag_equilibrio import (
    AgenteDAG,
    canonico_com_ordem,
    carregar_banco_tv,
    gerar_banco_tv,
    guardar_banco_tv,
    resolver_dag,
)
from licitacao_prob import Modelo

PERMS = tuple(itertools.permutations(range(3)))

# Estado global dos workers de avaliação fora da amostra
_EV_POLS = None
_EV_DESEMPATE = None


def _init_eval_worker(dados_base, dados_dag, dados_dag_nomad, desempate):
    global _EV_POLS, _EV_DESEMPATE
    _EV_DESEMPATE = desempate
    m05 = Modelo(dados_base, desempate=desempate, soma_constante=True)
    m10 = Modelo(dados_base, desempate=desempate, soma_constante=False)
    ag_dag = AgenteDAG(dados_dag)
    _EV_POLS = {
        "HA-DAG": ag_dag.decidir,
        "HA-P(0.5)": m05.decidir,
        "HA-P(1.0)": m10.decidir,
    }
    if dados_dag_nomad is not None:
        ag_nm = AgenteDAG(dados_dag_nomad)
        _EV_POLS["HA-DAG-noMAD"] = ag_nm.decidir


def _eq_jogador(vs, j):
    return (1.0 / len(vs)) if j in vs else 0.0


def _bootstrap_ic(amostras, n_boot=2000, seed=777):
    rng = random.Random(seed)
    n = len(amostras)
    medias = []
    for _ in range(n_boot):
        s_val = 0.0
        for _ in range(n):
            s_val += amostras[rng.randrange(n)]
        medias.append(s_val / n)
    medias.sort()
    return round(100.0 * medias[int(0.025 * n_boot)], 3), round(100.0 * medias[int(0.975 * n_boot)], 3)


def _worker_autojogo(args):
    seed, inicio, fim = args
    agentes = {"A": "HA-DAG", "B": "HA-DAG", "C": "HA-DAG"}
    n_part = 0
    n_emp = 0
    n_emp_ig = 0
    n_emp_des = 0
    rondas_tot = 0
    forcadas = 0
    esc = Counter()
    esc_win = Counter()
    soma_ap = 0
    # Estatísticas por estado canónico (a<=b<=c): [visitas, soma_eq0, soma_eq1, soma_eq2]
    est_acc = defaultdict(lambda: [0, 0.0, 0.0, 0.0])

    for i in range(inicio, fim):
        vs, rs = s.partida(seed, i, agentes, politicas=_EV_POLS, desempate=_EV_DESEMPATE)
        n_part += 1
        rondas_tot += len(rs)
        eq_f = {j: _eq_jogador(vs, j) for j in s.JOGADORES}
        if len(vs) > 1:
            n_emp += 1
            pts_f = rs[-1]["depois"]
            if pts_f[vs[0]] == pts_f[vs[1]]:
                n_emp_ig += 1
            else:
                n_emp_des += 1
        for r in rs:
            ap = r["aposta"]
            p = s.premio(ap)
            esc[p] += 1
            esc_win[p] += int(r["ganhou"])
            soma_ap += ap
            forcadas += int(r["forcada"])
            pts_antes = (r["antes"]["A"], r["antes"]["B"], r["antes"]["C"])
            canon, ordem = canonico_com_ordem(pts_antes)
            acc = est_acc[canon]
            acc[0] += 1
            for k, orig_idx in enumerate(ordem):
                acc[1 + k] += eq_f[s.JOGADORES[orig_idx]]

    return dict(
        partidas=n_part, empates=n_emp, empates_iguais=n_emp_ig, empates_desiguais=n_emp_des,
        rondas=rondas_tot, forcadas=forcadas, soma_ap=soma_ap,
        esc=dict(esc), esc_win=dict(esc_win),
        est_acc={"-".join(map(str, k)): v for k, v in est_acc.items()},
    )


def _worker_duelo(args):
    seed, inicio, fim, candidato, adversario = args
    # 3 rotações emparelhadas por partida i -> devolve média por partida i para bootstrap agrupado
    eq_por_i = []
    tot_por_i = []
    iso_por_i = []
    part_por_i = []
    for i in range(inicio, fim):
        s_eq = s_tot = s_iso = s_par = 0.0
        for rot in range(3):
            perfis = [adversario, adversario, adversario]
            perfis[rot] = candidato
            ag = dict(zip(s.JOGADORES, perfis))
            vs, _ = s.partida(seed, i, ag, politicas=_EV_POLS, desempate=_EV_DESEMPATE)
            j_c = s.JOGADORES[rot]
            if j_c in vs:
                s_eq += 1.0 / len(vs)
                s_tot += 1.0
                if len(vs) == 1:
                    s_iso += 1.0
                else:
                    s_par += 1.0
        eq_por_i.append(s_eq / 3.0)
        tot_por_i.append(s_tot / 3.0)
        iso_por_i.append(s_iso / 3.0)
        part_por_i.append(s_par / 3.0)
    return eq_por_i, tot_por_i, iso_por_i, part_por_i


def _worker_mista(args):
    seed, inicio, fim, perfis = args
    # Para cada grupo i, joga as 6 permutações com (perfil, HA-B, HA-C)
    eq_por_perfil = {p: [] for p in perfis}
    tot_por_perfil = {p: [] for p in perfis}
    for i in range(inicio, fim):
        for p in perfis:
            trio = (p, "HA-B", "HA-C")
            s_eq = s_tot = 0.0
            for perm in PERMS:
                ag = {s.JOGADORES[pos]: trio[perm[pos]] for pos in range(3)}
                vs, _ = s.partida(seed, i, ag, politicas=_EV_POLS, desempate=_EV_DESEMPATE)
                j_p = s.JOGADORES[perm.index(0)]
                if j_p in vs:
                    s_eq += 1.0 / len(vs)
                    s_tot += 1.0
            eq_por_perfil[p].append(s_eq / 6.0)
            tot_por_perfil[p].append(s_tot / 6.0)
    return eq_por_perfil, tot_por_perfil


def avaliar_regra(dados_base, dados_dag, dados_dag_nomad, desempate,
                  seed_eval, n_autojogo, n_duelo, n_mista, workers):
    """Executa toda a bateria de validação fora da amostra para uma regra de desempate."""
    t0 = time.time()
    print(f"\n=== Avaliação fora da amostra [{desempate}] (seed={seed_eval}) ===", flush=True)
    with ProcessPoolExecutor(
        max_workers=workers,
        initializer=_init_eval_worker,
        initargs=(dados_base, dados_dag, dados_dag_nomad, desempate),
    ) as pool:
        # 1. Auto-jogo 3x HA-DAG
        bloco_a = max(100, n_autojogo // (workers * 2))
        tar_a = [(seed_eval, i, min(i + bloco_a, n_autojogo + 1)) for i in range(1, n_autojogo + 1, bloco_a)]
        tot_part = tot_emp = tot_emp_ig = tot_emp_des = tot_rondas = tot_forc = tot_ap = 0
        esc_tot = Counter()
        esc_win_tot = Counter()
        est_tot = defaultdict(lambda: [0, 0.0, 0.0, 0.0])
        for res in pool.map(_worker_autojogo, tar_a):
            tot_part += res["partidas"]
            tot_emp += res["empates"]
            tot_emp_ig += res["empates_iguais"]
            tot_emp_des += res["empates_desiguais"]
            tot_rondas += res["rondas"]
            tot_forc += res["forcadas"]
            tot_ap += res["soma_ap"]
            esc_tot.update(res["esc"])
            esc_win_tot.update(res["esc_win"])
            for k, v in res["est_acc"].items():
                a = est_tot[k]
                a[0] += v[0]
                a[1] += v[1]
                a[2] += v[2]
                a[3] += v[3]

        # Calibração V_DAG vs V_emp_pond nos estados com >= 100 visitas
        erros_abs = []
        erros_pon = []
        vis_tot_cal = 0
        maiores_erros = []
        v_dag_map = dados_dag["valores"]
        estados_chave = {}
        for k, acc in est_tot.items():
            vis = acc[0]
            v_emp = [acc[1] / vis, acc[2] / vis, acc[3] / vis]
            v_mod = v_dag_map[k]
            if k in ("0-0-0", "3-8-8", "4-8-9", "8-8-9", "8-9-9", "9-9-9", "5-7-8"):
                estados_chave[k] = dict(
                    visitas=vis,
                    v_dag=[round(100 * x, 2) for x in v_mod],
                    v_emp_pond=[round(100 * x, 2) for x in v_emp],
                )
            if vis >= 100:
                mae_k = sum(abs(v_mod[j] - v_emp[j]) for j in range(3)) / 3.0
                erros_abs.append(mae_k)
                erros_pon.append((vis, mae_k))
                vis_tot_cal += vis
                maiores_erros.append((mae_k, k, vis, v_mod, v_emp))
        maiores_erros.sort(reverse=True)
        mae_simples = 100.0 * mean(erros_abs) if erros_abs else 0.0
        mae_pond = 100.0 * sum(v * e for v, e in erros_pon) / max(1, vis_tot_cal)

        autojogo = dict(
            partidas=tot_part,
            rondas=tot_rondas,
            rondas_por_partida=round(tot_rondas / tot_part, 3),
            aposta_media=round(tot_ap / tot_rondas, 2),
            forcadas_pct=round(100.0 * tot_forc / tot_rondas, 3),
            empates_pct=round(100.0 * tot_emp / tot_part, 2),
            empates_iguais_pct=round(100.0 * tot_emp_ig / tot_part, 2),
            empates_desiguais_pct=round(100.0 * tot_emp_des / tot_part, 2),
            escaloes={
                str(r): dict(
                    n=esc_tot[r],
                    pct=round(100.0 * esc_tot[r] / tot_rondas, 3),
                    sucesso_pct=round(100.0 * esc_win_tot[r] / esc_tot[r], 2) if esc_tot[r] else None,
                )
                for r in range(1, 9)
            },
            faixas_pct=dict(
                esc_1_2=round(100.0 * (esc_tot[1] + esc_tot[2]) / tot_rondas, 2),
                esc_3_4=round(100.0 * (esc_tot[3] + esc_tot[4]) / tot_rondas, 2),
                esc_5_8=round(100.0 * sum(esc_tot[r] for r in range(5, 9)) / tot_rondas, 3),
                esc_8_115=round(100.0 * esc_tot[8] / tot_rondas, 3),
            ),
            calibracao_dag=dict(
                estados_avaliados=len(erros_abs),
                mae_simples_pp=round(mae_simples, 3),
                mae_ponderado_pp=round(mae_pond, 3),
                top5_erros=[
                    dict(
                        estado=k, visitas=vis, mae_pp=round(100 * e, 2),
                        v_dag=[round(100 * x, 2) for x in vm],
                        v_emp=[round(100 * x, 2) for x in ve],
                    )
                    for e, k, vis, vm, ve in maiores_erros[:5]
                ],
                estados_chave=estados_chave,
            ),
        )
        print(f"  Auto-jogo 3x HA-DAG [{desempate}]: r/p={autojogo['rondas_por_partida']}, "
              f"emp={autojogo['empates_pct']}%, 115={autojogo['faixas_pct']['esc_8_115']}%, "
              f"MAE(V_DAG)={autojogo['calibracao_dag']['mae_ponderado_pp']} pp", flush=True)

        # 2. Duelos diretos 1 vs 2 (emparelhados com 3 rotações)
        lista_duelos = [
            ("HA-DAG_vs_2xHAP05", "HA-DAG", "HA-P(0.5)"),
            ("HAP05_vs_2xHA-DAG", "HA-P(0.5)", "HA-DAG"),
            ("HA-DAG_vs_2xHAP10", "HA-DAG", "HA-P(1.0)"),
            ("HAP10_vs_2xHA-DAG", "HA-P(1.0)", "HA-DAG"),
        ]
        if dados_dag_nomad is not None:
            lista_duelos.extend([
                ("HA-DAG_vs_2xnoMAD", "HA-DAG", "HA-DAG-noMAD"),
                ("noMAD_vs_2xHA-DAG", "HA-DAG-noMAD", "HA-DAG"),
            ])

        duelos = {}
        bloco_d = max(50, n_duelo // (workers * 2))
        for nome, cand, adv in lista_duelos:
            tar_d = [(seed_eval + 100, i, min(i + bloco_d, n_duelo + 1), cand, adv)
                     for i in range(1, n_duelo + 1, bloco_d)]
            eq_l, tot_l, iso_l, par_l = [], [], [], []
            for e1, t1, i1, p1 in pool.map(_worker_duelo, tar_d):
                eq_l.extend(e1)
                tot_l.extend(t1)
                iso_l.extend(i1)
                par_l.extend(p1)
            ic_eq = _bootstrap_ic(eq_l, seed=seed_eval + hash(nome) % 10000)
            ic_tot = _bootstrap_ic(tot_l, seed=seed_eval + 500 + hash(nome) % 10000)
            duelos[nome] = dict(
                candidato=cand, adversario=adv,
                grupos=len(eq_l), partidas=len(eq_l) * 3,
                equidade_pct=round(100.0 * mean(eq_l), 2),
                equidade_ic95=list(ic_eq),
                delta_vs_terco_pp=round(100.0 * (mean(eq_l) - 1.0 / 3.0), 2),
                vitoria_total_pct=round(100.0 * mean(tot_l), 2),
                vitoria_total_ic95=list(ic_tot),
                isolada_pct=round(100.0 * mean(iso_l), 2),
                partilhada_pct=round(100.0 * mean(par_l), 2),
            )
            print(f"  Duelo {nome:20s}: eq={duelos[nome]['equidade_pct']:.2f}% "
                  f"IC95={ic_eq} (delta={duelos[nome]['delta_vs_terco_pp']:+.2f} pp)", flush=True)

        # 3. Mesa mista X vs HA-B + HA-C (6 permutações emparelhadas)
        perfis_mista = ("HA-DAG", "HA-P(0.5)", "HA-P(1.0)", "HA-B", "HA-C")
        bloco_m = max(40, n_mista // (workers * 2))
        tar_m = [(seed_eval + 200, i, min(i + bloco_m, n_mista + 1), perfis_mista)
                 for i in range(1, n_mista + 1, bloco_m)]
        eq_m = {p: [] for p in perfis_mista}
        tot_m = {p: [] for p in perfis_mista}
        for e_d, t_d in pool.map(_worker_mista, tar_m):
            for p in perfis_mista:
                eq_m[p].extend(e_d[p])
                tot_m[p].extend(t_d[p])

        mista = {}
        for p in perfis_mista:
            diff_vs_hap05 = [eq_m[p][i] - eq_m["HA-P(0.5)"][i] for i in range(len(eq_m[p]))]
            diff_vs_hab = [eq_m[p][i] - eq_m["HA-B"][i] for i in range(len(eq_m[p]))]
            mista[p] = dict(
                grupos=len(eq_m[p]), presencas=len(eq_m[p]) * 6,
                equidade_pct=round(100.0 * mean(eq_m[p]), 2),
                equidade_ic95=list(_bootstrap_ic(eq_m[p], seed=seed_eval + 1000 + len(p))),
                vitoria_total_pct=round(100.0 * mean(tot_m[p]), 2),
                delta_vs_hab_pp=round(100.0 * mean(diff_vs_hab), 2),
                delta_vs_hab_ic95=list(_bootstrap_ic(diff_vs_hab, seed=seed_eval + 2000 + len(p))),
                delta_vs_hap05_pp=round(100.0 * mean(diff_vs_hap05), 2),
                delta_vs_hap05_ic95=list(_bootstrap_ic(diff_vs_hap05, seed=seed_eval + 3000 + len(p))),
            )
            print(f"  Mista {p:10s}: eq={mista[p]['equidade_pct']:.2f}% "
                  f"(vs HA-B: {mista[p]['delta_vs_hab_pp']:+.2f} pp, "
                  f"vs HA-P0.5: {mista[p]['delta_vs_hap05_pp']:+.2f} pp)", flush=True)

    print(f"  Tempo avaliação [{desempate}]: {time.time() - t0:.1f}s", flush=True)
    return dict(autojogo=autojogo, duelos=duelos, mista=mista)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--deals", type=int, default=10000, help="Distribuições no banco (T, v)")
    p.add_argument("--seed-banco", type=int, default=2040, help="Seed do banco (T, v)")
    p.add_argument("--seed-eval", type=int, default=2041, help="Seed de avaliação fora da amostra")
    p.add_argument("--autojogo", type=int, default=10000, help="Partidas de auto-jogo 3x HA-DAG por regra")
    p.add_argument("--duelo", type=int, default=1200, help="Grupos x3 rotações por duelo 1 vs 2")
    p.add_argument("--mista", type=int, default=800, help="Grupos x6 permutações na mesa mista")
    p.add_argument("--workers", type=int, default=10)
    p.add_argument("--banco-existente", help="Reutilizar ficheiro banco_tv .json.gz já gerado")
    p.add_argument("--saida-dir", default=str(ROOT / "resultados" / "exp2_1_dag"))
    p.add_argument("--modelos-dir", default=str(ROOT / "modelos"))
    args = p.parse_args()

    saida_dir = Path(args.saida_dir)
    saida_dir.mkdir(parents=True, exist_ok=True)
    modelos_dir = Path(args.modelos_dir)
    modelos_dir.mkdir(parents=True, exist_ok=True)

    dados_base = json.loads((modelos_dir / "modelo_licitacao.json").read_text(encoding="utf-8"))

    t_ini = time.time()
    if args.banco_existente:
        print(f"Carregando banco existente: {args.banco_existente}", flush=True)
        banco = carregar_banco_tv(args.banco_existente)
    else:
        print(f"1. Gerando banco (T, v) com {args.deals} distribuições (seed={args.seed_banco})...", flush=True)
        t0 = time.time()
        banco = gerar_banco_tv(n_deals=args.deals, seed=args.seed_banco, workers=args.workers, bloco=250)
        banco_path = saida_dir / f"banco_tv_{args.seed_banco}.json.gz"
        guardar_banco_tv(banco, banco_path)
        print(f"   Banco gerado e guardado em {banco_path} ({time.time() - t0:.1f}s)", flush=True)

    # 2. Resolver DAG exato para maior, todos, e ablação maior sem anti-MAD
    print("\n2. Resolvendo DAG exato (S=27 -> 0, soma constante=1.0)...", flush=True)
    t0 = time.time()
    dag_maior = resolver_dag(banco, dados_base, desempate="maior", soma_constante=True,
                             usar_anti_mad=True, ciclos_externos=2, workers=args.workers)
    dag_todos = resolver_dag(banco, dados_base, desempate="todos", soma_constante=True,
                             usar_anti_mad=True, ciclos_externos=2, workers=args.workers)
    dag_maior_nomad = resolver_dag(banco, dados_base, desempate="maior", soma_constante=True,
                                   usar_anti_mad=False, ciclos_externos=2, workers=args.workers)
    print(f"   DAGs resolvidos em {time.time() - t0:.1f}s", flush=True)

    for nome, obj in (("modelo_dag_maior.json", dag_maior), ("modelo_dag_todos.json", dag_todos)):
        dest = modelos_dir / nome
        with open(dest, "x", encoding="utf-8") as fh:
            json.dump(obj, fh, ensure_ascii=False, indent=2)
        print(f"   Modelo guardado: {dest}", flush=True)

    # 3. Avaliar fora da amostra em ambas as regras
    res_maior = avaliar_regra(
        dados_base, dag_maior, dag_maior_nomad, "maior",
        seed_eval=args.seed_eval, n_autojogo=args.autojogo,
        n_duelo=args.duelo, n_mista=args.mista, workers=args.workers,
    )
    res_todos = avaliar_regra(
        dados_base, dag_todos, None, "todos",
        seed_eval=args.seed_eval, n_autojogo=args.autojogo,
        n_duelo=args.duelo, n_mista=args.mista, workers=args.workers,
    )

    relatorio = dict(
        experiencia="2.1-dag-soma-constante",
        seed_banco=args.seed_banco,
        n_deals_banco=banco["n_deals"],
        seed_eval=args.seed_eval,
        n_autojogo=args.autojogo,
        n_duelo_grupos=args.duelo,
        n_mista_grupos=args.mista,
        duracao_total_s=round(time.time() - t_ini, 1),
        diagnostico_dag=dict(
            maior={k: dag_maior["diagnostico"][k] for k in ("0-0-0", "3-8-8", "4-8-9", "8-8-9", "8-9-9", "9-9-9")},
            maior_sem_anti_mad={k: dag_maior_nomad["diagnostico"][k] for k in ("0-0-0", "3-8-8", "4-8-9", "8-8-9", "8-9-9", "9-9-9")},
            todos={k: dag_todos["diagnostico"][k] for k in ("0-0-0", "3-8-8", "4-8-9", "8-8-9", "8-9-9", "9-9-9")},
        ),
        resultados=dict(maior=res_maior, todos=res_todos),
    )

    res_path = saida_dir / "resultados_dag.json"
    with open(res_path, "x", encoding="utf-8") as fh:
        json.dump(relatorio, fh, ensure_ascii=False, indent=2)
    print(f"\nConcluído em {relatorio['duracao_total_s']}s! Resultados: {res_path}", flush=True)


if __name__ == "__main__":
    main()
