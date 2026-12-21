"""Experiência 2.3: Anatomia completa das partidas simuladas e comparação de estilos (seed 2045).

Extrai estatísticas detalhadas do jogo real em equilíbrio (3x HA-P2-DAG sob `maior` e `todos`)
e compara sete arquétipos de jogador (`curta`, `HA-A`, `HA-D`, `HA-C`, `HA-B`, `HA-P2-DAG`, `HA-P2`)
tanto contra adversários fixos (`HA-B + HA-C`) como contra oposição forte em equilíbrio (`2x HA-P2-DAG`),
usando baralhos emparelhados e semente virgem 2045.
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
from statistics import mean, pstdev

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT / "motor") not in sys.path:
    sys.path.insert(0, str(ROOT / "motor"))

import sueca_ha as s
from licitacao_prob import Modelo
from modelo_tv import AgenteHAP2Base, AgenteHAP2DAG

PERMS = tuple(itertools.permutations(range(3)))
ESTILOS = ("curta", "HA-A", "HA-D", "HA-C", "HA-B", "HA-P2-DAG", "HA-P2")
FAIXAS_ESC = (
    ("1_45_54", (1,)),
    ("2_55_64", (2,)),
    ("3_65_74", (3,)),
    ("4_75_84", (4,)),
    ("5p_85_115", (5, 6, 7, 8)),
)

_POLS = None
_DESEMPATE = None


def _init_worker(dados_base, dados_dag, dados_tv, desempate):
    global _POLS, _DESEMPATE
    _DESEMPATE = desempate
    _POLS = {
        "HA-P2-DAG": AgenteHAP2DAG(dados_tv, dados_dag).decidir,
        "HA-P2": AgenteHAP2Base(dados_tv, dados_base, desempate=desempate, soma_constante=True).decidir,
        "HA-P(0.5)": Modelo(dados_base, desempate=desempate, soma_constante=True).decidir,
    }


def _bootstrap_ic(amostras, n_boot=2000, seed=999):
    rng = random.Random(seed)
    n = len(amostras)
    medias = [sum(amostras[rng.randrange(n)] for _ in range(n)) / n for _ in range(n_boot)]
    medias.sort()
    return round(100.0 * medias[int(0.025 * n_boot)], 2), round(100.0 * medias[int(0.975 * n_boot)], 2)


def _quantil(ordenado, q):
    if not ordenado:
        return 0.0
    idx = min(len(ordenado) - 1, max(0, int(round(q * (len(ordenado) - 1)))))
    return ordenado[idx]


def _classificar_destino(b, t, v_carta, ganhou):
    if t == b:
        return "bullseye"
    if t >= b + 11:
        return "vitoria_blindada"
    if t > b:
        return "sobreviveu_unlucky" if ganhou else "afundado_unlucky"
    return "salvo_lucky" if ganhou else "derrota_clara"


def _novo_bloco_destino():
    return Counter()


def _novo_acc_grupo():
    return {"n": 0, "sum_b": 0.0, "sum_t": 0.0, "sum_t2": 0.0, "sum_vazas": 0.0, "wins": 0,
            "sum_pts_desc": 0.0, "sum_pts_rec": 0.0, "sum_tr_rec": 0.0, "rec_util": 0}


def _add_acc(acc, b, t, vazas_ap, ganhou, pts_desc=0, pts_rec=0, tr_rec=0, util=False):
    acc["n"] += 1
    acc["sum_b"] += b
    acc["sum_t"] += t
    acc["sum_t2"] += t * t
    acc["sum_vazas"] += vazas_ap
    acc["wins"] += int(ganhou)
    acc["sum_pts_desc"] += pts_desc
    acc["sum_pts_rec"] += pts_rec
    acc["sum_tr_rec"] += tr_rec
    acc["rec_util"] += int(util)


def _resumir_acc(acc, total_ref):
    n = acc["n"]
    if n == 0:
        return None
    m_t = acc["sum_t"] / n
    var_t = max(0.0, acc["sum_t2"] / n - m_t * m_t)
    return dict(
        n=n,
        quota_pct=round(100.0 * n / total_ref, 2) if total_ref else 0.0,
        aposta_media=round(acc["sum_b"] / n, 2),
        t_medio=round(m_t, 2),
        t_std=round(math.sqrt(var_t), 2),
        vazas_medias=round(acc["sum_vazas"] / n, 2),
        sucesso_pct=round(100.0 * acc["wins"] / n, 2),
        pts_descartados_medios=round(acc["sum_pts_desc"] / n, 2),
        pts_comprados_medios=round(acc["sum_pts_rec"] / n, 2),
        trunfos_comprados_medios=round(acc["sum_tr_rec"] / n, 2),
        compra_carta_util_pct=round(100.0 * acc["rec_util"] / n, 2),
    )


def _worker_anatomia_autojogo(args):
    seed, inicio, fim = args
    ag = {"A": "HA-P2-DAG", "B": "HA-P2-DAG", "C": "HA-P2-DAG"}

    duracoes = []
    margens_tipo = Counter()
    lider_1_eq, lider_5_eq, lider_8_eq = [], [], []
    reviravolta_2 = reviravolta_4 = vitorias_isoladas = 0

    leilao_tipos = Counter()
    reentradas = n_rondas = soma_lances = 0
    soma_abertura = n_abertura = soma_final_disp = soma_abert_disp = n_disp = 0

    dest_global = _novo_bloco_destino()
    dest_faixa = {nome: _novo_bloco_destino() for nome, _ in FAIXAS_ESC}
    carta_vals = Counter()

    lista_t = []
    hist_vazas = Counter()
    por_tr = {k: _novo_acc_grupo() for k in ("ate_2", "3", "4", "5", "6_mais")}
    por_cmd = {k: _novo_acc_grupo() for k in ("A_e_7", "so_A", "so_7", "sem_A_nem_7")}
    por_ases = {str(k): _novo_acc_grupo() for k in range(4)}
    por_falhas = {k: _novo_acc_grupo() for k in ("0", "1", "2_mais")}
    por_trocas = {str(k): _novo_acc_grupo() for k in range(4)}

    for i in range(inicio, fim):
        vs, rs = s.partida(seed, i, ag, politicas=_POLS, desempate=_DESEMPATE)
        duracoes.append(len(rs))

        pts_fim = sorted(rs[-1]["depois"].values(), reverse=True)
        margem = pts_fim[0] - pts_fim[1]
        if len(vs) > 1:
            if pts_fim[0] == pts_fim[1]:
                margens_tipo["empate_exato"] += 1
            else:
                margens_tipo["empate_desigual"] += 1
        else:
            vitorias_isoladas += 1
            if margem == 1:
                margens_tipo["margem_1"] += 1
            elif margem <= 3:
                margens_tipo["margem_2_3"] += 1
            else:
                margens_tipo["margem_4_mais"] += 1

        # Liderança e reviravoltas ao longo da partida
        p_1 = p_5 = p_8 = None
        max_def = {j: 0 for j in s.JOGADORES}
        for r in rs:
            dep = r["depois"]
            topo_r = max(dep.values())
            for j in s.JOGADORES:
                d_j = topo_r - dep[j]
                if d_j > max_def[j]:
                    max_def[j] = d_j
            if p_1 is None and topo_r >= 1:
                p_1 = [j for j in s.JOGADORES if dep[j] == topo_r]
            if p_5 is None and topo_r >= 5:
                p_5 = [j for j in s.JOGADORES if dep[j] == topo_r]
            if p_8 is None and topo_r >= 8:
                p_8 = [j for j in s.JOGADORES if dep[j] == topo_r]

        eq_jog = {j: (1.0 / len(vs) if j in vs else 0.0) for j in s.JOGADORES}
        if p_1:
            lider_1_eq.append(sum(eq_jog[j] for j in p_1) / len(p_1))
        if p_5:
            lider_5_eq.append(sum(eq_jog[j] for j in p_5) / len(p_5))
        if p_8:
            lider_8_eq.append(sum(eq_jog[j] for j in p_8) / len(p_8))
        if len(vs) == 1:
            v_unico = vs[0]
            if max_def[v_unico] >= 2:
                reviravolta_2 += 1
            if max_def[v_unico] >= 4:
                reviravolta_4 += 1

        # Rondas, leilão, carta do topo e anatomia da mão
        for r in rs:
            n_rondas += 1
            hist = r["leilao"]
            lances_positivos = [(p["jogador"], p["aposta"]) for p in hist if p["aposta"] is not None]
            soma_lances += len(lances_positivos)
            licitadores = {jog for jog, _ in lances_positivos}

            if r["forcada"]:
                leilao_tipos["todos_passam"] += 1
            elif len(licitadores) == 1:
                leilao_tipos["sem_oposicao"] += 1
            elif len(licitadores) == 2:
                leilao_tipos["disputa_2"] += 1
            else:
                leilao_tipos["disputa_3"] += 1

            if lances_positivos:
                ap_ini = lances_positivos[0][1]
                soma_abertura += ap_ini
                n_abertura += 1
                if len(licitadores) >= 2:
                    soma_abert_disp += ap_ini
                    soma_final_disp += r["aposta"]
                    n_disp += 1

            passou_ja = set()
            reentrou = False
            for p in hist:
                if p["aposta"] is None:
                    passou_ja.add(p["jogador"])
                elif p["jogador"] in passou_ja:
                    reentrou = True
            if reentrou:
                reentradas += 1

            b = r["aposta"]
            t = r["total"]
            esc_r = r["premio"]
            carta = r["carta"]
            v_c = 0 if carta is None else s.VALOR[carta[0]]
            if carta is not None:
                if v_c == 0:
                    carta_vals["zero_0"] += 1
                elif v_c <= 4:
                    carta_vals["figura_2_4"] += 1
                else:
                    carta_vals["alta_10_11"] += 1

            dest = _classificar_destino(b, t, v_c, r["ganhou"])
            dest_global[dest] += 1
            for nome_f, escs in FAIXAS_ESC:
                if esc_r in escs:
                    dest_faixa[nome_f][dest] += 1
                    break

            ap_jog = r["apostador"]
            mao_ini = r["maos"][ap_jog]
            tr = r["trunfo"]
            ds = r["descarte"]
            rec = r["recebidas"]
            vazas_ap = sum(1 for vz in r["vazas"] if vz["vencedor"] == ap_jog)
            lista_t.append(t)
            hist_vazas[vazas_ap] += 1

            grupos = {n: [] for n in s.NAIPES}
            for c in mao_ini:
                grupos[c[1]].append(c[0])
            tr_fs = grupos[tr]
            k_tr = len(tr_fs)
            chave_tr = "ate_2" if k_tr <= 2 else ("6_mais" if k_tr >= 6 else str(k_tr))
            tem_a = "A" in tr_fs
            tem_7 = "7" in tr_fs
            chave_cmd = "A_e_7" if (tem_a and tem_7) else ("so_A" if tem_a else ("so_7" if tem_7 else "sem_A_nem_7"))
            n_ases_lat = min(3, sum(1 for n, fs in grupos.items() if n != tr and "A" in fs))
            n_fal = sum(1 for n, fs in grupos.items() if n != tr and not fs)
            chave_fal = "2_mais" if n_fal >= 2 else str(n_fal)

            pts_desc = sum(s.VALOR[c[0]] for c in ds)
            pts_rec = sum(s.VALOR[c[0]] for c in rec)
            tr_rec = sum(1 for c in rec if c[1] == tr)
            util_rec = any(c[1] == tr or c[0] in ("A", "7") for c in rec)

            _add_acc(por_tr[chave_tr], b, t, vazas_ap, r["ganhou"])
            _add_acc(por_cmd[chave_cmd], b, t, vazas_ap, r["ganhou"])
            _add_acc(por_ases[str(n_ases_lat)], b, t, vazas_ap, r["ganhou"])
            _add_acc(por_falhas[chave_fal], b, t, vazas_ap, r["ganhou"])
            _add_acc(por_trocas[str(len(ds))], b, t, vazas_ap, r["ganhou"],
                     pts_desc=pts_desc, pts_rec=pts_rec, tr_rec=tr_rec, util=util_rec)

    return dict(
        duracoes=duracoes,
        margens_tipo=dict(margens_tipo),
        lider_1_eq=lider_1_eq,
        lider_5_eq=lider_5_eq,
        lider_8_eq=lider_8_eq,
        reviravolta_2=reviravolta_2,
        reviravolta_4=reviravolta_4,
        vitorias_isoladas=vitorias_isoladas,
        leilao_tipos=dict(leilao_tipos),
        reentradas=reentradas,
        n_rondas=n_rondas,
        soma_lances=soma_lances,
        soma_abertura=soma_abertura,
        n_abertura=n_abertura,
        soma_abert_disp=soma_abert_disp,
        soma_final_disp=soma_final_disp,
        n_disp=n_disp,
        dest_global=dict(dest_global),
        dest_faixa={k: dict(v) for k, v in dest_faixa.items()},
        carta_vals=dict(carta_vals),
        lista_t=lista_t,
        hist_vazas={str(k): v for k, v in hist_vazas.items()},
        por_tr=por_tr,
        por_cmd=por_cmd,
        por_ases=por_ases,
        por_falhas=por_falhas,
        por_trocas=por_trocas,
    )


def _merge_accs(dest, src):
    for k, v in src.items():
        if k not in dest:
            dest[k] = _novo_acc_grupo()
        for f in dest[k]:
            dest[k][f] += v[f]


def executar_autojogo_anatomia(pool, seed, n_partidas, workers):
    bloco = max(80, n_partidas // (workers * 2))
    tarefas = [(seed, i, min(i + bloco, n_partidas + 1)) for i in range(1, n_partidas + 1, bloco)]

    duracoes, lista_t = [], []
    lider_1, lider_5, lider_8 = [], [], []
    margens_tipo, leilao_tipos, dest_global, carta_vals, hist_vazas = (Counter() for _ in range(5))
    dest_faixa = {nome: Counter() for nome, _ in FAIXAS_ESC}
    rev2 = rev4 = vit_iso = reent = n_rondas = s_lances = s_abert = n_abert = s_ab_d = s_fi_d = n_disp = 0
    por_tr, por_cmd, por_ases, por_falhas, por_trocas = {}, {}, {}, {}, {}

    for res in pool.map(_worker_anatomia_autojogo, tarefas):
        duracoes.extend(res["duracoes"])
        lista_t.extend(res["lista_t"])
        lider_1.extend(res["lider_1_eq"])
        lider_5.extend(res["lider_5_eq"])
        lider_8.extend(res["lider_8_eq"])
        margens_tipo.update(res["margens_tipo"])
        leilao_tipos.update(res["leilao_tipos"])
        dest_global.update(res["dest_global"])
        carta_vals.update(res["carta_vals"])
        hist_vazas.update(res["hist_vazas"])
        for nf in dest_faixa:
            dest_faixa[nf].update(res["dest_faixa"][nf])
        rev2 += res["reviravolta_2"]
        rev4 += res["reviravolta_4"]
        vit_iso += res["vitorias_isoladas"]
        reent += res["reentradas"]
        n_rondas += res["n_rondas"]
        s_lances += res["soma_lances"]
        s_abert += res["soma_abertura"]
        n_abert += res["n_abertura"]
        s_ab_d += res["soma_abert_disp"]
        s_fi_d += res["soma_final_disp"]
        n_disp += res["n_disp"]
        _merge_accs(por_tr, res["por_tr"])
        _merge_accs(por_cmd, res["por_cmd"])
        _merge_accs(por_ases, res["por_ases"])
        _merge_accs(por_falhas, res["por_falhas"])
        _merge_accs(por_trocas, res["por_trocas"])

    n_p = len(duracoes)
    dur_ord = sorted(duracoes)
    t_ord = sorted(lista_t)
    hist_dur = Counter(duracoes)

    def _pct_dest(cnt):
        tot = sum(cnt.values())
        chaves = ("vitoria_blindada", "sobreviveu_unlucky", "bullseye",
                  "salvo_lucky", "afundado_unlucky", "derrota_clara")
        d = {c: round(100.0 * cnt[c] / tot, 2) if tot else 0.0 for c in chaves}
        d["n"] = tot
        d["sucesso_total_pct"] = round(
            100.0 * (cnt["vitoria_blindada"] + cnt["sobreviveu_unlucky"] + cnt["bullseye"] + cnt["salvo_lucky"]) / tot, 2
        ) if tot else 0.0
        d["inversao_pela_carta_pct"] = round(
            100.0 * (cnt["salvo_lucky"] + cnt["afundado_unlucky"]) / tot, 2
        ) if tot else 0.0
        return d

    tot_cartas = sum(carta_vals.values())

    return dict(
        partidas=n_p,
        rondas=n_rondas,
        duracao_partida=dict(
            media=round(mean(duracoes), 2),
            mediana=_quantil(dur_ord, 0.50),
            p5=_quantil(dur_ord, 0.05),
            p25=_quantil(dur_ord, 0.25),
            p75=_quantil(dur_ord, 0.75),
            p95=_quantil(dur_ord, 0.95),
            min=dur_ord[0],
            max=dur_ord[-1],
            distribuicao_pct={str(k): round(100.0 * hist_dur[k] / n_p, 2) for k in sorted(hist_dur)},
        ),
        final_marcador_pct={
            k: round(100.0 * margens_tipo[k] / n_p, 2)
            for k in ("empate_exato", "empate_desigual", "margem_1", "margem_2_3", "margem_4_mais")
        },
        lideranca_e_reviravolta=dict(
            primeiro_a_pontuar_equidade_pct=round(100.0 * mean(lider_1), 2),
            primeiro_aos_5_equidade_pct=round(100.0 * mean(lider_5), 2) if lider_5 else None,
            primeiro_aos_8_equidade_pct=round(100.0 * mean(lider_8), 2) if lider_8 else None,
            partidas_com_reviravolta_2pts_pct=round(100.0 * rev2 / n_p, 2),
            partidas_com_reviravolta_4pts_pct=round(100.0 * rev4 / n_p, 2),
        ),
        dinamica_leilao=dict(
            todos_passam_pct=round(100.0 * leilao_tipos["todos_passam"] / n_rondas, 2),
            sem_oposicao_pct=round(100.0 * leilao_tipos["sem_oposicao"] / n_rondas, 2),
            disputa_2_pct=round(100.0 * leilao_tipos["disputa_2"] / n_rondas, 2),
            disputa_3_pct=round(100.0 * leilao_tipos["disputa_3"] / n_rondas, 2),
            reentrada_pct=round(100.0 * reent / n_rondas, 2),
            lances_medios_por_ronda=round(s_lances / n_rondas, 2),
            aposta_abertura_media=round(s_abert / n_abert, 2) if n_abert else None,
            subida_media_em_disputa=round((s_fi_d - s_ab_d) / n_disp, 2) if n_disp else 0.0,
        ),
        destinos_contratos=dict(
            global_contratos=_pct_dest(dest_global),
            por_faixa={nf: _pct_dest(dest_faixa[nf]) for nf, _ in FAIXAS_ESC},
            carta_virada_pct={
                k: round(100.0 * carta_vals[k] / tot_cartas, 2) if tot_cartas else 0.0
                for k in ("zero_0", "figura_2_4", "alta_10_11")
            },
        ),
        anatomia_cartas=dict(
            pontos_vaza_T=dict(
                media=round(mean(lista_t), 2),
                std=round(pstdev(lista_t), 2),
                p10=_quantil(t_ord, 0.10),
                p25=_quantil(t_ord, 0.25),
                mediana=_quantil(t_ord, 0.50),
                p75=_quantil(t_ord, 0.75),
                p90=_quantil(t_ord, 0.90),
            ),
            vazas_ganhas_dist_pct={
                str(k): round(100.0 * hist_vazas[str(k)] / n_rondas, 2) for k in range(11)
            },
            por_trunfos_iniciais={k: _resumir_acc(por_tr[k], n_rondas) for k in ("ate_2", "3", "4", "5", "6_mais")},
            por_comando_trunfo={k: _resumir_acc(por_cmd[k], n_rondas) for k in ("A_e_7", "so_A", "so_7", "sem_A_nem_7")},
            por_ases_laterais={str(k): _resumir_acc(por_ases[str(k)], n_rondas) for k in range(4)},
            por_falhas_iniciais={k: _resumir_acc(por_falhas[k], n_rondas) for k in ("0", "1", "2_mais")},
            por_trocas={str(k): _resumir_acc(por_trocas[str(k)], n_rondas) for k in range(4)},
        ),
    )


def _worker_estilos(args):
    seed, inicio, fim, modo_mesa = args
    out = {
        e: {
            "eq_grupos": [], "iso": 0, "emp": 0, "partidas": 0, "rondas": 0,
            "ataques": 0, "ganhos": 0, "soma_ap": 0, "soma_prem": 0,
            "pts_atq": 0, "pts_def": 0, "pts_oferecidos": 0,
            "salvo_lucky": 0, "afundado_unlucky": 0,
        }
        for e in ESTILOS
    }

    for i in range(inicio, fim):
        for e in ESTILOS:
            se = 0.0
            if modo_mesa == "vs_BC":
                trio = (e, "HA-B", "HA-C")
                configs = [(perm, perm.index(0)) for perm in PERMS]
            else:
                trio = None
                configs = [(rot, rot) for rot in range(3)]

            n_cfg = len(configs)
            for cfg, pos_e in configs:
                if modo_mesa == "vs_BC":
                    ag = {s.JOGADORES[pos]: trio[cfg[pos]] for pos in range(3)}
                else:
                    perfis = ["HA-P2-DAG", "HA-P2-DAG", "HA-P2-DAG"]
                    perfis[pos_e] = e
                    ag = dict(zip(s.JOGADORES, perfis))

                j_e = s.JOGADORES[pos_e]
                vs, rs = s.partida(seed, i, ag, politicas=_POLS, desempate=_DESEMPATE)
                d_e = out[e]
                d_e["partidas"] += 1
                d_e["rondas"] += len(rs)
                if j_e in vs:
                    se += 1.0 / len(vs)
                    if len(vs) == 1:
                        d_e["iso"] += 1
                    else:
                        d_e["emp"] += 1

                for r in rs:
                    pr = r["premio"]
                    if r["apostador"] == j_e:
                        d_e["ataques"] += 1
                        d_e["soma_ap"] += r["aposta"]
                        d_e["soma_prem"] += pr
                        carta = r["carta"]
                        vc = 0 if carta is None else s.VALOR[carta[0]]
                        dest = _classificar_destino(r["aposta"], r["total"], vc, r["ganhou"])
                        if dest == "salvo_lucky":
                            d_e["salvo_lucky"] += 1
                        elif dest == "afundado_unlucky":
                            d_e["afundado_unlucky"] += 1
                        if r["ganhou"]:
                            d_e["ganhos"] += 1
                            d_e["pts_atq"] += pr
                        else:
                            d_e["pts_oferecidos"] += 2 * pr
                    else:
                        if not r["ganhou"]:
                            d_e["pts_def"] += pr
            out[e]["eq_grupos"].append(se / n_cfg)
    return out


def executar_comparacao_estilos(pool, seed, n_grupos, modo_mesa, workers):
    bloco = max(25, n_grupos // (workers * 2))
    tarefas = [(seed, i, min(i + bloco, n_grupos + 1), modo_mesa)
               for i in range(1, n_grupos + 1, bloco)]
    acc = {
        e: {
            "eq_grupos": [], "iso": 0, "emp": 0, "partidas": 0, "rondas": 0,
            "ataques": 0, "ganhos": 0, "soma_ap": 0, "soma_prem": 0,
            "pts_atq": 0, "pts_def": 0, "pts_oferecidos": 0,
            "salvo_lucky": 0, "afundado_unlucky": 0,
        }
        for e in ESTILOS
    }
    for res in pool.map(_worker_estilos, tarefas):
        for e in ESTILOS:
            acc[e]["eq_grupos"].extend(res[e]["eq_grupos"])
            for k in acc[e]:
                if k != "eq_grupos":
                    acc[e][k] += res[e][k]

    resumo = {}
    for e in ESTILOS:
        d = acc[e]
        np_e = d["partidas"]
        nr_e = d["rondas"]
        na_e = d["ataques"]
        pts_tot = d["pts_atq"] + d["pts_def"]
        ic = _bootstrap_ic(d["eq_grupos"], seed=seed + len(e) * 37)
        resumo[e] = dict(
            grupos=len(d["eq_grupos"]),
            partidas=np_e,
            equidade_pct=round(100.0 * mean(d["eq_grupos"]), 2),
            equidade_ic95=list(ic),
            vitoria_isolada_pct=round(100.0 * d["iso"] / np_e, 2),
            empate_pct=round(100.0 * d["emp"] / np_e, 2),
            ataques_pct=round(100.0 * na_e / nr_e, 2),
            aposta_media=round(d["soma_ap"] / na_e, 2) if na_e else None,
            premio_medio=round(d["soma_prem"] / na_e, 2) if na_e else None,
            sucesso_ataque_pct=round(100.0 * d["ganhos"] / na_e, 2) if na_e else None,
            salvo_lucky_pct=round(100.0 * d["salvo_lucky"] / na_e, 2) if na_e else None,
            afundado_unlucky_pct=round(100.0 * d["afundado_unlucky"] / na_e, 2) if na_e else None,
            pts_ataque_por_partida=round(d["pts_atq"] / np_e, 2),
            pts_defesa_por_partida=round(d["pts_def"] / np_e, 2),
            quota_pts_ataque_pct=round(100.0 * d["pts_atq"] / pts_tot, 2) if pts_tot else 0.0,
            pts_oferecidos_aos_rivais_por_partida=round(d["pts_oferecidos"] / np_e, 2),
        )
    return resumo


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--seed", type=int, default=2045)
    p.add_argument("--autojogo", type=int, default=6000)
    p.add_argument("--grupos-bc", type=int, default=500)
    p.add_argument("--grupos-forte", type=int, default=600)
    p.add_argument("--workers", type=int, default=10)
    p.add_argument("--saida-dir", default=str(ROOT / "resultados" / "exp2_3_anatomia"))
    p.add_argument("--modelos-dir", default=str(ROOT / "modelos"))
    args = p.parse_args()

    t_ini = time.time()
    modelos_dir = Path(args.modelos_dir)
    saida_dir = Path(args.saida_dir)
    saida_dir.mkdir(parents=True, exist_ok=True)

    dados_base = json.loads((modelos_dir / "modelo_licitacao.json").read_text(encoding="utf-8"))
    dados_dag_maior = json.loads((modelos_dir / "modelo_dag_maior.json").read_text(encoding="utf-8"))
    dados_dag_todos = json.loads((modelos_dir / "modelo_dag_todos.json").read_text(encoding="utf-8"))
    dados_tv = json.loads((modelos_dir / "modelo_tv_hap2.json").read_text(encoding="utf-8"))

    print(f"1. Anatomia em equilíbrio 3x HA-P2-DAG [maior] ({args.autojogo} partidas, seed={args.seed})...", flush=True)
    with ProcessPoolExecutor(
        max_workers=args.workers,
        initializer=_init_worker,
        initargs=(dados_base, dados_dag_maior, dados_tv, "maior"),
    ) as pool:
        anat_maior = executar_autojogo_anatomia(pool, args.seed, args.autojogo, args.workers)
        print(f"   Concluído [maior]: {anat_maior['rondas']} rondas, "
              f"duração={anat_maior['duracao_partida']['media']} rondas, "
              f"inversão pela carta={anat_maior['destinos_contratos']['global_contratos']['inversao_pela_carta_pct']}%", flush=True)

        print(f"2. Comparação de 7 estilos contra HA-B + HA-C [maior] ({args.grupos_bc} grupos x 6 = {args.grupos_bc * 6} partidas/estilo)...", flush=True)
        estilos_bc = executar_comparacao_estilos(pool, args.seed + 500, args.grupos_bc, "vs_BC", args.workers)
        for e in ESTILOS:
            r_e = estilos_bc[e]
            print(f"   [vs B+C] {e:10s}: eq={r_e['equidade_pct']:5.2f}% | atq={r_e['ataques_pct']:5.2f}% | "
                  f"suc={r_e['sucesso_ataque_pct']:5.2f}% | pts_atq={r_e['pts_ataque_por_partida']:.2f} "
                  f"pts_def={r_e['pts_defesa_por_partida']:.2f} | oferecidos={r_e['pts_oferecidos_aos_rivais_por_partida']:.2f}", flush=True)

        print(f"3. Comparação de 7 estilos contra 2x HA-P2-DAG [maior] ({args.grupos_forte} grupos x 3 = {args.grupos_forte * 3} partidas/estilo)...", flush=True)
        estilos_forte = executar_comparacao_estilos(pool, args.seed + 800, args.grupos_forte, "vs_FORTE", args.workers)
        for e in ESTILOS:
            r_e = estilos_forte[e]
            print(f"   [vs 2xP2D] {e:10s}: eq={r_e['equidade_pct']:5.2f}% | atq={r_e['ataques_pct']:5.2f}% | "
                  f"suc={r_e['sucesso_ataque_pct']:5.2f}% | pts_atq={r_e['pts_ataque_por_partida']:.2f} "
                  f"pts_def={r_e['pts_defesa_por_partida']:.2f} | oferecidos={r_e['pts_oferecidos_aos_rivais_por_partida']:.2f}", flush=True)

    print(f"4. Anatomia em equilíbrio 3x HA-P2-DAG [todos] ({args.autojogo} partidas emparelhadas, seed={args.seed})...", flush=True)
    with ProcessPoolExecutor(
        max_workers=args.workers,
        initializer=_init_worker,
        initargs=(dados_base, dados_dag_todos, dados_tv, "todos"),
    ) as pool:
        anat_todos = executar_autojogo_anatomia(pool, args.seed, args.autojogo, args.workers)
        print(f"   Concluído [todos]: {anat_todos['rondas']} rondas, "
              f"duração={anat_todos['duracao_partida']['media']} rondas", flush=True)

    relatorio = dict(
        experiencia="2.3-anatomia-do-jogo-e-estilos",
        seed=args.seed,
        n_autojogo_por_regra=args.autojogo,
        grupos_estilos_bc=args.grupos_bc,
        grupos_estilos_forte=args.grupos_forte,
        duracao_execucao_s=round(time.time() - t_ini, 1),
        autojogo_equilibrio=dict(maior=anat_maior, todos=anat_todos),
        comparacao_estilos_maior=dict(contra_HA_B_e_HA_C=estilos_bc, contra_2x_HA_P2_DAG=estilos_forte),
    )
    out_path = saida_dir / "resultados_anatomia.json"
    with open(out_path, "x", encoding="utf-8") as fh:
        json.dump(relatorio, fh, ensure_ascii=False, indent=2)
    print(f"\nConcluído em {relatorio['duracao_execucao_s']}s! Guardado em {out_path}", flush=True)


if __name__ == "__main__":
    main()
