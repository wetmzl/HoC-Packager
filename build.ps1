$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
New-Item -ItemType Directory -Force -Path dist | Out-Null
& "$env:windir\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /codepage:65001 /target:winexe /reference:System.Web.Extensions.dll /out:dist\HoC-Packager.exe Packager.cs
if ($LASTEXITCODE) { exit $LASTEXITCODE }
Copy-Item -LiteralPath pack.mjs,adapt.mjs,mods.mjs,runtime.ts,LICENSE -Destination dist
Compress-Archive -LiteralPath dist\HoC-Packager.exe,dist\pack.mjs,dist\adapt.mjs,dist\mods.mjs,dist\runtime.ts,dist\LICENSE -DestinationPath dist\HoC-Packager.zip -Force
