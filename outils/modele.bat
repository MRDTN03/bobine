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
