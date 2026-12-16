# Compilación y publicación de Android Release

La configuración de Capacitor mantiene `server.url` en `https://tu-soria.vercel.app`. Este flujo no genera una aplicación offline local: empaqueta el contenedor Android y carga el cliente web desde Vercel.

## Firma estable en CI

El flujo manual `.github/workflows/build-apk.yml` crea una Release firmada. En GitHub → **Settings → Secrets and variables → Actions**, configura estos secretos de repositorio:

| Secreto | Contenido |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | Keystore de Release codificado en Base64 |
| `ANDROID_KEY_ALIAS` | Alias de la clave dentro del keystore |
| `ANDROID_KEYSTORE_PASSWORD` | Contraseña del keystore |
| `ANDROID_KEY_PASSWORD` | Contraseña de la clave |

El flujo escribe el keystore temporalmente en `$RUNNER_TEMP` con permisos restringidos; no lo imprime ni lo guarda en el checkout. Gradle rechaza `assembleRelease` si no hay parámetros de firma. Nunca subas el keystore o sus contraseñas a Git ni los compartas en una conversación.

## Instalación como actualización

Una APK Android solo actualiza una instalación existente si coinciden el identificador de aplicación y el certificado de firma y si el nuevo `versionCode` es mayor. La build configurada aquí usa `es.tusoria.app` y `versionCode 2`.

La release actualmente publicada se inspeccionó por sus metadatos: su único artefacto se llama `app-debug.apk` (publicado el 20 de agosto de 2026). No se pudo descargar desde este entorno ni inspeccionar su certificado. Como una build Debug no garantiza una clave estable, el workflow descarga la APK anterior en GitHub Actions y compara certificado SHA-256, application ID y `versionCode`; si la comprobación falla, **bloquea la publicación** en lugar de reemplazarla con una APK que no actualice instalaciones.

Si el certificado de la APK anterior no puede recuperarse o no coincide con el keystore disponible, no es posible prometer una actualización sobre esa instalación. Hará falta una decisión explícita de migración (por ejemplo, retirar la APK Debug anterior e instalar una Release con clave estable) antes de publicar. No cambies el keystore de Release después de adoptarlo.

El flujo sube un artefacto `TUSoria.apk` en ejecuciones manuales. Solo modifica la release `latest-apk` si se ejecuta desde `main`; después de subir la Release, retira el asset histórico `app-debug.apk`.

## Límite de verificación

La compilación, firma, actualización y lanzamiento en un Android físico no se han ejecutado en esta auditoría. El acceso de GitHub disponible en el sandbox no permite listar secretos de Actions, por lo que no se ha confirmado si los cuatro secretos existen; no se leyeron ni se solicitaron sus valores. La verificación automática del workflow debe pasar antes de publicar y una instalación real sigue siendo necesaria para probar el comportamiento de la app.
