/**
 * server.js
 * Servidor de licencias para WhatsApp Publisher Bot.
 * Hosteado en Railway (gratuito).
 *
 * Flujo:
 * 1. El bot arranca y manda su clave + MAC al endpoint /verificar
 * 2. Este servidor valida la clave y vincula la MAC a esa licencia
 * 3. Si la clave no existe, está inactiva, o la MAC no coincide → rechaza
 * 4. Vos podés revocar cualquier licencia cambiando "activa": false
 */

const express = require('express');
const fs      = require('fs');
const path    = require('path');
const crypto  = require('crypto');

const app  = express();
const PORT = process.env.PORT || 4000;

// Clave secreta para firmar respuestas (cambiala por una propia)
// El bot usa esta misma clave para verificar que la respuesta es tuya
const SECRET = process.env.LICENSE_SECRET || 'cambia-esto-por-algo-secreto-largo';

const LICENSES_PATH = path.resolve(__dirname, 'licenses.json');

app.use(express.json());

// ── Helpers ──────────────────────────────────────────────────────────

const leerLicencias = () => {
  const raw = fs.readFileSync(LICENSES_PATH, 'utf-8');
  return JSON.parse(raw);
};

const guardarLicencias = (data) => {
  fs.writeFileSync(LICENSES_PATH, JSON.stringify(data, null, 2), 'utf-8');
};

/**
 * Genera un HMAC-SHA256 de los datos con el SECRET.
 * El bot verifica esta firma para saber que la respuesta es auténtica.
 */
const firmar = (data) => {
  return crypto.createHmac('sha256', SECRET).update(JSON.stringify(data)).digest('hex');
};

const log = (msg) => {
  const ts = new Date().toISOString();
  console.log(`[${ts}] ${msg}`);
};

// ── Endpoint principal: verificar licencia ────────────────────────────

/**
 * POST /verificar
 * Body: { clave: "XXXX-XXXX-XXXX-XXXX", mac: "aa:bb:cc:dd:ee:ff" }
 * Response: { ok: true/false, mensaje: "...", firma: "..." }
 */
app.post('/verificar', (req, res) => {
  const { clave, mac } = req.body;

  if (!clave || !mac) {
    log(`[RECHAZADO] Solicitud incompleta`);
    return res.status(400).json({ ok: false, mensaje: 'Solicitud inválida.' });
  }

  let licencias;
  try {
    licencias = leerLicencias();
  } catch (e) {
    log(`[ERROR] No se pudo leer licenses.json: ${e.message}`);
    return res.status(500).json({ ok: false, mensaje: 'Error interno del servidor.' });
  }

  const licencia = licencias[clave];

  // Clave no existe
  if (!licencia) {
    log(`[RECHAZADO] Clave inválida: ${clave} | MAC: ${mac}`);
    return res.json({ ok: false, mensaje: 'Clave de licencia inválida.' });
  }

  // Licencia revocada
  if (!licencia.activa) {
    log(`[RECHAZADO] Licencia inactiva: ${clave} | Cliente: ${licencia.cliente}`);
    return res.json({ ok: false, mensaje: 'Licencia desactivada. Contactá al soporte.' });
  }

  // Primera vez que activa: vincular MAC a esta licencia
  if (!licencia.mac) {
    licencias[clave].mac = mac;
    licencias[clave].activadaEn = new Date().toISOString();
    guardarLicencias(licencias);
    log(`[ACTIVADA] Clave: ${clave} | Cliente: ${licencia.cliente} | MAC: ${mac}`);
  } else if (licencia.mac !== mac) {
    // MAC diferente → intento de uso en otra máquina
    log(`[BLOQUEADO] MAC no coincide. Clave: ${clave} | MAC esperada: ${licencia.mac} | MAC recibida: ${mac}`);
    return res.json({ ok: false, mensaje: 'Esta licencia está registrada en otro dispositivo.' });
  }

  // Todo OK → firmar respuesta para que el bot sepa que es auténtica
  const payload = { ok: true, clave, mac, ts: Date.now() };
  const firma = firmar(payload);

  log(`[OK] Clave: ${clave} | Cliente: ${licencia.cliente} | MAC: ${mac}`);
  res.json({ ...payload, firma });
});

// ── Endpoint admin: listar licencias ─────────────────────────────────

/**
 * GET /admin/licencias?secret=TU_SECRET
 * Muestra todas las licencias. Solo para vos.
 */
app.get('/admin/licencias', (req, res) => {
  if (req.query.secret !== SECRET) {
    return res.status(403).json({ error: 'No autorizado.' });
  }
  const licencias = leerLicencias();
  res.json(licencias);
});

/**
 * POST /admin/crear
 * Body: { secret: "...", cliente: "Nombre", notas: "..." }
 * Crea una nueva licencia con clave aleatoria.
 */
app.post('/admin/crear', (req, res) => {
  const { secret, cliente, notas } = req.body;

  if (secret !== SECRET) {
    return res.status(403).json({ error: 'No autorizado.' });
  }

  if (!cliente) {
    return res.status(400).json({ error: 'El campo cliente es requerido.' });
  }

  // Generar clave tipo XXXX-XXXX-XXXX-XXXX
  const parte = () => crypto.randomBytes(2).toString('hex').toUpperCase();
  const clave = `${parte()}-${parte()}-${parte()}-${parte()}`;

  const licencias = leerLicencias();
  licencias[clave] = {
    cliente,
    activa: true,
    mac: null,
    notas: notas || '',
    creadaEn: new Date().toISOString(),
  };
  guardarLicencias(licencias);

  log(`[NUEVA] Clave: ${clave} | Cliente: ${cliente}`);
  res.json({ ok: true, clave, cliente });
});

/**
 * POST /admin/revocar
 * Body: { secret: "...", clave: "XXXX-..." }
 * Desactiva una licencia (el bot deja de funcionar en el próximo reinicio).
 */
app.post('/admin/revocar', (req, res) => {
  const { secret, clave } = req.body;

  if (secret !== SECRET) {
    return res.status(403).json({ error: 'No autorizado.' });
  }

  const licencias = leerLicencias();
  if (!licencias[clave]) {
    return res.status(404).json({ error: 'Clave no encontrada.' });
  }

  licencias[clave].activa = false;
  guardarLicencias(licencias);

  log(`[REVOCADA] Clave: ${clave} | Cliente: ${licencias[clave].cliente}`);
  res.json({ ok: true, mensaje: `Licencia ${clave} revocada.` });
});

/**
 * POST /admin/resetear-mac
 * Body: { secret: "...", clave: "XXXX-..." }
 * Borra la MAC vinculada para que el cliente pueda activar en otra máquina.
 */
app.post('/admin/resetear-mac', (req, res) => {
  const { secret, clave } = req.body;

  if (secret !== SECRET) {
    return res.status(403).json({ error: 'No autorizado.' });
  }

  const licencias = leerLicencias();
  if (!licencias[clave]) {
    return res.status(404).json({ error: 'Clave no encontrada.' });
  }

  licencias[clave].mac = null;
  guardarLicencias(licencias);

  log(`[MAC RESETEADA] Clave: ${clave}`);
  res.json({ ok: true, mensaje: 'MAC reseteada. El cliente puede activar en otro dispositivo.' });
});

// ── Iniciar ───────────────────────────────────────────────────────────

app.listen(PORT, () => {
  log(`Servidor de licencias corriendo en puerto ${PORT}`);
  log(`SECRET activo: ${SECRET.slice(0, 6)}...`);
});
