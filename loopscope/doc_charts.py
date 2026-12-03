# -*- coding: utf-8 -*-
"""用 PIL 绘制深色风格图表(遵循用户偏好: 深色背景/分区带/角色配色/橙色消息总线)"""
from PIL import Image, ImageDraw, ImageFont
import math, os

FONT="/System/Library/Fonts/Hiragino Sans GB.ttc"
def F(sz, idx=0):
    return ImageFont.truetype(FONT, sz, index=idx)

BG=(18,20,26); PANEL=(26,29,38); LINE=(46,52,66); TEXT=(233,237,244); DIM=(150,160,175)
C_BLUE=(88,166,255); C_TEAL=(95,215,195); C_AMBER=(240,180,90); C_ROSE=(255,130,140)
C_PURPLE=(180,150,255); C_GREEN=(130,215,140); ORANGE=(255,150,60); GRID=(38,43,55)

def panel(dr, box, title=None, sub=None):
    x0,y0,x1,y1=box
    dr.rounded_rectangle([x0,y0,x1,y1], radius=10, fill=PANEL, outline=LINE, width=1)
    if title:
        dr.text((x0+16,y0+12), title, font=F(19,1), fill=TEXT)
    if sub:
        dr.text((x0+16,y0+38), sub, font=F(13), fill=DIM)

def chart_cost_curve(path):
    """单次调用credits vs 上下文规模 拟合曲线"""
    W,H=1080,520
    im=Image.new("RGB",(W,H),BG); dr=ImageDraw.Draw(im)
    dr.text((34,22),"单次模型调用成本随上下文增长",font=F(24,1),fill=TEXT)
    dr.text((34,56),"实测 56 次调用拟合 · 命中率≥90% 的正常轮次",font=F(14),fill=DIM)
    x0,y0,x1,y1=110,110,1020,430
    for g in range(5):
        y=y1-(y1-y0)*g/4
        dr.line([x0,y,x1,y],fill=GRID,width=1)
        dr.text((x0-58,y-9),f"{g*7.5:.0f}",font=F(13),fill=DIM)
    dr.text((28,265),"credits / 调用",font=F(13),fill=DIM)
    xs=[0,60000,100000,150000,300000]
    ys=[14.2,16.6,22.1,29.0]
    pts=[]
    for xv,yv in zip(xs,ys):
        px=x0+(xv/300000)*(x1-x0); py=y1-(yv/30)*(y1-y0)
        pts.append((px,py))
    dr.line(pts,fill=ORANGE,width=3,joint="curve")
    for (px,py),yv in zip(pts,ys):
        dr.ellipse([px-7,py-7,px+7,py+7],fill=ORANGE,outline=BG,width=2)
        dr.text((px-26,py-32),f"{yv:.1f}",font=F(16,1),fill=TEXT)
    for xv in xs:
        px=x0+(xv/300000)*(x1-x0)
        dr.text((px-26,y1+14),f"{xv//1000}k",font=F(13),fill=DIM)
    dr.text((x0,y1+38),"上下文规模 (tokens)",font=F(13),fill=DIM)
    # 右侧提示
    dr.rounded_rectangle([700,120,1000,230],radius=8,fill=(38,32,26),outline=(120,85,45),width=1)
    dr.text((716,136),"每翻一档 +30%",font=F(17,1),fill=ORANGE)
    dr.text((716,164),"缓存按 0.1 计费但基数在涨",font=F(13),fill=DIM)
    dr.text((716,186),"这是上下文治理的直接成本依据",font=F(13),fill=DIM)
    im.save(path); return path

def chart_tiers(path):
    """七档套餐与三层用户覆盖"""
    W,H=1080,600
    im=Image.new("RGB",(W,H),BG); dr=ImageDraw.Draw(im)
    dr.text((34,22),"七档套餐与三层用户覆盖",font=F(24,1),fill=TEXT)
    dr.text((34,56),"名义 ¥0.00375/cr + 送 50% credit → 实际 ¥0.0025/cr · 实际毛利 60%",font=F(14),fill=DIM)
    data=[("体验",9.9,3900,128,38,36),("轻享",19.9,7950,257,76,71),
          ("标准",49.9,19950,644,191,179),("进阶",99.9,39900,1291,383,359),
          ("旗舰",199.9,79950,2583,766,718),("超旗舰",399.9,159900,5168,1534,1437),
          ("订阅",519.0,207600,6706,1990,1865)]
    # 三列分组, 每列一个系列, 独立基线
    colw=280; gapx=44; x0=170; y0=118; rowh=62
    cols=[("轻度 31.0 cr/次",C_TEAL,x0),("中度 104.3 cr/次",C_BLUE,x0+colw+gapx),
          ("重度 111.3 cr/次",C_AMBER,x0+2*(colw+gapx))]
    for nm,c,xp in cols:
        dr.text((xp,y0-30),nm,font=F(15,1),fill=c)
    mx=6900; barw=colw-72
    for i,(nm,pr,tot,l,m,h) in enumerate(data):
        yy=y0+i*rowh
        dr.text((20,yy+8),nm,font=F(16,1),fill=TEXT)
        dr.text((20,yy+30),"¥%s"%pr,font=F(13),fill=DIM)
        for val,c,xp in [(l,C_TEAL,x0),(m,C_BLUE,x0+colw+gapx),(h,C_AMBER,x0+2*(colw+gapx))]:
            w=max(4,val/mx*barw)
            dr.rounded_rectangle([xp,yy+12,xp+w,yy+34],radius=4,fill=c)
            # 标签统一放条右侧, 避免被条裁切
            lab=f"{val:,.0f}"
            lw=dr.textlength(lab,font=F(13,1))
            dr.text((xp+w+8,yy+13),lab,font=F(13,1),fill=TEXT)
        if i<len(data)-1:
            dr.line([20,yy+48,1060,yy+48],fill=GRID,width=1)
    dr.text((20,y0+len(data)*rowh+4),"条长 = 该档位可执行的任务次数",font=F(13),fill=DIM)
    im.save(path); return path

def chart_scale(path):
    """规模利润曲线"""
    W,H=1080,560
    im=Image.new("RGB",(W,H),BG); dr=ImageDraw.Draw(im)
    dr.text((34,22),"自托管口径下的净利曲线",font=F(24,1),fill=TEXT)
    dr.text((34,56),"固定成本 ¥20,200/月（服务器 ¥200 + 人力 ¥20,000）· 中国市场",font=F(14),fill=DIM)
    x0,y0,x1,y1=140,132,1020,430
    pts=[(1000,-16402),(5000,-1214),(10000,17771),(50000,169658),(100000,359516),
         (500000,1878383),(1000000,3776966)]
    vmax=4000000; vmin=-40000
    def X(R):
        return x0+(math.log10(R)-3)/(math.log10(1000000)-3)*(x1-x0)
    def Y(v):
        return y1-(v-vmin)/(vmax-vmin)*(y1-y0)
    for g in range(5):
        yy=y0+(y1-y0)*g/4
        dr.line([x0,yy,x1,yy],fill=GRID,width=1)
        v=vmax-(vmax-vmin)*g/4
        lab=f"{v/10000:.0f}万" if abs(v)>=10000 else f"{v:,.0f}"
        dr.text((x0-84,yy-9),lab,font=F(13),fill=DIM)
    dr.text((20,y0-24),"月净利(元)",font=F(13),fill=DIM)
    zeroy=Y(0); dr.line([x0,zeroy,x1,zeroy],fill=(90,100,118),width=2)
    dr.text((x1+8,zeroy-8),"0",font=F(12),fill=DIM)
    coords=[(X(R),Y(v)) for R,v in pts]
    dr.line(coords,fill=ORANGE,width=3,joint="curve")
    for (px,py),(R,v) in zip(coords,pts):
        c=C_ROSE if v<0 else C_TEAL
        dr.ellipse([px-6,py-6,px+6,py+6],fill=c,outline=BG,width=2)
        lab=f"{v/10000:.1f}万" if abs(v)>=10000 else f"{v:,.0f}"
        dr.text((px-30,py-26),lab,font=F(12,1),fill=TEXT)
    for R in [1000,10000,100000,1000000]:
        px=X(R); dr.text((px-34,y1+14),f"{R//1000}k" if R>=1000 else str(R),font=F(13),fill=DIM)
    dr.text((x0,y1+38),"注册用户数",font=F(13),fill=DIM)
    # 平衡点标注
    dr.rounded_rectangle([640,140,1000,250],radius=8,fill=(38,32,26),outline=(120,85,45),width=1)
    dr.text((656,156),"盈亏平衡 ≈ 6,005 注册",font=F(17,1),fill=ORANGE)
    dr.text((656,184),"约 270 名付费用户",font=F(14),fill=TEXT)
    dr.text((656,206),"云托管口径为 16,526 注册",font=F(13),fill=DIM)
    dr.text((656,226),"自托管把门槛压到 1/3",font=F(13),fill=DIM)
    im.save(path); return path

def chart_cache(path):
    """缓存失效对总成本的影响"""
    W,H=1080,520
    im=Image.new("RGB",(W,H),BG); dr=ImageDraw.Draw(im)
    dr.text((34,22),"一次缓存失效，独占 27% 成本",font=F(24,1),fill=TEXT)
    dr.text((34,56),"14 轮实测 · 单次失效 255 cr 相当于 3.5 次普通任务",font=F(14),fill=DIM)
    # 12轮 credits 分布, 按类型着色
    rows=[("run-30bd6f",361.7,C_AMBER,"失效"),("run-85e68f",304.2,C_BLUE,"长上下文"),
          ("run-5ce8d9",248.7,C_BLUE,"长上下文"),("run-f1f0dd",162.8,C_BLUE,"中上下文"),
          ("run-7a8573",84.1,C_TEAL,"正常"),("run-7bfb69",64.5,C_TEAL,"正常"),
          ("run-06e7fd",61.4,C_TEAL,"正常"),("run-8cb80c",58.2,C_TEAL,"正常"),
          ("run-d1e243",57.5,C_TEAL,"正常"),("run-ed887c",52.6,C_TEAL,"正常"),
          ("run-541e51",52.2,C_TEAL,"正常"),("run-b3165d",40.4,C_TEAL,"正常"),
          ("run-4c4568",23.7,C_TEAL,"正常"),("run-a0210d",22.1,C_TEAL,"短")]
    x0,y0=200,118; rowh=27; barw=520; mx=380
    for i,(rid,v,c,tag) in enumerate(rows):
        yy=y0+i*rowh
        dr.text((20,yy+3),rid,font=F(13),fill=TEXT)
        w=max(4,v/mx*barw)
        dr.rounded_rectangle([x0,yy+2,x0+w,yy+20],radius=4,fill=c)
        dr.text((x0+w+8,yy+2),f"{v:.0f}",font=F(13,1),fill=TEXT)
        dr.text((760,yy+3),tag,font=F(12),fill=DIM)
    dr.text((20,y0+len(rows)*rowh+10),"单轮 credits（14 轮，共 1,335.5 cr）",font=F(13),fill=DIM)
    # 右侧结论
    dr.rounded_rectangle([860,140,1050,300],radius=8,fill=(38,32,26),outline=(120,85,45),width=1)
    dr.text((874,156),"失效 1 轮",font=F(16,1),fill=ORANGE)
    dr.text((874,182),"361.7 cr",font=F(15,1),fill=TEXT)
    dr.text((874,206),"= 全部的 27%",font=F(13),fill=DIM)
    dr.text((874,232),"单次调用",font=F(13),fill=DIM)
    dr.text((874,252),"255 cr",font=F(15,1),fill=ORANGE)
    dr.text((874,274),"= +750%",font=F(13),fill=DIM)
    im.save(path); return path

def chart_flow(path):
    """从用量到价格的推导链"""
    W,H=1080,420
    im=Image.new("RGB",(W,H),BG); dr=ImageDraw.Draw(im)
    dr.text((34,22),"推导链：实测用量 → 用户分层 → 套餐档位 → 运营模型",font=F(24,1),fill=TEXT)
    dr.text((34,56),"每一环都有数据来源，不靠拍脑袋",font=F(14),fill=DIM)
    steps=[("① 实测基线","LoopScope 56 次调用\n1,335.5 cr",C_BLUE),
           ("② 成本曲线","上下文每翻一档\n单次 +30%",C_TEAL),
           ("③ 三层用户","轻 31.0 / 中 104.3\n重 111.3 cr",C_AMBER),
           ("④ 七档套餐","名义 0.00375\n+送 50% → 毛利 60%",C_PURPLE),
           ("⑤ 运营模型","自托管固定 20,200\n中国平衡 6,005 注册",C_GREEN)]
    bw=180; gap=20; x=40
    for i,(t,d,c) in enumerate(steps):
        dr.rounded_rectangle([x,130,x+bw,330],radius=10,fill=PANEL,outline=c,width=2)
        dr.text((x+14,148),t,font=F(17,1),fill=c)
        for j,line in enumerate(d.split("\n")):
            dr.text((x+14,196+j*26),line,font=F(13),fill=TEXT)
        if i<len(steps)-1:
            ax=x+bw+4; dr.line([ax,230,ax+gap-10,230],fill=ORANGE,width=3)
            dr.polygon([(ax+gap-10,224),(ax+gap,230),(ax+gap-10,236)],fill=ORANGE)
        x+=bw+gap
    im.save(path); return path

if __name__=="__main__":
    out="doc_charts_out"
    os.makedirs(out,exist_ok=True)
    print(chart_cost_curve(f"{out}/c1_cost_curve.png"))
    print(chart_tiers(f"{out}/c2_tiers.png"))
    print(chart_scale(f"{out}/c3_scale.png"))
    print(chart_cache(f"{out}/c4_cache.png"))
    print(chart_flow(f"{out}/c5_flow.png"))
