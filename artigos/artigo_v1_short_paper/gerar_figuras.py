"""Gera as figuras vetoriais do artigo diretamente dos resultados da simulação."""
from pathlib import Path
import json
import numpy as np
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
import seaborn as sns
from matplotlib.ticker import PercentFormatter

ROOT=Path(__file__).resolve().parent.parent.parent
OUT=Path(__file__).resolve().parent/'figuras'
OUT.mkdir(exist_ok=True)
def load(rel):
    return json.loads((ROOT/rel).read_text(encoding='utf-8'))

sns.set_theme(style='whitegrid',context='paper',font_scale=1.2,rc={'font.family':'DejaVu Sans','axes.spines.top':False,'axes.spines.right':False,'grid.alpha':.35,'pdf.fonttype':42,'axes.labelcolor':'#263746','text.color':'#263746'})
blue='#286A8A';green='#1B806F';ochre='#C6842C';grey='#8796A0';deep='#283E4C'

def save(fig,name):
    fig.savefig(OUT/(name+'.pdf'),bbox_inches='tight',pad_inches=.05)
    plt.close(fig)

m=load('resultados/exp1_2_marcador/resultados_marcador.json');r=load('resultados/exp1_3_limiares/resultados_limiares.json');c=load('resultados/exp1_3_limiares/resultados_nova_politica.json')
ps=m['mesas']['HA-B/HA-C']; names=list(ps); x=np.arange(len(names));
fig,axs=plt.subplots(1,2,figsize=(9,3.0),layout='constrained',gridspec_kw={'width_ratios':[1.15,1]})
solo=[ps[p]['isoladas_pct'] for p in names];shared=[ps[p]['partilhadas_pct'] for p in names];total=[ps[p]['vitoria_pct'] for p in names]
axs[0].bar(x,solo,color=blue,label='Individual');axs[0].bar(x,shared,bottom=solo,color=green,label='Partilhada')
for i,t in enumerate(total):axs[0].text(i,t+.7,f'{t:.1f}'.replace('.',',')+'%',ha='center',fontsize=9)
axs[0].set(xticks=x,xticklabels=names,ylim=(0,52),ylabel='Vitórias da partida (%)',title='a) Resultado por partida');axs[0].legend(loc='upper left',frameon=False,ncols=2,fontsize=8)
axs[1].plot(x,[ps[p]['ataques_pct'] for p in names],marker='o',label='Rondas a solo',color=ochre,linewidth=2)
axs[1].plot(x,[ps[p]['sucesso_pct'] for p in names],marker='s',label='Sucesso a solo',color=deep,linewidth=2)
axs[1].set(xticks=x,xticklabels=names,ylim=(0,80),ylabel='Percentagem (%)',title='b) Frequência e sucesso dos contratos');axs[1].legend(frameon=False,loc='lower right',fontsize=8);save(fig,'perfis')

A=r['distribuicoes']; stages=['0-3','4-6','7-8','9'];xx=np.arange(4)
fig,axs=plt.subplots(1,2,figsize=(9,3.0),layout='constrained',gridspec_kw={'width_ratios':[1,1.15]})
for pos,label,col in [('vantagem','Vantagem',blue),('empatado','Empate',grey),('desvantagem','Desvantagem',ochre)]:
    vals=[A[f'minimo/etapa_posicao/{e}/{pos}'] for e in stages]
    axs[0].plot(xx,[v['mediana'] for v in vals],marker='o',label=label,color=col,linewidth=2)
    axs[0].fill_between(xx,[v['p25'] for v in vals],[v['p75'] for v in vals],color=col,alpha=.12)
axs[0].set(xticks=xx,xticklabels=['0–3','4–6','7–8','9'],xlabel='Maior pontuação no marcador',ylabel='Limiar de vitória a solo (%)',ylim=(0,82),title='a) Fase e posição');axs[0].legend(frameon=False,fontsize=8)
vals=[A[f'premio/{i}'] for i in range(1,9)];x=np.arange(1,9); med=np.array([v['mediana'] for v in vals]);low=np.array([v['p05'] for v in vals]);high=np.array([v['p95'] for v in vals])
axs[1].vlines(x,low,high,color=grey,linewidth=1.5,label='P5–P95 do limiar');axs[1].vlines(x,[v['p25'] for v in vals],[v['p75'] for v in vals],color=blue,linewidth=7,label='50% central');axs[1].scatter(x,med,color='white',edgecolor=deep,zorder=3,s=22,label='Mediana');axs[1].plot(x,[v['prob_media'] for v in vals],marker='D',color=ochre,linewidth=1.8,label='Sucesso estimado médio')
axs[1].set(xticks=x,xticklabels=['45','55','65','75','85','95','105','115'],xlabel='Início do escalão da aposta',ylabel='Probabilidade (%)',ylim=(0,105),title='b) Limiar e sucesso por escalão');axs[1].legend(frameon=False,fontsize=7.6,loc='upper left',ncols=2);save(fig,'limiares')

fig,ax=plt.subplots(figsize=(7.8,2.1),layout='constrained');vals=[m['diferencas_pp']['HA-B/HA-C'][k] for k in ['HA-M - HA-B','HA-P0 - HA-B','HA-P - HA-B','HA-P - HA-P0']];labels=['Intermédio − equilibrado','Probabilidade − equilibrado','HA-P − equilibrado','Efeito do marcador (P − P0)','Modelo 1.3 − HA-P'];means=[v['media'] for v in vals]+[c['diferenca_pp']];intervals=[v['ic95'] for v in vals]+[c['ic95']];yy=np.arange(5)
for i,(v,(l,u)) in enumerate(zip(means,intervals)):
    ax.errorbar(v,i,xerr=[[v-l],[u-v]],fmt='o',color=grey if i==4 else green,capsize=3)
ax.axvline(0,color=deep,ls='--',lw=1);ax.set(yticks=yy,yticklabels=labels,xlabel='Diferença na taxa de vitória (pontos percentuais)',xlim=(-1.5,11));ax.invert_yaxis();save(fig,'diferencas')
print('Figuras criadas:', ', '.join(p.name for p in OUT.glob('*.pdf')))
