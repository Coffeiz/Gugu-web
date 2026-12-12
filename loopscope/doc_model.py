# -*- coding: utf-8 -*-
"""把所有讨论结论汇总成单一数据源, 供文档生成使用"""
import math, json

COST=0.001
PX_NOM, GIFT = 0.00375, 0.5
FREE_Q, FREE_USE = 700, 0.40
CH = 0.036
SELF_FIX, HR = 200.0, 20000.0
A={"中国":{"a":0.45,"s":0.20,"c":0.098},"海外":{"a":0.30,"s":0.15,"c":0.035}}

# 实测 12 轮 (LoopScope, 2026-12-03)
RUNS=[("run-ed887c","21:56",2,52.6,"正常"),("run-8cb80c","21:57",2,58.2,"正常"),
("run-7bfb69","22:03",2,64.5,"正常"),("run-4c4568","22:11",2,23.7,"正常"),
("run-7a8573","22:14",3,84.1,"正常"),("run-06e7fd","22:21",3,61.4,"正常"),
("run-b3165d","22:23",4,40.4,"正常"),("run-541e51","22:27",2,52.2,"正常"),
("run-5ce8d9","22:01",9,248.7,"长上下文"),("run-f1f0dd","22:03+",6,162.8,"中上下文"),
("run-85e68f","22:30",14,304.2,"长上下文"),("run-30bd6f","22:06",4,361.7,"缓存失效"),
("run-a0210d","22:41",1,22.1,"短")]
TOTAL_CR=1335.5; TOTAL_CALLS=56; HEAVY=111.3
FIT=[("0–60k",4,14.2,1967,2141),("60k–100k",12,16.6,1510,3088),
("100k–150k",17,22.1,1818,2638),("150k–300k",17,29.0,1687,2569)]

# 三档
SEG={}
for name,per,r,calls,cr_call in [("轻度",7,0.05,2,14.2),("中度",15,0.10,4,22.1)]:
    mix=(1-r)*calls*cr_call + r*calls*2*cr_call*1.4; n=per*30
    SEG[name]=dict(per=per,tasks=n,mix=mix,month=n*mix)
SEG["重度"]=dict(per=60,tasks=1800,mix=HEAVY,month=1800*HEAVY)
MIXP={"轻度":0.60,"中度":0.30,"重度":0.10}

def pack(price):
    # 用整数分避免浮点边界: 名义cr = price/PX_NOM, 向下取整到50的倍数
    nc = int(math.floor((price/PX_NOM + 1e-6)/50.0))*50
    if nc <= 0: nc = 50
    return nc, nc*GIFT, nc*1.5

TIERS=[("体验",9.9),("轻享",19.9),("标准",49.9),("进阶",99.9),("旗舰",199.9),("超旗舰",399.9),("订阅",519.0)]
TIER_ROWS=[]
for name,price in TIERS:
    nc,g,tot=pack(price)
    TIER_ROWS.append(dict(name=name,price=price,nominal=nc,gift=g,total=tot,
        light=tot/SEG["轻度"]["mix"],mid=tot/SEG["中度"]["mix"],heavy=tot/SEG["重度"]["mix"],
        cost=tot*COST,margin=1-tot*COST/price))

def packcost(name):
    """用户按需买包: 优先选能覆盖月需求的最小单包; 不足则用最接近的档位乘包数.
    排除"拆成很多小包"的异常解(单价相同但包数过多, 非真实购买行为)."""
    need=SEG[name]["month"]
    best=None
    for tname,price in TIERS:
        total=pack(price)[2]
        if total >= need:
            if best is None or price < best[1]:
                best=(tname,price,1)
    if best: return best[1], need*COST
    # 最大档位按包数向上取整
    tname,price=TIERS[-1]; total=pack(price)[2]
    n=math.ceil(need/total)
    return n*price, need*COST
SEGP={}; SEGC={}
for name in SEG:
    p,c=packcost(name); SEGP[name]=p; SEGC[name]=c
ARPP=sum(MIXP[k]*SEGP[k] for k in MIXP); MCp=sum(MIXP[k]*SEGC[k] for k in MIXP)

def scale(mkt,R):
    p=A[mkt]; mau=R*p["a"]; paid=mau*p["c"]; free=mau-paid
    rev=paid*ARPP; mc=paid*MCp; fc=free*(FREE_Q*FREE_USE*COST); ch=rev*CH
    op=mc+fc+ch+SELF_FIX+HR+rev*0.02
    net=rev-op
    return dict(R=R,mau=mau,dau=mau*p["s"],paid=paid,free=free,rev=rev,arr=rev*12,
        mc=mc,fc=fc,ch=ch,op=op,net=net,margin=net/rev)

SCALES=[]
for mkt in ["中国","海外"]:
    for R in [1000,5000,10000,50000,100000,500000,1000000]:
        d=scale(mkt,R); d["mkt"]=mkt; SCALES.append(d)

def be(mkt):
    lo,hi=1,2000000
    while lo<=hi:
        mid=(lo+hi)//2
        if scale(mkt,mid)["net"]>=0: hi=mid-1
        else: lo=mid+1
    return lo
BE={m:be(m) for m in ["中国","海外"]}

# 敏感度: 免费额度使用率
SENS_FREE=[]
for u in [0.20,0.40,0.60,0.80,1.00]:
    row={"u":u}
    for mkt in ["中国","海外"]:
        p=A[mkt]; R=100000; mau=R*p["a"]; paid=mau*p["c"]; free=mau-paid
        rev=paid*ARPP; net=rev-(paid*MCp)-(free*FREE_Q*u*COST)-(rev*CH)-SELF_FIX-HR-(rev*0.02)
        row[mkt]=net
    SENS_FREE.append(row)

if __name__=="__main__":
    print("档位:",[(r["name"],r["price"],int(r["total"])) for r in TIER_ROWS])
    print("ARPPU %.2f MC %.2f margin %.1f%%"%(ARPP,MCp,(1-MCp/ARPP)*100))
    print("BE:",BE)
    print("SEG:",{k:(round(v["mix"],1),int(v["month"])) for k,v in SEG.items()})
    print("SEGP:",SEGP)
