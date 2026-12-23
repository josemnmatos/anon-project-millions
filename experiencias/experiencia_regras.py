"""Experiência 3.2 (Fase 3) — Otimização Científica do Regulamento Sueca Nuggers v2.0.

Arquitetura em 3 etapas rigorosas (sementes 2060-2068):
  Etapa 1 (seeds 2060-2061): Varridela fatorial 1-a-1 de 26 variantes isoladas (eixos R1-R6
      + pacote exato da Web App v29), com 5 000 partidas de equilíbrio + 1 800 partidas de
      Skill Gap por variante (~176 000 partidas no total!).
  Etapa 2 (seeds 2063-2064): Grelha combinatória de sinergias (top alavancas combinadas)
      para encontrar a fronteira de Pareto nos 5 KPIs e selecionar os 3 finalistas v2.0.
  Etapa 3 (seeds 2065-2068): Validação ouro com jogo da carta PIMC-Vaza completo (usando
      `modelo_tv_pimc.json` + DAG específico de cada regra) + stress-test de reviravolta
      diretamente a partir do marcador (3, 8, 8).
"""
import argparse
import dataclasses
import json
import sys
import time
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT / "motor") not in sys.path:
    sys.path.insert(0, str(ROOT / "motor"))

import regras as rg
from dag_regras import (
    _ajustar_linear_mu_sigma,
    _precomputar_probs_banco,
    avaliar_regra_completa,
    carregar_banco_fase3,
    gerar_banco_fase3,
    guardar_banco_fase3,
)

OUT_DIR = ROOT / "resultados" / "exp3_2_regras"
BANCO_PATH = OUT_DIR / "banco_fase3_2060.json.gz"


def variantes_etapa1():
    """26 variantes: linhas de base, pacote Web App v29 e cada alavanca R1-R6 isolada."""
    return [
        # Linhas de base e App atual
        rg.REGRAS_V1_TODOS,
        rg.REGRAS_V1_MAIOR,
        rg.REGRAS_APP_V29,
        # R1: Fim de partida
        rg.RegrasJogo(nome="r1_prolongamento", desempate="prolongamento"),
        # R2: Risco/prémio na defesa e bónus táticos
        rg.RegrasJogo(nome="r2_def_menos1", defesa_premio="menos1"),
        rg.RegrasJogo(nome="r2_def_metade", defesa_premio="metade"),
        rg.RegrasJogo(nome="r2_def_teto2", defesa_premio="teto2"),
        rg.RegrasJogo(nome="r2_def_fixo1", defesa_premio="fixo1"),
        rg.RegrasJogo(nome="r2_bullseye_1", bonus_bullseye=1),
        rg.RegrasJogo(nome="r2_bullseye_2", bonus_bullseye=2),
        rg.RegrasJogo(nome="r2_de_mao_1", bonus_de_mao=1),
        # R3: Unlucky Card
        rg.RegrasJogo(nome="r3_unlucky_teto5", unlucky_modo="teto5"),
        rg.RegrasJogo(nome="r3_unlucky_metade", unlucky_modo="metade"),
        rg.RegrasJogo(nome="r3_unlucky_nao_trunfo", unlucky_modo="nao_trunfo"),
        rg.RegrasJogo(nome="r3_sem_unlucky", unlucky_modo="sem_unlucky"),
        # R4: Piso mínimo e ordem troca/trunfo
        rg.RegrasJogo(nome="r4_min_50", min_aposta=50),
        rg.RegrasJogo(nome="r4_min_55", min_aposta=55),
        rg.RegrasJogo(nome="r4_troca_antes_50", ordem_troca="troca_antes", min_aposta=50),
        rg.RegrasJogo(nome="r4_troca_antes_55", ordem_troca="troca_antes", min_aposta=55),
        # R5: Abertura e "Todos Passam"
        rg.RegrasJogo(nome="r5_distribuidor_abre", todos_passam="distribuidor_abre"),
        rg.RegrasJogo(nome="r5_ultimo_assume", todos_passam="ultimo_assume"),
        rg.RegrasJogo(nome="r5_acumula", todos_passam="acumula"),
        # R6: Mecânicas App e meta de pontos
        rg.RegrasJogo(nome="r6_subir_trunfo", subir_trunfo=True, aposta_max=120),
        rg.RegrasJogo(nome="r6_meta_8", meta=8),
        rg.RegrasJogo(nome="r6_meta_5_rapido", meta=5),
        rg.RegrasJogo(nome="r6_meta_12", meta=12),
    ]


_W_BANCO = None
_W_MODS = None


def _init_eval_worker(banco_path, mods):
    global _W_BANCO, _W_MODS
    _W_BANCO = carregar_banco_fase3(banco_path)
    _W_MODS = mods


def _worker_avaliar_variante(args):
    regra_dict, n_eq, n_skill, seed_sim = args
    regra = rg.RegrasJogo(**regra_dict)
    t0 = time.perf_counter()
    probs_banco = _precomputar_probs_banco(_W_BANCO["deals"], regra, *_W_MODS)
    kpi, _, q_def = avaliar_regra_completa(
        regra, _W_BANCO, probs_banco,
        n_partidas_eq=n_eq, n_partidas_skill=n_skill, seed_sim=seed_sim,
    )
    dt = round(time.perf_counter() - t0, 2)
    return dict(
        nome=regra.nome,
        regras=regra_dict,
        duracao_s=dt,
        q_def={str(k): round(v, 4) for k, v in q_def.items()},
        kpi=kpi,
    )


def imprimir_tabela(resultados):
    hdr = (
        f"{'Variante':18s} | {'Tot':>4s} | {'E12/34/5+':>15s} | {'PosΔ':>4s} | "
        f"{'Rnd/P95':>7s} {'DL%':>4s} {'Emp%':>5s} | {'Skill':>5s} | "
        f"{'388%':>5s} {'Rev4%':>5s} {'Inv%':>4s} {'Bull%':>4s}"
    )
    print(hdr)
    print("-" * len(hdr))
    for r in resultados:
        k = r["kpi"]
        sc = k["scores_kpi"]["total_100"]
        amp = f"{k['kpi1_esc12_pct']:4.1f}/{k['kpi1_esc34_pct']:4.1f}/{k['kpi1_esc5p_pct']:3.1f}"
        emp = k["empates_exatos_pct"] + k["empates_desiguais_pct"]
        rp95 = f"{k['rondas_media']:4.1f}/{k.get('rondas_p95', 0):2d}"
        dl = k.get("deadlock_50r_pct", 0.0)
        print(
            f"{r['nome']:18s} | {sc:4.1f} | {amp:>15s} | {k['kpi2_spread_max_pp']:4.2f} | "
            f"{rp95:>7s} {dl:4.1f} {emp:5.1f} | "
            f"{k['kpi4_skill_spread_pp']:5.1f} | "
            f"{k['kpi5_eq_3_8_8_pct']:5.2f} {k['kpi5_reviravolta_4pts_pct']:5.1f} "
            f"{k['inversao_carta_pct']:4.1f} {k['bullseye_pct']:4.1f}",
            flush=True,
        )


def garantir_banco(n_deals=8000, workers=8):
    if BANCO_PATH.exists():
        print(f"A carregar banco existente: {BANCO_PATH}", flush=True)
        return carregar_banco_fase3(BANCO_PATH)
    t0 = time.perf_counter()
    print(f"A gerar banco multi-modo Fase 3 ({n_deals} deals, seed=2060)...", flush=True)
    banco = gerar_banco_fase3(n_deals=n_deals, seed=2060, workers=workers)
    guardar_banco_fase3(banco, BANCO_PATH)
    print(f"Banco guardado em {BANCO_PATH} ({time.perf_counter() - t0:.1f}s)", flush=True)
    return banco


def correr_etapa(nome_etapa, variantes, banco, n_eq, n_skill, seed_sim, saida_json, workers=8):
    t0 = time.perf_counter()
    mod_norm = _ajustar_linear_mu_sigma(banco, 0)
    mod_dm = _ajustar_linear_mu_sigma(banco, 1)
    mod_ta = _ajustar_linear_mu_sigma(banco, 2)
    mods = (mod_norm, mod_dm, mod_ta)
    print(
        f"[{nome_etapa}] Modelos internos calibrados: normal sig={mod_norm[1]}, "
        f"de_mao sig={mod_dm[1]}, troca_antes sig={mod_ta[1]}",
        flush=True,
    )

    tarefas = [(dataclasses.asdict(v), n_eq, n_skill, seed_sim) for v in variantes]
    resultados = []
    with ProcessPoolExecutor(
        max_workers=workers,
        initializer=_init_eval_worker,
        initargs=(str(BANCO_PATH), mods),
    ) as pool:
        for res in pool.map(_worker_avaliar_variante, tarefas):
            resultados.append(res)

    dt = round(time.perf_counter() - t0, 2)
    print(f"\n=== {nome_etapa} ({len(variantes)} variantes, {dt:.1f}s) ===", flush=True)
    imprimir_tabela(resultados)

    pacote = dict(
        experiencia=f"3.2-{nome_etapa}",
        seed_banco=banco["seed"],
        n_deals_banco=banco["n_deals"],
        seed_sim=seed_sim,
        n_partidas_equilibrio=n_eq,
        n_partidas_skill=n_skill,
        duracao_total_s=dt,
        modelos_banco=dict(
            normal=dict(w_mu=mod_norm[0], sigma=mod_norm[1]),
            de_mao=dict(w_mu=mod_dm[0], sigma=mod_dm[1]),
            troca_antes=dict(w_mu=mod_ta[0], sigma=mod_ta[1]),
        ),
        variantes=resultados,
    )
    saida = Path(saida_json)
    saida.parent.mkdir(parents=True, exist_ok=True)
    with open(saida, "x", encoding="utf-8") as fh:
        json.dump(pacote, fh, indent=2, ensure_ascii=False)
    print(f"Resultados guardados em {saida}", flush=True)
    return pacote


def variantes_etapa2():
    """18 combinações sinérgicas baseadas nos vencedores da Etapa 1 (eixos R1-R6 + Modo Rápido)."""
    app_base = dict(bonus_bullseye=1, aposta_max=120, todos_passam="distribuidor_abre", subir_trunfo=True)
    return [
        # Referências
        rg.REGRAS_V1_MAIOR,
        rg.REGRAS_APP_V29,
        # Prolongamento puro com meta 10, 9 e 8
        rg.RegrasJogo(nome="c01_app_prol10", meta=10, desempate="prolongamento", **app_base),
        rg.RegrasJogo(nome="c02_app_prol9", meta=9, desempate="prolongamento", **app_base),
        rg.RegrasJogo(nome="c03_app_prol8", meta=8, desempate="prolongamento", **app_base),
        # Defesa amortecida sem prolongamento (meta 10)
        rg.RegrasJogo(nome="c04_app_metade10", meta=10, desempate="maior", defesa_premio="metade", **app_base),
        rg.RegrasJogo(nome="c05_app_menos1_10", meta=10, desempate="maior", defesa_premio="menos1", **app_base),
        # Sinergias: prolongamento + defesa amortecida (meta 8 e 9)
        rg.RegrasJogo(nome="c06_prol8_metade", meta=8, desempate="prolongamento", defesa_premio="metade", **app_base),
        rg.RegrasJogo(nome="c07_prol8_menos1", meta=8, desempate="prolongamento", defesa_premio="menos1", **app_base),
        rg.RegrasJogo(nome="c08_prol9_metade", meta=9, desempate="prolongamento", defesa_premio="metade", **app_base),
        # Sinergias com Unlucky teto5 (V3a)
        rg.RegrasJogo(nome="c09_prol8_teto5", meta=8, desempate="prolongamento", unlucky_modo="teto5", **app_base),
        rg.RegrasJogo(nome="c10_prol8_met_t5", meta=8, desempate="prolongamento", defesa_premio="metade", unlucky_modo="teto5", **app_base),
        rg.RegrasJogo(nome="c11_prol8_m1_t5", meta=8, desempate="prolongamento", defesa_premio="menos1", unlucky_modo="teto5", **app_base),
        # Sinergias com De Mão +1 (V2c)
        rg.RegrasJogo(nome="c12_prol8_demao", meta=8, desempate="prolongamento", bonus_de_mao=1, **app_base),
        rg.RegrasJogo(nome="c13_prol8_full", meta=8, desempate="prolongamento", defesa_premio="metade", bonus_de_mao=1, unlucky_modo="teto5", **app_base),
        rg.RegrasJogo(nome="c14_maior10_full", meta=10, desempate="maior", defesa_premio="metade", bonus_de_mao=1, unlucky_modo="teto5", **app_base),
        # Modo Rápido melhorado (5 e 6 pts com prolongamento)
        rg.RegrasJogo(nome="c15_rapido5_prol", meta=5, desempate="prolongamento", **app_base),
        rg.RegrasJogo(nome="c16_rapido6_prol", meta=6, desempate="prolongamento", **app_base),
    ]


def variantes_etapa2b():
    """18 candidatos livres de deadlock: morte súbita, mérito defensivo, defesa amortecida e teto5."""
    app_base = dict(bonus_bullseye=1, aposta_max=120, todos_passam="distribuidor_abre", subir_trunfo=True)
    return [
        rg.REGRAS_V1_MAIOR,
        rg.REGRAS_APP_V29,
        # Morte súbita (quebra deadlock dando pontos só ao defensor MVP na ronda de desempate)
        rg.RegrasJogo(nome="ms10_app", meta=10, desempate="morte_subita", **app_base),
        rg.RegrasJogo(nome="ms8_app", meta=8, desempate="morte_subita", **app_base),
        rg.RegrasJogo(nome="ms10_menos1", meta=10, desempate="morte_subita", defesa_premio="menos1", **app_base),
        rg.RegrasJogo(nome="ms10_metade", meta=10, desempate="morte_subita", defesa_premio="metade", **app_base),
        rg.RegrasJogo(nome="ms8_metade", meta=8, desempate="morte_subita", defesa_premio="metade", **app_base),
        rg.RegrasJogo(nome="ms10_teto5", meta=10, desempate="morte_subita", unlucky_modo="teto5", **app_base),
        rg.RegrasJogo(nome="ms10_met_t5", meta=10, desempate="morte_subita", defesa_premio="metade", unlucky_modo="teto5", **app_base),
        rg.RegrasJogo(nome="ms10_demao", meta=10, desempate="morte_subita", bonus_de_mao=1, **app_base),
        rg.RegrasJogo(nome="ms10_full", meta=10, desempate="morte_subita", defesa_premio="metade", bonus_de_mao=1, unlucky_modo="teto5", **app_base),
        # Mérito defensivo (defensor MVP ganha r, parceiro ganha r-1 ou max(1,r-1))
        rg.RegrasJogo(nome="merito0_10", meta=10, desempate="maior", defesa_premio="merito0", **app_base),
        rg.RegrasJogo(nome="merito1_10", meta=10, desempate="maior", defesa_premio="merito1", **app_base),
        rg.RegrasJogo(nome="merito0_ms10", meta=10, desempate="morte_subita", defesa_premio="merito0", **app_base),
        rg.RegrasJogo(nome="merito0_t5_ms10", meta=10, desempate="morte_subita", defesa_premio="merito0", unlucky_modo="teto5", **app_base),
        rg.RegrasJogo(nome="merito1_t5_ms10", meta=10, desempate="morte_subita", defesa_premio="merito1", unlucky_modo="teto5", **app_base),
        # Melhor candidato sem qualquer prolongamento
        rg.RegrasJogo(nome="maior10_full", meta=10, desempate="maior", defesa_premio="metade", bonus_de_mao=1, unlucky_modo="teto5", **app_base),
        # Modo Rápido com morte súbita
        rg.RegrasJogo(nome="rapido5_ms", meta=5, desempate="morte_subita", **app_base),
    ]


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--etapa", choices=("etapa1", "etapa2", "etapa2b"), default="etapa1")
    p.add_argument("--workers", type=int, default=8)
    p.add_argument("--n-deals", type=int, default=8000)
    p.add_argument("--n-eq", type=int, default=5000)
    p.add_argument("--n-skill", type=int, default=1800)
    args = p.parse_args()

    banco = garantir_banco(n_deals=args.n_deals, workers=args.workers)
    if args.etapa == "etapa1":
        correr_etapa(
            "etapa1-alavancas-isoladas",
            variantes_etapa1(),
            banco,
            n_eq=args.n_eq,
            n_skill=args.n_skill,
            seed_sim=2061,
            saida_json=OUT_DIR / "resultados_etapa1.json",
            workers=args.workers,
        )
    elif args.etapa == "etapa2":
        correr_etapa(
            "etapa2-combinacoes-v2",
            variantes_etapa2(),
            banco,
            n_eq=args.n_eq,
            n_skill=args.n_skill,
            seed_sim=2063,
            saida_json=OUT_DIR / "resultados_etapa2.json",
            workers=args.workers,
        )
    elif args.etapa == "etapa2b":
        correr_etapa(
            "etapa2b-sem-deadlock",
            variantes_etapa2b(),
            banco,
            n_eq=args.n_eq,
            n_skill=args.n_skill,
            seed_sim=2064,
            saida_json=OUT_DIR / "resultados_etapa2b.json",
            workers=args.workers,
        )


if __name__ == "__main__":
    main()
