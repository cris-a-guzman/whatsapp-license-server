/**
 * index.js
 * Punto de entrada v2.
 * Arranca: SQLite → panel web → cliente WhatsApp → scheduler.
 */

const { inicializar: initDb } = require('./database');
const { iniciarServidor } = require('./api/server');
const { crearCliente, inicializarCliente } = require('./whatsapp');
const { iniciarScheduler } = require('./scheduler');
const { log } = require('./utils');

const main = async () => {
  log('===========================================');
  log('  WhatsApp Auto-Publisher Bot v2.0');
  log('  SQLite + Panel Web');
  log('===========================================');

  // 1. Base de datos SQLite (sql.js es async por el WASM)
  await initDb();

  // 2. Servidor web (panel + API REST)
  iniciarServidor();

  // 3. Cliente WhatsApp
  try {
    const cliente = crearCliente();
    await inicializarCliente(cliente);

    // 4. Scheduler de publicaciones
    iniciarScheduler(cliente);

    log('Sistema corriendo. Panel en http://localhost:3000', 'ok');
  } catch (err) {
    log(`Error iniciando WhatsApp: ${err.message}`, 'error');
    log('El panel web sigue disponible para gestionar publicaciones.', 'warn');
  }
};

process.on('SIGINT', () => { log('\n🛑 Deteniendo bot...'); process.exit(0); });
process.on('SIGTERM', () => { log('\n🛑 Proceso terminado.'); process.exit(0); });
process.on('unhandledRejection', (r) => log(`Promise rechazada: ${r}`, 'error'));
process.on('uncaughtException', (e) => log(`Excepción no capturada: ${e.message}`, 'error'));

main();
