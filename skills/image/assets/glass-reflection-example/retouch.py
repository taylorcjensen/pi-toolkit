# Local, non-generative reflection retouch. Coordinates reference a 1600px-wide preview.
from pathlib import Path
import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).parent
im = Image.open(ROOT / 'original.jpg').convert('RGB')
w, h = im.size
scale = w / 1600
rgb = np.asarray(im).astype(np.float32)

def polygon(points, feather=0):
    m = Image.new('L', im.size)
    ImageDraw.Draw(m).polygon([(round(x*scale), round(y*scale)) for x,y in points], fill=255)
    if feather:
        m = m.filter(ImageFilter.GaussianBlur(feather*scale))
    return np.asarray(m).astype(np.float32)/255

# Stay inside the foliage and above the branch crossing the bottom right.
sign = polygon([(548,384),(566,364),(581,337),(592,307),(625,299),
 (662,287),(700,291),(750,293),(790,285),(834,272),(883,260),
 (926,273),(946,293),(969,311),(991,332),(1022,341),(1051,352),
 (1054,381),(1043,409),(1021,435),(1001,450),(978,445),(954,432),
 (932,429),(909,436),(896,444),(881,447),(870,450),(848,452),
 (825,458),(805,458),(784,454),(766,457),(750,454),(736,457),
 (717,449),(703,456),(682,452),(670,458),(652,452),(635,447),
 (619,444),(605,449),(585,447),(565,439),(551,423)], 2.5)

# Extract the existing gold lettering, not a redrawn/re-generated logo.
logo_zone = polygon([(648,325),(660,307),(684,300),(712,299),(714,318),
 (704,339),(727,340),(751,330),(774,329),(797,339),(802,310),
 (823,312),(826,337),(851,335),(865,340),(895,338),(919,343),
 (923,310),(947,311),(950,355),(964,363),(959,382),(931,390),
 (906,388),(882,390),(854,390),(844,385),(833,400),(808,401),
 (801,384),(784,385),(782,410),(763,411),(763,388),(741,386),
 (724,390),(716,400),(700,393),(671,391),(663,371),(663,348),(647,347)])
text_zone = np.zeros((h,w),dtype=np.float32)
for x1,x2 in [(711,729),(740,754),(764,785),(810,826),(834,853),(862,879),(886,904)]:
    text_zone = np.maximum(text_zone,polygon([(x1,430.5),(x2,430.5),(x2,444.8),(x1,444.8)]))
r,g,b = rgb[:,:,0],rgb[:,:,1],rgb[:,:,2]
gold = np.minimum(np.clip((g-b-12)/13,0,1),np.clip((r-b-15)/15,0,1))
gold *= np.clip((g-78)/35,0,1)
protect = np.maximum(gold * logo_zone, np.clip((g-145)/25,0,1)*text_zone)
# Expand the extracted letter cores enough to retain their original antialiased edges.
protect = cv2.dilate((protect>0.16).astype(np.float32),np.ones((3,3),np.uint8))
protect = cv2.GaussianBlur(protect,(0,0),0.65)
# Remove lettering before building the reflection-free diffuse background.
small = cv2.resize(rgb.astype(np.uint8), (1600,1200), interpolation=cv2.INTER_AREA)
pm = cv2.resize((protect*255).astype(np.uint8),(1600,1200))
pm = cv2.dilate((pm>25).astype(np.uint8)*255,np.ones((5,5),np.uint8))
clean = cv2.inpaint(small,pm,7,cv2.INPAINT_TELEA)
background = cv2.GaussianBlur(clean.astype(np.float32),(0,0),25)
background = cv2.resize(background,(w,h),interpolation=cv2.INTER_CUBIC)
# Keep the warm burgundy panel and gentle lighting, without the hard reflected objects.
y = np.arange(h,dtype=np.float32)[:,None]/scale
lower = np.clip((y-365)/90,0,1)
background[:,:,0] *= (1-0.08*lower)
background[:,:,1] *= (1-0.19*lower)
background[:,:,2] *= (1-0.14*lower)
# Extend the same cleaned glass surface behind every boundary detail, rather
# than sampling foliage into the replacement or blending original glare back in.
from scipy.ndimage import distance_transform_edt
bg_small = cv2.resize(background,(1600,1200),interpolation=cv2.INTER_AREA)
valid = cv2.resize(sign,(1600,1200))[190:490,450:1100] > .98
valid = cv2.erode(valid.astype(np.uint8),np.ones((11,11),np.uint8))>0
_, nearest = distance_transform_edt(~valid,return_indices=True)
patch = bg_small[190:490,450:1100]
patch = patch[nearest[0],nearest[1]]
patch = cv2.GaussianBlur(patch,(0,0),12)
bg_small[190:490,450:1100] = patch
background = cv2.resize(bg_small,(w,h),interpolation=cv2.INTER_CUBIC)
from glass_mask import isolate_glass
sign, foreground = isolate_glass(rgb,sign,scale)
rng = np.random.default_rng(9190)
background += rng.normal(0,0.65,(h,w,1)).astype(np.float32)
out = foreground*(1-sign[:,:,None])+background*sign[:,:,None]
out = out*(1-protect[:,:,None])+rgb*protect[:,:,None]

# Mild localized glare reduction on the open glass doors; keep their edges,
# the people, and the view into the venue untouched.
left = polygon([(539,557),(555,557),(594,577),(618,596),(618,900),
 (598,943),(553,1020),(536,1024)],5)
right = polygon([(1002,589),(1037,561),(1054,560),(1055,1020),
 (1036,1000),(1007,945)],5)
door = np.maximum(left,right)
# Compress brighter reflected detail, retaining enough reflection for real glass.
luma = rgb @ np.array([0.2126,0.7152,0.0722],dtype=np.float32)
strength = door*(0.06+0.16*np.clip((luma-55)/155,0,1))
out *= (1-strength[:,:,None])
result = Image.fromarray(np.clip(out,0,255).astype(np.uint8))
result.save(ROOT/'IMG_9190-retouched-v3.jpg',quality=97,subsampling=0,icc_profile=im.info.get('icc_profile'))
result.resize((1600,1200),Image.Resampling.LANCZOS).save('/tmp/img-9190-retouched-preview.jpg',quality=93)
Image.fromarray((sign*255).astype(np.uint8)).resize((1600,1200)).save(ROOT/'sign-retouch-mask.png')
print(f'Saved {ROOT / "IMG_9190-retouched-v3.jpg"}: {result.size}')
