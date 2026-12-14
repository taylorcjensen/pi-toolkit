#!/usr/bin/env python3
"""Stage a clean 2× baseline and a bounded generative detail pass for an opaque photo."""

import argparse
import hashlib
import io
import json
import os
from pathlib import Path
import shutil
import subprocess

import numpy as np
from PIL import Image, ImageCms, ImageDraw, ImageFilter, ImageOps

MODELS = json.loads(Path(__file__).with_name('photo-restoration-models.json').read_text())
CACHE = Path.home() / '.cache/event-photo-restoration'
SRGB = ImageCms.ImageCmsProfile(ImageCms.createProfile('sRGB'))
DENOISE = {'off': 0, 'light': 1.6, 'medium': 2.7, 'strong': 4.1}


def digest(path):
    with path.open('rb') as source:
        return hashlib.file_digest(source, 'sha256').hexdigest()


def read_photo(path):
    with Image.open(path) as opened:
        if getattr(opened, 'n_frames', 1) != 1 or 'A' in opened.getbands() or 'transparency' in opened.info:
            raise ValueError('expected a single opaque still photo')
        image = ImageOps.exif_transpose(opened)
        profile = image.info.get('icc_profile')
        if profile:
            if image.mode not in ('RGB', 'L', 'CMYK', 'LAB'):
                image = image.convert('RGB')
            image = ImageCms.profileToProfile(image, io.BytesIO(profile), SRGB, outputMode='RGB')
        elif image.mode == 'CMYK':
            raise ValueError('CMYK input requires an embedded profile')
        else:
            image = image.convert('RGB')
        return Image.frombytes('RGB', image.size, image.tobytes())


def denoise(image, strength):
    if not strength:
        return image
    ffmpeg = shutil.which('ffmpeg')
    if not ffmpeg:
        raise RuntimeError('FFmpeg is required; run the photo restoration setup')
    # Planar full-range chroma, without a video conversion or color subsampling.
    data = b''.join(plane.tobytes() for plane in image.convert('YCbCr').split())
    width, height = image.size
    result = subprocess.run([
        ffmpeg, '-hide_banner', '-loglevel', 'error', '-f', 'rawvideo',
        '-pixel_format', 'yuv444p', '-video_size', f'{width}x{height}', '-i', 'pipe:0',
        '-vf', f'nlmeans=s={strength}:p=5:pc=7:r=11:rc=15', '-frames:v', '1',
        '-threads', '1', '-f', 'rawvideo', '-pix_fmt', 'yuv444p', 'pipe:1',
    ], input=data, capture_output=True, timeout=120)
    stride = width * height
    if result.returncode or len(result.stdout) != 3 * stride:
        raise RuntimeError(f'FFmpeg denoise failed: {result.stderr.decode(errors="replace").strip()}')
    bands = [Image.frombytes('L', image.size, result.stdout[i:i + stride]) for i in range(0, 3 * stride, stride)]
    return Image.merge('YCbCr', bands).convert('RGB')


def infer(image, model, device):
    os.environ.setdefault('PYTORCH_ENABLE_MPS_FALLBACK', '1')
    import torch
    from spandrel import ImageModelDescriptor, ModelLoader

    entry = MODELS[model]
    checkpoint = CACHE / entry['filename']
    if not checkpoint.is_file() or digest(checkpoint) != entry['sha256']:
        raise RuntimeError(f'missing or unverified model {checkpoint}; run setup-photo-restoration.sh')
    descriptor = ModelLoader().load_from_state_dict(torch.load(checkpoint, map_location='cpu', weights_only=True))
    if not isinstance(descriptor, ImageModelDescriptor):
        raise ValueError('checkpoint is not an image restoration model')
    if device == 'auto':
        device = 'mps' if torch.backends.mps.is_available() else 'cpu'
    descriptor.to(device).eval()
    scale = descriptor.scale
    width, height = image.size
    result = Image.new('RGB', (width * scale, height * scale))
    tile, context = 224, 32
    with torch.inference_mode():
        for y in range(0, height, tile):
            for x in range(0, width, tile):
                left, top = max(0, x - context), max(0, y - context)
                right, bottom = min(x + tile, width), min(y + tile, height)
                crop = image.crop((left, top, min(width, right + context), min(height, bottom + context)))
                pixels = np.asarray(crop, dtype=np.float32) / 255
                tensor = torch.from_numpy(pixels).permute(2, 0, 1).unsqueeze(0).contiguous().to(device)
                core = descriptor(tensor)[0, :, (y - top) * scale:(bottom - top) * scale,
                                          (x - left) * scale:(right - left) * scale]
                data = core.permute(1, 2, 0).clamp(0, 1).mul(255).round().to(torch.uint8).cpu().numpy()
                result.paste(Image.fromarray(data), (x * scale, y * scale))
    return result.resize((width * 2, height * 2), Image.Resampling.LANCZOS), device


def to_float(image):
    return np.asarray(image, dtype=np.float32)


def highpass(image, radius):
    gray = image.convert('L')
    return to_float(gray) - to_float(gray.filter(ImageFilter.GaussianBlur(radius)))


def area_mask(size, boxes):
    mask = Image.new('L', size, 0)
    draw = ImageDraw.Draw(mask)
    for box in boxes:
        draw.rectangle(box, fill=255)
    return to_float(mask.filter(ImageFilter.GaussianBlur(6))) / 255


def blend(base, donor, *, protect=(), faces=(), gain, face_gain, radius, cap):
    if base.size != donor.size:
        raise ValueError(f'donor must match the oriented 2× dimensions {base.size}; got {donor.size}')
    base_detail = highpass(base, radius)
    model_detail = highpass(donor, radius)
    signal = Image.fromarray(np.abs(base_detail).astype(np.uint8))
    envelope = to_float(signal.filter(ImageFilter.MaxFilter(9)).filter(ImageFilter.GaussianBlur(3)))
    edge = np.clip((envelope - 1.5) / 7, 0, 1)
    edge = edge * edge * (3 - 2 * edge)
    exact = area_mask(base.size, protect)
    face = area_mask(base.size, faces)
    weight = gain * edge * (1 - exact) * (1 - (1 - face_gain) * face)
    delta = np.clip(model_detail - base_detail, -cap, cap) * weight
    rgb = to_float(base)
    delta = np.clip(delta, -rgb.min(axis=2), 255 - rgb.max(axis=2))
    return Image.fromarray(np.rint(rgb + delta[..., None]).astype(np.uint8))


def export_jpeg(image, path):
    with path.open('xb') as output:
        image.save(output, format='JPEG', quality=94, subsampling=0, optimize=True, icc_profile=SRGB.tobytes())


def rectangle(value):
    try:
        x0, y0, x1, y1 = map(int, value.split(','))
        if not (0 <= x0 < x1 and 0 <= y0 < y1):
            raise ValueError()
    except ValueError:
        raise argparse.ArgumentTypeError('expected LEFT,TOP,RIGHT,BOTTOM with positive width and height') from None
    return x0, y0, x1, y1


def run(args):
    source = read_photo(args.source)
    if min(source.size) < 16 or max(source.size) > 1600:
        raise ValueError('expected a small source (short edge ≥ 16 px; long edge ≤ 1600 px)')
    size = tuple(n * 2 for n in source.size)
    for box in args.protect + args.face:
        if box[2] > size[0] or box[3] > size[1]:
            raise ValueError(f'mask {box} is outside the oriented 2× canvas {size}')
    if args.output.exists() or args.output.is_symlink():
        raise FileExistsError(f'output directory already exists: {args.output}')
    supplied = read_photo(args.detail_source) if args.detail_source else None
    if supplied and supplied.size != size:
        raise ValueError(f'detail source must be an aligned {size[0]}x{size[1]} image')

    model_input = denoise(source, 1.7)
    baseline = denoise(source, DENOISE[args.denoise]).resize(size, Image.Resampling.LANCZOS)
    if args.shadows:
        lut = [round(v + args.shadows * 4 * (v / 255) * (1 - v / 255) ** 3) for v in range(256)]
        baseline = baseline.point(lut * 3)
    args.output.mkdir(exist_ok=False)
    model_input.save(args.output / 'clean-input.png', format='PNG')
    baseline_path = args.output / 'baseline.jpg'
    export_jpeg(baseline, baseline_path)
    manifest = dict(source=str(args.source.resolve()), sha256=digest(args.source),
                    source_size=source.size, output_size=size, baseline_denoise=args.denoise,
                    model_input_denoise=1.7, shadow_lift=args.shadows,
                    protect=args.protect, faces=args.face)
    if not args.prepare_only:
        if supplied is not None:
            donor = supplied
            config = (.75, .65, 4, 18)
            provenance = {'path': str(args.detail_source.resolve()), 'sha256': digest(args.detail_source)}
        else:
            model = args.model or 'realesrgan'
            donor, device = infer(model_input, model, args.device)
            config = MODELS[model]['blend']
            provenance = {'model': model, 'device': device, 'checkpoint_sha256': MODELS[model]['sha256']}
        gain, face_gain, radius, cap = config
        if args.gain is not None:
            gain = args.gain
        donor.save(args.output / 'model.png', format='PNG')
        result = blend(read_photo(baseline_path), donor, protect=args.protect, faces=args.face,
                       gain=gain, face_gain=face_gain, radius=radius, cap=cap)
        export_jpeg(result, args.output / 'restored.jpg')
        manifest.update(detail_source=provenance, gain=gain, face_gain=face_gain, radius=radius, cap=cap)
    (args.output / 'manifest.json').write_text(json.dumps(manifest, indent=2) + '\n')
    print(f'{size[0]}x{size[1]} photos staged in {args.output}')


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('source', type=Path)
    p.add_argument('output', type=Path, help='new directory for staged files; never overwrites')
    mode = p.add_mutually_exclusive_group()
    mode.add_argument('--model', choices=tuple(MODELS), help='default: realesrgan')
    mode.add_argument('--prepare-only', action='store_true', help='skip the model; stage baseline and clean input')
    mode.add_argument('--detail-source', type=Path, help='aligned 2× model output, e.g. from SeedVR2')
    p.add_argument('--device', choices=('auto', 'mps', 'cpu'), default='auto')
    p.add_argument('--denoise', choices=tuple(DENOISE), default='light', help='denoise strength of the baseline')
    p.add_argument('--shadows', type=int, choices=range(25), default=0, metavar='0–24')
    p.add_argument('--protect', action='append', type=rectangle, default=[], help='protect text or a logo; repeatable, 2× canvas coordinates')
    p.add_argument('--face', action='append', type=rectangle, default=[], help='reduce model contribution on facial features; repeatable, 2× canvas coordinates')
    p.add_argument('--gain', type=float, help='override blend weight (0–1)')
    args = p.parse_args()
    if args.gain is not None and not 0 <= args.gain <= 1:
        p.error('--gain must be between 0 and 1')
    try:
        run(args)
    except (OSError, ValueError, RuntimeError, subprocess.TimeoutExpired, ImageCms.PyCMSError) as exc:
        p.exit(1, f'restore_photo: {exc}\n')


if __name__ == '__main__':
    main()
