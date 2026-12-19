# Android app — Lớp Học Trực Tuyến

WebView wrapper bọc toàn bộ giao diện web `https://lophoctructuyen.com.vn/` thành ứng dụng
Android. Người dùng cài APK từ trang quản trị rồi dùng app như một ứng dụng độc lập.

## Build

Cần JDK 17 và Android SDK 34.

```bash
cd android
echo "sdk.dir=/duong/dan/android-sdk" > local.properties

# Debug
./gradlew :app:assembleDebug

# Release (ký bằng debug keystore mặc định)
./gradlew :app:assembleRelease
```

APK nằm tại `app/build/outputs/apk/release/app-release.apk`.

## Phát hành chính thức

Thay keystore debug bằng keystore riêng:

```bash
keytool -genkey -v -keystore release.keystore -alias lophoc -keyalg RSA -keysize 2048 -validity 10000
```

Sửa `app/build.gradle.kts`, trỏ `signingConfig` tới keystore vừa tạo.

## Tải APK từ web

Đặt file APK vào `frontend/public/` (vd. `lop-hoc-truc-tuyen.apk`) rồi build frontend.
Người dùng tải từ trang quản trị hoặc trực tiếp `/lop-hoc-truc-tuyen.apk`.