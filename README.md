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

Backend Python berada di `backend/`, di luar `src/app/` agar tidak dianggap sebagai rute Expo Router. File model `backend/models/yolo8_best.pt` dan `backend/models/yolo26_best.pt` dimuat secara lazy: masing-masing baru dimuat pada request pertama yang memilih model tersebut, lalu dipakai ulang sampai proses server berhenti.

YOLOv8 dan YOLO26 adalah generasi arsitektur model, bukan versi Python yang harus dipasang bersamaan. Backend memakai satu versi Ultralytics yang mendukung keduanya. Checkpoint standar Ultralytics biasanya dapat dipakai bersama, tetapi checkpoint dari fork atau komponen kustom mungkin memerlukan lingkungan terpisah; kompatibilitas checkpoint perlu dikonfirmasi lewat inference nyata.

### Menjalankan backend

Di Windows PowerShell:

```powershell
cd backend
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
python -m uvicorn main:app --host 0.0.0.0 --port 8000 --workers 1
```

Server menyediakan `GET /api/health` dan `POST /api/detect/yolo8` atau `POST /api/detect/yolo26` dengan gambar multipart pada field `file`. Hasil mencakup koordinat bounding box dalam piksel gambar asli. Model dimuat satu kali per worker; gunakan satu worker agar model tidak digandakan di RAM/VRAM.

Untuk Expo Go dalam mode LAN, aplikasi otomatis memakai host Expo yang sedang aktif untuk mengakses backend di port 8000. Dengan demikian, alamat backend mengikuti IP komputer saat berganti jaringan Wi-Fi; pastikan ponsel dan komputer berada di jaringan yang sama dan firewall mengizinkan koneksi masuk pada port 8000. `EXPO_PUBLIC_API_URL` di `.env` bersifat opsional dan dapat digunakan untuk override, misalnya `http://10.0.2.2:8000` untuk emulator Android atau `http://localhost:8000` untuk simulator iOS. Muat ulang Expo setelah mengubah override.

Request inferensi diantrekan dengan batas satu inferensi aktif secara default untuk menjaga penggunaan memori. Atur `MAX_CONCURRENT_INFERENCES` hanya jika RAM/VRAM server cukup. Konfigurasi model, perangkat, batas ukuran gambar, dan CORS dapat diubah lewat `YOLO8_MODEL_PATH`, `YOLO26_MODEL_PATH`, `YOLO_DEVICE`, `MAX_IMAGE_BYTES`, `MAX_IMAGE_PIXELS`, dan `CORS_ORIGINS`.

Jalankan backend pada server yang dipercaya. Batasi `CORS_ORIGINS` untuk deployment web, dan jangan mengekspos server development langsung ke internet.
