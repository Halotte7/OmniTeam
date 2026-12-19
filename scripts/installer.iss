[Setup]
AppId={{B18D236A-35D9-4114-935D-E1DA0F417109}
AppName=OmniTeam
AppVersion={#ProductVersion}
AppPublisher=OmniTeam contributors
DefaultDirName={localappdata}\Programs\OmniTeam
DefaultGroupName=OmniTeam
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
CreateUninstallRegKey=not IsStandalone
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
UninstallDisplayIcon={app}\OmniTeam.exe
SetupIconFile=..\dist\icon.ico
Compression=lzma2/fast
SolidCompression=yes
WizardStyle=modern
OutputDir=..\release
OutputBaseFilename=OmniTeam-{#ProductVersion}-Setup-x64
VersionInfoVersion={#ProductVersion}.0
CloseApplications=yes
RestartApplications=no
ChangesAssociations=no
MinVersion=10.0
[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked
[Files]
Source: "..\release\win-x64\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
[Icons]
Name: "{autoprograms}\OmniTeam"; Filename: "{app}\OmniTeam.exe"; Check: not IsStandalone
Name: "{autodesktop}\OmniTeam"; Filename: "{app}\OmniTeam.exe"; Tasks: desktopicon; Check: not IsStandalone
[Run]
Filename: "{app}\OmniTeam.exe"; Description: "{cm:LaunchProgram,OmniTeam}"; Flags: nowait postinstall skipifsilent
[Code]
function IsStandalone(): Boolean;
begin
  Result := ExpandConstant('{param:STANDALONE|0}') = '1';
end;
