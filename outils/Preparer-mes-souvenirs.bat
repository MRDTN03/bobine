@echo off
setlocal EnableExtensions DisableDelayedExpansion
chcp 65001 >nul
title Bobine - preparation des souvenirs
set "MOI=%~f0"
set "ICI=%~dp0"
set "OUTIL=%LOCALAPPDATA%\BobineOutil"
set "PY=%OUTIL%\python\tools\python.exe"
set "PYTHONUTF8=1"
set "PYTHONNOUSERSITE=1"
set "PYTHONHOME="
set "PYTHONPATH="
set "PSModulePath="
echo.
echo   BOBINE - Preparation de tes souvenirs Snapchat
echo   Tes photos restent sur cet ordinateur. Les ZIP ne sont pas modifies.
echo.
if not exist "%ICI%*.zip" goto pasdezip
if not exist "%OUTIL%" mkdir "%OUTIL%"
if exist "%OUTIL%\pret-1" goto lancer
echo   Premiere fois : telechargement des outils, 1 a 3 minutes...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; [Net.ServicePointManager]::SecurityProtocol='Tls12'; $z=$env:OUTIL+'\python.zip'; $d=$env:OUTIL+'\python'; (New-Object Net.WebClient).DownloadFile('https://www.nuget.org/api/v2/package/python/3.12.10',$z); $s=[BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash([IO.File]::ReadAllBytes($z))).Replace('-',''); if($s -ne '0eb85c2dfccccf1b17352de4c397f69194035b7d37149eacc16f1147d93de3b8'){throw 'Fichier telecharge incorrect'}; if([IO.Directory]::Exists($d)){[IO.Directory]::Delete($d,$true)}; [void][Reflection.Assembly]::LoadWithPartialName('System.IO.Compression.FileSystem'); [IO.Compression.ZipFile]::ExtractToDirectory($z,$d); [IO.File]::Delete($z)"
if errorlevel 1 goto outils
"%PY%" -m pip install --quiet --disable-pip-version-check --no-warn-script-location --only-binary=:all: pillow imageio-ffmpeg
if errorlevel 1 goto outils
echo ok>"%OUTIL%\pret-1"
:lancer
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; $t=[IO.File]::ReadAllText($env:MOI,[Text.Encoding]::UTF8); $m='#:'+'PROGRAMME:#'; [IO.File]::WriteAllText(($env:OUTIL+'\preparer_memories.py'), $t.Substring($t.IndexOf($m)))"
if errorlevel 1 goto outils
"%PY%" "%OUTIL%\preparer_memories.py" --source "%ICI%."
if errorlevel 1 goto rate
echo.
echo   C'EST FINI. Le dossier a mettre dans ton Drive s'appelle MesMemories.
if not defined BOBINE_TEST explorer /select,"%ICI%MesMemories"
if not defined BOBINE_TEST pause
exit /b 0
:pasdezip
echo   Je ne vois aucun ZIP ici.
echo   Mets ce fichier dans le meme dossier que les ZIP de Snapchat, puis relance-le.
goto rate
:outils
echo   Les outils n'ont pas pu etre prepares. Verifie ta connexion, puis relance.
:rate
echo.
echo   Ca s'est arrete avant la fin. Envoie une capture de cette fenetre a Claude.
echo   Rien n'est perdu : tu peux relancer, ca reprend ou ca s'etait arrete.
if not defined BOBINE_TEST pause
exit /b 1
#:PROGRAMME:#
#!/usr/bin/env python3
"""Transforme l'export Snapchat (les fichiers ZIP) en dossier « MesMemories ».

Utilisation la plus simple : mettre ce fichier dans le même dossier que les ZIP, puis
    python preparer_memories.py

Les ZIP ne sont jamais modifiés. Le script peut être relancé : il reprend où il s'était arrêté.
"""
import argparse
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path

try:
    from PIL import Image, ImageOps
except ImportError:
    sys.exit("Il manque un composant. Lance d'abord :\n    python -m pip install pillow imageio-ffmpeg")

PHOTOS = {".jpg", ".jpeg", ".png", ".webp"}
VIDEOS = {".mp4", ".mov"}
LARGEUR_MINIATURE = 360
MOTIF = re.compile(r"^(\d{4}-\d{2}-\d{2})_(.+)-(main|overlay)(\.\w+)$", re.I)


@dataclass
class Entree:
    """Un fichier de l'export, qu'il soit dans un ZIP ou dans un dossier déjà décompressé."""
    nom: str
    heure: datetime  # heure inscrite dans le ZIP, sans fuseau
    taille: int
    lire: object


@dataclass
class Souvenir:
    ident: str
    jour: str
    principal: Entree
    calque: Entree | None
    type: str
    date: datetime = None
    position: list | None = None


# ---------- Lecture de l'export ----------

def historique_html(page: str):
    """Secours quand l'export ne contient pas le JSON : les mêmes lignes sont dans la page HTML."""
    lignes = re.findall(r"<td[^>]*>\s*(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d UTC)\s*</td>\s*<td[^>]*>\s*(\w+)\s*</td>"
                        r"(?:\s*<td[^>]*>([^<]*)</td>)?", page)
    return {"Saved Media": [{"Date": d, "Media Type": g, "Location": l} for d, g, l in lignes]} if lignes else None


def lister_entrees(source: Path):
    """Renvoie (fichiers de memories/, contenu de memories_history ou None, ZIP illisibles)."""
    fichiers, historique, page, illisibles = [], None, None, []
    for chemin in sorted(source.glob("*.zip")):
        try:
            archive = zipfile.ZipFile(chemin)
        except (zipfile.BadZipFile, OSError):
            illisibles.append(chemin.name)
            continue
        for info in archive.infolist():
            parties = info.filename.split("/")
            if parties[-1] == "memories_history.json":
                historique = json.loads(archive.read(info).decode("utf-8-sig"))
            elif parties[-1] == "memories_history.html":
                page = archive.read(info).decode("utf-8-sig", "replace")
            elif not info.is_dir() and "memories" in parties[:-1]:
                fichiers.append(Entree(parties[-1], datetime(*info.date_time), info.file_size,
                                       lambda a=archive, i=info: a.read(i)))
    # Certains navigateurs (Safari) décompressent tout seuls : on accepte aussi les dossiers.
    for chemin in sorted(source.glob("*/memories/*")) + sorted(source.glob("memories/*")):
        if chemin.is_file():
            etat = chemin.stat()
            heure = datetime.fromtimestamp(etat.st_mtime, timezone.utc).replace(tzinfo=None)
            fichiers.append(Entree(chemin.name, heure, etat.st_size, chemin.read_bytes))
    if historique is None:
        for chemin in list(source.glob("*/json/memories_history.json")) + list(source.glob("json/memories_history.json")):
            historique = json.loads(chemin.read_text("utf-8-sig"))
    if historique is None and page:
        historique = historique_html(page)
    return fichiers, historique, illisibles


def regrouper(fichiers):
    """Associe chaque photo/vidéo à son calque (textes, stickers)."""
    principaux, calques, ignores = {}, {}, []
    for f in fichiers:
        m = MOTIF.match(f.nom)
        if not m:
            ignores.append(f.nom)
            continue
        jour, ident, role, ext = m[1], m[2], m[3].lower(), m[4].lower()
        cle = (jour, ident)
        if role == "overlay":
            calques.setdefault(cle, f)
        elif ext in PHOTOS or ext in VIDEOS:
            principaux.setdefault(cle, f)
        else:
            ignores.append(f.nom)
    souvenirs = [
        Souvenir(ident, jour, f, calques.pop((jour, ident), None),
                 "video" if Path(f.nom).suffix.lower() in VIDEOS else "photo")
        for (jour, ident), f in principaux.items()
    ]
    ignores += [f"{f.nom} (calque sans photo ni vidéo)" for f in calques.values()]
    return souvenirs, ignores


# ---------- Dates ----------

def lire_historique(historique):
    lignes = []
    for ligne in (historique or {}).get("Saved Media", []):
        try:
            date = datetime.strptime(ligne["Date"].replace(" UTC", ""), "%Y-%m-%d %H:%M:%S")
        except (KeyError, ValueError):
            continue
        genre = "video" if "video" in ligne.get("Media Type", "").lower() else "photo"
        position = None
        m = re.search(r"(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)", ligne.get("Location") or "")
        if m:
            lat, lon = float(m[1]), float(m[2])
            if (lat, lon) != (0, 0) and abs(lat) <= 90 and abs(lon) <= 180:
                position = [lat, lon]
        lignes.append((date, genre, position))
    return lignes


def dater(souvenirs, lignes):
    """Retrouve la date exacte de chaque souvenir.

    L'export ne contient aucun identifiant commun : le seul lien est l'heure inscrite dans le ZIP,
    parfois décalée d'un nombre entier d'heures. On cherche le décalage qui fait correspondre le
    plus de fichiers. Renvoie le nombre de souvenirs sans correspondance (heure approximative)
    et les lignes de la liste Snapchat qui n'ont trouvé aucun fichier.
    """
    par_type = defaultdict(lambda: defaultdict(list))
    for date, genre, position in lignes:
        par_type[genre][date].append(position)

    def trouver(s, decalage):
        # Les ZIP ne notent l'heure qu'à 2 secondes près.
        for ecart in (0, 1, -1, 2, -2):
            date = s.principal.heure + decalage + timedelta(seconds=ecart)
            if par_type[s.type].get(date):
                return date
        return None

    decalages = [timedelta(hours=h) for h in sorted(range(-14, 15), key=abs)]
    scores = [sum(trouver(s, d) is not None for s in souvenirs) for d in decalages] if lignes else [0]
    ordre = [decalages[scores.index(max(scores))]] if max(scores) else []

    approximatifs = 0
    for s in souvenirs:
        date = next((d for d in (trouver(s, o) for o in ordre) if d), None)
        if date:
            s.date, s.position = date, par_type[s.type][date].pop()
            continue
        approximatifs += 1
        jour = datetime.strptime(s.jour, "%Y-%m-%d")
        heure = s.principal.heure + (ordre[0] if ordre else timedelta())
        s.date = heure if heure.date() == jour.date() else jour + timedelta(hours=12)
    restes = sorted((date, genre) for genre, dates in par_type.items() for date, l in dates.items() for _ in l)
    return approximatifs, restes


# ---------- Images et vidéos ----------

def trouver_ffmpeg():
    if chemin := shutil.which("ffmpeg"):
        return chemin
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        return None


def ajuster_calque(donnees: bytes, taille):
    """Met le calque à la taille de l'image, sans déformer les textes. None s'il est vide."""
    calque = Image.open(io.BytesIO(donnees)).convert("RGBA")
    if calque.getchannel("A").getextrema()[1] == 0:
        return None
    return ImageOps.fit(calque, taille, Image.Resampling.LANCZOS)


def ecrire(chemin: Path, remplir):
    """Écrit d'abord dans un fichier provisoire : une coupure ne laisse jamais un fichier abîmé."""
    chemin.parent.mkdir(parents=True, exist_ok=True)
    provisoire = chemin.with_name(".provisoire-" + chemin.name)
    try:
        remplir(provisoire)
        os.replace(provisoire, chemin)
    finally:
        provisoire.unlink(missing_ok=True)


def enregistrer_miniature(image, chemin):
    image = image.convert("RGB")
    image.thumbnail((LARGEUR_MINIATURE, LARGEUR_MINIATURE * 3), Image.Resampling.LANCZOS)
    ecrire(chemin, lambda p: image.save(p, "JPEG", quality=80))


def ffmpeg(outil, *arguments):
    r = subprocess.run([outil, "-hide_banner", "-loglevel", "error", "-nostdin", "-y", *map(str, arguments)],
                       capture_output=True, text=True, errors="replace")
    if r.returncode:
        raise RuntimeError(r.stderr.strip()[-300:] or "ffmpeg a échoué")


def traiter_photo(s, cible, miniature):
    donnees, note = s.principal.lire(), None
    image = ImageOps.exif_transpose(Image.open(io.BytesIO(donnees)))
    calque = None
    if s.calque:
        try:
            calque = ajuster_calque(s.calque.lire(), image.size)
        except Exception as e:
            note = f"textes/stickers non fusionnés ({e})"
    if calque:
        image = Image.alpha_composite(image.convert("RGBA"), calque).convert("RGB")
        options = {"quality": 93, "subsampling": 0} if cible.suffix in (".jpg", ".jpeg") else {}
        format_ = {".png": "PNG", ".webp": "WEBP"}.get(cible.suffix, "JPEG")
        ecrire(cible, lambda p: image.save(p, format_, **options))
    else:
        ecrire(cible, lambda p: p.write_bytes(donnees))
    enregistrer_miniature(image, miniature)
    return note


def traiter_video(s, cible, miniature, outil):
    note = None
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        brut, premiere = tmp / ("video" + cible.suffix), tmp / "image.png"
        brut.write_bytes(s.principal.lire())
        image = None
        try:
            # L'image extraite est déjà remise à l'endroit : elle donne la vraie taille affichée.
            ffmpeg(outil, "-i", brut, "-frames:v", 1, premiere)
            image = Image.open(premiere).convert("RGBA")
        except Exception as e:
            note = f"miniature impossible ({e})"
        final = brut
        if s.calque and image:
            try:
                calque = ajuster_calque(s.calque.lire(), image.size)
                if calque:
                    calque.save(tmp / "calque.png")
                    fusion = tmp / "fusion.mp4"
                    ffmpeg(outil, "-i", brut, "-i", tmp / "calque.png", "-filter_complex",
                           "[0:v][1:v]overlay=0:0,crop=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p[v]",
                           "-map", "[v]", "-map", "0:a?", "-c:v", "libx264", "-crf", 20, "-preset", "veryfast",
                           "-c:a", "copy", "-movflags", "+faststart", fusion)
                    final, image = fusion, Image.alpha_composite(image, calque)
            except Exception as e:
                note = f"textes/stickers non fusionnés ({e})"
        ecrire(cible, lambda p: shutil.copyfile(final, p))
        if image:
            enregistrer_miniature(image, miniature)
    return note


def traiter(s, dossier: Path, outil):
    """Prépare un souvenir. Renvoie (ligne d'index, remarque éventuelle)."""
    base = f"{s.date:%Y/%m}"
    ident = re.sub(r"[^\w-]", "", s.ident)
    nom = f"{s.date:%Y-%m-%d_%Hh%Mm%S}_{ident}"
    fichier = f"{base}/{nom}{Path(s.principal.nom).suffix.lower()}"
    miniature = f"miniatures/{base}/{nom}.jpg"
    cible, petite = dossier / fichier, dossier / miniature
    note = None
    if not (cible.exists() and petite.exists()):
        try:
            if s.type == "video":
                note = traiter_video(s, cible, petite, outil)
            else:
                note = traiter_photo(s, cible, petite)
        except Exception as e:
            # On ne perd jamais un souvenir : à défaut, on garde le fichier d'origine tel quel.
            note = f"gardé tel quel ({e})"
            ecrire(cible, lambda p: p.write_bytes(s.principal.lire()))
        instant = s.date.replace(tzinfo=timezone.utc).timestamp()
        os.utime(cible, (instant, instant))
    ligne = {"date": f"{s.date:%Y-%m-%dT%H:%M:%SZ}", "type": s.type, "fichier": fichier,
             "miniature": miniature if petite.exists() else None}
    if s.position:
        ligne["position"] = s.position
    return ligne, note and f"{s.principal.nom} : {note}"


# ---------- Programme ----------

def rester_eveille():
    """Sur Windows, empêche la mise en veille tant que le programme tourne."""
    if os.name == "nt":
        import ctypes
        ctypes.windll.kernel32.SetThreadExecutionState(0x80000001)


def en_clair(date, genre):
    """Date à l'heure de l'ordinateur, pour retrouver le souvenir dans Snapchat."""
    return f"{date.replace(tzinfo=timezone.utc).astimezone():%d/%m/%Y à %Hh%M} ({'vidéo' if genre == 'video' else 'photo'})"


def preparer(source: Path, dossier: Path, dire=print):
    if en_cours := [f.name for m in ("*.crdownload", "*.part") for f in source.glob(m)]:
        raise SystemExit("Un téléchargement n'est pas terminé. Attends la fin, puis relance :\n  " + "\n  ".join(en_cours))
    dire(f"Fichiers ZIP trouvés : {len(list(source.glob('*.zip')))}")
    fichiers, historique, illisibles = lister_entrees(source)
    if illisibles:
        raise SystemExit("Ces ZIP sont abîmés ou incomplets, il faut les retélécharger :\n  " + "\n  ".join(illisibles))
    souvenirs, ignores = regrouper(fichiers)
    lignes = lire_historique(historique)
    if not souvenirs:
        if lignes:
            raise SystemExit(f"L'export liste {len(lignes)} souvenirs mais ne contient ni photo ni vidéo.\n"
                             "Il manque sûrement des ZIP, ou « Export your Memories » n'était pas activé.")
        raise SystemExit(f"Aucun export Snapchat trouvé dans : {source.resolve()}\n"
                         "Mets ce script dans le même dossier que les fichiers mydata~….zip.")
    genres = Counter(s.type for s in souvenirs)
    dire(f"{len(souvenirs)} souvenirs trouvés : {genres['photo']} photos, {genres['video']} vidéos.")

    outil = trouver_ffmpeg()
    if genres["video"] and not outil:
        raise SystemExit("Il manque l'outil vidéo. Lance d'abord :\n    python -m pip install imageio-ffmpeg")
    dossier.mkdir(parents=True, exist_ok=True)
    deja = sum(f.stat().st_size for f in dossier.rglob("*") if f.is_file())
    besoin = int(sum(s.principal.taille for s in souvenirs) * 1.15) - deja
    libre = shutil.disk_usage(dossier).free
    if besoin > libre:
        raise SystemExit(f"Pas assez de place : il faut environ {besoin / 1e9:.1f} Go, il reste {libre / 1e9:.1f} Go.")

    if not lignes:
        dire("ATTENTION : la liste des dates est absente de l'export. Le jour sera bon, l'heure approximative.")
    approximatifs, restes = dater(souvenirs, lignes)

    index, remarques = [], []
    with ThreadPoolExecutor(max(1, (os.cpu_count() or 2) // 2)) as equipe:
        taches = [equipe.submit(traiter, s, dossier, outil) for s in souvenirs]
        for n, tache in enumerate(as_completed(taches), 1):
            ligne, note = tache.result()
            index.append(ligne)
            if note:
                remarques.append(note)
            if n % 25 == 0 or n == len(taches):
                dire(f"  {n} / {len(taches)}")
    index.sort(key=lambda l: (l["date"], l["fichier"]), reverse=True)
    ecrire(dossier / "index.json",
           lambda p: p.write_text(json.dumps(index, ensure_ascii=False, indent=0), encoding="utf-8"))

    manquants = max(0, len(lignes) - len(souvenirs))
    rapport = [f"Souvenirs préparés : {len(index)} ({genres['photo']} photos, {genres['video']} vidéos)",
               f"Souvenirs listés par Snapchat mais sans fichier : {manquants}",
               *("  " + en_clair(d, g) for d, g in restes if not approximatifs),
               f"Période : du {index[-1]['date'][:10]} au {index[0]['date'][:10]}",
               f"Heure approximative : {approximatifs}",
               f"Remarques : {len(remarques)}", *("  " + r for r in sorted(remarques)),
               f"Fichiers ignorés : {len(ignores)}", *("  " + r for r in sorted(ignores))]
    # À côté du dossier, pas dedans : inutile de l'envoyer sur Drive.
    (dossier.parent / "rapport.txt").write_text("\n".join(rapport) + "\n", encoding="utf-8")
    dire("\n".join(r for r in rapport if not r.startswith("  ")))
    dire(f"\nTerminé. Dossier à envoyer sur Google Drive : {dossier.resolve()}")
    return index


if __name__ == "__main__":
    ici = Path(__file__).resolve().parent
    p = argparse.ArgumentParser(description="Prépare l'export Snapchat pour l'appli.")
    p.add_argument("--source", type=Path, default=ici, help="dossier qui contient les ZIP (par défaut : celui du script)")
    p.add_argument("--sortie", type=Path, help="dossier à créer (par défaut : MesMemories, à côté des ZIP)")
    a = p.parse_args()
    rester_eveille()
    preparer(a.source, a.sortie or a.source / "MesMemories")
