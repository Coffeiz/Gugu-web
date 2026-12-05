# -*- coding: utf-8 -*-
"""生成《咕咕 Credit 定价与市场方案》Word 文档 —— 样式与辅助层"""
import os, math
from docx import Document
from docx.shared import Pt, Cm, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.oxml.ns import qn
from docx.oxml import OxmlElement

OUT="咕咕Credit定价与市场方案.docx"
CH_DIR="doc_charts_out"
CJK="Hiragino Sans GB"
C_DARK=(31,41,55); C_ACC=(219,112,32); C_GRAY=(107,114,128)
C_RED=(190,50,50); C_GREEN=(21,128,61)

doc=Document()
st=doc.styles['Normal']
st.font.name='Times New Roman'; st.font.size=Pt(10.5)
st.element.rPr.rFonts.set(qn('w:eastAsia'), CJK)
st.paragraph_format.space_after=Pt(5); st.paragraph_format.line_spacing=1.35
for i in range(1,4):
    h=doc.styles['Heading %d'%i]
    h.font.name='Times New Roman'
    h.element.rPr.rFonts.set(qn('w:eastAsia'), CJK)
    h.font.color.rgb=RGBColor(*C_DARK)
    h.font.size=Pt([17,13.5,11.5][i-1]); h.font.bold=True
sec=doc.sections[0]
sec.top_margin=Cm(2.2); sec.bottom_margin=Cm(2.0)
sec.left_margin=Cm(2.4); sec.right_margin=Cm(2.4)

def setfont(run, size=10.5, bold=False, color=None, mono=False):
    run.font.name='Consolas' if mono else 'Times New Roman'
    run._element.rPr.rFonts.set(qn('w:eastAsia'), CJK)
    run.font.size=Pt(size); run.font.bold=bold
    if color: run.font.color.rgb=RGBColor(*color)
    return run

def para(text="", size=10.5, bold=False, color=None, align=None, before=0, after=5, indent=0):
    p=doc.add_paragraph()
    if align: p.alignment=align
    p.paragraph_format.space_before=Pt(before); p.paragraph_format.space_after=Pt(after)
    if indent: p.paragraph_format.left_indent=Cm(indent)
    if text: setfont(p.add_run(text), size, bold, color)
    return p

def rich(parts, size=10.5, align=None, before=0, after=5, indent=0):
    p=doc.add_paragraph()
    if align: p.alignment=align
    p.paragraph_format.space_before=Pt(before); p.paragraph_format.space_after=Pt(after)
    if indent: p.paragraph_format.left_indent=Cm(indent)
    for t in parts:
        txt=t[0]; bold=t[1] if len(t)>1 else False
        col=t[2] if len(t)>2 else None; mono=t[3] if len(t)>3 else False
        setfont(p.add_run(txt), size, bold, col, mono)
    return p

def shade(cell, hexc):
    tcPr=cell._tc.get_or_add_tcPr()
    sh=OxmlElement('w:shd'); sh.set(qn('w:val'),'clear'); sh.set(qn('w:fill'),hexc)
    tcPr.append(sh)

def cell_text(cell, text, size=9.5, bold=False, color=None, align=None):
    cell.text=""
    p=cell.paragraphs[0]
    p.paragraph_format.space_before=Pt(2.5); p.paragraph_format.space_after=Pt(2.5)
    p.paragraph_format.line_spacing=1.15
    if align: p.alignment=align
    setfont(p.add_run(str(text)), size, bold, color)

def table(headers, rows, widths=None, size=9.5, header_fill="1F2937",
          zebra="F4F7FB", aligns=None, highlight=None, bold_col0=True):
    t=doc.add_table(rows=1, cols=len(headers))
    t.style='Table Grid'; t.alignment=WD_TABLE_ALIGNMENT.CENTER; t.autofit=False
    for i,htxt in enumerate(headers):
        c=t.rows[0].cells[i]; shade(c, header_fill)
        cell_text(c, htxt, size, True, (255,255,255), WD_ALIGN_PARAGRAPH.CENTER)
    for ri,row in enumerate(rows):
        cells=t.add_row().cells
        for ci,val in enumerate(row):
            c=cells[ci]
            if zebra and ri%2==1: shade(c, zebra)
            al=None
            if aligns:
                if aligns[ci]=='r': al=WD_ALIGN_PARAGRAPH.RIGHT
                elif aligns[ci]=='c': al=WD_ALIGN_PARAGRAPH.CENTER
            col=None; bold=bold_col0 and ci==0
            if highlight:
                hv=highlight(ri,ci,val)
                if hv: col=hv[0]; bold=True
            cell_text(c, val, size, bold, col, al)
    if widths:
        for r in t.rows:
            for i,w in enumerate(widths): r.cells[i].width=Cm(w)
    return t

def callout(title, lines, fill="FFF7ED", bar="DB7020", title_color=None):
    t=doc.add_table(rows=1, cols=1); t.alignment=WD_TABLE_ALIGNMENT.CENTER
    c=t.rows[0].cells[0]; shade(c, fill); c.text=""
    p=c.paragraphs[0]
    p.paragraph_format.space_before=Pt(4); p.paragraph_format.space_after=Pt(3)
    setfont(p.add_run(title), 10.5, True, title_color or C_ACC)
    for ln in lines:
        pp=c.add_paragraph()
        pp.paragraph_format.space_before=Pt(0); pp.paragraph_format.space_after=Pt(3)
        pp.paragraph_format.line_spacing=1.3
        setfont(pp.add_run(ln), 10, False, C_DARK)
    tcPr=c._tc.get_or_add_tcPr()
    borders=OxmlElement('w:tcBorders'); left=OxmlElement('w:left')
    left.set(qn('w:val'),'single'); left.set(qn('w:sz'),'24')
    left.set(qn('w:space'),'0'); left.set(qn('w:color'),bar)
    borders.append(left); tcPr.append(borders)
    doc.add_paragraph().paragraph_format.space_after=Pt(2)
    return t

def figure(path, caption, width=16.0):
    p=doc.add_paragraph(); p.alignment=WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before=Pt(6); p.paragraph_format.space_after=Pt(3)
    p.add_run().add_picture(path, width=Cm(width))
    cp=doc.add_paragraph(); cp.alignment=WD_ALIGN_PARAGRAPH.CENTER
    cp.paragraph_format.space_after=Pt(9)
    setfont(cp.add_run(caption), 9, False, C_GRAY)

def rule():
    p=doc.add_paragraph(); p.paragraph_format.space_before=Pt(2); p.paragraph_format.space_after=Pt(8)
    pPr=p._p.get_or_add_pPr()
    pbdr=OxmlElement('w:pBdr'); bot=OxmlElement('w:bottom')
    bot.set(qn('w:val'),'single'); bot.set(qn('w:sz'),'6')
    bot.set(qn('w:space'),'1'); bot.set(qn('w:color'),'D8DEE7')
    pbdr.append(bot); pPr.append(pbdr)

def pagebreak():
    doc.add_paragraph().add_run().add_break(WD_BREAK.PAGE)

def footer_pagenum():
    for s in doc.sections:
        p=s.footer.paragraphs[0]; p.alignment=WD_ALIGN_PARAGRAPH.CENTER
        setfont(p.add_run("咕咕 Credit 定价与市场方案  ·  "), 8.5, False, C_GRAY)
        r=p.add_run(); setfont(r, 8.5, False, C_GRAY)
        fld=OxmlElement('w:fldSimple'); fld.set(qn('w:instr'),'PAGE')
        p._p.append(fld)

# ================= 封面 =================
p=doc.add_paragraph(); p.paragraph_format.space_before=Pt(70)
p.alignment=WD_ALIGN_PARAGRAPH.CENTER
setfont(p.add_run("咕咕"), 34, True, C_DARK)
p=doc.add_paragraph(); p.alignment=WD_ALIGN_PARAGRAPH.CENTER
p.paragraph_format.space_after=Pt(4)
setfont(p.add_run("Credit 定价与市场方案"), 26, True, C_ACC)
p=doc.add_paragraph(); p.alignment=WD_ALIGN_PARAGRAPH.CENTER
p.paragraph_format.space_after=Pt(26)
setfont(p.add_run("从实测用量反推的定价模型、运营成本与规模盈亏"), 11.5, False, C_GRAY)
cover=[
 ("底座模型","MiniMax M3.1 Flash（国内价 ¥1 / 缓存 ¥0.1 / 输出 ¥4 每百万 token）"),
 ("计量单位","加权 token（credit），1 cr = ¥0.001"),
 ("定价模式","单次购买（加油包），名义 ¥0.00375/cr + 送 50% credit → 实际毛利 60%"),
 ("数据基线","LoopScope 实测 14 轮 / 56 次模型调用 / 1,335.5 cr"),
 ("部署口径","自托管（服务器 ¥200 + 人力 ¥20,000 = ¥20,200/月 固定成本）"),
 ("文档状态","草案 —— 转化率与存储/带宽仍待实测校准"),
]
t=doc.add_table(rows=0, cols=2); t.style='Table Grid'; t.alignment=WD_TABLE_ALIGNMENT.CENTER
for k,v in cover:
    cells=t.add_row().cells
    shade(cells[0],"1F2937"); shade(cells[1],"F8FAFC")
    cell_text(cells[0],k,10,True,(255,255,255))
    cell_text(cells[1],v,10,False,C_DARK)
    cells[0].width=Cm(3.2); cells[1].width=Cm(12.6)
p=doc.add_paragraph(); p.alignment=WD_ALIGN_PARAGRAPH.CENTER
p.paragraph_format.space_before=Pt(30)
setfont(p.add_run("2026-12-03  ·  咕咕内部方案"), 10, False, C_GRAY)
pagebreak()

# ================= 目录 =================
doc.add_heading("目录", level=1)
toc=[("一","执行摘要","核心结论、关键数字速查、三条判断"),
 ("二","成本基线与 Credit 计量","单价、公式、为什么用加权 token"),
 ("三","实测校准","14 轮真实用量、成本曲线、缓存失效"),
 ("四","用户分层","轻/中/重三档的定义与单客经济性"),
 ("五","套餐档位设计","七档结构、覆盖能力、赠送与收款规则"),
 ("六","免费额度","额度设定、覆盖测算、获客成本视角"),
 ("七","运营成本与规模模型","自托管口径、规模利润表、盈亏平衡"),
 ("八","市场锚点与风险","真实收入参照、结构性事实、四条主要风险"),
 ("九","待校准清单","上线前必须实测的八个数与三个技术动作")]
for num,tit,desc in toc:
    p=doc.add_paragraph(); p.paragraph_format.space_after=Pt(7)
    setfont(p.add_run(num+"   "), 11, True, C_ACC)
    setfont(p.add_run(tit), 11, True, C_DARK)
    setfont(p.add_run("   —  "+desc), 9.5, False, C_GRAY)
pagebreak()

# ================= 一、执行摘要 =================
doc.add_heading("一、执行摘要", level=1)
para("这份方案与前一版最大的不同是：定价不再建立在估算的 token 结构上，而是建立在 LoopScope 抓到的 14 轮真实用量上。实测推翻了原方案的核心假设，也顺手暴露了一个更危险的成本结构问题。", after=8)
doc.add_heading("1.1 核心结论", level=2)
summary=[
 ("1","成本基线未变","MiniMax M3.1 Flash 国内价：输入 ¥1、缓存读取 ¥0.1、输出 ¥4（每百万 token）。缓存写入不额外收费，推理恒开不可关闭。"),
 ("2","单任务成本被低估 40–60%","原方案假定普通任务 39 cr、长任务 345 cr、混合均值 69.6 cr；实测为普通 54.9 cr、重度 111.3 cr。混合均值高 60%。"),
 ("3","真正的成本黑洞是缓存失效","一次失效事件单次调用 255 cr，是正常调用的 8 倍，独占 14 轮总成本的 27%。均值 90% 的缓存命中率没有意义，尾部才是账单。"),
 ("4","七档结构 + 送 50% credit","名义 ¥0.00375/cr 定价并送 50% credit，用户实际到手单价 ¥0.0025/cr，实际毛利 60%。实际毛利区间 60%–67%（取决于赠送额度使用率）。"),
 ("5","自托管把盈亏平衡压到 6,005 注册","固定成本仅 ¥20,200/月，净利率随规模从 42.8% 升至 91.1%。云托管口径的平衡点是 16,526 注册，自托管为其三分之一。")]
for num,title,body in summary:
    rich([(num+"  ",True,C_ACC),(title,True,C_DARK)], size=11, before=7, after=2)
    para(body, 10, indent=0.75, after=4)
figure(f"{CH_DIR}/c5_flow.png","图 0　方案推导链：每一环都有数据来源",16.0)
doc.add_heading("1.2 关键数字速查", level=2)
quick=[
 ["credit 换算","1 cr = ¥0.001（国内）","credits = (未命中input + 0.1×命中input + 4×output) / 1000"],
 ["名义单价","¥0.00375 / cr","送 50% 后用户实付单价 ¥0.0025 / cr"],
 ["实际毛利","60%（赠送用满）","赠送用不满时落在 60%–67%"],
 ["三层单任务","轻 31.0 / 中 104.3 / 重 111.3 cr","重度为 14 轮实测锚点"],
 ["混合均值","111.3 cr / 轮","原方案 69.6 cr，低估 37.5%"],
 ["加权 ARPPU","¥123.81 / 月","轻度 60% / 中度 30% / 重度 10%"],
 ["加权毛利率","69.3%","单付费用户月模型成本 ¥38.02"],
 ["免费额度","700 cr / 月","轻度可跑 22.6 次，中/重度 6–7 次"],
 ["固定成本","¥20,200 / 月","服务器 ¥200 + 人力 ¥20,000"],
 ["中国平衡点","6,005 注册 ≈ 270 付费","海外 27,043 注册 ≈ 350 付费"]]
table(["项目","数值","说明"], quick, widths=[3.0,5.4,7.4], size=9.5, aligns=['l','c','l'])
doc.add_heading("1.3 三条判断", level=2)
callout("判断一　19.9 元包月在当前成本结构下不成立", [
 "以 60% 毛利计算，19.9 元对应 9,950 cr。按中度用户单任务 104.3 cr、每月 450 任务计算，月需求 46,940 cr —— 即使用户全部用满赠送额度也覆盖不了，实际需要 ¥199.9 档。",
 "正确做法是让用户按需购买多包，而不是承诺一个月。承诺包月会让中度用户长期处于「额度不够」的状态，体验和数据都会变差。"])
callout("判断二　降毛利换次数是错误的交易", [
 "把毛利从 60% 降到 50%，19.9 元能跑的次数从 114 提升到 143，但单包利润从约 ¥12 降到约 ¥9.5。",
 "用户感知不到 71 次和 143 次的区别（他不会数任务），但你每包少赚 ¥2.5，且赠送额度用不满时毛利还会更低。真正该做的是上 effort 分档压低单次调用成本。"], "F0F9FF","2563EB")
callout("判断三　缓存失效必须当成事故来治", [
 "一次失效 255 cr，占 14 轮总成本的 27%，且完全不可预测。这是定价模型里最大的单点风险，任何档位设计都建立在「不频繁失效」这个假设上。",
 "应对手段是工程侧的：前缀字节稳定、记忆删除走追加而非改写、对 cache_ratio 归零做实时告警。这一项的价值大于任何调价动作。"], "F0FDF4","15803D")
pagebreak()

# ================= 二、成本基线 =================
doc.add_heading("二、成本基线与 Credit 计量", level=1)
doc.add_heading("2.1 模型单价（已核价）", level=2)
para("国内与海外的结构比完全一致（1 : 0.1 : 4），同一套 credit 公式全球通用，只是货币成本相差 6.67 倍。", after=6)
table(["口径","输入","缓存读取","输出","结构比"],
 [["国内（每百万 token）","¥1.0","¥0.1","¥4.0","1 : 0.1 : 4"],
  ["海外（每百万 token）","$0.15","$0.015","$0.60","1 : 0.1 : 4"],
  ["换算（汇率 6.7052）","¥1.0","¥0.10","¥4.0","—"]],
 widths=[5.2,3.2,3.0,3.0,2.4], size=9.5, aligns=['l','r','r','r','c'])
para("汇率基准为 CFETS 中间价 6.7052。", 9, color=C_GRAY, after=8)
doc.add_heading("2.2 Credit 计量公式", level=2)
para("公式公开、用户可自查：", after=4)
p=doc.add_paragraph(); p.alignment=WD_ALIGN_PARAGRAPH.CENTER
p.paragraph_format.space_before=Pt(2); p.paragraph_format.space_after=Pt(6)
setfont(p.add_run("credits = ( 未命中 input + 0.1 × 命中 input + 4 × output ) / 1000"), 12, True, C_ACC, mono=True)
table(["口径","1 credit 成本","普通任务","长任务"],
 [["国内","¥0.001","39 cr（估算）→ 54.9 cr（实测）","345 cr（估算）→ 420.5 cr（实测）"],
  ["海外","$0.00015","39 cr","345 cr"]],
 widths=[2.6,3.0,5.4,5.0], size=9.5, aligns=['l','c','l','l'])
doc.add_heading("2.3 为什么用「加权 token」", level=2)
table(["计量方式","问题"],
 [["按次数","长任务成本是普通任务的 8.8 倍，必然被重度用户打穿"],
  ["按原始 token","用户算不明白；且原始 token 不区分缓存命中与否，无法反映真实成本"],
  ["按加权 token","可预算、反映真实成本、换模型不改 credit 账面（只改乘数）"]],
 widths=[3.4,12.4], size=9.5)
doc.add_heading("2.4 三条计量硬规则", level=2)
rules=[
 ("不要同时暴露 token、次数、时长三种单位","中国青年报社调查（1,334 人）显示 58.6% 的用户觉得「额度算不明白」。单位越多越算不明白。"),
 ("不要把绝对值当卖点","Cursor、Claude、MiniMax 官方均只给倍率，不公布绝对额度。"),
 ("必须公布典型任务消耗样本","Manus 公开 3 个任务样本后被评「最买家友好的东西」；撤掉样本后又被称为「最买家友好的东西刚刚停止发布」。单次购买模式下透明度是唯一说服手段。")]
for i,(t_,b) in enumerate(rules,1):
    rich([("规则 %d　"%i, True, C_ACC),(t_, True, C_DARK)], size=10.5, before=6, after=2)
    para(b, 10, indent=0.75, after=3)
pagebreak()

# ================= 三、实测校准 =================
doc.add_heading("三、实测校准（本方案的核心增量）", level=1)
para("2026-12-03 启动 LoopScope 采集器后，抓到 14 轮真实对话的 56 次模型调用。以下是全量原始数据。", after=8)
doc.add_heading("3.1 14 轮实测明细", level=2)
rows=[]
for rid,tm,calls,cr,tag in sorted(RUNS,key=lambda x:-x[3]):
    rows.append([rid,tm,str(calls),f"{cr:.1f}",tag])
table(["run","起始","模型调用","credits","类型"], rows,
      widths=[4.0,2.2,2.4,3.0,4.2], size=9.5, aligns=['l','c','c','r','l'],
      highlight=lambda r,c,v: (C_RED,True) if (c==4 and v=="缓存失效") else None)
para("合计 56 次调用、1,335.5 credits、¥1.335；平均 111.3 cr/轮。正常轮均值 54.6 cr。",
     9.5, color=C_GRAY, after=8)
doc.add_heading("3.2 成本曲线：上下文每翻一档，单次调用 +30%", level=2)
figure(f"{CH_DIR}/c1_cost_curve.png","图 1　单次模型调用成本随上下文增长（56 次调用拟合）")
rows=[]
for lab,n,c,o,f in FIT:
    rows.append([lab,str(n),f"{c:.1f}",f"{o:,}",f"{f:,}",f"{c*0.001:.4f}"])
table(["上下文规模","样本数","credits / 调用","平均输出","平均 fresh","单次成本"],
      rows, widths=[2.6,2.0,3.0,2.6,2.8,2.8], size=9.5, aligns=['l','c','r','r','r','r'])
para("机制：缓存读取按 0.1 计费，但基数随上下文线性增长，所以总成本仍随上下文上升。上下文治理因此不只是体验问题，是直接的毛利问题。",
     9.5, color=C_GRAY, after=8)
doc.add_heading("3.3 关键发现：缓存失效才是账单", level=2)
figure(f"{CH_DIR}/c4_cache.png","图 2　14 轮单轮 credits 分布：一次失效独占 27%")
para("run-30bd6f 的第 3 次调用：上下文从 220,223 只增长到 227,425（+7,202），缓存命中却从 98.3% 掉到 0.1%，227,297 tokens 全部按原价计费，单次 255 cr。随后第 4 次调用上下文从 227,425 掉回 30,656，说明发生了截断重跑。",
     10, after=6)
table(["场景","命中率","单次调用成本","相对正常"],
 [["正常轮（53 次）","98%–99%","10–30 cr","基准"],
  ["首轮纯 fresh（1 次）","0%","46 cr","+55%"],
  ["缓存失效（实测）","0.1%","255 cr","+750%"]],
 widths=[4.2,3.0,3.6,3.0], size=9.5, aligns=['l','c','r','c'],
 highlight=lambda r,c,v: (C_RED,True) if r==2 else None)
callout("对定价的直接影响", [
 "「缓存命中率 90%」这个数必须从方案里删掉 —— 它掩盖了方差。",
 "正确表述是：正常轮 98%，但存在归零事件，单次影响 +750%。定价模型的敌人不是平均命中率，是尾部。",
 "工程动作优先级高于任何调价：前缀字节稳定、记忆删除走追加而非改写、对 cache_ratio 归零做实时告警。"], "FEF2F2","B91C1C", C_RED)
pagebreak()

# ================= 四、用户分层 =================
doc.add_heading("四、用户分层", level=1)
para("原方案的三层定义（轻度/中度/重度）保留，但单任务成本全部改用实测推导。重度层的 111.3 cr 是 14 轮实测锚点 —— 即本方案作者本人的真实用量，属于重度用户中的高段。", after=8)
doc.add_heading("4.1 三层定义与成本", level=2)
rows=[]
for name in ["轻度","中度","重度"]:
    s=SEG[name]
    basis = "拟合：上下文 <60k，1–2 次调用" if name=="轻度" else ("拟合：上下文 100k–150k，3–4 次调用" if name=="中度" else "实测：14 轮 56 次调用均值")
    rows.append([name,f"{s['per']} 任务/天",f"{s['tasks']}",f"{s['mix']:.1f}",f"{s['month']:,.0f}",f"¥{s['month']*COST:.2f}",basis])
table(["分层","任务/天","月任务","单任务 cr","月 credits","月成本","推导依据"],
      rows, widths=[1.8,2.0,1.8,2.2,2.4,2.0,4.0], size=9.5,
      aligns=['l','c','r','r','r','r','l'],
      highlight=lambda r,c,v: (C_ACC,True) if (r==2 and c in (0,3,5)) else None)
doc.add_heading("4.2 单客经济性", level=2)
rows=[]
for name in ["轻度","中度","重度"]:
    p_=SEGP[name]; c_=SEGC[name]
    rows.append([name,f"{SEG[name]['month']:,.0f}",f"¥{p_:.2f}",f"¥{c_:.2f}",f"¥{p_-c_:.2f}",f"{(p_-c_)/p_*100:.1f}%"])
rows.append(["加权（60/30/10）","—",f"¥{ARPP:.2f}",f"¥{MCp:.2f}",f"¥{ARPP-MCp:.2f}",f"{(ARPP-MCp)/ARPP*100:.1f}%"])
table(["分层","月需求 cr","月付","月模型成本","毛利","毛利率"], rows,
      widths=[3.6,2.6,2.4,2.8,2.2,2.4], size=9.5, aligns=['l','r','r','r','r','r'],
      highlight=lambda r,c,v: (C_DARK,True) if r==3 else None)
para("重度用户是利润引擎：单客月毛利 ¥305.1，是轻度用户（¥13.4）的 23 倍。而重度用户与轻度用户带的免费用户数相同 —— 免费额度不是问题，把重度用户做便宜才是。",
     10, after=8)
doc.add_heading("4.3 一个反直觉的结论", level=2)
para("中度与重度的单任务成本几乎一样（104.3 vs 111.3 cr），差异只在任务数量。这意味着：", after=4)
para("· 中度用户和重度用户买的是同一个档位（标准或进阶），重度用户只是多买几包；", 10, indent=0.5, after=2)
para("· 分层定价不需要在「中度/重度」之间切一刀，只需要在「轻度」和「其余」之间切；", 10, indent=0.5, after=2)
para("· 重度用户占比越高，每位付费用户摊到的免费用户补贴越轻，盈亏平衡点越靠前。", 10, indent=0.5, after=8)
rows=[]
for hw in [0.05,0.10,0.20,0.30]:
    rest=1-hw; lw=rest*0.70; mw=rest*0.30
    rp=lw*SEGP["轻度"]+mw*SEGP["中度"]+hw*SEGP["重度"]
    cp=lw*SEGC["轻度"]+mw*SEGC["中度"]+hw*SEGC["重度"]
    net=rp-cp-rp*0.036-9.2*700*0.40*COST
    rows.append([f"{hw*100:.0f}%",f"¥{rp:.2f}",f"¥{cp:.2f}",f"¥{net:.2f}",f"{int(21200/net)+1:,}"])
table(["重度用户占比","加权月付","加权模型成本","单客净利","盈亏平衡付费用户"], rows,
      widths=[3.0,2.8,3.2,2.6,3.4], size=9.5, aligns=['c','r','r','r','r'])
pagebreak()

# ================= 五、档位 =================
doc.add_heading("五、套餐档位设计", level=1)
doc.add_heading("5.1 定价结构", level=2)
para("名义单价 ¥0.00375/cr 定价，同时赠送 50% credit。用户实际到手单价 ¥0.0025/cr，实际毛利 60%。赠送满额时毛利率最低，为 60%；赠送用不满时更高。", after=6)
figure(f"{CH_DIR}/c2_tiers.png","图 3　七档套餐与三层用户覆盖")
doc.add_heading("5.2 七档明细", level=2)
rows=[]
for r in TIER_ROWS:
    rows.append([r["name"],f"¥{r['price']}",f"{r['nominal']:,}",f"{r['gift']:,}",f"{r['total']:,}",
                 f"{r['light']:.0f}",f"{r['mid']:.0f}",f"{r['heavy']:.0f}",f"¥{r['cost']:.2f}",f"{r['margin']*100:.1f}%"])
table(["档位","价格","名义 cr","赠送 cr","总 cr","轻度次","中度次","重度次","满额成本","毛利"],
      rows, widths=[1.8,1.5,1.9,1.8,1.9,1.5,1.5,1.5,1.7,1.4], size=8.5,
      aligns=['l','r','r','r','r','r','r','r','r','r'],
      highlight=lambda r,c,v: (C_ACC,True) if (r==6) else None)
para("所有档位单 cr 价统一为 ¥0.0025 —— 阶梯只做「省事」和「凑整」，不靠抬单价。订阅档 ¥519 的 207,600 cr 恰好覆盖重度用户满需求 200,340 cr（103.6%）。",
     9.5, color=C_GRAY, after=8)
doc.add_heading("5.3 各档的目标人群", level=2)
table(["档位","价格","总 cr","定位","说明"],
 [["体验","¥9.9","3,900","轻度入门","53.5% 的中国用户明确表示「随用随充，没必要囤货」，必须有便宜的第一档"],
  ["轻享","¥19.9","7,950","轻度主力","主推款"],
  ["标准","¥49.9","19,950","中度入门","覆盖中度用户 45%"],
  ["进阶","¥99.9","39,900","中度主力","覆盖中度用户 85%"],
  ["旗舰","¥199.9","79,950","重度起步","覆盖中度满需求"],
  ["超旗舰","¥399.9","159,900","重度进阶",""],
  ["订阅","¥519/月","207,600","重度包月","覆盖重度满需求 103.6%，可预测性是重度用户唯一在意的点"]],
 widths=[2.2,2.0,2.2,2.6,7.0], size=9.5, aligns=['l','r','r','l','l'],
 highlight=lambda r,c,v: (C_ACC,True) if r==1 else None)
doc.add_heading("5.4 赠送额度规则", level=2)
table(["规则","内容","依据"],
 [["扣减顺序","先扣赠送额度 → 再扣加油包","Manus、Kimi、WorkBuddy、华为全一致"],
  ["单价关系","加油包单价 ≥ 订阅档内单价","Manus 加购是套餐价的 2 倍"],
  ["有效期","赠送 1 年；加油包 1 年","国内用户担心过期会直接不买"],
  ["三个上限","单次最低 + 每日次数 + 余额上限","Kimi：¥25 起 / 日 ≤10 次 / 余额 ≤¥10,000"],
  ["规则变更","绝不静默改","MiniMax 2026-06 教训：改了但没提前通知，老用户无过渡"]],
 widths=[2.6,6.0,7.2], size=9.5)
doc.add_heading("5.5 收款通道", level=2)
table(["通道","费率","单包扣费","单包利润","可用性"],
 [["微信/支付宝个人收款码","0%","¥0","¥14.90","✅ 现在就能用，但限额/风控/无回调/易封"],
  ["微信支付商户号（需个体户）","0.6%","¥0.12","¥14.78","需个体工商户"],
  ["聚合/代理支付","3.6%","¥0.72","¥14.18","无主体可用，需找服务商"],
  ["MoR（Paddle / LemonSqueezy）","5% + $0.50","¥1.50","¥13.40","✅ 个人可注册，代缴海外税"],
  ["Stripe 国际卡","2.9% + $0.30","¥0.88","¥14.02","需海外主体"]],
 widths=[4.6,2.2,2.0,2.0,5.0], size=9.5, aligns=['l','c','r','r','l'])
para("MoR 固定费 $0.50 折 ¥3.35，对 ¥19.9 小单是 16.8% 的隐性成本 —— 单包越小固定费越伤，最低档不要做到 ¥9.9 以下。",
     9.5, color=C_GRAY, after=8)
pagebreak()
