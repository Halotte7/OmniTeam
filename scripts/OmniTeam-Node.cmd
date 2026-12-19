@echo off
setlocal
set "NODE_OPTIONS="
set "NODE_PATH="
set "NODE_EXTRA_CA_CERTS="
set "NODE_TLS_REJECT_UNAUTHORIZED="
set "NodeExe="
for %%N in (node.exe) do set "NodeExe=%%~$PATH:N"
if not defined NodeExe goto :missing
"%NodeExe%" -e "process.exit(+process.versions.node.split('.')[0] >= 24 ? 0 : 1)"
if errorlevel 1 goto :missing
start "OmniTeam" /min "%NodeExe%" --no-warnings "%~dp0worker.cjs" --desktop
exit /b 0
:missing
echo This optional launcher requires Node.js 24 or later in PATH. Use OmniTeam.exe for the bundled runtime.
pause
exit /b 1
