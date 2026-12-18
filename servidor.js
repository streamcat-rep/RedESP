// Servidor local de la web de la luz: sirve index.html y los datos en /datos.
// /datos?refrescar=1 vuelve a descargar todo. Se cierra al cerrar su ventana.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { descargar } = require('./actualizar');

const PUERTO = 8766;
const CACHE = path.join(__dirname, 'datos.json');
let enCurso = null;

async function datos(refrescar) {
  if (!refrescar && fs.existsSync(CACHE)) {
    const d = JSON.parse(fs.readFileSync(CACHE, 'utf8'));
    const hoy = new Date().toLocaleDateString('sv-SE');
    if (d.dias?.[1]?.fecha === hoy) return d; // de hoy: vale
  }
  if (!enCurso) enCurso = descargar().then(d => { fs.writeFileSync(CACHE, JSON.stringify(d)); return d; }).finally(() => { enCurso = null; });
  return enCurso;
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname === '/' || url.pathname === '/index.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(fs.readFileSync(path.join(__dirname, 'index.html')));
    }
    if (url.pathname === '/datos') {
      const d = await datos(url.searchParams.has('refrescar'));
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(JSON.stringify(d));
    }
    if (url.pathname === '/provincias.json') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(fs.readFileSync(path.join(__dirname, 'provincias.json')));
    }
    if (url.pathname === '/favicon.ico') { res.writeHead(204); return res.end(); }
    res.writeHead(404); res.end('No encontrado');
  } catch (e) {
    res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: e.message }));
  }
}).listen(PUERTO, '127.0.0.1', () => {
  console.log(`Web de la luz en http://localhost:${PUERTO}  (cierra esta ventana para apagarla)`);
}).on('error', e => {
  console.error(e.code === 'EADDRINUSE' ? `El puerto ${PUERTO} ya está en uso: puede que la web ya esté abierta.` : e.message);
  process.exit(1);
});
