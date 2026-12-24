; ============================================================================
; Ninsor Windows User Installer (Inno Setup 6)
; Mirrors Microsoft VS Code's Windows installer convention:
;   - Per-user install under {localappdata}\Programs\Ninsor (no admin prompt)
;   - Flat resources\app\ payload (no app.asar)
;   - LZMA solid compression (same as VS Code)
;   - Optional Desktop & Start Menu shortcuts + casdoor:// protocol handler
; ============================================================================

#ifndef AppVersion
  #define AppVersion "0.16.0"
#endif

#define AppName "Ninsor"
#define AppPublisher "Ninsor contributors"
#define AppExeName "Ninsor.exe"
#define StageDir "..\..\release\win-unpacked"
#define OutputDir "..\..\release"

[Setup]
AppId={{8D4F6D6E-2E7B-4B9E-A5F1-9E7C4D2A1B30}
AppName={#AppName}
AppVersion={#AppVersion}
AppPublisher={#AppPublisher}
DefaultDirName={localappdata}\Programs\{#AppName}
DefaultGroupName={#AppName}
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir={#OutputDir}
OutputBaseFilename=Ninsor-{#AppVersion}-setup
SetupIconFile=..\icon.ico
UninstallDisplayIcon={app}\{#AppExeName}
UninstallDisplayName={#AppName}
Compression=lzma
SolidCompression=yes
WizardStyle=modern
CloseApplications=force
RestartApplications=no

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked

[Files]
Source: "{#StageDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\{#AppName}"; Filename: "{app}\{#AppExeName}"; IconFilename: "{app}\resources\app-icon.ico"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\{#AppExeName}"; IconFilename: "{app}\resources\app-icon.ico"; Tasks: desktopicon

[Registry]
Root: HKA; Subkey: "Software\Classes\casdoor"; ValueType: string; ValueName: ""; ValueData: "URL:Casdoor OAuth Callback"; Flags: uninsdeletekey
Root: HKA; Subkey: "Software\Classes\casdoor"; ValueType: string; ValueName: "URL Protocol"; ValueData: ""
Root: HKA; Subkey: "Software\Classes\casdoor\shell\open\command"; ValueType: string; ValueName: ""; ValueData: """{app}\{#AppExeName}"" ""%1"""

[Run]
Filename: "{app}\{#AppExeName}"; Description: "{cm:LaunchProgram,{#StringChange(AppName, '&', '&&')}}"; Flags: nowait postinstall skipifsilent
