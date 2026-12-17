# R8 rules for release. Room, WorkManager, OkHttp, Media3, Coil, CameraX and coroutines ship their own
# consumer rules; what's here is what R8 can't see.
-keepattributes SourceFile,LineNumberTable,*Annotation*,Signature,InnerClasses,EnclosingMethod
-renamesourcefileattribute SourceFile

# WorkManager instantiates workers by class name stored in its database across updates.
-keep class * extends androidx.work.ListenableWorker {
    public <init>(android.content.Context, androidx.work.WorkerParameters);
}

# kotlinx.serialization: keep generated serializers of the API models.
-keepclassmembers class dev.nullsect0r.obelisk.core.** {
    *** Companion;
    kotlinx.serialization.KSerializer serializer(...);
}
-keep,includedescriptorclasses class dev.nullsect0r.obelisk.core.**$$serializer { *; }

-dontwarn com.google.zxing.**
-dontwarn org.conscrypt.**
-dontwarn org.bouncycastle.**
-dontwarn org.openjsse.**

# The watch's own @Serializable stores (downloads, recents, now playing).
-keepclassmembers class dev.nullsect0r.obelisk.wear.** {
    *** Companion;
    kotlinx.serialization.KSerializer serializer(...);
}
-keep,includedescriptorclasses class dev.nullsect0r.obelisk.wear.**$$serializer { *; }
