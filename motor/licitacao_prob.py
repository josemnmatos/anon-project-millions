"""Modelo experimental de licitação por probabilidade e valor da partida."""
import sys
from collections import Counter, defaultdict
from functools import lru_cache
from math import exp
from pathlib import Path

if str(Path(__file__).resolve().parent) not in sys.path:
    sys.path.insert(0, str(Path(__file__).resolve().parent))

from sueca_ha import DESEMPATES, JOGADORES, LIMIARES, premio, licitar, PerfilLicitacao

MEIO = PerfilLicitacao(5, 4)
PERFIS = ("HA-B", "HA-C", "HA-M", "HA-P0", "HA-P")


def meio(vista):
    eu = JOGADORES.index(vista.eu)
    meus = vista.pontos[eu]
    rival = max(vista.pontos[i] for i in range(3) if i != eu)
    return licitar(vista.nota, vista.atual, meus, rival, MEIO)[0]


def sigmoide(x):
    if x >= 0:
        return 1 / (1 + exp(-x))
    z = exp(x)
    return z / (1 + z)


def atributos(nota, aposta):
    return (1, (nota - 55) / 15, (aposta - 55) / 15)


def probabilidade(coef, nota, aposta):
    return sigmoide(sum(c * x for c, x in zip(coef, atributos(nota, aposta))))


def ajustar(amostras):
    """Regressão logística em dados de contratos atribuídos experimentalmente."""
    contagens = defaultdict(Counter)
    for nota, aposta, ganhou in amostras:
        contagens[nota, aposta][int(ganhou)] += 1
    linhas = [(atributos(n, b), c[1], c.total()) for (n, b), c in contagens.items()]
    coef = [0.0, 0.0, 0.0]
    n = len(amostras)
    for _ in range(400):
        grad = [0.0, 0.0, 0.0]
        for xs, ganhos, total in linhas:
            erro = ganhos - total * sigmoide(sum(c*x for c, x in zip(coef, xs)))
            for i, x in enumerate(xs):
                grad[i] += x * erro
        coef = [c + 0.35*g/n for c, g in zip(coef, grad)]
    return coef


def classe_nota(nota):
    return int(nota // 5)


def estado(pontos, apostador, escalão, ganhou):
    return tuple(p + escalão * ((j == apostador) == ganhou) for j, p in enumerate(pontos))


class Modelo:
    def __init__(self, dados, desempate="todos", soma_constante=False):
        if desempate not in DESEMPATES:
            raise ValueError("Regra de desempate inválida")
        self.desempate = desempate
        self.soma_constante = bool(soma_constante)
        self.coef = dados['coeficientes']
        self.transicoes = dados['transicoes']
        self.observacoes_defesa = dados['defesa']
        self.observacoes_abertura = dados['abertura']
        self.valor = lru_cache(None)(self._valor)
        self.q = lru_cache(None)(self._q)
        self.distribuicao_abertura = lru_cache(None)(self._distribuicao_abertura)

    def prob(self, nota, aposta):
        return probabilidade(self.coef, nota, aposta)

    def v(self, pontos):
        return self.valor((pontos[0], *sorted(pontos[1:])))

    def _valor(self, pontos):
        topo = max(pontos)
        if topo >= 10:
            if self.desempate == "maior":
                ganhei = pontos[0] == topo
                vencedores = sum(1 for p in pontos if p == topo)
            else:
                ganhei = pontos[0] >= 10
                vencedores = sum(1 for p in pontos if p >= 10)
            if not ganhei:
                return 0.0
            return (1.0 / vencedores) if self.soma_constante else 1.0
        return sum(freq / 3 * self.v(estado(pontos, j, premio, ganhou))
                   for premio, ganhou, freq in self.transicoes for j in range(3))

    def _q(self, nota_classe, escalão):
        """Sucesso do líder estimado a partir de contratos naturais de desenvolvimento."""
        n_total = g_total = n_local = g_local = 0.0
        for nota, p, ganhou, n in self.observacoes_defesa:
            dist = abs(p - escalão)
            if dist > 1:
                continue
            peso = 1 if dist == 0 else 0.25
            n_total += peso * n
            g_total += peso * n * ganhou
            peso *= max(0, 1 - abs(nota - nota_classe) / 3)
            n_local += peso * n
            g_local += peso * n * ganhou
        prior = (g_total + 10 * 0.60) / (n_total + 10)
        return (g_local + 20 * prior) / (n_local + 20)

    def _distribuicao_abertura(self, nota_classe, passagens):
        global_, local = Counter(), Counter()
        for nota, passos, eu_aposto, p, ganhou, n in self.observacoes_abertura:
            if passos != passagens:
                continue
            chave = (eu_aposto, p, ganhou)
            global_[chave] += n
            peso = max(0, 1 - abs(nota - nota_classe) / 3)
            local[chave] += peso * n
        if not global_:
            raise ValueError('Faltam observações para a abertura')
        for chave, n in global_.items():
            local[chave] += 20 * n / global_.total()
        return {k: n / local.total() for k, n in local.items()}

    def valor_passar(self, pontos, nota, atual, lider, passos):
        if atual is not None:
            p = premio(atual)
            q = self.q(classe_nota(nota), p)
            return q * self.v(estado(pontos, lider, p, True)) + (1-q) * self.v(estado(pontos, lider, p, False))
        valor = 0.0
        for (eu_aposto, p, ganhou), freq in self.distribuicao_abertura(classe_nota(nota), passos).items():
            if eu_aposto:
                valor += freq * self.v(estado(pontos, 0, p, ganhou))
            else:
                valor += freq / 2 * sum(self.v(estado(pontos, j, p, ganhou)) for j in (1, 2))
        return valor

    def limiar(self, pontos, aposta, valor_passar):
        p = premio(aposta)
        ganhar = self.v(estado(pontos, 0, p, True))
        perder = self.v(estado(pontos, 0, p, False))
        if abs(ganhar - perder) < 1e-12:
            return None
        return (valor_passar - perder) / (ganhar - perder)

    def decidir(self, vista, marcador=True):
        minimo = 45 if vista.atual is None else vista.atual + 1
        if minimo > 115:
            return None
        eu = JOGADORES.index(vista.eu)
        ordem = [eu] + [j for j in range(3) if j != eu]
        pontos = tuple(vista.pontos[j] for j in ordem) if marcador else (0, 0, 0)
        lider = None if vista.lider is None else ordem.index(JOGADORES.index(vista.lider))
        melhor = self.valor_passar(pontos, vista.nota, vista.atual, lider, vista.passagens)
        aposta = None
        for b in sorted({minimo, *(b for b in LIMIARES if b >= minimo)}):
            p = self.prob(vista.nota, b)
            valor = p * self.v(estado(pontos, 0, premio(b), True)) + (1-p) * self.v(estado(pontos, 0, premio(b), False))
            if valor > melhor + 1e-12:
                melhor, aposta = valor, b
        return aposta

    def politicas(self):
        return {"HA-M": meio, "HA-P0": lambda v: self.decidir(v, marcador=False), "HA-P": self.decidir}
