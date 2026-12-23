@echo off
REM ============================================================
REM  start-with-ngrok.bat
REM  Jalankan: scripts\start-with-ngrok.bat
REM
REM  Yang dilakukan script ini:
REM  1. Pastikan backend Python sudah jalan di port 8000
REM  2. Buka ngrok tunnel ke port 8000
REM  3. Ambil URL ngrok secara otomatis via API ngrok lokal
REM  4. Tulis EXPO_PUBLIC_API_URL ke .env
REM  5. Jalankan Expo dengan --clear supaya URL terbaca
REM ============================================================

setlocal enabledelayedexpansion

echo.
echo [1/4] Mengecek apakah backend sudah jalan di port 8000...
netstat -ano | findstr ":8000" | findstr "LISTENING" >nul 2>&1
if errorlevel 1 (
    echo.
    echo  BACKEND BELUM JALAN!
    echo  Buka terminal lain lalu jalankan:
    echo.
    echo    cd /d D:\PAPER\AnatomyDetect\backend
    echo    .venv\Scripts\activate
    echo    python -m uvicorn main:app --host 0.0.0.0 --port 8000 --workers 1
    echo.
    echo  Setelah backend jalan, jalankan script ini lagi.
    pause
    exit /b 1
)
echo  Backend OK di port 8000.

echo.
echo [2/4] Memulai ngrok tunnel ke port 8000...
REM Jalankan ngrok di background (window baru)
start "ngrok tunnel" ngrok http 8000 --log=stdout

echo  Menunggu ngrok siap (5 detik)...
timeout /t 5 /nobreak >nul

echo.
echo [3/4] Mengambil URL ngrok dari API lokal...
REM ngrok menyediakan API di localhost:4040
curl -s http://localhost:4040/api/tunnels > "%TEMP%\ngrok_tunnels.json" 2>nul
if errorlevel 1 (
    echo  Gagal ambil URL dari ngrok API. Pastikan ngrok terinstall dan authtoken sudah diset.
    echo  Install: winget install ngrok.ngrok
    echo  Authtoken: ngrok config add-authtoken ^<TOKEN^>
    pause
    exit /b 1
)

REM Parse URL https dari JSON ngrok (cari "public_url":"https://...)
for /f "tokens=*" %%a in ('powershell -NoProfile -Command "(Get-Content '%TEMP%\ngrok_tunnels.json' | ConvertFrom-Json).tunnels | Where-Object { $_.proto -eq 'https' } | Select-Object -First 1 -ExpandProperty public_url"') do (
    set "NGROK_URL=%%a"
)

if "!NGROK_URL!"=="" (
    echo  Tidak dapat menemukan URL https dari ngrok.
    echo  Cek window ngrok untuk URL-nya, lalu set manual di .env:
    echo    EXPO_PUBLIC_API_URL=https://xxxx.ngrok-free.app
    pause
    exit /b 1
)

echo  URL ngrok: !NGROK_URL!

echo.
echo [4/4] Menulis EXPO_PUBLIC_API_URL ke .env dan menjalankan Expo...
echo EXPO_PUBLIC_API_URL=!NGROK_URL!> "%~dp0..\\.env"
echo  .env diperbarui: EXPO_PUBLIC_API_URL=!NGROK_URL!

echo.
echo ============================================================
echo  Scan QR dari Expo Go di HP Anda.
echo  Backend: !NGROK_URL!/api/health
echo ============================================================
echo.

cd /d "%~dp0.."
npx expo start --clear

endlocal
