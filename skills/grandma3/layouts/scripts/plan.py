#!/usr/bin/env python3
"""Project registered SVG anchors onto a grandMA3 canvas; emit an offline placement plan."""
import argparse
import json
import math
from dataclasses import dataclass
from itertools import combinations
from pathlib import Path
import xml.etree.ElementTree as ET

S = '{http://www.w3.org/2000/svg}'
ROLES = {'moving': 100, 'practical': 50}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def fid(value):
    n = int(value); require(n > 0 and str(n) == str(value), f'Expected a positive integer FID: {value}')
    return n


def integers(pair):
    x, y = pair
    require(type(x) is int and type(y) is int, 'MA geometry must use integer layout units')
    return x, y


def point(pair):
    x, y = map(float, pair); require(math.isfinite(x) and math.isfinite(y), 'Invalid sheet coordinate')
    return x, y


def nearest(x):
    return math.floor(x + .5)


@dataclass(frozen=True)
class Rect:
    x: int; y: int; w: int; h: int

    def apart(self, other, gap):
        return (self.x+self.w+gap <= other.x or other.x+other.w+gap <= self.x or
                self.y+self.h+gap <= other.y or other.y+other.h+gap <= self.y)


class Projection:
    def __init__(self, root, canvas):
        aspect = ' '.join(root.get('preserveAspectRatio', 'xMidYMid meet').split())
        require(aspect in ('xMidYMid', 'xMidYMid meet') and not root.get('transform'),
                'This projection needs an untransformed xMidYMid meet master; register other mappings explicitly')
        rw, rh = (int(root.attrib[k]) for k in ('width','height'))
        self.gx, self.gy, gw, gh = map(float, root.attrib['viewBox'].replace(',', ' ').split())
        self.cx, self.cy = integers(canvas.get('center', [0, 0]))
        self.w, self.h = integers(canvas.get('size', [rw*5, rh*5]))
        require(min(gw, gh, rw, rh, self.w, self.h) > 0 and self.w*rh == self.h*rw,
                'Keep the native image and MA canvas at the same aspect ratio')
        scale = min(rw/gw, rh/gh); self.s = scale*self.w/rw
        self.left = self.cx - self.w/2; self.bottom = self.cy - self.h/2
        self.x0 = self.left + (rw - gw*scale)/2 * self.w/rw
        self.y0 = self.bottom + self.h - (rh - gh*scale)/2 * self.h/rh

    def xy(self, p):
        x,y = point(p); return self.x0 + (x-self.gx)*self.s, self.y0 - (y-self.gy)*self.s

    def obstacle(self, box):
        x,y,w,h = map(float, box); require(w>0 and h>0, 'Keepouts need positive extents')
        left,top = self.xy([x,y]); right,bottom = self.xy([x+w,y+h])
        l,b = math.floor(left),math.floor(bottom)
        return Rect(l,b,math.ceil(right)-l,math.ceil(top)-b)


class Button:
    def __init__(self, id_, role, kind, xy, side, canvas, limit):
        self.id,self.role,self.kind,self.s = id_,role,kind,side
        x,y = xy; self.ix,self.iy = nearest(x-side/2),nearest(y-side/2)
        self.rect = Rect(self.ix,self.iy,side,side)
        # Even after fitting, the mark must lie inside its own hit target, not just near it.
        self.xl = math.ceil(max(canvas.left,x-side+1,self.ix-limit))
        self.xh = math.floor(min(canvas.left+canvas.w-side,x-1,self.ix+limit))
        self.yl = math.ceil(max(canvas.bottom,y-side+1,self.iy-limit))
        self.yh = math.floor(min(canvas.bottom+canvas.h-side,y-1,self.iy+limit))
        require(self.xl<=self.xh and self.yl<=self.yh, f'FID {id_}: anchor is outside usable canvas')
        self.envelope=Rect(self.xl,self.yl,self.xh-self.xl+side,self.yh-self.yl+side)

    def inside(self):
        return self.xl<=self.rect.x<=self.xh and self.yl<=self.rect.y<=self.yh


def conflicts(buttons, obstacles, gap):
    out=[f'{a.id}/{b.id}' for a,b in combinations(buttons,2) if not a.rect.apart(b.rect,gap)]
    out += [f'{a.id}/edge or keepout' for a in buttons if not a.inside() or any(not a.rect.apart(b,gap) for b in obstacles)]
    return out


def fit(buttons, obstacles, gap):
    try:
        import z3
    except ImportError as e:
        raise ValueError('--fit needs the optional Python package z3-solver') from e
    neighbors={a:set() for a in buttons}; bad={a for a in buttons if not a.inside() or any(not a.rect.apart(b,gap) for b in obstacles)}
    for a,b in combinations(buttons,2):
        if not a.envelope.apart(b.envelope,gap):
            neighbors[a].add(b); neighbors[b].add(a)
            if not a.rect.apart(b.rect,gap): bad.update((a,b))
    # Only solve connected neighborhoods of an actual conflict. Leave the rest
    # byte-for-byte centered; a crowded truss should not perturb an empty one.
    while bad:
        seen=set(); todo=[min(bad,key=lambda a:a.id)]
        while todo:
            a=todo.pop()
            if a not in seen: seen.add(a); todo.extend(neighbors[a]-seen)
        bad-=seen; group=sorted(seen,key=lambda a:a.id)
        solver=z3.Solver(); solver.set(timeout=4000); variables={}
        def feasible(*constraints):
            status=solver.check(*constraints)
            require(status!=z3.unknown, 'Fitting timed out; split this neighborhood or add an explicit detail layout')
            return status==z3.sat
        def within(v,center,r):
            return z3.And(v>=center-r,v<=center+r)
        def minimize_radius(make,hi):
            lo=0
            while lo<hi:
                mid=(lo+hi)//2
                if feasible(make(mid)): hi=mid
                else: lo=mid+1
            solver.add(make(lo)); return lo
        for a in group:
            x,y=z3.Ints(f'x{a.id} y{a.id}'); variables[a]=x,y
            solver.add(x>=a.xl,x<=a.xh,y>=a.yl,y<=a.yh)
            for b in obstacles:
                if not a.envelope.apart(b,gap):
                    solver.add(z3.Or(x+a.s+gap<=b.x,b.x+b.w+gap<=x,y+a.s+gap<=b.y,b.y+b.h+gap<=y))
        for a,b in combinations(group,2):
            if b not in neighbors[a]: continue
            x,y=variables[a];u,v=variables[b]
            solver.add(z3.Or(x+a.s+gap<=u,u+b.s+gap<=x,y+a.s+gap<=v,v+b.s+gap<=y))
        require(feasible(),f'No fit for neighborhood {[a.id for a in group]}; reconsider the offset limit, role size or detail layout')
        axes=[(v,c) for a in group for v,c in zip(variables[a],(a.ix,a.iy))]
        bound=max(max(abs(a.xl-a.ix),abs(a.xh-a.ix),abs(a.yl-a.iy),abs(a.yh-a.iy)) for a in group)
        radius=minimize_radius(lambda r:z3.And([within(v,c,r) for v,c in axes]),bound)
        # After minimizing the worst displacement, pin centers that can stay
        # put. Resolve remaining ties in FID order, preferring the nearest axis.
        free=[]
        for a in group:
            x,y=variables[a]; home=z3.And(x==a.ix,y==a.iy)
            if feasible(home): solver.add(home)
            else: free.extend(((x,a.ix),(y,a.iy)))
        for v,c in free: minimize_radius(lambda r:within(v,c,r),radius)
        require(feasible(),'Inconsistent final fit'); model=solver.model()
        for a in group:
            x,y=variables[a]; a.rect=Rect(model.eval(x).as_long(),model.eval(y).as_long(),a.s,a.s)


def plan(svg, config, may_fit, max_offset):
    root=ET.parse(svg).getroot(); canvas=Projection(root,config.get('canvas',{}))
    groups=[e for e in root if e.tag==S+'g' and e.get('id')=='symbols']; require(len(groups)==1, 'Use the full master with registered symbols, not its numbers-only sibling')
    require(not groups[0].get('transform'), 'Register coordinates in the root viewBox, not in a transformed layer')
    roles={}; anchors={}; skipped=[]
    for role,ids in config['roles'].items():
        require(role in ROLES, f'Unknown role: {role}')
        for value in ids:
            id_=fid(value); require(id_ not in roles,f'Duplicate role for FID {id_}'); roles[id_]=role
    for unit in groups[0]:
        name=unit.attrib['id']; require(name.startswith('unit-'),f'Not a registered unit: {name}')
        id_=fid(name[5:]); require(id_ not in anchors,f'Duplicate plotted FID {id_}')
        anchors[id_]=('plot',canvas.xy(unit.attrib['data-registered-xy'].split()))
    for key,note in config.get('unplotted',{}).items():
        id_=fid(key); require(id_ not in anchors,f'{id_} marked plotted and unplotted')
        if note is None: skipped.append(id_)
        else: anchors[id_]=('note',canvas.xy(note))
    require(set(roles)==(set(anchors)|set(skipped)),f'Roles and explicit inventory differ: {sorted(set(roles)^(set(anchors)|set(skipped)))}')
    sizes=ROLES | config.get('sizes',{}); require(set(sizes)==set(ROLES) and all(type(n) is int and n>=3 for n in sizes.values()),'Invalid role/side length')
    gap=config.get('gap',5); require(type(gap) is int and gap>=0,'Gap must be a nonnegative integer')
    obstacles=[canvas.obstacle(b) for b in config.get('keepouts',[])]
    buttons=[Button(i,roles[i],kind,xy,sizes[roles[i]],canvas,max_offset) for i,(kind,xy) in sorted(anchors.items())]
    require(buttons,'No located fixture or explicit note targets')
    bad=conflicts(buttons,obstacles,gap)
    if bad and may_fit:
        fit(buttons,obstacles,gap); bad=conflicts(buttons,obstacles,gap)
    require(not bad,'Conflicts: '+', '.join(bad)+'. Use --fit for bounded nudges, or resolve the drawing.')
    return canvas,buttons,skipped


def main():
    p=argparse.ArgumentParser(description=__doc__); p.add_argument('svg',type=Path); p.add_argument('config',type=Path)
    p.add_argument('--out',required=True,type=Path); p.add_argument('--fit',action='store_true',help='Permit bounded nudges; never shrink individual squares')
    p.add_argument('--max-offset',type=int,default=50,help='Maximum nudge per axis in MA units (also bounded by the square)')
    args=p.parse_args()
    try:
        require(args.max_offset>=0,'Expected nonnegative --max-offset')
        c,buttons,skipped=plan(args.svg,json.loads(args.config.read_text()),args.fit,args.max_offset)
        with args.out.open('x') as f:
            f.write(f'MA3-PLOT-PLAN\t1\ncanvas\t{c.cx}\t{c.cy}\t{c.w}\t{c.h}\n')
            for a in buttons: f.write(f'fixture\t{a.id}\t{a.role}\t{a.kind}\t{a.rect.x}\t{a.rect.y}\t{a.s}\n')
        nudged=[a.id for a in buttons if (a.ix,a.iy)!=(a.rect.x,a.rect.y)]
        print(f'{c.w} x {c.h}; {len(buttons)} squares; no overlaps; nudged FIDs: {nudged}; unlocated/skipped: {skipped}')
    except (KeyError, ValueError, OSError, ET.ParseError) as e:
        p.exit(1,f'{e}\n')


if __name__=='__main__': main()
