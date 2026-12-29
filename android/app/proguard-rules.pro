# SISMA ProGuard / R8 keep rules
# Safe to keep enabled when minifyEnabled is turned on for release builds.

-keep class org.hijratulfata.sisma.** { *; }
-keepclassmembers class org.hijratulfata.sisma.** {
    @com.getcapacitor.PluginMethod <methods>;
    @android.webkit.JavascriptInterface <methods>;
    public <init>(...);
}

-keep class com.getcapacitor.** { *; }
-keep @com.getcapacitor.annotation.CapacitorPlugin class * { *; }
-keepclassmembers class * extends com.getcapacitor.Plugin {
    @com.getcapacitor.PluginMethod <methods>;
}

-keep class androidx.biometric.** { *; }
-keep class com.google.firebase.messaging.** { *; }

-keepattributes SourceFile,LineNumberTable
-keepattributes *Annotation*
