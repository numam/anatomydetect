@echo off
REM ============================================================
REM  dev-usb.bat
REM  Mode:
REM    scripts\dev-usb.bat          -> Jalankan dev server via kabel USB (setelah APK terinstall)
REM    scripts\dev-usb.bat -Build   -> Build + install Development Build APK langsung ke HP via USB
REM    scripts\dev-usb.bat -Check   -> Cek koneksi ADB, USB forwarding, dan backend port 8000
REM ============================================================
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0dev-usb.ps1" %*
