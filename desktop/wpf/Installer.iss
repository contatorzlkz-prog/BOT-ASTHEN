#define AppName "Central COIN"
#define AppVersion GetEnv("APP_VERSION")
#define SourceDir GetEnv("CENTRAL_SOURCE")
#define OutputDir GetEnv("CENTRAL_OUTPUT")

#if AppVersion == ""
  #error "APP_VERSION não foi definida."
#endif
#if SourceDir == ""
  #error "CENTRAL_SOURCE não foi definida."
#endif
#if OutputDir == ""
  #error "CENTRAL_OUTPUT não foi definida."
#endif

[Setup]
AppId={{6DBA017A-3E58-42F1-8A76-10F4B65B8C22}
AppName={#AppName}
AppVersion={#AppVersion}
AppPublisher=COIN MC
DefaultDirName={localappdata}\Programs\Central COIN
DefaultGroupName=Central COIN
DisableProgramGroupPage=yes
DisableDirPage=yes
PrivilegesRequired=lowest
ArchitecturesInstallIn64BitMode=x64
OutputDir={#OutputDir}
OutputBaseFilename=Central-COIN-v{#AppVersion}-setup
UninstallDisplayIcon={app}\Central-COIN.exe
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
CloseApplications=yes
RestartApplications=no
Uninstallable=yes
UsePreviousAppDir=no
ChangesAssociations=no
SetupLogging=yes
ShowLanguageDialog=no

[Languages]
Name: "brazilianportuguese"; MessagesFile: "compiler:Languages\BrazilianPortuguese.isl"

[Tasks]
Name: "desktopicon"; Description: "Criar atalho na área de trabalho"; GroupDescription: "Atalhos:"

[Files]
Source: "{#SourceDir}\Central-COIN.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#SourceDir}\resources\bot\*"; DestDir: "{localappdata}\br.com.asthen.central\bot"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\Central COIN"; Filename: "{app}\Central-COIN.exe"
Name: "{autodesktop}\Central COIN"; Filename: "{app}\Central-COIN.exe"; Tasks: desktopicon

[Run]
Filename: "{app}\Central-COIN.exe"; Description: "Abrir Central COIN"; Flags: nowait postinstall skipifsilent

[Code]
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  ResultCode: Integer;
begin
  Result := '';
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/F /IM central-coin.exe', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/F /IM Central-COIN.exe', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Sleep(700);
end;
