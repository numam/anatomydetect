param(
    [switch]$Build,
    [switch]$Check,
    [switch]$Clear
)

$ErrorActionPreference = "Stop"
$ProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path

# 1. Auto-detect Android SDK & Java (Android Studio JBR)
$SdkCandidates = @(
    @(
        $env:ANDROID_HOME,
        $env:ANDROID_SDK_ROOT,
        (Join-Path $env:LOCALAPPDATA "Android\Sdk"),
        "C:\Android\Sdk"
    ) | Where-Object { $_ -and (Test-Path $_) }
)

if ($SdkCandidates.Count -eq 0) {
    Write-Host "[ERROR] Android SDK tidak ditemukan. Install Android Studio / Android SDK terlebih dahulu." -ForegroundColor Red
    exit 1
}

$env:ANDROID_HOME = $SdkCandidates[0]
$env:ANDROID_SDK_ROOT = $SdkCandidates[0]
$env:ADB_MDNS = "0"

$JbrCandidates = @(
    @(
        $env:JAVA_HOME,
        "C:\Program Files\Android\Android Studio\jbr",
        "C:\Program Files\Java\jdk-17",
        "C:\Program Files\Eclipse Adoptium\jdk-17*"
    ) | ForEach-Object {
        if ($_ -and $_.Contains("*")) { (Get-Item $_ -ErrorAction SilentlyContinue | Select-Object -First 1).FullName }
        elseif ($_ -and (Test-Path $_)) { $_ }
    } | Where-Object { $_ }
)

if ($JbrCandidates.Count -gt 0) {
    $env:JAVA_HOME = $JbrCandidates[0]
}

$ExtraPaths = @(
    (Join-Path $env:ANDROID_HOME "platform-tools"),
    (Join-Path $env:ANDROID_HOME "emulator"),
    (Join-Path $env:ANDROID_HOME "cmdline-tools\latest\bin")
)
if ($env:JAVA_HOME) {
    $ExtraPaths = @((Join-Path $env:JAVA_HOME "bin")) + $ExtraPaths
}
$env:PATH = (($ExtraPaths | Where-Object { Test-Path $_ }) -join ";") + ";" + $env:PATH

Write-Host ""
Write-Host "=== AnatomyDetect USB Dev Mode (Direct Wire, tanpa Expo Go) ===" -ForegroundColor Green
Write-Host "ANDROID_HOME : $env:ANDROID_HOME"
Write-Host "JAVA_HOME    : $env:JAVA_HOME"
Write-Host ""

# 2. Cek perangkat USB via ADB
$Adb = Join-Path $env:ANDROID_HOME "platform-tools\adb.exe"
if (-not (Test-Path $Adb)) {
    Write-Host "[ERROR] adb.exe tidak ditemukan di $Adb" -ForegroundColor Red
    exit 1
}

Write-Host "[1/4] Mengecek perangkat Android via USB (adb devices)..." -ForegroundColor Cyan
$DevicesRaw = & $Adb devices
$DevicesRaw | ForEach-Object { Write-Host "  $_" }

$Authorized = $DevicesRaw | Where-Object { $_ -match "\tdevice$" }
$Unauthorized = $DevicesRaw | Where-Object { $_ -match "\tunauthorized$" }

if ($Unauthorized) {
    Write-Host ""
    Write-Host "[PERLU IZIN DI HP] Perangkat terdeteksi tetapi 'unauthorized'." -ForegroundColor Yellow
    Write-Host "  Buka layar Xiaomi 15T Anda -> centang 'Always allow from this computer' -> klik Allow/Izinkan."
    exit 1
}

if (-not $Authorized) {
    Write-Host ""
    Write-Host "[TIDAK ADA HP TERHUBUNG] Colokkan Xiaomi 15T dengan kabel data USB, lalu pastikan:" -ForegroundColor Yellow
    Write-Host "  1. Settings -> About phone -> tap OS version 7x (Developer options aktif)"
    Write-Host "  2. Settings -> Additional settings -> Developer options:"
    Write-Host "     - Aktifkan 'USB debugging'"
    Write-Host "     - Aktifkan 'Install via USB' (wajib di Xiaomi/HyperOS)"
    Write-Host "     - Aktifkan 'USB debugging (Security settings)' (jika ada)"
    Write-Host "  3. Mode USB di notifikasi HP: File Transfer (MTP)"
    exit 1
}

# 3. Port forwarding via kabel USB (Metro 8081 & Backend FastAPI 8000)
Write-Host ""
Write-Host "[2/4] Mengaktifkan USB port forwarding (adb reverse)..." -ForegroundColor Cyan
& $Adb reverse tcp:8081 tcp:8081
& $Adb reverse tcp:8000 tcp:8000
Write-Host "  OK: tcp:8081 (Metro) & tcp:8000 (FastAPI YOLO26m) terhubung lewat USB." -ForegroundColor Green

# 4. Cek apakah backend Python berjalan di port 8000
Write-Host ""
Write-Host "[3/4] Mengecek backend Python (port 8000)..." -ForegroundColor Cyan
$BackendListening = netstat -ano | Select-String ":8000\s+.*LISTENING"
if ($BackendListening) {
    Write-Host "  Backend OK aktif di port 8000 (http://127.0.0.1:8000)." -ForegroundColor Green
} else {
    Write-Host "  [INFO] Backend belum jalan di port 8000. Jalankan di terminal terpisah:" -ForegroundColor Yellow
    Write-Host "    cd /d $ProjectRoot\backend"
    Write-Host "    .venv\Scripts\activate"
    Write-Host "    python -m uvicorn main:app --host 0.0.0.0 --port 8000 --workers 1"
}

if ($Check) {
    Write-Host ""
    Write-Host "[CHECK SELESAI] Siap untuk build/dev via kabel USB." -ForegroundColor Green
    exit 0
}

Set-Location $ProjectRoot

Write-Host ""
if ($Build) {
    Write-Host "[4/4] Mem-build & install Development Build langsung ke HP via kabel USB..." -ForegroundColor Cyan
    Write-Host "  (Build pertama butuh beberapa menit untuk mengunduh/kompilasi Gradle)" -ForegroundColor DarkGray
    $env:JAVA_TOOL_OPTIONS = "-Xmx384m"
    & npx.cmd expo run:android --device
} else {
    Write-Host "[4/4] Menjalankan Metro dev server (USB localhost mode, tanpa Expo Go)..." -ForegroundColor Cyan
    $ArgsList = @("expo", "start", "--dev-client", "--localhost", "--android")
    if ($Clear) { $ArgsList += "--clear" }
    & npx.cmd @ArgsList
}
