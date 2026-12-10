@echo off
setlocal EnableExtensions
chcp 65001 >nul
cd /d "%~dp0"
title ASTHEN BOT - Tunel HTTPS

echo.
echo ==========================================
echo   ASTHEN BOT - TUNEL HTTPS PARA TESTES
echo ==========================================
echo.
echo Este script verifica o processo do bot e a resposta HTTP real da API.
echo Somente inicia o cloudflared depois que GET /healthz responder corretamente.
echo Mantenha esta janela aberta enquanto estiver usando o Quick Tunnel.
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js nao encontrado. Execute INSTALAR.bat primeiro.
  pause
  exit /b 10
)

powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0windows\start-tunnel.ps1"
set "TUNNEL_RESULT=%ERRORLEVEL%"

echo.
if "%TUNNEL_RESULT%"=="10" echo Resultado: BOT DESLIGADO.
if "%TUNNEL_RESULT%"=="11" echo Resultado: API INDISPONIVEL.
if "%TUNNEL_RESULT%"=="12" echo Resultado: TUNEL INDISPONIVEL - cloudflared ausente.
if "%TUNNEL_RESULT%"=="13" echo Resultado: TUNEL INDISPONIVEL - falha ao iniciar ou manter a conexao.
pause
exit /b %TUNNEL_RESULT%
