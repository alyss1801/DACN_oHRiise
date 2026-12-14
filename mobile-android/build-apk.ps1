param(
    [string]$ServerAddress = 'https://ohriise.vercel.app',
    [string]$SdkRoot
)

$ErrorActionPreference = 'Stop'
if ($ServerAddress -cne 'https://ohriise.vercel.app') {
    if ($ServerAddress -notmatch '^(?:10\.[0-9]{1,3}|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.[0-9]{1,3}\.[0-9]{1,3}:[0-9]{1,5}$') {
        throw 'Pass the oHRiise public URL or a local server IPv4 address and port.'
    }
    $addressParts = $ServerAddress -split '[.:]'
    if (@($addressParts[0..3] | Where-Object { [int]$_ -gt 255 -or ($_ -match '^0\d') }).Count -or
        [int]$addressParts[4] -lt 1 -or [int]$addressParts[4] -gt 65535) {
        throw 'Invalid local IPv4 address or port.'
    }
}

$repo = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
if (-not $SdkRoot) { $SdkRoot = Join-Path $repo '.demo\android-sdk' }
$buildTools = Join-Path $SdkRoot 'android-14'
$platform = Join-Path $SdkRoot 'android-34-ext12\android.jar'
if (-not (Test-Path $platform)) { $platform = Join-Path $SdkRoot 'platforms\android-34\android.jar' }
if (-not (Test-Path (Join-Path $buildTools 'aapt2.exe'))) { $buildTools = Join-Path $SdkRoot 'build-tools\34.0.0' }

$work = Join-Path $repo '.demo\android-build'
$release = Join-Path $repo '.demo\mobile-release'
$drawable = Join-Path $work 'res\drawable'
$classes = Join-Path $work 'classes'
$dex = Join-Path $work 'dex'
New-Item -ItemType Directory -Force -Path $release,$drawable,$classes,$dex | Out-Null

function Invoke-AndroidTool {
    param([string]$Tool, [string[]]$ToolArgs)
    & $Tool @ToolArgs
    if ($LASTEXITCODE -ne 0) { throw "Android build failed in $Tool (exit $LASTEXITCODE)." }
}

$defaults = Join-Path $work 'ServerDefaults.java'
[IO.File]::WriteAllText($defaults, ('package vn.ohriise.mobiledemo; final class ServerDefaults { static final String ADDRESS = "' + $ServerAddress + '"; }'))
Copy-Item -LiteralPath (Join-Path $repo 'app\icon.png') -Destination (Join-Path $drawable 'launcher.png') -Force
$resources = Join-Path $work 'resources.zip'
$unsigned = Join-Path $work 'unsigned.apk'
$aligned = Join-Path $work 'aligned.apk'
$code = Join-Path $work 'code.jar'
$signed = Join-Path $work 'signed.apk'
$keystore = Join-Path $work 'local-demo.keystore'
$manifest = Join-Path $PSScriptRoot 'AndroidManifest.xml'
$activity = Join-Path $PSScriptRoot 'MainActivity.java'
$jdk = if ($env:JAVA_HOME) { Join-Path $env:JAVA_HOME 'bin' } else { Split-Path -Parent (Get-Command javac.exe).Source }
$javac = Join-Path $jdk 'javac.exe'
$jar = Join-Path $jdk 'jar.exe'
$keytool = Join-Path $jdk 'keytool.exe'

Invoke-AndroidTool $javac @('--release','8','-encoding','UTF-8','-classpath',$platform,'-d',$classes,$activity,$defaults)
Invoke-AndroidTool $jar @('--create','--file',$code,'-C',$classes,'.')
Invoke-AndroidTool (Join-Path $buildTools 'd8.bat') @('--lib',$platform,'--min-api','26','--output',$dex,$code)
Invoke-AndroidTool (Join-Path $buildTools 'aapt2.exe') @('compile','--dir',(Join-Path $work 'res'),'-o',$resources)
Invoke-AndroidTool (Join-Path $buildTools 'aapt2.exe') @('link','-o',$unsigned,'-I',$platform,'--manifest',$manifest,$resources)
Invoke-AndroidTool $jar @('--update','--file',$unsigned,'-C',$dex,'classes.dex')
Invoke-AndroidTool (Join-Path $buildTools 'zipalign.exe') @('-f','4',$unsigned,$aligned)
if (-not (Test-Path $keystore)) {
    Invoke-AndroidTool $keytool @('-genkeypair','-keystore',$keystore,'-storepass','android','-keypass','android','-alias','ohriise-demo','-keyalg','RSA','-keysize','2048','-validity','3650','-dname','CN=oHRiise Android Demo')
}
Invoke-AndroidTool (Join-Path $buildTools 'apksigner.bat') @('sign','--ks',$keystore,'--ks-pass','pass:android','--key-pass','pass:android','--out',$signed,$aligned)
Invoke-AndroidTool (Join-Path $buildTools 'apksigner.bat') @('verify','--verbose',$signed)
Copy-Item -LiteralPath $signed -Destination (Join-Path $release 'oHRiise-mobile-demo.apk') -Force
Get-Item (Join-Path $release 'oHRiise-mobile-demo.apk') | Select-Object FullName,Length
