import io, json, sys, tempfile, unittest, zipfile
from pathlib import Path
RACINE = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(RACINE / "outils"), str(RACINE / "tests")]
from PIL import Image
import faux_export, preparer_memories as pm

class Preparation(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory(); cls.source = Path(cls.tmp.name)
        faux_export.fabriquer(cls.source, decalage_heures=2)
        cls.sortie = cls.source / "MesMemories"
        cls.index = pm.preparer(cls.source, cls.sortie, dire=lambda *_: None)
        cls.rapport = (cls.source / "rapport.txt").read_text("utf-8")
    @classmethod
    def tearDownClass(cls): cls.tmp.cleanup()

    def test_dates_exactes_malgre_decalage(self):
        attendu = sorted((d.replace(" ", "T") + "Z" for d, *_ in faux_export.SOUVENIRS), reverse=True)
        self.assertEqual([l["date"] for l in self.index], attendu)
        self.assertIn("Heure approximative : 0", self.rapport)
        self.assertIn("sans fichier : 1\n  ", self.rapport)
        self.assertRegex(self.rapport, r"sans fichier : 1\n  \d\d/\d\d/\d{4} à \d\dh\d\d \((photo|vidéo)\)\nPériode")
    def test_index_et_fichiers(self):
        self.assertEqual(json.loads((self.sortie / "index.json").read_text("utf-8")), self.index)
        self.assertEqual(len({l["fichier"] for l in self.index}), len(faux_export.SOUVENIRS))
        for l in self.index:
            self.assertTrue((self.sortie / l["fichier"]).stat().st_size); self.assertTrue((self.sortie / l["miniature"]).stat().st_size)
            self.assertNotEqual(l.get("position"), [0, 0])
        self.assertFalse(list(self.sortie.rglob(".provisoire*")))
    def clair(self, date):  # le bandeau de texte assombrit la bande, et contient du blanc
        l = next(l for l in self.index if l["date"] == date)
        im = Image.open(self.sortie / l["miniature"]).convert("L"); w, h = im.size
        self.assertGreater(h, w); return im.crop((0, int(h*.63), w, int(h*.68))).getextrema()[1]
    def test_textes_fusionnes(self):
        self.assertGreater(self.clair("2026-11-15T16:20:06Z"), 225)   # photo, calque WebP plus petit
        self.assertGreater(self.clair("2026-07-14T20:50:26Z"), 225)   # vidéo pivotée
        self.assertGreater(self.clair("2026-12-20T14:03:44Z"), 225)   # vidéo pivotée, calque réduit
    def test_reprise_sans_refaire(self):
        f = self.sortie / self.index[0]["fichier"]; avant = f.stat().st_ino
        self.assertEqual(pm.preparer(self.source, self.sortie, dire=lambda *_: None), self.index)
        self.assertEqual(f.stat().st_ino, avant)

class Accidents(unittest.TestCase):
    def essai(self, ecrire):
        with tempfile.TemporaryDirectory() as t:
            ecrire(Path(t)); index = pm.preparer(Path(t), Path(t) / "MesMemories", dire=lambda *_: None)
            return index, (Path(t) / "rapport.txt").read_text("utf-8"), {l["fichier"]: (Path(t) / "MesMemories" / l["fichier"]).read_bytes() for l in index}
    def test_calque_illisible_et_photo_abimee(self):
        jpg = faux_export.octets(Image.new("RGB", (54, 96), "red"), "JPEG")
        def ecrire(t):
            with zipfile.ZipFile(t / "mydata~1.zip", "w") as z:
                h = (2024, 3, 1, 8, 0, 0)
                z.writestr(zipfile.ZipInfo("memories/2024-03-01_AAA-main.jpg", h), jpg); z.writestr(zipfile.ZipInfo("memories/2024-03-01_AAA-overlay.png", h), b"SCOFxxxx")
                z.writestr(zipfile.ZipInfo("memories/2024-03-01_BBB-main.jpg", h), b"abime")
                z.writestr(zipfile.ZipInfo("memories/2024-03-09_CCC-main.jpg", h), jpg)
        index, rapport, contenu = self.essai(ecrire)
        self.assertEqual(len(index), 3); self.assertIn("Remarques : 2", rapport); self.assertIn("Heure approximative : 3", rapport)
        self.assertEqual(index[0]["date"], "2024-03-09T12:00:00Z")  # l'heure du ZIP contredit le nom : on garde le bon jour
        self.assertIn(b"abime", contenu.values()); self.assertIn(jpg, contenu.values())
        self.assertIsNone(next(l for l in index if "BBB" in l["fichier"])["miniature"])
    def test_messages_clairs(self):
        with self.assertRaisesRegex(SystemExit, "Aucun export"): self.essai(lambda t: None)
        with self.assertRaisesRegex(SystemExit, "retélécharger"): self.essai(lambda t: (t / "mydata~1.zip").write_bytes(b"PK"))
    def test_telechargement_en_cours(self):
        with self.assertRaisesRegex(SystemExit, "pas terminé"): self.essai(lambda t: (t / "a.zip.crdownload").write_bytes(b""))
    def test_dates_depuis_la_page_html(self):
        def ecrire(t):
            with zipfile.ZipFile(t / "mydata~1.zip", "w") as z:
                z.writestr(zipfile.ZipInfo("memories/2024-03-01_AAA-main.jpg", (2024, 3, 1, 8, 0, 2)), faux_export.octets(Image.new("RGB", (54, 96)), "JPEG"))
                z.writestr("html/memories_history.html", "<table><tr><th>Date</th></tr><tr><td>2024-03-01 08:00:03 UTC</td><td>Image</td><td>Latitude, Longitude: 48.1, -1.6</td><td><a>x</a></td></tr></table>")
        index, rapport, _ = self.essai(ecrire)
        self.assertEqual((index[0]["date"], index[0]["position"]), ("2024-03-01T08:00:03Z", [48.1, -1.6])); self.assertIn("approximative : 0", rapport)
    def test_dossier_deja_decompresse(self):
        def ecrire(t):
            d = t / "mydata~1" / "memories"; d.mkdir(parents=True); Image.new("RGB", (54, 96)).save(d / "2024-03-01_AAA-main.jpg")
        self.assertEqual(len(self.essai(ecrire)[0]), 1)

if __name__ == "__main__": unittest.main()
