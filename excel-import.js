/* Lectura del Excel mensual (PROGRAMACION_GRANEL) y comparación con lo que ya hay en el panel. */
(function (root) {
  "use strict";
  var NEED = ["LISTAS", "ÓRDENES", "PROGRAMACION DE CARGUES", "PROGRAMACION DE DESCARGUES"];

  function pad(n) { return String(n).padStart(2, "0"); }
  function ymd(serial) {
    var d = new Date(Math.round((Math.floor(serial) - 25569) * 86400) * 1000);
    return d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate());
  }
  function hm(frac) { var s = Math.round(frac * 86400), m = Math.floor(s / 60) % 1440; return pad(Math.floor(m / 60)) + ":" + pad(m % 60); }
  function clean(v) { return typeof v === "string" ? v.trim() : v; }

  function parse(XLSX, buf) {
    var wb = XLSX.read(buf, { type: "array", cellNF: true });
    var miss = NEED.filter(function (n) { return wb.SheetNames.indexOf(n) < 0; });
    if (miss.length) throw new Error("Al Excel le faltan estas hojas: " + miss.join(", ") + ".");

    function sheet(name) {
      var ws = wb.Sheets[name], rng = XLSX.utils.decode_range(ws["!ref"] || "A1");
      function c(r, col) {
        var x = ws[XLSX.utils.encode_cell({ r: r - 1, c: col - 1 })];
        if (!x || x.v === undefined || x.v === null) return null;
        return x;
      }
      return { c: c, max: rng.e.r + 1 };
    }
    function isDate(x) { return !!x && x.t === "n" && x.z && XLSX.SSF.is_date(x.z); }
    function val(x) { return x ? x.v : null; }
    function numOnly(x) { return x && x.t === "n" && !isDate(x) ? x.v : null; }
    function str(x) { var v = val(x); return v ? String(v) : ""; }
    function empty(x) { var v = val(x); return v === null || v === ""; }

    /* listas */
    var L = sheet("LISTAS");
    function col(cc) { var o = []; for (var r = 8; r <= 60; r++) { var x = L.c(r, cc); if (!empty(x)) o.push(clean(x.v)); } return o; }
    var equiv = []; for (var r = 8; r <= 60; r++) { var a = L.c(r, 11); if (!empty(a)) equiv.push({ n: clean(a.v), t: clean(val(L.c(r, 12))) }); }
    var kb5 = L.c(5, 2);
    var listas = { kilosPorVehiculo: kb5 && typeof kb5.v === "number" ? kb5.v : 35000, transportadoras: col(1), productos: col(3), puertos: col(5), equivalencias: equiv };
    var kpv = listas.kilosPorVehiculo;

    /* órdenes */
    var O = sheet("ÓRDENES"), ordenes = [];
    for (r = 5; r <= 1004; r++) {
      var vals = []; for (var k = 1; k <= 12; k++) vals.push(O.c(r, k));
      if (vals.slice(0, 10).every(empty)) continue;
      var obs = vals.slice(9, 12).filter(function (x) { return !empty(x); }).map(function (x) { return String(clean(x.v)); }).join(" | ");
      ordenes.push({ fila: r, ord: ordenes.length + 1, orden: numOnly(vals[0]), puerto: clean(val(vals[1])) || "", producto: clean(val(vals[2])) || "",
        motonave: clean(val(vals[3])) || "", bl: empty(vals[4]) ? "" : String(clean(vals[4].v)), importacion: clean(val(vals[5])) || "",
        transportadora: clean(val(vals[6])) || "", kilos: numOnly(vals[7]) || 0, vehiculos: numOnly(vals[8]) || 0, obs: obs });
    }

    /* En ESTADO DE ORDEN, "COMPLETA" escrito encima de la fórmula es un cierre a mano (fila r = ÓRDENES r - 3). */
    if (wb.SheetNames.indexOf("ESTADO DE ORDEN") > -1) {
      var E = sheet("ESTADO DE ORDEN");
      ordenes.forEach(function (o) {
        var x = E.c(o.fila + 3, 9);
        if (x && !x.f && String(x.v).trim().toUpperCase() === "COMPLETA" && !/CERRAD/i.test(o.obs)) o.obs = (o.obs ? o.obs + " | " : "") + "CERRADA";
      });
    }
    ordenes.forEach(function (o) { delete o.fila; });

    /* cargues */
    var C = sheet("PROGRAMACION DE CARGUES"), cargues = [], weeks = [];
    for (r = 1; r <= C.max; r++) { var w = C.c(r, 1); if (w && typeof w.v === "string" && w.v.indexOf("LUNES DE LA SEMANA") === 0) weeks.push(r); }
    weeks.forEach(function (w0, i) {
      var mon = C.c(w0, 5), end = i + 1 < weeks.length ? weeks[i + 1] - 1 : C.max;
      if (!mon || typeof mon.v !== "number") return;
      for (var d = 0; d < 6; d++) {
        var c0 = 1 + 9 * d, fecha = ymd(mon.v + d);
        for (var rr = w0 + 3; rr <= end; rr++) {
          var v = []; for (var j = 0; j < 8; j++) v.push(C.c(rr, c0 + j));
          if (v.slice(0, 7).every(empty) || String(val(v[2]) || "").charAt(0) === "◂") continue;
          var veh = numOnly(v[0]) || 0, kil = numOnly(v[1]) || 0;
          cargues.push({ fecha: fecha, ord: cargues.length + 1, veh: veh, kilos: kil, kilosManual: Math.abs(kil - veh * kpv) > 0.5,
            transportadora: clean(val(v[2])) || "", producto: clean(val(v[3])) || "", orden: numOnly(v[4]),
            lote: String(clean(val(v[5])) || ""), puerto: clean(val(v[6])) || "", cumplimiento: String(clean(val(v[7])) || "") });
        }
      }
    });

    /* descargues */
    var D = sheet("PROGRAMACION DE DESCARGUES"), desc = [];
    for (r = 5; r <= 1004; r++) {
      if (empty(D.c(r, 6))) continue;
      var g = function (cc) { return D.c(r, cc); };
      var s = g(5), salida = isDate(s) ? ymd(s.v) + "T" + hm(s.v - Math.floor(s.v)) : str(s);
      var h = g(9), hora = isDate(h) ? (h.v < 1 ? hm(h.v) : ymd(h.v) + " " + hm(h.v - Math.floor(h.v)) + ":00") : str(h);
      var fd = g(8), fdesc = isDate(fd) ? ymd(fd.v) : str(fd);
      desc.push({ ord: desc.length + 1, ptm: str(g(2)), tis: str(g(3)), puerto: clean(val(g(4))) || "", salida: normSal(salida), placa: clean(val(g(6))),
        turno: numOnly(g(7)), fechaDescargue: fdesc, hora: hora, peso: numOnly(g(10)) || 0, articulo: clean(val(g(11))) || "",
        transportadora: clean(val(g(12))) || "", motonave: clean(val(g(13))) || "", bl: empty(g(14)) ? "" : String(clean(g(14).v)),
        remesa: str(g(15)), cc: cedula(val(g(16))), conductor: clean(val(g(18))) || "" });
    }
    if (!ordenes.length && !desc.length && !cargues.length) throw new Error("No encontré datos en el Excel. Revise que sea el archivo de programación de granel.");
    return { listas: listas, ordenes: ordenes, cargues: cargues, descargues: desc };
  }

  /* Reporte semanal de un puerto. El usuario dice de qué puerto es; aquí solo se reconoce el formato.
     Solo cuentan los carros con destino ITALCOL VGR CUCUTA (regla para todos los puertos); el resto es de otros clientes.
     RIVERPORT (Crystal Reports): Orden, Placa, Fecha, Peso, Artículo, Destino… con una columna corrida
     desde Destino, así que se lee por posición. */
  var FORMATOS = [
    { nombre: "RIVERPORT", firma: ["ORDEN", "PLACA", "FECHA", "PESO"], col: { placa: 1, salida: 2, peso: 3, articulo: 4, destino: 6, transportadora: 7, motonave: 8, bl: 9 } },
    /* COMPAS (Listado): sin motonave; se toma de la orden. Transportador y producto traen un código delante ("8600787802 - IMPOCOMA S.A.S"). */
    { nombre: "COMPAS", firma: ["BL", "FECHA", "PLACA", "NETO", "TRANSPORTADOR", "DESTINO", "PRODUCTO"], col: { bl: 0, salida: 1, placa: 2, peso: 3, transportadora: 4, destino: 5, articulo: 6 } }
  ];
  function sinCodigo(v) { return typeof v === "string" ? v.replace(/^\s*\d+\s*-\s*/, "").trim() : v; }
  /* "ITALCOL VGR CUCUTA" o "CUCUTA VGR ITALCOL": cada puerto lo escribe en otro orden. */
  function esDestinoVgr(v) { var w = String(v == null ? "" : v).toUpperCase().split(/[^A-Z]+/); return ["ITALCOL", "VGR", "CUCUTA"].every(function (x) { return w.indexOf(x) > -1; }) && w.indexOf("NORALCO") < 0; }
  function parseReporte(XLSX, buf) {
    var ini = new TextDecoder().decode(new Uint8Array(buf).subarray(0, 4000));
    if (/Excel Workbook Frameset|fnBuildFrameset/i.test(ini))
      throw new Error("Este archivo no trae los datos: es la portada de una página web de Excel. Ábralo en Excel, guárdelo como .xlsx y cárguelo de nuevo.");
    var wb = XLSX.read(buf, { type: "array" }), ws = wb.Sheets[wb.SheetNames[0]];
    var rows = ws && ws["!ref"] ? XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null }) : [];
    function u(v) { return String(v == null ? "" : v).trim().toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""); }
    for (var h = 0; h < Math.min(rows.length, 20); h++) {
      var head = rows[h].map(u);
      for (var fi = 0; fi < FORMATOS.length; fi++) {
        var F = FORMATOS[fi];
        if (!F.firma.every(function (x, i) { return head[i] === x; })) continue;
        var filas = [], otros = 0;
        rows.slice(h + 1).forEach(function (r) {
          var g = function (k) { var v = r[F.col[k]]; return typeof v === "string" ? v.trim() : v; };
          var placa = g("placa"), sal = g("salida");
          if (!placa || typeof placa !== "string" || !/^[A-Z]{3}\s?\d{3}$/i.test(placa)) return;
          if (!esDestinoVgr(u(g("destino")))) { otros++; return; }
          var salida = typeof sal === "number" ? ymd(sal) + "T" + hm(sal - Math.floor(sal)) : normSal(String(sal || ""));
          filas.push({ placa: placa.toUpperCase().replace(/\s/g, ""), salida: salida, peso: typeof g("peso") === "number" ? g("peso") : (Number(String(g("peso") || "").replace(/[.,]/g, "")) || 0),
            articulo: sinCodigo(g("articulo")) || "", transportadora: sinCodigo(g("transportadora")) || "", motonave: g("motonave") || "", bl: g("bl") == null ? "" : String(g("bl")) });
        });
        return { formato: F.nombre, filas: filas, otros: otros };
      }
    }
    throw new Error("No reconozco el formato de este reporte. Envíe una copia al encargado del panel para agregarlo.");
  }

  /* Cédula: solo dígitos; "1.000.000.002" o 1000000002 -> "1000000002". */
  function cedula(v) { var d = String(v == null ? "" : v).replace(/\.0+$/, "").replace(/\D/g, ""); return d.length >= 5 ? d : ""; }

  /* Datos de conductores desde cualquier hoja con la columna "C.C conductor" (descargues de la semana o Excel mensual).
     Las columnas se reconocen por el nombre del encabezado; las celdas con error (#REF!) se ignoran. */
  var CAMPOS_COND = [
    ["cc", /^C\.?\s*C\.?\s*CONDUCTOR/], ["nombre", /NOMBRE DEL CONDUCTOR/], ["nacimiento", /NACIMIENTO/], ["sangre", /SANGRE/],
    ["placa", /^PLACA$/], ["soat", /SOAT/], ["tecno", /TECNOMEC/], ["licencia", /LICENCIA/], ["arl", /ARL/],
    ["marca", /MARCA/], ["modelo", /MODELO/], ["color", /^COLOR$/], ["celular", /CELULAR/]
  ];
  /* Cada fila del Excel aporta un conductor (por cédula) y un vehículo (por placa). Estos campos son del vehículo. */
  var VEHICULO = { soat: 1, tecno: 1, marca: 1, modelo: 1, color: 1 };
  function placa(v) { return String(v == null ? "" : v).toUpperCase().replace(/[^A-Z0-9]/g, ""); }
  var FECHAS_COND = { nacimiento: 1, soat: 1, tecno: 1, licencia: 1, arl: 1 };
  /* Vencimientos: al juntar archivos se conserva la fecha más lejana (un documento renovado no "retrocede"). */
  var VENCE = { soat: 1, tecno: 1, licencia: 1, arl: 1 };
  function unirConductor(prev, nuevo) {
    var d = Object.assign({}, prev || {});
    Object.keys(nuevo).forEach(function (k) {
      var v = nuevo[k]; if (v == null || v === "") return;
      d[k] = VENCE[k] && /^\d{4}-/.test(d[k] || "") && /^\d{4}-/.test(v) && d[k] > v ? d[k] : v;
    });
    return d;
  }
  /* "3144020036;3144020036" o "3102275344;0" -> el primer número de al menos 7 dígitos. */
  function celular(v) { var p = String(v == null ? "" : v).replace(/\.0+$/, "").split(/[;,\/]| - /).map(function (x) { return x.replace(/\D/g, ""); }).filter(function (x) { return x.length >= 7; }); return p[0] || ""; }
  function parseConductores(XLSX, buf) {
    var wb = XLSX.read(buf, { type: "array" }), out = {}, veh = {}, filas = 0, errores = 0;
    function u(v) { return String(v == null ? "" : v).replace(/\s+/g, " ").trim().toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""); }
    var MES = { ene: 1, jan: 1, feb: 2, mar: 3, abr: 4, apr: 4, may: 5, jun: 6, jul: 7, ago: 8, aug: 8, sep: 9, set: 9, oct: 10, nov: 11, dic: 12, dec: 12 };
    function fecha(x) {
      if (!x || x.t === "e") return "";
      if (x.t === "n") return x.v > 10000 && x.v < 80000 ? ymd(x.v) : String(x.v);
      /* Las fechas escritas como texto en estos Excel van como mes/día/año (12/30/1958); si el primer número pasa de 12, es día/mes/año. */
      var t = String(x.v).trim(), m = /^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})/.exec(t);
      if (m) { var a = +m[1], b = +m[2], mes = a > 12 ? b : a, dia = a > 12 ? a : b; return mes >= 1 && mes <= 12 && dia >= 1 && dia <= 31 ? m[3] + "-" + pad(mes) + "-" + pad(dia) : ""; }
      m = /^(\d{1,2})[\/-]([a-z]{3,4})\.?[\/-](\d{4})/i.exec(t);                    /* 15/nov./2026, 18/sept./2027 */
      if (m && MES[m[2].slice(0, 3).toLowerCase()]) return m[3] + "-" + pad(MES[m[2].slice(0, 3).toLowerCase()]) + "-" + pad(+m[1]);
      /* Planilla de seguridad social: "... DESDE: Nov 1 2026 ... HASTA: Nov 30 2026 ...". Se guarda solo la fecha HASTA. */
      m = /HASTA:?\s*([a-z]{3})\.?\s+(\d{1,2}),?\s+(\d{4})/i.exec(t);
      if (m && MES[m[1].toLowerCase()]) return m[3] + "-" + pad(MES[m[1].toLowerCase()]) + "-" + pad(+m[2]);
      return t.length > 20 ? "" : t;
    }
    wb.SheetNames.forEach(function (name) {
      var ws = wb.Sheets[name]; if (!ws || !ws["!ref"]) return;
      var rng = XLSX.utils.decode_range(ws["!ref"]), last = Math.min(rng.e.r, 20000), lastC = Math.min(rng.e.c, 60);
      function cell(r, c) { return ws[XLSX.utils.encode_cell({ r: r, c: c })]; }
      for (var h = 0; h <= Math.min(last, 20); h++) {
        var col = {};
        for (var c = 0; c <= lastC; c++) {
          var t = u((cell(h, c) || {}).v);
          if (!t) continue;
          CAMPOS_COND.forEach(function (f) { if (f[1].test(t) && col[f[0]] == null) col[f[0]] = c; });
          /* "Fecha vto licencia" y "Fecha vencimiento licencia" pueden venir las dos: se lee la que tenga dato. */
          if (/LICENCIA/.test(t) && col.licencia !== c) col.licencia2 = c;
        }
        if (col.cc == null) continue;
        for (var r = h + 1; r <= last; r++) {
          var xc = cell(r, col.cc); if (!xc) continue;
          if (xc.t === "e") { errores++; continue; }
          var cc = cedula(xc.v); if (!cc) continue;
          filas++;
          var d = out[cc] || (out[cc] = { cc: cc }), pl = col.placa == null ? "" : placa((cell(r, col.placa) || {}).v), v = pl ? veh[pl] || (veh[pl] = { placa: pl }) : null;
          CAMPOS_COND.forEach(function (f) {
            var k = f[0]; if (k === "cc" || k === "placa" || col[k] == null) return;
            if (VEHICULO[k] && !v) return;
            var x = cell(r, col[k]); if (k === "licencia" && (!x || x.v == null || x.v === "") && col.licencia2 != null) x = cell(r, col.licencia2);
            if (!x || x.t === "e" || x.v == null || String(x.v).trim() === "") return;
            var val = FECHAS_COND[k] ? fecha(x) : k === "celular" ? celular(x.v) : k === "sangre" ? String(x.v).replace(/\s/g, "").toUpperCase().replace(/^0/, "O") : String(x.v).trim();
            var dst = VEHICULO[k] ? v : d;
            if (val) dst[k] = VENCE[k] && dst[k] > val ? dst[k] : val;
          });
        }
        break;
      }
    });
    var lista = Object.keys(out).map(function (k) { return out[k]; }), vehiculos = Object.keys(veh).map(function (k) { return veh[k]; });
    if (!lista.length) throw new Error(errores ? "Las celdas de cédula de este Excel tienen errores (#REF!): son fórmulas que apuntan a otro archivo. Copie y pegue como valores y cárguelo de nuevo."
      : "No encontré la columna \"C.C conductor\" con cédulas en este Excel.");
    return { conductores: lista, vehiculos: vehiculos, filas: filas, errores: errores };
  }
  /* Datos viejos: el conductor traía los campos del vehículo. Se reparten por placa, con la fecha más lejana de cada vencimiento. */
  function vehiculosDeConductores(conductores) {
    var out = {};
    Object.keys(conductores || {}).forEach(function (k) {
      var c = conductores[k], pl = placa(c.placa); if (!pl) return;
      out[pl] = unirConductor(out[pl], { placa: pl, soat: c.soat, tecno: c.tecno, marca: c.marca, modelo: c.modelo, color: c.color });
    });
    return out;
  }

  function normSal(x) {
    /* Los puertos escriben "p. m." con espacios especiales (no separables) o como "pm". */
    var m = /^\s*(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})(?::\d{2})?\s*(?:([ap])\.?\s*m\.?)?\s*$/i.exec(String(x).replace(/[\u00a0\u202f]/g, " "));
    if (!m) return x;
    var ap = (m[6] || "").toLowerCase(), hh = +m[4]; if (ap === "p" && hh < 12) hh += 12; if (ap === "a" && hh === 12) hh = 0;
    return m[3] + "-" + pad(+m[2]) + "-" + pad(+m[1]) + "T" + pad(hh) + ":" + m[5];
  }

  /* Compara con lo que hay en el panel y decide qué órdenes pasan al mes nuevo. */
  function plan(Lg, cur, parsed) {
    var rip = Lg.computeRip(cur.descargues, cur.ordenes, (cur.listas || {}).equivalencias);
    var est = Lg.estadoOrdenes(cur.ordenes, cur.descargues, rip), info = new Map();
    est.rows.forEach(function (r) { info.set(r.orden, r); });
    var nuevas = new Set(); parsed.ordenes.forEach(function (o) { if (typeof o.orden === "number") nuevas.add(o.orden); });
    var seen = new Set(), carry = [];
    cur.ordenes.slice().sort(function (a, b) { return (a.ord || 0) - (b.ord || 0); }).forEach(function (o) {
      if (typeof o.orden !== "number" || nuevas.has(o.orden) || seen.has(o.orden)) return;
      var e = info.get(o.orden); seen.add(o.orden);
      if (e && (e.estado === "PENDIENTE" || e.estado === "EN PROCESO")) carry.push({ o: o, e: e });
    });
    var carrySet = new Set(carry.map(function (x) { return x.o.orden; }));
    function dk(d) { return [d.placa, d.salida, d.remesa].join("|"); }
    var existentes = new Set(parsed.descargues.map(dk));
    var carryDesc = cur.descargues.filter(function (d) { return carrySet.has(rip.get(d.id)) && !existentes.has(dk(d)); });

    var strip = function (o) { var c = Object.assign({}, o); delete c.id; return c; };
    var ordenes = carry.map(function (x) {
      var c = strip(x.o); if (!/ARRASTRADA/i.test(c.obs || "")) c.obs = (c.obs ? c.obs + " | " : "") + "ARRASTRADA DEL MES ANTERIOR"; return c;
    }).concat(parsed.ordenes.map(strip));
    var descargues = carryDesc.map(strip).concat(parsed.descargues.map(strip));
    ordenes.forEach(function (o, i) { o.ord = i + 1; o.id = "o" + pad3(i + 1); });
    descargues.forEach(function (o, i) { o.ord = i + 1; o.id = "d" + pad3(i + 1); });
    var cargues = parsed.cargues.map(function (o, i) { var c = strip(o); c.ord = i + 1; c.id = "c" + pad3(i + 1); return c; });
    return {
      /* El Excel mensual no trae reportes de puertos ni conductores: se conservan los que ya hay en el panel. */
      result: { listas: Object.assign({}, parsed.listas, (cur.listas || {}).reportes ? { reportes: cur.listas.reportes } : {}, (cur.listas || {}).conductores ? { conductores: cur.listas.conductores } : {}, (cur.listas || {}).vehiculos ? { vehiculos: cur.listas.vehiculos } : {}, (cur.listas || {}).saldosOk ? { saldosOk: cur.listas.saldosOk } : {}), ordenes: ordenes, cargues: cargues, descargues: descargues },
      carry: carry.map(function (x) { return { orden: x.o.orden, producto: x.o.producto, motonave: x.o.motonave, transportadora: x.o.transportadora, pedidos: x.e.pedidos, llegaron: x.e.llegaron, faltan: x.e.faltan, estado: x.e.estado }; }),
      carryDescargues: carryDesc.length,
      antes: { ordenes: cur.ordenes.length, cargues: cur.cargues ? cur.cargues.length : 0, descargues: cur.descargues.length },
      despues: { ordenes: ordenes.length, cargues: cargues.length, descargues: descargues.length },
      nuevasOrdenes: parsed.ordenes.length, nuevosDescargues: parsed.descargues.length
    };
  }
  function pad3(n) { return String(n).padStart(3, "0"); }

  var api = { parse: parse, plan: plan, normSal: normSal, parseReporte: parseReporte, parseConductores: parseConductores, vehiculosDeConductores: vehiculosDeConductores, placa: placa, unirConductor: unirConductor, cedula: cedula };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.ExcelImport = api;
})(typeof window !== "undefined" ? window : this);
