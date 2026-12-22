plugins {
    id("com.android.application")
}

android {
    namespace = "vn.lophoc.tructuyen"
    compileSdk = 34

    defaultConfig {
        applicationId = "vn.lophoc.tructuyen"
        minSdk = 24
        targetSdk = 34
        versionCode = 2
        versionName = "1.1.0"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            // Ký bằng keystore debug mặc định để APK cài thử được ngay.
            // Phát hành chính thức: thay bằng keystore riêng (xem android/README.md).
            signingConfig = signingConfigs.getByName("debug")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.webkit:webkit:1.11.0")
}

// App viết bằng Java nhưng appcompat kéo theo kotlin-stdlib 1.8 trong khi một số thư viện
// AndroidX vẫn đòi kotlin-stdlib-jdk8 bản cũ → trùng lớp. Gộp hai bản về một.
configurations.configureEach {
    resolutionStrategy {
        force("org.jetbrains.kotlin:kotlin-stdlib:1.8.22")
        exclude(group = "org.jetbrains.kotlin", module = "kotlin-stdlib-jdk8")
        exclude(group = "org.jetbrains.kotlin", module = "kotlin-stdlib-jdk7")
        exclude(group = "org.jetbrains.kotlin", module = "kotlin-stdlib-common")
    }
}