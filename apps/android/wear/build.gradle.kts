import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
    id("org.jetbrains.kotlin.plugin.serialization")
}

// Same version as the phone (gradle.properties, or OBELISK_VERSION / OBELISK_VERSION_CODE from CI).
// The watch build's versionCode is WEAR_OFFSET + the phone's: both live in one Play listing, so the
// codes must differ, and both still grow with every release (phone 200 → watch 100000200).
val wearOffset = 100_000_000
val appVersion = System.getenv("OBELISK_VERSION")?.takeIf { it.isNotEmpty() } ?: providers.gradleProperty("obelisk.version").get()
val phoneVersionCode = (System.getenv("OBELISK_VERSION_CODE")?.takeIf { it.isNotEmpty() } ?: providers.gradleProperty("obelisk.versionCode").get()).toInt()

// The same upload key as the phone (the Data Layer hand-over only works between apps signed alike):
// the environment (CI) or apps/android/keystore.properties (local, git-ignored).
val keyProps = Properties().apply {
    rootProject.file("keystore.properties").takeIf { it.exists() }?.inputStream()?.use { load(it) }
}
fun signing(env: String, prop: String): String? = System.getenv(env)?.takeIf { it.isNotEmpty() } ?: keyProps.getProperty(prop)
val keystore = signing("ANDROID_KEYSTORE_FILE", "storeFile")

android {
    namespace = "dev.nullsect0r.obelisk.wear"
    compileSdk = 36

    defaultConfig {
        // The phone app's id: one Play listing, and the Data Layer only joins apps with the same id and key.
        applicationId = "dev.nullsect0r.obelisk"
        minSdk = 30
        targetSdk = 36
        versionCode = wearOffset + phoneVersionCode
        versionName = appVersion
        buildConfigField("String", "DEFAULT_SERVER", "\"https://obelisk.nullsect0r.dev\"")
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    testOptions {
        unitTests.isIncludeAndroidResources = true
        unitTests.isReturnDefaultValues = true
    }

    signingConfigs {
        if (keystore != null) {
            create("release") {
                storeFile = rootProject.file(keystore)
                storePassword = signing("ANDROID_KEYSTORE_PASSWORD", "storePassword")
                keyAlias = signing("ANDROID_KEY_ALIAS", "keyAlias")
                keyPassword = signing("ANDROID_KEY_PASSWORD", "keyPassword")
            }
        }
    }

    buildTypes {
        getByName("release") {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfig = if (keystore != null) signingConfigs.getByName("release") else signingConfigs.getByName("debug")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    packaging {
        resources.excludes += setOf("META-INF/{AL2.0,LGPL2.1}", "META-INF/versions/9/previous-compilation-data.bin")
    }
}

kotlin {
    compilerOptions { jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17) }
}

dependencies {
    // The /api/v1 client, models, pairing, offline plan and position sync: shared with the phone.
    implementation(project(":core"))
    val bom = platform("androidx.compose:compose-bom:2025.12.00")
    implementation(bom)
    implementation("androidx.compose.ui:ui")
    implementation("androidx.activity:activity-compose:1.12.4")
    implementation("androidx.core:core-ktx:1.17.0")
    val wearCompose = "1.5.6"
    implementation("androidx.wear.compose:compose-material3:$wearCompose")
    implementation("androidx.wear.compose:compose-foundation:$wearCompose")
    implementation("androidx.wear.compose:compose-navigation:$wearCompose")
    implementation("androidx.wear:wear:1.3.0")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.9.4")
    implementation("androidx.lifecycle:lifecycle-service:2.9.4")
    // Settings → Set up watch on the phone sends the instance and a token over the Wearable Data Layer.
    implementation("com.google.android.gms:play-services-wearable:20.0.1")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-play-services:1.10.2")
    // Playback: ExoPlayer (progressive + HLS) in a MediaSessionService; OkHttp carries the device token.
    val media3 = "1.8.0"
    implementation("androidx.media3:media3-exoplayer:$media3")
    implementation("androidx.media3:media3-exoplayer-hls:$media3")
    implementation("androidx.media3:media3-datasource-okhttp:$media3")
    implementation("androidx.media3:media3-session:$media3")
    // The playing chip on the watch face (ongoing activity) for the media notification.
    implementation("androidx.wear:wear-ongoing:1.1.0")
    // Offline downloads.
    implementation("androidx.work:work-runtime-ktx:2.10.5")
    // The tile and the complication.
    implementation("androidx.wear.tiles:tiles:1.5.0")
    implementation("androidx.wear.protolayout:protolayout:1.3.0")
    implementation("androidx.wear.protolayout:protolayout-expression:1.3.0")
    implementation("androidx.wear.watchface:watchface-complications-data-source-ktx:1.3.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.10.2")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-guava:1.10.2")
    // Artwork (/api/v1/library/images, bearer via the shared OkHttp client).
    implementation("io.coil-kt.coil3:coil-compose:3.3.0")
    implementation("io.coil-kt.coil3:coil-network-okhttp:3.3.0")

    constraints {
        implementation("androidx.fragment:fragment:1.8.9")
    }

    testImplementation("junit:junit:4.13.2")
    testImplementation("org.jetbrains.kotlinx:kotlinx-coroutines-test:1.10.2")
}
