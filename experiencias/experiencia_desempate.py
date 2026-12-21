"""Experiência comparativa: regra de desempate 'todos' (v1.0) vs. 'maior' pontuação."""
import argparse
import json
import sys
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor
from itertools import permutations, product
from pathlib import Path
from statistics import mean

ROOT = Path(__file__).resolve().parent.parent
for _p in (ROOT / "motor", ROOT / "experiencias"):
    if str(_p) not in sys.path:
        sys.path.insert(0, str(_p))

import sueca_ha as s
from experiencia_licitacao import ganhou, intervalo, resumir
from licitacao_prob import Modelo, estado, meio

SEED = 2038
PERFIS_COMP = ("HA-B", "HA-C", "HA-M", "HA-P0", "HA-P")

POLITICAS_TODOS = None
POLITICAS_MAIOR = None


def preparar(dados):
    global POLITICAS_TODOS, POLITICAS_MAIOR
    m_todos = Modelo(dados, desempate="todos")
    m_maior = Modelo(dados, desempate="maior")
    m_todos.v((0, 0, 0))
    m_maior.v((0, 0, 0))
    POLITICAS_TODOS = {
        "HA-M": meio,
        "HA-P0": lambda v: m_todos.decidir(v, marcador=False),
        "HA-P": m_todos.decidir,
    }
    POLITICAS_MAIOR = {
        "HA-M": meio,
        "HA-P0": lambda v: m_maior.decidir(v, marcador=False),
        "HA-P": m_maior.decidir,
    }


def contabilizar_partida(rondas, desempate):
    """Extrai métricas por lugar a partir das rondas já jogadas, para uma regra de desempate."""
    pontos_finais = rondas[-1]["depois"]
    vencedores = s.vencedores_partida(pontos_finais, desempate)
    dados = {
        j: Counter(
            partidas=1,
            isoladas=int(vencedores == j),
            partilhadas=int(j in vencedores and len(vencedores) > 1),
            derrotas=int(j not in vencedores),
            rondas=len(rondas),
        )
        for j in s.JOGADORES
    }
    for r in rondas:
        jogadores_licitam = {l["jogador"] for l in r["leilao"] if l["aposta"] is not None}
        for lance in r["leilao"]:
            j = lance["jogador"]
            dados[j]["decisoes"] += 1
            dados[j]["lances"] += lance["aposta"] is not None
        for j in s.JOGADORES:
            if j in jogadores_licitam:
                dados[j]["rondas_com_lance"] += 1
        m = dados[r["apostador"]]
        origem = "forcada" if r["forcada"] else "voluntaria"
        m["contratos"] += 1
        m["ganhos"] += r["ganhou"]
        m["contratos_" + origem] += 1
        m["ganhos_" + origem] += r["ganhou"]
        m["soma_apostas"] += r["aposta"]
        m["soma_premios"] += r["premio"]
    return vencedores, dados


def dilema_defensivo(r):
    """Verifica se nesta ronda os dois defensores têm pontuações distintas e ambos chegam a >=10 se o apostador perder."""
    a = r["apostador"]
    p = r["premio"]
    defs = [r["antes"][j] for j in s.JOGADORES if j != a]
    return defs[0] != defs[1] and min(defs) + p >= 10


def analisar_modelo(dados):
    """Compara V(s) nos 1 000 marcadores e limiares em estados selecionados."""
    m_todos = Modelo(dados, desempate="todos")
    m_maior = Modelo(dados, desempate="maior")
    difs = []
    estados_info = []
    for p in product(range(10), repeat=3):
        vt = m_todos.v(p)
        vm = m_maior.v(p)
        d = vm - vt
        difs.append(d)
        estados_info.append((d, p, vt, vm))
    estados_info.sort(key=lambda x: x[0])
    difs_ord = sorted(difs)

    cenarios = [
        ("Inicio 0-0-0", (0, 0, 0), 54, 55, 0.60),
        ("Vantagem 7-3-3", (7, 3, 3), 54, 55, 0.60),
        ("Desvantagem 3-7-3", (3, 7, 3), 54, 55, 0.60),
        ("Empate topo 8-8-3", (8, 8, 3), 54, 55, 0.60),
        ("Quase meta 9-3-3", (9, 3, 3), 54, 55, 0.60),
        ("Dilema 8-4-9 (aposta 2 pts do 4)", (8, 4, 9), 55, 56, 0.60),
        ("Dilema 8-4-9 (aposta 1 pt do 4)", (8, 4, 9), 54, 55, 0.60),
        ("Lider defesa 9-4-8 (aposta 2 pts do 4)", (9, 4, 8), 55, 56, 0.60),
        ("Apostador 4-8-9 (aposta 2 pts do 8)", (4, 8, 9), 55, 56, 0.60),
        ("Topo 8-8-4 (aposta 2 pts do 4)", (8, 4, 8), 55, 56, 0.60),
    ]
    tabela = []
    for nome, pontos, atual, proposta, q in cenarios:
        pr = s.premio(atual)
        vp_t = q * m_todos.v(estado(pontos, 1, pr, True)) + (1 - q) * m_todos.v(estado(pontos, 1, pr, False))
        vp_m = q * m_maior.v(estado(pontos, 1, pr, True)) + (1 - q) * m_maior.v(estado(pontos, 1, pr, False))
        tabela.append(dict(
            cenario=nome,
            pontos=pontos,
            atual=atual,
            proposta=proposta,
            q=q,
            v_todos=round(m_todos.v(pontos), 4),
            v_maior=round(m_maior.v(pontos), 4),
            vp_todos=round(vp_t, 4),
            vp_maior=round(vp_m, 4),
            limiar_todos=round(m_todos.limiar(pontos, proposta, vp_t), 4) if m_todos.limiar(pontos, proposta, vp_t) is not None else None,
            limiar_maior=round(m_maior.limiar(pontos, proposta, vp_m), 4) if m_maior.limiar(pontos, proposta, vp_m) is not None else None,
        ))
    return dict(
        v_000_todos=round(m_todos.v((0, 0, 0)), 4),
        v_000_maior=round(m_maior.v((0, 0, 0)), 4),
        dif_000_pp=round(100 * (m_maior.v((0, 0, 0)) - m_todos.v((0, 0, 0))), 2),
        n_estados=len(difs),
        n_diminui=sum(d < -1e-9 for d in difs),
        n_igual=sum(abs(d) <= 1e-9 for d in difs),
        n_aumenta=sum(d > 1e-9 for d in difs),
        dif_media_pp=round(100 * mean(difs), 2),
        dif_mediana_pp=round(100 * difs_ord[len(difs) // 2], 2),
        maiores_quedas=[dict(pontos=p, v_todos=round(vt, 4), v_maior=round(vm, 4), dif_pp=round(100 * d, 2))
                        for d, p, vt, vm in estados_info[:8]],
        maiores_subidas=[dict(pontos=p, v_todos=round(vt, 4), v_maior=round(vm, 4), dif_pp=round(100 * d, 2))
                         for d, p, vt, vm in reversed(estados_info[-8:])],
        cenarios=tabela,
    )


def tarefa_homogenea(args):
    seed, i = args
    saida = {}
    for nome, tipos, pol_t, pol_m in [
        ("3x HA-B", ("HA-B", "HA-B", "HA-B"), None, None),
        ("3x HA-C", ("HA-C", "HA-C", "HA-C"), None, None),
        ("3x curta", ("curta", "curta", "curta"), None, None),
        ("3x HA-P", ("HA-P", "HA-P", "HA-P"), POLITICAS_TODOS, POLITICAS_MAIOR),
    ]:
        ag = dict(zip(s.JOGADORES, tipos))
        vs_t, rs_t = s.partida(seed, i, ag, politicas=pol_t, desempate="todos")
        if pol_t is pol_m:
            rs_m = rs_t
            vs_m = s.vencedores_partida(rs_t[-1]["depois"], "maior")
        else:
            vs_m, rs_m = s.partida(seed, i, ag, politicas=pol_m, desempate="maior")

        pf_t = rs_t[-1]["depois"]
        dilemas_t = sum(dilema_defensivo(r) for r in rs_t)
        dilemas_m = sum(dilema_defensivo(r) for r in rs_m)
        empate_desigual_t = len(vs_t) > 1 and len({pf_t[j] for j in vs_t}) > 1
        empate_igual_t = len(vs_t) > 1 and len({pf_t[j] for j in vs_t}) == 1
        saida[nome] = dict(
            rondas_todos=len(rs_t),
            rondas_maior=len(rs_m),
            empate_todos=int(len(vs_t) > 1),
            empate_maior=int(len(vs_m) > 1),
            empate_desigual_todos=int(empate_desigual_t),
            empate_igual_todos=int(empate_igual_t),
            mudou_vencedor=int(vs_t != vs_m),
            dilema_rondas_todos=dilemas_t,
            dilema_partidas_todos=int(dilemas_t > 0),
            dilema_rondas_maior=dilemas_m,
            dilema_partidas_maior=int(dilemas_m > 0),
            soma_apostas_todos=sum(r["aposta"] for r in rs_t),
            soma_apostas_maior=sum(r["aposta"] for r in rs_m),
        )
    return saida


def tarefa_grupo_bc(args):
    seed, i = args
    rivais = ("HA-B", "HA-C")
    cache_rondas = {}

    def jogar(tipos, modo_pol):
        chave = (tipos, modo_pol)
        if chave not in cache_rondas:
            pol = POLITICAS_TODOS if modo_pol == "todos" else POLITICAS_MAIOR
            ag = dict(zip(s.JOGADORES, tipos))
            _, rs = s.partida(seed, i, ag, politicas=pol, desempate="todos")
            cache_rondas[chave] = rs
        return cache_rondas[chave]

    # Avaliar sob 'todos' e sob 'maior' (incluindo HA-P_v1 = politica 'todos' julgada sob 'maior')
    res_todos = defaultdict(list)
    res_maior = defaultdict(list)
    dilemas = Counter()

    for perfil in PERFIS_COMP:
        for ordem in permutations(range(3)):
            nomes = (perfil, *rivais)
            tipos = tuple(nomes[x] for x in ordem)
            lugar = s.JOGADORES[ordem.index(0)]
            usa_modelo = perfil in ("HA-P0", "HA-P")

            # Modo 'todos'
            rs_t = jogar(tipos, "todos")
            _, dados_t = contabilizar_partida(rs_t, "todos")
            res_todos[perfil].append(dados_t[lugar])

            # Modo 'maior'
            if usa_modelo:
                rs_m = jogar(tipos, "maior")
                _, dados_m = contabilizar_partida(rs_m, "maior")
                res_maior[perfil].append(dados_m[lugar])
                if perfil == "HA-P":
                    # Contraste: politica HA-P v1.0 jogando sob regra 'maior'
                    _, dados_v1 = contabilizar_partida(rs_t, "maior")
                    res_maior["HA-P_v1"].append(dados_v1[lugar])
                    dilemas["rondas_maior"] += len(rs_m)
                    dilemas["dilema_rondas_maior"] += sum(dilema_defensivo(r) for r in rs_m)
                    dilemas["dilema_partidas_maior"] += int(any(dilema_defensivo(r) for r in rs_m))
                    dilemas["partidas_maior"] += 1
            else:
                _, dados_m = contabilizar_partida(rs_t, "maior")
                res_maior[perfil].append(dados_m[lugar])

    return i, dict(res_todos), dict(res_maior), dilemas


def ponderada(m):
    return m["isoladas"] + 0.5 * m["partilhadas"]


def resumir_ext(m):
    r = resumir(m)
    r["ponderada_pct"] = round(100 * ponderada(m) / m["partidas"], 2) if m["partidas"] else None
    return r


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--modelo", type=Path, default=ROOT / "modelos" / "modelo_licitacao.json")
    p.add_argument("--seed", type=int, default=SEED)
    p.add_argument("--homogeneas", type=int, default=1000)
    p.add_argument("--grupos", type=int, default=800)
    p.add_argument("--workers", type=int, default=8)
    p.add_argument("--saida", type=Path, default=ROOT / "resultados" / "exp1_4_desempate" / "resultados_desempate.json")
    args = p.parse_args()
    if args.saida.exists():
        p.error("O ficheiro de saída já existe.")

    dados = json.loads(args.modelo.read_text(encoding="utf-8"))
    print("1/3 A analisar V(s) e limiares nos 1 000 marcadores...", flush=True)
    analise_modelo = analisar_modelo(dados)

    with ProcessPoolExecutor(max_workers=args.workers, initializer=preparar, initargs=(dados,)) as pool:
        print(f"2/3 A simular {args.homogeneas} partidas emparelhadas por mesa homogénea...", flush=True)
        homo_tot = defaultdict(Counter)
        for res in pool.map(tarefa_homogenea, ((args.seed, i) for i in range(1, args.homogeneas + 1)), chunksize=20):
            for mesa, c in res.items():
                homo_tot[mesa].update(c)

        resumo_homo = {}
        for mesa, c in homo_tot.items():
            n = args.homogeneas
            resumo_homo[mesa] = dict(
                partidas=n,
                rondas_media_todos=round(c["rondas_todos"] / n, 2),
                rondas_media_maior=round(c["rondas_maior"] / n, 2),
                aposta_media_todos=round(c["soma_apostas_todos"] / c["rondas_todos"], 2),
                aposta_media_maior=round(c["soma_apostas_maior"] / c["rondas_maior"], 2),
                empate_todos_pct=round(100 * c["empate_todos"] / n, 2),
                empate_maior_pct=round(100 * c["empate_maior"] / n, 2),
                empate_desigual_todos_pct=round(100 * c["empate_desigual_todos"] / n, 2),
                empate_igual_todos_pct=round(100 * c["empate_igual_todos"] / n, 2),
                reducao_empates_rel_pct=round(100 * (c["empate_todos"] - c["empate_maior"]) / c["empate_todos"], 1) if c["empate_todos"] else None,
                mudou_vencedor_pct=round(100 * c["mudou_vencedor"] / n, 2),
                dilema_partidas_todos_pct=round(100 * c["dilema_partidas_todos"] / n, 2),
                dilema_partidas_maior_pct=round(100 * c["dilema_partidas_maior"] / n, 2),
                dilema_rondas_todos_pct=round(100 * c["dilema_rondas_todos"] / c["rondas_todos"], 2),
                dilema_rondas_maior_pct=round(100 * c["dilema_rondas_maior"] / c["rondas_maior"], 2),
            )

        print(f"3/3 A simular {args.grupos} grupos (6 permutações cada) contra HA-B + HA-C...", flush=True)
        tot_todos = defaultdict(Counter)
        tot_maior = defaultdict(Counter)
        difs_todos = defaultdict(list)
        difs_maior = defaultdict(list)
        difs_todos_pond = defaultdict(list)
        difs_maior_pond = defaultdict(list)
        difs_regras = defaultdict(list)
        difs_regras_pond = defaultdict(list)
        difs_regras_part = defaultdict(list)
        dilema_bc = Counter()

        for i, rt, rm, dil in pool.map(tarefa_grupo_bc, ((args.seed, i) for i in range(1, args.grupos + 1)), chunksize=8):
            dilema_bc.update(dil)
            tax_t, tax_m = {}, {}
            pond_t, pond_m = {}, {}
            part_t, part_m = {}, {}
            for perfil, ms in rt.items():
                for m in ms:
                    tot_todos[perfil].update(m)
                tax_t[perfil] = mean(ganhou(m) for m in ms)
                pond_t[perfil] = mean(ponderada(m) for m in ms)
                part_t[perfil] = mean(m["partilhadas"] for m in ms)
            for perfil, ms in rm.items():
                for m in ms:
                    tot_maior[perfil].update(m)
                tax_m[perfil] = mean(ganhou(m) for m in ms)
                pond_m[perfil] = mean(ponderada(m) for m in ms)
                part_m[perfil] = mean(m["partilhadas"] for m in ms)

            for p1, p2 in [("HA-C", "HA-B"), ("HA-M", "HA-B"), ("HA-M", "HA-C"),
                           ("HA-P0", "HA-B"), ("HA-P", "HA-B"), ("HA-P", "HA-C"), ("HA-P", "HA-P0")]:
                chave = f"{p1} - {p2}"
                difs_todos[chave].append(tax_t[p1] - tax_t[p2])
                difs_maior[chave].append(tax_m[p1] - tax_m[p2])
                difs_todos_pond[chave].append(pond_t[p1] - pond_t[p2])
                difs_maior_pond[chave].append(pond_m[p1] - pond_m[p2])
            difs_maior["HA-P - HA-P_v1"].append(tax_m["HA-P"] - tax_m["HA-P_v1"])
            difs_maior_pond["HA-P - HA-P_v1"].append(pond_m["HA-P"] - pond_m["HA-P_v1"])

            for perfil in PERFIS_COMP:
                difs_regras[perfil].append(tax_m[perfil] - tax_t[perfil])
                difs_regras_pond[perfil].append(pond_m[perfil] - pond_t[perfil])
                difs_regras_part[perfil].append(part_m[perfil] - part_t[perfil])

            if i % 100 == 0:
                print(f"  {i}/{args.grupos} grupos", flush=True)

    def empacotar_difs(mapa):
        return {k: dict(media_pp=round(100 * mean(ds), 2), ic95=intervalo(ds)) for k, ds in mapa.items()}

    resultado = dict(
        versao="desempate-1.0",
        python=s.sys.version.split()[0],
        modelo=args.modelo.name,
        seed=args.seed,
        homogeneas_partidas=args.homogeneas,
        grupos_bc=args.grupos,
        presencas_por_perfil=args.grupos * 6,
        analise_modelo=analise_modelo,
        mesas_homogeneas=resumo_homo,
        bc_todos={p: resumir_ext(tot_todos[p]) for p in PERFIS_COMP},
        bc_maior={p: resumir_ext(tot_maior[p]) for p in (*PERFIS_COMP, "HA-P_v1")},
        diferencas_bc=dict(
            todos_total=empacotar_difs(difs_todos),
            maior_total=empacotar_difs(difs_maior),
            todos_ponderada=empacotar_difs(difs_todos_pond),
            maior_ponderada=empacotar_difs(difs_maior_pond),
            maior_menos_todos_total=empacotar_difs(difs_regras),
            maior_menos_todos_ponderada=empacotar_difs(difs_regras_pond),
            maior_menos_todos_partilhadas=empacotar_difs(difs_regras_part),
        ),
        dilema_bc_ha_p_maior=dict(
            partidas=dilema_bc["partidas_maior"],
            rondas=dilema_bc["rondas_maior"],
            dilema_partidas_pct=round(100 * dilema_bc["dilema_partidas_maior"] / dilema_bc["partidas_maior"], 2),
            dilema_rondas_pct=round(100 * dilema_bc["dilema_rondas_maior"] / dilema_bc["rondas_maior"], 2),
        ),
    )
    with args.saida.open("x", encoding="utf-8") as f:
        json.dump(resultado, f, ensure_ascii=False, indent=2)
    print("Resultado guardado em:", args.saida, flush=True)


if __name__ == "__main__":
    main()
