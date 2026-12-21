"""Modelo paramétrico elegante P(T, v | x, H_leilão) em biblioteca padrão (Exp. 2.2 / HA-P2).

Substitui a regressão logística escalar p(N, B) por apenas 24 coeficientes transparentes
(12 para a média E[T] e 12 para o desvio-padrão log Std[T] de uma Gaussiana discreta em
0..120) combinados com o prior hipergeométrico exato P(v) das 30 cartas não vistas (0
parâmetros treinados) e a convolução analítica exata da regra Bullseye / Lucky / Unlucky.

Mantém estritamente a fronteira de informação privada (DEC-01) e inferência 100% em
biblioteca padrão do Python (DEC-03).
"""
import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(Path(__file__).resolve().parent) not in sys.path:
    sys.path.insert(0, str(Path(__file__).resolve().parent))

import sueca_ha as s
from dag_equilibrio import AgenteDAG, canonico_com_ordem, decidir_dag
from licitacao_prob import Modelo, estado

VALORES_TOPO = (0, 2, 3, 4, 10, 11)
TOTAL_NO_BARALHO = (20, 4, 4, 4, 4, 4)
V_TO_IDX = {0: 0, 2: 1, 3: 2, 4: 3, 10: 4, 11: 5}

NOMES_FEATURES = (
    "intercepto",
    "nota_norm",
    "k_tr_norm",
    "pts_tr_norm",
    "pts_mao_norm",
    "n_falhas_norm",
    "n_ases_lat_norm",
    "k_desc_norm",
    "pos_norm",
    "n_pass_ini_norm",
    "disputada",
    "max_ap_rival_norm",
)
N_FEATURES = len(NOMES_FEATURES)


def extrair_features(mao, nota, posicao=0, historico=(), eu="A"):
    """Extrai 12 atributos interpretáveis (mão própria + contexto público) e P(v) exato.

    Estritamente privado: utiliza apenas as 10 cartas próprias `mao` e os lances públicos
    `(jogador, aposta)` sem qualquer acesso a cartas ocultas ou tetos adversários.
    """
    if len(mao) != 10:
        raise ValueError(f"Mão inválida para extração de atributos: {len(mao)} cartas")

    tr = s.escolher_trunfo(mao)
    grupos = {n: [] for n in s.NAIPES}
    cont_v = [0, 0, 0, 0, 0, 0]
    pts_mao = 0
    for c in mao:
        grupos[c[1]].append(c[0])
        val = s.VALOR[c[0]]
        pts_mao += val
        cont_v[V_TO_IDX[val]] += 1

    tr_fs = grupos[tr]
    k_tr = len(tr_fs)
    pts_tr = sum(s.VALOR[f] for f in tr_fs)
    n_falhas = sum(1 for n, fs in grupos.items() if n != tr and not fs)
    n_ases_lat = sum(1 for n, fs in grupos.items() if n != tr and "A" in fs)
    k_desc = len(s.escolher_descartes(mao, tr))

    # Contexto público do leilão (apenas ações dos adversários != eu)
    max_ap_rival = 0
    rivais_lic = False
    rivais_pass_ini = set()
    ja_houve_lance = False
    for jog, ap in historico:
        if ap is None:
            if not ja_houve_lance and jog != eu:
                rivais_pass_ini.add(jog)
        else:
            ja_houve_lance = True
            if jog != eu:
                rivais_lic = True
                if ap > max_ap_rival:
                    max_ap_rival = ap

    feats = (
        1.0,
        (nota - 55.0) / 15.0,
        (k_tr - 3.0) / 2.0,
        pts_tr / 25.0,
        (pts_mao - 30.0) / 15.0,
        n_falhas / 2.0,
        n_ases_lat / 3.0,
        k_desc / 3.0,
        posicao / 2.0,
        len(rivais_pass_ini) / 2.0,
        1.0 if rivais_lic else 0.0,
        ((max_ap_rival - 45.0) / 30.0) if rivais_lic else 0.0,
    )

    # Prior hipergeométrico exato para o valor da carta do topo v nas 30 cartas não vistas
    p_v = tuple((TOTAL_NO_BARALHO[i] - cont_v[i]) / 30.0 for i in range(6))
    return feats, p_v


def distribuicao_normal_discreta(mu, sigma):
    """Distribuição discreta P(T = t) em t in {0..120} a partir de N(mu, sigma^2)."""
    inv_2s2 = -0.5 / (sigma * sigma)
    pesos = [math.exp((t - mu) * (t - mu) * inv_2s2) for t in range(121)]
    tot = math.fsum(pesos)
    inv = 1.0 / tot
    return [w * inv for w in pesos]


def prob_cumprir_de_tv(p_t_121, p_v_6, b):
    """Calcula analiticamente P(cumprir B) a partir de P(T=0..120) e P(v in {0,2,3,4,10,11}).

    Física exata:
      - t == b: Bullseye -> cumpre sempre
      - t < b:  Lucky Card -> cumpre se v >= b - t
      - t > b:  Unlucky Card -> cumpre se v <= t - b
    """
    p0, p2, p3, p4, p10, p11 = p_v_6
    c0 = p0
    c2 = c0 + p2
    c3 = c2 + p3
    c4 = c3 + p4
    c10 = c4 + p10

    # t >= b + 11 (seguro contra Ás=11) + Bullseye (t == b)
    prob = (math.fsum(p_t_121[b + 11:]) if b + 11 <= 120 else 0.0) + p_t_121[b]

    # Lucky Card (t < b)
    g2, g3, g4, g10 = 1.0 - c0, 1.0 - c2, 1.0 - c3, p10 + p11
    if b >= 1:
        prob += p_t_121[b - 1] * g2
    if b >= 2:
        prob += p_t_121[b - 2] * g2
    if b >= 3:
        prob += p_t_121[b - 3] * g3
    if b >= 4:
        prob += p_t_121[b - 4] * g4
    lo_10, hi_10 = max(0, b - 10), b - 5
    if hi_10 >= lo_10:
        prob += math.fsum(p_t_121[lo_10:hi_10 + 1]) * g10
    if b >= 11:
        prob += p_t_121[b - 11] * p11

    # Unlucky Card (t > b)
    if b + 1 <= 120:
        prob += p_t_121[b + 1] * c0
    if b + 2 <= 120:
        prob += p_t_121[b + 2] * c2
    if b + 3 <= 120:
        prob += p_t_121[b + 3] * c3
    lo_u4, hi_u4 = b + 4, min(120, b + 9)
    if hi_u4 >= lo_u4:
        prob += math.fsum(p_t_121[lo_u4:hi_u4 + 1]) * c4
    if b + 10 <= 120:
        prob += p_t_121[b + 10] * c10

    return max(0.0, min(1.0, prob))


class ModeloTV:
    """Preditor paramétrico N(mu(x,H), sigma(x,H)^2) + P(v) hipergeométrico exato."""

    def __init__(self, dados):
        self.w_mu = tuple(dados["w_mu"])
        self.w_log_sigma = tuple(dados["w_log_sigma"])
        self.sigma_min = float(dados.get("sigma_min", 6.0))
        self.sigma_max = float(dados.get("sigma_max", 35.0))

    def prever_mu_sigma(self, feats):
        mu = math.fsum(w * x for w, x in zip(self.w_mu, feats))
        log_s = math.fsum(w * x for w, x in zip(self.w_log_sigma, feats))
        sigma = max(self.sigma_min, min(self.sigma_max, math.exp(log_s)))
        return mu, sigma

    def prever_probs_features(self, feats, p_v):
        mu, sigma = self.prever_mu_sigma(feats)
        p_t = distribuicao_normal_discreta(mu, sigma)
        return tuple(prob_cumprir_de_tv(p_t, p_v, b) for b in range(45, 116))

    def prever_probs_vista(self, vista):
        feats, p_v = extrair_features(
            vista.mao, vista.nota,
            posicao=vista.posicao, historico=vista.historico, eu=vista.eu,
        )
        return self.prever_probs_features(feats, p_v)

    def prob_vista(self, vista, b):
        return self.prever_probs_vista(vista)[b - 45]


class AgenteHAP2DAG:
    """Agente HA-P2-DAG: combina P(T, v | x, H) paramétrico com V*(s) exato do DAG e anti-MAD."""

    def __init__(self, dados_tv, dados_dag):
        self.modelo_tv = ModeloTV(dados_tv)
        self.dag = AgenteDAG(dados_dag)

    def decidir(self, vista):
        minimo = 45 if vista.atual is None else vista.atual + 1
        if minimo > 115:
            return None
        if not vista.mao:
            return self.dag.decidir(vista)
        p_arr = self.modelo_tv.prever_probs_vista(vista)
        eu_orig = s.JOGADORES.index(vista.eu)
        canon, ordem = canonico_com_ordem(vista.pontos)
        pos_no_canon = [0, 0, 0]
        for k, orig_idx in enumerate(ordem):
            pos_no_canon[orig_idx] = k
        j = pos_no_canon[eu_orig]
        lider = None if vista.lider is None else pos_no_canon[s.JOGADORES.index(vista.lider)]
        return decidir_dag(
            j, vista.nota, p_arr, vista.atual, lider, vista.passagens,
            self.dag._trans(canon), self.dag.q_tab, self.dag.ab_tab,
            self.dag._anti_mad(canon), usar_anti_mad=self.dag.usar_anti_mad,
        )


class AgenteHAP2Base:
    """Ablação HA-P2 (sem DAG): P(T, v | x, H) paramétrico sobre a tabela V(s) clássica."""

    def __init__(self, dados_tv, dados_modelo_base, desempate="todos", soma_constante=True):
        self.modelo_tv = ModeloTV(dados_tv)
        self.base = Modelo(dados_modelo_base, desempate=desempate, soma_constante=soma_constante)

    def decidir(self, vista):
        minimo = 45 if vista.atual is None else vista.atual + 1
        if minimo > 115:
            return None
        if not vista.mao:
            return self.base.decidir(vista)
        p_arr = self.modelo_tv.prever_probs_vista(vista)
        eu = s.JOGADORES.index(vista.eu)
        ordem = [eu] + [j for j in range(3) if j != eu]
        pontos = tuple(vista.pontos[j] for j in ordem)
        lider = None if vista.lider is None else ordem.index(s.JOGADORES.index(vista.lider))
        melhor = self.base.valor_passar(pontos, vista.nota, vista.atual, lider, vista.passagens)
        aposta = None
        for b in sorted({minimo, *(x for x in s.LIMIARES if x >= minimo)}):
            p = p_arr[b - 45]
            pr = s.premio(b)
            val = p * self.base.v(estado(pontos, 0, pr, True)) + (1.0 - p) * self.base.v(estado(pontos, 0, pr, False))
            if val > melhor + 1e-12:
                melhor, aposta = val, b
        return aposta
