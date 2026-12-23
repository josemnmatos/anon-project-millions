"""Agente PIMC (Perfect Information Monte Carlo) consciente do marcador — Fase 2.

Python 3.10+, biblioteca padrão apenas (DEC-01, DEC-03, DEC-10).

Princípios arquiteturais:
1. Fronteira estrita de privacidade (DEC-01): consome exclusivamente `Vista` e `VistaTroca`.
2. Equidade de partida exata V*(s') do DAG (e não meros pontos de vaza T):
   - Conhece o marcador público, a regra de desempate (`todos`/`maior`) e eventual
     bónus de Bullseye (+0 na v1.0 ou +1 na App v28).
   - No dilema defensivo (ex.: 4-8-9 sob `maior`), deteta automaticamente a inversão
     de incentivos (um defensor passa a preferir a vitória do apostador).
3. Expectativa analítica exata sobre o monte restante (sem ruído de sorteio da carta
   do topo): captura diretamente contagem de Ases/Setes, Bullseye exato e risco da
   Unlucky Card.
4. Avaliação híbrida elegante:
   - Solver exato (alpha-beta 2-coligações ou Max-N com bónus Bullseye) nas últimas
     `profundidade_exata` vazas (por defeito 4 vazas = 12 cartas em jogo), com poda
     de cartas equivalentes.
   - Rollout rápido consciente de coligações nas vazas iniciais.
   - Seleção PIMC de trunfo (quando há disputa entre 2 naipes) e de descartes (top-M
     candidatos incluindo 0 trocas).
"""
import json
import random
import sys
from itertools import combinations
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(Path(__file__).resolve().parent) not in sys.path:
    sys.path.insert(0, str(Path(__file__).resolve().parent))

import sueca_ha as s
from dag_equilibrio import canonico_com_ordem, pagamento_terminal
from licitacao_prob import estado

_JOG_IDX = {j: i for i, j in enumerate(s.JOGADORES)}
_VALOR_CARTA = {c: s.VALOR[c[0]] for c in s.BARALHO}
_PESO_CARTA = s.PESO
_NAIPE_CARTA = {c: c[1] for c in s.BARALHO}
_SEGUINTE_IDX = (1, 2, 0)


# ---------------------------------------------------------------------------
# 1. Equidade de partida V*(s') e avaliação analítica do monte
# ---------------------------------------------------------------------------

def carregar_valores_dag(dados_dag):
    """Converte o dicionário JSON de `modelo_dag_*.json` para mapa {(a,b,c): (v0,v1,v2)}."""
    out = {}
    for k, vals in dados_dag["valores"].items():
        if isinstance(k, str):
            chave = tuple(int(x) for x in k.split("-"))
        else:
            chave = tuple(k)
        out[chave] = (float(vals[0]), float(vals[1]), float(vals[2]))
    return out


def equidade_estado(pts, valores_dag, desempate="maior", soma_constante=True, regras=None):
    """Devolve o vetor (v0, v1, v2) para qualquer marcador `pts` (terminal ou não)."""
    if regras is not None:
        from regras import pagamento_terminal_regra
        term = pagamento_terminal_regra(pts, regras, soma_constante)
        if term is not None:
            return term
        # Em prolongamento com empate no topo >= meta, reduzir por simetria para (meta-1, meta-1, ...)
        if regras.desempate in ("prolongamento", "morte_subita") and max(pts) >= regras.meta:
            topo = max(pts)
            delta = topo - (regras.meta - 1)
            pts_eff = tuple(max(0, p - delta) for p in pts)
            canon, ordem = canonico_com_ordem(pts_eff)
        else:
            canon, ordem = canonico_com_ordem(pts)
        vc = valores_dag[canon]
    else:
        term = pagamento_terminal(pts, desempate, soma_constante)
        if term is not None:
            return term
        canon, ordem = canonico_com_ordem(pts)
        vc = valores_dag[canon]
    res = [0.0, 0.0, 0.0]
    for k, orig in enumerate(ordem):
        res[orig] = vc[k]
    return (res[0], res[1], res[2])


def payoffs_ronda(pontos, apostador_idx, aposta, valores_dag,
                  desempate="maior", soma_constante=True, bonus_bullseye=0, regras=None):
    """Calcula os três vetores de equidade de partida: (u_win, u_bull, u_lose)."""
    if regras is not None:
        from regras import premios_ronda
        r_atk, r_dm, r_do = premios_ronda(aposta, regras, bullseye=False)
        r_bull, _, _ = premios_ronda(aposta, regras, bullseye=True)
        r_def_eff = r_dm if r_dm == r_do else 0.5 * (r_dm + r_do)
        s_win = tuple(p + (r_atk if j == apostador_idx else 0) for j, p in enumerate(pontos))
        # Se defesa assimétrica (merito0/merito1) ou morte_subita, ponderar 50/50 sobre qual defensor é MVP
        em_ms = (regras.desempate == "morte_subita" and max(pontos) >= regras.meta)
        if em_ms or r_dm != r_do:
            defs = [j for j in range(3) if j != apostador_idx]
            r_o = 0 if em_ms else r_do
            s_l1 = tuple(p + (0 if j == apostador_idx else (r_dm if j == defs[0] else r_o)) for j, p in enumerate(pontos))
            s_l2 = tuple(p + (0 if j == apostador_idx else (r_dm if j == defs[1] else r_o)) for j, p in enumerate(pontos))
            u_l1 = equidade_estado(s_l1, valores_dag, regras.desempate, soma_constante, regras=regras)
            u_l2 = equidade_estado(s_l2, valores_dag, regras.desempate, soma_constante, regras=regras)
            u_lose = tuple(0.5 * (u_l1[k] + u_l2[k]) for k in range(3))
        else:
            s_lose = tuple(p + (0 if j == apostador_idx else r_dm) for j, p in enumerate(pontos))
            u_lose = equidade_estado(s_lose, valores_dag, regras.desempate, soma_constante, regras=regras)
        u_win = equidade_estado(s_win, valores_dag, regras.desempate, soma_constante, regras=regras)
        if r_bull != r_atk:
            s_bull = tuple(p + (r_bull if j == apostador_idx else 0) for j, p in enumerate(pontos))
            u_bull = equidade_estado(s_bull, valores_dag, regras.desempate, soma_constante, regras=regras)
        else:
            u_bull = u_win
        return u_win, u_bull, u_lose

    r = s.premio(aposta)
    s_win = estado(pontos, apostador_idx, r, True)
    s_lose = estado(pontos, apostador_idx, r, False)
    u_win = equidade_estado(s_win, valores_dag, desempate, soma_constante)
    u_lose = equidade_estado(s_lose, valores_dag, desempate, soma_constante)
    if bonus_bullseye:
        s_bull = estado(pontos, apostador_idx, r + bonus_bullseye, True)
        u_bull = equidade_estado(s_bull, valores_dag, desempate, soma_constante)
    else:
        u_bull = u_win
    return u_win, u_bull, u_lose


def tabela_prob_sucesso_monte(aposta, stock_pesos, regras=None, tr=None):
    """Pré-calcula `p_win[t]` para t=0..120 dada a distribuição de cartas/valores no monte.

    `stock_pesos`: sequência de pares `(valor_carta, peso)` ou triplos `(valor_carta, eh_trunfo, peso)`.
    """
    if not stock_pesos:
        return tuple(1.0 if t >= aposta else 0.0 for t in range(121))
    unlucky_modo = regras.unlucky_modo if regras is not None else "integral"
    # Normalizar para (v, pen_unlucky, w)
    itens = []
    total_w = 0.0
    for item in stock_pesos:
        if len(item) == 3:
            v, eh_tr, w = item
        else:
            v, w = item
            eh_tr = False
        if unlucky_modo == "integral":
            pen = v
        elif unlucky_modo == "teto5":
            pen = min(v, 5)
        elif unlucky_modo == "metade":
            pen = v // 2
        elif unlucky_modo == "nao_trunfo":
            pen = 0 if eh_tr else v
        else:
            pen = 0
        itens.append((v, pen, w))
        total_w += w
    if total_w <= 0.0:
        return tuple(1.0 if t >= aposta else 0.0 for t in range(121))
    inv_w = 1.0 / total_w
    by_lucky = {}
    by_pen = {}
    for v, pen, w in itens:
        by_lucky[v] = by_lucky.get(v, 0.0) + w
        by_pen[pen] = by_pen.get(pen, 0.0) + w

    probs = [0.0] * 121
    for t in range(121):
        if t == aposta or t >= aposta + 11:
            probs[t] = 1.0
        elif t < aposta - 11:
            probs[t] = 0.0
        elif t < aposta:
            need = aposta - t
            probs[t] = sum(w for v, w in by_lucky.items() if v >= need) * inv_w
        else:
            max_p = t - aposta
            probs[t] = sum(w for p, w in by_pen.items() if p <= max_p) * inv_w
    return tuple(probs)


def pesos_monte_estimados(fora, tr, eh_apostador, n_trocas):
    """Constrói `(valor, eh_trunfo, peso)` para o topo do monte a partir das cartas fora das mãos."""
    if eh_apostador or n_trocas <= 0 or len(fora) <= n_trocas:
        return tuple((_VALOR_CARTA[c], _NAIPE_CARTA[c] == tr, 1.0) for c in fora)

    disc_w = []
    for c in fora:
        v = _VALOR_CARTA[c]
        if _NAIPE_CARTA[c] == tr or v >= 10:
            w = 0.06
        elif v > 0:
            w = 0.70
        else:
            w = 3.00
        disc_w.append(w)
    sum_dw = sum(disc_w)
    if sum_dw <= 0.0:
        return tuple((_VALOR_CARTA[c], _NAIPE_CARTA[c] == tr, 1.0) for c in fora)
    out = []
    for c, dw in zip(fora, disc_w):
        p_disc = min(0.88, n_trocas * dw / sum_dw)
        out.append((_VALOR_CARTA[c], _NAIPE_CARTA[c] == tr, max(0.05, 1.0 - p_disc)))
    return tuple(out)


# ---------------------------------------------------------------------------
# 2. Amostrador de mundos consistentes com falhas de naipe (DEC-01 estrito)
# ---------------------------------------------------------------------------

def _cartas_em_mao_esperadas(vista):
    """Calcula quantas cartas cada jogador (0, 1, 2) tem atualmente na mão."""
    vazas_feitas = len(vista.jogadas) // 3
    base = 10 - vazas_feitas
    cont = [base, base, base]
    for j, _ in vista.mesa:
        cont[_JOG_IDX[j]] -= 1
    return tuple(cont)


def amostrar_mundo(incertas, falhas_idx, eu_idx, precisa, rng):
    """Amostra uma distribuição consistente `(mao_o1, mao_o2, fora)` para os outros 2 jogadores.

    Garante sucesso determinístico mesmo quando as falhas de naipe são muito restritivas.
    """
    outros = [i for i in range(3) if i != eu_idx]
    o1, o2 = outros[0], outros[1]
    n1, n2 = precisa[o1], precisa[o2]
    f1, f2 = falhas_idx[o1], falhas_idx[o2]

    # Caminho rápido: amostragem por rejeição (acerta à 1.ª na maioria das vazas)
    pool = list(incertas)
    if not f1 and not f2:
        rng.shuffle(pool)
        return pool[:n1], pool[n1:n1 + n2], pool[n1 + n2:]

    for _ in range(8):
        rng.shuffle(pool)
        m1 = pool[:n1]
        if any(_NAIPE_CARTA[c] in f1 for c in m1):
            continue
        m2 = pool[n1:n1 + n2]
        if any(_NAIPE_CARTA[c] in f2 for c in m2):
            continue
        return m1, m2, pool[n1 + n2:]

    # Caminho exato garantido: partição em 4 baldes disjuntos
    only_o1, only_o2, both, neither = [], [], [], []
    for c in pool:
        na = _NAIPE_CARTA[c]
        ok1 = na not in f1
        ok2 = na not in f2
        if ok1 and ok2:
            both.append(c)
        elif ok1:
            only_o1.append(c)
        elif ok2:
            only_o2.append(c)
        else:
            neither.append(c)

    rng.shuffle(only_o1)
    rng.shuffle(only_o2)
    rng.shuffle(both)

    # Quantas cartas o1 pode tirar de `both` deixando pelo menos `n2` disponíveis para o2
    k1_min = max(0, n1 - len(only_o1))
    k1_max = min(n1, len(both), len(only_o2) + len(both) - n2)
    if k1_min > k1_max:
        # Fallback defensivo (nunca deve acontecer em vistas legais)
        rng.shuffle(pool)
        return pool[:n1], pool[n1:n1 + n2], pool[n1 + n2:]

    # Escolher k1_both de forma proporcional (aproximação hipergeométrica simples)
    if k1_min == k1_max:
        k1_both = k1_min
    else:
        # Amostrar aleatoriamente entre os valores viáveis ponderados pelo tamanho dos baldes
        # (equivalente a permutar o conjunto permitido de o1 até satisfazer o limite)
        elig1 = only_o1 + both
        k1_both = None
        for _ in range(12):
            sample1 = rng.sample(elig1, n1)
            cnt_both = sum(1 for c in sample1 if _NAIPE_CARTA[c] not in f2)
            if k1_min <= cnt_both <= k1_max:
                k1_both = cnt_both
                break
        if k1_both is None:
            k1_both = rng.randint(k1_min, k1_max)

    k1_only = n1 - k1_both
    m1 = only_o1[:k1_only] + both[:k1_both]
    rem_both = both[k1_both:]
    elig2 = only_o2 + rem_both
    rng.shuffle(elig2)
    m2 = elig2[:n2]
    fora = neither + only_o1[k1_only:] + elig2[n2:]
    return m1, m2, fora


# ---------------------------------------------------------------------------
# 3. Motor rápido de rollout (consciente de coligações) e solver exato de fim de jogo
# ---------------------------------------------------------------------------

def _legais_lista(mao, naipe_saida):
    if naipe_saida is None:
        return mao
    ops = [c for c in mao if _NAIPE_CARTA[c] == naipe_saida]
    return ops if ops else mao


def _ganhar_vaza_idx(m0, m1, m2, tr):
    """Devolve índice do vencedor (0..2) de uma vaza de 3 pares `(idx, carta)`."""
    j0, c0 = m0
    j1, c1 = m1
    j2, c2 = m2
    ns = _NAIPE_CARTA[c0]

    best_j = j0
    best_k = (_NAIPE_CARTA[c0] == tr, True, _PESO_CARTA[c0])

    k1 = (_NAIPE_CARTA[c1] == tr, _NAIPE_CARTA[c1] == ns, _PESO_CARTA[c1])
    if k1 > best_k:
        best_j, best_k = j1, k1

    k2 = (_NAIPE_CARTA[c2] == tr, _NAIPE_CARTA[c2] == ns, _PESO_CARTA[c2])
    if k2 > best_k:
        best_j = j2

    return best_j


def _podar_equivalentes(ops, todas_vivas):
    """Remove cartas estritamente equivalentes (mesmo naipe, mesmo valor, sem carta viva entre elas).

    Preserva 100% da otimalidade no mundo perfeito onde `todas_vivas` são as cartas
    ainda nas 3 mãos.
    """
    if len(ops) <= 1:
        return ops
    # Agrupar por naipe ordenando por peso crescente
    por_naipe = {}
    for c in ops:
        por_naipe.setdefault(_NAIPE_CARTA[c], []).append(c)

    out = []
    for n, cs in por_naipe.items():
        if len(cs) == 1:
            out.append(cs[0])
            continue
        cs.sort(key=_PESO_CARTA.__getitem__)
        # Pesos das cartas vivas deste naipe nas 3 mãos
        pesos_naipe = sorted(_PESO_CARTA[x] for x in todas_vivas if _NAIPE_CARTA[x] == n)
        pos_map = {p: idx for idx, p in enumerate(pesos_naipe)}
        out.append(cs[0])
        prev = cs[0]
        for cur in cs[1:]:
            # Equivalentes se têm o mesmo valor em pontos E são adjacentes nas cartas vivas
            if _VALOR_CARTA[cur] == _VALOR_CARTA[prev] and pos_map[_PESO_CARTA[cur]] == pos_map[_PESO_CARTA[prev]] + 1:
                continue
            out.append(cur)
            prev = cur
    return out


def _jogar_rollout_rapido(maos, j_idx, a_idx, aposta, tr, mesa, t_atual, pro_apostador,
                          p_win_tab):
    """Política heurística rápida para rollouts PIMC, consciente da coligação `pro_apostador`.

    Usa as mãos do mundo imaginado `maos` (nunca as reais — DEC-01) para detetar cartas
    dominantes e risco de corte dentro da simulação, tornando os rollouts muito mais fiéis.
    """
    mao = maos[j_idx]
    ns = _NAIPE_CARTA[mesa[0][1]] if mesa else None
    ops = _legais_lista(mao, ns)
    if len(ops) == 1:
        return ops[0]

    ataca = pro_apostador[j_idx]
    p_base = p_win_tab[t_atual]
    o1 = _SEGUINTE_IDX[j_idx]
    o2 = _SEGUINTE_IDX[o1]
    m1, m2 = maos[o1], maos[o2]

    if not mesa:
        advs = [i for i in (o1, o2) if pro_apostador[i] != ataca]
        n_tr_eu = sum(1 for x in mao if _NAIPE_CARTA[x] == tr)
        adv_tem_tr = any(_NAIPE_CARTA[x] == tr for i in advs for x in maos[i])
        best_c = ops[0]
        best_s = -1e9
        for c in ops:
            v = _VALOR_CARTA[c]
            p = _PESO_CARTA[c]
            nc = _NAIPE_CARTA[c]
            eh_tr = (nc == tr)
            # Carta mestre: nenhuma outra mão tem carta superior do mesmo naipe
            mestre = (
                all(_PESO_CARTA[x] < p for x in m1 if _NAIPE_CARTA[x] == nc)
                and all(_PESO_CARTA[x] < p for x in m2 if _NAIPE_CARTA[x] == nc)
            )
            # Risco de adversário cortar (sem este naipe e com trunfo)
            corte_adv = False
            if not eh_tr:
                for i in advs:
                    mi = maos[i]
                    if not any(_NAIPE_CARTA[x] == nc for x in mi) and any(_NAIPE_CARTA[x] == tr for x in mi):
                        corte_adv = True
                        break
            if mestre and not corte_adv:
                sc = 11.0 + 0.55 * v + (6.0 if eh_tr and ataca and adv_tem_tr else 0.0)
                if ataca:
                    sc += 22.0 * (p_win_tab[min(120, t_atual + v)] - p_base)
            else:
                sc = -0.75 * v - 0.12 * p - (3.5 if eh_tr else 0.0) - (9.0 if corte_adv and v >= 4 else 0.0)
                if eh_tr and ataca and adv_tem_tr and n_tr_eu >= 4:
                    sc += 5.0
            if sc > best_s:
                best_s, best_c = sc, c
        return best_c

    ultimo = len(mesa) == 2
    pts_mesa = sum(_VALOR_CARTA[c] for _, c in mesa)
    best_c = ops[0]
    best_s = -1e9
    for c in ops:
        v = _VALOR_CARTA[c]
        if ultimo:
            venc = _ganhar_vaza_idx(mesa[0], mesa[1], (j_idx, c), tr)
            conf = 1.0
        else:
            j0, c0 = mesa[0]
            k0 = (_NAIPE_CARTA[c0] == tr, True, _PESO_CARTA[c0])
            k1 = (_NAIPE_CARTA[c] == tr, _NAIPE_CARTA[c] == ns, _PESO_CARTA[c])
            if k1 > k0:
                venc, mel_c = j_idx, c
            else:
                venc, mel_c = j0, c0
            # Verificar se o 3.º jogador (`o1`, que ainda vai jogar) consegue bater `mel_c`
            mel_k = (_NAIPE_CARTA[mel_c] == tr, _NAIPE_CARTA[mel_c] == ns, _PESO_CARTA[mel_c])
            ops3 = _legais_lista(m1, ns)
            pode_bater = any((_NAIPE_CARTA[x] == tr, _NAIPE_CARTA[x] == ns, _PESO_CARTA[x]) > mel_k for x in ops3)
            if not pode_bater:
                conf = 1.0
            elif pro_apostador[o1] == pro_apostador[venc]:
                conf = 0.90
            else:
                conf = 0.25

        nossa = (venc == a_idx) == ataca
        val_vaza = pts_mesa + v
        sc = (1.0 if nossa else -1.0) * (conf * (val_vaza + 2.5) - (1.0 - conf) * val_vaza * 0.6)
        if ultimo and venc == j_idx:
            sc -= 0.9 * v
        sc -= (0.65 if nossa else 0.50) * (v + (4.0 if _NAIPE_CARTA[c] == tr else 0.0))

        if venc == a_idx:
            delta_p = p_win_tab[min(120, t_atual + val_vaza)] - p_base
            sc += (1.0 if ataca else -1.0) * 32.0 * delta_p * conf
        if not ataca and venc != a_idx and venc != j_idx:
            sc += 1.5
        if sc > best_s:
            best_s, best_c = sc, c
    return best_c


def _resolver_exato_2colig(maos, j_idx, a_idx, tr, mesa, t_atual,
                           eh_max, p_win_tab, memo, alpha, beta):
    """Alpha-beta exato para jogo de 2 coligações (Maximizar vs Minimizar P(apostador ganha)).

    Funciona exatamente tanto no jogo normal (A vs B+C) como no dilema 4-8-9 (A+B vs C)!
    """
    if not maos[0] and not maos[1] and not maos[2]:
        return p_win_tab[t_atual]

    alpha_orig = alpha
    beta_orig = beta
    usar_cache = len(mesa) == 0
    if usar_cache:
        chave = (j_idx, t_atual, maos[0], maos[1], maos[2])
        cached = memo.get(chave)
        if cached is not None:
            flag, val_c = cached
            if flag == 0:
                return val_c
            if flag == 1 and val_c > alpha:
                alpha = val_c
            elif flag == -1 and val_c < beta:
                beta = val_c
            if alpha >= beta - 1e-12:
                return val_c

    mao_j = maos[j_idx]
    ns = _NAIPE_CARTA[mesa[0][1]] if mesa else None
    ops = _legais_lista(mao_j, ns)
    if len(ops) > 1:
        ops = _podar_equivalentes(ops, maos[0] + maos[1] + maos[2])

    maximizar = eh_max[j_idx]
    if len(ops) > 1:
        ops = sorted(ops, key=lambda c: (_NAIPE_CARTA[c] == tr, _VALOR_CARTA[c]), reverse=maximizar)

    if maximizar:
        melhor = -1.0
        for c in ops:
            nova_mao = tuple(x for x in mao_j if x != c)
            novas_maos = (
                nova_mao if j_idx == 0 else maos[0],
                nova_mao if j_idx == 1 else maos[1],
                nova_mao if j_idx == 2 else maos[2],
            )
            if len(mesa) == 2:
                venc = _ganhar_vaza_idx(mesa[0], mesa[1], (j_idx, c), tr)
                t_prox = t_atual + (_VALOR_CARTA[mesa[0][1]] + _VALOR_CARTA[mesa[1][1]] + _VALOR_CARTA[c] if venc == a_idx else 0)
                val = _resolver_exato_2colig(novas_maos, venc, a_idx, tr, (), t_prox,
                                             eh_max, p_win_tab, memo, alpha, beta)
            else:
                val = _resolver_exato_2colig(novas_maos, _SEGUINTE_IDX[j_idx], a_idx, tr,
                                             mesa + ((j_idx, c),), t_atual,
                                             eh_max, p_win_tab, memo, alpha, beta)
            if val > melhor:
                melhor = val
            if melhor > alpha:
                alpha = melhor
            if alpha >= beta - 1e-12:
                break
    else:
        melhor = 2.0
        for c in ops:
            nova_mao = tuple(x for x in mao_j if x != c)
            novas_maos = (
                nova_mao if j_idx == 0 else maos[0],
                nova_mao if j_idx == 1 else maos[1],
                nova_mao if j_idx == 2 else maos[2],
            )
            if len(mesa) == 2:
                venc = _ganhar_vaza_idx(mesa[0], mesa[1], (j_idx, c), tr)
                t_prox = t_atual + (_VALOR_CARTA[mesa[0][1]] + _VALOR_CARTA[mesa[1][1]] + _VALOR_CARTA[c] if venc == a_idx else 0)
                val = _resolver_exato_2colig(novas_maos, venc, a_idx, tr, (), t_prox,
                                             eh_max, p_win_tab, memo, alpha, beta)
            else:
                val = _resolver_exato_2colig(novas_maos, _SEGUINTE_IDX[j_idx], a_idx, tr,
                                             mesa + ((j_idx, c),), t_atual,
                                             eh_max, p_win_tab, memo, alpha, beta)
            if val < melhor:
                melhor = val
            if melhor < beta:
                beta = melhor
            if alpha >= beta - 1e-12:
                break

    if usar_cache:
        if melhor <= alpha_orig:
            memo[chave] = (-1, melhor)
        elif melhor >= beta_orig:
            memo[chave] = (1, melhor)
        else:
            memo[chave] = (0, melhor)
    return melhor


def _resolver_exato_maxn(maos, j_idx, a_idx, aposta, tr, mesa, t_atual,
                         u_win, u_bull, u_lose, p_win_tab, memo):
    """Max-N exato de 3 jogadores quando existe bónus de Bullseye (3 níveis de payoff)."""
    if not maos[0] and not maos[1] and not maos[2]:
        if t_atual == aposta:
            return u_bull
        pw = p_win_tab[t_atual]
        return (
            pw * u_win[0] + (1.0 - pw) * u_lose[0],
            pw * u_win[1] + (1.0 - pw) * u_lose[1],
            pw * u_win[2] + (1.0 - pw) * u_lose[2],
        )

    usar_cache = len(mesa) == 0
    if usar_cache:
        chave = (j_idx, t_atual, maos[0], maos[1], maos[2])
        cached = memo.get(chave)
        if cached is not None:
            return cached

    mao_j = maos[j_idx]
    ns = _NAIPE_CARTA[mesa[0][1]] if mesa else None
    ops = _legais_lista(mao_j, ns)
    if len(ops) > 1:
        ops = _podar_equivalentes(ops, maos[0] + maos[1] + maos[2])

    melhor_vec = None
    melhor_u = -1.0
    for c in ops:
        nova_mao = tuple(x for x in mao_j if x != c)
        novas_maos = (
            nova_mao if j_idx == 0 else maos[0],
            nova_mao if j_idx == 1 else maos[1],
            nova_mao if j_idx == 2 else maos[2],
        )
        if len(mesa) == 2:
            venc = _ganhar_vaza_idx(mesa[0], mesa[1], (j_idx, c), tr)
            t_prox = t_atual + (_VALOR_CARTA[mesa[0][1]] + _VALOR_CARTA[mesa[1][1]] + _VALOR_CARTA[c] if venc == a_idx else 0)
            vec = _resolver_exato_maxn(novas_maos, venc, a_idx, aposta, tr, (), t_prox,
                                       u_win, u_bull, u_lose, p_win_tab, memo)
        else:
            vec = _resolver_exato_maxn(novas_maos, _SEGUINTE_IDX[j_idx], a_idx, aposta, tr,
                                       mesa + ((j_idx, c),), t_atual,
                                       u_win, u_bull, u_lose, p_win_tab, memo)
        if vec[j_idx] > melhor_u:
            melhor_u = vec[j_idx]
            melhor_vec = vec

    if usar_cache:
        memo[chave] = melhor_vec
    return melhor_vec


def _simular_mundo_hibrido(maos_list, j_idx, a_idx, aposta, tr, mesa, t_atual,
                           u_win, u_bull, u_lose, pro_apostador, p_win_tab,
                           profundidade_exata, usar_maxn, u_tab_2colig=None):
    """Simula o resto da ronda num mundo perfeito: rollout até `profundidade_exata`, depois exato."""
    maos = [list(m) for m in maos_list]
    cur_j = j_idx
    cur_mesa = list(mesa)
    cur_t = t_atual

    while True:
        vazas_rest = max(len(maos[0]), len(maos[1]), len(maos[2]))
        if vazas_rest == 0:
            if cur_t == aposta:
                return u_bull
            pw = p_win_tab[cur_t]
            return (
                pw * u_win[0] + (1.0 - pw) * u_lose[0],
                pw * u_win[1] + (1.0 - pw) * u_lose[1],
                pw * u_win[2] + (1.0 - pw) * u_lose[2],
            )
        if vazas_rest <= profundidade_exata:
            maos_tup = (tuple(sorted(maos[0])), tuple(sorted(maos[1])), tuple(sorted(maos[2])))
            mesa_tup = tuple(cur_mesa)
            if usar_maxn:
                return _resolver_exato_maxn(
                    maos_tup, cur_j, a_idx, aposta, tr, mesa_tup, cur_t,
                    u_win, u_bull, u_lose, p_win_tab, {},
                )
            if u_tab_2colig is not None:
                # 2 coligações com bónus Bullseye (jogo de soma constante: u_def = (1 - u_atk)/2)
                val_a = _resolver_exato_2colig(
                    maos_tup, cur_j, a_idx, tr, mesa_tup, cur_t,
                    pro_apostador, u_tab_2colig, {}, -1.0, 2.0,
                )
                rest = 0.5 * (1.0 - val_a)
                return tuple(val_a if k == a_idx else rest for k in range(3))
            pw = _resolver_exato_2colig(
                maos_tup, cur_j, a_idx, tr, mesa_tup, cur_t,
                pro_apostador, p_win_tab, {}, -1.0, 2.0,
            )
            return (
                pw * u_win[0] + (1.0 - pw) * u_lose[0],
                pw * u_win[1] + (1.0 - pw) * u_lose[1],
                pw * u_win[2] + (1.0 - pw) * u_lose[2],
            )

        c = _jogar_rollout_rapido(
            maos, cur_j, a_idx, aposta, tr, cur_mesa, cur_t,
            pro_apostador, p_win_tab,
        )
        maos[cur_j].remove(c)
        cur_mesa.append((cur_j, c))
        if len(cur_mesa) == 3:
            venc = _ganhar_vaza_idx(cur_mesa[0], cur_mesa[1], cur_mesa[2], tr)
            if venc == a_idx:
                cur_t += _VALOR_CARTA[cur_mesa[0][1]] + _VALOR_CARTA[cur_mesa[1][1]] + _VALOR_CARTA[cur_mesa[2][1]]
            cur_mesa = []
            cur_j = venc
        else:
            cur_j = _SEGUINTE_IDX[cur_j]


# ---------------------------------------------------------------------------
# 4. Candidatos de descartes para PIMC de troca
# ---------------------------------------------------------------------------

def _candidatos_descartes(mao, tr, max_candidatos=8):
    """Devolve os top `max_candidatos` subconjuntos de descartes (0..3 cartas), sempre incluindo ()."""
    cont = {n: 0 for n in s.NAIPES}
    for c in mao:
        cont[c[1]] += 1
    ganhos = {}
    for c in mao:
        f, n = c[0], c[1]
        if n == tr or f == "A":
            ganhos[c] = -20.0
        elif f == "7":
            ganhos[c] = -9.0
        elif f == "K":
            ganhos[c] = -1.6 if ("A" + n in mao or "7" + n in mao) else -0.5
        elif f in ("J", "Q"):
            ganhos[c] = 0.4 if cont[n] < 3 else 0.1
        else:
            ganhos[c] = 2.5 - 0.12 * s.PESO[c]
    ajust = {}
    for n in s.NAIPES:
        if n == tr:
            continue
        num = cont[n]
        for qtd in range(1, min(3, num) + 1):
            if qtd == num:
                ajust[n, qtd] = 3.4
            elif num - qtd == 1 and "7" + n in mao and "A" + n not in mao:
                ajust[n, qtd] = -2.3
            else:
                ajust[n, qtd] = 0.0

    melhores_por_k = {0: [(0.0, ())], 1: [], 2: [], 3: []}
    for k in (1, 2, 3):
        for ds in combinations(mao, k):
            g = -0.35 * k + sum(ganhos[c] for c in ds)
            por_n = {}
            for c in ds:
                por_n[c[1]] = por_n.get(c[1], 0) + 1
            g += sum(ajust.get(par, 0.0) for par in por_n.items())
            melhores_por_k[k].append((g, ds))
        melhores_por_k[k].sort(key=lambda x: x[0], reverse=True)

    # Sempre incluir 0 trocas + melhor de cada k + top globais até max_candidatos
    vistos = {()}
    escolhidos = [()]
    for k in (3, 2, 1):
        if melhores_por_k[k]:
            ds = melhores_por_k[k][0][1]
            if ds not in vistos:
                vistos.add(ds)
                escolhidos.append(ds)
    todos = sorted(
        melhores_por_k[1] + melhores_por_k[2] + melhores_por_k[3],
        key=lambda x: x[0],
        reverse=True,
    )
    for _, ds in todos:
        if len(escolhidos) >= max_candidatos:
            break
        if ds not in vistos:
            vistos.add(ds)
            escolhidos.append(ds)
    return escolhidos


# ---------------------------------------------------------------------------
# 5. Classe principal AgentePIMC (compatível com `politicas_jogo` de sueca_ha.py)
# ---------------------------------------------------------------------------

class AgentePIMC:
    """Agente de jogo da carta (trunfo, descartes e vazas) por PIMC consciente do marcador.

    Interface direta para `politicas_jogo` em `sueca_ha.ronda / partida / simular`.
    """

    def __init__(
        self,
        valores_dag,
        desempate="maior",
        soma_constante=True,
        k_vaza=24,
        k_fim=32,
        k_troca=48,
        profundidade_exata=3,
        profundidade_rollout=0,
        bonus_bullseye=0,
        usar_pimc_troca=True,
        usar_pimc_trunfo=True,
        max_candidatos_troca=6,
        seed=2050,
        regras=None,
    ):
        self.valores_dag = (
            carregar_valores_dag(valores_dag)
            if isinstance(valores_dag, dict) and "valores" in valores_dag
            else valores_dag
        )
        self.regras = regras
        self.desempate = regras.desempate if regras is not None else desempate
        self.soma_constante = bool(soma_constante)
        self.k_vaza = int(k_vaza)
        self.k_fim = int(k_fim)
        self.k_troca = int(k_troca)
        self.profundidade_exata = int(profundidade_exata)
        self.profundidade_rollout = int(profundidade_rollout)
        self.bonus_bullseye = int(regras.bonus_bullseye if regras is not None else bonus_bullseye)
        self.usar_pimc_troca = bool(usar_pimc_troca)
        self.usar_pimc_trunfo = bool(usar_pimc_trunfo)
        self.max_candidatos_troca = int(max_candidatos_troca)
        self.rng = random.Random(seed)

    def _payoffs_e_coligacao(self, pontos, a_idx, aposta, desempate):
        u_win, u_bull, u_lose = payoffs_ronda(
            pontos, a_idx, aposta, self.valores_dag,
            desempate=desempate,
            soma_constante=self.soma_constante,
            bonus_bullseye=self.bonus_bullseye,
            regras=self.regras,
        )
        # Cada jogador é pro-apostador se ganhar vale estritamente mais que perder
        # (em empate exato de utilidade, o apostador ainda prefere ganhar e defensores perder)
        pro = []
        for j in range(3):
            diff = u_win[j] - u_lose[j]
            if abs(diff) < 1e-12:
                pro.append(j == a_idx)
            else:
                pro.append(diff > 0.0)
        tem_bull_extra = (
            self.bonus_bullseye > 0
            and any(abs(u_bull[j] - u_win[j]) > 1e-12 for j in range(3))
        )
        # Se ambos os defensores forem anti-apostador e partilharem a mesma ordenação
        # (u_bull <= u_win <= u_lose, ex.: estados simétricos ou sem dilema), podemos usar
        # alpha-beta exato sobre u_atk(t) em vez de Max-N (10-30x mais rápido e 100% exato!).
        defs = [j for j in range(3) if j != a_idx]
        bull_2colig = (
            tem_bull_extra
            and self.soma_constante
            and pro[a_idx]
            and (not pro[defs[0]]) and (not pro[defs[1]])
            and abs(u_win[defs[0]] - u_win[defs[1]]) < 1e-9
            and abs(u_bull[defs[0]] - u_bull[defs[1]]) < 1e-9
            and abs(u_lose[defs[0]] - u_lose[defs[1]]) < 1e-9
            and u_bull[a_idx] >= u_win[a_idx] >= u_lose[a_idx]
        )
        usar_maxn = tem_bull_extra and (not bull_2colig)
        return u_win, u_bull, u_lose, tuple(pro), usar_maxn, bull_2colig

    @staticmethod
    def _u_tab_bullseye(aposta, a_idx, u_win, u_bull, u_lose, p_win_tab):
        ua_w, ua_b, ua_l = u_win[a_idx], u_bull[a_idx], u_lose[a_idx]
        return tuple(
            ua_b if t == aposta else (p_win_tab[t] * ua_w + (1.0 - p_win_tab[t]) * ua_l)
            for t in range(121)
        )

    def escolher_trunfo(self, vista_troca):
        """Escolhe o naipe de trunfo; usa PIMC se os 2 melhores naipes estiverem próximos."""
        notas = s.planos(vista_troca.mao)
        ordenados = sorted(s.NAIPES, key=notas.__getitem__, reverse=True)
        if not self.usar_pimc_trunfo or (notas[ordenados[0]] - notas[ordenados[1]]) >= 8.0:
            return ordenados[0]

        eu_idx = _JOG_IDX[vista_troca.eu]
        desempate = vista_troca.desempate or self.desempate
        u_win, u_bull, u_lose, pro, usar_maxn, bull_2colig = self._payoffs_e_coligacao(
            vista_troca.pontos, eu_idx, vista_troca.aposta, desempate,
        )
        restantes = [c for c in s.BARALHO if c not in vista_troca.mao]
        candidatos = ordenados[:2]
        # Pré-calcular melhores descartes heurísticos por naipe candidato
        ds_por_tr = {tr: s.escolher_descartes(vista_troca.mao, tr) for tr in candidatos}
        somas = {tr: 0.0 for tr in candidatos}

        for _ in range(self.k_troca):
            pool = restantes[:]
            self.rng.shuffle(pool)
            o1_m = pool[:10]
            o2_m = pool[10:20]
            monte = pool[20:]
            outros = [i for i in range(3) if i != eu_idx]
            for tr in candidatos:
                ds = ds_por_tr[tr]
                k = len(ds)
                mao_pos = [c for c in vista_troca.mao if c not in ds] + monte[:k]
                monte_rest = monte[k:]
                p_win_tab = tabela_prob_sucesso_monte(
                    vista_troca.aposta, tuple((_VALOR_CARTA[c], 1.0) for c in monte_rest),
                )
                maos = [None, None, None]
                maos[eu_idx] = mao_pos
                maos[outros[0]] = o1_m
                maos[outros[1]] = o2_m
                vec = _simular_mundo_hibrido(
                    maos, eu_idx, eu_idx, vista_troca.aposta, tr, (), 0,
                    u_win, u_bull, u_lose, pro, p_win_tab,
                    profundidade_exata=self.profundidade_rollout,
                    usar_maxn=usar_maxn,
                )
                somas[tr] += vec[eu_idx]

        return max(candidatos, key=somas.__getitem__)

    def escolher_descartes(self, vista_troca):
        """Avalia os top-M descartes (incluindo 0 trocas) em mundos comuns por equidade DAG."""
        tr = vista_troca.tr
        if not self.usar_pimc_troca:
            return s.escolher_descartes(vista_troca.mao, tr)

        candidatos = _candidatos_descartes(vista_troca.mao, tr, self.max_candidatos_troca)
        if len(candidatos) <= 1:
            return candidatos[0]

        eu_idx = _JOG_IDX[vista_troca.eu]
        desempate = vista_troca.desempate or self.desempate
        u_win, u_bull, u_lose, pro, usar_maxn, bull_2colig = self._payoffs_e_coligacao(
            vista_troca.pontos, eu_idx, vista_troca.aposta, desempate,
        )
        restantes = [c for c in s.BARALHO if c not in vista_troca.mao]
        outros = [i for i in range(3) if i != eu_idx]
        somas = [0.0] * len(candidatos)

        for _ in range(self.k_troca):
            pool = restantes[:]
            self.rng.shuffle(pool)
            o1_m = pool[:10]
            o2_m = pool[10:20]
            monte = pool[20:]
            for idx_c, ds in enumerate(candidatos):
                k = len(ds)
                mao_pos = [c for c in vista_troca.mao if c not in ds] + monte[:k]
                monte_rest = monte[k:]
                p_win_tab = tabela_prob_sucesso_monte(
                    vista_troca.aposta, tuple((_VALOR_CARTA[c], 1.0) for c in monte_rest),
                )
                maos = [None, None, None]
                maos[eu_idx] = mao_pos
                maos[outros[0]] = o1_m
                maos[outros[1]] = o2_m
                vec = _simular_mundo_hibrido(
                    maos, eu_idx, eu_idx, vista_troca.aposta, tr, (), 0,
                    u_win, u_bull, u_lose, pro, p_win_tab,
                    profundidade_exata=self.profundidade_rollout,
                    usar_maxn=usar_maxn,
                )
                somas[idx_c] += vec[eu_idx]

        best_i = max(range(len(candidatos)), key=somas.__getitem__)
        return candidatos[best_i]

    def jogar(self, vista):
        """Escolhe a carta legal que maximiza a equidade média V*(s') nos K mundos amostrados."""
        ops = s.legais(vista.mao, vista.mesa)
        if len(ops) == 1:
            return ops[0], "única carta legal"

        eu_idx = _JOG_IDX[vista.eu]
        a_idx = _JOG_IDX[vista.apostador]
        desempate = vista.desempate or self.desempate
        u_win, u_bull, u_lose, pro, usar_maxn, bull_2colig = self._payoffs_e_coligacao(
            vista.pontos, a_idx, vista.aposta, desempate,
        )

        # Se este jogador for completamente indiferente ao resultado da ronda, usar HA
        if (abs(u_win[eu_idx] - u_lose[eu_idx]) < 1e-12
                and abs(u_bull[eu_idx] - u_lose[eu_idx]) < 1e-12):
            return s.jogar(vista)

        incertas, falhas_str = vista.memoria()
        falhas_idx = tuple(falhas_str[j] for j in s.JOGADORES)
        precisa = _cartas_em_mao_esperadas(vista)
        outros = [i for i in range(3) if i != eu_idx]
        mesa_idx = tuple((_JOG_IDX[j], c) for j, c in vista.mesa)

        vazas_rest = len(vista.mao)
        em_fim_jogo = vazas_rest <= self.profundidade_exata
        n_mundos = self.k_fim if em_fim_jogo else self.k_vaza
        prof = self.profundidade_exata if em_fim_jogo else self.profundidade_rollout
        eh_apostador = (eu_idx == a_idx)

        # Poda de equivalentes global contra TODAS as cartas não jogadas ainda
        # (seguro porque duas cartas adjacentes em TODO o pool vivo são equivalentes em todos os mundos)
        vivas_globais = vista.mao + incertas
        ops_aval = _podar_equivalentes(list(ops), vivas_globais)
        if len(ops_aval) == 1:
            return ops_aval[0], "PIMC: cartas equivalentes"

        somas = [0.0] * len(ops_aval)
        for _ in range(n_mundos):
            m1, m2, fora = amostrar_mundo(incertas, falhas_idx, eu_idx, precisa, self.rng)
            pesos_m = pesos_monte_estimados(fora, vista.tr, eh_apostador, vista.trocas)
            p_win_tab = tabela_prob_sucesso_monte(vista.aposta, pesos_m, regras=self.regras, tr=vista.tr)
            u_tab_2c = (
                self._u_tab_bullseye(vista.aposta, a_idx, u_win, u_bull, u_lose, p_win_tab)
                if bull_2colig else None
            )

            for idx_op, c in enumerate(ops_aval):
                nova_eu = [x for x in vista.mao if x != c]
                maos = [None, None, None]
                maos[eu_idx] = nova_eu
                maos[outros[0]] = m1
                maos[outros[1]] = m2

                if len(mesa_idx) == 2:
                    venc = _ganhar_vaza_idx(mesa_idx[0], mesa_idx[1], (eu_idx, c), vista.tr)
                    t_prox = vista.total + (
                        _VALOR_CARTA[mesa_idx[0][1]] + _VALOR_CARTA[mesa_idx[1][1]] + _VALOR_CARTA[c]
                        if venc == a_idx else 0
                    )
                    prox_j = venc
                    prox_mesa = ()
                else:
                    t_prox = vista.total
                    prox_j = _SEGUINTE_IDX[eu_idx]
                    prox_mesa = mesa_idx + ((eu_idx, c),)

                vec = _simular_mundo_hibrido(
                    maos, prox_j, a_idx, vista.aposta, vista.tr, prox_mesa, t_prox,
                    u_win, u_bull, u_lose, pro, p_win_tab,
                    profundidade_exata=prof,
                    usar_maxn=usar_maxn,
                    u_tab_2colig=u_tab_2c,
                )
                somas[idx_op] += vec[eu_idx]

        # Desempate determinístico por heurística HA em caso de igualdade numérica
        melhor_val = max(somas)
        empatadas = [ops_aval[i] for i, v in enumerate(somas) if v >= melhor_val - 1e-9]
        if len(empatadas) == 1:
            escolhida = empatadas[0]
        else:
            c_ha, _ = s.jogar(vista)
            escolhida = c_ha if c_ha in empatadas else empatadas[0]

        if em_fim_jogo:
            motivo = f"PIMC exato ({n_mundos}m, eq={melhor_val / n_mundos:.3f})"
        else:
            motivo = f"PIMC ({n_mundos}m, eq={melhor_val / n_mundos:.3f})"
        return escolhida, motivo


def carregar_agente_pimc(desempate="maior", caminho_dag=None, **kwargs):
    """Atalho para instanciar `AgentePIMC` a partir de `modelos/modelo_dag_<desempate>.json`."""
    p = Path(caminho_dag) if caminho_dag else (ROOT / "modelos" / f"modelo_dag_{desempate}.json")
    dados = json.loads(p.read_text(encoding="utf-8"))
    return AgentePIMC(dados, desempate=desempate, **kwargs)
