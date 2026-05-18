/**
 * server.js
 * Servidor de licencias para WhatsApp Publisher Bot.
 *
 * Las licencias se guardan en la variable de entorno LICENCIAS (JSON).
 * Así no se pierden cuando Render reinicia el servidor.
 *
 * Para agregar licencias: usar el endpoint /admin/crear
 * y copiar el JSON resultante a la variable LICENCIAS en Render.
 */

const express = require('express');
const crypto  = require('crypto');

const app    = express();
const PORT   = process.env.PORT || 4000;
const SECRET = process.env.LICENSE_SECRET || 'cambia-esto';

app.use(express.json());

// ─────────────────────────────────────────────
// Licencias desde variable de entorno
// ─────────────────────────────────────────────

/**
 * Lee las licencias desde la variable de entorno LICENCIAS.
 * Si no existe o está vacía, devuelve objeto vacío.
 */
const leerLicencias = () => {
  try {
    const raw = process.env.LICENCIAS;
    if (!raw) return {};
    return JSON.parse(raw);
  } catch (e) {
    console.error('Error parseando LICENCIAS:', e.message);
    return {};
  }
};

const log = (msg) => console.log(`[${new Date().toISOString()}] ${msg}`);

const firmar = (data) =>
  crypto.createHmac('sha256', SECRET).update(JSON.stringify(data)).digest('hex');

// ─────────────────────────────────────────────
// Endpoints
// ─────────────────────────────────────────────

// POST /verificar
app.post('/verificar', (req, res) => {
  const { clave, mac } = req.body;

  if (!clave || !mac) {
    return res.status(400).json({ ok: false, mensaje: 'Solicitud inválida.' });
  }

  const licencias = leerLicencias();
  const licencia  = licencias[clave];

  if (!licencia) {
    log(`[RECHAZADO] Clave inválida: ${clave}`);
    return res.json({ ok: false, mensaje: 'Clave de licencia inválida.' });
  }

  if (!licencia.activa) {
    log(`[RECHAZADO] Licencia inactiva: ${clave}`);
    return res.json({ ok: false, mensaje: 'Licencia desactivada. Contactá al soporte.' });
  }

  // Si la licencia no tiene MAC vinculada todavía, avisar para que la agreguen
  if (!licencia.mac) {
    log(`[SIN MAC] Clave: ${clave} | MAC recibida: ${mac} — vincular manualmente en Render`);
    // Igual dejamos pasar la primera vez y logueamos la MAC
  } else if (licencia.mac !== mac) {
    log(`[BLOQUEADO] MAC no coincide. Clave: ${clave} | Esperada: ${licencia.mac} | Recibida: ${mac}`);
    return res.json({ ok: false, mensaje: 'Esta licencia está registrada en otro dispositivo.' });
  }

  const payload = { ok: true, clave, mac, ts: Date.now() };
  const firma   = firmar(payload);

  log(`[OK] Clave: ${clave} | Cliente: ${licencia.cliente} | MAC: ${mac}`);
  res.json({ ...payload, firma });
});

// GET /admin/licencias?secret=...
app.get('/admin/licencias', (req, res) => {
  if (req.query.secret !== SECRET) return res.status(403).json({ error: 'No autorizado.' });
  res.json(leerLicencias());
});

/**
 * POST /admin/crear
 * Genera una clave nueva y muestra el JSON actualizado para pegar en Render.
 */
app.post('/admin/crear', (req, res) => {
  const { secret, cliente, notas, mac } = req.body;
  if (secret !== SECRET) return res.status(403).json({ error: 'No autorizado.' });
  if (!cliente)          return res.status(400).json({ error: 'cliente es requerido.' });

  const parte = () => crypto.randomBytes(2).toString('hex').toUpperCase();
  const clave = `${parte()}-${parte()}-${parte()}-${parte()}`;

  const licencias = leerLicencias();
  licencias[clave] = {
    cliente,
    activa:   true,
    mac:      mac || null,
    notas:    notas || '',
    creadaEn: new Date().toISOString(),
  };

  log(`[NUEVA] Clave: ${clave} | Cliente: ${cliente}`);

  // Devuelve la clave Y el JSON completo para pegar en Render
  res.json({
    ok:     true,
    clave,
    cliente,
    instruccion: 'Copiá el campo "licencias_json" y pegalo en la variable LICENCIAS de Render',
    licencias_json: JSON.stringify(licencias),
  });
});

/**
 * POST /admin/revocar
 * Desactiva una licencia. Devuelve JSON actualizado para pegar en Render.
 */
app.post('/admin/revocar', (req, res) => {
  const { secret, clave } = req.body;
  if (secret !== SECRET) return res.status(403).json({ error: 'No autorizado.' });

  const licencias = leerLicencias();
  if (!licencias[clave]) return res.status(404).json({ error: 'Clave no encontrada.' });

  licencias[clave].activa = false;
  log(`[REVOCADA] Clave: ${clave}`);

  res.json({
    ok: true,
    instruccion: 'Copiá el campo "licencias_json" y pegalo en la variable LICENCIAS de Render',
    licencias_json: JSON.stringify(licencias),
  });
});

/**
 * POST /admin/resetear-mac
 * Libera la MAC para que se pueda activar en otro dispositivo.
 */
app.post('/admin/resetear-mac', (req, res) => {
  const { secret, clave } = req.body;
  if (secret !== SECRET) return res.status(403).json({ error: 'No autorizado.' });

  const licencias = leerLicencias();
  if (!licencias[clave]) return res.status(404).json({ error: 'Clave no encontrada.' });

  licencias[clave].mac = null;
  log(`[MAC RESETEADA] Clave: ${clave}`);

  res.json({
    ok: true,
    instruccion: 'Copiá el campo "licencias_json" y pegalo en la variable LICENCIAS de Render',
    licencias_json: JSON.stringify(licencias),
  });
});

app.listen(PORT, () => {
  log(`Servidor de licencias corriendo en puerto ${PORT}`);
  const licencias = leerLicencias();
  log(`Licencias cargadas: ${Object.keys(licencias).length}`);
});
