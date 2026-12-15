#define AppName "CENTRAL ASTHEN"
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
AppPublisher=ASTHEN
DefaultDirName={localappdata}\Programs\ASTHEN Central
DefaultGroupName=CENTRAL ASTHEN
DisableProgramGroupPage=yes
DisableDirPage=yes
PrivilegesRequired=lowest
ArchitecturesInstallIn64BitMode=x64
OutputDir={#OutputDir}
OutputBaseFilename=CENTRAL-ASTHEN-v{#AppVersion}-setup
SetupIconFile={#SourceDir}\assets\icon.ico
UninstallDisplayIcon={app}\ASTHEN-CENTRAL.exe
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
Source: "{#SourceDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\CENTRAL ASTHEN"; Filename: "{app}\ASTHEN-CENTRAL.exe"
Name: "{autodesktop}\CENTRAL ASTHEN"; Filename: "{app}\ASTHEN-CENTRAL.exe"; Tasks: desktopicon

[Run]
Filename: "{app}\ASTHEN-CENTRAL.exe"; Description: "Abrir CENTRAL ASTHEN"; Flags: nowait postinstall skipifsilent

[Code]
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  ResultCode: Integer;
begin
  Result := '';
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/F /IM asthen-central.exe', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/F /IM asthen-central-native.exe', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/F /IM ASTHEN-CENTRAL.exe', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Sleep(900);
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if CurStep = ssInstall then begin
    DeleteFile(ExpandConstant('{autoprograms}\ASTHEN Central.lnk'));
    DeleteFile(ExpandConstant('{autodesktop}\ASTHEN Central.lnk'));
  end;
end;
