"""Sueca Nuggers • HA 1.0. Python 3.10+, só biblioteca padrão."""
import argparse
import json
import random
import sys
from math import fsum
from collections import Counter
from dataclasses import dataclass
from itertools import combinations
from pathlib import Path
from statistics import mean

ROOT = Path(__file__).resolve().parent.parent
if str(Path(__file__).resolve().parent) not in sys.path:
    sys.path.insert(0, str(Path(__file__).resolve().parent))

VERSAO = "HA 1.0"
NAIPES = "CEOP"
ORDEM = "23456QJK7A"
VALOR = dict(zip(ORDEM, (0, 0, 0, 0, 0, 2, 3, 4, 10, 11)))
BARALHO = tuple(f+n for n in NAIPES for f in ORDEM)
PESO = {c: ORDEM.index(c[0]) for c in BARALHO}
JOGADORES = "ABC"
@dataclass(frozen=True)
class PerfilLicitacao:
    desconto: int = 3
    reserva_salto: int = 3
    desconto_disputa: int = 0


PERFIS = {
    "HA-B": PerfilLicitacao(),
    "HA-C": PerfilLicitacao(8, 5),
    "HA-A": PerfilLicitacao(-2, 0),
    "HA-D": PerfilLicitacao(3, 3, 10),
}
PERFIS["HA"] = PERFIS["HA-B"]
TIPOS = (*PERFIS, "curta", "uniforme")
DESEMPATES = ("todos", "maior")
LIMIARES = range(45, 116, 10)


def seguinte(j):
    return {"A": "B", "B": "C", "C": "A"}[j]


def premio(b):
    if type(b) is not int or not 45 <= b <= 115:
        raise ValueError("Aposta inválida")
    return 1 + (b - 45) // 10


def resolver(b, t, topo):
    if t == b:
        return "Bullseye", t, True
    v = VALOR[topo[0]]
    f = t + v if t < b else t - v
    return ("Lucky" if t < b else "Unlucky"), f, f >= b


def legais(mao, mesa):
    if not mesa:
        return tuple(mao)
    return tuple(c for c in mao if c[1] == mesa[0][1][1]) or tuple(mao)


def ganhar(mesa, tr):
    n = mesa[0][1][1]
    return max(mesa, key=lambda p: (p[1][1] == tr, p[1][1] == n, PESO[p[1]]))[0]


def marcar(pontos, a, b, venceu):
    return {j: pontos[j] + (premio(b) if (j == a) == venceu else 0)
            for j in JOGADORES}


def vencedores_partida(pontos, desempate="todos"):
    if desempate not in DESEMPATES:
        raise ValueError("Regra de desempate inválida")
    topo = max(pontos.values())
    if topo < 10:
        return ""
    if desempate == "maior":
        return "".join(j for j in JOGADORES if pontos[j] == topo)
    return "".join(j for j in JOGADORES if pontos[j] >= 10)


@dataclass(frozen=True)
class Vista:
    """A fronteira de informação entre motor e jogador."""
    eu: str
    mao: tuple
    apostador: str
    aposta: int
    tr: str
    mesa: tuple = ()
    jogadas: tuple = ()  # vazas anteriores, por ordem, em grupos de três
    total: int = 0
    descartes: tuple = ()  # só os do próprio jogador
    pontos: tuple = (0, 0, 0)  # marcador público (A, B, C) antes da ronda
    desempate: str = "todos"
    leilao: tuple = ()  # histórico público ((jogador, aposta_ou_None), ...)
    trocas: int = 0  # número público de cartas trocadas no monte

    def memoria(self):
        vistas = set(self.mao + self.descartes)
        falhas = {j: set() for j in JOGADORES}
        for i, (j, c) in enumerate(self.jogadas + self.mesa):
            vistas.add(c)
            if i % 3 == 0:
                saida = c[1]
            elif c[1] != saida:
                falhas[j].add(saida)
        return tuple(c for c in BARALHO if c not in vistas), falhas


@dataclass(frozen=True)
class VistaTroca:
    """Informação privada/pública disponível ao apostador para trunfo e trocas."""
    eu: str
    mao: tuple
    aposta: int
    tr: str | None = None
    pontos: tuple = (0, 0, 0)
    desempate: str = "todos"
    leilao: tuple = ()


def avaliar(mao, tr):
    """Índice heurístico em unidades próximas dos pontos de cartas."""
    grupos = {n: [] for n in NAIPES}
    for c in mao:
        grupos[c[1]].append(c[0])
    fortes = grupos[tr]
    k = len(fortes)
    # Comprimento do trunfo, cartas de comando e controlo lateral.
    nota = 6 + 6.0*k + 2.0*max(0, k-3)
    nota += sum({"A": 9, "7": 7, "K": 3, "J": 1.5, "Q": 1}.get(f, 0)
                for f in fortes)
    for n, fs in grupos.items():
        if n == tr:
            continue
        if not fs:
            nota += min(k, 4)
        if "A" in fs:
            nota += 11 if len(fs) <= 3 else 9
        if "7" in fs:
            nota += 8 if "A" in fs else (4 if len(fs) >= 2 else 1)
        if "K" in fs and ("A" in fs or "7" in fs):
            nota += 2
    return nota


def planos(mao):
    return {n: avaliar(mao, n) for n in NAIPES}


def escolher_trunfo(mao):
    notas = planos(mao)
    return max(notas, key=notas.get)


def licitar(nota, atual, meus, rival, perfil=PERFIS["HA-B"]):
    """Aceita só alvos dentro do teto. Evita aumentos sem mudar de escalão."""
    minimo = 45 if atual is None else atual + 1
    margem = 4 if rival >= 8 and meus < 8 else 0
    desconto = perfil.desconto + (perfil.desconto_disputa if atual is not None else 0)
    teto = min(115, int(nota - desconto + margem))
    if minimo > teto:
        return None, teto
    # Se o mínimo já fechar a partida, não aumentar mais.
    if meus + premio(minimo) >= 10:
        return minimo, teto
    degraus = [b for b in LIMIARES if minimo <= b <= teto]
    for b in degraus:
        if meus + premio(b) >= 10:
            return b, teto
    # Reserva adicional para saltos voluntários.
    return max([minimo] + [b for b in degraus if b <= teto - perfil.reserva_salto]), teto


def escolher_descartes(mao, tr):
    """Pontua os 176 conjuntos. O monte é desconhecido."""
    cont = Counter(c[1] for c in mao)
    def ganho(c):
        f, n = c
        if n == tr or f == "A":
            return -20
        if f == "7":
            return -9
        if f == "K":
            return -1.6 if "A"+n in mao or "7"+n in mao else -0.5
        if f in "JQ":
            return 0.4 if cont[n] < 3 else 0.1
        return 2.5 - 0.12*PESO[c]

    ganhos = {c: ganho(c) for c in mao}
    ajustamentos = {}
    for n, num in cont.items():
        if n == tr:
            continue
        for qtd in range(1, min(3, num)+1):
            # Criar um vazio é útil. Deixar uma bisca isolada pode sair caro.
            ajustamentos[n, qtd] = (3.4 if qtd == num else
                -2.3 if num-qtd == 1 and "7"+n in mao and "A"+n not in mao else 0)
    melhor, valor = (), 0.0
    for k in (1, 2, 3):
        for ds in combinations(mao, k):
            g = sum(ganhos[c] for c in ds) - 0.35*k
            if g + 3.4*k <= valor:
                continue
            ns = tuple(c[1] for c in ds)
            g += fsum(ajustamentos.get((n, ns.count(n)), 0) for n in set(ns))
            if g > valor:
                melhor, valor = ds, g
    return melhor


def sucesso(t, b, desconhecidas):
    """Fração de cartas ainda desconhecidas que daria vitória se a ronda acabasse."""
    if t == b or t >= b + 11:
        return 1.0
    if t < b - 11:
        return 0.0
    return sum(resolver(b, t, c)[2] for c in desconhecidas)/len(desconhecidas)


def jogar(v):
    opcoes = legais(v.mao, v.mesa)
    if len(opcoes) == 1:
        return opcoes[0], "única carta legal"
    incertas, falhas = v.memoria()
    tr, eu, a = v.tr, v.eu, v.apostador
    ataca = eu == a
    por_naipe = {n: [c for c in incertas if c[1] == n] for n in NAIPES}
    def mestre(c):
        return all(PESO[x] < PESO[c] for x in por_naipe[c[1]])
    def custo(c):
        return (PESO[c]*0.22 + 2.8*(c[1] == tr)
                + 2.5*mestre(c) + 0.19*VALOR[c[0]])
    def risco_corte(n, j):
        if n == tr or tr in falhas[j] or not por_naipe[tr]:
            return 0
        if n in falhas[j] or not por_naipe[n]:
            return 0.85
        return 0.55*(0.68**len(por_naipe[n]))

    # Quando a aposta está próxima, não tratar 65, 66 e 76 como equivalentes.
    perto = v.aposta-11 <= v.total < v.aposta+11
    inicial = sucesso(v.total, v.aposta, incertas) if perto else 0
    def ajuste(pontos):
        if not perto:
            return 0
        delta = sucesso(v.total+pontos, v.aposta, incertas) - inicial
        # No fim, uma pequena vaza pode anular um Bullseye provisório.
        # A diferença entre 65 e 66 conta mais do que um ponto bruto.
        return (65 if len(v.mao) <= 2 else 32 if len(v.mao) == 3 else 13)*delta

    if not v.mesa:
        adversarios = [j for j in JOGADORES if (j == a) != ataca]
        def abrir(c):
            n = c[1]
            risco = max(risco_corte(n, j) for j in adversarios)
            puxa = n == tr and ataca and any(tr not in falhas[j] for j in adversarios) and bool(por_naipe[tr])
            if mestre(c):
                nota = 8 + 0.55*VALOR[c[0]] - risco*17
                if puxa:
                    nota += 8
                if ataca:
                    nota += ajuste(VALOR[c[0]])*0.6
                return nota
            nota = -custo(c) - 0.9*VALOR[c[0]] - risco*3
            if puxa and sum(x[1] == tr for x in v.mao) >= 4:
                nota += 5
            if not ataca and n != tr:
                nota += 6*risco_corte(n, seguinte(eu) if seguinte(eu) != a else seguinte(a))
            return nota
        c = max(opcoes, key=abrir)
        return c, ("puxar trunfo" if c[1] == tr and por_naipe[tr] and any(tr not in falhas[j] for j in adversarios) else
                   "sair com carta dominante" if mestre(c) else "saída de menor custo ou para corte")

    ultimo = len(v.mesa) == 2
    pontos = sum(VALOR[c[0]] for _, c in v.mesa)
    def avaliar_jogada(c):
        mesa = v.mesa + ((eu, c),)
        vencedor = ganhar(mesa, tr)
        nossa = (vencedor == a) == ataca
        valor = pontos + VALOR[c[0]]
        lado = 1 if nossa else -1
        # A terceira carta fecha a vaza. Em segundo lugar estima-se o risco
        # de o último jogador superar a carta atualmente vencedora.
        confianca = 1.0
        if not ultimo and (seguinte(eu) == a) != (vencedor == a):
            melhor = dict(mesa)[vencedor]
            n = melhor[1]
            superiores = sum(PESO[x] > PESO[melhor] for x in por_naipe[n])
            risco = risco_corte(mesa[0][1][1], seguinte(eu))
            if n in falhas[seguinte(eu)]:
                superiores = 0
            if n == tr and mesa[0][1][1] != tr:
                risco = 0
            confianca = max(0.1, (0.66**superiores)*(1-risco))
        nota = lado*(confianca*(valor+3) - (1-confianca)*valor*0.7)
        # Em último, gastar o ás para bater um 4 quando basta o 6
        # raramente compensa. As cargas para o parceiro mantêm o valor.
        if ultimo and vencedor == eu:
            nota -= 0.95*VALOR[c[0]]
        nota -= custo(c)*(0.85 if nossa else 0.65)
        if vencedor == a:
            nota += (1 if ataca else -1)*ajuste(valor)*confianca
        if not ataca and nossa and vencedor != eu:
            nota += 1.5  # conservar cartas de comando quando o parceiro já ganha
        return nota
    c = max(opcoes, key=avaliar_jogada)
    vencedor = ganhar(v.mesa + ((eu, c),), tr)
    if perto and ultimo:
        motivo = "ponderar alvo e valor da vaza"
    elif vencedor == eu:
        motivo = "cortar" if c[1] == tr != v.mesa[0][1][1] else "tomar a dianteira"
    elif not ataca and vencedor != a:
        motivo = "apoiar o parceiro"
    else:
        motivo = "ceder a vaza e poupar cartas"
    return c, motivo


@dataclass(frozen=True)
class VistaLicitacao:
    """Informação disponível ao licitante, sem os tetos dos outros jogadores."""
    eu: str
    nota: float
    pontos: tuple
    atual: int | None
    lider: str | None
    passagens: int
    mao: tuple = ()
    posicao: int = 0
    historico: tuple = ()


def leilao(abre, sorteado, agentes, pontos, notas, rngs, politicas=None, maos=None):
    j, b, lider, passos, historico = abre, None, None, 0, []
    hist_pub = []
    pos_map = {abre: 0, seguinte(abre): 1, seguinte(seguinte(abre)): 2}
    while True:
        minimo = 45 if b is None else b + 1
        tipo, rng = agentes[j], rngs[j]
        teto = None
        if politicas and tipo in politicas:
            mao_j = tuple(maos[j]) if maos and j in maos else ()
            vista = VistaLicitacao(
                j, max(notas[j].values()),
                tuple(pontos[x] for x in JOGADORES), b, lider, passos,
                mao=mao_j, posicao=pos_map[j], historico=tuple(hist_pub),
            )
            acao = politicas[tipo](vista)
        elif tipo in PERFIS:
            acao, teto = licitar(max(notas[j].values()), b, pontos[j],
                                 max(pontos[x] for x in JOGADORES if x != j), PERFIS[tipo])
        elif tipo == "curta":
            acao = (None if minimo > 115 or rng.random() < 0.5
                    else rng.randint(minimo, min(115, minimo+9)))
        else:
            acao = rng.choice([None] + list(range(minimo, 116)))
        historico.append(dict(jogador=j, aposta=acao, teto=teto))
        hist_pub.append((j, acao))
        if acao is None:
            passos += 1
            if b is None and passos == 3:
                return sorteado, 45, historico, True
            if b is not None and passos == 2:
                return lider, b, historico, False
        else:
            if not minimo <= acao <= 115:
                raise ValueError("Aposta ilegal")
            lider, b, passos = j, acao, 0
        j = seguinte(j)


def distribuir(chave, d):
    # Fluxos distintos para não alterar as distribuições ao trocar de agente.
    rng = random.Random(chave)
    rngs = {j: random.Random(chave+j) for j in JOGADORES}
    baralho = list(BARALHO)
    rng.shuffle(baralho)
    abre, sorteado = rng.choice(JOGADORES), rng.choice(JOGADORES)
    maos = {j: [] for j in JOGADORES}
    j = seguinte(d)
    for c in baralho[:30]:
        maos[j].append(c)
        j = seguinte(j)
    return rngs, baralho, abre, sorteado, maos


def _hook_jogo(politicas_jogo, tipo, nome):
    """Obtém um hook opcional ('escolher_trunfo', 'escolher_descartes', 'jogar')."""
    if not politicas_jogo or tipo not in politicas_jogo:
        return None
    alvo = politicas_jogo[tipo]
    if isinstance(alvo, dict):
        return alvo.get(nome)
    return getattr(alvo, nome, None)


def ronda(chave, d, pontos, agentes, politicas=None, desempate="todos", politicas_jogo=None):
    rngs, baralho, abre, sorteado, maos = distribuir(chave, d)
    iniciais = {j: tuple(m) for j, m in maos.items()}
    heuristicos = PERFIS.keys() | (politicas or {}).keys() | (politicas_jogo or {}).keys()
    notas = {j: planos(m) for j, m in iniciais.items() if agentes[j] in heuristicos}
    a, b, hist, forcada = leilao(abre, sorteado, agentes, pontos, notas, rngs, politicas, maos=iniciais)
    pontos_pub = tuple(pontos[x] for x in JOGADORES)
    leilao_pub = tuple((h["jogador"], h["aposta"]) for h in hist)
    if agentes[a] in heuristicos:
        fn_tr = _hook_jogo(politicas_jogo, agentes[a], "escolher_trunfo")
        fn_ds = _hook_jogo(politicas_jogo, agentes[a], "escolher_descartes")
        if fn_tr is not None:
            tr = fn_tr(VistaTroca(a, iniciais[a], b, None, pontos_pub, desempate, leilao_pub))
        else:
            tr = escolher_trunfo(iniciais[a])
        if fn_ds is not None:
            ds = tuple(fn_ds(VistaTroca(a, iniciais[a], b, tr, pontos_pub, desempate, leilao_pub)))
        else:
            ds = escolher_descartes(iniciais[a], tr)
    else:
        tr = rngs[a].choice(NAIPES)
        ds = tuple(rngs[a].sample(maos[a], rngs[a].randrange(4)))
    if tr not in NAIPES or len(ds) > 3 or len(set(ds)) != len(ds) or any(c not in maos[a] for c in ds):
        raise ValueError("Trunfo ou troca ilegal")
    for c in ds:
        maos[a].remove(c)
    recebidas = baralho[30:30+len(ds)]
    maos[a].extend(recebidas)
    vazas, jogadas, j, t = [], (), a, 0
    for _ in range(10):
        mesa, motivos = (), []
        for _ in range(3):
            ops = legais(maos[j], mesa)
            if agentes[j] in heuristicos:
                v = Vista(
                    j, tuple(maos[j]), a, b, tr, mesa, jogadas,
                    t, ds if j == a else (),
                    pontos=pontos_pub, desempate=desempate,
                    leilao=leilao_pub, trocas=len(ds),
                )
                fn_jogar = _hook_jogo(politicas_jogo, agentes[j], "jogar")
                c, motivo = fn_jogar(v) if fn_jogar is not None else jogar(v)
            else:
                c, motivo = rngs[j].choice(ops), "sorteio entre cartas legais"
            if c not in ops:
                raise ValueError(f"Jogada ilegal de {j}: {c}")
            maos[j].remove(c)
            mesa += ((j, c),)
            motivos.append(motivo)
            j = seguinte(j)
        jogadas += mesa
        j = ganhar(mesa, tr)
        valor = sum(VALOR[c[0]] for _, c in mesa)
        t += valor if j == a else 0
        vazas.append(dict(mesa=mesa, motivos=motivos, vencedor=j, valor=valor, total=t))
    topo = None if t == b else baralho[30+len(ds)]
    tipo, f, ganhou = resolver(b, t, topo)
    return dict(chave=chave, agentes=agentes, distribuidor=d, maos=iniciais,
                notas=notas, abertura=abre, leilao=hist, forcada=forcada,
                apostador=a, aposta=b, trunfo=tr, descarte=ds, recebidas=recebidas,
                vazas=vazas, total=t, tipo=tipo, carta=topo, final=f, ganhou=ganhou,
                premio=premio(b), antes=pontos, depois=marcar(pontos, a, b, ganhou))


def partida(seed, i, agentes, registo=None, politicas=None, desempate="todos", politicas_jogo=None):
    if desempate not in DESEMPATES:
        raise ValueError("Regra de desempate inválida")
    chave = f"{seed}/{i}"
    d = random.Random(chave).choice(JOGADORES)
    pontos, rondas = dict.fromkeys(JOGADORES, 0), []
    for r in range(1, 29):
        dados = ronda(f"{chave}/{r}", d, pontos, agentes, politicas,
                      desempate=desempate, politicas_jogo=politicas_jogo)
        if registo is not None:
            print(json.dumps(dict(versao=VERSAO, partida=i, ronda=r, **dados),
                             ensure_ascii=False), file=registo)
        rondas.append(dados)
        pontos = dados["depois"]
        vencedores = vencedores_partida(pontos, desempate)
        if vencedores:
            return vencedores, rondas
        d = seguinte(d)
    raise RuntimeError("Partida com mais de 28 rondas")


def simular(n, seed, tipos, registo=None, rodar=False, politicas=None, desempate="todos", politicas_jogo=None):
    validos = set(TIPOS) | (politicas or {}).keys() | (politicas_jogo or {}).keys()
    if n < 1 or len(tipos) != 3 or any(t not in validos for t in tipos):
        raise ValueError("Indique um número positivo de partidas e três políticas válidas.")
    if desempate not in DESEMPATES:
        raise ValueError("Regra de desempate inválida")
    resultados, tipos_ronda, trocas = Counter(), Counter(), Counter()
    ataques, ganhos, presencas, isoladas, empates = (Counter() for _ in range(5))
    apostas, forcadas = [], 0
    for i in range(1, n+1):
        for desloc in range(3 if rodar else 1):
            agentes = dict(zip(JOGADORES, tipos[desloc:]+tipos[:desloc]))
            vs, rs = partida(seed, i, agentes, registo, politicas,
                             desempate=desempate, politicas_jogo=politicas_jogo)
            resultados[vs] += 1
            presencas.update(agentes.values())
            for j in vs:
                (isoladas if len(vs) == 1 else empates)[agentes[j]] += 1
            for d in rs:
                tipo = agentes[d["apostador"]]
                ataques[tipo] += 1
                ganhos[tipo] += d["ganhou"]
                tipos_ronda[d["tipo"]] += 1
                trocas[len(d["descarte"])] += 1
                apostas.append(d["aposta"])
                forcadas += d["forcada"]
    metricas = {}
    for tipo, k in presencas.items():
        metricas[tipo] = dict(presencas=k, vitorias_isoladas=isoladas[tipo],
            vitorias_partilhadas=empates[tipo],
            percentagem_com_vitoria=round(100*(isoladas[tipo]+empates[tipo])/k, 2),
            rondas_a_solo=ataques[tipo], ganhas_a_solo=ganhos[tipo],
            percentagem_a_solo=round(100*ganhos[tipo]/ataques[tipo], 2) if ataques[tipo] else None)
    resumo = dict(versao=VERSAO, python=sys.version.split()[0], seed=seed, agentes=tipos,
                  rotacao=rodar, partidas=sum(resultados.values()), rondas=len(apostas),
                  apostas_forcadas=forcadas, aposta_media=round(mean(apostas), 2),
                  resolucoes=tipos_ronda, trocas=trocas, vencedores=resultados, desempenho=metricas)
    if desempate != "todos":
        resumo["desempate"] = desempate
    return resumo


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--partidas", type=int, default=100, help="Partidas por configuração")
    p.add_argument("--agentes", nargs=3, choices=(*TIPOS, "HA-M", "HA-P0", "HA-P", "HA-DAG", "HA-P2", "HA-P2-DAG"), default=["HA"]*3, help="A, B e C")
    p.add_argument("--modelo", default=str(ROOT / "modelos" / "modelo_licitacao.json"),
                   help="Modelo de licitação para HA-P e HA-P0")
    p.add_argument("--modelo-dag", default=None,
                   help="Modelo DAG para HA-DAG e HA-P2-DAG (por defeito modelos/modelo_dag_<desempate>.json)")
    p.add_argument("--modelo-tv", default=str(ROOT / "modelos" / "modelo_tv_hap2.json"),
                   help="Modelo paramétrico P(T,v) para HA-P2 e HA-P2-DAG")
    p.add_argument("--desempate", choices=DESEMPATES, default="todos",
                   help="Regra quando dois defensores chegam a 10: todos (v1.0) ou maior pontuação")
    p.add_argument("--soma-constante", action="store_true",
                   help="Usar utilidade de soma constante (0,5 em empates) no modelo HA-P")
    p.add_argument("--rodar", action="store_true", help="Jogar também as outras duas rotações")
    p.add_argument("--seed", type=int, default=42)
    p.add_argument("--registo", help="Novo ficheiro JSONL, uma linha por ronda")
    args = p.parse_args()
    if args.partidas < 1:
        p.error("Indique pelo menos uma partida")
    politicas = {}
    if "HA-M" in args.agentes:
        from licitacao_prob import meio
        politicas["HA-M"] = meio
    if any(t in ("HA-P0", "HA-P") for t in args.agentes):
        from licitacao_prob import Modelo
        try:
            with open(args.modelo, encoding="utf-8") as f:
                politicas.update(
                    Modelo(json.load(f), desempate=args.desempate,
                           soma_constante=args.soma_constante).politicas()
                )
        except (OSError, ValueError, KeyError) as e:
            p.error(f"Modelo de licitação inválido: {e}")
    if "HA-DAG" in args.agentes:
        from dag_equilibrio import AgenteDAG
        dag_path = args.modelo_dag or str(ROOT / "modelos" / f"modelo_dag_{args.desempate}.json")
        try:
            with open(dag_path, encoding="utf-8") as f:
                politicas["HA-DAG"] = AgenteDAG(json.load(f)).decidir
        except (OSError, ValueError, KeyError) as e:
            p.error(f"Modelo DAG inválido: {e}")
    if "HA-P2" in args.agentes:
        from modelo_tv import AgenteHAP2Base
        try:
            with open(args.modelo_tv, encoding="utf-8") as ftv, open(args.modelo, encoding="utf-8") as fm:
                politicas["HA-P2"] = AgenteHAP2Base(
                    json.load(ftv), json.load(fm),
                    desempate=args.desempate, soma_constante=args.soma_constante,
                ).decidir
        except (OSError, ValueError, KeyError) as e:
            p.error(f"Modelo P(T,v) inválido: {e}")
    if "HA-P2-DAG" in args.agentes:
        from modelo_tv import AgenteHAP2DAG
        dag_path = args.modelo_dag or str(ROOT / "modelos" / f"modelo_dag_{args.desempate}.json")
        try:
            with open(args.modelo_tv, encoding="utf-8") as ftv, open(dag_path, encoding="utf-8") as fd:
                politicas["HA-P2-DAG"] = AgenteHAP2DAG(json.load(ftv), json.load(fd)).decidir
        except (OSError, ValueError, KeyError) as e:
            p.error(f"Modelo HA-P2-DAG inválido: {e}")
    if args.registo:
        try:
            with open(args.registo, "x", encoding="utf-8") as f:
                resumo = simular(args.partidas, args.seed, args.agentes, f, args.rodar, politicas,
                                 desempate=args.desempate)
        except FileExistsError:
            p.error("O registo já existe. Escolha um nome novo.")
    else:
        resumo = simular(args.partidas, args.seed, args.agentes, rodar=args.rodar, politicas=politicas,
                         desempate=args.desempate)
    if politicas:
        resumo["versao_licitacao"] = "1.2"
        if any(t in ("HA-P0", "HA-P") for t in args.agentes):
            resumo["modelo_licitacao"] = args.modelo
    print(json.dumps(resumo, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
