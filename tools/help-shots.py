#!/usr/bin/env python3
"""Makes the manual's screens (assets/help/*.webp) from the end-to-end run's screenshots.

Run `node tests/e2e.cjs` first (it writes /home/user/e2e-shots or $E2E_SHOTS), then this script.
Each screen is cut to the page area (without the sidebar), limited in height and saved small.
"""
import os, sys
from PIL import Image

SRC = os.environ.get('E2E_SHOTS', '/home/user/e2e-shots')
OUT = os.path.join(os.path.dirname(__file__), '..', 'assets', 'help')
# manual section -> (screenshot, top, height) in screenshot pixels
SHOTS = {
    'start': ('01-home-empty', 0, 640),
    'needs': ('02-needs', 0, 1060),
    'personas': ('03-personas', 0, 1060),
    'proficiency': ('04-proficiency', 0, 1300),
    'capability': ('05-capability', 0, 1000),
    'learning': ('06-learning', 0, 1300),
    'assess': ('07-assess', 0, 1300),
    'evidence': ('07b-evidence', 0, 1200),
    'upload': ('08-upload', 0, 1380),
    'paste': ('08-paste-sheet', 540, 1100),
    'classify': ('09-classify', 0, 1300),
    'map': ('11-map-resolved', 0, 1300),
    'paths': ('13-paths-reviewed', 0, 1500),
    'handoff': ('14-handoff', 0, 1400),
    'dash': ('15-home', 0, 1165),
    'rafeeq': ('17-rafiq-robot', 0, 1000),
}
SIDEBAR, WIDTH = 264, 1000
os.makedirs(OUT, exist_ok=True)
for key, (name, top, height) in SHOTS.items():
    path = os.path.join(SRC, name + '.png')
    if not os.path.exists(path):
        sys.exit('Missing screenshot: ' + path)
    im = Image.open(path).convert('RGB')
    im = im.crop((SIDEBAR, top, im.width, min(im.height, top + height)))
    im = im.resize((WIDTH, round(im.height * WIDTH / im.width)), Image.LANCZOS)
    im.save(os.path.join(OUT, key + '.webp'), 'WEBP', quality=70, method=6)
    print(key, im.size, os.path.getsize(os.path.join(OUT, key + '.webp')) // 1024, 'KB')
