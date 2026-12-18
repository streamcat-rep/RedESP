// Descarga los datos de ayer, hoy y mañana: precios (TarifaLuzHora y REE), generación por
// tecnología (REE), gas (MIBGAS) y CO2 (SendeCO2). Lo usa servidor.js; también se puede
// ejecutar solo (node actualizar.js) para guardar datos.json.
'use strict';
const fs = require('fs');
const path = require('path');

const UA = { 'User-Agent': 'Mozilla/5.0 (luz-precios local)' };
const HIST = path.join(__dirname, 'historial-gas.json');
// SIN_TLH=1: el PVPC sale solo de REE (versión pública en GitHub)
const SIN_TLH = process.env.SIN_TLH === '1';
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

// Tecnologías de la curva de 5 minutos de REE (MW, península), una a una.
// REE da la cogeneración junto con los residuos en ese servicio; no se pueden separar.
const CURVA_TEC = {
  'Eólica': v => v.eol, 'Hidráulica': v => v.hid, 'Turbinación bombeo': v => v.turb,
  'Solar fotovoltaica': v => (v.sol || 0) - (v.solTer || 0), 'Solar térmica': v => v.solTer,
  'Biocombustibles': v => v.bio, 'Nuclear': v => v.nuc, 'Ciclo combinado': v => v.cc,
  'Cogeneración y residuos': v => v.cogenResto, 'Carbón': v => v.car, 'Turbina de vapor': v => v.vap,
  'Fuel + Gas': v => v.gf, 'Baterías': v => v.bat,
};

async function get(url, tipo = 'json') {
  const r = await fetch(url, { headers: UA });
  if (!r.ok) throw new Error(`${r.status} en ${url}`);
  return tipo === 'json' ? r.json() : r.text();
}
function aTexto(html) {
  return html.replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|h\d|tr|td|th|span|strong|b)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&euro;/g, '€').replace(/&amp;/g, '&')
    .split('\n').map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
}
const num = s => parseFloat(String(s).replace(/\./g, '').replace(',', '.'));

// ---------- TarifaLuzHora: hoy (portada) y mañana ----------
async function tlhHoy() {
  const t = aTexto(await get('https://tarifaluzhora.es/', 'text'));
  const zona = t.slice(Math.max(0, t.indexOf('Precio de la luz por horas hoy')));
  const horas = [], re = /(\d\d)-(\d\d)h\n([\d.,]+) €\/kWh/g; let m;
  while ((m = re.exec(zona)) && horas.length < 24) horas.push(num(m[3]));
  if (horas.length !== 24) throw new Error(`TarifaLuzHora hoy: ${horas.length} horas en vez de 24`);
  const fecha = (t.match(/Precio de la luz por horas hoy (\d\d)\/(\d\d)\/(\d{4})/) || []);
  return { fecha: fecha[3] ? `${fecha[3]}-${fecha[2]}-${fecha[1]}` : null, horas,
    frase: (t.match(/El precio medio de la luz[^\n]*/) || [''])[0] };
}
async function tlhManana(fechaManana) {
  const t = aTexto(await get('https://tarifaluzhora.es/info/precio-kwh-manana', 'text'));
  const horas = [], re = /(\d\d)-(\d\d) h\n\d\d:\d\d - \d\d:\d\d\n([\d.,]+)/g; let m;
  while ((m = re.exec(t)) && horas.length < 24) horas.push(num(m[3]));
  if (horas.length !== 24) return null; // aún no publicado
  const frase = (t.match(/Mañana, [^\n]*costará de media[^\n]*/) || [''])[0];
  const [, dd, mes] = (frase.match(/(\d{1,2}) de (\w+)/) || []);
  const meses = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
  if (dd && mes && fechaManana.slice(5) !== `${pad(meses.indexOf(mes) + 1)}-${pad(dd)}`) return null; // la página aún muestra otro día
  return { horas, frase };
}

// ---------- REE ----------
const ree = (widget, params) => get(`https://apidatos.ree.es/es/datos/${widget}?${new URLSearchParams(params)}`);
async function preciosREE(d) {
  const j = await ree('mercados/precios-mercados-tiempo-real', { start_date: `${d}T00:00`, end_date: `${d}T23:59`, time_trunc: 'hour' });
  const out = { pvpc: null, spot: null };
  for (const x of j.included || []) {
    const v = x.attributes.values.filter(v => v.datetime.startsWith(d)).map(v => ({ t: v.datetime.slice(11, 16), v: v.value }));
    if (x.attributes.title === 'PVPC') out.pvpc = v; else out.spot = v;
  }
  return out;
}
async function curvaREE(d) {
  const t = await get(`https://demanda.ree.es/WSvisionaMovilesPeninsulaRest/resources/demandaGeneracionPeninsula?callback=cb&curva=DEMANDAAU&fecha=${d}`, 'text');
  const filas = JSON.parse(t.slice(t.indexOf('(') + 1, t.lastIndexOf(')'))).valoresHorariosGeneracion.filter(v => v.ts.startsWith(d));
  if (!filas.length) return null;
  return filas.map(v => {
    const o = { t: v.ts.slice(11, 16), dem: v.dem };
    for (const [k, f] of Object.entries(CURVA_TEC)) o[k] = Math.max(0, f(v) || 0);
    return o;
  });
}
// Reparto del día por tecnología (sistema nacional, todas las tecnologías de REE)
async function mixREE(d) {
  const j = await ree('generacion/estructura-generacion', { start_date: `${d}T00:00`, end_date: `${d}T23:59`, time_trunc: 'day' });
  return (j.included || []).filter(x => x.attributes.title !== 'Generación total')
    .map(x => ({ tecnologia: x.attributes.title, tipo: x.attributes.type, mwh: x.attributes.values[0]?.value || 0 }))
    .filter(x => x.mwh > 0).sort((a, b) => b.mwh - a.mwh);
}

// ---------- Gas (MIBGAS) y CO2 (SendeCO2) ----------
async function gasMIBGAS(anio) {
  const t = aTexto(await get('https://www.mibgas.es/es/market-results', 'text'));
  const lineas = t.split('\n'), precios = {};
  const fechaDe = s => { const [d, m] = s.split('/'); return `${anio + (+m < new Date().getMonth() - 5 ? 1 : 0)}-${m}-${d}`; };
  let i = lineas.indexOf('Intradiario');
  if (i >= 0 && /^\d\d\/\d\d$/.test(lineas[i+1])) precios[fechaDe(lineas[i+1])] = { precio: num(lineas[i+2]), producto: 'intradiario' };
  i = lineas.indexOf('Diario');
  if (i >= 0) for (let k = i + 1; /^\d\d\/\d\d$/.test(lineas[k]); k += 2) {
    const f = fechaDe(lineas[k]); if (!precios[f]) precios[f] = { precio: num(lineas[k+1]), producto: 'diario' };
  }
  if (!Object.keys(precios).length) throw new Error('MIBGAS: no encontré precios');
  return precios;
}
async function co2Sendeco2(anio) {
  const csv = await get(`https://www.sendeco2.com/site_sendeco/service/download-csv.php?year=${anio}`, 'text');
  return csv.split('\n').slice(1).map(l => l.split(';')).filter(c => c.length > 1 && c[1])
    .map(([f, eua]) => { const [d, m, a] = f.split('-'); return { fecha: `${a}-${m}-${d}`, precio: parseFloat(eua) }; })
    .filter(x => !isNaN(x.precio)).sort((a, b) => a.fecha.localeCompare(b.fecha));
}

async function descargar() {
  const errores = [];
  const intenta = async (nombre, fn) => { try { return await fn(); } catch (e) { errores.push(`${nombre}: ${e.message}`); return null; } };
  const hoy = new Date(), ayer = new Date(hoy), manana = new Date(hoy);
  ayer.setDate(hoy.getDate() - 1); manana.setDate(hoy.getDate() + 1);
  const F = { ayer: ymd(ayer), hoy: ymd(hoy), manana: ymd(manana) };

  const [tHoy, tMan, pA, pH, pM, cA, cH, gas, co2, mA, mH] = await Promise.all([
    SIN_TLH ? null : intenta('TarifaLuzHora (hoy)', tlhHoy), SIN_TLH ? null : intenta('TarifaLuzHora (mañana)', () => tlhManana(F.manana)),
    intenta('REE precios ayer', () => preciosREE(F.ayer)), intenta('REE precios hoy', () => preciosREE(F.hoy)),
    intenta('REE precios mañana', () => preciosREE(F.manana)),
    intenta('REE generación ayer', () => curvaREE(F.ayer)), intenta('REE generación hoy', () => curvaREE(F.hoy)),
    intenta('MIBGAS', () => gasMIBGAS(hoy.getFullYear())), intenta('SendeCO2', async () => {
      const a = await co2Sendeco2(hoy.getFullYear());
      return a.length ? a : co2Sendeco2(hoy.getFullYear() - 1);
    }),
    intenta('REE reparto ayer', () => mixREE(F.ayer)), intenta('REE reparto hoy', () => mixREE(F.hoy)),
  ]);

  // historial de gas: MIBGAS solo muestra hoy y los días siguientes
  let hist = {}; try { hist = JSON.parse(fs.readFileSync(HIST, 'utf8')); } catch {}
  if (gas) { for (const [f, v] of Object.entries(gas)) if (!(hist[f] && f < F.hoy)) hist[f] = v; fs.writeFileSync(HIST, JSON.stringify(hist, null, 1)); }
  const gasDe = f => hist[f] ? { ...hist[f], fecha: f } : (() => { const prev = Object.keys(hist).filter(k => k < f).sort().pop(); return prev ? { ...hist[prev], fecha: prev, aproximado: true } : null; })()
    || (gas && (() => { const k = Object.keys(gas).sort()[0]; return { ...gas[k], fecha: k, aproximado: true }; })());
  const co2De = f => { if (!co2?.length) return null; const x = co2.filter(c => c.fecha <= f).pop() || co2[co2.length - 1]; return { ...x, aproximado: x.fecha !== f }; };

  const dia = (clave, fecha, tlh, p, curva, mix) => {
    let pvpc = null, fuente = null, frase = null;
    if (tlh?.horas?.length === 24) { pvpc = tlh.horas; fuente = 'TarifaLuzHora'; frase = tlh.frase; }
    else if (p?.pvpc?.length === 24) { pvpc = p.pvpc.map(x => x.v / 1000); fuente = 'REE'; }
    return { clave, fecha, pvpc, pvpcFuente: fuente, frase, spot: p?.spot?.length ? p.spot : null, curva, mix: mix?.length ? mix : null, gas: gasDe(fecha), co2: co2De(fecha) };
  };
  return {
    generado: new Date().toISOString(), tecCurva: Object.keys(CURVA_TEC), errores,
    dias: [
      dia('ayer', F.ayer, null, pA, cA, mA),
      dia('hoy', F.hoy, tHoy && tHoy.fecha === F.hoy ? tHoy : null, pH, cH, mH),
      dia('manana', F.manana, tMan, pM, null, null),
    ],
  };
}

module.exports = { descargar };
if (require.main === module) {
  descargar().then(d => { fs.writeFileSync(path.join(__dirname, 'datos.json'), JSON.stringify(d)); console.log('Hecho → datos.json', d.errores); }).catch(e => { console.error(e); process.exit(1); });
}
