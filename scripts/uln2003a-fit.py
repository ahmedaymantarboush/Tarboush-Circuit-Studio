import numpy as np
from scipy.optimize import fsolve, least_squares
VT=0.025852
def em(vb,vc,ve,Is,bf):
    vbe=min((vb-ve)/VT,80); vbc=min((vb-vc)/VT,80)
    icc=Is*(np.exp(vbe)-1); ice=Is*(np.exp(vbc)-1)
    IB=icc/bf+ice/1.0; IC=icc-ice*2.0
    return IB,IC
def solve(vin,vc,P,x0=None):
    Is1,Is2,bf1,bf2=P
    def f(x):
        vb,vm=x
        IB1,IC1=em(vb,vc,vm,Is1,bf1); IB2,IC2=em(vm,vc,0,Is2,bf2)
        return [(vin-vb)/2700-IB1-vb/7200, IC1+IB1-IB2-vm/3000]
    best=None
    for g in [(1.3,0.65),(1.0,0.5),(0.9,0.5),(2,1)]:
        s,info,ier,_=fsolve(f,g,full_output=True)
        if ier==1: best=s;break
    vb,vm=best
    IB1,IC1=em(vb,vc,vm,Is1,bf1); IB2,IC2=em(vm,vc,0,Is2,bf2)
    II=(vin-vb)/2700
    return II,IC1+IC2,vb,vm
def sat_ic(II_target,vce,P):
    # find vin giving II_target at vc=vce, return IC
    lo,hi=0.5,8
    for _ in range(60):
        mid=(lo+hi)/2
        II,IC,_,_=solve(mid,vce,P)
        if II<II_target: lo=mid
        else: hi=mid
    return IC,mid
def resid(p):
    P=(10**p[0],10**p[1],10**p[2],10**p[3])
    r=[]
    for II,vce,ic in [(250e-6,0.9,0.1),(350e-6,1.0,0.2),(500e-6,1.2,0.35)]:
        IC,_=sat_ic(II,vce,P); r.append(np.log(IC/ic))
    II,_,_,_=solve(3.85,5,P); r.append(np.log(II/0.93e-3))
    return r
p0=[-14,-14,2.5,2.5]
res=least_squares(resid,p0,bounds=([-20,-20,0.5,0.5],[-8,-8,5,5]))
P=[10**v for v in res.x]; print(P,res.fun)
for II,vce,ic in [(250e-6,0.9,0.1),(350e-6,1.0,0.2),(500e-6,1.2,0.35)]:
    print(II,vce,ic,sat_ic(II,vce,P))
print('II@3.85',solve(3.85,5,P)[0]); 
for ic in [0.2,0.25,0.3]:
    # find vin giving IC=ic at vce 2
    lo,hi=1,8
    for _ in range(60):
        mid=(lo+hi)/2
        if solve(mid,2.0,P)[1]<ic: lo=mid
        else: hi=mid
    print('VI(on) IC',ic,mid, 'II',solve(mid,2.0,P)[0])
print('table')
for vin in [2.0,2.2,2.4,2.6,2.8,3.0,3.5,3.85,5]:
    II,IC,vb,vm=solve(vin,2.0,P); print(vin,II*1e3,IC*1e3,vb,vm)
