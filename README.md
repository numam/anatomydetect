# Welcome to your Expo app 👋

This is an [Expo](https://expo.dev) project created with [`create-expo-app`](https://www.npmjs.com/package/create-expo-app).

## Get started

1. Install dependencies

   ```bash
   npm install
   ```

2. Start the app

   ```bash
   npx expo start
   ```

In the output, you'll find options to open the app in a

- [development build](https://docs.expo.dev/develop/development-builds/introduction/)
- [Android emulator](https://docs.expo.dev/workflow/android-studio-emulator/)
- [iOS simulator](https://docs.expo.dev/workflow/ios-simulator/)
- [Expo Go](https://expo.dev/go), a limited sandbox for trying out app development with Expo

You can start developing by editing the files inside the **src/app** directory. This project uses [file-based routing](https://docs.expo.dev/router/introduction).

## Get a fresh project

When you're ready, run:

```bash
npm run reset-project
```

This command will move the starter code to the **example** directory and create a blank **src/app** directory where you can start developing.

### Other setup steps

- To set up ESLint for linting, run `npx expo lint`, or follow our guide on ["Using ESLint and Prettier"](https://docs.expo.dev/guides/using-eslint/)
- If you'd like to set up unit testing, follow our guide on ["Unit Testing with Jest"](https://docs.expo.dev/develop/unit-testing/)
- Learn more about the TypeScript setup in this template in our guide on ["Using TypeScript"](https://docs.expo.dev/guides/typescript/)

## Learn more

To learn more about developing your project with Expo, look at the following resources:

- [Expo documentation](https://docs.expo.dev/): Learn fundamentals, or go into advanced topics with our [guides](https://docs.expo.dev/guides).
- [Learn Expo tutorial](https://docs.expo.dev/tutorial/introduction/): Follow a step-by-step tutorial where you'll create a project that runs on Android, iOS, and the web.

## Join the community

Join our community of developers creating universal apps.

- [Expo on GitHub](https://github.com/expo/expo): View our open source platform and contribute.
- [Discord community](https://chat.expo.dev): Chat with Expo users and ask questions.

## Backend deteksi

Backend Python berada di `backend/`, di luar `src/app/` agar tidak dianggap sebagai rute Expo Router. Backend menggunakan satu model terbaru **YOLO26m-960 (OBB)** di `backend/models/best.pt` yang dimuat secara lazy pada request pertama, lalu dipakai ulang sampai proses server berhenti.

### Menjalankan backend

Di Windows PowerShell:

```powershell
cd backend
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
python -m uvicorn main:app --host 0.0.0.0 --port 8000 --workers 1
```

Server menyediakan `GET /api/health`, `POST /api/detect` (atau `POST /api/detect/yolo26m`), dan `POST /api/render` (atau `POST /api/render/yolo26m`) dengan gambar multipart pada field `file`. Hasil mencakup koordinat bounding box & polygon OBB dalam piksel gambar asli. Model dimuat satu kali per worker; gunakan satu worker agar model tidak digandakan di RAM/VRAM.

### Develop langsung ke HP Android via kabel USB (tanpa Expo Go)

Proyek ini memakai `expo-dev-client` sehingga dapat di-build & dijalankan langsung di HP Android lewat kabel data USB (dengan `adb reverse` untuk Metro port `8081` dan backend port `8000` di `http://127.0.0.1:8000`, tanpa ngrok/Expo Go):

1. Pastikan di HP Android (khusus Xiaomi/HyperOS) sudah aktif di **Developer options**:
   - **USB debugging**
   - **Install via USB**
   - **USB debugging (Security settings)** (jika tersedia)
2. Jalankan backend Python di terminal 1 (`uvicorn main:app --host 0.0.0.0 --port 8000 --workers 1`).
3. Cek koneksi USB: `npm run android:usb:check`
4. Pertama kali (build & install Development Build APK ke HP via USB): `npm run android:usb:build`
5. Sesi develop harian (APK sudah terpasang di HP): `npm run android:usb`

Request inferensi diantrekan dengan batas satu inferensi aktif secara default untuk menjaga penggunaan memori. Atur `MAX_CONCURRENT_INFERENCES` hanya jika RAM/VRAM server cukup. Konfigurasi model, perangkat, batas ukuran gambar, dan CORS dapat diubah lewat `YOLO_MODEL_PATH`, `YOLO_IMGSZ`, `YOLO_CONF`, `YOLO_DEVICE`, `MAX_IMAGE_BYTES`, `MAX_IMAGE_PIXELS`, dan `CORS_ORIGINS`.

Jalankan backend pada server yang dipercaya. Batasi `CORS_ORIGINS` untuk deployment web, dan jangan mengekspos server development langsung ke internet.
