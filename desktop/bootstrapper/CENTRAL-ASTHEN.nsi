Unicode true
SetCompressor /SOLID lzma
SetDatablockOptimize on
SetDateSave off
SetOverwrite on
RequestExecutionLevel user
ShowInstDetails show
BrandingText "KEY BYTES  /  ASTHEN"

!ifndef APP_VERSION
  !error "APP_VERSION não definida."
!endif
!ifndef APP_DOWNLOAD_URL
  !error "APP_DOWNLOAD_URL não definida."
!endif
!ifndef APP_SHA256
  !error "APP_SHA256 não definida."
!endif

!include "MUI2.nsh"
!include "StrFunc.nsh"
!include "LogicLib.nsh"
${StrStr}
${StrCase}
!addplugindir "plugins\x86-unicode"

!define APP_NAME "CENTRAL ASTHEN"
!define FULL_SETUP "CENTRAL-ASTHEN-v${APP_VERSION}-full-setup.exe"
!define MUI_ABORTWARNING
!define MUI_ICON "assets\icon.ico"
!define MUI_UNICON "assets\icon.ico"
!define MUI_HEADERIMAGE
!define MUI_HEADERIMAGE_RIGHT
!define MUI_HEADERIMAGE_BITMAP "assets\bootstrapper-header.bmp"
!define MUI_WELCOMEFINISHPAGE_BITMAP "assets\bootstrapper-side.bmp"
!define MUI_WELCOMEPAGE_TITLE "CENTRAL ASTHEN"
!define MUI_WELCOMEPAGE_TEXT "Um só lugar para controlar o servidor Minecraft e o ASTHEN BOT.$\r$\n$\r$\nEste instalador compacto baixa os componentes oficiais, verifica a integridade do pacote e prepara o aplicativo."
!define MUI_INSTFILESPAGE_TITLE "Preparando a CENTRAL ASTHEN"
!define MUI_INSTFILESPAGE_TEXT "Baixando e instalando os componentes necessários."
!define MUI_FINISHPAGE_TITLE "CENTRAL ASTHEN está pronta"
!define MUI_FINISHPAGE_TEXT "A instalação foi concluída. A Central pode ser iniciada agora."
!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_TEXT "Abrir CENTRAL ASTHEN"
!define MUI_FINISHPAGE_RUN_FUNCTION "LaunchCentral"

Name "${APP_NAME}"
Caption "${APP_NAME} · Instalador"
OutFile "release\CENTRAL-ASTHEN-Setup.exe"
InstallDir "$LOCALAPPDATA\Programs\CENTRAL ASTHEN"
ShowUninstDetails show
SilentInstall normal
SilentUnInstall normal

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_LANGUAGE "PortugueseBR"

Function LaunchCentral
  IfFileExists "$INSTDIR\central-asthen.exe" 0 launch_missing
  Exec '"$INSTDIR\central-asthen.exe"'
  Return
launch_missing:
  MessageBox MB_ICONEXCLAMATION|MB_OK "A instalação terminou, mas o executável da Central não foi encontrado no caminho esperado."
FunctionEnd

Section "Instalar CENTRAL ASTHEN" SEC_MAIN
  SetDetailsView show
  DetailPrint "Conectando aos servidores oficiais..."
  CreateDirectory "$PLUGINSDIR"

  inetc::get /POPUP "CENTRAL ASTHEN" /CAPTION "CENTRAL ASTHEN · Download seguro" /RESUME "A conexão foi interrompida. Deseja tentar novamente?" "${APP_DOWNLOAD_URL}" "$PLUGINSDIR\${FULL_SETUP}" /END
  Pop $0
  StrCmp $0 "OK" download_ok
    DetailPrint "Falha no download: $0"
    MessageBox MB_ICONSTOP|MB_OK "Não foi possível baixar os componentes da CENTRAL ASTHEN.$\r$\n$\r$\nDetalhe: $0"
    Abort
download_ok:

  DetailPrint "Verificando integridade do instalador..."
  nsExec::ExecToStack '"$SYSDIR\certutil.exe" -hashfile "$PLUGINSDIR\${FULL_SETUP}" SHA256'
  Pop $0
  Pop $1
  StrCmp $0 "0" hash_command_ok
    MessageBox MB_ICONSTOP|MB_OK "O Windows não conseguiu verificar o arquivo baixado."
    Abort
hash_command_ok:
  ${StrCase} $3 $1 "U"
  ${StrStr} $2 $3 "${APP_SHA256}"
  StrCmp $2 "" hash_invalid hash_valid
hash_invalid:
  Delete "$PLUGINSDIR\${FULL_SETUP}"
  MessageBox MB_ICONSTOP|MB_OK "A verificação de integridade falhou. O arquivo baixado foi descartado."
  Abort
hash_valid:

  DetailPrint "Instalando a CENTRAL ASTHEN..."
  ExecWait '"$PLUGINSDIR\${FULL_SETUP}" /S' $3
  IntCmp $3 0 install_ok install_failed install_failed
install_failed:
  MessageBox MB_ICONSTOP|MB_OK "O instalador completo não conseguiu concluir a instalação (código $3)."
  Abort
install_ok:
  IfFileExists "$INSTDIR\central-asthen.exe" 0 install_missing
  DetailPrint "CENTRAL ASTHEN instalada."
  Delete "$PLUGINSDIR\${FULL_SETUP}"
  Goto install_done
install_missing:
  MessageBox MB_ICONSTOP|MB_OK "A instalação terminou, mas CENTRAL ASTHEN não foi encontrada em $INSTDIR."
  Abort
install_done:
SectionEnd
