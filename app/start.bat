@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js neni nainstalovany. Stahni ho z https://nodejs.org ^(verze 20 nebo novejsi^) a spust start.bat znovu.
  pause
  exit /b 1
)
rem Instalace pri prvnim spusteni i po kazde aktualizaci aplikace (zmeneny package-lock.json)
node -e "const f=require('fs');let a=f.statSync('package-lock.json').mtimeMs,b=0;try{b=f.statSync('node_modules/.package-lock.json').mtimeMs}catch(e){};process.exit(a>b?1:0)"
if errorlevel 1 (
  echo Instaluji zavislosti, chvili to trva...
  call npm install
  if errorlevel 1 (
    echo Instalace selhala.
    pause
    exit /b 1
  )
)
if not exist .env copy .env.example .env >nul
start "" http://localhost:5173
call npm run dev
pause
