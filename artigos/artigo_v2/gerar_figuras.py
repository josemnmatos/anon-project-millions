"""Gera as 6 figuras vetoriais do Artigo v2 diretamente a partir dos JSONs oficiais.

Requer apenas matplotlib, seaborn e numpy. Exporta PDFs vetoriais em
`artigos/artigo_v2/figuras/` (e opcionalmente PNGs de inspeção com `--png-dir`).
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


# Estética consistente com o artigo v1 (limpa, sóbria e legível)
sns.set_theme(
    style="whitegrid",
    context="paper",
    font_scale=1.12,
    rc={
        "font.family": "DejaVu Sans",
        "axes.spines.top": False,
        "axes.spines.right": False,
        "grid.alpha": 0.30,
        "pdf.fonttype": 42,
        "axes.labelcolor": "#263746",
        "text.color": "#263746",
        "axes.titlesize": 10.3,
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
    fig.savefig(OUT / f"{name}.pdf", bbox_inches="tight", pad_inches=0.06)
    if png_dir is not None:
        png_dir.mkdir(parents=True, exist_ok=True)
        fig.savefig(png_dir / f"{name}.png", dpi=180, bbox_inches="tight", pad_inches=0.06)
    plt.close(fig)


def fig1_desempate_diagnostico(png_dir=None):
    exp14 = load("resultados/exp1_4_desempate/resultados_desempate.json")
    fase0 = load("resultados/fase0_base_hap/resultados_base_hap.json")

    fig, axs = plt.subplots(1, 2, figsize=(9.8, 3.4), layout="constrained",
                            gridspec_kw={"width_ratios": [1.05, 1.12]})

    # Painel a) Empates em mesas homogéneas (Exp. 1.4)
    mesas = ["3x HA-B", "3x HA-C", "3x curta", "3x HA-P"]
    rotulos = ["Equilibrado\n(3× HA-B)", "Conservador\n(3× HA-C)", "Aleatório\n(3× curta)", "Probabilístico\n(3× HA-P)"]
    hom = exp14["mesas_homogeneas"]
    v_todos = [hom[m]["empate_todos_pct"] for m in mesas]
    v_maior = [hom[m]["empate_maior_pct"] for m in mesas]
    x = np.arange(len(mesas))
    w = 0.36
    b1 = axs[0].bar(x - w / 2, v_todos, width=w, color=GREY, label="Regra antiga (todos)")
    b2 = axs[0].bar(x + w / 2, v_maior, width=w, color=BLUE, label="Nova regra (maior)")
    for bars in (b1, b2):
        for bar in bars:
            h = bar.get_height()
            axs[0].text(bar.get_x() + bar.get_width() / 2, h + 1.0, pt(h, 1) + "%",
                        ha="center", va="bottom", fontsize=7.9)
    axs[0].set(
        xticks=x, xticklabels=rotulos, ylim=(0, 68),
        ylabel="Partidas empatadas (%)",
        title="a) Redução de empates por mesa (Exp. 1.4)",
    )
    axs[0].legend(frameon=False, loc="upper left", fontsize=8.2)

    # Painel b) Distorção de V_modelo vs. realidade em autojogo 3x HA-P (maior, Fase 0)
    anc = fase0["maior"]["marcadores"]["ancoras"]
    chaves = ["8-4-9", "9-4-8", "9-8-8", "3-8-8"]
    etiquetas = ["4–8–9\n(jog. com 8)", "4–8–9\n(líder com 9)", "8–8–9\n(líder com 9)", "3–8–8\n(atrasado 3)"]
    v_mod = [anc[k]["v_modelo_pct"] for k in chaves]
    v_emp = [anc[k]["v_emp_pond_pct"] for k in chaves]
    x2 = np.arange(len(chaves))
    b3 = axs[1].bar(x2 - w / 2, v_mod, width=w, color=OCHRE, label="Previsto pelo modelo v1")
    b4 = axs[1].bar(x2 + w / 2, v_emp, width=w, color=RED, label="Vitória real em 3× HA-P")
    for bars in (b3, b4):
        for bar in bars:
            h = bar.get_height()
            axs[1].text(bar.get_x() + bar.get_width() / 2, h + 1.4, pt(h, 1) + "%",
                        ha="center", va="bottom", fontsize=7.9)
    axs[1].set(
        xticks=x2, xticklabels=etiquetas, ylim=(0, 126),
        ylabel="Equidade de vitória (%)",
        title="b) Erro de previsão em autojogo (Fase 0, maior)",
    )
    axs[1].legend(frameon=False, loc="upper center", ncols=2, fontsize=8.0)
    save(fig, "fig1_desempate_diagnostico", png_dir)


def fig2_dag_evolucao(png_dir=None):
    fase0 = load("resultados/fase0_base_hap/resultados_base_hap.json")
    exp21 = load("resultados/exp2_1_dag/resultados_dag.json")
    exp22 = load("resultados/exp2_2_tv_hap2/resultados_hap2.json")

    fig, axs = plt.subplots(1, 2, figsize=(9.8, 3.4), layout="constrained",
                            gridspec_kw={"width_ratios": [0.92, 1.28]})

    # Painel a) Erro MAE ponderado de V(s) antes e depois do DAG
    regras = ["Regra antiga\n(todos)", "Nova regra\n(maior)"]
    mae_f0 = [
        fase0["todos"]["marcadores"]["mae_v_modelo_vs_emp_total_pp"],
        fase0["maior"]["marcadores"]["mae_v_modelo_vs_emp_total_pp"],
    ]
    mae_dag = [
        exp21["resultados"]["todos"]["autojogo"]["calibracao_dag"]["mae_ponderado_pp"],
        exp21["resultados"]["maior"]["autojogo"]["calibracao_dag"]["mae_ponderado_pp"],
    ]
    x = np.arange(2)
    w = 0.34
    b1 = axs[0].bar(x - w / 2, mae_f0, width=w, color=OCHRE, label="HA-P (v1, contra B+C)")
    b2 = axs[0].bar(x + w / 2, mae_dag, width=w, color=GREEN, label="HA-DAG (equilíbrio DAG)")
    for bars in (b1, b2):
        for bar in bars:
            h = bar.get_height()
            axs[0].text(bar.get_x() + bar.get_width() / 2, h + 0.35, pt(h, 2) + " pp",
                        ha="center", va="bottom", fontsize=8.2, fontweight="bold" if h < 1.5 else "normal")
    axs[0].annotate("−94,8%", xy=(0 + w / 2, mae_dag[0] + 1.4), xytext=(0.18, 9.5),
                    ha="center", fontsize=8.2, color=GREEN, fontweight="bold",
                    arrowprops=dict(arrowstyle="->", color=GREEN, lw=1.0))
    axs[0].annotate("−88,5%", xy=(1 + w / 2, mae_dag[1] + 1.4), xytext=(1.18, 5.2),
                    ha="center", fontsize=8.2, color=GREEN, fontweight="bold",
                    arrowprops=dict(arrowstyle="->", color=GREEN, lw=1.0))
    axs[0].set(
        xticks=x, xticklabels=regras, ylim=(0, 19.2),
        ylabel="Erro médio no marcador (pp)",
        title="a) Precisão do valor do marcador V(s)",
    )
    axs[0].legend(frameon=False, loc="upper right", fontsize=8.0)

    # Painel b) Evolução das faixas de contrato sob `maior` (Fase 0 -> HA-DAG -> HA-P2-DAG)
    c_f0 = fase0["maior"]["contratos"]["por_escalao"]
    f0_vals = [
        c_f0["1"]["pct_rondas"] + c_f0["2"]["pct_rondas"],
        c_f0["3"]["pct_rondas"] + c_f0["4"]["pct_rondas"],
        c_f0["5"]["pct_rondas"] + c_f0["6"]["pct_rondas"] + c_f0["7"]["pct_rondas"],
        c_f0["8"]["pct_rondas"],
    ]
    c_21 = exp21["resultados"]["maior"]["autojogo"]["escaloes"]
    e21_vals = [
        c_21["1"]["pct"] + c_21["2"]["pct"],
        c_21["3"]["pct"] + c_21["4"]["pct"],
        c_21["5"]["pct"] + c_21["6"]["pct"] + c_21["7"]["pct"],
        c_21["8"]["pct"],
    ]
    c_22 = exp22["resultados"]["maior"]["autojogo"]["escaloes"]
    e22_vals = [
        c_22["1"]["pct"] + c_22["2"]["pct"],
        c_22["3"]["pct"] + c_22["4"]["pct"],
        c_22["5"]["pct"] + c_22["6"]["pct"] + c_22["7"]["pct"],
        c_22["8"]["pct"],
    ]
    faixas = ["45–64\n(alvo 70–80%)", "65–84\n(alvo 15–25%)", "85–114\n(apostas altas)", "115\n(guerra suicida)"]
    xf = np.arange(4)
    wf = 0.26
    axs[1].bar(xf - wf, f0_vals, width=wf, color=GREY, label="3× HA-P (Fase 0)")
    axs[1].bar(xf, e21_vals, width=wf, color=BLUE, label="3× HA-DAG (Exp. 2.1)")
    axs[1].bar(xf + wf, e22_vals, width=wf, color=GREEN, label="3× HA-P2-DAG (Exp. 2.2)")

    axs[1].axvspan(-0.43, 0.43, ymin=70 / 98, ymax=80 / 98, color=GREEN, alpha=0.11, zorder=0)
    axs[1].axvspan(0.57, 1.43, ymin=15 / 98, ymax=25 / 98, color=GREEN, alpha=0.11, zorder=0)

    for idx_f, (v0, v2) in enumerate(zip(f0_vals, e22_vals)):
        if idx_f < 2:
            axs[1].text(xf[idx_f] + wf, v2 + 1.5, pt(v2, 1) + "%", ha="center",
                        fontsize=7.8, color=GREEN, fontweight="bold")
        elif idx_f == 3:
            axs[1].text(xf[idx_f] - wf, v0 + 1.5, pt(v0, 2) + "%", ha="center",
                        fontsize=7.4, color=RED)
            axs[1].text(xf[idx_f] + wf, v2 + 1.5, pt(v2, 2) + "%", ha="center",
                        fontsize=7.6, color=GREEN, fontweight="bold")
    axs[1].set(
        xticks=xf, xticklabels=faixas, ylim=(0, 98),
        ylabel="Percentagem de rondas (%)",
        title="b) Distribuição das apostas em autojogo (maior)",
    )
    axs[1].legend(frameon=False, loc="upper right", fontsize=8.0)
    save(fig, "fig2_dag_evolucao", png_dir)


def fig3_coeficientes_tv(png_dir=None):
    mod = load("modelos/modelo_tv_hap2.json")
    coefs = mod["coeficientes_interpretaveis"]

    ordem = [
        ("k_desc_norm", "Trocar 3 cartas no monte (vs. 0)"),
        ("pts_tr_norm", "Pontos em trunfo (+25 pts)"),
        ("pts_mao_norm", "Pontos totais na mão (+15 pts)"),
        ("n_pass_ini_norm", "2 rivais passaram à abertura"),
        ("pos_norm", "Posição a falar (3.º vs. 1.º)"),
        ("disputada", "Leilão já disputado por rival"),
        ("max_ap_rival_norm", "Aposta rival elevada (+30 pts)"),
        ("k_tr_norm", "Mais trunfos baixos (+2, mesma nota)"),
        ("n_falhas_norm", "Naipes falhados (+2, mesma nota)"),
        ("n_ases_lat_norm", "Ases fora de trunfo (+3, mesma nota)"),
    ]
    labels = [lbl for _, lbl in ordem]
    dmu = [coefs[k]["delta_mu_pts"] for k, _ in ordem]
    dsig_pct = [(coefs[k]["mult_sigma"] - 1.0) * 100.0 for k, _ in ordem]
    y = np.arange(len(ordem))

    fig, axs = plt.subplots(1, 2, figsize=(9.8, 3.8), layout="constrained", sharey=True)
    fig.get_layout_engine().set(wspace=0.06)

    cols_mu = [GREEN if v >= 0 else OCHRE for v in dmu]
    axs[0].barh(y, dmu, color=cols_mu, height=0.66)
    axs[0].axvline(0, color=DEEP, lw=1.0)
    for i, v in enumerate(dmu):
        off = 0.28 if v >= 0 else -0.28
        ha = "left" if v >= 0 else "right"
        sinal = "+" if v > 0 else ""
        axs[0].text(v + off, i, f"{sinal}{pt(v, 1)}", va="center", ha=ha, fontsize=8.0)
    axs[0].set(
        yticks=y, yticklabels=labels, xlim=(-9.8, 9.0),
        xlabel="Ajuste nos pontos médios de vaza (pontos)",
        title="a) Efeito nos pontos esperados (Δμ)",
    )
    axs[0].invert_yaxis()

    cols_sig = [RED if v > 4 else (BLUE if v < -4 else GREY) for v in dsig_pct]
    axs[1].barh(y, dsig_pct, color=cols_sig, height=0.66)
    axs[1].axvline(0, color=DEEP, lw=1.0)
    for i, v in enumerate(dsig_pct):
        off = 1.4 if v >= 0 else -1.4
        ha = "left" if v >= 0 else "right"
        sinal = "+" if v > 0 else ""
        axs[1].text(v + off, i, f"{sinal}{pt(v, 1)}%", va="center", ha=ha, fontsize=8.0)
    axs[1].set(
        xlim=(-43, 52),
        xlabel="Variação na dispersão dos pontos (Δσ, %)",
        title="b) Efeito na incerteza da mão (Δσ)",
    )
    save(fig, "fig3_coeficientes_tv", png_dir)


def fig4_duelos_e_mistas(png_dir=None):
    exp22 = load("resultados/exp2_2_tv_hap2/resultados_hap2.json")

    fig, axs = plt.subplots(1, 2, figsize=(9.8, 3.8), layout="constrained",
                            gridspec_kw={"width_ratios": [1.10, 1.04]})
    fig.get_layout_engine().set(wspace=0.07)

    duelos_ordem = [
        ("HA-P2-DAG_vs_2xHAP05", "1× HA-P2-DAG vs. 2× HA-P(0,5)"),
        ("HA-P2-DAG_vs_2xHA-DAG", "1× HA-P2-DAG vs. 2× HA-DAG"),
        ("HA-P2_vs_2xHAP05", "1× HA-P2 vs. 2× HA-P(0,5)"),
        ("HAP05_vs_2xHA-P2", "1× HA-P(0,5) vs. 2× HA-P2"),
        ("HA-DAG_vs_2xHA-P2-DAG", "1× HA-DAG vs. 2× HA-P2-DAG"),
        ("HAP05_vs_2xHA-P2-DAG", "1× HA-P(0,5) vs. 2× HA-P2-DAG"),
    ]
    y = np.arange(len(duelos_ordem))
    dm = exp22["resultados"]["maior"]["duelos"]
    dt = exp22["resultados"]["todos"]["duelos"]

    for i, (k, _) in enumerate(duelos_ordem):
        vm, (lm, um) = dm[k]["equidade_pct"], dm[k]["equidade_ic95"]
        vt, (lt, ut) = dt[k]["equidade_pct"], dt[k]["equidade_ic95"]
        axs[0].errorbar(vm, i - 0.14, xerr=[[vm - lm], [um - vm]], fmt="o", color=BLUE,
                        markersize=5.4, capsize=3, lw=1.4, label="Regra maior" if i == 0 else None)
        axs[0].errorbar(vt, i + 0.14, xerr=[[vt - lt], [ut - vt]], fmt="s", color=GREEN,
                        markersize=4.9, capsize=3, lw=1.4, label="Regra todos" if i == 0 else None)

    axs[0].axvline(33.333, color=DEEP, ls="--", lw=1.1, label="Mesa igual (33,3%)")
    axs[0].axhline(2.5, color=GREY, ls=":", lw=0.9)
    axs[0].text(28.8, 0.35, "1 novo vs. 2 antigos\n(>33,3% = novo vence)",
                fontsize=7.3, color=GREEN, fontweight="bold", va="center")
    axs[0].text(34.05, 3.15, "1 antigo vs. 2 novos\n(<33,3% = novos vencem)",
                fontsize=7.3, color=GREEN, fontweight="bold", va="center")
    axs[0].set(
        yticks=y, yticklabels=[lbl for _, lbl in duelos_ordem],
        xlim=(28.5, 38.2),
        xlabel="Equidade do jogador isolado (%, IC 95%)",
        title="a) Duelos diretos 1 contra 2",
    )
    axs[0].invert_yaxis()
    axs[0].legend(frameon=False, loc="lower right", fontsize=7.8)

    perfis = ["HA-B", "HA-C", "HA-DAG", "HA-P2-DAG", "HA-P(0.5)", "HA-P2"]
    rotulos = ["HA-B", "HA-C", "HA-DAG", "HA-P2\nDAG", "HA-P\n(0,5)", "HA-P2"]
    mm = exp22["resultados"]["maior"]["mista"]
    mt = exp22["resultados"]["todos"]["mista"]
    ym = [mm[p]["equidade_pct"] for p in perfis]
    yt = [mt[p]["equidade_pct"] for p in perfis]
    xp = np.arange(len(perfis))
    wp = 0.37
    bm = axs[1].bar(xp - wp / 2, ym, width=wp, color=BLUE, label="Regra maior")
    bt = axs[1].bar(xp + wp / 2, yt, width=wp, color=GREEN, label="Regra todos")
    axs[1].axhline(33.333, color=DEEP, ls="--", lw=1.0)
    for bar in list(bm) + list(bt):
        h = bar.get_height()
        axs[1].text(bar.get_x() + bar.get_width() / 2, h + 0.35, pt(h, 1),
                    ha="center", va="bottom", fontsize=6.7)
    axs[1].set(
        xticks=xp, xticklabels=rotulos, ylim=(30, 44.8),
        ylabel="Equidade de vitória (%)",
        title="b) Contra bots fixos HA-B + HA-C",
    )
    axs[1].legend(frameon=False, loc="upper left", fontsize=8.0)
    save(fig, "fig4_duelos_e_mistas", png_dir)


def fig5_anatomia_partidas_contratos(png_dir=None):
    anat = load("resultados/exp2_3_anatomia/resultados_anatomia.json")
    am = anat["autojogo_equilibrio"]["maior"]
    at = anat["autojogo_equilibrio"]["todos"]

    fig, axs = plt.subplots(1, 2, figsize=(9.8, 3.8), layout="constrained",
                            gridspec_kw={"width_ratios": [0.95, 1.25]})
    fig.get_layout_engine().set(wspace=0.06)

    # Painel a) Distribuição da duração da partida em rondas (maior vs. todos)
    rondas_x = list(range(3, 15))
    dm_dist = am["duracao_partida"]["distribuicao_pct"]
    dt_dist = at["duracao_partida"]["distribuicao_pct"]
    ym = [dm_dist.get(str(r), 0.0) if r < 14 else sum(v for k, v in dm_dist.items() if int(k) >= 14) for r in rondas_x]
    yt = [dt_dist.get(str(r), 0.0) if r < 14 else sum(v for k, v in dt_dist.items() if int(k) >= 14) for r in rondas_x]
    xr = np.arange(len(rondas_x))
    w = 0.38
    axs[0].bar(xr - w / 2, yt, width=w, color=GREY,
               label=f"Regra todos (média {pt(at['duracao_partida']['media'], 1)} rondas)")
    axs[0].bar(xr + w / 2, ym, width=w, color=BLUE,
               label=f"Regra maior (média {pt(am['duracao_partida']['media'], 1)} rondas)")
    axs[0].axvline(am["duracao_partida"]["media"] - 3 + w / 2, ymax=0.78, color=BLUE, ls="--", lw=1.1)
    axs[0].axvline(at["duracao_partida"]["media"] - 3 - w / 2, ymax=0.78, color=DEEP, ls=":", lw=1.1)
    rot_r = [str(r) if r < 14 else "14+" for r in rondas_x]
    axs[0].set(
        xticks=xr, xticklabels=rot_r, ylim=(0, 29.0),
        xlabel="Número de rondas até alguém atingir ≥ 10 pontos",
        ylabel="Percentagem de partidas (%)",
        title="a) Duração real das partidas em equilíbrio",
    )
    axs[0].legend(frameon=False, loc="upper right", fontsize=7.8)

    # Painel b) Os 6 destinos reais de um contrato por faixa de aposta (maior, 44 244 rondas)
    faixas_chaves = [
        ("1_45_54", "45–54 (1 pt)"),
        ("2_55_64", "55–64 (2 pts)"),
        ("3_65_74", "65–74 (3 pts)"),
        ("4_75_84", "75–84 (4 pts)"),
        ("5p_85_115", "85–115 (5–8 pts)"),
    ]
    categorias = [
        ("vitoria_blindada", "Blindada (T ≥ B+11)", GREEN),
        ("sobreviveu_unlucky", "Sobreviveu à Unlucky", LIGHT_GREEN),
        ("bullseye", "Bullseye exato (T = B)", GOLD),
        ("salvo_lucky", "Salvo pela Lucky Card", LIGHT_BLUE),
        ("afundado_unlucky", "Traído pela Unlucky Card", RED),
        ("derrota_clara", "Curto nas vazas (perde)", LIGHT_GREY),
    ]
    pf = am["destinos_contratos"]["por_faixa"]
    yf = np.arange(len(faixas_chaves))
    acum = np.zeros(len(faixas_chaves))
    for chave_cat, rot_cat, cor_cat in categorias:
        vals = np.array([pf[fk][chave_cat] for fk, _ in faixas_chaves])
        axs[1].barh(yf, vals, left=acum, height=0.62, color=cor_cat, label=rot_cat, edgecolor="white", lw=0.4)
        for i_f, v_f in enumerate(vals):
            if v_f >= 6.8:
                cor_txt = "white" if chave_cat in ("vitoria_blindada", "afundado_unlucky") else DEEP
                axs[1].text(acum[i_f] + v_f / 2, i_f, pt(v_f, 0) + "%",
                            ha="center", va="center", fontsize=7.2, color=cor_txt, fontweight="bold")
        acum += vals

    for i_f, (fk, _) in enumerate(faixas_chaves):
        suc = pf[fk]["sucesso_total_pct"]
        axs[1].text(101.5, i_f, f"{pt(suc, 1)}%", va="center", ha="left",
                    fontsize=7.9, color=GREEN, fontweight="bold")
    axs[1].text(101.5, -0.52, "Cumpre:", va="center", ha="left", fontsize=7.4, color=GREEN, fontweight="bold")

    axs[1].set(
        yticks=yf, yticklabels=[lbl for _, lbl in faixas_chaves],
        xlim=(0, 116),
        xlabel="Repartição dos contratos (% das rondas no escalão)",
    )
    axs[1].set_title("b) Destino dos contratos e peso da última carta", pad=9)
    axs[1].invert_yaxis()
    axs[1].legend(frameon=False, loc="lower center", bbox_to_anchor=(0.46, -0.36),
                  ncols=3, fontsize=7.4, columnspacing=0.9, handletextpad=0.4)
    save(fig, "fig5_anatomia_partidas_contratos", png_dir)


def fig6_cartas_e_estilos(png_dir=None):
    anat = load("resultados/exp2_3_anatomia/resultados_anatomia.json")
    ac = anat["autojogo_equilibrio"]["maior"]["anatomia_cartas"]
    est_bc = anat["comparacao_estilos_maior"]["contra_HA_B_e_HA_C"]
    est_ft = anat["comparacao_estilos_maior"]["contra_2x_HA_P2_DAG"]

    fig, axs = plt.subplots(1, 2, figsize=(9.8, 3.8), layout="constrained",
                            gridspec_kw={"width_ratios": [1.0, 1.12]})
    fig.get_layout_engine().set(wspace=0.07)

    # Painel a) O que faz uma mão render pontos nas vazas (T) e cumprir
    cmd = ac["por_comando_trunfo"]
    ases = ac["por_ases_laterais"]
    linhas = [
        ("Trunfo com Ás + 7", cmd["A_e_7"]["t_medio"], cmd["A_e_7"]["sucesso_pct"], GREEN),
        ("Trunfo só com Ás", cmd["so_A"]["t_medio"], cmd["so_A"]["sucesso_pct"], LIGHT_GREEN),
        ("Trunfo só com 7", cmd["so_7"]["t_medio"], cmd["so_7"]["sucesso_pct"], LIGHT_GREEN),
        ("Trunfo sem Ás nem 7", cmd["sem_A_nem_7"]["t_medio"], cmd["sem_A_nem_7"]["sucesso_pct"], OCHRE),
        ("3 ases fora de trunfo", ases["3"]["t_medio"], ases["3"]["sucesso_pct"], BLUE),
        ("2 ases fora de trunfo", ases["2"]["t_medio"], ases["2"]["sucesso_pct"], LIGHT_BLUE),
        ("1 ás fora de trunfo", ases["1"]["t_medio"], ases["1"]["sucesso_pct"], LIGHT_BLUE),
        ("0 ases fora de trunfo", ases["0"]["t_medio"], ases["0"]["sucesso_pct"], RED),
    ]
    yl = np.arange(len(linhas))
    t_vals = [x[1] for x in linhas]
    cores_a = [x[3] for x in linhas]
    axs[0].barh(yl, t_vals, height=0.64, color=cores_a)
    axs[0].axhline(3.5, color=GREY, ls=":", lw=1.0)
    for i, (_, tm, sp, _) in enumerate(linhas):
        axs[0].text(tm + 0.8, i, f"{pt(tm, 1)} pts ({pt(sp, 0)}% cumpre)",
                    va="center", ha="left", fontsize=7.6)
    axs[0].set(
        yticks=yl, yticklabels=[x[0] for x in linhas],
        xlim=(0, 102),
        xlabel="Pontos médios ganhos nas 10 vazas (T)",
        title="a) Rendimento real das cartas do apostador",
    )
    axs[0].invert_yaxis()

    # Painel b) O que funciona e o que falha nos estilos de jogo (barras horizontais limpas)
    perfis = [
        ("HA-P2", "Explorador (HA-P2)"),
        ("HA-P2-DAG", "Equilíbrio (HA-P2-DAG)"),
        ("HA-C", "Conservador (HA-C)"),
        ("HA-B", "Equilibrado (HA-B)"),
        ("HA-D", "Recuado (HA-D)"),
        ("HA-A", "Agressivo (HA-A)"),
    ]
    ye = np.arange(len(perfis))
    he = 0.36
    v_bc = [est_bc[k]["equidade_pct"] for k, _ in perfis]
    v_ft = [est_ft[k]["equidade_pct"] for k, _ in perfis]
    b_bc = axs[1].barh(ye - he / 2, v_bc, height=he, color=LIGHT_BLUE, label="Contra bots fixos (HA-B + HA-C)")
    b_ft = axs[1].barh(ye + he / 2, v_ft, height=he, color=DEEP, label="Contra 2 fortes (2× HA-P2-DAG)")
    axs[1].axvline(33.333, color=GREEN, ls="--", lw=1.1, label="Mesa equilibrada (33,3%)")

    for bar in list(b_bc) + list(b_ft):
        w_b = bar.get_width()
        axs[1].text(
            w_b + 0.45, bar.get_y() + bar.get_height() / 2, pt(w_b, 1) + "%",
            ha="left", va="center", fontsize=7.4,
            bbox=dict(boxstyle="square,pad=0.06", fc="white", ec="none", alpha=0.88),
        )

    axs[1].set(
        yticks=ye, yticklabels=[lbl for _, lbl in perfis],
        xlim=(15, 48.5),
        xlabel="Equidade de vitória na partida (%)",
        title="b) Que estilos vencem (e quais colapsam)?",
    )
    axs[1].invert_yaxis()
    axs[1].legend(frameon=False, loc="lower center", bbox_to_anchor=(0.48, -0.34),
                  ncols=2, fontsize=7.4, columnspacing=1.0)
    save(fig, "fig6_cartas_e_estilos", png_dir)


def main():
    parser = argparse.ArgumentParser(description="Gera as 6 figuras vetoriais do Artigo v2.")
    parser.add_argument("--png-dir", type=Path, default=None,
                        help="Pasta opcional para cópias PNG de inspeção visual.")
    args = parser.parse_args()
    fig1_desempate_diagnostico(args.png_dir)
    fig2_dag_evolucao(args.png_dir)
    fig3_coeficientes_tv(args.png_dir)
    fig4_duelos_e_mistas(args.png_dir)
    fig5_anatomia_partidas_contratos(args.png_dir)
    fig6_cartas_e_estilos(args.png_dir)
    print("Figuras v2 criadas:", ", ".join(sorted(p.name for p in OUT.glob("*.pdf"))))


if __name__ == "__main__":
    main()
