"""Réunit modele.bat et preparer_memories.py en un seul fichier à double-cliquer sur Windows."""
from pathlib import Path

ICI = Path(__file__).resolve().parent
texte = (ICI / "modele.bat").read_text("utf-8") + "#:PROGRAMME:#\n" + (ICI / "preparer_memories.py").read_text("utf-8")
(ICI / "Preparer-mes-souvenirs.bat").write_bytes(texte.replace("\r\n", "\n").replace("\n", "\r\n").encode("utf-8"))
