#!/usr/bin/env python3
"""Freeze a layered plot once; render symbol and numbers-only editions from the same ink."""
import argparse
import copy
import functools
import io
import subprocess
from pathlib import Path
import xml.etree.ElementTree as ET

from PIL import Image

SVG = 'http://www.w3.org/2000/svg'
XLINK = 'http://www.w3.org/1999/xlink'
ET.register_namespace('', SVG)
ET.register_namespace('xlink', XLINK)
S = '{' + SVG + '}'
HREF = '{' + XLINK + '}href'
# Family, weight, ink, glyph-following halo (sheet units)
FACES = {
    'scene': ('Iosevka Etoile', 'medium', '#f1c392', 2.5),
    'position': ('Iosevka Aile', 'semibold', '#acd5df', 2.3),
    'id': ('Iosevka', 'semibold', '#fbf6e9', 2.6),
    'note': ('Iosevka', 'regular', '#c2cac4', 1.8),
}


@functools.cache
def font(family, weight):
    fmt = '%{family[0]}\n%{file}\n%{index}\n'
    face = f'{family}:weight={weight}:width=normal:slant=roman'
    name, file, index = subprocess.check_output(['fc-match', '-f', fmt, face], text=True).splitlines()
    if name != family:
        raise ValueError(f'{family} is missing. Refusing font substitution ({name}).')
    return file, index


@functools.cache
def outline(text, family, weight):
    file, index = font(family, weight)
    cmd = ['hb-vector', '--ink', '--margin=0', '--background=none', '--draw',
           '--font-size=1000', '--features=-liga,-calt', f'--face-index={index}',
           f'--font-file={file}', f'--text={text}']
    svg = ET.fromstring(subprocess.check_output(cmd))
    group = svg.find(S + 'g'); paths = []
    if group is None or group.get('transform') != 'scale(1,-1)':
        raise ValueError('Unexpected hb-vector coordinate system')
    for path in group:
        if path.tag != S + 'path' or 'transform' in path.attrib:
            raise ValueError('Expected untransformed monochrome glyph outlines')
        paths.append(path.attrib['d'])
    if not paths:
        raise ValueError(f'No ink for label {text!r}')
    return tuple(map(float, svg.attrib['viewBox'].split())), ' '.join(paths)


def freeze_labels(root):
    """Only for the recipe format. Already-outlined masters pass through untouched."""
    texts = list(root.iter(S + 'text'))
    if not texts:
        return
    defs = root.find(S + 'defs')
    if defs is None:
        defs = ET.Element(S + 'defs'); root.insert(0, defs)
    ids = {e.get('id') for e in root.iter()}
    for i, el in enumerate(texts):
        role = el.get('data-face'); text = (el.text or '').strip()
        if role not in FACES or not text or len(el):
            raise ValueError('Outline imported text first, or use a single-line text[data-face] as in the example')
        family, weight, color, halo = FACES[role]
        (left, top, width, height), d = outline(text, family, weight)
        x, y, size = (float(el.attrib[k]) for k in ('x', 'y', 'font-size'))
        if size <= 0:
            raise ValueError('Nonpositive lettering size')
        align = {'start': 0, 'middle': .5, 'end': 1}[el.get('text-anchor', 'middle')]
        ax, ay, k = left + width * align, top + height / 2, size / 1000
        transform = el.get('transform', '') + f' translate({x} {y}) scale({k}) translate({-ax} {-ay}) scale(1 -1)'
        key = f'plot-lettering-{i}'
        if key in ids:
            raise ValueError(f'Duplicate internal ID: {key}')
        fill = el.get('fill', color); halo = float(el.get('data-halo', halo))
        ET.SubElement(defs, S+'path', id=key, d=d)
        old_id = el.get('id'); el.attrib.clear(); el.text = None; el.tag = S+'g'
        el.set('transform', transform.strip()); el.set('aria-label', text)
        if old_id:
            el.set('id', old_id)
        ET.SubElement(el, S+'title').text = text
        ET.SubElement(el, S+'use', {HREF: '#'+key, 'stroke': '#11191d', 'fill': '#11191d',
                      'stroke-width': str(halo/k), 'stroke-linejoin': 'round', 'opacity': '.85'})
        ET.SubElement(el, S+'use', {HREF: '#'+key, 'fill': fill})


def numbers_only(root):
    plate = copy.deepcopy(root)
    groups = [e for e in plate if e.tag == S+'g' and e.get('id') == 'symbols']
    ink = plate.find(f"{S}g[@id='ink']")
    if len(groups) != 1 or ink is None or not len(groups[0]):
        raise ValueError('Expected separate, top-level, nonempty symbols group and an ink group')
    labels = {e.get('aria-label') for e in ink.iter()}
    for unit in groups[0]:
        name = unit.get('id', ''); fid = name.removeprefix('unit-')
        if not name.startswith('unit-') or not fid.isdecimal():
            raise ValueError(f'{name!r}: expected a symbol id of unit-<FID>')
        if fid not in labels:
            raise ValueError(f'{name}: add aria-label="{fid}" to its separate outlined label in the ink group')
    plate.remove(groups[0]); return plate


def raster(root):
    size = tuple(int(root.attrib[k]) for k in ('width', 'height'))
    raw = ET.tostring(root, encoding='utf-8', xml_declaration=True)
    png = subprocess.check_output(['rsvg-convert', '--zoom', '2', '--format', 'png'], input=raw)
    with Image.open(io.BytesIO(png)) as hi:
        rgba = hi.convert('RGBa').resize(size, Image.Resampling.LANCZOS).convert('RGBA')
    return raw, rgba


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('svg', type=Path, help='Trusted local, self-contained SVG with separate symbols and ink')
    parser.add_argument('--out', type=Path, required=True, help='Edition directory (never overwrites an edition)')
    parser.add_argument('--proof', action='store_true', help='Also render separate dark-background previews')
    args = parser.parse_args()
    plate = ET.parse(args.svg).getroot(); freeze_labels(plate)
    variants = [(args.svg.stem, plate), (args.svg.stem+' - Numbers Only', numbers_only(plate))]
    for name, _ in variants:
        paths = [args.out/(name+ext) for ext in ('.svg', '.png')]
        if args.proof:
            paths.append(args.out/'proofs'/(name+'.png'))
        if any(p.exists() or p.is_symlink() for p in paths):
            parser.exit(1, 'Choose a new edition directory; an output already exists.\n')
    args.out.mkdir(parents=True, exist_ok=True)
    for name, root in variants:
        raw, rgba = raster(root)
        (args.out/(name+'.svg')).write_bytes(raw); rgba.save(args.out/(name+'.png'), optimize=True)
        if args.proof:
            proofs = args.out/'proofs'; proofs.mkdir(exist_ok=True)
            bg = Image.new('RGBA', rgba.size, '#11191d'); bg.alpha_composite(rgba)
            bg.convert('RGB').save(proofs/(name+'.png'))
        print(args.out/(name+'.png'))


if __name__ == '__main__':
    main()
