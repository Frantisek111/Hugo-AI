@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0" || exit /b 1
where node.exe >nul 2>nul || goto :chybiNode
where npm.cmd >nul 2>nul || goto :chybiNode
if not exist "node_modules\.bin\tsx.cmd" goto :pripravit
if not exist "dist\index.html" goto :pripravit
if not exist "dist\mobile-v2\web\index.html" goto :pripravit

echo Spouštím HUGO Centrum. Otevřete v prohlížeči adresu, kterou vypíše server.
echo Po dobu provozu ponechte toto okno otevřené.
call npm start
if errorlevel 1 goto :chyba
exit /b 0

:chybiNode
echo Chybí Node.js nebo npm. Požádejte správce o instalaci Node.js 22 nebo novějšího.
goto :konec

:pripravit
echo HUGO Centrum zatím není připravené. Ve složce app spusťte postupně oba příkazy.
echo   npm ci --include=dev
echo   npm run build
echo Potom znovu spusťte start.bat.
goto :konec

:chyba
echo HUGO Centrum se zastavilo. Zkontrolujte výpis serveru.
:konec
echo Postup nasazení najdete v souboru docs\SPUSTENI.md.
pause
exit /b 1
