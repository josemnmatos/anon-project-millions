"""Comparação pré-definida de estilos de licitação com distribuições comuns."""
import argparse
import json
import random
import sys
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor
from dataclasses import asdict
from itertools import combinations, permutations
from pathlib import Path
from statistics import mean

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT / "motor") not in sys.path:
    sys.path.insert(0, str(ROOT / "motor"))

import sueca_ha as s

PERFIS = tuple(t for t in s.PERFIS if t != "HA")
BASE = "HA-B"


def medir(seed, indice, tipos, politicas=None, marcador=False, desempate="todos"):
    agentes = dict(zip(s.JOGADORES, tipos))
    vencedores, rondas = s.partida(seed, indice, agentes, politicas=politicas, desempate=desempate)
    dados = {j: Counter(partidas=1, isoladas=int(vencedores == j),
                        partilhadas=int(j in vencedores and len(vencedores) > 1),
                        derrotas=int(j not in vencedores), rondas=len(rondas))
             for j in s.JOGADORES}
    for r in rondas:
        jogadores_licitam = {l['jogador'] for l in r['leilao'] if l['aposta'] is not None}
        for lance in r["leilao"]:
            j = lance["jogador"]
            dados[j]["decisoes"] += 1
            dados[j]["lances"] += lance["aposta"] is not None
        for j in s.JOGADORES:
            if j in jogadores_licitam:
                dados[j]["rondas_com_lance"] += 1
            if marcador:
                meus = r['antes'][j]
                rival = max(r['antes'][x] for x in s.JOGADORES if x != j)
                situacao = ('eu8_' if meus >= 8 else 'eu0_') + ('rival8' if rival >= 8 else 'rival0')
                prefixo = f'marcador_{situacao}_'
                dados[j][prefixo + 'rondas'] += 1
                dados[j][prefixo + 'lances'] += j in jogadores_licitam
                dados[j][prefixo + 'contratos'] += j == r['apostador']
                dados[j][prefixo + 'ganhos'] += j == r['apostador'] and r['ganhou']
        m = dados[r["apostador"]]
        origem = "forcada" if r["forcada"] else "voluntaria"
        m["contratos"] += 1
        m["ganhos"] += r["ganhou"]
        m["contratos_" + origem] += 1
        m["ganhos_" + origem] += r["ganhou"]
        m["soma_apostas"] += r["aposta"]
        m["soma_premios"] += r["premio"]
        m[f"contratos_escalão_{r['premio']}"] += 1
        m[f"ganhos_escalão_{r['premio']}"] += r["ganhou"]
    return dados


def grupo(args):
    seed, i, direto = args
    base = medir(seed, i, (BASE,) * 3)
    resultados = [("controlo", (BASE,) * 3, base)]
    for perfil in PERFIS[1:]:
        for lugar in range(3):
            tipos = [BASE] * 3
            tipos[lugar] = perfil
            resultados.append((perfil, tipos, medir(seed, i, tipos)))
    if direto:
        for mesa in combinations(PERFIS, 3):
            for tipos in permutations(mesa):
                resultados.append(("/".join(mesa), tipos, medir(seed, i, tipos)))
    return i, resultados


def resumir(m):
    def pct(a, b):
        return round(100 * m[a] / m[b], 2) if m[b] else None
    return dict(m, vitoria_pct=round(100 * (m['isoladas'] + m['partilhadas']) / m['partidas'], 2),
                isoladas_pct=pct('isoladas', 'partidas'), partilhadas_pct=pct('partilhadas', 'partidas'),
                derrotas_pct=pct('derrotas', 'partidas'), ataques_pct=pct('contratos', 'rondas'),
                participa_leilao_pct=pct('rondas_com_lance', 'rondas'), sucesso_pct=pct('ganhos', 'contratos'),
                sucesso_voluntario_pct=pct('ganhos_voluntaria', 'contratos_voluntaria'),
                sucesso_forcado_pct=pct('ganhos_forcada', 'contratos_forcada'),
                aposta_media=round(m['soma_apostas']/m['contratos'], 2) if m['contratos'] else None,
                premio_medio=round(m['soma_premios']/m['contratos'], 2) if m['contratos'] else None)


def intervalo(deltas):
    rng = random.Random(9182)
    n = len(deltas)
    amostras = sorted(mean(rng.choices(deltas, k=n)) * 100 for _ in range(5000))
    return [round(amostras[125], 2), round(amostras[4874], 2)]


def ganhou(m):
    return m['isoladas'] + m['partilhadas']


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--seed', type=int, default=2028)
    p.add_argument('--grupos', type=int, default=400)
    p.add_argument('--diretos', type=int, default=200)
    p.add_argument('--workers', type=int, default=4)
    p.add_argument('--saida', required=True, type=Path)
    args = p.parse_args()
    if not 0 <= args.diretos <= args.grupos or args.grupos < 1:
        p.error('Defina grupos positivos e 0 <= diretos <= grupos.')
    totais = defaultdict(lambda: defaultdict(Counter))
    deltas = defaultdict(list)
    partidas = []
    tarefas = ((args.seed, i, i <= args.diretos) for i in range(1, args.grupos+1))
    with args.saida.open('x', encoding='utf-8') as f, ProcessPoolExecutor(max_workers=args.workers) as pool:
        for i, resultados in pool.map(grupo, tarefas, chunksize=4):
            base = resultados[0][2]
            diferencas = defaultdict(list)
            for mesa, tipos, dados in resultados:
                partidas.append(dict(indice=i, mesa=mesa, lugares=tipos,
                                     vencedores=''.join(j for j in s.JOGADORES if ganhou(dados[j]))))
                for j, tipo in zip(s.JOGADORES, tipos):
                    totais[mesa][tipo].update(dados[j])
                    if mesa in PERFIS[1:] and tipo == mesa:
                        diferencas[tipo].append(ganhou(dados[j]) - ganhou(base[j]))
            for tipo, difs in diferencas.items():
                deltas[tipo].append(mean(difs))
            if i % 20 == 0:
                print(f'{i}/{args.grupos} grupos', flush=True)
        resumo = dict(versao_experiencia='1.1', python=s.sys.version.split()[0], seed=args.seed,
                      grupos=args.grupos, grupos_diretos=args.diretos,
                      parametros={t: asdict(s.PERFIS[t]) for t in PERFIS},
                      partidas=partidas,
                      mesas={mesa: {t: resumir(m) for t, m in perfis.items()} for mesa, perfis in totais.items()},
                      diferencas_em_pp={t: dict(media=round(100 * mean(ds), 2), ic95=intervalo(ds),
                                                deltas_por_indice=ds) for t, ds in deltas.items()})
        json.dump(resumo, f, ensure_ascii=False, indent=2)
    print('Resultados:', args.saida)


if __name__ == '__main__':
    main()
