from pathlib import Path
import cv2
import numpy as np
from PIL import Image

def isolate_glass(rgb, original_mask, scale):
    x1,y1,x2,y2 = [round(v*scale) for v in (450,190,1100,490)]
    crop = rgb[y1:y2,x1:x2].astype(np.uint8)
    h,w = crop.shape[:2]
    def points(p):
        return np.array([(round(x*w/2000),round(y*h/923)) for x,y in p],np.int32)
    def poly(p):
        m = np.zeros((h,w),np.uint8)
        cv2.fillPoly(m,[points(p)],1)
        return m
    # Trace the actual glass/needle boundary, including the blue-lit lower pockets.
    outline = [(443,346),(473,329),(515,330),(537,310),(558,292),(575,295),
      (595,314),(616,302),(641,297),(659,277),(683,273),(697,257),(704,232),
      (729,227),(735,207),(731,195),(717,186),(726,166),(734,145),(756,137),
      (779,145),(803,167),(817,195),(800,211),(801,230),(823,240),(833,268),
      (856,284),(883,301),(909,299),(934,293),(957,284),(979,279),(1000,272),
      (1023,268),(1031,246),(1046,232),(1066,225),(1090,223),(1113,210),
      (1130,187),(1150,170),(1170,154),(1193,156),(1207,173),(1233,194),
      (1255,194),(1269,166),(1284,151),(1296,120),(1315,117),(1344,113),
      (1361,116),(1376,111),(1393,118),(1408,113),(1424,119),(1444,119),
      (1450,133),(1449,156),(1462,162),(1465,176),(1490,180),(1518,225),
      (1486,275),(1553,284),(1530,330),(1580,341),(1598,380),(1644,416),
      (1694,427),(1737,430),(1776,460),(1830,482),(1859,475),(1896,495),
      (1927,481),(1935,532),(1947,576),(1931,606),(1951,638),(1915,675),
      (1894,737),(1855,772),(1819,797),(1773,814),(1723,821),(1706,844),
      (1678,844),(1669,820),(1624,826),(1610,806),(1579,809),(1563,788),
      (1548,803),(1538,788),(1524,801),(1512,846),(1487,850),(1453,850),
      (1417,862),(1382,840),(1357,854),(1316,830),(1301,795),(1282,802),
      (1260,835),(1229,847),(1213,851),(1196,839),(1177,851),(1154,814),
      (1137,806),(1120,795),(1098,793),(1094,819),(1069,829),(1047,843),
      (1024,858),(1011,830),(1002,812),(988,825),(977,846),(955,842),
      (948,813),(931,838),(909,847),(882,873),(869,858),(852,860),
      (835,865),(814,861),(803,843),(792,822),(788,787),(780,805),
      (775,844),(750,838),(725,832),(710,841),(684,829),(669,842),
      (652,833),(642,823),(624,829),(612,850),(593,840),(576,847),
      (562,837),(555,811),(542,787),(525,780),(511,801),(503,793),
      (489,808),(470,822),(452,813),(433,827),(421,821),(404,819),
      (384,831),(371,805),(349,808),(338,798),(320,811),(306,797),
      (286,789),(293,767),(302,752),(292,720),(260,711),(274,680),
      (301,647),(298,622),(292,607),(294,583),(263,580),(263,562),
      (294,551),(308,523),(344,514),(355,488),(385,481),(395,463),
      (396,440),(416,421),(420,403),(424,383),(443,370)]
    shape = poly(outline)
    # Additional visible pockets above/left of the main branch.
    pockets = [
      [(107,154),(150,164),(188,153),(223,172),(236,207),(215,252),(191,281),(154,293),(121,254),(113,217)],
      [(243,94),(266,63),(299,50),(329,64),(349,84),(366,116),(373,160),(400,191),(403,217),(384,245),(362,279),(338,302),(296,311),(266,303),(243,277),(226,249),(232,215),(244,189),(236,156)],
      [(633,140),(663,137),(683,151),(696,167),(697,185),(690,200),(670,191),(650,174)],
    ]
    # Leave the separate red-lit pockets untouched; they contain no objectionable reflections.
    # Pixel-aware refinement is confined to a narrow band around the hand tracing.
    inner = cv2.erode(shape,np.ones((61,61),np.uint8))
    outer = cv2.dilate(shape,np.ones((27,27),np.uint8))
    seed = np.full((h,w),cv2.GC_BGD,np.uint8)
    seed[outer>0] = cv2.GC_PR_BGD
    seed[shape>0] = cv2.GC_PR_FGD
    seed[inner>0] = cv2.GC_FGD
    # Branch corridors: distinguish the actual neutral/brown wood from purple glass.
    corridors = np.zeros((h,w),np.uint8)
    paths = [
       [(440,317),(521,335),(580,318),(663,311),(704,290),(765,289),(794,292),(851,309),(905,309),(957,300),(987,281),(1038,273),(1120,267),(1220,248),(1330,221),(1450,179),(1488,180)],
       [(521,335),(587,326),(638,329),(683,334),(719,323),(747,309),(770,289),(778,260),(796,237),(826,225),(849,230)],
       [(985,282),(1019,249),(1045,222),(1070,193)],
       [(704,255),(740,279),(769,290)],
       [(1306,864),(1340,839),(1400,800),(1450,775),(1500,754),(1532,752),(1570,760),(1610,780),(1646,805),(1674,838),(1692,869)],
       [(215,252),(229,207),(241,161),(260,119)],
    ]
    for p in paths:
        cv2.polylines(corridors,[points(p)],False,1,round(25*w/2000))
    f=crop.astype(np.float32); r,g,b=f[:,:,0],f[:,:,1],f[:,:,2]
    wood = (g-b>-14)&(g>18)&(r-g>-15)&((r-g)<.28*(r+g+b))
    bottom = np.arange(h)[:,None] > 700*h/923
    wood = np.where(bottom,(g-b>0)&(r-b>5)&(g>18),wood)
    branch = (corridors>0)&wood
    seed[(corridors>0)&(outer>0)] = cv2.GC_PR_FGD
    seed[branch] = cv2.GC_BGD
    # Include the small cyan reflected shapes immediately above the lower garland.
    reflected = np.zeros((h,w),np.uint8)
    for p in [[(581,786),(603,782),(606,817),(591,829),(581,820)],
              [(786,779),(805,801),(802,831),(806,844),(787,847),(775,825)]]:
        reflected |= poly(p)
    seed[reflected>0] = cv2.GC_FGD
    bg=np.zeros((1,65),np.float64); fg=np.zeros((1,65),np.float64)
    cv2.grabCut(crop,seed,None,bg,fg,4,cv2.GC_INIT_WITH_MASK)
    mask=((seed==cv2.GC_FGD)|(seed==cv2.GC_PR_FGD)).astype(np.uint8)
    # Solve a true edge matte for the individual needles instead of feathering
    # across original glass. Known branch pixels remain protected.
    from pymatting import estimate_alpha_cf, estimate_foreground_ml
    trimap = np.full((h,w),0.5,np.float64)
    trimap[cv2.erode(mask,np.ones((45,45),np.uint8))>0] = 1
    trimap[cv2.dilate(mask,np.ones((61,61),np.uint8))==0] = 0
    trimap[branch] = 0
    edge_distance = cv2.distanceTransform(mask,cv2.DIST_L2,5)
    light_cores = (r>180)&(g>155)&(b>110)&(edge_distance<10)&(trimap==.5)
    trimap[light_cores] = 0
    trimap[reflected>0] = 1
    matte = estimate_alpha_cf(crop.astype(np.float64)/255,trimap,
        laplacian_kwargs={'epsilon':1e-6},cg_kwargs={'maxiter':2000}).astype(np.float32)
    full=np.zeros(rgb.shape[:2],np.float32); full[y1:y2,x1:x2]=matte
    # Recover foreground edge colors without the original blue-glass spill.
    tree = estimate_foreground_ml(crop.astype(np.float64)/255,1-matte)*255
    foreground = rgb.copy()
    edge = (matte>0.001)&(matte<0.999)
    foreground[y1:y2,x1:x2][edge] = tree[edge]
    root=Path(__file__).parent
    Image.fromarray((matte*255).astype(np.uint8)).save(root/'glass-isolation-v3.png')
    overlay=crop.astype(np.float32)
    overlay[:,:,0]*=(1-.5*matte)
    overlay[:,:,1]=overlay[:,:,1]*(1-.5*matte)+100*matte
    overlay[:,:,2]=overlay[:,:,2]*(1-.5*matte)+100*matte
    Image.fromarray(np.clip(overlay,0,255).astype(np.uint8)).resize((2000,923)).save('/tmp/9190-mask-overlay.jpg')
    return full, foreground
