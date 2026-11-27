@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js neni nainstalovany. Stahni ho z https://nodejs.org ^(verze 20 nebo novejsi^) a spust start.bat znovu.
  pause
  exit /b 1
)
if not exist node_modules (
  echo Instaluji zavislosti, prvni spusteni chvili trva...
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
