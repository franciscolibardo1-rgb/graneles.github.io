/* Reglas de cálculo del libro "Programación de granel", sin interfaz.
   Se usa en la página (global Logic) y en pruebas con Node. */
(function (root) {
  "use strict";

  var DIAS = ["DOMINGO", "LUNES", "MARTES", "MIÉRCOLES", "JUEVES", "VIERNES", "SÁBADO"];

  function up(s) { return String(s == null ? "" : s).toUpperCase(); }
  function normPuerto(s) { return up(s).replace(/ /g, ""); }
  function buildEquiv(list) {
    var m = new Map();
    (list || []).forEach(function (e) {
      if (e && e.n) m.set(String(e.n).trim().toLowerCase(), String(e.t == null ? "" : e.t).trim());
    });
    return m;
  }
  function normTransp(map, s) {
    s = String(s == null ? "" : s).trim();
    var t = map.get(s.toLowerCase());
    return up(t !== undefined ? t : s).trim();
  }
  /* "2026-12-01T08:30" o "2026-12-01" a milisegundos UTC; otro texto = 0 como en Excel */
  function toMs(s) {
    if (!s) return 0;
    var m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(String(s));
    if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0));
    var n = parseFloat(s);
    return isNaN(n) ? 0 : n;
  }
  function dateFromIso(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || ""));
    return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null;
  }
  function isoFromDate(d) {
    return d.getUTCFullYear() + "-" + String(d.getUTCMonth() + 1).padStart(2, "0") + "-" + String(d.getUTCDate()).padStart(2, "0");
  }
  function addDays(iso, n) {
    var d = dateFromIso(iso); d.setUTCDate(d.getUTCDate() + n); return isoFromDate(d);
  }
  function mondayOf(iso) {
    var d = dateFromIso(iso), wd = d.getUTCDay(); /* 0 = domingo */
    d.setUTCDate(d.getUTCDate() - ((wd + 6) % 7));
    return isoFromDate(d);
  }
  function dayName(iso) { return DIAS[dateFromIso(iso).getUTCDay()]; }
  function ddmmyyyy(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ""));
    return m ? m[3] + "/" + m[2] + "/" + m[1] : "";
  }
  function ddmm(iso) { var s = ddmmyyyy(iso); return s ? s.slice(0, 5) : ""; }
  function isoWeek(iso) {
    var d = dateFromIso(iso), day = (d.getUTCDay() + 6) % 7; /* lunes = 0 */
    d.setUTCDate(d.getUTCDate() - day + 3);
    var first = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
    return 1 + Math.round(((d - first) / 86400000 - 3 + ((first.getUTCDay() + 6) % 7)) / 7);
  }
  function daysInMonth(y, m) { return new Date(Date.UTC(y, m, 0)).getUTCDate(); }

  /* Asigna a cada descargue su orden (puerto + motonave + BL + transportadora),
     por fecha de salida y respetando los vehículos de cada orden.
     Devuelve Map(id descargue -> número de orden | "SIN ORDEN" | "EXCEDE ORDEN" | "") */
  function ordKey(o) { return [normPuerto(o.puerto), up(o.motonave).trim(), up(o.bl).trim(), up(o.transportadora).trim()].join("|"); }
  function descKey(d, eq) {
    var mot = String(d.motonave == null ? "" : d.motonave), i = mot.indexOf(":"); if (i > -1) mot = mot.slice(0, i);
    return [normPuerto(d.puerto), up(mot).trim(), up(d.bl).trim(), normTransp(eq, d.transportadora)].join("|");
  }
  function computeRip(desc, ordenes, equivList) {
    var eq = buildEquiv(equivList), out = new Map();
    var ordKeys = new Map();
    ordenes.forEach(function (o) {
      if (o.orden == null || o.orden === "") return;
      var k = ordKey(o);
      if (!ordKeys.has(k)) ordKeys.set(k, []);
      ordKeys.get(k).push(o);
    });
    var groups = new Map();
    desc.forEach(function (d) {
      if (!d.placa) { out.set(d.id, ""); return; }
      var k = descKey(d, eq);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(d);
    });
    groups.forEach(function (rows, k) {
      var ords = ordKeys.get(k);
      if (!ords) { rows.forEach(function (d) { out.set(d.id, "SIN ORDEN"); }); return; }
      rows.slice().sort(function (a, b) { return (toMs(a.salida) - toMs(b.salida)) || (a.ord - b.ord); })
        .forEach(function (d, i) {
          var n = i + 1, cum = 0, res = "EXCEDE ORDEN";
          for (var j = 0; j < ords.length; j++) {
            cum += Number(ords[j].vehiculos) || 0;
            if (cum >= n) { res = ords[j].orden; break; }
          }
          out.set(d.id, res);
        });
    });
    return out;
  }

  /* Programado vs descargado por orden */
  function estadoOrdenes(ordenes, desc, rip) {
    var cnt = new Map(), kil = new Map();
    desc.forEach(function (d) {
      var r = rip.get(d.id);
      if (typeof r === "number") {
        cnt.set(r, (cnt.get(r) || 0) + 1);
        kil.set(r, (kil.get(r) || 0) + (Number(d.peso) || 0));
      }
    });
    var rows = [];
    ordenes.forEach(function (o) {
      if (typeof o.orden !== "number") return;
      var ped = Number(o.vehiculos) || 0, lleg = cnt.get(o.orden) || 0;
      var estado = /ANUL/i.test(o.obs || "") ? "ANULADA"
        : /CERRAD/i.test(o.obs || "") ? "CERRADA"
        : (ped > 0 && lleg > ped) ? "EXCEDIDA"
        : (ped > 0 && lleg >= ped) ? "COMPLETA"
        : lleg > 0 ? "EN PROCESO" : "PENDIENTE";
      rows.push({ id: o.id, orden: o.orden, producto: o.producto, motonave: o.motonave, transportadora: o.transportadora,
        pedidos: ped, llegaron: lleg, kilos: kil.get(o.orden) || 0, faltan: Math.max(0, ped - lleg), estado: estado });
    });
    var sumP = rows.reduce(function (a, r) { return a + r.pedidos; }, 0);
    var sumL = rows.reduce(function (a, r) { return a + r.llegaron; }, 0);
    function c(e) { return rows.filter(function (r) { return r.estado === e; }).length; }
    return {
      rows: rows,
      total: rows.length, completas: c("COMPLETA"), excedidas: c("EXCEDIDA"), enProceso: c("EN PROCESO"), pendientes: c("PENDIENTE"), anuladas: c("ANULADA"), cerradas: c("CERRADA"),
      avance: sumP === 0 ? 0 : sumL / sumP
    };
  }

  /* Semanas de un mes: del día 1 al primer domingo, luego lunes a domingo, la última se corta en fin de mes */
  function monthWeeks(y, m) {
    var last = daysInMonth(y, m), weeks = [], d = 1;
    while (d <= last) {
      var start = y + "-" + String(m).padStart(2, "0") + "-" + String(d).padStart(2, "0");
      var wd = dateFromIso(start).getUTCDay(), toSun = wd === 0 ? 0 : 7 - wd;
      var e = Math.min(last, d + toSun);
      var end = y + "-" + String(m).padStart(2, "0") + "-" + String(e).padStart(2, "0");
      weeks.push({ start: start, end: end, num: isoWeek(start), label: "SEM " + isoWeek(start), range: ddmm(start) + " - " + ddmm(end) });
      d = e + 1;
    }
    return weeks;
  }

  /* Matriz vehículos por semana, agrupada por transportadora o producto */
  function resumenMatriz(cargues, weeks, names, field, filt) {
    filt = filt || {};
    var idx = new Map(); names.forEach(function (n, i) { idx.set(String(n).toUpperCase(), i); });
    var rows = names.map(function (n) { return { name: n, weeks: weeks.map(function () { return 0; }), veh: 0, kilos: 0 }; });
    var other = { name: "SIN NOMBRE / OTRO", weeks: weeks.map(function () { return 0; }), veh: 0, kilos: 0 };
    cargues.forEach(function (c) {
      if (filt.puerto && up(c.puerto) !== up(filt.puerto)) return;
      if (filt.producto && up(c.producto) !== up(filt.producto)) return;
      if (filt.transportadora && up(c.transportadora) !== up(filt.transportadora)) return;
      var w = -1;
      for (var i = 0; i < weeks.length; i++) if (c.fecha >= weeks[i].start && c.fecha <= weeks[i].end) { w = i; break; }
      if (w < 0) return;
      var key = up(c[field]).trim(), r = idx.has(key) ? rows[idx.get(key)] : other;
      var v = Number(c.veh) || 0;
      r.weeks[w] += v; r.veh += v; r.kilos += Number(c.kilos) || 0;
    });
    var all = rows.concat([other]);
    var tot = { name: "TOTAL", weeks: weeks.map(function (_, i) { return all.reduce(function (a, r) { return a + r.weeks[i]; }, 0); }),
      veh: all.reduce(function (a, r) { return a + r.veh; }, 0), kilos: all.reduce(function (a, r) { return a + r.kilos; }, 0) };
    all.forEach(function (r) { r.pct = tot.veh ? r.veh / tot.veh : 0; });
    tot.pct = tot.veh ? 1 : 0;
    return { rows: all, total: tot };
  }

  /* "490.000" -> 490000, "1,5" -> 1.5; vacío -> null; texto no numérico -> el mismo texto */
  function parseNum(t) {
    t = String(t == null ? "" : t).trim();
    if (t === "") return null;
    if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) return Number(t.replace(/\./g, "").replace(",", "."));
    if (/^-?\d+(,\d+)?$/.test(t)) return Number(t.replace(",", "."));
    if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t);
    return t;
  }


  /* ¿El carro del reporte ya está en Descargues? Por placa + fecha de salida; si se registró a mano sin fecha de salida,
     es el mismo carro cuando se descargó entre el día de salida y 6 días después (el viaje toma de 2 a 4 días). */
  function yaEnDescargues(descargues) {
    var ya = new Set(), sinSalida = new Map();
    descargues.forEach(function (d) {
      var pl = up(d.placa).trim();
      if (d.salida) ya.add(pl + "|" + String(d.salida).slice(0, 16));
      else if (d.fechaDescargue) { if (!sinSalida.has(pl)) sinSalida.set(pl, []); sinSalida.get(pl).push(String(d.fechaDescargue).slice(0, 10)); }
    });
    return function (f) {
      var pl = up(f.placa).trim(), dia = String(f.salida || "").slice(0, 10);
      if (ya.has(pl + "|" + String(f.salida || "").slice(0, 16))) return true;
      return !!dia && (sinSalida.get(pl) || []).some(function (x) { return x >= dia && x <= addDays(dia, 6); });
    };
  }
  /* Vehículos pedidos y ya recibidos por combinación (puerto + motonave + BL + transportadora). */
  function cupos(ordenes, descargues, eq) {
    var m = new Map();
    ordenes.forEach(function (o) {
      if (typeof o.orden !== "number") return;
      var k = ordKey(o), x = m.get(k); if (!x) m.set(k, x = { pedidos: 0, usados: 0 });
      x.pedidos += Number(o.vehiculos) || 0;
    });
    descargues.forEach(function (d) { var x = d.placa && m.get(descKey(d, eq)); if (x) x.usados++; });
    return m;
  }
  /* Carros de los reportes que todavía no están en Descargues. Los reportes sin motonave (COMPAS) la toman de las órdenes
     con el mismo puerto, BL y transportadora, si es una sola. */
  function candidatos(reportes, descargues, ordenes, eq) {
    var esta = yaEnDescargues(descargues), vistos = new Set(), cand = [], motos = new Map();
    Object.keys(reportes || {}).forEach(function (puerto) {
      ((reportes[puerto] || {}).filas || []).forEach(function (f) {
        var d = Object.assign({}, f, { puerto: puerto }), k = up(d.placa).trim() + "|" + String(d.salida || "").slice(0, 16);
        if (!d.placa || vistos.has(k) || esta(d)) return;
        vistos.add(k); cand.push(d);
      });
    });
    ordenes.forEach(function (o) {
      if (typeof o.orden !== "number") return;
      var k = [normPuerto(o.puerto), up(o.bl).trim(), up(o.transportadora).trim()].join("|");
      if (!motos.has(k)) motos.set(k, new Set()); motos.get(k).add(up(o.motonave).trim());
    });
    cand.forEach(function (d) {
      if (d.motonave) return;
      var m = motos.get([normPuerto(d.puerto), up(d.bl).trim(), normTransp(eq, d.transportadora)].join("|"));
      if (m && m.size === 1) d.motonave = m.values().next().value;
    });
    return cand;
  }
  /* Carros de los reportes que pueden pasar a Descargues: los que tienen una orden registrada con cupo de vehículos.
     Pasan por fecha de salida; los demás esperan en el reporte. */
  function descarguesPorPasar(reportes, descargues, ordenes, equivList) {
    var eq = buildEquiv(equivList), cupo = cupos(ordenes, descargues, eq), out = [];
    candidatos(reportes, descargues, ordenes, eq).sort(function (a, b) { return toMs(a.salida) - toMs(b.salida); }).forEach(function (d) {
      var x = cupo.get(descKey(d, eq));
      if (x && x.pedidos - x.usados > 0) { x.usados++; out.push(d); }
    });
    return out;
  }

  /* Campos de un cargue que salen de su orden: transportadora, producto (nombre de LISTAS), puerto y lote.
     El lote se copia del último cargue con la misma motonave y BL, porque el número final ("-2") lo pone el equipo;
     si es la primera vez, se arma BL + 7 letras de la motonave + "-1" (si la orden ya tiene BL y motonave). Sin orden registrada devuelve null. */
  function datosCargue(orden, ordenes, cargues, productos) {
    var om = new Map();
    ordenes.forEach(function (o) { if (typeof o.orden === "number" && !om.has(o.orden)) om.set(o.orden, o); });
    var o = om.get(orden); if (!o) return null;
    var mb = up(o.motonave).trim() + "|" + up(o.bl).trim(), lote = "", pr = up(o.producto).trim();
    cargues.slice().sort(function (a, b) { return a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : (a.ord || 0) - (b.ord || 0); }).forEach(function (c) {
      var x = om.get(c.orden); if (x && c.lote && up(x.motonave).trim() + "|" + up(x.bl).trim() === mb) lote = c.lote;
    });
    if (!lote && o.bl && o.motonave) lote = String(o.bl).trim() + "-" + up(o.motonave).trim().slice(0, 7).trim() + "-1";
    var prod = (productos || []).filter(function (n) { return pr === up(n) || pr.indexOf(up(n) + " ") === 0; })[0] || o.producto;
    return { transportadora: o.transportadora || "", producto: prod || "", puerto: o.puerto || "", lote: lote };
  }

  /* Nombre de la lista más parecido (distancia de edición <= max), para corregir errores de lectura. */
  function closest(s, list, max) {
    s = up(s).replace(/\s+/g, " ").trim();
    var best = "", bd = max + 1;
    (list || []).forEach(function (n) {
      var t = up(n).replace(/\s+/g, " ").trim(), prev = [], cur, i, j;
      for (j = 0; j <= t.length; j++) prev[j] = j;
      for (i = 1; i <= s.length; i++) {
        cur = [i];
        for (j = 1; j <= t.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (s[i - 1] === t[j - 1] ? 0 : 1));
        prev = cur;
      }
      if (prev[t.length] < bd) { bd = prev[t.length]; best = n; }
    });
    return best;
  }

  /* Lee el texto de una "Orden de entrega bodega externa" (captura del correo, pasada por OCR)
     y devuelve los campos de la orden con los nombres de LISTAS. Lo que no encuentra queda vacío. */
  function parseOrdenOcr(text, listas) {
    listas = listas || {};
    var t = String(text || "").replace(/\r/g, ""), T = up(t);
    function digits(x) { return String(x).replace(/[Oo]/g, "0").replace(/[Il|]/g, "1"); }
    function first(list, hay) {
      var best = null, pos = Infinity;
      (list || []).forEach(function (n) {
        var w = up(n).split(/[\s-]+/)[0], i = w ? hay.indexOf(w) : -1;
        if (i > -1 && i < pos) { pos = i; best = n; }
      });
      return best || "";
    }
    var out = { orden: null, puerto: "", producto: "", motonave: "", bl: "", importacion: "", transportadora: "", kilos: 0 };
    var m = /RIP\W{0,2}([0-9OIl]{4,})/i.exec(t);
    if (m) out.orden = Number(digits(m[1])) || null;
    /* Notas: "COVOLCO : M/N NM SAKURA : BL25 : VGRG000253" */
    m = /([A-ZÁÉÍÓÚÑ][A-ZÁÉÍÓÚÑ .&]*?)\s*:\s*M\s*\/?\s*N\.?\s*([^:\n]+?)\s*:\s*BL\s*([^:\s]+)/i.exec(t);
    var tr = "";
    if (m) { tr = m[1].trim(); out.motonave = up(m[2]).trim(); out.bl = digits(m[3]).trim(); }
    /* El OCR a veces mete un cero de más: se prefiere la que tiene los 6 dígitos del formato. */
    var imps = (t.match(/VGRG\s*[0-9OIl]{4,}/gi) || []).map(function (x) { return "VGRG" + digits(x.replace(/VGRG\s*/i, "")); });
    out.importacion = imps.filter(function (x) { return x.length === 10; })[0] || imps[0] || "";
    var eq = buildEquiv(listas.equivalencias);
    if (tr) { var n = normTransp(eq, tr); out.transportadora = first(listas.transportadoras, n) || closest(n, listas.transportadoras, 2) || n; }
    var sen = /SE[ÑN]ORES\W*([^\n]*)/i.exec(t);
    out.puerto = first(listas.puertos, sen ? up(sen[1]) : T) || first(listas.puertos, T);
    out.producto = first(listas.productos, T.replace(/.*NOTAS[\s\S]*/, ""));
    var nums = t.match(/\b\d{1,3}(?:\.\d{3})+\b/g) || [];
    if (nums.length) out.kilos = Math.max.apply(null, nums.map(function (x) { return Number(x.replace(/\./g, "")); }));
    return out;
  }

  /* ---------- pendientes: lo que falta resolver, con el motivo ----------
     Todo se calcula con los datos de ahora; un caso desaparece solo cuando se resuelve.
     Cada caso: { tipo, nivel (bad|warn|info), titulo, motivo, cuantos, ir } y `ir` dice a dónde llevar al usuario. */
  var PEND_TIPOS = [
    ["sin-orden", "Descargues sin orden", "bad", "descargue", "descargues"], ["cargue-sin-orden", "Cargues con orden no registrada", "bad", "cargue", "cargues"],
    ["cargue-sin-transp", "Cargues sin transportadora", "bad", "cargue", "cargues"], ["excede", "Descargues de más (exceden su orden)", "warn", "descargue", "descargues"],
    ["orden-sin-carros", "Órdenes sin ningún carro", "warn", "orden", "órdenes"], ["carro-espera", "Carros del reporte esperando orden", "warn", "carro", "carros"],
    ["duplicado", "Descargues duplicados", "bad", "descargue", "descargues"], ["saldo", "Posibles saldos, confirmar", "warn", "descargue", "descargues"],
    ["cedula", "Cédulas sin conductor", "warn", "cédula", "cédulas"], ["vencido", "Documentos vencidos", "warn", "documento", "documentos"], ["orden-incompleta", "Órdenes incompletas", "info", "orden", "órdenes"]
  ];
  var NIVEL = { bad: 0, warn: 1, info: 2 };
  function normPlaca(v) { return String(v == null ? "" : v).toUpperCase().replace(/[^A-Z0-9]/g, ""); }
  function fmtKg(n) { return (Number(n) || 0).toLocaleString("es-CO") + " kg"; }
  function uniq(a) { return a.filter(function (x, i) { return a.indexOf(x) === i; }); }
  function baseMotonave(m) { var t = String(m == null ? "" : m), i = t.indexOf(":"); return up(i > -1 ? t.slice(0, i) : t).trim(); }

  function pendientes(ordenes, cargues, descargues, listas, hoy, rip, est) {
    listas = listas || {};
    var eq = buildEquiv(listas.equivalencias), reportes = listas.reportes || {}, conductores = listas.conductores || {}, out = [];
    rip = rip || computeRip(descargues, ordenes, listas.equivalencias);
    est = est || estadoOrdenes(ordenes, descargues, rip);
    var cupo = cupos(ordenes, descargues, eq), cand = candidatos(reportes, descargues, ordenes, eq), cs = new Map();
    var pasan = new Set(descarguesPorPasar(reportes, descargues, ordenes, listas.equivalencias).map(function (d) { return d.placa + "|" + d.salida; }));
    var porId = new Map(), numeros = new Set();
    ordenes.forEach(function (o) { porId.set(o.id, o); if (typeof o.orden === "number") numeros.add(o.orden); });
    cand.forEach(function (d) { var k = descKey(d, eq); if (!cs.has(k)) cs.set(k, []); cs.get(k).push(d); });
    var conocidas = new Set((listas.transportadoras || []).map(up));
    function conocida(t) { return conocidas.has(normTransp(eq, t)); }
    function reporteDe(puerto) { var k = Object.keys(reportes).filter(function (x) { return normPuerto(x) === normPuerto(puerto); })[0]; return k ? reportes[k] : null; }
    function add(tipo, titulo, motivo, cuantos, ir, accion) { out.push({ tipo: tipo, nivel: PEND_TIPOS.filter(function (t) { return t[0] === tipo; })[0][2], titulo: titulo, motivo: motivo, cuantos: cuantos, ir: ir, accion: accion }); }

    /* órdenes que no han recibido (todos) sus carros */
    est.rows.forEach(function (r) {
      if (r.estado !== "PENDIENTE" && r.estado !== "EN PROCESO") return;
      var o = porId.get(r.id); if (!o) return;
      var k = ordKey(o), x = cupo.get(k) || { pedidos: 0, usados: 0 }, esperan = cs.get(k) || [], rep = reporteDe(o.puerto), por;
      if (!conocida(o.transportadora)) por = "La transportadora «" + o.transportadora + "» de la orden no está en Listas. Corríjala en Órdenes.";
      else if (!rep) por = "No hay reporte cargado de " + o.puerto + ". Cárguelo en Descargues, Reportes de puertos.";
      else if (!esperan.length) {
        var otras = ((rep.filas || []).filter(function (f) { return up(f.bl).trim() === up(o.bl).trim() && (!f.motonave || baseMotonave(f.motonave) === up(o.motonave).trim()) && normTransp(eq, f.transportadora) !== up(o.transportadora).trim(); }));
        por = "El reporte de " + o.puerto + " (" + rep.archivo + ", cargado el " + rep.fecha + ") no trae carros de " + o.motonave + " BL " + o.bl + " para " + o.transportadora + "." +
          (otras.length ? " Sí trae " + otras.length + " de esa motonave y BL para " + uniq(otras.map(function (f) { return normTransp(eq, f.transportadora); })).join(", ") + "." : "");
      } else if (x.pedidos - x.usados <= 0) por = "Hay " + esperan.length + " carros en el reporte, pero ya no hay cupo: las órdenes de esa combinación suman " + x.pedidos + " vehículos y ya hay " + x.usados + " descargues.";
      else por = "Hay " + esperan.length + " carros en el reporte que todavía no pasan a Descargues. Guarde la orden otra vez para que pasen.";
      var ir = { vista: "ordenes", oq: String(o.orden) };
      if (r.estado === "PENDIENTE") add("orden-sin-carros", "Orden " + o.orden + " · " + o.motonave + " · " + o.transportadora, por, 1, ir);
      else add("orden-incompleta", "Orden " + o.orden + " · " + o.motonave + " · " + o.transportadora, "Faltan " + r.faltan + " de " + r.pedidos + " carros (llegaron " + r.llegaron + "). " + por, 1, ir);
    });

    /* carros de los reportes que no han podido pasar a Descargues */
    var espera = new Map();
    cand.forEach(function (d) {
      if (pasan.has(d.placa + "|" + d.salida)) return;
      var t = normTransp(eq, d.transportadora), k = [d.puerto, baseMotonave(d.motonave), up(d.bl).trim(), t].join("|"), g = espera.get(k);
      if (!g) espera.set(k, g = { d: d, t: t, n: 0 }); g.n++;
    });
    espera.forEach(function (g) {
      var d = g.d, key = descKey(d, eq), x = cupo.get(key), mot = baseMotonave(d.motonave) || "motonave sin identificar", por, ir;
      if (!conocida(d.transportadora)) { por = "La transportadora «" + d.transportadora + "» no está en Listas ni tiene equivalencia. Agregue su equivalencia en Listas y los carros pasan solos."; ir = { vista: "listas" }; }
      else if (!x) { por = "No hay una orden registrada de " + mot + " BL " + d.bl + " para " + g.t + " en " + d.puerto + ". Regístrela en Órdenes y los carros pasan solos."; ir = { vista: "ordenes", oq: "" }; }
      else { por = "Las órdenes de esa combinación ya están llenas: suman " + x.pedidos + (x.pedidos === 1 ? " vehículo" : " vehículos") + " y ya hay " + x.usados + (x.usados === 1 ? " descargue" : " descargues") + ". Si faltan vehículos, corrija la orden."; ir = { vista: "ordenes", oq: mot }; }
      add("carro-espera", mot + " · BL " + d.bl + " · " + g.t + " · " + d.puerto, por, g.n, ir);
    });

    /* descargues sin orden o de más, agrupados por combinación */
    var grupos = { "SIN ORDEN": new Map(), "EXCEDE ORDEN": new Map() };
    descargues.forEach(function (d) {
      var v = rip.get(d.id), g = grupos[v]; if (!g) return;
      var k = descKey(d, eq), e = g.get(k); if (!e) g.set(k, e = { d: d, n: 0 }); e.n++;
    });
    grupos["SIN ORDEN"].forEach(function (e) {
      var d = e.d, mot = baseMotonave(d.motonave), pu = normPuerto(d.puerto), bl = up(d.bl).trim(), t = normTransp(eq, d.transportadora), por;
      var misma = ordenes.filter(function (o) { return typeof o.orden === "number" && up(o.motonave).trim() === mot; });
      var enPuerto = misma.filter(function (o) { return normPuerto(o.puerto) === pu; }), mismoBl = enPuerto.filter(function (o) { return up(o.bl).trim() === bl; });
      if (!conocida(d.transportadora)) por = "La transportadora «" + d.transportadora + "» no está en Listas ni tiene equivalencia, por eso no coincide con ninguna orden.";
      else if (!mot) por = "El descargue no trae motonave, así que no se puede buscar su orden.";
      else if (!misma.length) por = "No hay ninguna orden registrada de " + mot + ". Regístrela en Órdenes.";
      else if (!enPuerto.length) por = "Hay órdenes de " + mot + ", pero en " + uniq(misma.map(function (o) { return o.puerto; })).join(", ") + " y no en " + d.puerto + ".";
      else if (!mismoBl.length) por = "Hay órdenes de " + mot + " en " + d.puerto + ", pero con BL " + uniq(enPuerto.map(function (o) { return o.bl; })).join(", ") + " y no con BL " + d.bl + ".";
      else por = "Hay órdenes de " + mot + " BL " + d.bl + " para " + uniq(mismoBl.map(function (o) { return o.transportadora; })).join(", ") + ", pero no para " + t + ".";
      add("sin-orden", (mot || "Sin motonave") + " · BL " + d.bl + " · " + t + " · " + d.puerto, por, e.n, { vista: "descargues", estado: "SIN ORDEN" });
    });
    grupos["EXCEDE ORDEN"].forEach(function (e, k) {
      var d = e.d, mias = ordenes.filter(function (o) { return typeof o.orden === "number" && ordKey(o) === k; }), x = cupo.get(k) || { pedidos: 0, usados: 0 };
      add("excede", baseMotonave(d.motonave) + " · BL " + d.bl + " · " + normTransp(eq, d.transportadora) + " · " + d.puerto,
        (mias.length === 1 ? "La orden " : "Las órdenes ") + uniq(mias.map(function (o) { return o.orden; })).join(", ") + " de esta combinación suman " + x.pedidos + (x.pedidos === 1 ? " vehículo" : " vehículos") + " y ya llegaron " + x.usados + ": sobran " + Math.max(0, x.usados - x.pedidos) + ".",
        e.n, { vista: "descargues", estado: "EXCEDE ORDEN" });
    });

    /* cargues */
    var sinReg = new Map();
    cargues.forEach(function (c) {
      if (!c.fecha) return;
      if (c.orden != null && c.orden !== "" && !(typeof c.orden === "number" && numeros.has(c.orden))) {
        var g = sinReg.get(String(c.orden)); if (!g) sinReg.set(String(c.orden), g = { n: 0, veh: 0, desde: c.fecha, hasta: c.fecha }); g.n++; g.veh += Number(c.veh) || 0;
        if (c.fecha < g.desde) g.desde = c.fecha; if (c.fecha > g.hasta) g.hasta = c.fecha;
      }
      if (!c.transportadora && (Number(c.veh) || 0) > 0) {
        var reg = typeof c.orden === "number" && numeros.has(c.orden);
        add("cargue-sin-transp", "Cargue del " + ddmmyyyy(c.fecha) + (c.producto ? " · " + c.producto : ""),
          "Tiene " + c.veh + (Number(c.veh) === 1 ? " vehículo" : " vehículos") + " y ninguna transportadora. " + (reg ? "La orden " + c.orden + " está registrada: escríbala de nuevo y se llena sola." : c.orden ? "La orden " + c.orden + " no está registrada." : "Escriba la orden y se llena sola."), 1, { vista: "cargues", semana: mondayOf(c.fecha) });
      }
    });
    sinReg.forEach(function (g, orden) {
      add("cargue-sin-orden", "Orden " + orden, g.n + (g.n === 1 ? " cargue programado" : " cargues programados") + " (" + g.veh + " vehículos, " + (g.desde === g.hasta ? "el " + ddmmyyyy(g.desde) : "del " + ddmmyyyy(g.desde) + " al " + ddmmyyyy(g.hasta)) +
        ") con una orden que no está registrada. Regístrela en Órdenes o corrija el número en Cargues.", g.n, { vista: "cargues", semana: mondayOf(g.desde) });
    });

    /* conductores y vehículos con descargues en los últimos 30 días */
    var cedulas = new Map(), cRec = new Map(), pRec = new Map(), desde = addDays(hoy, -30), vehiculos = listas.vehiculos || {};
    descargues.forEach(function (d) {
      var cc = String(d.cc || "").trim(), pl = normPlaca(d.placa), f = String(d.fechaDescargue || d.salida || "").slice(0, 10), reciente = f >= desde && f <= hoy;
      if (cc && !conductores[cc]) cedulas.set(cc, (cedulas.get(cc) || 0) + 1);
      else if (cc && reciente) cRec.set(cc, (cRec.get(cc) || 0) + 1);
      if (pl && reciente) pRec.set(pl, (pRec.get(pl) || 0) + 1);
    });
    cedulas.forEach(function (n, cc) { add("cedula", "Cédula " + cc, "Está en " + n + (n === 1 ? " descargue" : " descargues") + " y no está en Conductores. Cárguela con un Excel en Conductores.", 1, { vista: "descargues", dq: cc }); });
    function vencidos(x, docs) { return docs.filter(function (d) { return /^\d{4}-\d{2}-\d{2}$/.test(x[d[0]] || "") && x[d[0]] < hoy; }).map(function (d) { return d[1] + " (" + ddmmyyyy(x[d[0]]) + ")"; }); }
    function recientes(n) { return "Con " + n + (n === 1 ? " descargue" : " descargues") + " en los últimos 30 días y vencido: "; }
    cRec.forEach(function (n, cc) {
      var c = conductores[cc], v = vencidos(c, [["licencia", "licencia"], ["arl", "ARL"]]);
      if (v.length) add("vencido", c.nombre || "Cédula " + cc, recientes(n) + v.join(", ") + ".", 1, { vista: "conductores", cq: cc });
    });
    pRec.forEach(function (n, pl) {
      var c = vehiculos[pl], v = c ? vencidos(c, [["soat", "SOAT"], ["tecno", "tecnomecánica"]]) : [];
      if (v.length) add("vencido", "Vehículo " + pl, recientes(n) + v.join(", ") + ".", 1, { vista: "conductores", cq: pl });
    });

    /* duplicados y saldos: un mismo vehículo que sale más de una vez el mismo día */
    var porDia = new Map(), saldosOk = new Set(listas.saldosOk || []), conRemesa = new Map(), enDup = new Set();
    descargues.forEach(function (d) {
      var pl = normPlaca(d.placa), dia = String(d.salida || "").slice(0, 10), rem = String(d.remesa || "").trim();
      if (pl && dia) { var k = pl + "|" + dia; if (!porDia.has(k)) porDia.set(k, []); porDia.get(k).push(d); }
      if (rem && rem !== "-") { if (!conRemesa.has(rem)) conRemesa.set(rem, []); conRemesa.get(rem).push(d); }
    });
    function hora(d) { return ddmmyyyy(String(d.salida).slice(0, 10)) + " " + String(d.salida).slice(11, 16); }
    porDia.forEach(function (g, k) {
      if (g.length < 2) return;
      var cargas = new Map();
      g.forEach(function (d) { var c = [String(d.salida).slice(0, 16), up(d.articulo).trim(), Number(d.peso) || 0].join("|"); if (!cargas.has(c)) cargas.set(c, []); cargas.get(c).push(d); });
      cargas.forEach(function (v) {
        if (v.length < 2) return;
        v.forEach(function (d) { enDup.add(d.id); });
        add("duplicado", normPlaca(v[0].placa) + " · " + (v[0].articulo || "sin artículo") + " · " + hora(v[0]), "La placa aparece " + v.length + " veces con la misma salida, artículo y peso. Si es un error, borre las filas de más en Descargues.", v.length, { vista: "descargues", dq: normPlaca(v[0].placa) });
      });
      if (cargas.size > 1 && !saldosOk.has(k)) {
        var res = []; cargas.forEach(function (v, c) { res.push((v[0].articulo || "sin artículo") + " " + fmtKg(v[0].peso)); });
        add("saldo", normPlaca(g[0].placa) + " · salió " + g.length + " veces el " + ddmmyyyy(k.split("|")[1]), "Cargas distintas el mismo día: " + res.join(" + ") + ". Si es un saldo (un vehículo que va por dos productos, o por el mismo con cantidades menores), confírmelo; si no, corrija las filas.", g.length,
          { vista: "descargues", dq: normPlaca(g[0].placa) }, { texto: "Confirmar saldo", clave: k });
      }
    });
    conRemesa.forEach(function (v, rem) {
      v = v.filter(function (d) { return !enDup.has(d.id); });
      if (v.length > 1) add("duplicado", "Remesa " + rem, "La misma remesa está en " + v.length + " descargues (placas " + uniq(v.map(function (d) { return normPlaca(d.placa); })).join(", ") + "). Revise cuál es el correcto y borre el otro.", v.length, { vista: "descargues", dq: rem });
    });

    var orden = PEND_TIPOS.map(function (t) { return t[0]; });
    return out.map(function (x, i) { x.i = i; return x; }).sort(function (a, b) { return NIVEL[a.nivel] - NIVEL[b.nivel] || orden.indexOf(a.tipo) - orden.indexOf(b.tipo) || b.cuantos - a.cuantos || a.i - b.i; });
  }

  var Logic = {
    pendientes: pendientes, PEND_TIPOS: PEND_TIPOS, normPlaca: normPlaca, computeRip: computeRip, estadoOrdenes: estadoOrdenes, monthWeeks: monthWeeks, resumenMatriz: resumenMatriz,
    parseNum: parseNum, parseOrdenOcr: parseOrdenOcr, closest: closest, descarguesPorPasar: descarguesPorPasar, datosCargue: datosCargue, yaEnDescargues: yaEnDescargues, normTransp: function (list, s) { return normTransp(buildEquiv(list), s); }, dayName: dayName, ddmmyyyy: ddmmyyyy, addDays: addDays, mondayOf: mondayOf, isoWeek: isoWeek,
    dateFromIso: dateFromIso, daysInMonth: daysInMonth
  };
  if (typeof module !== "undefined" && module.exports) module.exports = Logic; else root.Logic = Logic;
})(typeof self !== "undefined" ? self : this);
