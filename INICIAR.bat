@echo off
setlocal EnableExtensions
chcp 65001 >nul
cd /d "%~dp0"
if not defined ASTHEN_DATA_DIR set "ASTHEN_DATA_DIR=%CD%\data"
if not defined ASTHEN_BACKUP_DIR set "ASTHEN_BACKUP_DIR=%CD%\backups"
title COIN BOT

rem Prioriza Node instalado pelo instalador, evitando versoes antigas no PATH.
set "PATH=%ProgramFiles%\nodejs;%LocalAppData%\Programs\nodejs;%PATH%"
set "NODE_EXE="
if exist "%~dp0node.exe" set "NODE_EXE=%~dp0node.exe"
if not defined NODE_EXE (
  for /f "delims=" %%N in ('where node 2^>nul') do if not defined NODE_EXE set "NODE_EXE=%%N"
)
if not defined NODE_EXE goto need_install

"%NODE_EXE%" -e "process.exit(Number(process.versions.node.split('.')[0]) >= 22 ? 0 : 1)" >nul 2>nul
if errorlevel 1 goto old_node
if not exist node_modules goto need_install
if not exist ".env" goto need_install

findstr /c:"COLOQUE_SEU_TOKEN_AQUI" ".env" >nul 2>nul
if not errorlevel 1 goto need_token
findstr /c:"COLOQUE_O_APPLICATION_ID_AQUI" ".env" >nul 2>nul
if not errorlevel 1 goto need_token

echo Iniciando o COIN BOT... (feche esta janela para desligar o bot)
echo.
"%NODE_EXE%" src/index.js
echo.
echo O bot foi encerrado. Se apareceu um erro acima, leia a mensagem.
if "%ASTHEN_MANAGER_MODE%"=="1" exit /b 0
pause
exit /b 0

:old_node
echo Node.js 22 ou mais recente e necessario. Execute INSTALAR.bat para atualizar.
goto manager_exit_or_pause

:need_install
echo Falta instalar o bot. Execute o INSTALAR.bat primeiro.
goto manager_exit_or_pause

:need_token
echo O arquivo .env ainda tem o texto de exemplo.
echo Abra o .env com o Bloco de Notas e preencha DISCORD_TOKEN e CLIENT_ID.
goto manager_exit_or_pause

:manager_exit_or_pause
if "%ASTHEN_MANAGER_MODE%"=="1" exit /b 1
pause
exit /b 1
