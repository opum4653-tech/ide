; ============================================================================
; Windows User Installer (Inno Setup 6)
; Mirrors Microsoft VS Code's official build/win32/code.iss conventions:
;   - Per-user install under {localappdata}\Programs\<App> (no admin prompt)
;   - Exact VS Code Select Additional Tasks set (no extra tasks):
;     desktopicon, quicklaunchicon (< Win 6.1), addcontextmenufiles,
;     addcontextmenufolders, associatewithfiles, addtopath, runcode (silent)
;   - Clean PATH append & uninstall removal + Explorer context menus & ProgIDs
; ============================================================================

#ifndef AppVersion
  #define AppVersion "0.16.0"
#endif
#ifndef NameShort
  #define NameShort "Ninsor"
#endif
#ifndef NameLong
  #define NameLong "Ninsor"
#endif
#ifndef ApplicationName
  #define ApplicationName "ninsor"
#endif
#ifndef ExeBasename
  #define ExeBasename "Ninsor"
#endif
#ifndef AppPublisher
  #define AppPublisher "Ninsor contributors"
#endif
#ifndef AppUserId
  #define AppUserId "com.ninsor.desktop"
#endif
#ifndef UrlProtocol
  #define UrlProtocol "ninsor"
#endif
#ifndef RegValueName
  #define RegValueName "Ninsor"
#endif

#define AppExeName ExeBasename + ".exe"
#define StageDir "..\..\release\win-unpacked"
#define OutputDir "..\..\release"
#define SoftwareClassesRootKey "HKCU"
#define EnvironmentRootKey "HKCU"
#define EnvironmentKey "Environment"

[Setup]
AppId={{8D4F6D6E-2E7B-4B9E-A5F1-9E7C4D2A1B30}
AppName={#NameLong}
AppVersion={#AppVersion}
AppPublisher={#AppPublisher}
DefaultDirName={localappdata}\Programs\{#NameShort}
DefaultGroupName={#NameLong}
AllowNoIcons=yes
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
OutputDir={#OutputDir}
OutputBaseFilename={#NameShort}-{#AppVersion}-setup
SetupIconFile=..\icon.ico
UninstallDisplayIcon={app}\{#AppExeName}
UninstallDisplayName={#NameLong}
ChangesEnvironment=true
ChangesAssociations=true
Compression=lzma
SolidCompression=yes
WizardStyle=modern
CloseApplications=force
RestartApplications=no

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[CustomMessages]
AdditionalIcons=Additional icons:
CreateDesktopIcon=Create a &desktop icon
CreateQuickLaunchIcon=Create a &Quick Launch icon
AddContextMenuFiles=Add "Open with %1" action to Windows Explorer file context menu
AddContextMenuFolders=Add "Open with %1" action to Windows Explorer directory context menu
AssociateWithFiles=Register %1 as an editor for supported file types
AddToPath=Add to PATH (requires shell restart)
RunAfter=Run %1 after installation
Other=Other:
SourceFile=%1 Source File
OpenWithCodeContextMenu=Open w&ith %1

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked
Name: "quicklaunchicon"; Description: "{cm:CreateQuickLaunchIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked; OnlyBelowVersion: 0,6.1
Name: "addcontextmenufiles"; Description: "{cm:AddContextMenuFiles,{#NameShort}}"; GroupDescription: "{cm:Other}"; Flags: unchecked
Name: "addcontextmenufolders"; Description: "{cm:AddContextMenuFolders,{#NameShort}}"; GroupDescription: "{cm:Other}"; Flags: unchecked
Name: "associatewithfiles"; Description: "{cm:AssociateWithFiles,{#NameShort}}"; GroupDescription: "{cm:Other}"
Name: "addtopath"; Description: "{cm:AddToPath}"; GroupDescription: "{cm:Other}"
Name: "runcode"; Description: "{cm:RunAfter,{#NameShort}}"; GroupDescription: "{cm:Other}"; Check: WizardSilent

[Files]
Source: "{#StageDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\{#NameLong}"; Filename: "{app}\{#AppExeName}"; IconFilename: "{app}\resources\app-icon.ico"; AppUserModelID: "{#AppUserId}"
Name: "{autodesktop}\{#NameLong}"; Filename: "{app}\{#AppExeName}"; IconFilename: "{app}\resources\app-icon.ico"; Tasks: desktopicon; AppUserModelID: "{#AppUserId}"
Name: "{userappdata}\Microsoft\Internet Explorer\Quick Launch\{#NameLong}"; Filename: "{app}\{#AppExeName}"; IconFilename: "{app}\resources\app-icon.ico"; Tasks: quicklaunchicon; AppUserModelID: "{#AppUserId}"

[Registry]
; Registered application + App Paths (Explorer / Run command lookup)
Root: {#SoftwareClassesRootKey}; Subkey: "Software\Classes\Applications\{#AppExeName}\shell\open\command"; ValueType: string; ValueName: ""; ValueData: """{app}\{#AppExeName}"" ""%1"""; Flags: uninsdeletekey
Root: {#EnvironmentRootKey}; Subkey: "Software\Microsoft\Windows\CurrentVersion\App Paths\{#ApplicationName}.exe"; ValueType: string; ValueName: ""; ValueData: "{app}\{#AppExeName}"; Flags: uninsdeletekey

; Windows Explorer file context menu ("Open with Ninsor")
Root: {#SoftwareClassesRootKey}; Subkey: "Software\Classes\*\shell\{#RegValueName}"; ValueType: expandsz; ValueName: ""; ValueData: "{cm:OpenWithCodeContextMenu,{#NameShort}}"; Tasks: addcontextmenufiles; Flags: uninsdeletekey
Root: {#SoftwareClassesRootKey}; Subkey: "Software\Classes\*\shell\{#RegValueName}"; ValueType: expandsz; ValueName: "Icon"; ValueData: "{app}\{#AppExeName}"; Tasks: addcontextmenufiles
Root: {#SoftwareClassesRootKey}; Subkey: "Software\Classes\*\shell\{#RegValueName}\command"; ValueType: expandsz; ValueName: ""; ValueData: """{app}\{#AppExeName}"" ""%1"""; Tasks: addcontextmenufiles

; Windows Explorer directory, background, and drive context menus ("Open with Ninsor")
Root: {#SoftwareClassesRootKey}; Subkey: "Software\Classes\directory\shell\{#RegValueName}"; ValueType: expandsz; ValueName: ""; ValueData: "{cm:OpenWithCodeContextMenu,{#NameShort}}"; Tasks: addcontextmenufolders; Flags: uninsdeletekey
Root: {#SoftwareClassesRootKey}; Subkey: "Software\Classes\directory\shell\{#RegValueName}"; ValueType: expandsz; ValueName: "Icon"; ValueData: "{app}\{#AppExeName}"; Tasks: addcontextmenufolders
Root: {#SoftwareClassesRootKey}; Subkey: "Software\Classes\directory\shell\{#RegValueName}\command"; ValueType: expandsz; ValueName: ""; ValueData: """{app}\{#AppExeName}"" ""%V"""; Tasks: addcontextmenufolders
Root: {#SoftwareClassesRootKey}; Subkey: "Software\Classes\directory\background\shell\{#RegValueName}"; ValueType: expandsz; ValueName: ""; ValueData: "{cm:OpenWithCodeContextMenu,{#NameShort}}"; Tasks: addcontextmenufolders; Flags: uninsdeletekey
Root: {#SoftwareClassesRootKey}; Subkey: "Software\Classes\directory\background\shell\{#RegValueName}"; ValueType: expandsz; ValueName: "Icon"; ValueData: "{app}\{#AppExeName}"; Tasks: addcontextmenufolders
Root: {#SoftwareClassesRootKey}; Subkey: "Software\Classes\directory\background\shell\{#RegValueName}\command"; ValueType: expandsz; ValueName: ""; ValueData: """{app}\{#AppExeName}"" ""%V"""; Tasks: addcontextmenufolders
Root: {#SoftwareClassesRootKey}; Subkey: "Software\Classes\Drive\shell\{#RegValueName}"; ValueType: expandsz; ValueName: ""; ValueData: "{cm:OpenWithCodeContextMenu,{#NameShort}}"; Tasks: addcontextmenufolders; Flags: uninsdeletekey
Root: {#SoftwareClassesRootKey}; Subkey: "Software\Classes\Drive\shell\{#RegValueName}"; ValueType: expandsz; ValueName: "Icon"; ValueData: "{app}\{#AppExeName}"; Tasks: addcontextmenufolders
Root: {#SoftwareClassesRootKey}; Subkey: "Software\Classes\Drive\shell\{#RegValueName}\command"; ValueType: expandsz; ValueName: ""; ValueData: """{app}\{#AppExeName}"" ""%V"""; Tasks: addcontextmenufolders

; Supported file type editor registration (Open With ProgIDs, same convention as VS Code code.iss)
#sub RegisterFileAssociation
  #emit 'Root: ' + SoftwareClassesRootKey + '; Subkey: "Software\Classes\' + Arg1 + '\OpenWithProgids"; ValueType: none; ValueName: "' + RegValueName + '"; Flags: deletevalue uninsdeletevalue; Tasks: associatewithfiles'
  #emit 'Root: ' + SoftwareClassesRootKey + '; Subkey: "Software\Classes\' + Arg1 + '\OpenWithProgids"; ValueType: string; ValueName: "' + RegValueName + Arg1 + '"; ValueData: ""; Flags: uninsdeletevalue; Tasks: associatewithfiles'
  #emit 'Root: ' + SoftwareClassesRootKey + '; Subkey: "Software\Classes\' + RegValueName + Arg1 + '"; ValueType: string; ValueName: ""; ValueData: "{cm:SourceFile,' + Arg2 + '}"; Flags: uninsdeletekey; Tasks: associatewithfiles'
  #emit 'Root: ' + SoftwareClassesRootKey + '; Subkey: "Software\Classes\' + RegValueName + Arg1 + '"; ValueType: string; ValueName: "AppUserModelID"; ValueData: "' + AppUserId + '"; Flags: uninsdeletekey; Tasks: associatewithfiles'
  #emit 'Root: ' + SoftwareClassesRootKey + '; Subkey: "Software\Classes\' + RegValueName + Arg1 + '\DefaultIcon"; ValueType: string; ValueName: ""; ValueData: "{app}\resources\app-icon.ico"; Tasks: associatewithfiles'
  #emit 'Root: ' + SoftwareClassesRootKey + '; Subkey: "Software\Classes\' + RegValueName + Arg1 + '\shell\open"; ValueType: string; ValueName: "Icon"; ValueData: """{app}\' + AppExeName + '"""; Tasks: associatewithfiles'
  #emit 'Root: ' + SoftwareClassesRootKey + '; Subkey: "Software\Classes\' + RegValueName + Arg1 + '\shell\open\command"; ValueType: string; ValueName: ""; ValueData: """{app}\' + AppExeName + '"" ""%1"""; Tasks: associatewithfiles'
#endsub

#expr RegisterFileAssociation(".c", "C")
#expr RegisterFileAssociation(".cfg", "Configuration")
#expr RegisterFileAssociation(".cjs", "JavaScript")
#expr RegisterFileAssociation(".cpp", "C++")
#expr RegisterFileAssociation(".cs", "C#")
#expr RegisterFileAssociation(".css", "CSS")
#expr RegisterFileAssociation(".env", "Environment")
#expr RegisterFileAssociation(".go", "Go")
#expr RegisterFileAssociation(".h", "C Header")
#expr RegisterFileAssociation(".hpp", "C++ Header")
#expr RegisterFileAssociation(".html", "HTML")
#expr RegisterFileAssociation(".ini", "INI")
#expr RegisterFileAssociation(".java", "Java")
#expr RegisterFileAssociation(".js", "JavaScript")
#expr RegisterFileAssociation(".json", "JSON")
#expr RegisterFileAssociation(".jsonc", "JSON with Comments")
#expr RegisterFileAssociation(".jsx", "JSX")
#expr RegisterFileAssociation(".log", "Log")
#expr RegisterFileAssociation(".md", "Markdown")
#expr RegisterFileAssociation(".mjs", "JavaScript")
#expr RegisterFileAssociation(".ps1", "PowerShell")
#expr RegisterFileAssociation(".py", "Python")
#expr RegisterFileAssociation(".rs", "Rust")
#expr RegisterFileAssociation(".scss", "SCSS")
#expr RegisterFileAssociation(".sh", "Shell Script")
#expr RegisterFileAssociation(".sql", "SQL")
#expr RegisterFileAssociation(".toml", "TOML")
#expr RegisterFileAssociation(".ts", "TypeScript")
#expr RegisterFileAssociation(".tsx", "TSX")
#expr RegisterFileAssociation(".txt", "Text")
#expr RegisterFileAssociation(".xml", "XML")
#expr RegisterFileAssociation(".yaml", "YAML")
#expr RegisterFileAssociation(".yml", "YAML")

; PATH Environment Variable
Root: {#EnvironmentRootKey}; Subkey: "{#EnvironmentKey}"; ValueType: expandsz; ValueName: "Path"; ValueData: "{code:AddToPath|{app}\bin}"; Tasks: addtopath; Check: NeedsAddToPath(ExpandConstant('{app}\bin'))

; Custom URL protocol handlers (casdoor:// + product urlProtocol://)
Root: HKA; Subkey: "Software\Classes\casdoor"; ValueType: string; ValueName: ""; ValueData: "URL:Casdoor OAuth Callback"; Flags: uninsdeletekey
Root: HKA; Subkey: "Software\Classes\casdoor"; ValueType: string; ValueName: "URL Protocol"; ValueData: ""
Root: HKA; Subkey: "Software\Classes\casdoor\shell\open\command"; ValueType: string; ValueName: ""; ValueData: """{app}\{#AppExeName}"" ""%1"""

Root: {#SoftwareClassesRootKey}; Subkey: "Software\Classes\{#UrlProtocol}"; ValueType: string; ValueName: ""; ValueData: "URL:{#NameShort} Protocol"; Flags: uninsdeletekey
Root: {#SoftwareClassesRootKey}; Subkey: "Software\Classes\{#UrlProtocol}"; ValueType: string; ValueName: "URL Protocol"; ValueData: ""
Root: {#SoftwareClassesRootKey}; Subkey: "Software\Classes\{#UrlProtocol}\DefaultIcon"; ValueType: string; ValueName: ""; ValueData: "{app}\resources\app-icon.ico"
Root: {#SoftwareClassesRootKey}; Subkey: "Software\Classes\{#UrlProtocol}\shell\open\command"; ValueType: string; ValueName: ""; ValueData: """{app}\{#AppExeName}"" ""%1"""

[Run]
Filename: "{app}\{#AppExeName}"; Description: "{cm:LaunchProgram,{#StringChange(NameLong, '&', '&&')}}"; Tasks: runcode; Flags: nowait postinstall
Filename: "{app}\{#AppExeName}"; Description: "{cm:LaunchProgram,{#StringChange(NameLong, '&', '&&')}}"; Flags: nowait postinstall; Check: WizardNotSilent

[Code]
function WizardNotSilent(): Boolean;
begin
  Result := not WizardSilent();
end;

procedure Explode(var Dest: TArrayOfString; Text: String; Separator: String);
var
  i, p: Integer;
begin
  i := 0;
  repeat
    SetArrayLength(Dest, i + 1);
    p := Pos(Separator, Text);
    if p > 0 then begin
      Dest[i] := Copy(Text, 1, p - 1);
      Text := Copy(Text, p + Length(Separator), Length(Text));
      i := i + 1;
    end else begin
      Dest[i] := Text;
      Text := '';
    end;
  until Length(Text) = 0;
end;

function NeedsAddToPath(AppBin: string): boolean;
var
  OrigPath: string;
begin
  if not RegQueryStringValue({#EnvironmentRootKey}, '{#EnvironmentKey}', 'Path', OrigPath) then begin
    Result := True;
    exit;
  end;
  Result := Pos(';' + AppBin + ';', ';' + OrigPath + ';') = 0;
end;

function AddToPath(AppBin: string): string;
var
  OrigPath: string;
begin
  RegQueryStringValue({#EnvironmentRootKey}, '{#EnvironmentKey}', 'Path', OrigPath);
  if Length(OrigPath) = 0 then
    Result := AppBin
  else if OrigPath[Length(OrigPath)] = ';' then
    Result := OrigPath + AppBin
  else
    Result := OrigPath + ';' + AppBin;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  Path: string;
  AppBinPath: string;
  Parts: TArrayOfString;
  NewPath: string;
  i: Integer;
begin
  if CurUninstallStep <> usUninstall then begin
    exit;
  end;
  if not RegQueryStringValue({#EnvironmentRootKey}, '{#EnvironmentKey}', 'Path', Path) then begin
    exit;
  end;
  NewPath := '';
  AppBinPath := ExpandConstant('{app}\bin');
  Explode(Parts, Path, ';');
  for i := 0 to GetArrayLength(Parts) - 1 do begin
    if CompareText(Parts[i], AppBinPath) <> 0 then begin
      if (Length(NewPath) > 0) and (Length(Parts[i]) > 0) then
        NewPath := NewPath + ';';
      NewPath := NewPath + Parts[i];
    end;
  end;
  RegWriteExpandStringValue({#EnvironmentRootKey}, '{#EnvironmentKey}', 'Path', NewPath);
end;
