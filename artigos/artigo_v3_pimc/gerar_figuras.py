"""Gera as 4 figuras vetoriais do Artigo v3 (Fase 2 — PIMC) diretamente dos JSONs oficiais.

Requer matplotlib, seaborn e numpy. Exporta PDFs vetoriais em
`artigos/artigo_v3_pimc/figuras/` (e PNGs de inspeção com `--png-dir`).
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


# Mesma identidade visual limpa e sóbria dos artigos v1 e v2
sns.set_theme(
    style="whitegrid",
    context="paper",
    font_scale=1.10,
    rc={
        "font.family": "DejaVu Sans",
        "axes.spines.top": False,
        "axes.spines.right": False,
        "grid.alpha": 0.28,
        "pdf.fonttype": 42,
        "axes.labelcolor": "#263746",
        "text.color": "#263746",
        "axes.titlesize": 10.2,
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
LIGHT_GREY = "#C5CFD6"
DEEP = "#283E4C"


def save(fig, name, png_dir=None):
    fig.savefig(OUT / f"{name}.pdf", bbox_inches="tight", pad_inches=0.07)
    if png_dir is not None:
        png_dir.mkdir(parents=True, exist_ok=True)
        fig.savefig(png_dir / f"{name}.png", dpi=180, bbox_inches="tight", pad_inches=0.07)
    plt.close(fig)


def fig1_forca_pimc(data, png_dir=None):
    """Bloco A: Equidade em partidas completas (IC 95%) e decomposição ataque vs. defesa."""
    duelos = {d["nome"]: d for d in data["bloco_a_duelos"]}
    ordem = [
        ("1_PIMC_vs_2_HA_todos", "1 PIMC vs 2 HA\n(regra todos)"),
        ("1_PIMC_Vaza_vs_2_HA_maior", "1 PIMC-Vaza vs 2 HA\n(maior · sem troca)"),
        ("1_PIMC_vs_2_HA_maior", "1 PIMC vs 2 HA\n(regra maior)"),
        ("2_PIMC_vs_1_HA_maior", "2 PIMC vs 1 HA\n(maior · eq. por PIMC)"),
    ]

    fig, axs = plt.subplots(1, 2, figsize=(10.0, 3.6), layout="constrained",
                            gridspec_kw={"width_ratios": [1.18, 1.0]})

    # Painel a) Equidade de partida com IC 95%
    y = np.arange(len(ordem))
    vals = [duelos[k]["pimc_equidade_pct"] for k, _ in ordem]
    lo = [duelos[k]["pimc_equidade_pct"] - duelos[k]["pimc_ic95_pct"][0] for k, _ in ordem]
    hi = [duelos[k]["pimc_ic95_pct"][1] - duelos[k]["pimc_equidade_pct"] for k, _ in ordem]
    cores = [GREEN, BLUE, LIGHT_BLUE, OCHRE]

    axs[0].axvline(33.33, color=RED, linestyle="--", linewidth=1.2, alpha=0.85, zorder=1)
    axs[0].text(33.8, -0.46, "Equilíbrio (33,3%)", color=RED, fontsize=8.0, va="bottom", fontweight="bold")
    bars = axs[0].barh(y, vals, xerr=[lo, hi], height=0.55, color=cores, alpha=0.92,
                       error_kw=dict(ecolor=DEEP, elinewidth=1.2, capsize=3.5), zorder=2)
    for idx, (bar, v, err_hi) in enumerate(zip(bars, vals, hi)):
        delta = v - 33.33
        axs[0].text(v + err_hi + 0.9, bar.get_y() + bar.get_height() / 2,
                    f"{pt(v, 1)}% (+{pt(delta, 1)} pp)",
                    va="center", ha="left", fontsize=8.2, fontweight="bold", color=DEEP)
    axs[0].set_yticks(y, [lbl for _, lbl in ordem], fontsize=8.4)
    axs[0].set_ylim(3.55, -0.72)
    axs[0].set_xlim(20, 62)
    axs[0].set_xlabel("Equidade de vitória na partida (% · soma constante)")
    axs[0].set_title("a) Impacto puro do jogo da carta (licitação HA-P2-DAG fixa)")

    # Painel b) Decomposição ataque vs. defesa (1 PIMC-Vaza vs 2 HA em `maior` e `todos`)
    d_m = duelos["1_PIMC_Vaza_vs_2_HA_maior"]["por_perfil"]
    d_t = duelos["1_PIMC_vs_2_HA_todos"]["por_perfil"]
    metricas = [
        "Ataque\n(maior)", "Defesa\n(maior)",
        "Ataque\n(todos)", "Defesa\n(todos)",
    ]
    v_ha = [
        d_m["HA"]["solo_sucesso_pct"], d_m["HA"]["defesa_stop_pct"],
        d_t["HA"]["solo_sucesso_pct"], d_t["HA"]["defesa_stop_pct"],
    ]
    v_pi = [
        d_m["PIMC-Vaza"]["solo_sucesso_pct"], d_m["PIMC-Vaza"]["defesa_stop_pct"],
        d_t["PIMC"]["solo_sucesso_pct"], d_t["PIMC"]["defesa_stop_pct"],
    ]
    x = np.arange(len(metricas))
    w = 0.36
    b1 = axs[1].bar(x - w / 2, v_ha, width=w, color=GREY, label="HA (heurístico)")
    b2 = axs[1].bar(x + w / 2, v_pi, width=w, color=BLUE, label="PIMC (consciente)")
    for b in b1:
        h = b.get_height()
        axs[1].text(b.get_x() + b.get_width() / 2, h + 1.0, pt(h, 1) + "%",
                    ha="center", va="bottom", fontsize=7.6, color=DEEP)
    for b in b2:
        h = b.get_height()
        axs[1].text(b.get_x() + b.get_width() / 2, h + 1.0, pt(h, 1) + "%",
                    ha="center", va="bottom", fontsize=7.6, fontweight="bold", color=BLUE)
    axs[1].set_xticks(x, metricas, fontsize=8.4)
    axs[1].set_ylim(0, 84)
    axs[1].set_ylabel("Taxa de sucesso (%)")
    axs[1].set_title("b) Ganho simultâneo no ataque e na defesa")
    axs[1].legend(frameon=False, fontsize=8.2, loc="upper left")

    save(fig, "fig1_forca_pimc", png_dir)


def fig2_escaloes_e_bullseye(data, png_dir=None):
    """Bloco B: Cumprimento por escalão (45-85) e frequência de Bullseye com bónus +1."""
    est = data["bloco_b_estratificado"]["por_escalao"]
    tiers = ["45", "55", "65", "75", "85"]
    x = np.arange(len(tiers))

    ha_s = [est[t]["ha_3x"]["sucesso_pct"] for t in tiers]
    atk_s = [est[t]["pimc_atk_vs_ha"]["sucesso_pct"] for t in tiers]
    p3_s = [est[t]["pimc_3x"]["sucesso_pct"] for t in tiers]

    fig, axs = plt.subplots(1, 2, figsize=(10.0, 3.6), layout="constrained",
                            gridspec_kw={"width_ratios": [1.15, 1.0]})

    # Painel a) Cumprimento por escalão
    axs[0].plot(x, ha_s, marker="o", linewidth=2.0, color=GREY, linestyle="--", label="3× HA (referência)")
    axs[0].plot(x, p3_s, marker="s", linewidth=2.4, color=BLUE, label="3× PIMC (ataque e defesa fortes)")
    axs[0].plot(x, atk_s, marker="^", linewidth=1.8, color=GREEN, linestyle=":", label="PIMC ataque vs 2× HA")

    # Destacar ganho 3× PIMC vs 3× HA em 55, 65, 75, 85 sem colidir com a curva verde
    label_pos = {
        1: (1.08, 53.0),   # abaixo da curva azul em B=55, livre da curva verde (66%)
        2: (2.0, 49.5),    # acima de B=65
        3: (3.0, 31.0),    # acima de B=75
        4: (4.0, 20.5),    # acima de B=85
    }
    for i in (1, 2, 3, 4):
        t = tiers[i]
        d = est[t]["delta_3xpimc_vs_ha_pp"]
        tx, ty = label_pos[i]
        axs[0].annotate(
            f"+{pt(d, 1)} pp",
            xy=(i, p3_s[i]),
            xytext=(tx, ty),
            ha="center", va="center", fontsize=8.0, fontweight="bold", color=BLUE,
            bbox=dict(boxstyle="round,pad=0.16", facecolor="white", edgecolor="none", alpha=0.85),
            arrowprops=dict(arrowstyle="-", color=BLUE, lw=0.8, alpha=0.65),
        )
    axs[0].set_xticks(x, [f"B = {t}" for t in tiers], fontsize=8.6)
    axs[0].set_ylim(0, 94)
    axs[0].set_ylabel("Taxa de cumprimento do contrato (%)")
    axs[0].set_title("a) Desbloqueio dos escalões 55–85 com jogo forte")
    axs[0].legend(frameon=False, fontsize=8.0, loc="upper right")

    # Painel b) Frequência de Bullseye (T = B) sob 3× HA, 3× PIMC (+0) e 3× PIMC (+1 App)
    b_ha = [est[t]["ha_3x"]["bullseye_pct"] for t in tiers]
    b_p0 = [est[t]["pimc_3x"]["bullseye_pct"] for t in tiers]
    b_p1 = [est[t]["pimc_3x_bullseye_plus1"]["bullseye_pct"] for t in tiers]
    w = 0.26
    axs[1].bar(x - w, b_ha, width=w, color=GREY, label="3× HA (média 1,2%)")
    axs[1].bar(x, b_p0, width=w, color=BLUE, label="3× PIMC +0 (média 1,7%)")
    bars_p1 = axs[1].bar(x + w, b_p1, width=w, color=GOLD, edgecolor=OCHRE, linewidth=0.7,
                         label="3× PIMC +1 App (média 3,1%)")
    for b in bars_p1:
        h = b.get_height()
        axs[1].text(b.get_x() + b.get_width() / 2, h + 0.14, pt(h, 1) + "%",
                    ha="center", va="bottom", fontsize=7.8, fontweight="bold", color=OCHRE)
    axs[1].set_xticks(x, [f"B = {t}" for t in tiers], fontsize=8.6)
    axs[1].set_ylim(0, 6.7)
    axs[1].set_ylabel("Rondas com Bullseye exato (T = B, %)")
    axs[1].set_title("b) Caça deliberada ao Bullseye (+0 vs. bónus +1)")
    axs[1].legend(frameon=False, fontsize=7.9, loc="upper left")

    save(fig, "fig2_escaloes_e_bullseye", png_dir)


def fig3_dilema_489(data, png_dir=None):
    """Bloco C: Inversão espontânea de coligação no marcador (4, 8, 9) sob `maior`."""
    modos = data["bloco_c_dilema_489"]["modos"]
    chaves = ["ha_3x", "b_pimc", "pimc_3x"]
    rotulos = ["3× HA\n(cego ao marcador)", "Só B = PIMC\n(A e C em HA)", "3× PIMC\n(todos conscientes)"]
    x = np.arange(len(chaves))

    fig, axs = plt.subplots(1, 2, figsize=(10.0, 3.6), layout="constrained",
                            gridspec_kw={"width_ratios": [1.08, 1.0]})

    # Painel a) Sobrevivência de A e pontos cedidos por B vs C
    suc = [modos[k]["sucesso_A_pct"] for k in chaves]
    lo = [modos[k]["sucesso_A_pct"] - modos[k]["sucesso_A_ic95_pct"][0] for k in chaves]
    hi = [modos[k]["sucesso_A_ic95_pct"][1] - modos[k]["sucesso_A_pct"] for k in chaves]
    pts_b = [modos[k]["pts_cedidos_por_B"] for k in chaves]
    pts_c = [modos[k]["pts_cedidos_por_C"] for k in chaves]

    bars = axs[0].bar(x, suc, yerr=[lo, hi], width=0.60, color=[GREY, LIGHT_BLUE, BLUE],
                      error_kw=dict(ecolor=DEEP, elinewidth=1.2, capsize=4))
    for i, (b, s_val, e_hi) in enumerate(zip(bars, suc, hi)):
        axs[0].text(b.get_x() + b.get_width() / 2, s_val + e_hi + 2.0,
                    f"{pt(s_val, 1)}%", ha="center", va="bottom", fontsize=9.0, fontweight="bold", color=DEEP)
        axs[0].text(b.get_x() + b.get_width() / 2, s_val * 0.45,
                    f"B cede {pt(pts_b[i], 1)}\nC cede {pt(pts_c[i], 1)}",
                    ha="center", va="center", fontsize=7.5, color="white", fontweight="bold")
    axs[0].set_xticks(x, rotulos, fontsize=8.4)
    axs[0].set_ylim(0, 86)
    axs[0].set_ylabel("A (com 4 pts) cumpre aposta de 55 (%)")
    axs[0].set_title("a) B muda de lado e alimenta A para travar C")

    # Painel b) Equidade de vitória dos dois atrasados (A e B) vs líder C
    va = [modos[k]["equidade_A_pct"] for k in chaves]
    vb = [modos[k]["equidade_B_pct"] for k in chaves]
    vc = [modos[k]["equidade_C_pct"] for k in chaves]
    w = 0.34
    axs[1].bar(x - w / 2, vb, width=w, color=GREEN, label="Equidade de B (com 8 pts)")
    axs[1].bar(x + w / 2, va, width=w, color=GOLD, label="Equidade de A (com 4 pts)")
    for i in range(len(chaves)):
        axs[1].text(x[i] - w / 2, vb[i] + 0.35, pt(vb[i], 2) + "%", ha="center", va="bottom",
                    fontsize=8.0, fontweight="bold", color=GREEN)
        axs[1].text(x[i] + w / 2, va[i] + 0.35, pt(va[i], 2) + "%", ha="center", va="bottom",
                    fontsize=8.0, fontweight="bold", color=OCHRE)
        axs[1].text(x[i], 11.4, f"Líder C: {pt(vc[i], 1)}%", ha="center", va="center",
                    fontsize=7.7, color=RED,
                    bbox=dict(boxstyle="round,pad=0.22", facecolor="#FDF3F1", edgecolor=LIGHT_RED, lw=0.7))
    axs[1].set_xticks(x, rotulos, fontsize=8.4)
    axs[1].set_ylim(0, 15.2)
    axs[1].set_ylabel("Equidade de vitória na partida (%)")
    axs[1].set_title("b) Aliar-se a A mais do que duplica a vitória de B")
    axs[1].legend(frameon=False, fontsize=7.9, loc="upper left", ncol=1)

    save(fig, "fig3_dilema_489", png_dir)


def fig4_recalibracao_tv(data, png_dir=None):
    """Bloco D: Mudança nos coeficientes de P(T,v) sob 3× PIMC e ganho preditivo fora da amostra."""
    bloco_d = data["bloco_d_recalibracao_tv"]
    diffs = bloco_d["diferenca_coeficientes"]
    selecionados = [
        ("k_desc_norm", "Trocar 3 cartas"),
        ("pts_tr_norm", "Honras em trunfo (A/7/K)"),
        ("k_tr_norm", "N.º de trunfos"),
        ("n_ases_lat_norm", "Ases laterais"),
        ("n_pass_ini_norm", "Passes dos rivais"),
        ("max_ap_rival_norm", "Aposta alta rival"),
        ("pts_mao_norm", "Pontos brutos na mão"),
        ("n_falhas_norm", "Falhas laterais (voids)"),
    ]

    fig, axs = plt.subplots(1, 2, figsize=(10.0, 3.7), layout="constrained",
                            gridspec_kw={"width_ratios": [1.35, 0.85]})

    # Painel a) Deslocamento Δμ (3× PIMC − HA)
    y = np.arange(len(selecionados))
    deltas = [diffs[k]["delta_mu"] for k, _ in selecionados]
    cores = [GREEN if d >= 0 else RED for d in deltas]
    axs[0].axvline(0.0, color=DEEP, linewidth=0.9)
    bars = axs[0].barh(y, deltas, height=0.58, color=cores, alpha=0.90)
    for bar, d in zip(bars, deltas):
        if d >= 0:
            axs[0].text(d + 0.16, bar.get_y() + bar.get_height() / 2,
                        f"+{pt(d, 2)} pts", va="center", ha="left", fontsize=8.0, fontweight="bold", color=GREEN)
        else:
            axs[0].text(d - 0.16, bar.get_y() + bar.get_height() / 2,
                        f"{pt(d, 2)} pts", va="center", ha="right", fontsize=8.0, fontweight="bold", color=RED)
    axs[0].set_yticks(y, [lbl for _, lbl in selecionados], fontsize=8.3)
    axs[0].invert_yaxis()
    axs[0].set_xlim(-3.4, 7.1)
    axs[0].set_xlabel("Variação em E[T] sob jogo forte 3× PIMC vs. HA (pontos)")
    axs[0].set_title("a) O que passa a valer mais (ou menos) contra defesa forte")

    # Painel b) Erro fora da amostra em 700 contratos 3× PIMC (seed 2055)
    ev_ha = bloco_d["avaliacao_val_3xpimc"]["modelo_ha"]
    ev_pi = bloco_d["avaliacao_val_3xpimc"]["modelo_pimc"]
    x = np.arange(2)
    w = 0.34
    v_old = [ev_ha["brier"], ev_ha["bce"]]
    v_new = [ev_pi["brier"], ev_pi["bce"]]
    b1 = axs[1].bar(x - w / 2, v_old, width=w, color=GREY, label="Modelo HA (Fase 1)")
    b2 = axs[1].bar(x + w / 2, v_new, width=w, color=BLUE, label="Modelo PIMC (Fase 2)")
    red_pct = [100 * (o - n) / o for o, n in zip(v_old, v_new)]
    for i in range(2):
        axs[1].text(x[i] - w / 2, v_old[i] + 0.012, pt(v_old[i], 4), ha="center", va="bottom", fontsize=7.6)
        axs[1].text(x[i] + w / 2, v_new[i] + 0.012, pt(v_new[i], 4), ha="center", va="bottom",
                    fontsize=7.6, fontweight="bold", color=BLUE)
        axs[1].text(x[i], max(v_old[i], v_new[i]) + 0.065, f"−{pt(red_pct[i], 1)}%",
                    ha="center", va="bottom", fontsize=8.3, fontweight="bold", color=GREEN)
    axs[1].set_xticks(x, ["Erro Brier\n(menor = melhor)", "Log-loss / BCE\n(menor = melhor)"], fontsize=8.3)
    axs[1].set_ylim(0, 0.68)
    axs[1].set_ylabel("Erro preditivo (seed 2055 · n = 700)")
    axs[1].set_title("b) Calibração fora da amostra")
    axs[1].legend(frameon=False, fontsize=7.9, loc="upper left")

    save(fig, "fig4_recalibracao_tv", png_dir)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--png-dir", default=None, help="Opcional: guarda PNGs para inspeção visual")
    args = p.parse_args()
    png_dir = Path(args.png_dir) if args.png_dir else None

    data = load("resultados/exp3_1_pimc/resultados_pimc.json")
    fig1_forca_pimc(data, png_dir)
    fig2_escaloes_e_bullseye(data, png_dir)
    fig3_dilema_489(data, png_dir)
    fig4_recalibracao_tv(data, png_dir)
    print(f"4 figuras geradas em {OUT}")


if __name__ == "__main__":
    main()
