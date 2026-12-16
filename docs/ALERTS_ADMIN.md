# Administración de avisos de TUSoria

El panel está en `/admin` y se protege con una contraseña de administrador configurada solo en el servidor. El archivo maestro vive en un repositorio **privado** de GitHub; el servidor comprueba que siga siendo privado antes de leer o escribir. La API pública expone únicamente avisos publicados y vigentes, nunca borradores ni el SHA del archivo.

> **Hosting requerido:** TUSoria conserva Vercel para la web, las API serverless y el panel. Configura estas variables en el proyecto de Vercel que sirve `https://tu-soria.vercel.app`; GitHub Pages y el hosting estático no ejecutan estas API.

## 1. Preparar almacenamiento privado

1. Crea un repositorio privado de GitHub, por ejemplo `tusoria-alerts-private`, con una rama `main` inicializada (añade un README). El repositorio de datos puede estar en una cuenta u organización a la que tenga acceso el token.
2. No copies avisos internos ni borradores al repositorio público `TheSorian/TUSoria`. `src/data/serviceAlerts.json` contiene una lista inicial vacía; no es el archivo maestro.
3. Si el archivo maestro todavía no existe, el panel empieza con una lista vacía. Al guardar por primera vez, la API crea `src/data/serviceAlerts.json` en el repositorio privado y conserva las revisiones mediante SHA para evitar sobrescrituras concurrentes.

Los avisos marcados como **Publicado** son datos públicos. No incluyas información personal o confidencial en ellos. Los borradores sí quedan en el repositorio privado.

## 2. Configurar la contraseña de administración

Genera una contraseña aleatoria larga; por ejemplo, con OpenSSL:

```bash
openssl rand -base64 36
```

Guarda el resultado directamente como secreto de entorno `ADMIN_PASSWORD` en Vercel. Se exige un mínimo de 20 caracteres; usa la cadena aleatoria completa en vez de una contraseña reutilizada o fácil de adivinar. No la pongas en el frontend, en una variable `VITE_*`, en Git ni en mensajes o tickets.

Configura también:

- `ADMIN_APP_ORIGIN`: el origen canónico HTTPS, sin ruta; por ejemplo `https://tusoria.example`. El servidor lo compara con el encabezado `Origin` en el inicio de sesión y en las operaciones que modifican avisos.
- `ADMIN_SESSION_SECRET`: secreto aleatorio independiente de al menos 32 caracteres, usado para firmar las sesiones. Puedes generarlo con `openssl rand -base64 48`. Si cambias la contraseña, las sesiones anteriores quedan invalidadas; cambiar este secreto también las revoca.

Las sesiones duran como máximo ocho horas. La cookie es `Secure`, `HttpOnly` y `SameSite=Lax`. El acceso aplica un límite temporal de intentos fallidos por dirección IP en cada instancia; dado que Vercel es serverless, esa limitación local es una defensa adicional, no un contador global. La contraseña aleatoria larga es la protección principal; puedes añadir una regla de limitación en Vercel Firewall si tu plan lo permite.

## 3. Crear el token de almacenamiento de GitHub

Crea un **fine-grained personal access token** limitado al repositorio privado de datos, con permiso de repositorio **Contents: Read and write**. Mantén una fecha de expiración razonable y rota el token desde GitHub cuando venza. El token solo se usa en el servidor; nunca lo pongas en el frontend, en una variable `VITE_*` ni en el repositorio.

## 4. Variables de entorno en Vercel

Configúralas en **Project → Settings → Environment Variables**, al menos para **Production**, usando el dominio canónico HTTPS y redepliega después de añadirlas.

| Variable | Valor |
| --- | --- |
| `ADMIN_PASSWORD` | Contraseña aleatoria de al menos 20 caracteres |
| `ADMIN_APP_ORIGIN` | Origen HTTPS del panel, sin ruta; por ejemplo `https://TU-DOMINIO` |
| `ADMIN_SESSION_SECRET` | Secreto aleatorio independiente de al menos 32 caracteres |
| `ALERTS_GITHUB_TOKEN` | Fine-grained token del repositorio privado de datos |
| `ALERTS_GITHUB_REPOSITORY` | Repositorio privado, formato `propietario/repositorio` |
| `ALERTS_GITHUB_BRANCH` | Rama de datos; normalmente `main` |

No habilites estas credenciales en *Preview* salvo que quieras un entorno de prueba separado. No compartas valores de secretos ni los guardes en el repositorio.

## 5. Uso y publicación

- Abre `https://TU-DOMINIO/admin` e introduce la contraseña configurada.
- Crea o edita títulos, descripciones, severidad, líneas, visibilidad, fechas de inicio/caducidad y enlace de origen. Las fechas se introducen en la zona horaria local del navegador.
- **Borrador** no se incluye en la respuesta pública. **Publicado** solo se incluye desde su fecha de inicio hasta su caducidad; sin fecha de caducidad permanece vigente hasta que lo retires o lo edites.
- **Guardar cambios en GitHub** crea un commit en la rama privada configurada. El endpoint público se actualiza con una caché de hasta aproximadamente un minuto; no hace falta desplegar la SPA por cada aviso.
- Si otra persona editó el archivo desde que abriste el panel, el guardado se rechaza: recarga y vuelve a aplicar tus cambios.
- Cerrar sesión invalida la cookie del navegador. Cambiar `ADMIN_PASSWORD` en Vercel invalida las sesiones existentes; redepliega después de rotar el secreto.

La lista inicial está vacía para no volver a publicar incidencias antiguas sin verificar. Mientras el almacenamiento no esté configurado, el endpoint público devuelve esa lista vacía junto con un aviso de configuración pendiente.

## 6. Comprobaciones y resolución de problemas

- Si `/admin` indica que falta configuración, revisa `ADMIN_PASSWORD`, `ADMIN_APP_ORIGIN` y `ADMIN_SESSION_SECRET`, y redepliega Production.
- Si el acceso responde “La contraseña no es correcta”, comprueba que pegaste `ADMIN_PASSWORD` completo y sin espacios añadidos. No compartas la contraseña para depurarlo.
- Si aparece “Demasiados intentos”, espera a que termine el periodo temporal y vuelve a intentarlo.
- Si la API de GitHub devuelve 401/403, revisa que el token no haya caducado y tenga permiso **Contents: Read and write** sobre el repositorio privado correcto.
- Si el primer guardado falla, comprueba que el repositorio privado y la rama existan y que la cuenta del token tenga acceso de escritura.
- Si la rama tiene protección que obliga a abrir *pull requests*, el guardado directo se rechazará; configura una rama permitida o adapta el flujo para crear PR antes de activarlo.
- El origen configurado debe coincidir exactamente con el dominio HTTPS abierto en el navegador. La cookie de sesión requiere HTTPS.
