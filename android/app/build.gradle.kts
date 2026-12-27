plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "fr.martylab.matchday"
    compileSdk = 36

    defaultConfig {
        applicationId = "fr.martylab.matchday"
        minSdk = 26
        targetSdk = 36
        versionCode = 2
        versionName = "0.2"
        // Nom écrit par Android en tête des notifications. L'icône garde « Matchday » (label de l'activité).
        // Masqué par défaut ; gradlew assembleDebug -PavecNom=true le remet.
        val avecNom = providers.gradleProperty("avecNom").orNull == "true"
        resValue("string", "system_name", if (avecNom) "Matchday" else "")
        buildConfigField("String", "SITE_URL", "\"${property("siteUrl")}\"")
    }

    buildFeatures { buildConfig = true }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

// Fichier fourni par Firebase. Sans lui l'app se compile, mais ne reçoit pas de notifications.
if (file("google-services.json").exists()) apply(plugin = "com.google.gms.google-services")

kotlin { jvmToolchain(17) }

dependencies {
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("com.google.firebase:firebase-messaging:24.1.2")
    constraints {
        implementation("androidx.fragment:fragment:1.8.5") {
            because("Firebase apporte une version trop ancienne pour la demande d'autorisation")
        }
    }
    implementation("androidx.webkit:webkit:1.12.1")
    testImplementation("org.json:json:20240303")
    testImplementation("junit:junit:4.13.2")
}
