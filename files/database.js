/**
 * database.js
 * SQLite via sql.js (WebAssembly puro).
 * Compatible con pkg sin módulos nativos.
 *
 * Diferencias clave vs better-sqlite3:
 * - Las queries usan helpers internos (all, get, insert, exec)
 * - La DB vive en memoria y se persiste manualmente a disco
 * - Se guarda al disco en cada escritura para no perder datos
 */

const fs   = require('fs');
const path = require('path');
const { log } = require('./utils');

const DB_PATH   = path.resolve(__dirname, '../data/publisher.db');
const WASM_PATH = path.resolve(__dirname, '../node_modules/sql.js/dist/sql-wasm.wasm');

let db;
let SQL;

// ─────────────────────────────────────────────
// Persistencia
// ─────────────────────────────────────────────

const persistir = () => {
  const data = db.export();
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  fs.writeFileSync(DB_PATH, Buffer.from(data));
};

// ─────────────────────────────────────────────
// Helpers de query
// ─────────────────────────────────────────────

const exec = (sql, params = []) => {
  db.run(sql, params);
};

const all = (sql, params = []) => {
  const stmt = db.prepare(sql);
  stmt.bind(params);
  const rows = [];
  while (stmt.step()) rows.push(stmt.getAsObject());
  stmt.free();
  return rows;
};

const get = (sql, params = []) => {
  const rows = all(sql, params);
  return rows.length > 0 ? rows[0] : null;
};

const insert = (sql, params = []) => {
  db.run(sql, params);
  const row = get('SELECT last_insert_rowid() as id');
  return row ? Number(row.id) : null;
};

// ─────────────────────────────────────────────
// Inicialización
// ─────────────────────────────────────────────

const inicializar = async () => {
  const initSqlJs = require('sql.js');
  SQL = await initSqlJs({ locateFile: () => WASM_PATH });

  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

  if (fs.existsSync(DB_PATH)) {
    const fileBuffer = fs.readFileSync(DB_PATH);
    db = new SQL.Database(fileBuffer);
    log('Base de datos cargada desde disco.', 'ok');
  } else {
    db = new SQL.Database();
    log('Base de datos nueva creada.', 'ok');
  }

  exec('PRAGMA foreign_keys = ON');

  exec(`CREATE TABLE IF NOT EXISTS grupos (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    nombre      TEXT NOT NULL,
    wa_id       TEXT NOT NULL UNIQUE,
    descripcion TEXT DEFAULT '',
    activo      INTEGER DEFAULT 1,
    creado_en   TEXT DEFAULT (datetime('now'))
  )`);

  exec(`CREATE TABLE IF NOT EXISTS publicaciones (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    tipo        TEXT NOT NULL,
    mensaje     TEXT NOT NULL DEFAULT '',
    archivo     TEXT DEFAULT NULL,
    fecha       TEXT NOT NULL,
    estado      TEXT NOT NULL DEFAULT 'pendiente',
    error_msg   TEXT DEFAULT NULL,
    enviado_en  TEXT DEFAULT NULL,
    creado_en   TEXT DEFAULT (datetime('now'))
  )`);

  exec(`CREATE TABLE IF NOT EXISTS publicacion_destinos (
    publicacion_id INTEGER NOT NULL,
    grupo_wa_id    TEXT NOT NULL,
    PRIMARY KEY (publicacion_id, grupo_wa_id)
  )`);

  persistir();
  log('SQLite (sql.js) inicializado.', 'ok');
};

const getDb = () => {
  if (!db) throw new Error('Base de datos no inicializada.');
  return db;
};

// ─────────────────────────────────────────────
// Grupos
// ─────────────────────────────────────────────

const obtenerGrupos = () =>
  all('SELECT * FROM grupos WHERE activo = 1 ORDER BY nombre');

const obtenerTodosGrupos = () =>
  all('SELECT * FROM grupos ORDER BY nombre');

const crearGrupo = ({ nombre, wa_id, descripcion = '' }) => {
  const id = insert(
    'INSERT INTO grupos (nombre, wa_id, descripcion) VALUES (?, ?, ?)',
    [nombre, wa_id, descripcion]
  );
  persistir();
  return { lastInsertRowid: id };
};

const actualizarGrupo = (id, { nombre, descripcion, activo }) => {
  exec('UPDATE grupos SET nombre=?, descripcion=?, activo=? WHERE id=?',
    [nombre, descripcion, activo ? 1 : 0, id]);
  persistir();
};

const eliminarGrupo = (id) => {
  exec('DELETE FROM grupos WHERE id=?', [id]);
  persistir();
};

// ─────────────────────────────────────────────
// Publicaciones
// ─────────────────────────────────────────────

const obtenerPublicaciones = () =>
  all('SELECT * FROM publicaciones ORDER BY fecha DESC').map(_adjuntarDestinos);

const obtenerPendientes = () =>
  all("SELECT * FROM publicaciones WHERE estado = 'pendiente' ORDER BY fecha ASC")
    .map(_adjuntarDestinos);

const obtenerPublicacionPorId = (id) => {
  const post = get('SELECT * FROM publicaciones WHERE id = ?', [id]);
  return post ? _adjuntarDestinos(post) : null;
};

const crearPublicacion = ({ tipo, mensaje, archivo, fecha, destinos }) => {
  const postId = insert(
    'INSERT INTO publicaciones (tipo, mensaje, archivo, fecha) VALUES (?, ?, ?, ?)',
    [tipo, mensaje || '', archivo || null, fecha]
  );
  for (const waId of destinos) {
    exec('INSERT OR IGNORE INTO publicacion_destinos (publicacion_id, grupo_wa_id) VALUES (?, ?)',
      [postId, waId]);
  }
  persistir();
  return postId;
};

const actualizarPublicacion = (id, { tipo, mensaje, archivo, fecha, destinos }) => {
  exec('UPDATE publicaciones SET tipo=?, mensaje=?, archivo=?, fecha=?, estado=? WHERE id=?',
    [tipo, mensaje || '', archivo || null, fecha, 'pendiente', id]);
  exec('DELETE FROM publicacion_destinos WHERE publicacion_id = ?', [id]);
  for (const waId of destinos) {
    exec('INSERT OR IGNORE INTO publicacion_destinos (publicacion_id, grupo_wa_id) VALUES (?, ?)',
      [id, waId]);
  }
  persistir();
};

const eliminarPublicacion = (id) => {
  exec('DELETE FROM publicacion_destinos WHERE publicacion_id = ?', [id]);
  exec('DELETE FROM publicaciones WHERE id = ?', [id]);
  persistir();
};

const actualizarEstado = (id, estado, errorMsg = null) => {
  exec(
    `UPDATE publicaciones SET estado=?, error_msg=?, enviado_en=datetime('now') WHERE id=?`,
    [estado, errorMsg, id]
  );
  persistir();
};

// ─────────────────────────────────────────────
// Helper interno
// ─────────────────────────────────────────────

const _adjuntarDestinos = (post) => {
  const destinos = all(
    'SELECT grupo_wa_id FROM publicacion_destinos WHERE publicacion_id = ?',
    [post.id]
  ).map((r) => r.grupo_wa_id);
  return { ...post, destinos };
};

module.exports = {
  inicializar, getDb,
  obtenerGrupos, obtenerTodosGrupos, crearGrupo, actualizarGrupo, eliminarGrupo,
  obtenerPublicaciones, obtenerPendientes, obtenerPublicacionPorId,
  crearPublicacion, actualizarPublicacion, eliminarPublicacion, actualizarEstado,
};
