# Build Chatly APK without Android Studio or Gradle (aapt2 + javac + d8 + apksigner).
# Usage: .\build.ps1 -JdkDir "C:\path\to\jdk17"
param(
  [string]$JdkDir = $env:JAVA_HOME,
  [string]$AndroidSdk = "$env:LOCALAPPDATA\Android\Sdk",
  [string]$StartUrl = "https://chatly-xlun.onrender.com/app",
  [string]$KeyPassword = "chatly2026"
)
$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root

if (-not $JdkDir -or -not (Test-Path (Join-Path $JdkDir 'bin\javac.exe'))) {
  throw "JDK not found. Pass -JdkDir or set JAVA_HOME (e.g. Temurin JDK 17)."
}
if (-not (Test-Path $AndroidSdk)) { throw "Android SDK not found: $AndroidSdk" }
$env:JAVA_HOME = $JdkDir
$env:Path = (Join-Path $JdkDir 'bin') + ';' + $env:Path

$buildTools = Get-ChildItem (Join-Path $AndroidSdk 'build-tools') -Directory |
  Where-Object { (Test-Path (Join-Path $_.FullName 'aapt2.exe')) -and (Test-Path (Join-Path $_.FullName 'apksigner.bat')) } |
  Sort-Object { [version]($_.Name -replace '[^0-9.].*$', '') } -Descending | Select-Object -First 1
if (-not $buildTools) { throw "No build-tools found in Android SDK" }
$bt = $buildTools.FullName
$aapt2 = Join-Path $bt 'aapt2.exe'
$zipalign = Join-Path $bt 'zipalign.exe'
$apksigner = Join-Path $bt 'apksigner.bat'
$d8 = Join-Path $bt 'd8.bat'

$androidJar = Get-ChildItem (Join-Path $AndroidSdk 'platforms') -Directory |
  ForEach-Object { Join-Path $_.FullName 'android.jar' } | Where-Object { Test-Path $_ } |
  Sort-Object -Descending | Select-Object -First 1
if (-not $androidJar) { throw "No android.jar found in Android SDK" }

Write-Host "JDK: $JdkDir"
Write-Host "Build tools: $($buildTools.Name)"
Write-Host "Platform: $androidJar"

$build = Join-Path $root 'build'
if (Test-Path $build) { Remove-Item $build -Recurse -Force }
foreach ($d in 'gen', 'classes', 'dex', 'src\com\chatly\app') {
  New-Item -ItemType Directory -Force -Path (Join-Path $build $d) | Out-Null
}

# 1) Compile and link resources
& $aapt2 compile --dir (Join-Path $root 'res') -o (Join-Path $build 'res.zip')
if ($LASTEXITCODE -ne 0) { throw 'aapt2 compile failed' }
& $aapt2 link -o (Join-Path $build 'base.apk') -I $androidJar --manifest (Join-Path $root 'AndroidManifest.xml') -R (Join-Path $build 'res.zip') --java (Join-Path $build 'gen') --auto-add-overlay
if ($LASTEXITCODE -ne 0) { throw 'aapt2 link failed' }

# 2) Patch the start URL and compile Java (every class in java\com\chatly\app)
$sources = @()
Get-ChildItem (Join-Path $root 'java\com\chatly\app') -Filter '*.java' | ForEach-Object {
  $src = Get-Content -Raw -Encoding UTF8 $_.FullName
  $src = $src -replace 'START_URL = "[^"]*"', "START_URL = `"$StartUrl`""
  $outFile = Join-Path $build "src\com\chatly\app\$($_.Name)"
  [System.IO.File]::WriteAllText($outFile, $src, (New-Object System.Text.UTF8Encoding($false)))
  $sources += $outFile
}
$sources += (Join-Path $build 'gen\com\chatly\app\R.java')
& javac -encoding UTF-8 -source 8 -target 8 -Xlint:-options -classpath $androidJar -d (Join-Path $build 'classes') @sources
if ($LASTEXITCODE -ne 0) { throw 'javac failed' }
& jar cf (Join-Path $build 'classes.jar') -C (Join-Path $build 'classes') .
if ($LASTEXITCODE -ne 0) { throw 'jar failed' }

# 3) Convert to dex
& $d8 --lib $androidJar --release --output (Join-Path $build 'dex') (Join-Path $build 'classes.jar')
if ($LASTEXITCODE -ne 0 -or -not (Test-Path (Join-Path $build 'dex\classes.dex'))) { throw 'd8 failed' }

# 4) Add classes.dex to the APK and align it
$py = "import zipfile,sys; z=zipfile.ZipFile(sys.argv[1],'a',zipfile.ZIP_DEFLATED); z.write(sys.argv[2],'classes.dex'); z.close()"
python -c $py (Join-Path $build 'base.apk') (Join-Path $build 'dex\classes.dex')
if ($LASTEXITCODE -ne 0) { throw 'adding classes.dex failed' }
& $zipalign -f 4 (Join-Path $build 'base.apk') (Join-Path $build 'aligned.apk')
if ($LASTEXITCODE -ne 0) { throw 'zipalign failed' }

# 5) Sign (a persistent key is created once and reused for updates)
$ks = Join-Path $root 'chatly-release.keystore'
if (-not (Test-Path $ks)) {
  & keytool -genkeypair -keystore $ks -alias chatly -keyalg RSA -keysize 2048 -validity 10000 -storepass $KeyPassword -keypass $KeyPassword -dname "CN=Chatly, OU=Chatly, O=Chatly, L=Algiers, C=DZ" 2>&1 | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'keytool failed' }
}
$outDir = Join-Path $root '..\apps\api\public\downloads'
New-Item -ItemType Directory -Force -Path $outDir | Out-Null
$out = Join-Path $outDir 'Chatly-Android.apk'
if (Test-Path $out) { Remove-Item $out -Force }
& $apksigner sign --ks $ks --ks-key-alias chatly --ks-pass "pass:$KeyPassword" --key-pass "pass:$KeyPassword" --out $out (Join-Path $build 'aligned.apk')
if ($LASTEXITCODE -ne 0) { throw 'apksigner failed' }
& $apksigner verify --print-certs $out
if ($LASTEXITCODE -ne 0) { throw 'APK signature invalid' }
Write-Host "Done: $out ($([Math]::Round((Get-Item $out).Length / 1KB, 1)) KB)"
