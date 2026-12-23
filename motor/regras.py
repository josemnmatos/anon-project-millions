"""Motor parametrizado de variantes de regras da Sueca Nuggers (Fase 3 — Exp. 3.2).

Python 3.10+, biblioteca padrão apenas (DEC-01, DEC-03).
Preserva `motor/sueca_ha.py` 100% compatível com v1.0 e fornece a camada limpa
`RegrasJogo` para testar isolada e combinadamente os eixos R1–R6 do ROADMAP.md:

  R1 (desempate):      todos | maior (V1a) | prolongamento (V1b)
  R2 (risco/prémio):   defesa_premio in {igual, menos1, metade, teto2, fixo1} (V2a),
                       bonus_bullseye in {0, 1, 2} (V2b),
                       bonus_de_mao in {0, 1} (V2c)
  R3 (Unlucky Card):   unlucky_modo in {integral, teto5, metade, nao_trunfo, sem_unlucky}
  R4 (troca/piso):     ordem_troca in {trunfo_antes, troca_antes} (V4a),
                       min_aposta in {45, 50, 55} (V4b)
  R5 (todos passam):   todos_passam in {sorteio, distribuidor_abre, ultimo_assume, acumula}
  R6 (mecânicas App):  subir_trunfo (False/True), aposta_max (115/120), meta (5/8/10/12)
"""
import random
import sys
from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(Path(__file__).resolve().parent) not in sys.path:
    sys.path.insert(0, str(Path(__file__).resolve().parent))

import sueca_ha as s

DESEMPATES_R = ("todos", "maior", "prolongamento", "morte_subita")
DEFESA_MODOS = ("igual", "menos1", "metade", "teto2", "fixo1", "merito0", "merito1")
UNLUCKY_MODOS = ("integral", "teto5", "metade", "nao_trunfo", "sem_unlucky")
ORDENS_TROCA = ("trunfo_antes", "troca_antes")
TODOS_PASSAM_MODOS = ("sorteio", "distribuidor_abre", "ultimo_assume", "acumula")


@dataclass(frozen=True)
class RegrasJogo:
    """Especificação imutável de um regulamento candidato de Sueca Nuggers."""
    nome: str = "v1_maior"
    meta: int = 10
    desempate: str = "maior"
    defesa_premio: str = "igual"
    bonus_bullseye: int = 0
    bonus_de_mao: int = 0
    unlucky_modo: str = "integral"
    min_aposta: int = 45
    aposta_max: int = 115
    ordem_troca: str = "trunfo_antes"
    todos_passam: str = "sorteio"
    subir_trunfo: bool = False
    max_acumula: int = 2

    def __post_init__(self):
        if self.desempate not in DESEMPATES_R:
            raise ValueError(f"desempate inválido: {self.desempate}")
        if self.defesa_premio not in DEFESA_MODOS:
            raise ValueError(f"defesa_premio inválido: {self.defesa_premio}")
        if self.unlucky_modo not in UNLUCKY_MODOS:
            raise ValueError(f"unlucky_modo inválido: {self.unlucky_modo}")
        if self.ordem_troca not in ORDENS_TROCA:
            raise ValueError(f"ordem_troca inválido: {self.ordem_troca}")
        if self.todos_passam not in TODOS_PASSAM_MODOS:
            raise ValueError(f"todos_passam inválido: {self.todos_passam}")
        if not (40 <= self.min_aposta <= 65 and self.min_aposta <= self.aposta_max <= 120):
            raise ValueError("Intervalo de apostas inválido")
        if self.meta < 3 or self.meta > 15:
            raise ValueError("Meta de partida inválida")
        if self.bonus_bullseye < 0 or self.bonus_de_mao < 0:
            raise ValueError("Bónus negativos não permitidos")

    @property
    def limiares(self):
        # Escalões de 10 em 10 a partir de min_aposta; 116..120 ficam no último escalão (como na App)
        topo_esc = min(self.aposta_max, 115)
        return tuple(range(self.min_aposta, topo_esc + 1, 10))

    @property
    def max_escalao(self):
        return len(self.limiares)


# Presets de referência
REGRAS_V1_TODOS = RegrasJogo(nome="v1_todos", desempate="todos")
REGRAS_V1_MAIOR = RegrasJogo(nome="v1_maior", desempate="maior")
REGRAS_APP_V29 = RegrasJogo(
    nome="app_v29",
    desempate="maior",
    bonus_bullseye=1,
    aposta_max=120,
    todos_passam="distribuidor_abre",
    subir_trunfo=True,
)


def premio_base(b, regras):
    if not isinstance(b, int) or not (regras.min_aposta <= b <= regras.aposta_max):
        raise ValueError(f"Aposta inválida {b} para {regras.nome}")
    r = 1 + (b - regras.min_aposta) // 10
    return min(r, regras.max_escalao)


def premio_defesa(r_base, regras):
    """Devolve `(r_def_mvp, r_def_outro)` (iguais nos modos simétricos)."""
    modo = regras.defesa_premio
    if modo == "igual":
        return r_base, r_base
    if modo == "menos1":
        v = max(1, r_base - 1)
        return v, v
    if modo == "metade":
        v = (r_base + 1) // 2
        return v, v
    if modo == "teto2":
        v = min(r_base, 2)
        return v, v
    if modo == "fixo1":
        return 1, 1
    if modo == "merito0":
        return r_base, max(0, r_base - 1)
    if modo == "merito1":
        return r_base, max(1, r_base - 1)
    raise ValueError(modo)


def premios_ronda(b, regras, bullseye=False, de_mao=False, bonus_acum=0):
    """Devolve `(r_vitoria_apostador, r_def_mvp, r_def_outro)` para uma aposta `b`."""
    r = premio_base(b, regras) + bonus_acum
    r_atk = r + (regras.bonus_bullseye if bullseye else 0) + (regras.bonus_de_mao if de_mao else 0)
    r_dm, r_do = premio_defesa(r, regras)
    return r_atk, r_dm, r_do


def penalizacao_unlucky(v_topo, eh_trunfo, regras):
    modo = regras.unlucky_modo
    if modo == "integral":
        return v_topo
    if modo == "teto5":
        return min(v_topo, 5)
    if modo == "metade":
        return v_topo // 2
    if modo == "nao_trunfo":
        return 0 if eh_trunfo else v_topo
    if modo == "sem_unlucky":
        return 0
    raise ValueError(modo)


def venceu_contrato_regra(b, t, v_topo, eh_trunfo_topo, regras):
    """Avalia Bullseye / Lucky / Unlucky segundo `regras` (devolve `(ganhou, bullseye)`)."""
    if t == b:
        return True, True
    if t < b:
        return (t + v_topo) >= b, False
    pen = penalizacao_unlucky(v_topo, eh_trunfo_topo, regras)
    return (t - pen) >= b, False


def resolver_regra(b, t, topo, tr, regras):
    if t == b:
        return "Bullseye", t, True
    v = s.VALOR[topo[0]]
    if t < b:
        f = t + v
        return "Lucky", f, f >= b
    pen = penalizacao_unlucky(v, topo[1] == tr, regras)
    f = t - pen
    return "Unlucky", f, f >= b


def marcar_regra(pontos, apostador, b, ganhou, regras, bullseye=False, de_mao=False,
                 bonus_acum=0, mvp_def=None, em_morte_subita=False):
    r_atk, r_dm, r_do = premios_ronda(b, regras, bullseye=bullseye, de_mao=de_mao, bonus_acum=bonus_acum)
    out = {}
    for j in s.JOGADORES:
        if j == apostador:
            out[j] = pontos[j] + (r_atk if ganhou else 0)
        elif ganhou:
            out[j] = pontos[j]
        elif em_morte_subita and mvp_def is not None:
            # Em morte súbita, só o defensor com mais pontos nas vazas pontua -> quebra qualquer deadlock!
            out[j] = pontos[j] + (r_dm if j == mvp_def else 0)
        elif r_dm != r_do and mvp_def is not None:
            out[j] = pontos[j] + (r_dm if j == mvp_def else r_do)
        else:
            out[j] = pontos[j] + r_dm
    return out


def vencedores_regra(pontos, regras):
    """Devolve string dos vencedores ('' se a partida continua, incluindo prolongamento/morte súbita)."""
    topo = max(pontos.values())
    if topo < regras.meta:
        return ""
    if regras.desempate == "todos":
        return "".join(j for j in s.JOGADORES if pontos[j] >= regras.meta)
    lideres = "".join(j for j in s.JOGADORES if pontos[j] == topo)
    if regras.desempate in ("prolongamento", "morte_subita"):
        return lideres if len(lideres) == 1 else ""
    return lideres  # "maior"


def pagamento_terminal_regra(pontos, regras, soma_constante=True):
    """Devolve `(u0, u1, u2)` se `pontos` for terminal sob `regras`, ou `None` se continuar."""
    topo = max(pontos)
    if topo < regras.meta:
        return None
    if regras.desempate == "todos":
        venc = [j for j in range(3) if pontos[j] >= regras.meta]
    else:
        venc = [j for j in range(3) if pontos[j] == topo]
        if regras.desempate in ("prolongamento", "morte_subita") and len(venc) > 1:
            return None
    w = (1.0 / len(venc)) if soma_constante else 1.0
    return tuple(w if j in venc else 0.0 for j in range(3))


# ---------------------------------------------------------------------------
# Troca antes do trunfo (V4a): comprar 3, descartar 3 das 13, e só depois anunciar trunfo
# ---------------------------------------------------------------------------

def escolher_descartes_e_trunfo_pos_compra(mao_10, tres_cartas):
    """Heurística limpa para V4a: com 13 cartas na mão, escolhe 3 descartes e o melhor trunfo.

    Escolhe o par `(trunfo, 3 descartes)` que maximiza a força `avaliar(mao_10_final, tr)`
    sem nunca descartar trunfos altos, Ases ou Setes se houver alternativas.
    """
    mao13 = tuple(mao_10) + tuple(tres_cartas)
    melhor_tr = "C"
    melhor_ds = mao13[:3]
    melhor_score = -1e9
    for tr in s.NAIPES:
        # Ordenar as 13 cartas por "descartabilidade" (mais descartáveis primeiro)
        cont = {n: 0 for n in s.NAIPES}
        for c in mao13:
            cont[c[1]] += 1

        def custo_manter(c):
            f, n = c[0], c[1]
            if n == tr:
                return 100.0 + s.PESO[c]
            if f == "A":
                return 80.0
            if f == "7":
                return 50.0 + (10.0 if ("A" + n in mao13 or cont[n] >= 2) else 0.0)
            if f == "K":
                return 20.0 + (5.0 if ("A" + n in mao13 or "7" + n in mao13) else 0.0)
            return s.VALOR[f] * 2.0 + 0.1 * s.PESO[c] - (3.0 if cont[n] <= 3 else 0.0)

        ord_c = sorted(mao13, key=custo_manter)
        # Avaliar os 3 piores diretos + pequenas variações nos 5 piores para tentar fazer falha
        pool5 = ord_c[:5]
        for i in range(5):
            for j in range(i + 1, 5):
                for k in range(j + 1, 5):
                    ds = (pool5[i], pool5[j], pool5[k])
                    ds_set = set(ds)
                    final10 = tuple(c for c in mao13 if c not in ds_set)
                    sc = s.avaliar(final10, tr)
                    if sc > melhor_score:
                        melhor_score = sc
                        melhor_tr = tr
                        melhor_ds = ds
    return melhor_tr, melhor_ds


# ---------------------------------------------------------------------------
# Simulador completo de ronda e partida parametrizado por RegrasJogo
# ---------------------------------------------------------------------------

def _abertura_e_forcado(distribuidor, abre_rand, sort_rand, regras):
    if regras.todos_passam == "sorteio":
        return abre_rand, sort_rand
    if regras.todos_passam == "distribuidor_abre":
        # Regra exata da Web App v29: distribuidor abre e assume o mínimo se todos passarem
        return distribuidor, distribuidor
    if regras.todos_passam == "ultimo_assume":
        # Regra posicional clássica (Skat/Tute): seguinte ao distribuidor abre, 3.º (distribuidor) assume
        return s.seguinte(distribuidor), distribuidor
    if regras.todos_passam == "acumula":
        return s.seguinte(distribuidor), None
    raise ValueError(regras.todos_passam)


def leilao_regras(abre, forcado_seat, agentes, pontos, notas, rngs, regras,
                  politicas=None, maos=None, bonus_acum=0):
    """Executa o leilão sob `regras`. Devolve `(apostador_ou_None, aposta, hist, forcada)`."""
    j, b, lider, passos, historico = abre, None, None, 0, []
    hist_pub = []
    pos_map = {abre: 0, s.seguinte(abre): 1, s.seguinte(s.seguinte(abre)): 2}
    min_ab = regras.min_aposta
    max_ap = regras.aposta_max
    while True:
        minimo = min_ab if b is None else b + 1
        tipo, rng = agentes[j], rngs[j]
        teto = None
        if politicas and tipo in politicas:
            mao_j = tuple(maos[j]) if maos and j in maos else ()
            vista = s.VistaLicitacao(
                j, max(notas[j].values()),
                tuple(pontos[x] for x in s.JOGADORES), b, lider, passos,
                mao=mao_j, posicao=pos_map[j], historico=tuple(hist_pub),
            )
            acao = politicas[tipo](vista)
            # Garantir legalidade face a min_aposta/aposta_max
            if acao is not None and not (minimo <= acao <= max_ap):
                acao = None
        elif tipo in s.PERFIS:
            # Adaptar perfil fixo ao piso min_aposta e meta
            p = s.PERFIS[tipo]
            nota_j = max(notas[j].values())
            rival = max(pontos[x] for x in s.JOGADORES if x != j)
            margem = 4 if (rival >= regras.meta - 2 and pontos[j] < regras.meta - 2) else 0
            desconto = p.desconto + (p.desconto_disputa if b is not None else 0)
            teto = min(max_ap, int(nota_j - desconto + margem))
            if minimo > teto:
                acao = None
            elif pontos[j] + premio_base(minimo, regras) + bonus_acum >= regras.meta:
                acao = minimo
            else:
                degraus = [x for x in regras.limiares if minimo <= x <= teto]
                vencedor_deg = next(
                    (x for x in degraus if pontos[j] + premio_base(x, regras) + bonus_acum >= regras.meta),
                    None,
                )
                if vencedor_deg is not None:
                    acao = vencedor_deg
                else:
                    acao = max((x for x in degraus if x <= teto - p.reserva_salto), default=minimo)
        elif tipo == "curta":
            acao = (None if minimo > max_ap or rng.random() < 0.5
                    else rng.randint(minimo, min(max_ap, minimo + 9)))
        else:
            acao = rng.choice([None] + list(range(minimo, max_ap + 1)))

        historico.append(dict(jogador=j, aposta=acao, teto=teto))
        hist_pub.append((j, acao))
        if acao is None:
            passos += 1
            if b is None and passos == 3:
                if regras.todos_passam == "acumula":
                    return None, 0, historico, True
                return forcado_seat, min_ab, historico, True
            if b is not None and passos == 2:
                return lider, b, historico, False
        else:
            if not minimo <= acao <= max_ap:
                raise ValueError(f"Aposta ilegal: {acao}")
            lider, b, passos = j, acao, 0
            if b == max_ap:
                return lider, b, historico, False
        j = s.seguinte(j)


def ronda_regras(chave, distribuidor, pontos, agentes, regras,
                 politicas=None, politicas_jogo=None, politicas_subida=None, bonus_acum=0):
    """Simula uma ronda completa sob `regras`, respeitando estritamente DEC-01."""
    rngs, baralho, abre_rand, sort_rand, maos = s.distribuir(chave, distribuidor)
    iniciais = {j: tuple(m) for j, m in maos.items()}
    heuristicos = s.PERFIS.keys() | (politicas or {}).keys() | (politicas_jogo or {}).keys()
    notas = {j: s.planos(m) for j, m in iniciais.items() if agentes[j] in heuristicos}
    abre, forcado_seat = _abertura_e_forcado(distribuidor, abre_rand, sort_rand, regras)

    a, b, hist, forcada = leilao_regras(
        abre, forcado_seat, agentes, pontos, notas, rngs, regras,
        politicas=politicas, maos=iniciais, bonus_acum=bonus_acum,
    )
    if a is None:
        # Todos passam com acumulação (V5b)
        return dict(
            chave=chave, agentes=agentes, distribuidor=distribuidor, abertura=abre,
            leilao=hist, forcada=True, ronda_nula=True,
            antes=pontos, depois=dict(pontos),
            bonus_acum_prox=min(regras.max_acumula, bonus_acum + 1),
        )

    pontos_pub = tuple(pontos[x] for x in s.JOGADORES)
    leilao_pub = tuple((h["jogador"], h["aposta"]) for h in hist)

    # Opção R6: subir de escalão ao declarar trunfo (nunca em 45 obrigatórios)
    subiu_de = None
    if regras.subir_trunfo and not forcada and politicas_subida and agentes[a] in politicas_subida:
        novo_b = politicas_subida[agentes[a]](a, iniciais[a], b, pontos_pub, leilao_pub, regras)
        if novo_b is not None and novo_b > b and novo_b in regras.limiares:
            subiu_de = b
            b = novo_b

    # Trunfo e troca (trunfo_antes vs troca_antes V4a, mais opção de_mao V2c)
    if regras.ordem_troca == "troca_antes":
        recebidas = baralho[30:33]
        tr, ds = escolher_descartes_e_trunfo_pos_compra(iniciais[a], recebidas)
        maos[a] = [c for c in (list(iniciais[a]) + list(recebidas)) if c not in set(ds)]
        k = 3
        de_mao = False
    else:
        if agentes[a] in heuristicos:
            fn_tr = s._hook_jogo(politicas_jogo, agentes[a], "escolher_trunfo")
            fn_ds = s._hook_jogo(politicas_jogo, agentes[a], "escolher_descartes")
            if fn_tr is not None:
                tr = fn_tr(s.VistaTroca(a, iniciais[a], b, None, pontos_pub, regras.desempate, leilao_pub))
            else:
                tr = s.escolher_trunfo(iniciais[a])
            if fn_ds is not None:
                ds = tuple(fn_ds(s.VistaTroca(a, iniciais[a], b, tr, pontos_pub, regras.desempate, leilao_pub)))
            else:
                ds = s.escolher_descartes(iniciais[a], tr)
                # Com bónus "De Mão" (V2c), ponderar 0 trocas se a mão já tem nota confortável
                if regras.bonus_de_mao > 0 and len(ds) > 0:
                    nota_a = s.avaliar(iniciais[a], tr)
                    if nota_a >= b + 10 and sum(s.VALOR[c[0]] for c in ds) == 0 and len(ds) <= 2:
                        ds = ()
        else:
            tr = rngs[a].choice(s.NAIPES)
            ds = tuple(rngs[a].sample(maos[a], rngs[a].randrange(4)))
        k = len(ds)
        for c in ds:
            maos[a].remove(c)
        recebidas = baralho[30:30 + k]
        maos[a].extend(recebidas)
        de_mao = (k == 0)

    # Jogo das 10 vazas
    vazas, jogadas, j, t = [], (), a, 0
    pts_vazas = {x: 0 for x in s.JOGADORES}
    for _ in range(10):
        mesa = ()
        for _ in range(3):
            ops = s.legais(maos[j], mesa)
            if agentes[j] in heuristicos:
                v = s.Vista(
                    j, tuple(maos[j]), a, b, tr, mesa, jogadas,
                    t, ds if j == a else (),
                    pontos=pontos_pub, desempate=regras.desempate,
                    leilao=leilao_pub, trocas=k,
                )
                fn_jogar = s._hook_jogo(politicas_jogo, agentes[j], "jogar")
                c, _ = fn_jogar(v) if fn_jogar is not None else s.jogar(v)
            else:
                c = rngs[j].choice(ops)
            if c not in ops:
                raise ValueError(f"Jogada ilegal de {j}: {c}")
            maos[j].remove(c)
            mesa += ((j, c),)
            j = s.seguinte(j)
        jogadas += mesa
        j = s.ganhar(mesa, tr)
        valor = sum(s.VALOR[c[0]] for _, c in mesa)
        pts_vazas[j] += valor
        t += valor if j == a else 0
        vazas.append(dict(mesa=mesa, vencedor=j, valor=valor, total=t))

    defs = [x for x in s.JOGADORES if x != a]
    if pts_vazas[defs[0]] > pts_vazas[defs[1]]:
        mvp_def = defs[0]
    elif pts_vazas[defs[1]] > pts_vazas[defs[0]]:
        mvp_def = defs[1]
    else:
        # Em igualdade exata de pontos defensivos nas vazas, desempata quem está a seguir ao apostador
        mvp_def = s.seguinte(a)

    em_ms = (regras.desempate == "morte_subita" and max(pontos.values()) >= regras.meta)
    topo = None if t == b else baralho[30 + k]
    tipo, f, ganhou = resolver_regra(b, t, topo, tr, regras)
    bullseye = (tipo == "Bullseye")
    depois = marcar_regra(
        pontos, a, b, ganhou, regras,
        bullseye=bullseye, de_mao=de_mao, bonus_acum=bonus_acum,
        mvp_def=mvp_def, em_morte_subita=em_ms,
    )
    r_atk, r_dm, r_do = premios_ronda(b, regras, bullseye=bullseye, de_mao=de_mao, bonus_acum=bonus_acum)
    return dict(
        chave=chave, agentes=agentes, distribuidor=distribuidor, abertura=abre,
        maos=iniciais, leilao=hist, forcada=forcada, ronda_nula=False,
        apostador=a, aposta=b, subiu_de=subiu_de, trunfo=tr, descarte=ds,
        de_mao=de_mao, total=t, tipo=tipo, carta=topo, final=f, ganhou=ganhou,
        bullseye=bullseye, mvp_def=mvp_def, premio_atk=r_atk, premio_def_mvp=r_dm, premio_def_outro=r_do,
        antes=pontos, depois=depois, bonus_acum_prox=0,
    )


def partida_regras(seed, i, agentes, regras, politicas=None, politicas_jogo=None, politicas_subida=None):
    """Simula uma partida completa sob `regras` (com suporte a prolongamento e acumulação)."""
    chave = f"{seed}/{i}"
    d = random.Random(chave).choice(s.JOGADORES)
    pontos = dict.fromkeys(s.JOGADORES, 0)
    rondas = []
    bonus_acum = 0
    max_rondas = 60
    for r in range(1, max_rondas + 1):
        dados = ronda_regras(
            f"{chave}/{r}", d, pontos, agentes, regras,
            politicas=politicas, politicas_jogo=politicas_jogo,
            politicas_subida=politicas_subida, bonus_acum=bonus_acum,
        )
        rondas.append(dados)
        pontos = dados["depois"]
        bonus_acum = dados["bonus_acum_prox"]
        if not dados["ronda_nula"]:
            vencedores = vencedores_regra(pontos, regras)
            if vencedores:
                return vencedores, rondas
        d = s.seguinte(d)
    # Salvaguarda de segurança se prolongamento empatar 60 rondas seguidas
    topo = max(pontos.values())
    return "".join(j for j in s.JOGADORES if pontos[j] == topo), rondas
