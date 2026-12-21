"""Experiência 1.2: margem intermédia e maximização da vitória na partida."""
import argparse
import json
import random
import sys
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor
from itertools import permutations
from pathlib import Path
from statistics import mean

ROOT = Path(__file__).resolve().parent.parent
for _p in (ROOT / "motor", ROOT / "experiencias"):
    if str(_p) not in sys.path:
        sys.path.insert(0, str(_p))

import sueca_ha as s
from experiencia_licitacao import ganhou, intervalo, medir, resumir
from licitacao_prob import PERFIS, Modelo, ajustar, classe_nota, estado

DEV = 2029
VALIDACAO = 2030
AVALIACAO = 2031
CONTRAFACTUAL = 2032


def passar(_):
    return None


def contrato(args):
    seed, i = args
    rng = random.Random(f'{seed}/{i}/contrato')
    distribuidor = rng.choice(s.JOGADORES)
    if rng.random() < 0.5:
        b = rng.randint(45, 115)
        licitar = lambda _: b
    else:
        desvio = rng.randint(-20, 20)
        licitar = lambda v: min(115, max(45, round(v.nota + desvio)))
    r = s.ronda(f'{seed}/{i}/calibracao', distribuidor, dict.fromkeys(s.JOGADORES, 0),
                dict(A='alvo', B='passar', C='passar'), {'alvo': licitar, 'passar': passar})
    return max(r['notas']['A'].values()), r['aposta'], r['ganhou']


def natural(i):
    mesa = ('HA-B', 'HA-C', 'HA-B' if i % 2 else 'HA-C')
    _, rondas = s.partida(f'{DEV}/natural', i, dict(zip(s.JOGADORES, mesa)))
    transicoes, defesa, estados = Counter(), Counter(), []
    for r in rondas:
        transicoes[r['premio'], r['ganhou']] += 1
        estados.append(tuple(r['antes'].values()))
        if r['forcada']:
            continue
        for j in s.JOGADORES:
            if j != r['apostador']:
                nota = classe_nota(max(r['notas'][j].values()))
                defesa[nota, r['premio'], r['ganhou']] += 1
    return transicoes, defesa, estados


def abertura(args):
    i, pontos = args
    rng = random.Random(f'{DEV}/{i}/passar')
    outros = ('HA-B', 'HA-C') if i % 2 else ('HA-C', 'HA-B')
    r = s.ronda(f'{DEV}/{i}/passar', rng.choice(s.JOGADORES), dict(zip(s.JOGADORES, pontos)),
                dict(zip(s.JOGADORES, ('passar', *outros))), {'passar': passar})
    for passos, lance in enumerate(r['leilao']):
        if lance['jogador'] == 'A':
            return (classe_nota(max(r['notas']['A'].values())), passos, r['apostador'] == 'A',
                    r['premio'], r['ganhou'])
        if lance['aposta'] is not None:
            return None
    raise AssertionError('Leilão sem decisão do jogador A')


def calibracao(modelo, amostras):
    grupos = defaultdict(list)
    escalões = defaultdict(list)
    for nota, aposta, ganha in amostras:
        p = modelo.prob(nota, aposta)
        grupos[min(9, int(p * 10))].append((p, ganha))
        escalões[s.premio(aposta)].append((p, ganha))
    def resumo(rs):
        return dict(n=len(rs), previsto=mean(p for p, _ in rs), observado=mean(y for _, y in rs),
                    brier=mean((p-y)**2 for p, y in rs))
    total = resumo([r for rs in grupos.values() for r in rs])
    return dict(total=total, por_probabilidade={k: resumo(rs) for k, rs in sorted(grupos.items())},
                por_escalão={k: resumo(rs) for k, rs in sorted(escalões.items())})


def treinar(args):
    with ProcessPoolExecutor(max_workers=args.workers) as pool:
        print('A gerar contratos aleatorizados...', flush=True)
        amostras = list(pool.map(contrato, ((DEV, i) for i in range(args.contratos)), chunksize=80))
        coef = ajustar(amostras)
        print('A estimar as transições do marcador...', flush=True)
        trans, defesa, estados = Counter(), Counter(), []
        for t, d, es in pool.map(natural, range(args.naturais), chunksize=10):
            trans.update(t)
            defesa.update(d)
            estados.extend(es)
        rng = random.Random(DEV)
        print('A estimar o valor de passar...', flush=True)
        aberturas = Counter(x for x in pool.map(abertura, ((i, rng.choice(estados)) for i in range(args.aberturas)),
                                               chunksize=80) if x is not None)
        dados = dict(versao='1.2', python=s.sys.version.split()[0], seed_desenvolvimento=DEV,
                     seed_validacao=VALIDACAO, coeficientes=coef,
                     contratos_treino=len(amostras), naturais_partidas=args.naturais,
                     naturais_rondas=len(estados), amostras_passar=args.aberturas,
                     abertura_observada=sum(aberturas.values()),
                     transicoes=[[*k, n/trans.total()] for k, n in sorted(trans.items())],
                     defesa=[[*k, n] for k, n in sorted(defesa.items())],
                     abertura=[[*k, n] for k, n in sorted(aberturas.items())])
        print('A validar as probabilidades noutra semente...', flush=True)
        valida = list(pool.map(contrato, ((VALIDACAO, i) for i in range(args.validacao)), chunksize=80))
        dados['validacao'] = calibracao(Modelo(dados), valida)
    with args.modelo.open('x', encoding='utf-8') as f:
        json.dump(dados, f, ensure_ascii=False, indent=2)
    print('Modelo:', args.modelo, flush=True)


MODELO = None
POLITICAS = None
DESEMPATE = 'todos'


def preparar(dados, desempate='todos'):
    global MODELO, POLITICAS, DESEMPATE
    DESEMPATE = desempate
    MODELO = Modelo(dados, desempate=desempate)
    POLITICAS = MODELO.politicas()
    MODELO.v((0, 0, 0))


def grupo(args):
    i, homogeneas = args
    resultados = []
    cache = {}
    adversarios = [('HA-B', 'HA-C')]
    if homogeneas:
        adversarios += [('HA-B', 'HA-B'), ('HA-C', 'HA-C')]
    for rivais in adversarios:
        for perfil in PERFIS:
            for ordem in permutations(range(3)):
                if rivais[0] == rivais[1] and ordem.index(1) > ordem.index(2):
                    continue
                nomes = (perfil, *rivais)
                tipos = tuple(nomes[x] for x in ordem)
                lugar = s.JOGADORES[ordem.index(0)]
                if tipos not in cache:
                    cache[tipos] = medir(AVALIACAO, i, tipos, POLITICAS, marcador=True, desempate=DESEMPATE)
                resultados.append(('/'.join(rivais), perfil, tipos, lugar, cache[tipos][lugar]))
    return i, resultados, len(cache)


def tabela_limiares(modelo):
    casos = [(0, 0, 0), (7, 3, 3), (3, 7, 3), (8, 8, 3), (5, 6, 8), (9, 3, 3)]
    linhas = []
    q = 0.60
    for pontos in casos:
        for atual, aposta in [(45,46), (54,55), (55,56), (64,65), (65,66), (74,75), (75,76), (84,85), (85,86)]:
            p = s.premio(atual)
            vp = q*modelo.v(estado(pontos, 1, p, True)) + (1-q)*modelo.v(estado(pontos, 1, p, False))
            linhas.append(dict(pontos=pontos, atual=atual, proposta=aposta, q=q,
                               valor_passar=vp, limiar=modelo.limiar(pontos, aposta, vp)))
    return linhas


def avaliar(args):
    dados = json.loads(args.modelo.read_text(encoding='utf-8'))
    totais = defaultdict(lambda: defaultdict(Counter))
    diferencas = defaultdict(lambda: defaultdict(list))
    partidas = []
    distintas = 0
    with ProcessPoolExecutor(max_workers=args.workers, initializer=preparar,
                             initargs=(dados, args.desempate)) as pool:
        for i, rs, n in pool.map(grupo, ((i, i <= args.homogeneas) for i in range(1, args.grupos+1)), chunksize=4):
            distintas += n
            part = defaultdict(lambda: defaultdict(list))
            for mesa, perfil, tipos, lugar, m in rs:
                totais[mesa][perfil].update(m)
                part[mesa][perfil].append(ganhou(m))
                partidas.append((i, mesa, perfil, tipos, lugar, int(ganhou(m)), m['isoladas']))
            for mesa, perfis in part.items():
                taxas = {p: mean(v) for p, v in perfis.items()}
                for perfil in PERFIS:
                    if perfil != 'HA-B':
                        diferencas[mesa][perfil + ' - HA-B'].append(taxas[perfil]-taxas['HA-B'])
                    if perfil != 'HA-C':
                        diferencas[mesa][perfil + ' - HA-C'].append(taxas[perfil]-taxas['HA-C'])
                diferencas[mesa]['HA-P - HA-P0'].append(taxas['HA-P']-taxas['HA-P0'])
            if i % 50 == 0:
                print(f'{i}/{args.grupos} grupos', flush=True)
    modelo = Modelo(dados, desempate=args.desempate)
    resultado = dict(versao='1.2', python=s.sys.version.split()[0], modelo=args.modelo.name,
                     desempate=args.desempate,
                     desenvolvimento=dados['seed_desenvolvimento'], validacao=dados['seed_validacao'],
                     seed=AVALIACAO, grupos=args.grupos, grupos_homogeneos=args.homogeneas,
                     partidas_distintas=distintas, observacoes=len(partidas),
                     parametros_meio=dict(desconto=5, reserva_salto=4),
                     mesas={mesa: {p: resumir(m) for p, m in perfis.items()} for mesa, perfis in totais.items()},
                     diferencas_pp={mesa: {par: dict(media=100*mean(ds), ic95=intervalo(ds), deltas=ds)
                                            for par, ds in pares.items()} for mesa, pares in diferencas.items()},
                     limiares=tabela_limiares(modelo), partidas=partidas)
    with args.saida.open('x', encoding='utf-8') as f:
        json.dump(resultado, f, ensure_ascii=False, separators=(',', ':'))
    print('Resultado:', args.saida, flush=True)


def heuristica(v, tipo):
    eu = s.JOGADORES.index(v.eu)
    rival = max(v.pontos[j] for j in range(3) if j != eu)
    return s.licitar(v.nota, v.atual, v.pontos[eu], rival, s.PERFIS[tipo])[0]


def repetir_decisao(i, numero, r, agentes, vista, chamada, acao):
    """Repete a ronda e o resto da partida com uma única decisão alterada."""
    tipo = agentes[vista.eu]
    chamadas = 0

    def agir(v):
        nonlocal chamadas
        chamadas += 1
        if chamadas == chamada:
            assert v == vista
            return acao
        return heuristica(v, tipo)

    mesa = dict(agentes, **{vista.eu: 'teste'})
    novo = s.ronda(r['chave'], r['distribuidor'], r['antes'], mesa, {'teste': agir})
    assert chamadas >= chamada
    pontos = novo['depois']
    d = r['distribuidor']
    while max(pontos.values()) < 10:
        numero += 1
        d = s.seguinte(d)
        pontos = s.ronda(f'{CONTRAFACTUAL}/{i}/{numero}', d, pontos, agentes)['depois']
    return int(vista.eu in s.vencedores_partida(pontos, DESEMPATE)), novo['apostador'] == vista.eu, novo['ganhou'], novo['aposta']


def grupo_contrafactual(i):
    rng = random.Random(f'{CONTRAFACTUAL}/{i}/sorteio')
    tipos = ['HA-B', 'HA-C', 'HA-B' if i % 2 else 'HA-C']
    rng.shuffle(tipos)
    agentes = dict(zip(s.JOGADORES, tipos))
    _, rondas = s.partida(CONTRAFACTUAL, i, agentes)
    casos = defaultdict(list)
    for numero, r in enumerate(rondas, 1):
        atual, lider, passos, chamadas = None, None, 0, Counter()
        for lance in r['leilao']:
            j, aposta = lance['jogador'], lance['aposta']
            chamadas[j] += 1
            vista = s.VistaLicitacao(j, max(r['notas'][j].values()), tuple(r['antes'].values()),
                                    atual, lider, passos)
            pares = {'B-C': (heuristica(vista, 'HA-B'), heuristica(vista, 'HA-C')),
                     'P-P0': (MODELO.decidir(vista), MODELO.decidir(vista, marcador=False))}
            for nome, (a, b) in pares.items():
                if (a is None) != (b is None):
                    casos[nome].append((numero, r, vista, chamadas[j], a, b))
            if aposta is None:
                passos += 1
            else:
                atual, lider, passos = aposta, j, 0
    resultados = []
    for nome, lista in casos.items():
        numero, r, vista, chamada, a, b = rng.choice(lista)
        aposta = a if a is not None else b
        ataque = repetir_decisao(i, numero, r, agentes, vista, chamada, aposta)
        passe = repetir_decisao(i, numero, r, agentes, vista, chamada, None)
        eu = s.JOGADORES.index(vista.eu)
        ordem = [eu] + [j for j in range(3) if j != eu]
        pontos = tuple(vista.pontos[j] for j in ordem)
        lider = None if vista.lider is None else ordem.index(s.JOGADORES.index(vista.lider))
        vp = MODELO.valor_passar(pontos, vista.nota, vista.atual, lider, vista.passagens)
        resultados.append(dict(indice=i, caso=nome, ronda=numero, jogador=vista.eu, pontos=pontos,
                               atual=vista.atual, lider=lider, aposta=aposta, nota=vista.nota,
                               primeira_licita=a is not None, prob=MODELO.prob(vista.nota, aposta),
                               limiar=MODELO.limiar(pontos, aposta, vp), ataque=ataque, passe=passe))
    return resultados


def contrafactual(args):
    dados = json.loads(args.modelo.read_text(encoding='utf-8'))
    casos = defaultdict(list)
    with ProcessPoolExecutor(max_workers=args.workers, initializer=preparar,
                             initargs=(dados, args.desempate)) as pool:
        for i, rs in enumerate(pool.map(grupo_contrafactual, range(1, args.grupos+1), chunksize=4), 1):
            for r in rs:
                casos[r['caso']].append(r)
            if i % 100 == 0:
                print(f'{i}/{args.grupos} grupos', flush=True)
    resumo = {}
    for nome, rs in casos.items():
        ds = [r['ataque'][0] - r['passe'][0] for r in rs]
        seguindo_primeiro = [d if r['primeira_licita'] else -d for r, d in zip(rs, ds)]
        solo = [r for r in rs if r['ataque'][1]]
        resumo[nome] = dict(n=len(rs), vitoria_aposta=mean(r['ataque'][0] for r in rs),
                            vitoria_passa=mean(r['passe'][0] for r in rs), diferenca_pp=100*mean(ds),
                            ic95=intervalo(ds), diferenca_primeiro_pp=100*mean(seguindo_primeiro),
                            ic95_primeiro=intervalo(seguindo_primeiro), n_solo=len(solo),
                            sucesso_solo=mean(r['ataque'][2] for r in solo) if solo else None,
                            casos=rs)
    with args.saida.open('x', encoding='utf-8') as f:
        json.dump(dict(versao='1.2', desempate=args.desempate, seed=CONTRAFACTUAL, grupos=args.grupos, resumo=resumo),
                  f, ensure_ascii=False, separators=(',', ':'))
    print('Resultado:', args.saida, flush=True)


def consulta(args):
    modelo = Modelo(json.loads(args.modelo.read_text(encoding='utf-8')), desempate=args.desempate)
    pontos = tuple(args.pontos)
    atual = args.atual
    vp = modelo.valor_passar(pontos, args.nota, atual, None if atual is None else 1, args.passagens)
    q = None
    if atual is not None:
        q = modelo.q(classe_nota(args.nota), s.premio(atual)) if args.q is None else args.q
        p = s.premio(atual)
        vp = q*modelo.v(estado(pontos, 1, p, True)) + (1-q)*modelo.v(estado(pontos, 1, p, False))
    minimo = 45 if atual is None else atual + 1
    melhor, escolha, linhas = vp, None, []
    for b in sorted({minimo, *(b for b in s.LIMIARES if b >= minimo)} & set(range(45, 116))):
        p = modelo.prob(args.nota, b)
        v = p*modelo.v(estado(pontos, 0, s.premio(b), True)) + (1-p)*modelo.v(estado(pontos, 0, s.premio(b), False))
        linhas.append(dict(aposta=b, premio=s.premio(b), probabilidade_solo=p,
                           limiar=modelo.limiar(pontos, b, vp), probabilidade_partida=v))
        if v > melhor + 1e-12:
            melhor, escolha = v, b
    print(json.dumps(dict(pontos=pontos, desempate=args.desempate, nota=args.nota, atual=atual, q_rival=q,
                          probabilidade_partida_ao_passar=vp, aposta_escolhida=escolha,
                          probabilidade_partida_melhor=melhor, alternativas=linhas), indent=2))


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('fase', choices=['treinar', 'avaliar', 'contrafactual', 'consulta'])
    p.add_argument('--modelo', type=Path, default=ROOT / 'modelos' / 'modelo_licitacao.json')
    p.add_argument('--desempate', choices=s.DESEMPATES, default='todos')
    p.add_argument('--saida', type=Path, default=ROOT / 'resultados' / 'exp1_2_marcador' / 'resultados_marcador.json')
    p.add_argument('--workers', type=int, default=6)
    p.add_argument('--contratos', type=int, default=36000)
    p.add_argument('--validacao', type=int, default=12000)
    p.add_argument('--naturais', type=int, default=1200)
    p.add_argument('--aberturas', type=int, default=14000)
    p.add_argument('--grupos', type=int, default=800)
    p.add_argument('--homogeneas', type=int, default=400)
    p.add_argument('--pontos', type=int, nargs=3, default=(0, 0, 0), help='Próprio, líder da aposta, outro rival')
    p.add_argument('--nota', type=float, default=65)
    p.add_argument('--atual', type=int)
    p.add_argument('--passagens', type=int, choices=range(3), default=0)
    p.add_argument('--q', type=float, help='Probabilidade de sucesso do líder que se mantém se passar')
    args = p.parse_args()
    if args.fase == 'treinar':
        if args.modelo.exists():
            p.error('O modelo já existe.')
        treinar(args)
    elif args.fase == 'consulta':
        if not all(0 <= x < 10 for x in args.pontos) or (args.atual is not None and not 45 <= args.atual <= 115):
            p.error('Marcador ou aposta atual inválidos.')
        if args.q is not None and (args.atual is None or not 0 <= args.q <= 1):
            p.error('Use --q entre 0 e 1 quando já existir aposta.')
        consulta(args)
    else:
        if args.saida.exists():
            p.error('O resultado já existe.')
        if args.grupos < 1 or (args.fase == 'avaliar' and not 0 <= args.homogeneas <= args.grupos):
            p.error('Defina grupos positivos e 0 <= homogeneas <= grupos.')
        if args.fase == 'avaliar':
            avaliar(args)
        else:
            contrafactual(args)


if __name__ == '__main__':
    main()
