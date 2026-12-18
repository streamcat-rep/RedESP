# RedESP · Luz: ayer, hoy y mañana

Web con el precio de la luz por horas (PVPC y mercado mayorista), la generación por tecnología,
una estimación del coste de producir cada MWh por tecnología y un mapa de distribuidoras por provincia.

- **Web:** https://streamcat-rep.github.io/RedESP/
- **Datos:** `datos.json`, que GitHub Actions descarga cada hora (`.github/workflows/actualizar.yml`).
  Para forzar una descarga: pestaña *Actions* → *Actualizar datos* → *Run workflow*.
- **En local:** `actualizar.cmd` arranca `servidor.js` en http://localhost:8766 con botón de refresco inmediato.

Fuentes: [REE](https://www.ree.es/es/datos) (precios, generación y demanda), [MIBGAS](https://www.mibgas.es/es/market-results) (gas),
[SendeCO2](https://www.sendeco2.com/es/precios-co2) (CO₂), [TarifaLuzHora](https://tarifaluzhora.es/) (solo en local).
Los costes de producción y el mapa de distribuidoras son estimaciones; ver notas en la propia web.
