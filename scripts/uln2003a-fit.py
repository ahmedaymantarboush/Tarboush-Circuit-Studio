# ULN2003A model fit (TI SLRS027T fig 7-2). Matches the three VCE(sat) saturation points; the II 0.93 mA at VI 3.85 V point is an
# open-collector test on the sheet (fig 6-4) but is fitted here with VCE = 0.7 V, so it is approximate (the open-collector KCL gives 0.957 mA).
import numpy as np, random
from scipy.optimize import least_squares
VT=0.025852
def em(vb,vc,ve,Is,bf):
    icc=Is*(np.exp(min((vb-ve)/VT,80))-1); ice=Is*(np.exp(min((vb-vc)/VT,80))-1)
    return icc/bf+ice, icc-ice*2.0
pts=[(250e-6,0.9,0.1),(350e-6,1.0,0.2),(500e-6,1.2,0.35)]
def res(x):
    Is1,Is2,bf1,bf2=[10**v for v in x[:4]]; r=[]
    for i,(II,vce,ic) in enumerate(pts):
        vb,vm=x[4+2*i],x[5+2*i]
        IB1,IC1=em(vb,vce,vm,Is1,bf1); IB2,IC2=em(vm,vce,0,Is2,bf2)
        r+= [ (II-IB1-(vb-vm)/7200)/II, (IC1+IB1+(vb-vm)/7200-IB2-vm/3000)/II, (IC1+IC2-ic)/ic ]
    # 3.85 V point, approximated with vc = 0.7 V (the sheet test is open collector), II 0.93 mA: vin 3.85 -> vb=3.85-.93e-3*2700
    vb,vm=x[10],x[11]; vc=0.7
    II=0.93e-3
    IB1,IC1=em(vb,vc,vm,Is1,bf1); IB2,IC2=em(vm,vc,0,Is2,bf2)
    r+=[(II-IB1-(vb-vm)/7200)/II,(IC1+IB1+(vb-vm)/7200-IB2-vm/3000)/II,(vb-(3.85-II*2700))/0.05]
    return r
best=[]
random.seed(5)
for k in range(300):
    x0=[random.uniform(-16,-11),random.uniform(-16,-11),random.uniform(0,2.8),random.uniform(0,2.8)]+[random.uniform(.9,1.6),random.uniform(.5,.9)]*4
    try: r=least_squares(res,x0,max_nfev=200)
    except Exception: continue
    best.append((r.cost,r.x))
best.sort(key=lambda t:t[0])
for c,x in best[:4]: print(c,[10**v for v in x[:4]],x[4:])
