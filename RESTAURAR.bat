@echo off
setlocal EnableExtensions
chcp 65001 >nul
cd /d "%~dp0"
title ASTHEN BOT - Restaurar backup
echo.
echo ==========================================
echo   ASTHEN BOT - RESTAURACAO DE BACKUP
echo ==========================================
echo.
echo Feche o bot antes de continuar.
echo A restauracao cria um backup dos dados atuais antes de substituir qualquer arquivo.
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js nao encontrado. Execute INSTALAR.bat primeiro.
  pause
  exit /b 1
)

set "AUTOSTART_STATE="
for /f "delims=" %%S in ('powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0windows\get-autostart-state.ps1" 2^>nul') do set "AUTOSTART_STATE=%%S"

if not defined AUTOSTART_STATE goto task_state_error
if not "%AUTOSTART_STATE%"=="ABSENT" if not "%AUTOSTART_STATE%"=="DISABLED" if not "%AUTOSTART_STATE%"=="ENABLED" goto task_state_error

echo Estado original da inicializacao automatica: %AUTOSTART_STATE%
echo.

if not "%AUTOSTART_STATE%"=="ABSENT" (
  schtasks /End /TN "ASTHEN BOT" >nul 2>nul
)

if "%AUTOSTART_STATE%"=="ENABLED" (
  schtasks /Change /TN "ASTHEN BOT" /Disable >nul 2>nul
  if errorlevel 1 goto task_suspend_error
)

echo Backups disponiveis:
node src/maintenance-cli.js list
echo.
set "BACKUP_ID="
set /p "BACKUP_ID=Digite o identificador exato do backup: "
if "%BACKUP_ID%"=="" goto cancelled
echo.
echo A restauracao vai substituir .env, state.json e a fila da Bridge.
set "CONFIRM="
set /p "CONFIRM=Digite RESTAURAR para confirmar: "
if /i not "%CONFIRM%"=="RESTAURAR" goto cancelled

node src/maintenance-cli.js restore "%BACKUP_ID%"
if errorlevel 1 goto failed

echo.
echo Restauracao concluida. O backup anterior tambem foi preservado.
set "RESTORE_EXIT=0"
goto finalize

:failed
echo.
echo A restauracao nao foi concluida. Confira a mensagem acima; o backup de seguranca foi preservado.
set "RESTORE_EXIT=1"
goto finalize

:cancelled
echo.
echo Restauracao cancelada.
set "RESTORE_EXIT=0"
goto finalize

:task_suspend_error
echo.
echo Nao foi possivel suspender a tarefa ASTHEN BOT. A restauracao foi interrompida por seguranca.
set "RESTORE_EXIT=1"
goto finalize

:task_state_error
echo.
echo Nao foi possivel identificar com seguranca o estado original da tarefa ASTHEN BOT.
echo Nenhuma alteracao de agendamento foi solicitada; a restauracao foi cancelada.
set "RESTORE_EXIT=1"
goto finalize

:finalize
if "%AUTOSTART_STATE%"=="ENABLED" (
  schtasks /Change /TN "ASTHEN BOT" /Enable >nul 2>nul
  if errorlevel 1 (
    echo AVISO: a tarefa estava HABILITADA antes, mas nao foi possivel reabilita-la.
    set "RESTORE_EXIT=1"
  )
  else (
    echo Estado restaurado: tarefa ASTHEN BOT HABILITADA como antes.
  )
)
if "%AUTOSTART_STATE%"=="DISABLED" echo Estado preservado: tarefa ASTHEN BOT continua DESABILITADA.
if "%AUTOSTART_STATE%"=="ABSENT" echo Estado preservado: a tarefa ASTHEN BOT continua ausente.
echo.
pause
exit /b %RESTORE_EXIT%
