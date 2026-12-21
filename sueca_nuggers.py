"""Sueca Nuggers 1.0 | Python 3.10+ | Simulador de referência sem dependências."""
import argparse
import json
import random
import sys
from collections import Counter

NAIPES = "CEOP"
ORDEM = ["2", "3", "4", "5", "6", "Q", "J", "K", "7", "A"]
VALOR = dict(zip(ORDEM, [0, 0, 0, 0, 0, 2, 3, 4, 10, 11]))
BARALHO = [f + n for n in NAIPES for f in ORDEM]
JOGADORES = "ABC"

def seguinte(j):
    return JOGADORES[(JOGADORES.index(j) + 1) % 3]

def premio(b):
    if type(b) is not int or not 45 <= b <= 115:
        raise ValueError("Aposta inválida")
    return 1 + (b - 45) // 10

def resolver(b, t, topo):
    premio(b)
    if t == b:
        return "Bullseye", t, True
    v = VALOR[topo[0]]
    final = t + v if t < b else t - v
    return ("Lucky" if t < b else "Unlucky"), final, final >= b

def legais(mao, mesa):
    if not mesa:
        return mao[:]
    return [c for c in mao if c[1] == mesa[0][1][1]] or mao[:]

def ganhar(mesa, trunfo):
    saida = mesa[0][1][1]
    def chave(par):
        carta = par[1]
        return carta[1] == trunfo, carta[1] == saida, ORDEM.index(carta[0])
    return max(mesa, key=chave)[0]

def leilao(rng, abre, politica):
    j, b, lider, passos, historico = abre, None, None, 0, []
    while True:
        opcoes = [None] + list(range(45 if b is None else b + 1, 116))
        if politica == "uniforme":
            acao = rng.choice(opcoes)
        else:
            acao = None if len(opcoes) == 1 or rng.random() < 0.5 else rng.choice(opcoes[1:11])
        historico.append([j, acao])
        if acao is None:
            passos += 1
            if b is None and passos == 3:
                return rng.choice(JOGADORES), 45, historico, True
            if b is not None and passos == 2:
                return lider, b, historico, False
        else:
            lider, b, passos = j, acao, 0
        j = seguinte(j)

def ronda(rng, d, pontos, politica="curta"):
    baralho = BARALHO[:]
    rng.shuffle(baralho)
    maos = {j: [] for j in JOGADORES}
    j = seguinte(d)
    for c in baralho[:30]:
        maos[j].append(c)
        j = seguinte(j)
    monte = baralho[30:]
    abre = rng.choice(JOGADORES)
    a, b, hist, forcada = leilao(rng, abre, politica)
    tr = rng.choice(NAIPES)
    k = rng.randrange(4)
    descarte = rng.sample(maos[a], k)
    for c in descarte:
        maos[a].remove(c)
    maos[a].extend(monte[:k])
    vazas, j, t = [], a, 0
    for _ in range(10):
        mesa = []
        for _ in range(3):
            c = rng.choice(legais(maos[j], mesa))
            maos[j].remove(c)
            mesa.append([j, c])
            j = seguinte(j)
        j = ganhar(mesa, tr)
        valor = sum(VALOR[c[0]] for _, c in mesa)
        t += valor if j == a else 0
        vazas.append([mesa, j, valor, t])
    tipo, f, vitoria = resolver(b, t, monte[k] if t != b else None)
    novos = {j: pontos[j] + (premio(b) if (j == a) == vitoria else 0) for j in JOGADORES}
    assert sorted([c for mesa, *_ in vazas for _, c in mesa] + descarte + monte[k:]) == sorted(BARALHO)
    return dict(distribuidor=d, baralho=baralho, abertura=abre, leilao=hist,
                forcada=forcada, apostador=a, aposta=b, trunfo=tr, descarte=descarte,
                recebidas=monte[:k], vazas=vazas, total=t, tipo=tipo,
                carta=None if t == b else monte[k], final=f, ganhou=vitoria,
                premio=premio(b), antes=pontos, depois=novos)

def simular(n, seed, registo=None, politica="curta"):
    rng = random.Random(seed)
    resultados, tipos = Counter(), Counter()
    nr = vit = forcadas = 0
    for i in range(n):
        pontos = dict.fromkeys(JOGADORES, 0)
        d = rng.choice(JOGADORES)
        for r in range(1, 29):
            dados = ronda(rng, d, pontos, politica)
            pontos = dados["depois"]
            nr += 1
            vit += dados["ganhou"]
            forcadas += dados["forcada"]
            tipos[dados["tipo"]] += 1
            if registo is not None:
                print(json.dumps(dict(partida=i+1, ronda=r, **dados)), file=registo)
            if max(pontos.values()) >= 10:
                resultados["".join(j for j in JOGADORES if pontos[j] >= 10)] += 1
                break
            d = seguinte(d)
        else:
            raise RuntimeError("Partida com mais de 28 rondas")
    return dict(versao="1.0", politica=politica, python=sys.version.split()[0], seed=seed, partidas=n,
                rondas=nr, vitorias_apostador=vit, apostas_forcadas=forcadas,
                resolucoes=tipos, vencedores=resultados)

if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--partidas", type=int, default=1000)
    p.add_argument("--politica", choices=["curta", "uniforme"], default="curta")
    p.add_argument("--seed", type=int, default=42)
    p.add_argument("--registo", help="Novo ficheiro JSONL para guardar cada ronda")
    args = p.parse_args()
    if args.partidas < 1:
        p.error("Indique pelo menos uma partida")
    if args.registo:
        with open(args.registo, "x", encoding="utf-8") as ficheiro:
            resumo = simular(args.partidas, args.seed, ficheiro, args.politica)
    else:
        resumo = simular(args.partidas, args.seed, politica=args.politica)
    print(json.dumps(resumo, indent=2))
