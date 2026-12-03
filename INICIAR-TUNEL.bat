@echo off
setlocal EnableExtensions
title ASTHEN BOT - Tunel HTTPS
cd /d "%~dp0"

echo.
echo ==========================================
echo   ASTHEN BOT - TUNEL HTTPS PARA TESTES
echo ==========================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js nao foi encontrado. Instale Node.js 22 ou superior.
  pause
  exit /b 1
)

echo Verificando a API local do ASTHEN em http://127.0.0.1:8787/health...
for /L %%I in (1,1,10) do (
  node -e "fetch('http://127.0.0.1:8787/health',{signal:AbortSignal.timeout(2000)}).then(r=>process.exit(r.status===200?0:1)).catch(()=>process.exit(1))" >nul 2>nul
  if not errorlevel 1 goto api_ready
  timeout /t 1 /nobreak >nul
)

echo.
echo A API local nao respondeu ao health check apos 10 tentativas.
echo Inicie o ASTHEN BOT e confirme que a API esta ativa na porta 8787.
echo Nenhum tunel foi iniciado.
pause
exit /b 1

:api_ready
tasklist /FI "IMAGENAME eq cloudflared.exe" /NH 2>nul | find /I "cloudflared.exe" >nul
if not errorlevel 1 (
  echo.
  echo Ja existe um processo cloudflared.exe em execucao.
  echo Encerre o tunel anterior antes de iniciar outro para evitar processos duplicados.
  pause
  exit /b 1
)

set "CLOUDFLARED="
if exist "%~dp0cloudflared.exe" set "CLOUDFLARED=%~dp0cloudflared.exe"

if not defined CLOUDFLARED (
  for /f "delims=" %%I in ('where cloudflared 2^>nul') do (
    if not defined CLOUDFLARED set "CLOUDFLARED=%%I"
  )
)

if not defined CLOUDFLARED (
  echo cloudflared.exe nao foi encontrado.
  echo.
  echo 1. Abra a pagina oficial:
  echo https://developers.cloudflare.com/tunnel/downloads/
  echo 2. Em Windows, baixe o Executable 64-bit.
  echo 3. Renomeie o arquivo para cloudflared.exe.
  echo 4. Coloque cloudflared.exe nesta mesma pasta.
  echo 5. Execute INICIAR-TUNEL.bat novamente.
  echo.
  pause
  exit /b 1
)

echo.
echo API local confirmada. Iniciando Cloudflare Quick Tunnel.
echo Copie o endereco https://...trycloudflare.com que aparecera abaixo.
echo Mantenha o processo do bot e esta janela ativos durante os testes.
echo.
"%CLOUDFLARED%" tunnel --url http://127.0.0.1:8787
set "TUNNEL_EXIT=%ERRORLEVEL%"

echo.
echo O processo do tunel foi encerrado. O endereco temporario parou de funcionar.
pause
endlocal & exit /b %TUNNEL_EXIT%
