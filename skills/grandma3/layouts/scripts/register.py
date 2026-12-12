#!/usr/bin/env python3
"""Fit a 2D similarity transform to paired landmarks. Report, do not bury, mismatches."""
import argparse
import csv
import itertools
import json
import math
import sys


def register(records, tolerance, flip_y):
    ties=[]; names=set()
    for row in records:
        name=row['id']; role=row['role'].strip()
        if not name or name in names or role not in ('fit','check'):
            raise ValueError(f'Duplicate/missing landmark or invalid role: {name}')
        names.add(name)
        x,y,u,v=(float(row[k]) for k in ('src_x','src_y','dst_x','dst_y'))
        if not all(math.isfinite(n) for n in (x,y,u,v)):
            raise ValueError(f'Nonfinite landmark: {name}')
        ties.append((complex(x,-y if flip_y else y),complex(u,v),name,role))
    fit=[t for t in ties if t[3]=='fit']
    if not math.isfinite(tolerance) or tolerance<=0 or len(fit)<3:
        raise ValueError('Use a positive tolerance in destination units and at least three spread-out fit landmarks')
    best=None; inliers=[]
    for (p,q,_,_),(u,v,_,_) in itertools.combinations(fit,2):
        if p==u or q==v:continue
        a=(v-q)/(u-p); b=q-a*p
        good=[t for t in fit if abs(a*t[0]+b-t[1])<=tolerance]
        score=(len(good),-sum(abs(a*t[0]+b-t[1])**2 for t in good))
        if best is None or score>best:best=score;inliers=good
    if len(inliers)<3 or len(inliers)*2<=len(fit):
        raise ValueError('Insufficient landmark consensus; inspect the scale, orientation and duplicated viewports')
    n=len(inliers); cp=sum(t[0] for t in inliers)/n; cq=sum(t[1] for t in inliers)/n
    pts=[(p-cp,q-cq) for p,q,_,_ in inliers]; denom=sum(abs(p)**2 for p,_ in pts)
    xx=sum(p.real**2 for p,_ in pts); yy=sum(p.imag**2 for p,_ in pts); xy=sum(p.real*p.imag for p,_ in pts)
    if denom==0 or (xx*yy-xy**2)/(denom**2)<1e-6:
        raise ValueError('Fit landmarks are effectively collinear; add a mark off that line to verify handedness')
    a=sum(p.conjugate()*q for p,q in pts)/denom; b=cq-a*cp
    errors={name:abs(a*p+b-q) for p,q,name,_ in ties};checks=[name for _,_,name,role in ties if role=='check']
    failed=[name for _,_,name,_ in inliers if errors[name]>tolerance]+[name for name in checks if errors[name]>tolerance]
    if failed:raise ValueError('Refit or independent check outside tolerance: '+', '.join(f'{n}: {errors[n]:.3g}' for n in failed))
    sign=-1 if flip_y else 1
    return {'matrix':[[a.real,-a.imag*sign,b.real],[a.imag,a.real*sign,b.imag]],'tolerance':tolerance,
            'inliers':[t[2] for t in inliers],'outliers':[t[2] for t in fit if t not in inliers],
            'independent_checks':checks,'residual_by_landmark':errors}


if __name__=='__main__':
    arg=argparse.ArgumentParser(description=__doc__);arg.add_argument('csv');arg.add_argument('--tolerance',type=float,required=True)
    arg.add_argument('--flip-y',action='store_true',help='Source and target have opposite handedness, e.g. MVR XY to SVG')
    opt=arg.parse_args()
    try:
        with open(opt.csv,newline='') as f: result=register(csv.DictReader(f),opt.tolerance,opt.flip_y)
        print(json.dumps(result,indent=2,allow_nan=False))
        if result['outliers'] or not result['independent_checks']:
            print('Review the reported outliers; without a separate check, registration is provisional.',file=sys.stderr)
    except (OSError,KeyError,ValueError) as e:arg.exit(1,f'{e}\n')
