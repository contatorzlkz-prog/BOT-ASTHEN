@echo off
setlocal EnableExtensions
chcp 65001 >nul
cd /d "%~dp0"
title ASTHEN BOT - Restaurar backup
set "EXIT_CODE=0"
set "TASK_STATE=UNKNOWN"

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
  set "EXIT_CODE=1"
  goto finish
)

for /f "usebackq delims=" %%S in (`powershell -NoProfile -ExecutionPolicy Bypass -Command "$task = Get-ScheduledTask -TaskName 'ASTHEN BOT' -ErrorAction SilentlyContinue; if ($null -eq $task) { 'NOT_FOUND' } elseif ($task.Settings.Enabled) { 'ENABLED' } else { 'DISABLED' }" 2^>nul`) do set "TASK_STATE=%%S"

if "%TASK_STATE%"=="UNKNOWN" (
  echo Nao foi possivel identificar com seguranca o estado da tarefa ASTHEN BOT.
  echo Nenhum dado foi restaurado e nenhuma configuracao da tarefa foi alterada.
  set "EXIT_CODE=1"
  goto finish
)

if "%TASK_STATE%"=="ENABLED" (
  schtasks /End /TN "ASTHEN BOT" >nul 2>nul
  schtasks /Change /TN "ASTHEN BOT" /Disable >nul 2>nul
  if errorlevel 1 (
    echo Nao foi possivel pausar a tarefa automatica. A restauracao foi cancelada.
    set "EXIT_CODE=1"
    goto restore_task_state
  )
) else if "%TASK_STATE%"=="DISABLED" (
  schtasks /End /TN "ASTHEN BOT" >nul 2>nul
)

echo Estado anterior da tarefa: %TASK_STATE%
echo.
echo Backups disponiveis:
node src/maintenance-cli.js list
if errorlevel 1 (
  echo Nao foi possivel listar os backups.
  set "EXIT_CODE=1"
  goto restore_task_state
)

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
goto restore_task_state

:failed
echo.
echo A restauracao nao foi concluida. Os dados anteriores foram preservados.
set "EXIT_CODE=1"
goto restore_task_state

:cancelled
echo.
echo Restauracao cancelada.
set "EXIT_CODE=0"
goto restore_task_state

:restore_task_state
if "%TASK_STATE%"=="ENABLED" (
  schtasks /Change /TN "ASTHEN BOT" /Enable >nul 2>nul
  if errorlevel 1 (
    echo AVISO: nao foi possivel restaurar o estado habilitado anterior da tarefa.
    set "EXIT_CODE=1"
  )
) else if "%TASK_STATE%"=="DISABLED" (
  schtasks /Change /TN "ASTHEN BOT" /Disable >nul 2>nul
  if errorlevel 1 (
    echo AVISO: nao foi possivel preservar o estado desabilitado anterior da tarefa.
    set "EXIT_CODE=1"
  )
) else if "%TASK_STATE%"=="NOT_FOUND" (
  echo A tarefa ASTHEN BOT nao existia; nenhuma tarefa foi criada.
)

:finish
pause
endlocal & exit /b %EXIT_CODE%
