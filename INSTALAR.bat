@echo off
setlocal EnableExtensions
chcp 65001 >nul
cd /d "%~dp0"
title COIN BOT - Instalador

echo.
echo  ==========================================
echo    COIN BOT - INSTALACAO
echo  ==========================================
echo.

rem Prioriza os caminhos padrao para nao selecionar uma versao antiga no PATH.
set "PATH=%ProgramFiles%\nodejs;%LocalAppData%\Programs\nodejs;%PATH%"

call :check_node
if not errorlevel 1 goto have_node

echo Node.js 22 ou mais recente nao encontrado.
echo Tentando instalar a versao LTS automaticamente...
where winget >nul 2>nul
if errorlevel 1 goto install_node_manual

winget install -e --id OpenJS.NodeJS.LTS --silent --accept-package-agreements --accept-source-agreements
if errorlevel 1 goto node_failed

rem O winget pode instalar Node em um caminho que ainda nao esta no PATH desta janela.
set "PATH=%ProgramFiles%\nodejs;%LocalAppData%\Programs\nodejs;%PATH%"
call :check_node
if not errorlevel 1 goto have_node
goto node_failed

:check_node
where node >nul 2>nul
if errorlevel 1 exit /b 1
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 22 ? 0 : 1)" >nul 2>nul
exit /b %errorlevel%

:install_node_manual
echo.
echo O Windows nao possui winget. Instale Node.js LTS pelo site oficial:
start "" "https://nodejs.org/"
echo Depois execute este instalador novamente.
pause
exit /b 1

:node_failed
echo.
echo Nao foi possivel localizar uma versao valida do Node.js apos a instalacao.
echo Instale Node.js LTS (versao 22 ou superior) e execute INSTALAR.bat novamente.
pause
exit /b 1

:have_node
for /f "delims=" %%v in ('node --version') do set "NODEV=%%v"
echo Node.js encontrado: %NODEV%

where npm >nul 2>nul
if errorlevel 1 goto npm_missing

echo.
echo Instalando dependencias do COIN BOT...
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
  >> ".env" echo PIX_KEY=
  >> ".env" echo SUPABASE_TABLE=asthen_bot_state
  >> ".env" echo ASTHEN_VERBOSE_LOGS=0
)

set "CENTRAL_LINK_DIR=%LOCALAPPDATA%\ASTHEN Central"
if not exist "%CENTRAL_LINK_DIR%" mkdir "%CENTRAL_LINK_DIR%"
> "%CENTRAL_LINK_DIR%\bot-path.txt" echo %CD%

echo.
echo Instalacao concluida.
echo Pasta vinculada a Central Asthen.
echo Configure Discord e Supabase no aplicativo e clique em Iniciar.
echo.
pause
exit /b 0

:npm_missing
echo.
echo Node.js foi encontrado, mas o comando npm nao esta disponivel.
echo Reinstale Node.js LTS marcando a opcao de instalar o npm.
pause
exit /b 1

:deps_failed
echo.
echo Falha ao instalar as dependencias com npm ci.
echo Verifique a conexao com a internet e tente executar INSTALAR.bat novamente.
pause
exit /b 1
