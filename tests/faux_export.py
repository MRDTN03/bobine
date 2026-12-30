"""Fabrique un faux export Snapchat (2 ZIP) avec des images dessinées, pour tester sans données réelles."""
import io, json, math, random, subprocess, sys, tempfile, uuid, zipfile
from datetime import datetime, timedelta
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageFont

L, H = 540, 960

def degrade(haut, bas, h=H):
    im = Image.new("RGB", (1, h))
    for y in range(h):
        t = y / (h - 1)
        im.putpixel((0, y), tuple(round(a + (b - a) * t) for a, b in zip(haut, bas)))
    return im.resize((L, h))

def crete(r, base, ampl, n=5):
    ondes = [(r.uniform(.3, 1) * ampl / (k + 1), r.uniform(.6, 1.6) * (k + 1), r.uniform(0, 6.3)) for k in range(n)]
    return [base + sum(a * math.sin(f * x / L * 3.1 + p) for a, f, p in ondes) for x in range(L + 1)]

def terrain(d, pts, c):
    d.polygon([(0, H), *enumerate(pts), (L, H)], fill=c)

def halo(im, x, y, r, c, flou):
    calque = Image.new("RGB", im.size); ImageDraw.Draw(calque).ellipse((x-r, y-r, x+r, y+r), fill=c)
    from PIL import ImageChops
    return ImageChops.screen(im, calque.filter(ImageFilter.GaussianBlur(flou)))

def mer(r, t=0, ciel=((38, 34, 92), (255, 140, 90)), soleil=(255, 226, 170)):
    im = degrade(*ciel); hz = 560; x = r.randint(150, 390); y = hz - r.randint(20, 130)
    im = halo(im, x, y, 90, (150, 80, 40), 60); d = ImageDraw.Draw(im)
    d.ellipse((x-46, y-46, x+46, y+46), fill=soleil)
    im.paste(degrade(tuple(int(c*.75) for c in ciel[1]), tuple(int(c*.45) for c in ciel[0]), H-hz), (0, hz)); d = ImageDraw.Draw(im)
    for k in range(60):
        yy = hz + 6 + k * 5; w = r.uniform(10, 50) * (1 + k / 40); dx = r.uniform(-1, 1) * (8 + k) + 6 * math.sin(t * 6.28 + k)
        d.rounded_rectangle((x+dx-w, yy, x+dx+w, yy+2+k//20), 2, fill=tuple(int(s*.9) for s in soleil))
    terrain(d, [H - 110 + 30 * math.sin(q / 170 + 1) for q in range(L + 1)], tuple(int(c*.3) for c in ciel[0]))
    return im

def montagne(r, t=0):
    im = degrade((70, 130, 200), (214, 232, 244)); d = ImageDraw.Draw(im)
    for k, c in enumerate([(150, 180, 208), (98, 134, 170), (52, 86, 118)]):
        pts = [(0, H)]; x = -40; haut = True
        while x < L + 80:
            pts.append((x, 380 + k * 130 + (r.randint(-130, -40) if haut else r.randint(20, 90)))); x += r.randint(60, 120); haut = not haut
        d.polygon([*pts, (L + 80, H)], fill=c)
        for a, b in zip(pts[1:], pts[2:]):
            if k < 2 and a[1] < b[1]:
                d.polygon([a, (a[0]+14, a[1]+34), (a[0]+2, a[1]+26), (a[0]-10, a[1]+38)], fill=(248, 251, 255))
    terrain(d, crete(r, 830, 20), (240, 246, 252))
    for _ in range(14):
        x, y, s = r.randint(0, L), r.randint(800, 930), r.randint(26, 60)
        d.polygon([(x, y - s * 2), (x - s*.6, y), (x + s*.6, y)], fill=(28, 60, 66))
    return im

def ville(r, t=0):
    im = degrade((12, 14, 44), (120, 54, 110)); im = halo(im, 400, 180, 60, (90, 80, 110), 40); d = ImageDraw.Draw(im)
    d.ellipse((365, 145, 435, 215), fill=(250, 240, 214))
    for c, mn, mx in [((52, 36, 84), 380, 620), ((26, 20, 52), 260, 520)]:
        x = -10
        while x < L:
            w = r.randint(50, 100); h = r.randint(mn, mx); d.rectangle((x, H-h, x+w, H), fill=c)
            for wy in range(H-h+14, H, 24):
                for wx in range(x+10, x+w-12, 18):
                    if r.random() < .38: d.rectangle((wx, wy, wx+8, wy+12), fill=r.choice([(255, 208, 120), (255, 170, 90), (180, 210, 255)]))
            x += w + r.randint(0, 6)
    return im

def concert(r, t=0):
    im = Image.new("RGB", (L, H), (14, 6, 26))
    for k in range(6):
        c = Image.new("RGB", (L, H)); a = r.uniform(-.7, .7) + .25 * math.sin(t * 6.28 + k); x = 50 + k * 88
        ImageDraw.Draw(c).polygon([(x-6, 0), (x+6, 0), (x + math.sin(a)*900 + 70, 820), (x + math.sin(a)*900 - 70, 820)],
            fill=[(170, 20, 110), (30, 90, 190), (190, 90, 20)][k % 3])
        from PIL import ImageChops
        im = ImageChops.screen(im, c.filter(ImageFilter.GaussianBlur(9)))
    d = ImageDraw.Draw(im)
    for _ in range(46):
        x, y = r.randint(-10, L+10), r.randint(780, 940); s = r.randint(22, 34); saut = 10 * math.sin(t * 12.6 + x)
        d.ellipse((x-s, y-s*1.1+saut, x+s, y+s+saut), fill=(8, 4, 14)); d.rectangle((x-s*1.4, min(H, y+s*.8+saut), x+s*1.4, H), fill=(8, 4, 14))
        if r.random() < .4: d.line((x, y+20, x+r.randint(-30, 30), y-90+saut), fill=(8, 4, 14), width=13)
    return im

def foret(r, t=0):
    im = degrade((250, 226, 170), (196, 120, 60))
    for k in range(4):
        d = ImageDraw.Draw(im); c = [(214, 150, 80), (176, 96, 48), (112, 54, 34), (52, 26, 24)][k]
        for _ in range(9 - k):
            x = r.randint(0, L); w = 7 + k * 7; d.rectangle((x-w/2, 0, x+w/2, H), fill=c)
            for _ in range(12): 
                a, b, s = x + r.randint(-60, 60), r.randint(0, 330 + k * 30), r.randint(16, 46); d.ellipse((a-s, b-s*.7, a+s, b+s*.7), fill=c)
        terrain(d, crete(r, 700 + k * 65, 12), c)
    return im

def assiette(r, t=0):
    im = Image.new("RGB", (L, H), r.choice([(226, 120, 96), (74, 120, 128), (236, 190, 96)])); d = ImageDraw.Draw(im)
    for y in range(0, H, 90): d.line((0, y, L, y), fill=tuple(int(c*.93) for c in im.getpixel((2, 2))), width=5)
    cx, cy = 270, 500
    d.ellipse((cx-206, cy-186, cx+226, cy+246), fill=(60, 40, 40)); d.ellipse((cx-220, cy-220, cx+220, cy+220), fill=(250, 248, 244)); d.ellipse((cx-168, cy-168, cx+168, cy+168), fill=(236, 230, 222))
    d.ellipse((cx-140, cy-140, cx+140, cy+140), fill=(214, 150, 70)); d.ellipse((cx-122, cy-122, cx+122, cy+122), fill=(206, 62, 40))
    for _ in range(9):
        a, q = r.uniform(0, 6.3), r.uniform(10, 95); x, y = cx+q*math.cos(a), cy+q*math.sin(a); d.ellipse((x-20, y-18, x+20, y+18), fill=(252, 240, 216))
    for _ in range(7):
        a, q = r.uniform(0, 6.3), r.uniform(10, 95); x, y = cx+q*math.cos(a), cy+q*math.sin(a); d.ellipse((x-16, y-7, x+16, y+7), fill=(70, 120, 60))
    return im

def chat(r, t=0):
    im = degrade((246, 206, 176), (226, 150, 130)); d = ImageDraw.Draw(im); c = r.choice([(58, 52, 60), (232, 146, 72)]); b = tuple(int(q*.8) for q in c)
    d.rectangle((0, 780, L, H), fill=(120, 74, 84)); d.ellipse((110, 520, 430, 960), fill=c); d.ellipse((140, 300, 400, 560), fill=c)
    for s in (-1, 1): d.polygon([(270+s*122, 420), (270+s*112, 240), (270+s*30, 322)], fill=c); d.polygon([(270+s*104, 380), (270+s*102, 276), (270+s*50, 326)], fill=(240, 160, 160))
    for s in (-1, 1): d.ellipse((270+s*58-26, 398, 270+s*58+26, 450), fill=(236, 214, 110)); d.ellipse((270+s*58-8, 402, 270+s*58+8, 446), fill=(16, 14, 18))
    d.polygon([(258, 470), (282, 470), (270, 484)], fill=(240, 140, 140))
    for s in (-1, 1):
        for k in (-1, 0, 1): d.line((270+s*44, 484+k*6, 270+s*150, 476+k*22), fill=b, width=3)
    return im

SCENES = dict(mer=mer, montagne=montagne, ville=ville, concert=concert, foret=foret, assiette=assiette, chat=chat)

def police(taille):
    for p in ("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "DejaVuSans.ttf"):
        try: return ImageFont.truetype(p, taille)
        except OSError: pass
    return ImageFont.load_default(taille)

def calque(texte, y=600, taille=(L, H)):
    im = Image.new("RGBA", (L, H)); d = ImageDraw.Draw(im)
    d.rectangle((0, y, L, y + 56), fill=(0, 0, 0, 150)); d.text((L/2, y + 28), texte, font=police(27), fill="white", anchor="mm")
    return im.resize(taille)

def octets(im, fmt, **o):
    b = io.BytesIO(); im.save(b, fmt, **o); return b.getvalue()

def video(scene, graine, secondes=3, rotation=False):
    with tempfile.TemporaryDirectory() as t:
        n = secondes * 12
        for k in range(n):
            im = SCENES[scene](random.Random(graine), k / n)
            (im.rotate(90, expand=True) if rotation else im).save(f"{t}/{k:03}.png")
        f = f"{t}/v.mp4"
        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-framerate", "12", "-i", f"{t}/%03d.png", "-f", "lavfi", "-i", f"sine=330:duration={secondes}",
            "-c:v", "libx264", "-crf", "28", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "48k", "-filter:a", "volume=0.08", "-shortest", f], check=True)
        if rotation:
            subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-display_rotation", "-90", "-i", f, "-c", "copy", f"{t}/r.mp4"], check=True); f = f"{t}/r.mp4"
        return Path(f).read_bytes()

# (date UTC, scène, vidéo ?, texte du calque)
SOUVENIRS = [
    ("2026-12-24 18:42:10", "chat", 0, "Il attend ses cadeaux"), ("2026-12-21 09:15:32", "montagne", 0, None), ("2026-12-21 09:15:32", "montagne", 0, None),
    ("2026-12-20 14:03:44", "montagne", 1, "Première neige !"), ("2026-12-05 19:30:00", "assiette", 0, None), ("2026-11-15 16:20:06", "foret", 0, "Balade du dimanche"),
    ("2026-11-02 11:11:12", "chat", 0, None), ("2026-10-18 15:45:20", "foret", 0, None), ("2026-08-16 18:58:02", "mer", 0, "Dernier soir"), ("2026-08-15 19:02:30", "mer", 1, None),
    ("2026-08-14 12:20:18", "assiette", 0, None), ("2026-08-12 18:40:00", "mer", 0, None), ("2026-07-31 22:59:58", "ville", 0, None), ("2026-07-14 20:50:26", "concert", 1, "On y est !!!"),
    ("2026-07-14 20:31:08", "concert", 0, None), ("2025-12-31 23:10:40", "ville", 0, "Bonne année"), ("2025-10-12 13:05:16", "foret", 0, None), ("2025-07-22 18:33:54", "mer", 0, None),
    ("2025-07-20 21:12:36", "concert", 0, None), ("2025-05-08 12:44:44", "assiette", 0, "Fait maison"), ("2024-02-17 10:08:22", "montagne", 0, None), ("2024-02-16 17:26:50", "ville", 0, None),
]

def fabriquer(dossier: Path, decalage_heures=0):
    dossier.mkdir(parents=True, exist_ok=True); r = random.Random(7); lignes, entrees = [], []
    for n, (date, scene, est_video, texte) in enumerate(SOUVENIRS):
        quand = datetime.strptime(date, "%Y-%m-%d %H:%M:%S"); ident = str(uuid.UUID(int=r.getrandbits(128))).upper()
        lignes.append({"Date": date + " UTC", "Media Type": "Video" if est_video else "Image",
            "Location": "Latitude, Longitude: 0.0, 0.0" if n % 3 else "Latitude, Longitude: 48.85, 2.35", "Download Link": "", "Media Download Url": ""})
        graine = n * 13 + 3
        # Une vidéo sur deux est stockée couchée avec une rotation, comme le font les téléphones.
        media = video(scene, graine, rotation=n % 2 == 1) if est_video else octets(SCENES[scene](random.Random(graine)), "JPEG", quality=84)
        base = f"memories/{date[:10]}_{ident}"; heure = (quand + timedelta(hours=decalage_heures)).timetuple()[:6]
        entrees.append((base + ("-main.mp4" if est_video else "-main.jpg"), heure, media))
        if texte: entrees.append((base + "-overlay.png", heure, octets(calque(texte, taille=(466, 872) if n % 2 else (L, H)), "WEBP" if n % 2 else "PNG")))
    lignes.append({"Date": "2020-01-01 00:00:00 UTC", "Media Type": "Image", "Location": "", "Download Link": "", "Media Download Url": ""})
    moitie = len(entrees) // 2
    for k, lot in enumerate((entrees[:moitie], entrees[moitie:])):
        with zipfile.ZipFile(dossier / f"mydata~1700000000{'' if k == 0 else '-2'}.zip", "w") as z:
            if k == 0: z.writestr("json/memories_history.json", json.dumps({"Saved Media": lignes}))
            for nom, heure, donnees in lot: z.writestr(zipfile.ZipInfo(nom, heure), donnees)

if __name__ == "__main__":
    fabriquer(Path(sys.argv[1]))
