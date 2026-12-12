import math
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

size = 1024
tone = tuple(int(sys.argv[2][i : i + 2], 16) for i in (0, 2, 4))
ink = (14, 36, 51)
y, x = np.mgrid[0:size, 0:size].astype(np.float32)

canvas = Image.new('RGBA', (size, size), (0, 0, 0, 0))
mask = Image.new('L', (size, size), 0)
ImageDraw.Draw(mask).rounded_rectangle((100, 100, 924, 924), radius=185, fill=255)
top = np.array([243, 246, 249], np.float32)
bottom = np.array([214, 223, 231], np.float32)
blend = np.clip((y - 100) / 824, 0, 1)[..., None]
background = top * (1 - blend) + bottom * blend
base = Image.fromarray(background.astype(np.uint8), 'RGB').convert('RGBA')
shadow = Image.new('RGBA', (size, size), (0, 0, 0, 0))
ImageDraw.Draw(shadow).rounded_rectangle((100, 118, 924, 942), radius=185, fill=(14, 36, 51, 70))
canvas.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(18)))
canvas.paste(base, (0, 0), mask)

center = 512
glow_distance = np.hypot(x - center, y - center)
glow = np.clip(1 - (glow_distance - 150) / 190, 0, 1) ** 2 * 0.55
glow_layer = np.zeros((size, size, 4), np.float32)
glow_layer[..., :3] = tone
glow_layer[..., 3] = glow * 255
canvas.alpha_composite(Image.fromarray(glow_layer.astype(np.uint8), 'RGBA'))

rings = Image.new('RGBA', (size, size), (0, 0, 0, 0))
draw = ImageDraw.Draw(rings)
for radius, width, arcs, alpha in ((330, 10, ((200, 290), (20, 110)), 230), (285, 5, ((300, 30), (120, 210)), 170)):
    box = (center - radius, center - radius, center + radius, center + radius)
    for start, end in arcs:
        draw.arc(box, start, end, fill=tone + (alpha,), width=width)
for index in range(60):
    angle = index * math.tau / 60
    inner = 368 if index % 5 else 352
    draw.line(
        (center + inner * math.cos(angle), center + inner * math.sin(angle), center + 384 * math.cos(angle), center + 384 * math.sin(angle)),
        fill=tone + (150 if index % 5 == 0 else 80,),
        width=4 if index % 5 == 0 else 2,
    )
canvas.alpha_composite(rings)

radius = 170
dx = (x - (center - 0.16 * radius)) / radius
dy = (y - (center - 0.24 * radius)) / radius
light = np.clip(1 - np.hypot(dx, dy) / 1.35, 0, 1)
inside = glow_distance <= radius
white = np.array([255, 255, 255], np.float32)
tone_array = np.array(tone, np.float32)
deep = tone_array * 0.7 + np.array(ink, np.float32) * 0.3
shade = deep * (1 - light[..., None]) + tone_array * light[..., None]
shade = shade * (1 - np.clip((light - 0.55) / 0.45, 0, 1)[..., None]) + (tone_array * 0.35 + white * 0.65) * np.clip((light - 0.55) / 0.45, 0, 1)[..., None]
edge = np.clip((radius - glow_distance) / 3, 0, 1)
core = np.zeros((size, size, 4), np.float32)
core[..., :3] = shade
core[..., 3] = inside * edge * 255
canvas.alpha_composite(Image.fromarray(core.astype(np.uint8), 'RGBA'))
highlight = Image.new('RGBA', (size, size), (0, 0, 0, 0))
ImageDraw.Draw(highlight).ellipse((center - 108, center - 108, center + 108, center + 108), outline=(255, 255, 255, 150), width=5)
canvas.alpha_composite(highlight)
canvas.save(sys.argv[1])
