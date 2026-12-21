"""Experiência 1.3: estados completos do marcador e limiares da licitação."""
import argparse
import csv
import gzip
import json
import random
import sys
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor
from functools import lru_cache
from itertools import product
from pathlib import Path
from statistics import mean

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT / "motor") not in sys.path:
    sys.path.insert(0, str(ROOT / "motor"))

import sueca_ha as s
from licitacao_prob import Modelo, classe_nota, estado

GRID_SEED = 2034
PASSE_SEED = 2035
AVALIACAO_SEED = 2036
COMPARACAO_SEED = 2037
MESA = dict(A='HA-P', B='HA-B', C='HA-C')
ESTADOS = tuple(product(range(10), repeat=3))
TRANSICOES = tuple(product(range(3), range(1, 9), (False, True)))
CODIGO_TRANS = {t: i for i, t in enumerate(TRANSICOES)}
PONTOS = tuple(dict(zip(s.JOGADORES, p)) for p in ESTADOS)
MODELO = None
POLITICAS = None
VALOR = None
PASSE = None


def codigo(p):
    return p[0]*100 + p[1]*10 + p[2]


def destino(p, transicao, desempate="todos"):
    novo = estado(p, *transicao)
    topo = max(novo)
    if topo >= 10:
        venceu = novo[0] == topo if desempate == "maior" else novo[0] >= 10
        return -2 if venceu else -1
    return codigo(novo)


DESTINOS = tuple(tuple(destino(p, tr) for tr in TRANSICOES) for p in ESTADOS)


def preparar(dados, valores=None, passe=None):
    global MODELO, POLITICAS, VALOR, PASSE
    MODELO = Modelo(dados)
    MODELO.v((0, 0, 0))
    original = MODELO.valor_passar
    @lru_cache(maxsize=120000)
    def valor_passar(pontos, classe, atual, lider, passos):
        return original(pontos, classe*5, atual, lider, passos)
    MODELO.valor_passar = lambda p, n, b, l, k: valor_passar(p, classe_nota(n), None if b is None else 45+10*(s.premio(b)-1), l, k if b is None else 0)
    POLITICAS = {'HA-P': lru_cache(maxsize=100000)(MODELO.decidir)}
    VALOR = valores
    PASSE = ModeloPasse(passe) if passe else None


def conta_contrato(chave, d, apostador, b):
    agentes = dict.fromkeys(s.JOGADORES, 'passe')
    agentes[apostador] = 'alvo'
    r = s.ronda(chave, d, dict.fromkeys(s.JOGADORES, 0), agentes,
                {'alvo': lambda _: b, 'passe': lambda _: None})
    assert (r['apostador'], r['aposta']) == (apostador, b)
    return CODIGO_TRANS[s.JOGADORES.index(apostador), s.premio(b), r['ganhou']]


def bloco_grid(intervalo):
    inicio, fim = intervalo
    counts = [[0]*len(TRANSICOES) for _ in ESTADOS]
    contratos = 0
    for i in range(inicio, fim):
        chave = f'{GRID_SEED}/{i}/grelha'
        d = random.Random(f'{chave}/distribuidor').choice(s.JOGADORES)
        rngs, _, abre, sorteado, maos = s.distribuir(chave, d)
        notas = {j: s.planos(mao) for j, mao in maos.items()}
        cache = {}
        for k, pontos in enumerate(PONTOS):
            a, b, _, _ = s.leilao(abre, sorteado, MESA, pontos, notas, rngs, POLITICAS)
            if (a,b) not in cache:
                cache[a,b] = conta_contrato(chave, d, a, b)
            counts[k][cache[a,b]] += 1
        contratos += len(cache)
    return counts, contratos


def resolver_valores(contagens):
    """Cada transição aumenta o marcador e a recorrência termina em até 28 rondas."""
    valores = [0.0]*1000
    for k in range(999,-1,-1):
        counts = contagens[k]
        total = sum(counts)
        valores[k] = sum(n*(1.0 if prox == -2 else 0.0 if prox == -1 else valores[prox])
                         for n, prox in zip(counts, DESTINOS[k]) if n)/total
    return valores


def somar_blocos(blocos, multiplicidades=None):
    result = [[0]*len(TRANSICOES) for _ in ESTADOS]
    if multiplicidades is None:
        multiplicidades = [1]*len(blocos)
    for bloco, vezes in zip(blocos, multiplicidades):
        if vezes:
            for k, linha in enumerate(bloco):
                for t,n in enumerate(linha):
                    result[k][t] += vezes*n
    return result


def grelha(args, dados):
    blocos = []
    contratos = 0
    intervalos = [(i, min(i+args.bloco, args.distribuicoes+1)) for i in range(1,args.distribuicoes+1,args.bloco)]
    with ProcessPoolExecutor(max_workers=args.workers, initializer=preparar, initargs=(dados,)) as pool:
        for i, (counts, n) in enumerate(pool.map(bloco_grid, intervalos),1):
            blocos.append(counts)
            contratos += n
            print(f'Grelha: {i}/{len(intervalos)} blocos; {contratos} contratos distintos',flush=True)
    total = somar_blocos(blocos)
    assert all(sum(r)==args.distribuicoes for r in total)
    valores = resolver_valores(total)
    # Bootstrap em blocos de distribuições comuns aos 1000 marcadores.
    rng = random.Random(9193)
    amostras = []
    for _ in range(args.bootstrap):
        multiplicidades = Counter(rng.choices(range(len(blocos)), k=len(blocos)))
        amostras.append(resolver_valores(somar_blocos(blocos, [multiplicidades[i] for i in range(len(blocos))])))
    amostras_por_estado = [sorted(v) for v in zip(*amostras)]
    def ic(v):
        n = len(v)
        return [v[int(.025*n)],v[min(n-1,int(.975*n))]]
    resultado = dict(versao='1.3', seed=GRID_SEED, agentes=MESA, estados=len(ESTADOS),
                     distribuicoes=args.distribuicoes, contratos_simulados=contratos,
                     leiloes=len(ESTADOS)*args.distribuicoes, blocos=len(blocos), bootstrap=args.bootstrap,
                     transicoes=TRANSICOES, valores=valores, ic95=[ic(v) for v in amostras_por_estado],
                     valores_bootstrap=amostras,
                     contagens=total, contagens_blocos=blocos)
    escrever(args.grelha,resultado)
    print('Grelha:',args.grelha,flush=True)


def escrever(path, data):
    with path.open('x',encoding='utf-8') as f:
        json.dump(data,f,ensure_ascii=False,separators=(',',':'))


def etapa(p):
    m=max(p)
    return '0-3' if m<=3 else '4-6' if m<=6 else '7-8' if m<=8 else '9'


def posicao(p):
    r=max(p[1:]); return 'vantagem' if p[0]>r else 'desvantagem' if p[0]<r else 'empatado'


def contexto(v):
    b = 0 if v.atual is None else s.premio(v.atual)
    l = -1 if v.lider is None else s.JOGADORES.index(v.lider)
    return (b,l,v.passagens,classe_nota(v.nota),etapa(v.pontos),posicao(v.pontos))


def decisoes(r):
    b,l,k,vez = None,None,0,0
    for lance in r['leilao']:
        j,a=lance['jogador'],lance['aposta']
        if j=='A':
            vez+=1
            yield s.VistaLicitacao('A',max(r['notas']['A'].values()),tuple(r['antes'].values()),b,l,k),vez,a
        if a is None:
            k+=1
        else:
            b,l,k=a,j,0


def repetir_passe(r,vista,vez,acao):
    """Altera apenas a decisão especificada e mantém o resto do leilão fixo por política."""
    if acao is None:
        return CODIGO_TRANS[s.JOGADORES.index(r['apostador']),r['premio'],r['ganhou']]
    chamada=0
    def passar(v):
        nonlocal chamada
        chamada+=1
        if chamada==vez:
            assert v==vista
            return None
        return POLITICAS['HA-P'](v)
    n=s.ronda(r['chave'],r['distribuidor'],r['antes'],MESA,{'HA-P':passar})
    assert chamada>=vez
    return CODIGO_TRANS[s.JOGADORES.index(n['apostador']),n['premio'],n['ganhou']]


def treino_passe(i):
    _, rondas=s.partida(PASSE_SEED,i,MESA,politicas=POLITICAS)
    counts=Counter()
    for r in rondas:
        for v,vez,acao in decisoes(r):
            if v.atual==115:
                continue
            tr=repetir_passe(r,v,vez,acao)
            counts[contexto(v),tr]+=1
    return counts,len(rondas)


def treinar_passe(args,dados):
    counts=Counter(); rondas=0
    with ProcessPoolExecutor(max_workers=args.workers,initializer=preparar,initargs=(dados,)) as pool:
        for i,(c,n) in enumerate(pool.map(treino_passe,range(1,args.passe_partidas+1),chunksize=20),1):
            counts.update(c);rondas+=n
            if i%1000==0:print(f'Passar: {i}/{args.passe_partidas} partidas',flush=True)
    escrever(args.passe_modelo,dict(versao='1.3',seed=PASSE_SEED,partidas=args.passe_partidas,rondas=rondas,
                                  decisoes=counts.total(),observacoes=[[list(k),t,n] for (k,t),n in counts.items()]))
    print('Modelo de passar:',args.passe_modelo,flush=True)


class ModeloPasse:
    """Transições após passar, com suavização hierárquica de contextos escassos."""
    def __init__(self,dados):
        self.base=defaultdict(Counter);self.nota=defaultdict(Counter);self.local=defaultdict(Counter)
        for k,t,n in dados['observacoes']:
            k=tuple(k)
            self.local[k][t]+=n;self.nota[k[:4]][t]+=n;self.base[k[:3]][t]+=n
        self.distribuicao=lru_cache(None)(self._distribuicao)

    def _distribuicao(self,k):
        base=self.base.get(k[:3])
        if not base:return None,0
        nota=Counter();local=Counter()
        for delta,peso in ((-1,.5),(0,1),(1,.5)):
            n=k[3]+delta
            for t,c in self.nota.get((*k[:3],n),{}).items():nota[t]+=peso*c
            for t,c in self.local.get((*k[:3],n,*k[4:]),{}).items():local[t]+=peso*c
        for t,c in base.items():nota[t]+=40*c/base.total()
        for t,c in nota.items():local[t]+=40*c/nota.total()
        total=local.total()
        return tuple((t,c/total) for t,c in local.items()), int(self.local.get(k,Counter()).total())


def v_estado(p,tr):
    k=DESTINOS[codigo(p)][CODIGO_TRANS[tr]]
    return 1.0 if k==-2 else 0.0 if k==-1 else VALOR[k]


def valor_passe(v):
    dist,n=PASSE.distribuicao(contexto(v))
    p=v.pontos
    if dist is not None:
        return sum(freq*v_estado(p,TRANSICOES[t]) for t,freq in dist),n
    # Fallback para alvos raros: aproximação de HA-P, usando o novo valor do marcador.
    if v.atual is not None:
        r=s.premio(v.atual);l=s.JOGADORES.index(v.lider);q=MODELO.q(classe_nota(v.nota),r)
        return q*v_estado(p,(l,r,True))+(1-q)*v_estado(p,(l,r,False)),0
    return sum(freq*(v_estado(p,(0,r,g)) if eu else (v_estado(p,(1,r,g))+v_estado(p,(2,r,g)))/2)
               for (eu,r,g),freq in MODELO.distribuicao_abertura(classe_nota(v.nota),v.passagens).items()),0


def limiar(p,r,vp):
    win,lose=v_estado(p,(0,r,True)),v_estado(p,(0,r,False))
    return None if abs(win-lose)<1e-12 else (vp-lose)/(win-lose)


def observacao(v,acao):
    vp,n=valor_passe(v)
    minimo=45 if v.atual is None else v.atual+1
    legal=sorted({minimo,*(b for b in s.LIMIARES if b>=minimo)} & set(range(45,116)))
    candidatos=[];melhor=vp;escolha=None
    for b in legal:
        prob=MODELO.prob(v.nota,b);r=s.premio(b);t=limiar(v.pontos,r,vp)
        val=prob*v_estado(v.pontos,(0,r,True))+(1-prob)*v_estado(v.pontos,(0,r,False))
        candidatos.append((b,t,prob,val))
        if val>melhor+1e-12:melhor,escolha=val,b
    return vp,n,candidatos,escolha


def recolher(i):
    vencedores,rondas=s.partida(AVALIACAO_SEED,i,MESA,politicas=POLITICAS)
    linhas=[]
    for numero,r in enumerate(rondas,1):
        for v,vez,acao in decisoes(r):
            vp,n,candidatos,escolha=observacao(v,acao)
            tr=(s.JOGADORES.index(r['apostador']),r['premio'],r['ganhou'])
            linhas.append((i,numero,vez,*v.pontos,v.nota,v.atual,v.lider,v.passagens,acao,vp,n,escolha,
                           r['apostador'],r['aposta'],r['ganhou'],v_estado(v.pontos,tr),candidatos))
    return linhas,len(rondas),int('A' in vencedores),int(vencedores=='A')


class Distribuicao:
    """Histograma de 1 pp de limiares viáveis + massas fora de [0,1]."""
    def __init__(self):
        self.hist=[0]*101; self.menor=0;self.maior=0;self.indef=0;self.n=0;self.soma=0.0
        self.licita=0;self.supera=0;self.prob=0.0
    def add(self,t,p=None,acao=None):
        self.n+=1
        if p is not None:self.prob+=p
        if acao is not None:self.licita+=acao
        if t is None:self.indef+=1;return
        self.soma+=max(0,min(1,t))
        if p is not None:self.supera+=p>t
        if t<0:self.menor+=1
        elif t>1:self.maior+=1
        else:self.hist[min(100,int(t*100))]+=1
    def resumo(self):
        def quantil(q):
            # Quantil saturado: valores negativos a 0 e superiores a 1 a 100.
            n=self.n-self.indef
            if not n:return None
            alvo=q*(n-1);acum=self.menor
            if alvo<acum:return 0
            for i,c in enumerate(self.hist):
                acum+=c
                if alvo<acum:return i
            return 100
        return dict(n=self.n,abaixo_zero=self.menor,acima_um=self.maior,indefinido=self.indef,
                    media_saturada=100*self.soma/(self.n-self.indef) if self.n>self.indef else None,
                    p05=quantil(.05),p25=quantil(.25),mediana=quantil(.5),p75=quantil(.75),p95=quantil(.95),
                    hist=self.hist,prob_media=100*self.prob/self.n if self.n else None,
                    supera=self.supera,licita=self.licita)


def resumo_grelha(valores):
    global VALOR
    VALOR=valores
    distrib=defaultdict(Distribuicao)
    # Grelha de todos os marcadores e escalões; q fixo em 40/60/80%.
    for p in ESTADOS:
        for nota in (35,45,55,65,75,85):
            for passos in (0,1,2):
                vista=s.VistaLicitacao('A',nota,p,None,None,passos)
                vp,_=valor_passe(vista)
                for proposta in range(1,9):
                    t=limiar(p,proposta,vp)
                    distrib[f'abertura/nota{nota}/premio{proposta}'].add(t)
                    distrib[f'abertura/passos{passos}/{etapa(p)}'].add(t)
        for atual in range(1,8):
            for l in (1,2):
                for q in (.4,.6,.8):
                    vp=q*v_estado(p,(l,atual,True))+(1-q)*v_estado(p,(l,atual,False))
                    for proposta in range(atual,9):
                        t=limiar(p,proposta,vp)
                        distrib[f'q{int(q*100)}/premio{proposta}'].add(t)
                        distrib[f'q{int(q*100)}/{etapa(p)}/{posicao(p)}'].add(t)
    return {k:d.resumo() for k,d in distrib.items()}


def avaliar(args,dados,g,passe):
    agreg=defaultdict(Distribuicao);rondas=ganhas=isoladas=total=sem_acao=discorda=0
    etapas=Counter();frequencia=Counter();vistas=Counter();validacao_passe=defaultdict(Counter);validacao_solo=defaultdict(Counter)
    with gzip.open(args.registo,'xt',encoding='utf-8',newline='',compresslevel=3) as f, ProcessPoolExecutor(max_workers=args.workers,initializer=preparar,initargs=(dados,g['valores'],passe)) as pool:
        writer=csv.writer(f)
        writer.writerow(['partida','ronda','vez','eu','rivalB','rivalC','nota','atual','lider','passagens','acao_HAP','V_passar','n_contexto','acao_novo','apostador_final','aposta_final','ganhou_ronda','V_apos_ronda','proposta','limiar','prob_solo','V_apostar'])
        for i,(linhas,n,w,solo) in enumerate(pool.map(recolher,range(1,args.partidas+1),chunksize=20),1):
            rondas+=n;ganhas+=w;isoladas+=solo
            for linha in linhas:
                idx,nr,vez,a,b,c,nota,atual,lider,passagens,acao,vp,suporte,escolha,apostador,aposta_final,ganhou_ronda,vreal,candidatos=linha
                p=(a,b,c);total+=1;vistas[codigo(p)]+=1
                e=etapa(p);pos=posicao(p);fase='abertura' if atual is None else 'disputa'
                fecha=passagens==(2 if atual is None else 1)
                etapas[e]+=1;frequencia[e,pos,fase,fecha]+=1
                if not candidatos:sem_acao+=1;continue
                if acao is None:
                    for chave in ('todos',fase,e):
                        validacao_passe[chave].update({'n':1,'previsto':vp,'observado':vreal,'erro_quadrado':(vp-vreal)**2})
                discorda+=acao!=escolha
                for k,(proposta,t,prob,val) in enumerate(candidatos):
                    writer.writerow((*linha[:-1],proposta,t,prob,val))
                    r=s.premio(proposta)
                    agreg[f'proposta/{proposta}'].add(t,prob,acao==proposta)
                    agreg[f'premio/{r}'].add(t,prob,acao==proposta)
                    agreg[f'etapa_premio/{e}/{r}'].add(t,prob,acao==proposta)
                    if acao==proposta:agreg[f'aceite/premio{r}'].add(t,prob,True)
                    if acao==proposta and apostador=='A' and aposta_final==proposta:
                        for chave in ('todos',f'premio{r}'):
                            validacao_solo[chave].update({'n':1,'previsto':prob,'observado':int(ganhou_ronda),'erro_quadrado':(prob-ganhou_ronda)**2})
                    if k==0:
                        for chave in ('minimo/todos',f'minimo/etapa/{e}',f'minimo/posicao/{pos}',f'minimo/fase/{fase}',f'minimo/fase/{fase}/fecha{int(fecha)}',f'minimo/etapa_posicao/{e}/{pos}',f'minimo/ronda/{nr}',f'minimo/atual/{atual or 0}'):
                            agreg[chave].add(t,prob,acao is not None)
            if i%1000==0:print(f'Avaliação: {i}/{args.partidas} partidas; {total} decisões',flush=True)
    preparar(dados,g['valores'],passe)
    resultado=dict(versao='1.3',seed=AVALIACAO_SEED,partidas=args.partidas,rondas=rondas,vitorias=ganhas,
                   isoladas=isoladas,decisoes=total,sem_subida_legal=sem_acao,discordancia_novo=discorda,
                   frequencia_estados=sorted(vistas.items()),frequencia_etapas=dict(etapas),
                   frequencia_contexto=[[*k,n] for k,n in frequencia.items()],
                   distribuicoes={k:v.resumo() for k,v in agreg.items()},grelha_uniforme=resumo_grelha(g['valores']),
                   validacao_passe={k:dict(n=v['n'],previsto=v['previsto']/v['n'],observado=v['observado']/v['n'],erro_quadrado=v['erro_quadrado']/v['n']) for k,v in validacao_passe.items()},
                   validacao_solo={k:dict(n=v['n'],previsto=v['previsto']/v['n'],observado=v['observado']/v['n'],erro_quadrado=v['erro_quadrado']/v['n']) for k,v in validacao_solo.items()})
    escrever(args.saida,resultado)
    print('Resultados:',args.saida,flush=True)


@lru_cache(maxsize=100000)
def politica_nova(v):
    return observacao(v,None)[3]


def comparar_par(i):
    original,ro=s.partida(COMPARACAO_SEED,i,MESA,politicas=POLITICAS)
    nova,rn=s.partida(COMPARACAO_SEED,i,MESA,politicas={'HA-P':politica_nova})
    return int('A' in original),int('A' in nova),int(original=='A'),int(nova=='A'),len(ro),len(rn)


def comparar(args,dados,g,passe):
    pares=[]
    with ProcessPoolExecutor(max_workers=args.workers,initializer=preparar,initargs=(dados,g['valores'],passe)) as pool:
        for i,r in enumerate(pool.map(comparar_par,range(1,args.partidas+1),chunksize=20),1):
            pares.append(r)
            if i%1000==0:print(f'Comparação: {i}/{args.partidas} pares',flush=True)
    deltas=[n-o for o,n,*_ in pares]
    rng=random.Random(9217)
    # Bootstrap não paramétrico em pares; cada diferença está em {-1,0,1}.
    n=len(pares);freq=Counter(deltas)
    amostras=[]
    # A multinomial preserva a exclusão mútua entre as diferenças +1 e -1.
    for _ in range(5000):
        mais=rng.binomialvariate(n,freq[1]/n) if hasattr(rng,'binomialvariate') else None
        if mais is None:
            amostras.append(100*mean(rng.choices(deltas,k=n)))
        else:
            menos=rng.binomialvariate(n-mais,freq[-1]/(n-freq[1])) if freq[1]<n else 0
            amostras.append(100*(mais-menos)/n)
    amostras.sort()
    escrever(args.saida,dict(versao='1.3',seed=COMPARACAO_SEED,pares=n,
                            vitoria_HAP=mean(r[0] for r in pares),vitoria_novo=mean(r[1] for r in pares),
                            isolada_HAP=mean(r[2] for r in pares),isolada_novo=mean(r[3] for r in pares),
                            rondas_HAP=sum(r[4] for r in pares),rondas_novo=sum(r[5] for r in pares),
                            diferenca_pp=100*mean(deltas),ic95=[amostras[125],amostras[4874]],pares_dados=pares))
    print('Comparação:',args.saida,flush=True)


def consulta(args,dados,g,passe):
    global VALOR
    preparar(dados,g['valores'],passe)
    vista=s.VistaLicitacao('A',args.nota,tuple(args.pontos),args.atual,args.lider if args.atual else None,args.passagens)
    vp,n,alternativas,melhor=observacao(vista,None)
    amostras=defaultdict(list)
    for valores in g.get('valores_bootstrap',[]):
        VALOR=valores
        _,_,alts,_=observacao(vista,None)
        for b,t,_,_ in alts:
            if t is not None:amostras[b].append(t)
    VALOR=g['valores']
    def ic(b):
        xs=sorted(amostras[b]);n=len(xs)
        return [xs[int(.025*n)],xs[min(n-1,int(.975*n))]] if n else None
    print(json.dumps(dict(pontos=vista.pontos,nota=vista.nota,atual=vista.atual,lider=vista.lider,
                          passagens=vista.passagens,V_passar=vp,observacoes_contexto=n,escolha=melhor,
                          alternativas=[dict(aposta=b,limiar=t,ic95_grid=ic(b),probabilidade=p,V_apostar=v) for b,t,p,v in alternativas]),indent=2))


def detalhar(args):
    """Distribuição empírica por marcador exato (uma observação por decisão)."""
    distrib=defaultdict(Distribuicao);terminais=defaultdict(Distribuicao)
    ultimo=None
    with gzip.open(args.registo,'rt',encoding='utf-8',newline='') as f:
        header=next(f).strip().split(',')
        indices={c:i for i,c in enumerate(header)}
        for linha in f:
            id_=tuple(linha.split(',',3)[:3])
            if id_==ultimo:continue
            ultimo=id_
            row=next(csv.reader([linha]))
            p=tuple(int(row[indices[c]]) for c in ('eu','rivalB','rivalC'))
            t=row[indices['limiar']];p_solo=float(row[indices['prob_solo']]);threshold=float(t) if t else None
            acao=bool(row[indices['acao_HAP']])
            distrib[p].add(threshold,p_solo,acao)
            premio=s.premio(int(row[indices['proposta']]))
            fim_ganho=p[0]+premio>=10;fim_perda=max(p[1:])+premio>=10
            chave=f'ganho{int(fim_ganho)}_perda{int(fim_perda)}'
            terminais[chave].add(threshold,p_solo,acao)
    escrever(args.saida,dict(versao='1.3',marcadores_observados=len(distrib),decisoes=sum(d.n for d in distrib.values()),
                            marcadores=[dict(pontos=p,**d.resumo()) for p,d in sorted(distrib.items())],
                            condicoes_fim={k:d.resumo() for k,d in terminais.items()}))
    print('Marcadores:',args.saida,flush=True)


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('fase',choices=['grelha','passe','avaliar','comparar','consulta','detalhar'])
    p.add_argument('--modelo',type=Path,default=ROOT / 'modelos' / 'modelo_licitacao.json')
    p.add_argument('--grelha',type=Path,default=ROOT / 'modelos' / 'modelo_marcador_simulado.json')
    p.add_argument('--passe-modelo',type=Path,default=ROOT / 'modelos' / 'modelo_passe_simulado.json')
    p.add_argument('--saida',type=Path,default=ROOT / 'resultados' / 'exp1_3_limiares' / 'resultados_limiares.json')
    p.add_argument('--registo',type=Path,default=ROOT / 'resultados' / 'exp1_3_limiares' / 'registo_limiares.csv.gz')
    p.add_argument('--workers',type=int,default=6)
    p.add_argument('--distribuicoes',type=int,default=5000)
    p.add_argument('--bloco',type=int,default=250)
    p.add_argument('--bootstrap',type=int,default=200)
    p.add_argument('--passe-partidas',type=int,default=20000)
    p.add_argument('--partidas',type=int,default=50000)
    p.add_argument('--nota',type=float,default=65)
    p.add_argument('--pontos',type=int,nargs=3,default=(0,0,0),help='HA-P, HA-B, HA-C')
    p.add_argument('--atual',type=int)
    p.add_argument('--lider',choices=['B','C'],default='B')
    p.add_argument('--passagens',type=int,choices=range(3),default=0)
    args=p.parse_args()
    if args.fase=='detalhar':
        if args.saida.exists():p.error('Saída existente.')
        detalhar(args)
        return
    dados=json.loads(args.modelo.read_text(encoding='utf-8'))
    if args.fase=='grelha':
        if args.grelha.exists() or args.distribuicoes<1 or args.bloco<1 or args.bootstrap<1:p.error('Grelha existente ou parâmetros inválidos.')
        grelha(args,dados)
    elif args.fase=='passe':
        if args.passe_modelo.exists() or args.passe_partidas<1:p.error('Modelo existente ou partidas inválidas.')
        treinar_passe(args,dados)
    elif args.fase=='avaliar':
        if args.saida.exists() or args.registo.exists() or args.partidas<1:p.error('Saída existente ou partidas inválidas.')
        avaliar(args,dados,json.loads(args.grelha.read_text(encoding='utf-8')),json.loads(args.passe_modelo.read_text(encoding='utf-8')))
    elif args.fase=='comparar':
        if args.saida.exists() or args.partidas<1:p.error('Saída existente ou partidas inválidas.')
        comparar(args,dados,json.loads(args.grelha.read_text(encoding='utf-8')),json.loads(args.passe_modelo.read_text(encoding='utf-8')))
    else:
        if not all(0<=x<10 for x in args.pontos) or (args.atual is not None and (not 45<=args.atual<=115 or args.passagens>1)):
            p.error('Marcador ou leilão inválido.')
        consulta(args,dados,json.loads(args.grelha.read_text(encoding='utf-8')),json.loads(args.passe_modelo.read_text(encoding='utf-8')))


if __name__=='__main__':main()
