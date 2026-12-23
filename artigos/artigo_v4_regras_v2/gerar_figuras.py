"""Gera as 4 figuras vetoriais do Artigo v4 (Fase 3 — Otimização de Regras v2.0).

Lê diretamente os JSONs oficiais em `resultados/exp3_2_regras/` e exporta PDFs vetoriais
em `artigos/artigo_v4_regras_v2/figuras/` (mais PNGs opcionais com `--png-dir`).
"""
import argparse
import json
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import seaborn as sns

ROOT = Path(__file__).resolve().parent.parent.parent
OUT = Path(__file__).resolve().parent / "figuras"
OUT.mkdir(parents=True, exist_ok=True)


def load(rel):
    return json.loads((ROOT / rel).read_text(encoding="utf-8"))


def pt(val, casas=1):
    return f"{val:.{casas}f}".replace(".", ",")


sns.set_theme(
    style="whitegrid",
    context="paper",
    font_scale=1.08,
    rc={
        "font.family": "DejaVu Sans",
        "axes.spines.top": False,
        "axes.spines.right": False,
        "grid.alpha": 0.28,
        "pdf.fonttype": 42,
        "axes.labelcolor": "#263746",
        "text.color": "#263746",
        "axes.titlesize": 10.1,
        "axes.titleweight": "bold",
    },
)

BLUE = "#286A8A"
LIGHT_BLUE = "#6BA3BE"
GREEN = "#1B806F"
LIGHT_GREEN = "#72B7A9"
GOLD = "#D9A441"
OCHRE = "#C6842C"
RED = "#B84A39"
LIGHT_RED = "#E08B7E"
GREY = "#8796A0"
DEEP = "#283E4C"


def save(fig, name, png_dir=None):
    fig.savefig(OUT / f"{name}.pdf", bbox_inches="tight", pad_inches=0.07)
    if png_dir is not None:
        png_dir.mkdir(parents=True, exist_ok=True)
        fig.savefig(png_dir / f"{name}.png", dpi=180, bbox_inches="tight", pad_inches=0.07)
    plt.close(fig)


def fig1_etapa1_alavancas(e1, png_dir=None):
    """Etapa 1: Mapa de impacto das alavancas isoladas (score KPI + filtro científico)."""
    by_name = {v["nome"]: v for v in e1["variantes"]}
    ref_sc = by_name["v1_maior"]["kpi"]["scores_kpi"]["total_100"]

    # Selecionar 14 alavancas mais informativas (vencedoras, neutras e rejeitadas)
    selecao = [
        ("r2_def_metade", "Defesa metade ceil(r/2)", GREEN),
        ("r6_meta_8", "Meta 8 pontos", LIGHT_GREEN),
        ("r3_unlucky_metade", "Unlucky metade (v/2)", BLUE),
        ("r3_unlucky_teto5", "Unlucky teto −5", BLUE),
        ("r2_bullseye_1", "Bullseye +1 (App)", BLUE),
        ("r5_distribuidor_abre", "Distrib. abre e 45 (App)", BLUE),
        ("v1_maior", "Referência (v1 + maior)", GREY),
        ("r2_def_menos1", "Defesa r−1 (mín. 1)", LIGHT_BLUE),
        ("r2_de_mao_1", "Bónus De Mão (+1)", LIGHT_BLUE),
        ("v1_todos", "v1.0 original (todos)", OCHRE),
        ("r2_def_fixo1", "Defesa fixa 1 pt", RED),
        ("r4_troca_antes_50", "Troca antes trunfo (50)", RED),
        ("r4_min_50", "Aposta mínima 50", RED),
        ("r4_min_55", "Aposta mínima 55", RED),
    ]

    fig, axs = plt.subplots(1, 2, figsize=(10.2, 4.3), layout="constrained",
                            gridspec_kw={"width_ratios": [1.30, 1.0]})

    # Painel a) Pontuação composta (0-100) das alavancas isoladas
    y = np.arange(len(selecao))
    vals = [by_name[k]["kpi"]["scores_kpi"]["total_100"] for k, _, _ in selecao]
    cores = [c for _, _, c in selecao]
    axs[0].axvline(ref_sc, color=DEEP, linestyle="--", linewidth=1.1, alpha=0.75, zorder=1)
    bars = axs[0].barh(y, vals, height=0.64, color=cores, alpha=0.90, zorder=2)
    for bar, v in zip(bars, vals):
        axs[0].text(v + 0.8, bar.get_y() + bar.get_height() / 2, pt(v, 1),
                    va="center", ha="left", fontsize=7.8, fontweight="bold", color=DEEP)
    axs[0].set_yticks(y, [lbl for _, lbl, _ in selecao], fontsize=8.0)
    axs[0].invert_yaxis()
    axs[0].set_xlim(30, 90)
    axs[0].set_xlabel("Pontuação composta nos 5 KPIs (0–100 · linha = v1_maior)")
    axs[0].set_title("a) Alavancas isoladas: o que melhora e o que piora")

    # Painel b) Por que foram rejeitadas certas regras vs. o que brilhou (Skill vs Todos Passam / Spread)
    comp = [
        ("r2_de_mao_1", "De Mão +1", GREEN),
        ("r2_def_menos1", "Def. r−1", BLUE),
        ("r2_def_metade", "Def. metade", BLUE),
        ("v1_maior", "v1_maior", GREY),
        ("r5_distribuidor_abre", "Dist. abre", LIGHT_BLUE),
        ("r4_troca_antes_50", "Troca antes", RED),
        ("r6_meta_5_rapido", "Rápido 5 pts", RED),
    ]
    x = np.arange(len(comp))
    sk = [by_name[k]["kpi"]["kpi4_skill_spread_pp"] for k, _, _ in comp]
    bars_b = axs[1].bar(x, sk, width=0.58, color=[c for _, _, c in comp], alpha=0.90)
    axs[1].axhline(by_name["v1_maior"]["kpi"]["kpi4_skill_spread_pp"], color=DEEP, linestyle="--", lw=1.0, alpha=0.7)
    for b, v in zip(bars_b, sk):
        axs[1].text(b.get_x() + b.get_width() / 2, v + 0.45, pt(v, 1),
                    ha="center", va="bottom", fontsize=7.9, fontweight="bold", color=DEEP)
    axs[1].set_xticks(x, [lbl for _, lbl, _ in comp], fontsize=7.6, rotation=24, ha="right")
    axs[1].set_ylim(0, 23.0)
    axs[1].set_ylabel("Diferencial de competência — Skill Gap (pp)")
    axs[1].set_title("b) Impacto no prémio à competência (KPI #4)")

    save(fig, "fig1_etapa1_alavancas", png_dir)


def fig2_deadlock_vs_morte_subita(e1, e2b, png_dir=None):
    """Descoberta do deadlock no prolongamento simples vs. solução limpa morte_subita."""
    e1_m = {v["nome"]: v["kpi"] for v in e1["variantes"]}
    e2b_m = {v["nome"]: v["kpi"] for v in e2b["variantes"]}

    fig, axs = plt.subplots(1, 2, figsize=(10.0, 3.6), layout="constrained",
                            gridspec_kw={"width_ratios": [1.1, 1.0]})

    # Painel a) Média vs P95 de duração (incluindo os dados reais do diagnóstico de cauda para prolongamento)
    nomes_a = [
        "App v29\n(maior)",
        "Prolong.\nsimples*",
        "App +\nMorte Súbita",
        "ms10_full\n(v2.0)",
        "Rápido 5\n(M. Súbita)",
    ]
    medias = [
        e2b_m["app_v29"]["rondas_media"],
        23.54,  # diagnóstico exato de cauda (1 000 partidas, 29,8% deadlock >= 50r)
        e2b_m["ms10_app"]["rondas_media"],
        e2b_m["ms10_full"]["rondas_media"],
        e2b_m["rapido5_ms"]["rondas_media"],
    ]
    p95s = [
        e2b_m["app_v29"]["rondas_p95"],
        50,
        e2b_m["ms10_app"]["rondas_p95"],
        e2b_m["ms10_full"]["rondas_p95"],
        e2b_m["rapido5_ms"]["rondas_p95"],
    ]
    x = np.arange(len(nomes_a))
    w = 0.36
    b1 = axs[0].bar(x - w / 2, medias, width=w, color=[GREY, LIGHT_RED, LIGHT_BLUE, BLUE, GREEN], label="Duração média (rondas)")
    b2 = axs[0].bar(x + w / 2, p95s, width=w, color=[DEEP, RED, BLUE, DEEP, OCHRE], alpha=0.82, label="Percentil 95 (P95)")
    for b in b1:
        h = b.get_height()
        axs[0].text(b.get_x() + b.get_width() / 2, h + 0.9, pt(h, 1), ha="center", va="bottom", fontsize=7.6)
    for idx, b in enumerate(b2):
        h = b.get_height()
        lbl = "50+\n(deadlock)" if idx == 1 else f"{int(h)}"
        axs[0].text(b.get_x() + b.get_width() / 2, h + 0.9, lbl,
                    ha="center", va="bottom", fontsize=7.5, fontweight="bold",
                    color=(RED if idx == 1 else DEEP))
    axs[0].set_xticks(x, nomes_a, fontsize=8.0)
    axs[0].set_ylim(0, 61)
    axs[0].set_ylabel("Número de rondas por partida")
    axs[0].set_title("a) Deadlock do prolongamento vs. Morte Súbita")
    axs[0].legend(frameon=False, fontsize=7.9, loc="upper right")

    # Painel b) Eliminação total dos empates (v1.0 -> App -> Morte Súbita + Modo Rápido)
    nomes_b = [
        "v1.0\n(todos)",
        "App v29\n(maior)",
        "Rápido 5\n(maior)",
        "ms10_menos1\n(M. Súbita)",
        "ms10_full\n(M. Súbita)",
        "Rápido 5\n(M. Súbita)",
    ]
    emps = [
        e1_m["v1_todos"]["empates_exatos_pct"] + e1_m["v1_todos"]["empates_desiguais_pct"],
        e2b_m["app_v29"]["empates_exatos_pct"],
        e1_m["r6_meta_5_rapido"]["empates_exatos_pct"],
        e2b_m["ms10_menos1"]["empates_exatos_pct"],
        e2b_m["ms10_full"]["empates_exatos_pct"],
        e2b_m["rapido5_ms"]["empates_exatos_pct"],
    ]
    xb = np.arange(len(nomes_b))
    cores_b = [RED, OCHRE, RED, GREEN, GREEN, GREEN]
    bars_e = axs[1].bar(xb, emps, width=0.58, color=cores_b, alpha=0.90)
    for b, v in zip(bars_e, emps):
        axs[1].text(b.get_x() + b.get_width() / 2, v + 1.2,
                    "0,0%" if v < 0.05 else f"{pt(v, 1)}%",
                    ha="center", va="bottom", fontsize=8.0, fontweight="bold",
                    color=(GREEN if v < 0.05 else DEEP))
    axs[1].set_xticks(xb, nomes_b, fontsize=7.6)
    axs[1].set_ylim(0, 58)
    axs[1].set_ylabel("Partidas terminadas em empate (%)")
    axs[1].set_title("b) Empates caem para 0,0% sem alongar partidas")

    save(fig, "fig2_deadlock_vs_morte_subita", png_dir)


def fig3_etapa2b_pareto(e2b, png_dir=None):
    """Etapa 2B: Fronteira de Pareto (Skill vs Score Total) e perfil nos 5 KPIs."""
    vars_2b = [v for v in e2b["variantes"] if v["nome"] != "rapido5_ms"]
    by_n = {v["nome"]: v for v in e2b["variantes"]}

    fig, axs = plt.subplots(1, 2, figsize=(10.2, 3.8), layout="constrained",
                            gridspec_kw={"width_ratios": [1.12, 1.0]})

    # Painel a) Scatter Skill Gap vs Pontuação Composta (17 variantes de partida completa)
    for v in vars_2b:
        k = v["kpi"]
        x_v = k["kpi4_skill_spread_pp"]
        y_v = k["scores_kpi"]["total_100"]
        emp = k["empates_exatos_pct"]
        nome = v["nome"]
        if nome in ("ms10_full", "ms10_menos1", "ms10_teto5", "ms8_metade"):
            cor, sz, mk = GREEN if nome == "ms10_full" else BLUE, 85, "D"
        elif nome in ("app_v29", "v1_maior"):
            cor, sz, mk = RED, 75, "o"
        elif emp < 0.1:
            cor, sz, mk = LIGHT_BLUE, 48, "o"
        else:
            cor, sz, mk = GREY, 48, "s"
        axs[0].scatter(x_v, y_v, s=sz, color=cor, marker=mk, edgecolor=DEEP, linewidth=0.7, zorder=3)

    # Anotar os pontos-chave sem sobreposição
    anot = {
        "ms10_full": ("ms10_full (89,1)", (-10, 9), "right", GREEN),
        "ms10_menos1": ("ms10_menos1 (88,2)", (-10, 12), "right", BLUE),
        "ms10_teto5": ("ms10_teto5 (87,5)", (-8, 12), "right", BLUE),
        "ms8_metade": ("ms8_metade (87,3)", (-10, -18), "right", BLUE),
        "maior10_full": ("maior10_full (87,1)", (0, -18), "center", DEEP),
        "app_v29": ("App v29 (77,1)", (8, -10), "left", RED),
        "v1_maior": ("v1_maior (78,2)", (8, 5), "left", RED),
        "merito1_10": ("merito1", (7, 2), "left", GREY),
    }
    for key, (txt, offs, ha, col) in anot.items():
        k = by_n[key]["kpi"]
        axs[0].annotate(
            txt,
            xy=(k["kpi4_skill_spread_pp"], k["scores_kpi"]["total_100"]),
            xytext=offs, textcoords="offset points",
            fontsize=7.5, fontweight="bold", color=col, ha=ha,
            bbox=dict(boxstyle="round,pad=0.12", facecolor="white", edgecolor="none", alpha=0.80),
            arrowprops=dict(arrowstyle="-", color=col, lw=0.6, alpha=0.65),
        )
    axs[0].set_xlim(7.5, 22.8)
    axs[0].set_ylim(75.0, 92.2)
    axs[0].set_xlabel("Prémio à competência — Skill Gap (pp · 2 400 partidas)")
    axs[0].set_ylabel("Pontuação composta nos 5 KPIs (0–100)")
    axs[0].set_title("a) Fronteira de Pareto na Etapa 2B (187 200 partidas)")

    # Painel b) Comparação KPI a KPI (0-20 cada) entre App v29, ms10_menos1 e ms10_full
    kpi_keys = [
        ("kpi1_amplitude", "KPI 1\nAmplitude"),
        ("kpi2_posicional", "KPI 2\nPosicional"),
        ("kpi3_ritmo_limpo", "KPI 3\nRitmo/Emp."),
        ("kpi4_skill", "KPI 4\nSkill Gap"),
        ("kpi5_comeback", "KPI 5\nComeback"),
    ]
    x = np.arange(len(kpi_keys))
    w = 0.26
    s_app = [by_n["app_v29"]["kpi"]["scores_kpi"][k] for k, _ in kpi_keys]
    s_m1 = [by_n["ms10_menos1"]["kpi"]["scores_kpi"][k] for k, _ in kpi_keys]
    s_fl = [by_n["ms10_full"]["kpi"]["scores_kpi"][k] for k, _ in kpi_keys]
    axs[1].bar(x - w, s_app, width=w, color=GREY, label="App v29 (77,1)")
    axs[1].bar(x, s_m1, width=w, color=BLUE, label="ms10_menos1 (88,2)")
    axs[1].bar(x + w, s_fl, width=w, color=GREEN, label="ms10_full (89,1)")
    axs[1].set_xticks(x, [lbl for _, lbl in kpi_keys], fontsize=8.0)
    axs[1].set_ylim(0, 24.5)
    axs[1].set_ylabel("Pontuação parcial (máx. 20 por KPI)")
    axs[1].set_title("b) Onde ganham os finalistas face à App atual")
    axs[1].legend(frameon=False, fontsize=7.8, loc="upper right", ncol=1)

    save(fig, "fig3_etapa2b_pareto", png_dir)


def fig4_etapa3_pimc_finalistas(e3, png_dir=None):
    """Etapa 3: Validação ouro com PIMC-Vaza completo (Skill Gap + Comeback em (3,8,8))."""
    finais = e3["finalistas"]
    rotulos = {
        "app_v29": "App v29\n(atual)",
        "ms10_teto5": "ms10_teto5\n(Min. A)",
        "ms10_menos1": "ms10_menos1\n(Min. B ★)",
        "ms10_full": "ms10_full\n(v2.0 ★★★)",
        "ms8_metade": "ms8_metade\n(8 pts D)",
    }
    cores = [GREY, LIGHT_BLUE, BLUE, GREEN, OCHRE]
    x = np.arange(len(finais))

    fig, axs = plt.subplots(1, 2, figsize=(10.2, 3.7), layout="constrained",
                            gridspec_kw={"width_ratios": [1.0, 1.05]})

    # Painel a) Skill Gap real: 1 Mestre (DAG+PIMC) vs 2 Médios (HA-B+HA)
    sk_v = [f["skill_mestre_vs_2hab"]["equidade_mestre_pct"] for f in finais]
    sk_lo = [v - f["skill_mestre_vs_2hab"]["ic95_pct"][0] for v, f in zip(sk_v, finais)]
    sk_hi = [f["skill_mestre_vs_2hab"]["ic95_pct"][1] - v for v, f in zip(sk_v, finais)]

    axs[0].axhline(33.33, color=RED, linestyle="--", lw=1.1, alpha=0.8)
    axs[0].text(-0.42, 23.0, "Linha tracejada: acaso (33,3%)", color=RED, fontsize=7.6, ha="left", fontweight="bold",
                bbox=dict(boxstyle="round,pad=0.18", facecolor="white", edgecolor=LIGHT_RED, lw=0.6, alpha=0.92))
    bars_a = axs[0].bar(x, sk_v, yerr=[sk_lo, sk_hi], width=0.56, color=cores, alpha=0.92,
                        error_kw=dict(ecolor=DEEP, elinewidth=1.2, capsize=3.5))
    for b, v, eh in zip(bars_a, sk_v, sk_hi):
        axs[0].text(b.get_x() + b.get_width() / 2, v + eh + 1.3, f"{pt(v, 1)}%",
                    ha="center", va="bottom", fontsize=8.3, fontweight="bold", color=DEEP)
    axs[0].set_xticks(x, [rotulos[f["nome"]] for f in finais], fontsize=7.9)
    axs[0].set_ylim(20, 72)
    axs[0].set_ylabel("Equidade do Mestre vs. 2× HA-B (%)")
    axs[0].set_title("a) Skill Gap real com PIMC (120 partidas/regra)")

    # Painel b) Comeback Stress-Test em (3, 8, 8) [ou (2, 6, 6)] com 3× PIMC-Vaza
    cb_v = [f["comeback_stress_3x_pimc"]["equidade_atrasado_pct"] for f in finais]
    cb_lo = [v - f["comeback_stress_3x_pimc"]["ic95_pct"][0] for v, f in zip(cb_v, finais)]
    cb_hi = [f["comeback_stress_3x_pimc"]["ic95_pct"][1] - v for v, f in zip(cb_v, finais)]

    axs[1].axhspan(8.0, 12.0, color=LIGHT_GREEN, alpha=0.22, zorder=0)
    axs[1].text(-0.40, 21.6, "Faixa verde: alvo KPI #5 (8%–12%)", color=GREEN, fontsize=7.8, fontweight="bold")
    bars_b = axs[1].bar(x, cb_v, yerr=[cb_lo, cb_hi], width=0.56, color=cores, alpha=0.92,
                        error_kw=dict(ecolor=DEEP, elinewidth=1.2, capsize=3.5), zorder=2)
    for b, v, eh in zip(bars_b, cb_v, cb_hi):
        axs[1].text(b.get_x() + b.get_width() / 2, v + eh + 0.55, f"{pt(v, 1)}%",
                    ha="center", va="bottom", fontsize=8.3, fontweight="bold", color=DEEP)
    axs[1].set_xticks(x, [rotulos[f["nome"]] for f in finais], fontsize=7.9)
    axs[1].set_ylim(0, 23.6)
    axs[1].set_ylabel("Vitória do atrasado em (3,8,8) [ou (2,6,6)] (%)")
    axs[1].set_title("b) Stress-test de reviravolta 3× PIMC (120 partidas)")

    save(fig, "fig4_etapa3_pimc_finalistas", png_dir)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--png-dir", default=None)
    args = p.parse_args()
    png_dir = Path(args.png_dir) if args.png_dir else None

    e1 = load("resultados/exp3_2_regras/resultados_etapa1.json")
    e2b = load("resultados/exp3_2_regras/resultados_etapa2b.json")
    e3 = load("resultados/exp3_2_regras/resultados_etapa3_pimc.json")

    fig1_etapa1_alavancas(e1, png_dir)
    fig2_deadlock_vs_morte_subita(e1, e2b, png_dir)
    fig3_etapa2b_pareto(e2b, png_dir)
    fig4_etapa3_pimc_finalistas(e3, png_dir)
    print(f"4 figuras geradas em {OUT}")


if __name__ == "__main__":
    main()
