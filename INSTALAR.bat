@echo off
setlocal EnableExtensions
chcp 65001 >nul
cd /d "%~dp0"
title ASTHEN BOT - Instalador
echo.
echo  ==========================================
echo    ASTHEN BOT - INSTALACAO
echo  ==========================================
echo.

where node >nul 2>nul
if errorlevel 1 goto install_node
node -e "process.exit(Number(process.versions.node.split('.')[0]) >=22?0:1)" >nul 2>nul
if errorlevel 1 goto install_node
goto have_node

:install_node
echo Node.js 22 ou mais recente nao encontrado. Instalando Node.js LTS...
where winget >nul 2>nul
if errorlevel 1 goto install_node_manual
winget install -e --id OpenJS.NodeJS.LTS --silent --accept-package-agreements --accept-source-agreements
if errorlevel 1 goto node_failed
set "PATH=%PATH%;%ProgramFiles%\nodejs;%LocalAppData%\Programs\nodejs"
where node >nul 2>nul
if errorlevel 1 goto node_failed
goto have_node

:install_node_manual
echo winget indisponivel. Baixe Node.js LTS em https://nodejs.org/
start "" "https://nodejs.org/"
pause
exit /b 1

:node_failed
echo Nao consegui instalar Node.js automaticamente. Instale a versao LTS e execute novamente.
pause
exit /b 1

:have_node
for /f "delims=" %%v in ('node --version') do set "NODEV=%%v"
echo Node.js OK (%NODEV%)

echo.
echo Instalando dependencias do bot...
call npm ci --no-audit --no-fund
if errorlevel 1 goto deps_failed

if not exist data mkdir data
if not exist backups mkdir backups
if not exist ".env" (
  > ".env" echo DISCORD_TOKEN=
  >> ".env" echo CLIENT_ID=
  >> ".env" echo GUILD_ID=
  >> ".env" echo DKB_HOST=127.0.0.1
  >> ".env" echo DKB_PORT=8787
  >> ".env" echo SUPABASE_URL=
  >> ".env" echo SUPABASE_SECRET_KEY=
  >> ".env" echo SUPABASE_TABLE=asthen_bot_state
  >> ".env" echo ASTHEN_VERBOSE_LOGS=0
)

set "CENTRAL_LINK_DIR=%LOCALAPPDATA%\ASTHEN Central"
if not exist "%CENTRAL_LINK_DIR%" mkdir "%CENTRAL_LINK_DIR%"
> "%CENTRAL_LINK_DIR%\bot-path.txt" echo %CD%

echo.
echo Instalacao concluida. Esta pasta foi vinculada a ASTHEN Central.
echo Abra o aplicativo, configure Discord e Supabase e clique em Iniciar.
echo.
pause
exit /b 0

:deps_failed
echo Nao foi possivel instalar as dependencias. Verifique a internet e tente novamente.
pause
exit /b 1
