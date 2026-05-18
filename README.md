# 🔑 Servidor de Licencias — WhatsApp Publisher Bot

Servidor propio para controlar quién puede usar el bot.
Se hostea gratis en Railway.

---

## Cómo funciona

1. El bot arranca → lee `license.key` → manda clave + MAC al servidor
2. El servidor valida la clave y la vincula a esa MAC
3. Si otra máquina intenta usar la misma clave → bloqueado
4. Vos podés revocar licencias en cualquier momento

---

## Deploy en Railway (gratis)

### 1. Crear cuenta
Entrá a https://railway.app y creá una cuenta gratuita.

### 2. Subir el código
```bash
# Instalar Railway CLI
npm install -g @railway/cli

# Login
railway login

# Inicializar proyecto en esta carpeta
railway init

# Deploy
railway up
```

### 3. Configurar variable de entorno
En el dashboard de Railway, en tu proyecto:
- Settings → Variables → Add Variable
- Nombre: `LICENSE_SECRET`
- Valor: una frase larga y secreta tuya (ej: `mi-frase-super-secreta-2026-xyz`)

### 4. Obtener la URL pública
En Railway → tu proyecto → Settings → Networking → Public URL
Algo como: `https://wa-publisher-licencias.up.railway.app`

---

## Configurar el bot

Antes de compilar el .exe, abrí `src/license.js` y editá estas dos líneas:

```javascript
const LICENSE_SERVER_URL = 'https://TU-PROYECTO.up.railway.app/verificar';
const LICENSE_SECRET = 'mi-frase-super-secreta-2026-xyz'; // mismo que en Railway
```

---

## Gestión de licencias (endpoints admin)

### Ver todas las licencias
```
GET https://tu-url.railway.app/admin/licencias?secret=TU_SECRET
```

### Crear nueva licencia para un cliente
```bash
curl -X POST https://tu-url.railway.app/admin/crear \
  -H "Content-Type: application/json" \
  -d '{"secret":"TU_SECRET","cliente":"Nombre del Cliente","notas":"Vendido el 15/05/2026"}'
```
Respuesta:
```json
{ "ok": true, "clave": "A3F2-91BC-44DE-78AA", "cliente": "Nombre del Cliente" }
```
Le enviás esa clave al cliente.

### Revocar una licencia (cliente no pagó, etc.)
```bash
curl -X POST https://tu-url.railway.app/admin/revocar \
  -H "Content-Type: application/json" \
  -d '{"secret":"TU_SECRET","clave":"A3F2-91BC-44DE-78AA"}'
```
La próxima vez que el cliente reinicie el bot, no va a arrancar.

### Resetear MAC (cliente cambió de PC)
```bash
curl -X POST https://tu-url.railway.app/admin/resetear-mac \
  -H "Content-Type: application/json" \
  -d '{"secret":"TU_SECRET","clave":"A3F2-91BC-44DE-78AA"}'
```
La licencia queda libre para activarse en otra máquina.

---

## Qué le das al cliente

1. El archivo `.exe` compilado
2. Un archivo `license.key` con su clave (ej: `A3F2-91BC-44DE-78AA`)
3. Instrucciones: poner el `license.key` en la misma carpeta que el `.exe`

---

## Estructura del licenses.json

```json
{
  "A3F2-91BC-44DE-78AA": {
    "cliente": "Juan Pérez",
    "activa": true,
    "mac": "a4:c3:f0:85:ac:1d",
    "notas": "Vendido 15/05/2026",
    "creadaEn": "2026-05-15T10:00:00.000Z",
    "activadaEn": "2026-05-15T14:32:00.000Z"
  }
}
```

- `activa: false` → revocada, el bot no arranca
- `mac: null` → todavía no activada en ninguna máquina
- `mac: "..."` → vinculada a esa máquina, ninguna otra puede usarla

---

## ⚠️ Importante

- **Nunca compartas tu SECRET** — con él cualquiera puede crear licencias
- Railway en plan gratuito puede tener cold starts (el primer request tarda ~5s) — es normal
- Si Railway cae, los bots de tus clientes no van a poder reiniciarse. Para producción seria conviene un plan pago o migrar a un VPS propio.
