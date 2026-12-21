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


  /* Carros de los reportes de puerto que pueden pasar a Descargues: los que tienen una orden registrada
     (puerto + motonave + BL + transportadora) con cupo de vehículos y aún no están en Descargues.
     Un carro se reconoce por placa + fecha de salida. Los demás esperan en el reporte. */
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
  function descarguesPorPasar(reportes, descargues, ordenes, equivList) {
    var eq = buildEquiv(equivList), cupo = new Map(), esta = yaEnDescargues(descargues), vistos = new Set(), cand = [], out = [];
    ordenes.forEach(function (o) { if (typeof o.orden === "number") { var k = ordKey(o); cupo.set(k, (cupo.get(k) || 0) + (Number(o.vehiculos) || 0)); } });
    descargues.forEach(function (d) { var k = descKey(d, eq); if (d.placa && cupo.has(k)) cupo.set(k, cupo.get(k) - 1); });
    Object.keys(reportes || {}).forEach(function (puerto) {
      ((reportes[puerto] || {}).filas || []).forEach(function (f) {
        var d = Object.assign({}, f, { puerto: puerto }), k = up(d.placa).trim() + "|" + String(d.salida || "").slice(0, 16);
        if (!d.placa || vistos.has(k) || esta(d)) return;
        vistos.add(k); cand.push(d);
      });
    });
    /* Reportes sin motonave (COMPAS): se toma de las órdenes con el mismo puerto, BL y transportadora, si es una sola. */
    var motos = new Map();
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
    cand.sort(function (a, b) { return toMs(a.salida) - toMs(b.salida); }).forEach(function (d) {
      var k = descKey(d, eq);
      if ((cupo.get(k) || 0) > 0) { cupo.set(k, cupo.get(k) - 1); out.push(d); }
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

  var Logic = {
    DIAS: DIAS, computeRip: computeRip, estadoOrdenes: estadoOrdenes, monthWeeks: monthWeeks, resumenMatriz: resumenMatriz,
    parseNum: parseNum, parseOrdenOcr: parseOrdenOcr, closest: closest, descarguesPorPasar: descarguesPorPasar, datosCargue: datosCargue, yaEnDescargues: yaEnDescargues, normTransp: function (list, s) { return normTransp(buildEquiv(list), s); }, dayName: dayName, ddmmyyyy: ddmmyyyy, ddmm: ddmm, addDays: addDays, mondayOf: mondayOf, isoWeek: isoWeek,
    isoFromDate: isoFromDate, dateFromIso: dateFromIso, daysInMonth: daysInMonth, toMs: toMs
  };
  if (typeof module !== "undefined" && module.exports) module.exports = Logic; else root.Logic = Logic;
})(typeof self !== "undefined" ? self : this);
