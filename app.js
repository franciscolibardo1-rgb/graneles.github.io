/* Panel de programación de granel: pantallas, tablas editables y avisos. Las reglas de cálculo están en logic.js y los datos se leen y escriben con window.SBDB. */
(function () {
  "use strict";
  var Lg = window.Logic;
  var $ = function (id) { return document.getElementById(id); };
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function fmtN(n, max) {
    if (typeof n === "number") return n.toLocaleString("es-CO", { maximumFractionDigits: max == null ? 2 : max });
    return n == null ? "" : String(n);
  }
  function todayIso() {
    var t = new Date();
    return t.getFullYear() + "-" + String(t.getMonth() + 1).padStart(2, "0") + "-" + String(t.getDate()).padStart(2, "0");
  }
  var MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];

  var NAV = [
    ["inicio", "Inicio"],
    ["pendientes", "Pendientes"],
    ["ordenes", "Órdenes"],
    ["descargues", "Descargues"],
    ["cargues", "Cargues"],
    ["estado", "Estado de orden"],
    ["consulta", "Consulta"],
    ["resumen", "Resumen del mes"],
    ["listas", "Listas"],
    ["conductores", "Conductores"],
    ["carjex", "Carjex"]
  ];

  var S = {
    db: null, ver: 0, ro: false, view: "inicio",
    ordenes: [], cargues: [], descargues: [], listas: null,
    loaded: { ordenes: false, cargues: false, descargues: false, listas: false },
    pend: {},
    week: Lg.mondayOf(todayIso()),
    fq: null, dq: { q: "", puerto: "", estado: "", recientes: true }, oq: "", cq: "", pq: "", pt: "", jm: "", eq: "TODOS",
    rs: { y: new Date().getFullYear(), m: new Date().getMonth() + 1, puerto: "", producto: "", transportadora: "" }
  };
  (function initFq() {
    var t = todayIso(), y = +t.slice(0, 4), m = +t.slice(5, 7);
    S.fq = { desde: y + "-" + String(m).padStart(2, "0") + "-01", hasta: y + "-" + String(m).padStart(2, "0") + "-" + String(Lg.daysInMonth(y, m)).padStart(2, "0"), transp: "", prod: "", orden: "", puerto: "" };
  })();

  function LST() {
    return S.listas || { kilosPorVehiculo: 35000, transportadoras: [], productos: [], puertos: [], equivalencias: [] };
  }
  function kpv() { return Number(LST().kilosPorVehiculo) || 35000; }

  /* ---------- cálculos con memoria ---------- */
  var dv = { ver: -1 };
  function derived() {
    if (dv.ver === S.ver) return dv;
    var rip = Lg.computeRip(S.descargues, S.ordenes, LST().equivalencias);
    var est = Lg.estadoOrdenes(S.ordenes, S.descargues, rip);
    var ordSet = new Set(), ordMap = new Map();
    S.ordenes.forEach(function (o) {
      if (typeof o.orden === "number") { ordSet.add(o.orden); if (!ordMap.has(o.orden)) ordMap.set(o.orden, o); }
    });
    dv = { ver: S.ver, rip: rip, est: est, ordSet: ordSet, ordMap: ordMap, pend: Lg.pendientes(S.ordenes, S.cargues, S.descargues, LST(), todayIso(), rip, est) };
    return dv;
  }
  function ordenNoRegistrada(c) {
    if (c.orden == null || c.orden === "") return false;
    return !(typeof c.orden === "number" && derived().ordSet.has(c.orden));
  }

  /* ---------- avisos ---------- */
  var tt;
  function toast(msg, label, fn) {
    var t = $("toast"); t.textContent = "";
    t.appendChild(el("span", null, msg));
    if (label) {
      var b = el("button", null, label); b.type = "button";
      b.addEventListener("click", function () { t.hidden = true; fn(); });
      t.appendChild(b);
    }
    t.hidden = false; clearTimeout(tt);
    tt = setTimeout(function () { t.hidden = true; }, 7000);
  }
  function banner(text, kind) {
    var b = $("banner"); b.textContent = "";
    if (text) { var d = el("div", "banner " + (kind || ""), text); d.setAttribute("role", "status"); b.appendChild(d); }
  }
  function setSync(state, text) {
    $("sync").setAttribute("data-s", state); $("sync-txt").textContent = text;
  }
  function refreshSync() {
    if (!S.db) return;
    var saving = Object.keys(S.pend).some(function (k) { return S.pend[k]; });
    if (S.ro) setSync("off", "Solo lectura");
    else if (saving) setSync("saving", "Guardando");
    else setSync("live", window.SBDB && window.SBDB.local ? "Modo local: solo en este navegador" : "En vivo");
  }

  /* ---------- escritura ---------- */
  var queues = new Map();
  function enqueue(key, fn) {
    var p = (queues.get(key) || Promise.resolve()).catch(function () {}).then(fn);
    queues.set(key, p); return p;
  }
  function onWriteError(e) {
    var code = e && e.code;
    if (code === "invalid_argument" || code === "not_granted" || code === "revoked" || code === "42501") {
      S.ro = true;
      banner("Está en modo lectura. Para editar, pida que autoricen su correo.", "warn");
    } else {
      toast("No se pudo guardar. Revise su conexión e inténtelo de nuevo.");
    }
    refreshSync(); renderCurrent(true);
  }
  function patch(coll, id, data) {
    if (S.ro || !S.db) return Promise.resolve();
    var pr = enqueue(coll + "/" + id, function () { return S.db.doc(coll + "/" + id).update(data); }).catch(onWriteError);
    if (coll === "ordenes") pr.then(pasarReportes).then(llenarCargues);
    return pr;
  }
  function nextOrd(arr) { return arr.reduce(function (m, r) { return Math.max(m, r.ord || 0); }, 0) + 1; }
  function create(coll, data) {
    if (S.ro || !S.db) return Promise.resolve();
    var arr = S[coll], ref = S.db.collection(coll).doc();
    var body = Object.assign({ ord: nextOrd(arr) }, data);
    var pr = enqueue(coll + "/" + ref.id, function () { return ref.set(body); }).catch(onWriteError);
    if (coll === "ordenes") pr.then(pasarReportes).then(llenarCargues);
    return pr;
  }
  /* Cargues programados antes de registrar su orden: al registrarla se llenan los campos que estén vacíos. */
  function llenarCargues() {
    if (S.ro || !S.db) return;
    S.cargues.forEach(function (c) {
      if (typeof c.orden !== "number" || (c.transportadora && c.producto && c.puerto && c.lote)) return;
      var a = Lg.datosCargue(c.orden, S.ordenes, S.cargues, LST().productos); if (!a) return;
      var p = {}; Object.keys(a).forEach(function (k) { if (!c[k] && a[k]) p[k] = a[k]; });
      if (Object.keys(p).length) patch("cargues", c.id, p);
    });
  }
  /* Pasa a Descargues los carros de los reportes de puerto cuya orden ya está registrada. */
  var pasados = new Set(), ultimoPase = 0;
  /* Después de guardar una orden: dice si pasaron carros a Descargues o, si no, que el motivo está en Pendientes. */
  function avisoOrden(prefijo, numero) {
    if (ultimoPase) { toast(prefijo + (ultimoPase === 1 ? "Pasó 1 carro" : "Pasaron " + ultimoPase + " carros") + " de los reportes de puertos a Descargues."); return; }
    toast(prefijo + "Todavía no tiene carros en Descargues.", "Ver el motivo", function () { S.pq = ""; S.pt = String(numero); location.hash = "pendientes"; });
  }
  function pasarReportes() {
    ultimoPase = 0;
    if (S.ro || !S.db) return;
    var nuevos = Lg.descarguesPorPasar(LST().reportes, S.descargues, S.ordenes, LST().equivalencias);
    ultimoPase = nuevos.length;
    if (!nuevos.length) return;
    var base = nextOrd(S.descargues);
    nuevos.forEach(function (d, i) {
      create("descargues", Object.assign({ ord: base + i, ptm: "", tis: "", turno: null, fechaDescargue: "", hora: "", remesa: "", conductor: "" }, d));
    });
    nuevos.forEach(function (d) { pasados.add(d.placa + "|" + d.salida); });
    toast(nuevos.length === 1 ? "Se pasó 1 carro del reporte del puerto a Descargues." : "Se pasaron " + nuevos.length + " carros de los reportes de puerto a Descargues.");
  }
  /* Un saldo confirmado deja de avisar: la clave (placa|día de salida) queda en Listas. */
  function confirmarSaldo(clave) {
    var ok = (LST().saldosOk || []).filter(function (k) { return k !== clave; });
    saveListas({ saldosOk: ok.concat(clave) }); toast("Saldo confirmado.", "Deshacer", function () { saveListas({ saldosOk: ok }); });
  }
  /* Lleva a la pantalla donde se resuelve un caso de Pendientes y deja los filtros listos. */
  function irA(ir) {
    if (ir.vista === "descargues") { S.dq.q = ir.dq || ""; S.dq.estado = ir.estado || ""; S.dq.puerto = ""; }
    if (ir.oq != null) S.oq = ir.oq;
    if (ir.cq != null) S.cq = ir.cq;
    if (ir.semana) S.week = ir.semana;
    location.hash = ir.vista;
  }
  function removeRow(coll, id, data) {
    if (S.ro || !S.db) return;
    var copy = {}; Object.keys(data).forEach(function (k) { if (k !== "id") copy[k] = data[k]; });
    enqueue(coll + "/" + id, function () { return S.db.doc(coll + "/" + id).delete(); }).catch(onWriteError);
    toast("Fila eliminada.", "Deshacer", function () {
      enqueue(coll + "/" + id, function () { return S.db.doc(coll + "/" + id).set(copy); }).catch(onWriteError);
    });
  }
  /* Una sola vez: los datos viejos traían placa, SOAT, tecnomecánica, marca, modelo y color dentro de cada conductor. */
  function repartirVehiculos() {
    var l = S.listas; if (!l || l.vehiculos || S.ro || !S.db) return;
    var v = window.ExcelImport.vehiculosDeConductores(l.conductores);
    if (Object.keys(v).length) saveListas({ vehiculos: v });
  }
  function saveListas(p) {
    if (S.ro || !S.db) return Promise.resolve();
    var ref = S.db.doc("config/listas");
    var pr = enqueue("config/listas", function () { return S.listas ? ref.update(p) : ref.set(Object.assign({ kilosPorVehiculo: 35000, transportadoras: [], productos: [], puertos: [], equivalencias: [] }, p)); }).catch(onWriteError);
    if (p.equivalencias) pr.then(pasarReportes);
    return pr;
  }

  /* ---------- tabla editable ---------- */
  var GRIDS = {};
  function Grid(o) {
    var wrap = el("div", "tablewrap");
    if (o.maxH) wrap.style.maxHeight = o.maxH;
    var table = el("table", "grid"), thead = el("thead"), trh = el("tr"), tbody = el("tbody");
    var colBy = {}, ths = {}, ancho = {};
    /* Ancho de cada columna: el que el usuario dejó arrastrando el borde del encabezado (se recuerda por tabla) o el de fábrica. */
    function anchoDe(c) { return ancho[c.key] || c.w; }
    function ponerAncho(key, w) {
      var c = colBy[key], px = w ? w + "px" : "";
      ths[key].style.minWidth = ths[key].style.width = px || (c.w ? c.w + "px" : "");
      map.forEach(function (e) { var td = e.cells[key].td; td.style.minWidth = td.style.width = px || (c.w ? c.w + "px" : ""); });
    }
    function guardarAncho(key, w) {
      if (w) ancho[key] = w; else delete ancho[key];
      try { localStorage.setItem("anchos:" + o.id, JSON.stringify(ancho)); } catch (e) {}
      (GRIDS[o.id] || []).forEach(function (g) { g(key, w); });
    }
    try { ancho = JSON.parse(localStorage.getItem("anchos:" + o.id) || "{}") || {}; } catch (e) { ancho = {}; }
    (GRIDS[o.id] = GRIDS[o.id] || []).push(function (key, w) { if (w) ancho[key] = w; else delete ancho[key]; ponerAncho(key, w); });
    o.cols.forEach(function (c) {
      colBy[c.key] = c;
      var th = el("th", c.type === "num" ? "r" : "", c.label), rz = el("span", "rz");
      th.title = c.label; ths[c.key] = th;
      if (anchoDe(c)) th.style.minWidth = th.style.width = anchoDe(c) + "px";
      rz.title = "Arrastre para cambiar el ancho; doble clic para volver al original";
      rz.addEventListener("pointerdown", function (ev) {
        ev.preventDefault(); rz.setPointerCapture(ev.pointerId);
        var x0 = ev.clientX, w0 = th.offsetWidth, w = w0;
        function mover(e) { w = Math.max(60, Math.round(w0 + e.clientX - x0)); ponerAncho(c.key, w); }
        function soltar() { rz.removeEventListener("pointermove", mover); rz.removeEventListener("pointerup", soltar); if (w !== w0) guardarAncho(c.key, w); }
        rz.addEventListener("pointermove", mover); rz.addEventListener("pointerup", soltar);
      });
      rz.addEventListener("dblclick", function () { guardarAncho(c.key, 0); });
      th.appendChild(rz); trh.appendChild(th);
    });
    if (o.onDelete) trh.appendChild(el("th", "x", ""));
    thead.appendChild(trh); table.appendChild(thead); table.appendChild(tbody); wrap.appendChild(table);
    var empty = el("div", "empty", o.emptyText || "Sin filas."); wrap.appendChild(empty);
    var more = el("div", "more"), moreTxt = el("span"), moreBtn = el("button", "btn sm", "Mostrar más"); moreBtn.type = "button";
    more.appendChild(moreTxt); more.appendChild(moreBtn); wrap.appendChild(more);
    var map = new Map(), byId = new Map(), showN = o.pageSize || Infinity, last = [];
    o.host.appendChild(wrap);

    function disp(c, v) {
      if (v == null) return "";
      if (c.type === "num") return v === "" ? "" : fmtN(v, 6);
      return c.show ? c.show(String(v)) : String(v);
    }
    function build(id) {
      var tr = el("tr"); tr.dataset.id = id; var cells = {};
      o.cols.forEach(function (c) {
        var td = el("td"), node;
        td.dataset.key = c.key;
        if (c.type === "computed") node = el("span", "cmp");
        else if (c.type === "select") node = el("select");
        else {
          node = el("input");
          node.type = ({ date: "date", time: "time", datetime: "datetime-local" })[c.type] || "text";
          if (c.type === "num") { node.inputMode = "decimal"; node.className = "r"; }
          if (c.list) node.setAttribute("list", c.list);
          node.autocomplete = "off"; node.spellcheck = false;
        }
        node.setAttribute("aria-label", c.label);
        if (anchoDe(c)) td.style.minWidth = td.style.width = anchoDe(c) + "px";
        td.appendChild(node); tr.appendChild(td); cells[c.key] = { td: td, node: node, sig: "" };
      });
      if (o.onDelete) {
        var td = el("td", "x"), b = el("button", "del", "×"); b.type = "button"; b.title = "Eliminar fila"; b.setAttribute("aria-label", "Eliminar fila");
        td.appendChild(b); tr.appendChild(td);
      }
      return { tr: tr, cells: cells };
    }
    function fill(e, r, force) {
      var d = r.d;
      e.tr.className = o.rowClass ? o.rowClass(d) : "";
      o.cols.forEach(function (c) {
        var cell = e.cells[c.key], node = cell.node, cls = (c.type === "num" ? "r " : "") + (c.cls ? c.cls(d) : "");
        if (c.type === "computed") { cell.td.className = cls; c.render(d, node); return; }
        node.disabled = S.ro;
        if (c.type === "select") {
          var opts = c.opts(), cur = d[c.key] == null ? "" : String(d[c.key]);
          var list = (cur === "" || opts.indexOf(cur) > -1) ? opts : opts.concat([cur]);
          var sig = list.join("\u0001");
          if (sig !== cell.sig) {
            node.textContent = ""; var o0 = el("option", null, "—"); o0.value = ""; node.appendChild(o0);
            list.forEach(function (x) { var op = el("option", null, x); op.value = x; node.appendChild(op); });
            cell.sig = sig;
          }
          if (force || document.activeElement !== node) node.value = cur;
          if (cur !== "" && opts.indexOf(cur) === -1) cls += " bad";
        } else if (force || document.activeElement !== node || node.value === node._shown) {
          /* Con el cursor encima solo se respeta lo que el usuario está escribiendo; si no ha escrito, se muestra el dato nuevo
             (el lote que llena la orden, los kilos al cambiar los vehículos). Una cifra en edición va sin puntos de miles. */
          var raw = d[c.key], ed = document.activeElement === node && (c.type === "num" || c.show);
          node.value = node._shown = ed ? (raw == null || raw === "" ? "" : c.type === "num" ? String(raw).replace(".", ",") : String(raw)) : disp(c, raw);
        }
        if (c.type === "text" || c.type === "select") node.title = c.type === "select" ? (node.selectedOptions[0] || {}).text || "" : (d[c.key] == null ? "" : String(d[c.key]));
        cell.td.className = cls;
      });
    }
    function update(force) {
      var rows = o.getRows(); last = rows;
      byId = new Map(); rows.forEach(function (r) { byId.set(r.id, r.d); });
      var slice = rows.slice(0, showN), keep = new Set(), prev = null;
      slice.forEach(function (r) {
        var e = map.get(r.id);
        if (!e) { e = build(r.id); map.set(r.id, e); }
        keep.add(r.id); fill(e, r, force);
        var ref = prev ? prev.nextSibling : tbody.firstChild;
        if (e.tr !== ref) tbody.insertBefore(e.tr, ref);
        prev = e.tr;
      });
      map.forEach(function (e, id) { if (!keep.has(id)) { e.tr.remove(); map.delete(id); } });
      empty.hidden = rows.length > 0; table.hidden = rows.length === 0;
      more.hidden = rows.length <= showN;
      moreTxt.textContent = "Mostrando " + slice.length + " de " + rows.length;
    }
    moreBtn.addEventListener("click", function () { showN += o.pageSize; update(); });

    function parse(c, node, d) {
      var raw = node.value;
      if (c.type === "num") {
        var n = Lg.parseNum(raw);
        if (n === null) return c.nullable ? null : 0;
        if (typeof n === "string") return undefined;
        return n;
      }
      if (c.type === "orden") {
        var t = raw.trim(); if (t === "") return null;
        return /^\d+$/.test(t) ? Number(t) : t;
      }
      if (c.type === "select" || c.type === "date" || c.type === "time" || c.type === "datetime") return raw;
      var s = raw.trim(); return c.upper ? s.toUpperCase() : s;
    }
    function cellOf(ev) {
      var td = ev.target.closest && ev.target.closest("td"); if (!td || !td.dataset.key) return null;
      var tr = td.parentElement, id = tr.dataset.id, c = colBy[td.dataset.key];
      return { td: td, tr: tr, id: id, c: c, d: byId.get(id), node: ev.target };
    }
    tbody.addEventListener("change", function (ev) {
      var x = cellOf(ev); if (!x || !x.d || x.c.type === "computed") return;
      var v = parse(x.c, x.node, x.d);
      if (v === undefined) { toast("Escriba un número en " + x.c.label + "."); update(true); return; }
      if (v === x.d[x.c.key] || (v === "" && x.d[x.c.key] == null)) return;
      o.onEdit(x.id, x.c.key, v, x.d);
    });
    tbody.addEventListener("focusin", function (ev) {
      var x = cellOf(ev); if (!x || !x.d || (x.c.type !== "num" && !x.c.show)) return;
      var v = x.d[x.c.key]; x.node.value = x.node._shown = (v == null || v === "") ? "" : x.c.type === "num" ? String(v).replace(".", ",") : String(v);
      x.node.select();
    });
    tbody.addEventListener("focusout", function (ev) {
      var x = cellOf(ev); if (!x || !x.d) return;
      if (x.c.show) { x.node.value = x.node._shown = disp(x.c, x.node.value); return; }
      if (x.c.type !== "num") return;
      var n = Lg.parseNum(x.node.value); if (typeof n === "number") x.node.value = fmtN(n, 6);
    });
    tbody.addEventListener("keydown", function (ev) {
      var x = cellOf(ev); if (!x) return;
      if (ev.key === "Enter" && ev.target.tagName === "INPUT") {
        ev.preventDefault(); var nx = x.tr.nextElementSibling; ev.target.blur();
        var tgt = nx && nx.querySelector('td[data-key="' + x.c.key + '"] input,td[data-key="' + x.c.key + '"] select');
        if (tgt) tgt.focus();
      } else if (ev.key === "Escape") { update(true); ev.target.blur(); }
    });
    tbody.addEventListener("click", function (ev) {
      var b = ev.target.closest && ev.target.closest("button.del"); if (!b) return;
      var id = b.closest("tr").dataset.id, d = byId.get(id); if (d && o.onDelete) o.onDelete(id, d);
    });
    return { update: update, el: wrap, resetPage: function () { showN = o.pageSize || Infinity; } };
  }

  /* ---------- tabla de solo lectura ---------- */
  function ReadTable(cols, opts) {
    opts = opts || {};
    var wrap = el("div", "tablewrap"); if (opts.maxH) wrap.style.maxHeight = opts.maxH;
    var table = el("table"), thead = el("thead"), tr = el("tr"), tbody = el("tbody");
    cols.forEach(function (c) { var th = el("th", c.align === "r" ? "r" : "", c.label); tr.appendChild(th); });
    thead.appendChild(tr); table.appendChild(thead); table.appendChild(tbody); wrap.appendChild(table);
    var empty = el("div", "empty", opts.emptyText || "Sin resultados."); wrap.appendChild(empty);
    var more = el("div", "more"), moreTxt = el("span"), moreBtn = el("button", "btn sm", "Mostrar más"); moreBtn.type = "button";
    more.appendChild(moreTxt); more.appendChild(moreBtn); wrap.appendChild(more);
    var limit = opts.pageSize || 200, rowsNow = [];
    function draw() {
      tbody.textContent = "";
      rowsNow.slice(0, limit).forEach(function (r) {
        var t = el("tr");
        cols.forEach(function (c) {
          var td = el("td", "ro" + (c.align === "r" ? " r num" : "") + (c.wrap ? " wrap" : "")), v = c.get(r);
          if (v instanceof Node) td.appendChild(v); else td.textContent = v == null ? "" : v;
          t.appendChild(td);
        });
        tbody.appendChild(t);
      });
      empty.hidden = rowsNow.length > 0; table.hidden = rowsNow.length === 0;
      more.hidden = rowsNow.length <= limit;
      moreTxt.textContent = "Mostrando " + Math.min(limit, rowsNow.length) + " de " + rowsNow.length;
    }
    moreBtn.addEventListener("click", function () { limit += opts.pageSize || 200; draw(); });
    return { el: wrap, update: function (rows) { rowsNow = rows; draw(); } };
  }
  function pill(text, kind) { return el("span", "pill " + kind, text); }
  function head(title, sub) {
    var h = el("div", "page-head"), d = el("div");
    d.appendChild(el("h1", null, title)); if (sub) d.appendChild(el("p", null, sub));
    h.appendChild(d); return { el: h, right: h };
  }
  function selectField(label, id, getOpts, getVal, setVal, allLabel) {
    var f = el("label", "field", label), s = el("select"); s.id = id; f.appendChild(s);
    var sig = "";
    function sync() {
      var opts = getOpts(), cur = getVal(), key = opts.join("\u0001") + "|" + allLabel;
      if (key !== sig) {
        s.textContent = "";
        var a = el("option", null, allLabel); a.value = ""; s.appendChild(a);
        opts.forEach(function (x) { var o = el("option", null, x); o.value = x; s.appendChild(o); });
        sig = key;
      }
      if (document.activeElement !== s) s.value = cur;
    }
    s.addEventListener("change", function () { setVal(s.value); renderCurrent(); });
    return { el: f, sync: sync };
  }
  function inputField(label, id, type, getVal, setVal, extra) {
    var f = el("label", "field", label), i = el("input"); i.type = type; i.id = id; if (extra) Object.keys(extra).forEach(function (k) { i.setAttribute(k, extra[k]); });
    f.appendChild(i);
    i.addEventListener("input", function () { setVal(i.value); renderCurrent(); });
    return { el: f, sync: function () { if (document.activeElement !== i) i.value = getVal(); }, input: i };
  }

  /* ---------- vistas ---------- */
  var views = {};

  views.inicio = function (root) {
    root.appendChild(head("Programación de granel", "Control de cargues, órdenes y descargues de VGR Italcol del Norte.").el);
    var tiles = el("div", "tiles"); root.appendChild(tiles);
    var tileEls = {};
    [["ord", "Órdenes registradas", ""], ["comp", "Órdenes completas", ""], ["veh", "Vehículos programados este mes", ""], ["av", "Avance general", "Llegados sobre pedidos"]].forEach(function (t) {
      var d = el("div", "tile"); d.appendChild(el("span", null, t[1])); var b = el("b", null, "0"); d.appendChild(b);
      if (t[2]) d.appendChild(el("small", null, t[2]));
      tiles.appendChild(d); tileEls[t[0]] = b;
    });
    var al = el("div", "panel"); al.appendChild(el("h2", null, "Requiere atención")); var ul = el("ul", "alerts"); al.appendChild(ul);
    root.appendChild(al);
    return {
      update: function () {
        var d = derived(), est = d.est, t = todayIso(), pre = t.slice(0, 7);
        tileEls.ord.textContent = fmtN(est.total);
        tileEls.comp.textContent = fmtN(est.completas + est.cerradas);
        tileEls.veh.textContent = fmtN(S.cargues.reduce(function (a, c) { return a + (c.fecha.slice(0, 7) === pre ? (Number(c.veh) || 0) : 0); }, 0));
        tileEls.av.textContent = Math.round(est.avance * 100) + "%";
        var por = {}; d.pend.forEach(function (x) { por[x.tipo] = (por[x.tipo] || 0) + x.cuantos; });
        var items = Lg.PEND_TIPOS.filter(function (t) { return por[t[0]]; }).map(function (t) { return [por[t[0]], t[1], t[2] === "info" ? "" : t[2], t[0]]; });
        ul.textContent = "";
        if (!items.length) ul.appendChild(el("li", "none", "No hay nada pendiente: todas las órdenes y descargues cuadran."));
        items.forEach(function (it) {
          var li = el("li"); li.appendChild(el("span", "n " + it[2], fmtN(it[0]))); li.appendChild(el("span", "t", it[1]));
          var b = el("button", "btn sm", "Ver"); b.type = "button";
          b.addEventListener("click", function () { S.pq = it[3]; S.pt = ""; location.hash = "pendientes"; });
          li.appendChild(b); ul.appendChild(li);
        });
      }
    };
  };

  /* ---------- Carjex: formato para facturar el ensacado ---------- */
  /* Tarifas y códigos de ítem de la hoja "Facturacion Carjex" del Excel; se editan en la pantalla y cambian según la negociación. */
  var CARJEX_BASE = {
    tarifas: [["Mula empacada en big bag completa", 470400], ["Mula empacada en bultos completa", 918400], ["Mula empacada 1/2 big bag", 248273],
      ["Mula empacada por unidad en bultos", 1094], ["Mula empacada 1/2 bultos y 1/2 big bags", 620000], ["Mula empacada por unidad en big bag", 11760]]
      .map(function (t, i) { return { id: "t" + i, caso: t[0], valor: t[1] }; }),
    items: [["76", "DESTILADO DE MAIZ (DDGS)", "DESTILADO"], ["38", "TORTA DE SOYA AMERICANA", "TORTA"], ["72", "GLUTEN DE MAIZ", "GLUTEN"], ["96", "SALVADO DE ARROZ IMPORTADO", "SALVADO"]]
      .map(function (t, i) { return { id: "i" + i, codigo: t[0], producto: t[1], palabra: t[2] }; })
  };
  function carjex() { var c = LST().carjex || {}; return { tarifas: c.tarifas || CARJEX_BASE.tarifas, items: c.items || CARJEX_BASE.items, lineas: c.lineas || [] }; }
  function guardarCarjex(p) { return saveListas({ carjex: Object.assign(carjex(), p) }); }
  function idNuevo() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function mesCarjex() { return S.jm || todayIso().slice(0, 7); }
  /* Al escribir la placa se completan, si están vacíos, fecha, PTM y producto del último descargue de esa placa. */
  function completarLinea(l) {
    var pl = Lg.normPlaca(l.placa), ult = null;
    S.descargues.forEach(function (d) { if (Lg.normPlaca(d.placa) === pl && (!ult || String(d.fechaDescargue) > String(ult.fechaDescargue))) ult = d; });
    if (!pl || !ult) return l;
    var art = String(ult.articulo || "").toUpperCase(), it = carjex().items.filter(function (x) { return x.palabra && art.indexOf(String(x.palabra).toUpperCase()) > -1; })[0];
    if (!l.ptm && ult.ptm) l.ptm = ult.ptm;
    if (!l.producto && it) { l.producto = it.producto; if (ult.fechaDescargue) l.fecha = ult.fechaDescargue; }
    return l;
  }
  var MESES3 = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  function fechaCorta(iso) { return +String(iso).slice(8, 10) + "-" + MESES3[+String(iso).slice(5, 7) - 1]; }
  function pesos(n) { return "$ " + fmtN(n, 0); }
  /* Una tabla por producto con las líneas del mes, como la hoja del Excel; null (y un aviso) si falta algo. */
  function gruposCarjex() {
    var c = carjex(), mes = mesCarjex(), ls = c.lineas.filter(function (l) { return String(l.fecha).slice(0, 7) === mes; });
    var sin = ls.filter(function (l) { return !c.items.some(function (i) { return i.producto === l.producto; }) || !(Number(l.valor) > 0); }).length;
    if (!ls.length) { toast("No hay líneas en " + mes + "."); return null; }
    if (sin) { toast("Hay " + sin + (sin === 1 ? " línea" : " líneas") + " sin producto o sin valor. Complétela" + (sin === 1 ? "" : "s") + " antes de descargar."); return null; }
    return c.items.map(function (it) {
      var mias = ls.filter(function (l) { return l.producto === it.producto; }).sort(function (a, b) { return a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0; });
      return { it: it, lineas: mias, total: mias.reduce(function (a, l) { return a + Number(l.valor); }, 0) };
    }).filter(function (g) { return g.lineas.length; });
  }
  var FILAS_MIN = 5;  /* cada tabla del formato trae al menos 5 filas, llenas o vacías */
  function formatoCarjex() {
    if (!window.XLSX) { toast("No cargó la librería de Excel. Recargue la página."); return; }
    var gs = gruposCarjex(); if (!gs) return;
    var aoa = [], merges = [];
    gs.forEach(function (g) {
      var ini = aoa.length + 2, n = Math.max(FILAS_MIN, g.lineas.length);
      aoa.push(["FECHA", "ITEM", "REFERENCIA", "PLACAS ", "PTM ", "VALOR ENSACADA"]);
      for (var k = 0; k < n; k++) { var l = g.lineas[k]; aoa.push(l ? [xd(l.fecha), Number(g.it.codigo) || g.it.codigo, g.it.producto, Lg.normPlaca(l.placa), Number(l.ptm) || l.ptm || "", Number(l.valor)] : []); }
      merges.push({ s: { r: aoa.length, c: 0 }, e: { r: aoa.length, c: 4 } });
      aoa.push(["GRAN TOTAL ", "", "", "", "", { t: "n", v: g.total, f: "SUM(F" + ini + ":F" + aoa.length + ")" }]); aoa.push([]);
    });
    var ws = XLSX.utils.aoa_to_sheet(aoa, { cellDates: true }), book = XLSX.utils.book_new();
    ws["!merges"] = merges; ws["!cols"] = [12, 8, 30, 10, 9, 16].map(function (w) { return { wch: w }; });
    Object.keys(ws).forEach(function (k) { var x = ws[k]; if (k[0] === "!") return; if (x.t === "d") x.z = "d-mmm"; if (k[0] === "F" && x.t === "n") x.z = '"$" #,##0'; });
    XLSX.utils.book_append_sheet(book, ws, "Facturacion Carjex");
    descargarXlsx("FACTURACION_CARJEX_" + mesCarjex() + ".xlsx", XLSX.write(book, { bookType: "xlsx", type: "array" }));
  }
  /* El formato se manda pegado en un correo: se copia como tabla con el mismo diseño (encabezado y total en rosado, bordes negros). */
  function copiarCarjex() {
    var gs = gruposCarjex(); if (!gs) return;
    function esc(t) { return String(t == null ? "" : t).replace(/&/g, "&amp;").replace(/</g, "&lt;"); }
    var b = "border:1px solid #000;padding:2px 6px;", rosa = "background:#DA9694;font-weight:bold;", html = "", texto = "";
    gs.forEach(function (g) {
      var n = Math.max(FILAS_MIN, g.lineas.length);
      html += '<table style="border-collapse:collapse;font:14px Calibri,Arial,sans-serif;width:640px"><tr>' + ["FECHA", "ITEM", "REFERENCIA", "PLACAS", "PTM", "VALOR ENSACADA"].map(function (h) { return '<td style="' + b + rosa + '">' + h + "</td>"; }).join("") + "</tr>";
      texto += "FECHA\tITEM\tREFERENCIA\tPLACAS\tPTM\tVALOR ENSACADA\n";
      for (var k = 0; k < n; k++) {
        var l = g.lineas[k];
        html += "<tr>" + (l ? [[fechaCorta(l.fecha), "right"], [g.it.codigo, "right"], [g.it.producto, "left"], [Lg.normPlaca(l.placa), "left"], [l.ptm, "right"], [pesos(l.valor), "right"]].map(function (c) { return '<td style="' + b + "text-align:" + c[1] + '">' + esc(c[0]) + "</td>"; }).join("") : Array(7).join('<td style="' + b + '">&nbsp;</td>')) + "</tr>";
        if (l) texto += [fechaCorta(l.fecha), g.it.codigo, g.it.producto, Lg.normPlaca(l.placa), l.ptm || "", pesos(l.valor)].join("\t") + "\n";
      }
      html += '<tr><td colspan="5" style="' + b + rosa + 'text-align:center">GRAN TOTAL</td><td style="' + b + rosa + 'text-align:right">' + pesos(g.total) + "</td></tr></table><br>";
      texto += "GRAN TOTAL\t\t\t\t\t" + pesos(g.total) + "\n\n";
    });
    var ok = function () { toast("Copiado. Péguelo en el correo."); }, mal = function () { toast("No se pudo copiar. Use Descargar formato."); };
    if (!navigator.clipboard || !window.ClipboardItem) { mal(); return; }
    navigator.clipboard.write([new ClipboardItem({ "text/html": new Blob([html], { type: "text/html" }), "text/plain": new Blob([texto], { type: "text/plain" }) })]).then(ok, mal);
  }
  views.carjex = function (root) {
    root.appendChild(head("Carjex", "Escriba cada mula que se ensacó: producto, placa y el caso. El valor sale de la tarifa y se puede cambiar. La factura se manda al día siguiente de la labor.").el);
    var tools = el("div", "tools"), mf = el("label", "field", "Mes"), mi = el("input"), add = el("button", "btn primary", "+ Línea"), dl = el("button", "btn", "Descargar formato"), cp = el("button", "btn", "Copiar para el correo"), tot = el("span");
    mi.type = "month"; mf.appendChild(mi); add.type = "button"; dl.type = "button"; cp.type = "button";
    tools.appendChild(mf); tools.appendChild(add); tools.appendChild(dl); tools.appendChild(cp); tools.appendChild(el("span", "grow")); tools.appendChild(tot); root.appendChild(tools);
    mi.addEventListener("change", function () { S.jm = mi.value; renderCurrent(true); });
    dl.addEventListener("click", formatoCarjex); cp.addEventListener("click", copiarCarjex);
    add.addEventListener("click", function () {
      if (S.ro) { toast("Está en modo lectura."); return; }
      var c = carjex(), mes = mesCarjex(), hoy = todayIso();
      guardarCarjex({ lineas: c.lineas.concat({ id: idNuevo(), fecha: hoy.slice(0, 7) === mes ? hoy : mes + "-01", producto: "", placa: "", ptm: "", caso: "", valor: 0 }) }); toast("Línea nueva.");
    });
    function conLinea(id, fn) { var c = carjex(); guardarCarjex({ lineas: c.lineas.map(function (l) { return l.id === id ? fn(Object.assign({}, l)) : l; }) }); }
    var grid = Grid({
      id: "carjex", host: root, pageSize: 200, maxH: "50vh", emptyText: "No hay líneas en este mes. Use + Línea.",
      cols: [
        { key: "fecha", label: "Fecha", type: "date", w: 140 },
        { key: "producto", label: "Producto", type: "select", opts: function () { return carjex().items.map(function (i) { return i.producto; }); }, w: 230 },
        { key: "item", label: "Ítem", type: "computed", w: 60, render: function (d, node) { var i = carjex().items.filter(function (x) { return x.producto === d.producto; })[0]; node.textContent = i ? i.codigo : ""; } },
        { key: "placa", label: "Placa", type: "text", upper: true, w: 100 },
        { key: "ptm", label: "PTM", type: "text", w: 90 },
        { key: "caso", label: "Caso", type: "select", opts: function () { return carjex().tarifas.map(function (t) { return t.caso; }); }, w: 290 },
        { key: "valor", label: "Valor ensacada", type: "num", w: 130, cls: function (d) { return !(Number(d.valor) > 0) ? "bad" : ""; } }
      ],
      getRows: function () {
        var mes = mesCarjex(); return carjex().lineas.filter(function (l) { return String(l.fecha).slice(0, 7) === mes; })
          .sort(function (a, b) { return a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0; }).map(function (l) { return { id: l.id, d: l }; });
      },
      onEdit: function (id, key, val) {
        conLinea(id, function (l) {
          l[key] = val;
          if (key === "caso") { var t = carjex().tarifas.filter(function (x) { return x.caso === val; })[0]; if (t) l.valor = t.valor; }
          if (key === "placa") { l = completarLinea(l); if (l.fecha.slice(0, 7) !== mesCarjex()) { S.jm = l.fecha.slice(0, 7); toast("La fecha salió del descargue de esa placa (" + Lg.ddmmyyyy(l.fecha) + "): se muestra ese mes."); } }
          return l;
        });
      },
      onDelete: function (id) {
        var c = carjex(), prev = c.lineas.filter(function (l) { return l.id === id; })[0];
        guardarCarjex({ lineas: c.lineas.filter(function (l) { return l.id !== id; }) });
        toast("Línea eliminada.", "Deshacer", function () { guardarCarjex({ lineas: carjex().lineas.concat(prev) }); });
      }
    });
    function tablaAjustes(titulo, ayuda, campo, cols, nuevo) {
      var barra = el("div", "tools"), b = el("button", "btn sm", "+ Agregar"); b.type = "button";
      root.appendChild(el("h2", "sub", titulo)); barra.appendChild(b); barra.appendChild(el("span", "help", ayuda)); root.appendChild(barra);
      b.addEventListener("click", function () { var p = {}; p[campo] = carjex()[campo].concat(nuevo()); guardarCarjex(p); });
      return Grid({
        id: "carjex-" + campo, host: root, maxH: "40vh", emptyText: "Sin filas.", cols: cols,
        getRows: function () { return carjex()[campo].map(function (x) { return { id: x.id, d: x }; }); },
        onEdit: function (id, key, val) { var p = {}; p[campo] = carjex()[campo].map(function (x) { if (x.id !== id) return x; var y = Object.assign({}, x); y[key] = val; return y; }); guardarCarjex(p); },
        onDelete: function (id) { var p = {}; p[campo] = carjex()[campo].filter(function (x) { return x.id !== id; }); guardarCarjex(p); }
      });
    }
    var gt = tablaAjustes("Tarifas", "Un cambio de tarifa no altera las líneas ya escritas: cada línea guarda su valor.", "tarifas",
      [{ key: "caso", label: "Caso", type: "text", w: 340 }, { key: "valor", label: "Valor", type: "num", w: 130 }], function () { return { id: idNuevo(), caso: "", valor: 0 }; });
    var gi = tablaAjustes("Productos y códigos de ítem", "El código es la referencia del ERP. La palabra identifica el artículo en Descargues para completar el producto al escribir la placa.", "items",
      [{ key: "codigo", label: "Ítem", type: "text", w: 80 }, { key: "producto", label: "Producto (REFERENCIA)", type: "text", w: 280 }, { key: "palabra", label: "Palabra en Descargues", type: "text", upper: true, w: 180 }],
      function () { return { id: idNuevo(), codigo: "", producto: "", palabra: "" }; });
    return { update: function (force) {
      if (document.activeElement !== mi) mi.value = mesCarjex();
      var mes = mesCarjex(), ls = carjex().lineas.filter(function (l) { return String(l.fecha).slice(0, 7) === mes; });
      tot.textContent = ls.length + (ls.length === 1 ? " línea" : " líneas") + " · total " + fmtN(ls.reduce(function (a, l) { return a + (Number(l.valor) || 0); }, 0)) + " pesos";
      grid.update(force); gt.update(force); gi.update(force);
    } };
  };

  views.pendientes = function (root) {
    root.appendChild(head("Pendientes", "Lo que falta resolver y por qué. Se calcula con los datos de ahora: cuando un caso se resuelve, desaparece solo.").el);
    var tools = el("div", "tools"), search = el("input", "search"), cnt = el("span"), chips = el("div", "chips"), sig = "";
    search.type = "search"; search.placeholder = "Buscar un caso"; search.setAttribute("aria-label", "Buscar en pendientes");
    tools.appendChild(search); tools.appendChild(el("span", "grow")); tools.appendChild(cnt); root.appendChild(tools); root.appendChild(chips);
    search.addEventListener("input", function () { S.pt = search.value; renderCurrent(); });
    var nombre = {}, unidad = {}; Lg.PEND_TIPOS.forEach(function (t) { nombre[t[0]] = t[1]; unidad[t[0]] = t; });
    var rt = ReadTable([
      { label: "Tipo", get: function (r) { return pill(nombre[r.tipo], r.nivel); } },
      { label: "Caso", wrap: true, get: function (r) { return r.titulo; } },
      { label: "Cantidad", align: "r", get: function (r) { return fmtN(r.cuantos) + " " + unidad[r.tipo][r.cuantos === 1 ? 3 : 4]; } },
      { label: "Motivo", wrap: true, get: function (r) { return r.motivo; } },
      { label: "", get: function (r) {
        var w = el("div", "acts-row"), b = el("button", "btn sm", "Ver"); b.type = "button"; b.addEventListener("click", function () { irA(r.ir); }); w.appendChild(b);
        if (r.accion) { var a = el("button", "btn sm primary", r.accion.texto); a.type = "button"; a.addEventListener("click", function () { confirmarSaldo(r.accion.clave); }); w.appendChild(a); }
        return w; } }
    ], { maxH: "66vh", pageSize: 100, emptyText: "No hay pendientes en esta vista." });
    root.appendChild(rt.el);
    return {
      update: function () {
        var todos = derived().pend, cuenta = {};
        todos.forEach(function (x) { cuenta[x.tipo] = (cuenta[x.tipo] || 0) + x.cuantos; });
        var firma = JSON.stringify(cuenta) + "|" + S.pq;
        if (firma !== sig) {
          sig = firma; chips.textContent = "";
          [["", "Todos"]].concat(Lg.PEND_TIPOS.filter(function (t) { return cuenta[t[0]]; }).map(function (t) { return [t[0], t[1] + " (" + cuenta[t[0]] + ")"]; })).forEach(function (c) {
            var b = el("button", "chip", c[1]); b.type = "button"; b.setAttribute("aria-pressed", S.pq === c[0] ? "true" : "false");
            b.addEventListener("click", function () { S.pq = c[0]; renderCurrent(); }); chips.appendChild(b);
          });
        }
        if (document.activeElement !== search) search.value = S.pt;
        var q = S.pt.trim().toLowerCase(), ver = todos.filter(function (x) { return (!S.pq || x.tipo === S.pq) && (!q || (x.titulo + " " + x.motivo + " " + nombre[x.tipo]).toLowerCase().indexOf(q) > -1); });
        cnt.textContent = todos.length ? fmtN(ver.length) + " de " + fmtN(todos.length) + " casos" : "Sin pendientes";
        rt.update(ver);
      }
    };
  };

  views.cargues = function (root) {
    root.appendChild(head("Cargues", "En cada fila escriba la orden y los vehículos: transportadora, producto, lote y puerto salen de la orden, y los kilos se calculan solos (vehículos × kilos por vehículo). Si no son carros completos, escriba encima los kilos reales.").el);
    var bar = el("div", "weekbar"), left = el("div", "tools"), lbl = el("div", "lbl");
    var prev = el("button", "btn", "Semana anterior"), next = el("button", "btn", "Semana siguiente"), hoy = el("button", "btn", "Esta semana");
    [prev, next, hoy].forEach(function (b) { b.type = "button"; });
    var wf = el("label", "field", "Lunes de la semana"), wi = el("input"); wi.type = "date"; wf.appendChild(wi);
    left.appendChild(prev); left.appendChild(wf); left.appendChild(next); left.appendChild(hoy);
    bar.appendChild(left); bar.appendChild(lbl); root.appendChild(bar);
    function setWeek(iso) { if (!iso) return; S.week = Lg.mondayOf(iso); renderCurrent(); }
    prev.addEventListener("click", function () { setWeek(Lg.addDays(S.week, -7)); });
    next.addEventListener("click", function () { setWeek(Lg.addDays(S.week, 7)); });
    hoy.addEventListener("click", function () { setWeek(todayIso()); });
    wi.addEventListener("change", function () { setWeek(wi.value); });

    var days = [];
    for (var k = 0; k < 6; k++) (function (k) {
      var sec = el("div", "daysec"), hd = el("div", "dayhead"), h3 = el("h3"), tot = el("span", "tot"), add = el("button", "btn sm", "+ Fila");
      add.type = "button"; hd.appendChild(h3); hd.appendChild(add); hd.appendChild(tot); sec.appendChild(hd); root.appendChild(sec);
      function iso() { return Lg.addDays(S.week, k); }
      var grid = Grid({
        id: "cargues", host: sec, emptyText: "Sin cargues este día. Use + Fila para agregar uno.",
        cols: [
          { key: "veh", label: "Veh.", type: "num", w: 64 },
          { key: "kilos", label: "Kilos", type: "num", w: 100 },
          { key: "transportadora", label: "Transportadora", type: "select", opts: function () { return LST().transportadoras; }, w: 150, cls: function (d) { return !d.transportadora ? "bad" : ""; } },
          { key: "producto", label: "Producto", type: "select", opts: function () { return LST().productos; }, w: 120 },
          { key: "orden", label: "Orden", type: "orden", list: "dl-orden", w: 90, cls: function (d) { return ordenNoRegistrada(d) ? "bad" : ""; } },
          { key: "lote", label: "Lote", type: "text", w: 140 },
          { key: "puerto", label: "Puerto", type: "select", opts: function () { return LST().puertos; }, w: 240 },
          { key: "cumplimiento", label: "Cumplimiento", type: "text", w: 220 }
        ],
        getRows: function () { var f = iso(); return S.cargues.filter(function (c) { return c.fecha === f; }).map(function (c) { return { id: c.id, d: c }; }); },
        onEdit: function (id, key, val, d) {
          var p = {}; p[key] = val;
          if (key === "veh") { if (!d.kilosManual) p.kilos = val * kpv(); }
          if (key === "kilos") p.kilosManual = val !== (Number(d.veh) || 0) * kpv();
          /* Al escribir la orden, el resto sale de ella; si no está registrada, se llena cuando la registren. */
          if (key === "orden") Object.assign(p, Lg.datosCargue(val, S.ordenes, S.cargues, LST().productos) || {});
          patch("cargues", id, p);
        },
        onDelete: function (id, d) { removeRow("cargues", id, d); }
      });
      add.addEventListener("click", function () {
        create("cargues", { fecha: iso(), veh: 1, kilos: kpv(), kilosManual: false, transportadora: "", producto: "", orden: null, lote: "", puerto: "", cumplimiento: "" });
      });
      days.push({ sec: sec, h3: h3, tot: tot, grid: grid, iso: iso });
    })(k);

    return {
      update: function (force) {
        var f = S.week, t = todayIso(), tv = 0, tk = 0;
        if (document.activeElement !== wi) wi.value = f;
        days.forEach(function (d) {
          var iso = d.iso(), rows = S.cargues.filter(function (c) { return c.fecha === iso; });
          var v = rows.reduce(function (a, c) { return a + (Number(c.veh) || 0); }, 0), kg = rows.reduce(function (a, c) { return a + (Number(c.kilos) || 0); }, 0);
          tv += v; tk += kg;
          d.h3.textContent = Lg.dayName(iso) + " · " + Lg.ddmmyyyy(iso);
          d.tot.textContent = fmtN(v) + " veh. · " + fmtN(kg) + " kg";
          d.sec.classList.toggle("today", iso === t);
          d.grid.update(force);
        });
        lbl.textContent = "Semana " + Lg.isoWeek(f) + " · del " + Lg.ddmmyyyy(f) + " al " + Lg.ddmmyyyy(Lg.addDays(f, 5)) + " · " + fmtN(tv) + " veh. · " + fmtN(tk) + " kg";
      }
    };
  };

  views.consulta = function (root) {
    root.appendChild(head("Consulta de cargues", "Elija los filtros y la lista se acomoda sola. Deje en blanco lo que no quiera filtrar.").el);
    var f = el("div", "filters"); root.appendChild(f);
    var fd = inputField("Desde", "q-desde", "date", function () { return S.fq.desde; }, function (v) { S.fq.desde = v; });
    var fh = inputField("Hasta", "q-hasta", "date", function () { return S.fq.hasta; }, function (v) { S.fq.hasta = v; });
    var ft = selectField("Transportadora", "q-transp", function () { return LST().transportadoras; }, function () { return S.fq.transp; }, function (v) { S.fq.transp = v; }, "TODOS");
    var fp = selectField("Producto", "q-prod", function () { return LST().productos; }, function () { return S.fq.prod; }, function (v) { S.fq.prod = v; }, "TODOS");
    var fo = inputField("Orden", "q-orden", "text", function () { return S.fq.orden; }, function (v) { S.fq.orden = v; }, { inputmode: "numeric", placeholder: "Ej. 3150" });
    var fu = selectField("Puerto", "q-puerto", function () { return LST().puertos; }, function () { return S.fq.puerto; }, function (v) { S.fq.puerto = v; }, "TODOS");
    var fs = [fd, fh, ft, fp, fo, fu]; fs.forEach(function (x) { f.appendChild(x.el); });
    var tiles = el("div", "tiles"), t1 = el("div", "tile"), t2 = el("div", "tile"), t3 = el("div", "tile");
    [[t1, "Vehículos"], [t2, "Kilos"], [t3, "Cargues"]].forEach(function (p) { p[0].appendChild(el("span", null, p[1])); p[0].appendChild(el("b", null, "0")); tiles.appendChild(p[0]); });
    root.appendChild(tiles);
    var rt = ReadTable([
      { label: "Fecha", get: function (r) { return Lg.ddmmyyyy(r.fecha); } },
      { label: "Día", get: function (r) { return Lg.dayName(r.fecha); } },
      { label: "Veh.", align: "r", get: function (r) { return fmtN(r.veh); } },
      { label: "Kilos", align: "r", get: function (r) { return fmtN(r.kilos); } },
      { label: "Transportadora", get: function (r) { return r.transportadora; } },
      { label: "Producto", get: function (r) { return r.producto; } },
      { label: "Orden", get: function (r) { return r.orden == null ? "" : String(r.orden); } },
      { label: "Motonave", get: function (r) { var o = derived().ordMap.get(r.orden); return o ? o.motonave : (r.orden == null || r.orden === "" ? "" : pill("NO REGISTRADA", "bad")); } },
      { label: "Lote", get: function (r) { return r.lote; } },
      { label: "Puerto", get: function (r) { return r.puerto; } },
      { label: "Cumplimiento", get: function (r) { return r.cumplimiento; } }
    ], { maxH: "62vh", emptyText: "Ningún cargue coincide con los filtros." });
    root.appendChild(rt.el);
    return {
      update: function () {
        fs.forEach(function (x) { x.sync(); });
        var q = S.fq, on = q.orden.trim();
        var rows = S.cargues.filter(function (c) {
          return (!q.desde || c.fecha >= q.desde) && (!q.hasta || c.fecha <= q.hasta) &&
            (!q.transp || c.transportadora === q.transp) && (!q.prod || c.producto === q.prod) && (!q.puerto || c.puerto === q.puerto) &&
            (!on || String(c.orden == null ? "" : c.orden) === on);
        }).sort(function (a, b) { return a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : a.ord - b.ord; });
        t1.lastChild.textContent = fmtN(rows.reduce(function (a, c) { return a + (Number(c.veh) || 0); }, 0));
        t2.lastChild.textContent = fmtN(rows.reduce(function (a, c) { return a + (Number(c.kilos) || 0); }, 0));
        t3.lastChild.textContent = fmtN(rows.length);
        rt.update(rows);
      }
    };
  };

  views.ordenes = function (root) {
    root.appendChild(head("Órdenes", "Registre cada orden con su motonave y kilos. Con estos datos se asignan solos los descargues.").el);
    var tools = el("div", "tools"), search = el("input", "search"), add = el("button", "btn primary", "+ Orden"), cnt = el("span");
    var img = el("button", "btn", "Leer orden desde imagen"), fi = el("input");
    search.type = "search"; search.placeholder = "Buscar orden, motonave, transportadora…"; search.setAttribute("aria-label", "Buscar en órdenes"); add.type = "button";
    img.type = "button"; img.title = "También puede pegar la captura con Ctrl + V"; fi.type = "file"; fi.accept = "image/*"; fi.hidden = true;
    img.addEventListener("click", function () { fi.click(); });
    fi.addEventListener("change", function () { var f = fi.files[0]; fi.value = ""; if (f) leerOrden(f); });
    tools.appendChild(search); tools.appendChild(add); tools.appendChild(img); tools.appendChild(fi); tools.appendChild(el("span", "grow")); tools.appendChild(cnt); root.appendChild(tools);
    search.addEventListener("input", function () { S.oq = search.value; grid.resetPage(); renderCurrent(); });
    add.addEventListener("click", function () {
      create("ordenes", { orden: null, puerto: "", producto: "", motonave: "", bl: "", importacion: "", transportadora: "", kilos: 0, vehiculos: 0, obs: "" });
      toast("Fila nueva al final de la tabla.");
    });
    var grid = Grid({
      id: "ordenes", host: root, pageSize: 100, maxH: "66vh", emptyText: "No hay órdenes que coincidan.",
      cols: [
        { key: "orden", label: "Orden", type: "orden", w: 80 },
        { key: "puerto", label: "Puerto", type: "select", opts: function () { return LST().puertos; }, w: 240 },
        { key: "producto", label: "Producto", type: "select", opts: function () { return LST().productos; }, w: 120 },
        { key: "motonave", label: "Motonave", type: "text", w: 150 },
        { key: "bl", label: "BL", type: "text", w: 60 },
        { key: "importacion", label: "Importación", type: "text", w: 110 },
        { key: "transportadora", label: "Transportadora", type: "select", opts: function () { return LST().transportadoras; }, w: 150 },
        { key: "kilos", label: "Kilos orden", type: "num", w: 100 },
        { key: "vehiculos", label: "Vehículos", type: "num", w: 80 },
        { key: "obs", label: "Observaciones", type: "text", w: 260 }
      ],
      getRows: function () {
        var q = S.oq.trim().toLowerCase();
        return S.ordenes.filter(function (o) {
          return !q || [o.orden, o.puerto, o.producto, o.motonave, o.bl, o.importacion, o.transportadora, o.obs].join(" ").toLowerCase().indexOf(q) > -1;
        }).map(function (o) { return { id: o.id, d: o }; });
      },
      onEdit: function (id, key, val, d) {
        var p = {}; p[key] = val;
        if (key === "vehiculos" && (!d.kilos || d.kilos === (Number(d.vehiculos) || 0) * kpv())) p.kilos = val * kpv();
        var o = Object.assign({}, d, p), clave = ["orden", "puerto", "motonave", "bl", "transportadora", "vehiculos"];
        patch("ordenes", id, p).then(function () {
          /* Con los datos clave completos, decir qué pasó con sus carros (igual que al guardar desde imagen). */
          if (clave.indexOf(key) > -1 && clave.every(function (k) { return o[k] != null && o[k] !== "" && o[k] !== 0; })) avisoOrden("Orden " + o.orden + ": ", o.orden);
        });
      },
      onDelete: function (id, d) { removeRow("ordenes", id, d); }
    });
    return { update: function (force) { if (document.activeElement !== search) search.value = S.oq; cnt.textContent = fmtN(S.ordenes.length) + " órdenes"; grid.update(force); } };
  };

  views.descargues = function (root) {
    root.appendChild(head("Descargues", "Carros recibidos. La orden (RIP) se asigna sola según puerto, motonave, BL y transportadora, por fecha de salida y respetando los vehículos de cada orden.").el);
    var f = el("div", "filters"); root.appendChild(f);
    var fq = el("label", "field", "Buscar"), si = el("input"); si.type = "search"; si.placeholder = "Placa, cédula, conductor, motonave…"; fq.appendChild(si);
    var fe = selectField("Orden asignada", "d-estado", function () { return ["SIN ORDEN", "EXCEDE ORDEN"]; }, function () { return S.dq.estado; }, function (v) { S.dq.estado = v; grid.resetPage(); }, "Todas");
    var fu = selectField("Puerto", "d-puerto", function () { return LST().puertos; }, function () { return S.dq.puerto; }, function (v) { S.dq.puerto = v; grid.resetPage(); }, "Todos");
    var ob = el("button", "btn", "Recientes primero"); ob.type = "button";
    var add = el("button", "btn primary", "+ Descargue"); add.type = "button";
    var rp = el("button", "btn", "Reportes de puertos"); rp.type = "button"; rp.addEventListener("click", dialogoReportes);
    f.appendChild(fq); f.appendChild(fe.el); f.appendChild(fu.el); f.appendChild(ob); f.appendChild(add); f.appendChild(rp);
    si.addEventListener("input", function () { S.dq.q = si.value; grid.resetPage(); renderCurrent(); });
    ob.addEventListener("click", function () { S.dq.recientes = !S.dq.recientes; renderCurrent(); });
    add.addEventListener("click", function () {
      create("descargues", { ptm: "", tis: "", puerto: "", salida: "", placa: "", turno: null, fechaDescargue: todayIso(), hora: "", peso: 0, articulo: "", transportadora: "", motonave: "", bl: "", remesa: "", conductor: "" });
      S.dq.recientes = true; S.dq.q = ""; S.dq.estado = ""; S.dq.puerto = ""; toast("Fila nueva al inicio de la tabla.");
    });
    var info = el("div", "help"); root.appendChild(info);
    var grid = Grid({
      id: "descargues", host: root, pageSize: 80, maxH: "64vh", emptyText: "No hay descargues que coincidan.",
      cols: [
        { key: "_rip", label: "Orden (RIP)", type: "computed", w: 120, render: function (d, node) {
            var v = derived().rip.get(d.id); node.textContent = "";
            if (v === "" || v == null) return;
            node.appendChild(typeof v === "number" ? pill(String(v), "num") : pill(v, v === "SIN ORDEN" ? "bad" : "warn"));
          } },
        { key: "ptm", label: "PTM", type: "text", w: 70 },
        { key: "tis", label: "TIS", type: "text", w: 70 },
        { key: "puerto", label: "Puerto", type: "text", list: "dl-puerto", w: 230 },
        { key: "salida", label: "Salida de puerto", type: "datetime", w: 170 },
        { key: "placa", label: "Placa", type: "text", upper: true, w: 90 },
        { key: "turno", label: "Turno", type: "num", nullable: true, w: 60 },
        { key: "fechaDescargue", label: "F. descargue", type: "date", w: 140 },
        { key: "hora", label: "Hora", type: "time", w: 100 },
        { key: "peso", label: "Peso", type: "num", w: 90 },
        { key: "articulo", label: "Artículo", type: "text", w: 190 },
        { key: "transportadora", label: "Transportadora", type: "text", list: "dl-equiv", w: 130, show: function (v) { return Lg.normTransp(LST().equivalencias, v); } },
        { key: "motonave", label: "Motonave", type: "text", w: 170 },
        { key: "bl", label: "BL", type: "text", w: 60 },
        { key: "remesa", label: "Remesa", type: "text", w: 100 },
        { key: "cc", label: "C.C. conductor", type: "text", w: 120, cls: function (d) { return d.cc && !conductores()[d.cc] ? "bad" : ""; } },
        { key: "conductor", label: "Conductor", type: "text", w: 240 }
      ].concat([[COND_COLS, "_c_", function (d) { return conductores()[d.cc] || {}; }], [VEH_COLS, "_v_", vehiculoDe]].reduce(function (a, g) {
        /* Se leen de Conductores (con la cédula del descargue) y de Vehículos (con su placa): si el dato cambia allá, se ve cambiado aquí. */
        return a.concat(g[0].map(function (c) {
          return { key: g[1] + c[0], label: c[1], type: "computed", w: c[2] === "date" ? 110 : 100,
            cls: c[3] ? function (d) { return vencido(g[2](d)[c[0]]) ? "bad" : ""; } : null,
            render: function (d, node) { var v = g[2](d)[c[0]] || ""; node.textContent = c[2] === "date" ? (Lg.ddmmyyyy(v) || v) : v; } };
        }));
      }, [])),
      getRows: function () {
        var q = S.dq.q.trim().toLowerCase(), rip = derived().rip;
        var rows = S.descargues.filter(function (d) {
          if (S.dq.estado && rip.get(d.id) !== S.dq.estado) return false;
          if (S.dq.puerto && String(d.puerto).replace(/ /g, "").toUpperCase() !== S.dq.puerto.replace(/ /g, "").toUpperCase()) return false;
          return !q || [d.placa, d.cc, d.conductor, d.motonave, d.transportadora, Lg.normTransp(LST().equivalencias, d.transportadora), d.articulo, d.bl, d.remesa, rip.get(d.id)].join(" ").toLowerCase().indexOf(q) > -1;
        });
        if (S.dq.recientes) rows = rows.slice().reverse();
        return rows.map(function (d) { return { id: d.id, d: d }; });
      },
      onEdit: function (id, key, val) {
        var p = {}; p[key] = val;
        if (key === "cc") {
          p.cc = window.ExcelImport.cedula(val) || String(val || "").trim();
          var c = conductores()[p.cc];
          if (c && c.nombre) p.conductor = c.nombre;
          else if (p.cc) toast("La cédula " + p.cc + " no está en Conductores. Cárguela desde un Excel en Conductores.");
        }
        patch("descargues", id, p);
      },
      onDelete: function (id, d) { removeRow("descargues", id, d); }
    });
    return {
      update: function (force) {
        if (document.activeElement !== si) si.value = S.dq.q;
        fe.sync(); fu.sync(); ob.textContent = S.dq.recientes ? "Recientes primero" : "Antiguos primero";
        var sin = 0, exc = 0; derived().rip.forEach(function (v) { if (v === "SIN ORDEN") sin++; else if (v === "EXCEDE ORDEN") exc++; });
        info.textContent = fmtN(S.descargues.length) + " descargues · " + sin + " sin orden · " + exc + " exceden su orden";
        grid.update(force);
      }
    };
  };

  /* ---------- conductores: se cargan desde Excel y se consultan por cédula en Descargues ---------- */
  /* Del conductor (por cédula) y del vehículo (por la placa del descargue): [campo, título, tipo, vence]. */
  var COND_COLS = [["nacimiento", "Nacimiento", "date"], ["sangre", "Tipo de sangre", "text"], ["licencia", "Vto licencia", "date", 1], ["arl", "Vto ARL", "date", 1], ["celular", "Celular", "text"]];
  var VEH_COLS = [["soat", "Vto SOAT", "date", 1], ["tecno", "Vto tecnomecánica", "date", 1], ["marca", "Marca", "text"], ["modelo", "Modelo", "text"], ["color", "Color", "text"]];
  function conductores() { return LST().conductores || {}; }
  function vehiculos() { return LST().vehiculos || {}; }
  function vehiculoDe(d) { return vehiculos()[Lg.normPlaca(d.placa)] || {}; }
  function vencido(v) { return /^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) && v < todayIso(); }
  function guardarConductores(obj) { return saveListas({ conductores: obj }); }
  views.conductores = function (root) {
    root.appendChild(head("Conductores", "Cargue Excel con la columna C.C conductor (el de descargues o el mensual): los conductores se suman a esta lista y, si la cédula ya existe, se actualizan sus datos. En Descargues basta escribir la cédula. Los vencimientos ya pasados salen en rojo.").el);
    var tools = el("div", "tools"), search = el("input", "search"), imp = el("button", "btn primary", "Agregar Excel de conductores"), fi = el("input"), cnt = el("span");
    search.type = "search"; search.placeholder = "Buscar cédula, nombre, placa…"; search.setAttribute("aria-label", "Buscar conductores y vehículos");
    imp.type = "button"; fi.type = "file"; fi.accept = ".xlsx,.xlsm,.xls"; fi.hidden = true;
    tools.appendChild(search); tools.appendChild(imp); tools.appendChild(fi); tools.appendChild(el("span", "grow")); tools.appendChild(cnt); root.appendChild(tools);
    search.addEventListener("input", function () { S.cq = search.value; grid.resetPage(); renderCurrent(); });
    imp.addEventListener("click", function () { if (S.ro) { toast("Está en modo lectura."); return; } fi.click(); });
    fi.addEventListener("change", function () {
      var f = fi.files[0]; fi.value = ""; if (!f) return;
      f.arrayBuffer().then(function (buf) {
        var r = window.ExcelImport.parseConductores(window.XLSX, buf), obj = Object.assign({}, conductores()), vh = Object.assign({}, vehiculos()), nuevos = 0, act = 0;
        r.conductores.forEach(function (c) { if (obj[c.cc]) act++; else nuevos++; obj[c.cc] = window.ExcelImport.unirConductor(obj[c.cc], c); });
        r.vehiculos.forEach(function (v) { vh[v.placa] = window.ExcelImport.unirConductor(vh[v.placa], v); });
        return saveListas({ conductores: obj, vehiculos: vh }).then(function () {
          toast(f.name + ": " + nuevos + (nuevos === 1 ? " conductor nuevo" : " conductores nuevos") + " y " + act + " actualizados" + (r.errores ? "; " + r.errores + " filas con error (#REF!) no se leyeron." : "."));
        });
      }).catch(function (e) { toast((e && e.message) || "No se pudo leer el Excel."); });
    });
    var grid = Grid({
      id: "conductores", host: root, pageSize: 100, maxH: "66vh", emptyText: "No hay conductores. Use Agregar Excel de conductores.",
      cols: [{ key: "cc", label: "C.C. conductor", type: "text", w: 120 }, { key: "nombre", label: "Nombre", type: "text", upper: true, w: 240 }].concat(
        COND_COLS.map(function (c) { return { key: c[0], label: c[1], type: c[2], w: c[2] === "date" ? 140 : 110, cls: c[3] ? function (d) { return vencido(d[c[0]]) ? "bad" : ""; } : null }; })),
      getRows: function () {
        var o = conductores();
        return Object.keys(o).sort(function (a, b) { return String(o[a].nombre || "").localeCompare(String(o[b].nombre || "")); })
          .filter(function (k) { var c = o[k], q = S.cq.trim().toLowerCase(); return !q || [c.cc, c.nombre, c.celular].join(" ").toLowerCase().indexOf(q) > -1; })
          .map(function (k) { return { id: k, d: o[k] }; });
      },
      onEdit: function (id, key, val) {
        var obj = Object.assign({}, conductores()), c = Object.assign({}, obj[id]);
        if (key === "cc") {
          var nc = window.ExcelImport.cedula(val); if (!nc) { toast("Escriba una cédula válida (solo números)."); renderCurrent(true); return; }
          if (nc !== id && obj[nc]) { toast("La cédula " + nc + " ya está en la lista."); renderCurrent(true); return; }
          delete obj[id]; c.cc = nc; obj[nc] = c;
        } else { c[key] = val; obj[id] = c; }
        guardarConductores(obj);
      },
      onDelete: function (id) {
        var obj = Object.assign({}, conductores()), prev = obj[id]; delete obj[id]; guardarConductores(obj);
        toast("Conductor eliminado.", "Deshacer", function () { var b = Object.assign({}, conductores()); b[id] = prev; guardarConductores(b); });
      }
    });
    var hv = el("h2", "sub", "Vehículos"); root.appendChild(hv);
    var gv = Grid({
      id: "vehiculos", host: root, pageSize: 100, maxH: "50vh", emptyText: "No hay vehículos que mostrar. Se llenan con el mismo Excel de conductores (columna Placa).",
      cols: [{ key: "placa", label: "Placa", type: "computed", w: 100, render: function (d, node) { node.textContent = d.placa; } }].concat(
        VEH_COLS.map(function (c) { return { key: c[0], label: c[1], type: c[2], w: c[2] === "date" ? 140 : 110, cls: c[3] ? function (d) { return vencido(d[c[0]]) ? "bad" : ""; } : null }; })),
      getRows: function () {
        var o = vehiculos(), q = S.cq.trim().toLowerCase();
        return Object.keys(o).sort().filter(function (k) { return !q || (k + " " + (o[k].marca || "")).toLowerCase().indexOf(q) > -1; }).map(function (k) { return { id: k, d: o[k] }; });
      },
      onEdit: function (id, key, val) { var obj = Object.assign({}, vehiculos()), v = Object.assign({}, obj[id]); v[key] = val; obj[id] = v; saveListas({ vehiculos: obj }); },
      onDelete: function (id) {
        var obj = Object.assign({}, vehiculos()), prev = obj[id]; delete obj[id]; saveListas({ vehiculos: obj });
        toast("Vehículo eliminado.", "Deshacer", function () { var b = Object.assign({}, vehiculos()); b[id] = prev; saveListas({ vehiculos: b }); });
      }
    });
    return { update: function (force) {
      if (document.activeElement !== search) search.value = S.cq;
      cnt.textContent = fmtN(Object.keys(conductores()).length) + " conductores · " + fmtN(Object.keys(vehiculos()).length) + " vehículos"; grid.update(force); gv.update(force);
    } };
  };

  views.estado = function (root) {
    root.appendChild(head("Estado de órdenes", "Se llena solo con Órdenes y Descargues. Para cerrar una orden aunque falten carros, escriba CERRADA en sus observaciones en Órdenes.").el);
    var tiles = el("div", "tiles"), te = {};
    [["tot", "Órdenes"], ["comp", "Completas"], ["proc", "En proceso"], ["pend", "Pendientes"], ["av", "Avance general"]].forEach(function (t) {
      var d = el("div", "tile"); d.appendChild(el("span", null, t[1])); te[t[0]] = el("b", null, "0"); d.appendChild(te[t[0]]); tiles.appendChild(d);
    });
    root.appendChild(tiles);
    var chips = el("div", "chips"), chipEls = {};
    ["TODOS", "PENDIENTE", "EN PROCESO", "COMPLETA", "EXCEDIDA", "CERRADA", "ANULADA"].forEach(function (n) {
      var b = el("button", "chip", n === "TODOS" ? "Todas" : n.charAt(0) + n.slice(1).toLowerCase()); b.type = "button";
      b.addEventListener("click", function () { S.eq = n; renderCurrent(); }); chips.appendChild(b); chipEls[n] = b;
    });
    root.appendChild(chips);
    var kind = { "COMPLETA": "good", "EXCEDIDA": "warn", "CERRADA": "good", "EN PROCESO": "info", "PENDIENTE": "gray", "ANULADA": "bad" };
    var rt = ReadTable([
      { label: "Orden", get: function (r) { return String(r.orden); } },
      { label: "Producto", get: function (r) { return r.producto; } },
      { label: "Motonave", get: function (r) { return r.motonave; } },
      { label: "Transportadora", get: function (r) { return r.transportadora; } },
      { label: "Pedidos", align: "r", get: function (r) { return fmtN(r.pedidos); } },
      { label: "Llegaron", align: "r", get: function (r) { return fmtN(r.llegaron); } },
      { label: "Kilos recibidos", align: "r", get: function (r) { return fmtN(r.kilos); } },
      { label: "Faltan", align: "r", get: function (r) { return fmtN(r.faltan); } },
      { label: "Avance", get: function (r) {
          var w = el("div", "bar-wrap"), b = el("div", "bar"), i = el("i"), pc = r.pedidos ? Math.min(100, Math.round(r.llegaron / r.pedidos * 100)) : 0;
          i.style.width = pc + "%"; if (r.estado === "COMPLETA") i.className = "good"; if (r.estado === "EXCEDIDA") i.className = "warn";
          b.appendChild(i); w.appendChild(b); w.appendChild(el("span", "num", pc + "%")); return w; } },
      { label: "Estado", get: function (r) { return pill(r.estado, kind[r.estado]); } }
    ], { maxH: "64vh", emptyText: "No hay órdenes en este estado." });
    root.appendChild(rt.el);
    return {
      update: function () {
        var est = derived().est;
        te.tot.textContent = fmtN(est.total); te.comp.textContent = fmtN(est.completas + est.excedidas + est.cerradas); te.proc.textContent = fmtN(est.enProceso);
        te.pend.textContent = fmtN(est.pendientes); te.av.textContent = Math.round(est.avance * 100) + "%";
        Object.keys(chipEls).forEach(function (k) { chipEls[k].setAttribute("aria-pressed", S.eq === k ? "true" : "false"); });
        rt.update(est.rows.filter(function (r) { return S.eq === "TODOS" || r.estado === S.eq; }));
      }
    };
  };

  views.resumen = function (root) {
    root.appendChild(head("Resumen del mes", "Vehículos programados por semana, calculados desde Cargues.").el);
    var f = el("div", "filters"); root.appendChild(f);
    var fy = inputField("Año", "r-y", "number", function () { return String(S.rs.y); }, function (v) { var n = parseInt(v, 10); if (n > 1999 && n < 2100) S.rs.y = n; }, { min: "2000", max: "2099" });
    var fm = selectField("Mes", "r-m", function () { return MESES; }, function () { return MESES[S.rs.m - 1]; }, function (v) { var i = MESES.indexOf(v); if (i > -1) S.rs.m = i + 1; }, "Mes");
    var fu = selectField("Puerto", "r-puerto", function () { return LST().puertos; }, function () { return S.rs.puerto; }, function (v) { S.rs.puerto = v; }, "TODOS");
    var fp = selectField("Producto (tabla 1)", "r-prod", function () { return LST().productos; }, function () { return S.rs.producto; }, function (v) { S.rs.producto = v; }, "TODOS");
    var ft = selectField("Transportadora (tabla 2)", "r-transp", function () { return LST().transportadoras; }, function () { return S.rs.transportadora; }, function (v) { S.rs.transportadora = v; }, "TODAS");
    var fs = [fy, fm, fu, fp, ft]; fs.forEach(function (x) { f.appendChild(x.el); });
    var p1 = el("div", "panel"), h1 = el("h2"), w1 = el("div", "tablewrap"), p2 = el("div", "panel"), h2 = el("h2"), w2 = el("div", "tablewrap");
    p1.appendChild(h1); p1.appendChild(w1); p2.appendChild(h2); p2.appendChild(w2); root.appendChild(p1); root.appendChild(p2);
    function matrix(host, label, m, weeks) {
      host.textContent = "";
      var t = el("table"), th = el("thead"), tr = el("tr"), tb = el("tbody");
      tr.appendChild(el("th", null, label));
      weeks.forEach(function (w) { var h = el("th", "r"); h.appendChild(document.createTextNode(w.label)); h.appendChild(el("br")); h.appendChild(document.createTextNode(w.range)); tr.appendChild(h); });
      ["Total veh.", "Total kilos", "% partic."].forEach(function (x) { tr.appendChild(el("th", "r", x)); });
      th.appendChild(tr); t.appendChild(th); t.appendChild(tb);
      m.rows.concat([m.total]).forEach(function (r) {
        var row = el("tr", r.name === "TOTAL" ? "total" : ""); row.appendChild(el("td", "ro", r.name));
        r.weeks.forEach(function (v) { row.appendChild(el("td", "ro r num", v ? fmtN(v) : "·")); });
        row.appendChild(el("td", "ro r num", fmtN(r.veh))); row.appendChild(el("td", "ro r num", fmtN(r.kilos)));
        var td = el("td", "ro"), bw = el("div", "bar-wrap"), b = el("div", "bar"), i = el("i"); i.style.width = Math.round(r.pct * 100) + "%";
        b.appendChild(i); bw.appendChild(b); bw.appendChild(el("span", "num", (r.pct * 100).toFixed(1) + "%")); td.appendChild(bw); row.appendChild(td);
        tb.appendChild(row);
      });
      host.appendChild(t);
    }
    return {
      update: function () {
        fs.forEach(function (x) { x.sync(); });
        var weeks = Lg.monthWeeks(S.rs.y, S.rs.m), rs = S.rs, title = MESES[rs.m - 1] + " " + rs.y;
        var base = S.cargues.filter(function (c) { return c.fecha.slice(0, 7) === rs.y + "-" + String(rs.m).padStart(2, "0"); });
        h1.textContent = "Por transportadora · " + title; h2.textContent = "Por producto · " + title;
        matrix(w1, "Transportadora", Lg.resumenMatriz(base, weeks, LST().transportadoras, "transportadora", { puerto: rs.puerto, producto: rs.producto }), weeks);
        matrix(w2, "Producto", Lg.resumenMatriz(base, weeks, LST().productos, "producto", { puerto: rs.puerto, transportadora: rs.transportadora }), weeks);
      }
    };
  };

  views.listas = function (root) {
    root.appendChild(head("Listas y parámetros", "Agregue nombres al final de cada lista: aparecen en los desplegables y en el resumen. Cambiar un nombre aquí no cambia las filas ya escritas.").el);
    var kp = el("div", "filters"), kf = inputField("Kilos por vehículo", "l-kpv", "text", function () { return fmtN(kpv(), 0); }, function () {}, { inputmode: "numeric" });
    kp.appendChild(kf.el); root.appendChild(kp);
    kf.input.addEventListener("input", function () {}); /* guarda al salir del campo */
    kf.input.addEventListener("change", function () {
      var n = Lg.parseNum(kf.input.value); if (typeof n !== "number" || n <= 0) { toast("Escriba un número mayor que cero."); return; }
      saveListas({ kilosPorVehiculo: n });
    });
    var wrap = el("div", "lists"); root.appendChild(wrap);
    function listEditor(title, field) {
      var p = el("div", "panel"), body = el("div"); p.appendChild(el("h2", null, title)); p.appendChild(body);
      var add = el("div", "ladd"), ai = el("input"), ab = el("button", "btn sm", "Agregar"); ai.placeholder = "Nuevo nombre"; ai.setAttribute("aria-label", "Nuevo en " + title); ab.type = "button";
      add.appendChild(ai); add.appendChild(ab); p.appendChild(add); wrap.appendChild(p);
      function doAdd() { var v = ai.value.trim(); if (!v) return; var arr = (LST()[field] || []).slice(); if (arr.some(function (x) { return x.toUpperCase() === v.toUpperCase(); })) { toast("Ese nombre ya está en la lista."); return; } arr.push(v); var q = {}; q[field] = arr; saveListas(q); ai.value = ""; }
      ab.addEventListener("click", doAdd); ai.addEventListener("keydown", function (e) { if (e.key === "Enter") doAdd(); });
      return {
        update: function () {
          if (body.contains(document.activeElement)) return;
          var arr = LST()[field] || []; body.textContent = "";
          arr.forEach(function (name, i) {
            var r = el("div", "lrow"), inp = el("input"), del = el("button", "del", "×"); inp.value = name; inp.setAttribute("aria-label", title + " " + (i + 1)); del.type = "button"; del.title = "Quitar"; del.setAttribute("aria-label", "Quitar " + name);
            inp.addEventListener("change", function () { var v = inp.value.trim(), a = (LST()[field] || []).slice(); if (!v) { inp.value = name; return; } a[i] = v; var q = {}; q[field] = a; saveListas(q); });
            del.addEventListener("click", function () { var a = (LST()[field] || []).slice(); a.splice(i, 1); var q = {}; q[field] = a; saveListas(q); toast("Quitado de la lista: " + name, "Deshacer", function () { var b = (LST()[field] || []).slice(); b.splice(i, 0, name); var q2 = {}; q2[field] = b; saveListas(q2); }); });
            r.appendChild(inp); r.appendChild(del); body.appendChild(r);
          });
        }
      };
    }
    var eds = [listEditor("Transportadoras", "transportadoras"), listEditor("Productos", "productos"), listEditor("Puertos", "puertos")];
    var pe = el("div", "panel"), eb = el("div"); pe.appendChild(el("h2", null, "Nombre en el puerto → transportadora")); pe.appendChild(eb);
    pe.appendChild(el("div", "help", "Sirve para asignar la orden de cada descargue. Si el puerto escribe distinto el nombre de la transportadora, agréguelo aquí."));
    var ea = el("div", "ladd"), en = el("input"), eadd = el("button", "btn sm", "Agregar"); en.placeholder = "Nombre como lo escribe el puerto"; en.setAttribute("aria-label", "Nombre en el puerto"); eadd.type = "button";
    ea.appendChild(en); ea.appendChild(eadd); pe.appendChild(ea); pe.style.gridColumn = "1 / -1"; wrap.appendChild(pe);
    eadd.addEventListener("click", function () { var v = en.value.trim(); if (!v) return; var a = (LST().equivalencias || []).slice(); a.push({ n: v, t: "" }); saveListas({ equivalencias: a }); en.value = ""; });
    function eqUpdate() {
      if (eb.contains(document.activeElement)) return;
      var arr = LST().equivalencias || []; eb.textContent = "";
      arr.forEach(function (e, i) {
        var r = el("div", "lrow"), n = el("input"), s = el("select"), del = el("button", "del", "×");
        n.value = e.n; n.setAttribute("aria-label", "Nombre en el puerto " + (i + 1)); del.type = "button"; del.title = "Quitar"; del.setAttribute("aria-label", "Quitar " + e.n);
        var o0 = el("option", null, "—"); o0.value = ""; s.appendChild(o0);
        var opts = (LST().transportadoras || []).slice(); if (e.t && opts.indexOf(e.t) === -1) opts.push(e.t);
        opts.forEach(function (x) { var o = el("option", null, x); o.value = x; s.appendChild(o); }); s.value = e.t || ""; s.setAttribute("aria-label", "Transportadora de " + e.n);
        function save() { var a = (LST().equivalencias || []).map(function (x) { return { n: x.n, t: x.t }; }); a[i] = { n: n.value.trim() || e.n, t: s.value }; saveListas({ equivalencias: a }); }
        n.addEventListener("change", save); s.addEventListener("change", save);
        del.addEventListener("click", function () { var a = (LST().equivalencias || []).slice(); a.splice(i, 1); saveListas({ equivalencias: a }); });
        r.appendChild(n); r.appendChild(s); r.appendChild(del); eb.appendChild(r);
      });
    }
    return {
      update: function () {
        kf.sync(); eds.forEach(function (x) { x.update(); }); eqUpdate();
      }
    };
  };

  /* ---------- navegación y ciclo de vida ---------- */
  var inst = {}, rafId = 0;
  function ensure(name) {
    if (!inst[name]) inst[name] = views[name]($("v-" + name));
    return inst[name];
  }
  function activeInside() {
    var a = document.activeElement; return a && a !== document.body && $("v-" + S.view).contains(a);
  }
  function renderCurrent(force) {
    if (!S.db) return;
    ensure(S.view).update(force);
    var ins = $("ins-pend"), n = derived().pend.length; ins.textContent = n; ins.hidden = !n;
    refreshLists();
  }
  function refreshLists() {
    function fillDl(id, arr) {
      var dl = $(id), sig = arr.join("\u0001");
      if (dl.dataset.sig === sig) return; dl.dataset.sig = sig; dl.textContent = "";
      arr.forEach(function (x) { var o = el("option"); o.value = x; dl.appendChild(o); });
    }
    var L = LST();
    fillDl("dl-transp", L.transportadoras || []); fillDl("dl-puerto", L.puertos || []); fillDl("dl-prod", L.productos || []);
    fillDl("dl-equiv", (L.equivalencias || []).map(function (e) { return e.n; }));
    fillDl("dl-orden", S.ordenes.filter(function (o) { return typeof o.orden === "number"; }).map(function (o) { return String(o.orden); }));
  }
  function schedule() {
    if (rafId) return;
    rafId = requestAnimationFrame(function () { rafId = 0; renderCurrent(); refreshSync(); });
  }
  function route() {
    var h = (location.hash || "").slice(1), ok = NAV.some(function (n) { return n[0] === h; });
    S.view = ok ? h : "inicio";
    NAV.forEach(function (n) { $("v-" + n[0]).hidden = n[0] !== S.view; });
    document.querySelectorAll("#nav a").forEach(function (a) {
      if (a.dataset.v === S.view) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
    renderCurrent();
  }
  function buildNav() {
    var nav = $("nav");
    NAV.forEach(function (n) {
      var a = el("a", null, n[1]); a.href = "#" + n[0]; a.dataset.v = n[0]; nav.appendChild(a);
      if (n[0] === "pendientes") { var ins = el("span", "badge"); ins.id = "ins-pend"; ins.hidden = true; a.appendChild(ins); }
    });
    var acts = el("div", "acts"); nav.after(acts);
    /* Tema claro (Italcol) u oscuro; se recuerda en este navegador. */
    var tm = el("a"); tm.href = "#";
    function temaActual() { return document.documentElement.getAttribute("data-theme"); }
    function rotular() { tm.textContent = temaActual() === "dark" ? "Modo claro" : "Modo oscuro"; }
    tm.addEventListener("click", function (e) {
      e.preventDefault(); var t = temaActual() === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", t); try { localStorage.setItem("tema", t); } catch (er) {} rotular();
    });
    rotular(); acts.appendChild(tm);
    var ex = el("a", null, "Descargar Excel"); ex.href = "#";
    ex.addEventListener("click", function (e) { e.preventDefault(); exportXlsx(); }); acts.appendChild(ex);
    {
      var im = el("a", null, "Agregar Excel"); im.href = "#";
      var fi = document.createElement("input"); fi.type = "file"; fi.accept = ".xlsx,.xlsm,.xls"; fi.hidden = true;
      im.addEventListener("click", function (e) { e.preventDefault(); if (S.ro) { toast("Está en modo lectura."); return; } fi.click(); });
      fi.addEventListener("change", function () { var f = fi.files[0]; fi.value = ""; if (f) agregarExcel(f); });
      acts.appendChild(im); document.body.appendChild(fi);
      var so = el("a", null, window.SBDB.local ? "Borrar datos locales" : "Cerrar sesión"); so.href = "#"; so.addEventListener("click", function (e) { e.preventDefault(); window.SBDB.signOut(); }); acts.appendChild(so); }
  }

  /* ---------- agregar un Excel nuevo (reemplaza todo y mantiene las órdenes que siguen abiertas) ---------- */
  function agregarExcel(file) {
    if (!window.XLSX || !window.ExcelImport) { toast("No cargó la librería de Excel. Recargue la página."); return; }
    toast("Leyendo " + file.name + "…");
    file.arrayBuffer().then(function (buf) {
      var parsed = window.ExcelImport.parse(window.XLSX, buf);
      var plan = window.ExcelImport.plan(Lg, { ordenes: S.ordenes, cargues: S.cargues, descargues: S.descargues, listas: LST() }, parsed);
      dialogoImportar(file.name, plan);
    }).catch(function (e) { toast((e && e.message) || "No se pudo leer el Excel."); });
  }
  /* Ventana modal: fondo, cierre con Escape y limpieza. Devuelve la caja, cerrar() y abrir(foco). */
  function dialogo(tag, cls, alCerrar) {
    var ov = el("div", "dlg-ov"), box = el(tag, "dlg " + (cls || ""));
    function cerrar() { ov.remove(); if (alCerrar) alCerrar(); }
    ov.addEventListener("keydown", function (e) { if (e.key === "Escape") cerrar(); });
    ov.appendChild(box);
    return { box: box, cerrar: cerrar, abrir: function (foco) { document.body.appendChild(ov); if (foco) foco.focus(); } };
  }
  function dialogoImportar(nombre, plan) {
    var D = dialogo("div", "dlg-narrow"), box = D.box;
    function p(t, b) { var x = el("p", "dlg-p" + (b ? " b" : ""), t); box.appendChild(x); return x; }
    box.appendChild(el("h2", null, "Agregar Excel: " + nombre));
    p("Se van a reemplazar TODAS las tablas con la información del Excel.");
    var t = el("table", "dlg-table");
    [["", "Ahora en el panel", "Quedará"], ["Órdenes", plan.antes.ordenes, plan.despues.ordenes], ["Cargues", plan.antes.cargues, plan.despues.cargues], ["Descargues", plan.antes.descargues, plan.despues.descargues]].forEach(function (r, i) {
      var tr = el("tr"); r.forEach(function (c) { tr.appendChild(el(i ? "td" : "th", null, String(c))); }); t.appendChild(tr);
    });
    box.appendChild(t);
    p("Del Excel entran " + plan.nuevasOrdenes + " órdenes y " + plan.nuevosDescargues + " descargues.");
    if (plan.carry.length) {
      p("Se mantienen " + plan.carry.length + " órdenes del mes anterior que siguen abiertas (con " + plan.carryDescargues + " descargues ya recibidos), porque no vienen en el Excel nuevo:", true);
      var ul = el("ul", "dlg-list");
      plan.carry.forEach(function (c) { ul.appendChild(el("li", null, "Orden " + c.orden + " · " + (c.motonave || "") + " · " + (c.transportadora || "") + ": llegaron " + c.llegaron + " de " + c.pedidos + ", faltan " + c.faltan + " (" + c.estado.toLowerCase() + ")")); });
      box.appendChild(ul);
    } else p("No hay órdenes abiertas que arrastrar: todas las pendientes ya vienen en el Excel o están completas.");
    p("Antes de reemplazar se descarga una copia en Excel de lo que hay ahora.");
    var row = el("div", "dlg-actions"), no = el("button", "btn", "Cancelar"), si = el("button", "btn primary", "Reemplazar todo");
    no.type = si.type = "button"; row.appendChild(no); row.appendChild(si);
    no.addEventListener("click", D.cerrar);
    si.addEventListener("click", async function () {
      si.disabled = no.disabled = true; si.textContent = "Cargando…";
      try {
        try { exportXlsx(); } catch (e) {}
        var n = await window.SBDB.replaceAll(plan.result);
        D.cerrar(); S.ver++; schedule(); toast("Listo: se cargaron " + n + " registros.");
      } catch (e) { D.cerrar(); toast("No se pudo cargar el Excel. Se descargó una copia de lo anterior; revise su conexión e inténtelo de nuevo."); }
    });
    box.appendChild(row); D.abrir();
  }

  /* ---------- leer una orden desde la captura del correo (OCR en el navegador, la imagen no sale del equipo) ---------- */
  var ocrWorker = null;
  function cargarOcr() {
    if (ocrWorker) return ocrWorker;
    ocrWorker = new Promise(function (ok, bad) {
      var sc = document.createElement("script");
      sc.src = "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js";
      sc.onload = function () {
        window.Tesseract.createWorker("spa", 1, { langPath: "https://cdn.jsdelivr.net/npm/@tesseract.js-data/spa@1.0.0/4.0.0_best_int" })
          .then(function (w) { return w.setParameters({ tessedit_pageseg_mode: "11" }).then(function () { return w; }); }).then(ok, bad);
      };
      sc.onerror = bad; document.head.appendChild(sc);
    });
    ocrWorker.catch(function () { ocrWorker = null; });
    return ocrWorker;
  }
  /* Al doble de tamaño, en grises y sin las líneas de la tabla: así el OCR sí lee los kilos y el número de orden. */
  function prepararImagen(url) {
    return new Promise(function (ok, bad) {
      var im = new Image(); im.onerror = bad;
      im.onload = function () {
        var c = document.createElement("canvas"), W = c.width = im.width * 2, H = c.height = im.height * 2, x = c.getContext("2d");
        x.imageSmoothingQuality = "high"; x.drawImage(im, 0, 0, W, H);
        var d = x.getImageData(0, 0, W, H), p = d.data, L = 60, i, y, k, r, xx;
        for (i = 0; i < p.length; i += 4) p[i] = p[i + 1] = p[i + 2] = .299 * p[i] + .587 * p[i + 1] + .114 * p[i + 2];
        function dark(j) { return p[j * 4] < 140; }
        var wipe = [];
        for (y = 0; y < H; y++) for (r = 0, xx = 0; xx <= W; xx++) { if (xx < W && dark(y * W + xx)) r++; else { if (r > L) for (k = xx - r; k < xx; k++) wipe.push(y * W + k); r = 0; } }
        for (xx = 0; xx < W; xx++) for (r = 0, y = 0; y <= H; y++) { if (y < H && dark(y * W + xx)) r++; else { if (r > L) for (k = y - r; k < y; k++) wipe.push(k * W + xx); r = 0; } }
        wipe.forEach(function (j) { p[j * 4] = p[j * 4 + 1] = p[j * 4 + 2] = 255; });
        x.putImageData(d, 0, 0); ok(c);
      };
      im.src = url;
    });
  }
  function leerOrden(file) {
    if (S.ro) { toast("Está en modo lectura."); return; }
    var url = URL.createObjectURL(file);
    toast("Leyendo la imagen… la primera vez tarda un poco más.");
    Promise.all([cargarOcr(), prepararImagen(url)]).then(function (r) { return r[0].recognize(r[1]); })
      .then(function (res) { $("toast").hidden = true; var o = Lg.parseOrdenOcr(res.data.text, LST()); dialogoOrden(o, url, completarOrden(o)); })
      .catch(function () { URL.revokeObjectURL(url); toast("No se pudo leer la imagen. Revise su conexión o registre la orden a mano."); });
  }
  document.addEventListener("paste", function (e) {
    if (S.view !== "ordenes" || document.querySelector(".dlg-ov")) return;
    var it = Array.prototype.find.call((e.clipboardData || {}).items || [], function (x) { return x.type.indexOf("image/") === 0; });
    if (it) { e.preventDefault(); leerOrden(it.getAsFile()); }
  });
  /* Completa con lo que ya hay en el panel lo que la captura no trae o trae distinto. Devuelve avisos para el usuario. */
  function completarOrden(o) {
    var notas = [];
    if (!o.puerto && o.orden != null) {
      var c = S.cargues.filter(function (x) { return x.orden === o.orden && x.puerto; })[0];
      if (c) { o.puerto = c.puerto; notas.push("Puerto tomado de Cargues, donde la orden " + o.orden + " está programada en " + c.puerto + "."); }
    }
    if (o.motonave) {
      var known = {};
      S.ordenes.forEach(function (x) { if (x.motonave) known[String(x.motonave).toUpperCase().trim()] = 1; });
      S.descargues.forEach(function (x) { if (x.motonave) known[String(x.motonave).split(":")[0].toUpperCase().trim()] = 1; });
      if (!known[o.motonave]) {
        var k = Lg.closest(o.motonave, Object.keys(known), 2);
        if (k) { notas.push("La captura dice " + o.motonave + "; se usó " + k + ", como aparece en Órdenes o Descargues, para que los carros se asignen a esta orden."); o.motonave = k; }
      }
    }
    return notas;
  }
  function dialogoOrden(o, url, notas) {
    var D = dialogo("form", "", function () { URL.revokeObjectURL(url); }), box = D.box, grid = el("div", "dlg-grid"), F = {};
    box.appendChild(el("h2", null, "Nueva orden desde imagen"));
    box.appendChild(el("p", "help", "Revise los datos contra la captura y corrija lo que haga falta. Los campos en rojo no se pudieron leer."));
    var body = el("div", "dlg-body"), pic = el("img"); pic.src = url; pic.alt = "Captura de la orden"; body.appendChild(pic); body.appendChild(grid); box.appendChild(body);
    function field(key, label, kind, opts) {
      var f = el("label", "field", label), i = el(kind === "select" ? "select" : "input");
      if (kind === "select") {
        var list = (opts || []).slice(); if (o[key] && list.indexOf(o[key]) < 0) list.unshift(o[key]);
        i.appendChild(el("option", null, "")); list.forEach(function (n) { var op = el("option", null, n); op.value = n; i.appendChild(op); });
      } else if (kind === "num") i.inputMode = "numeric";
      i.value = o[key] == null || o[key] === 0 ? "" : (kind === "num" && key !== "orden" ? fmtN(o[key]) : String(o[key]));
      function mark() { f.classList.toggle("miss", key !== "obs" && !i.value.trim()); }
      i.addEventListener("input", mark); mark();
      f.appendChild(i); grid.appendChild(f); F[key] = i; return i;
    }
    field("orden", "Orden", "num"); field("puerto", "Puerto", "select", LST().puertos); field("producto", "Producto", "select", LST().productos);
    field("motonave", "Motonave"); field("bl", "BL"); field("importacion", "Importación");
    field("transportadora", "Transportadora", "select", LST().transportadoras); var kil = field("kilos", "Kilos", "num");
    o.vehiculos = o.kilos ? Math.ceil(o.kilos / kpv()) : 0; var veh = field("vehiculos", "Vehículos", "num"); field("obs", "Observaciones");
    kil.addEventListener("input", function () { var n = Lg.parseNum(kil.value); if (typeof n === "number") { veh.value = fmtN(Math.ceil(n / kpv())); veh.dispatchEvent(new Event("input")); } });
    (notas || []).forEach(function (n) { box.appendChild(el("p", "dlg-note", n)); });
    var warn = el("p", "dlg-warn"); box.appendChild(warn);
    function check() { var n = Lg.parseNum(F.orden.value); warn.textContent = typeof n === "number" && derived().ordSet.has(n) ? "La orden " + n + " ya está registrada. Si la guarda, quedará repetida." : ""; }
    F.orden.addEventListener("input", check); check();
    var row = el("div", "dlg-actions"), no = el("button", "btn", "Cancelar"), si = el("button", "btn primary", "Guardar orden");
    no.type = "button"; si.type = "submit"; row.appendChild(no); row.appendChild(si); box.appendChild(row);
    no.addEventListener("click", D.cerrar);
    box.addEventListener("submit", function (e) {
      e.preventDefault();
      var orden = Lg.parseNum(F.orden.value);
      if (typeof orden !== "number") { toast("Escriba el número de orden."); F.orden.focus(); return; }
      var kilos = Lg.parseNum(F.kilos.value), vehiculos = Lg.parseNum(F.vehiculos.value);
      create("ordenes", { orden: orden, puerto: F.puerto.value, producto: F.producto.value, motonave: F.motonave.value.trim().toUpperCase(), bl: F.bl.value.trim(),
        importacion: F.importacion.value.trim().toUpperCase(), transportadora: F.transportadora.value, kilos: typeof kilos === "number" ? kilos : 0,
        vehiculos: typeof vehiculos === "number" ? vehiculos : 0, obs: F.obs.value.trim() }).then(function () { avisoOrden("Orden " + orden + " guardada. ", orden); });
      D.cerrar();
    });
    D.abrir(F.orden);
  }

  /* ---------- reportes semanales de los puertos ---------- */
  function dialogoReportes() {
    var D = dialogo("div", "dlg-narrow"), box = D.box, list = el("div", "rep-list"), fi = el("input"), target = "";
    fi.type = "file"; fi.accept = ".xls,.xlsx"; fi.hidden = true;
    box.appendChild(el("h2", null, "Reportes de puertos"));
    box.appendChild(el("p", "help", "Cargue el Excel de la semana en el puerto que corresponde. Solo se guardan los carros con destino ITALCOL VGR CUCUTA, y cada uno pasa a Descargues cuando su orden está registrada y tiene cupo; los demás esperan aquí."));
    box.appendChild(list); box.appendChild(fi);
    var row = el("div", "dlg-actions"), cerrar = el("button", "btn", "Cerrar"); cerrar.type = "button"; row.appendChild(cerrar); box.appendChild(row);
    cerrar.addEventListener("click", D.cerrar);
    function draw() {
      list.textContent = "";
      var reps = LST().reportes || {}, esta = Lg.yaEnDescargues(S.descargues), nuestras = new Set(LST().transportadoras);
      LST().puertos.forEach(function (pu) {
        var r = reps[pu], it = el("div", "rep"), txt = el("div"), b = el("button", "btn sm", r ? "Cargar otro Excel" : "Cargar Excel");
        txt.appendChild(el("b", null, pu));
        if (r) {
          var esp = (r.filas || []).filter(function (f) { return !pasados.has(f.placa + "|" + f.salida) && !esta(f); });
          txt.appendChild(el("span", null, r.archivo + " · " + r.fecha + " · " + r.filas.length + " carros · " + (r.filas.length - esp.length) + " en Descargues · " + esp.length + " esperando orden"));
          var g = {}, otros = 0;
          esp.forEach(function (f) {
            var t = Lg.normTransp(LST().equivalencias, f.transportadora);
            if (!nuestras.has(t)) { otros++; return; }
            var k = (f.motonave ? String(f.motonave).split(":")[0] + " · " : "") + "BL " + f.bl + " · " + t; g[k] = (g[k] || 0) + 1;
          });
          var ks = Object.keys(g), ul = el("ul");
          ks.forEach(function (k) { ul.appendChild(el("li", null, k + " (" + g[k] + (g[k] === 1 ? " carro)" : " carros)"))); });
          if (otros) ul.appendChild(el("li", "otros", otros + (otros === 1 ? " carro" : " carros") + " de transportadoras que no están en Listas; agregue su equivalencia en Listas para que puedan pasar."));
          if (ks.length || otros) txt.appendChild(ul);
        } else txt.appendChild(el("span", null, "Sin reporte cargado."));
        b.type = "button"; b.addEventListener("click", function () { if (S.ro) { toast("Está en modo lectura."); return; } target = pu; fi.click(); });
        it.appendChild(txt); it.appendChild(b); list.appendChild(it);
      });
    }
    fi.addEventListener("change", function () {
      var file = fi.files[0]; fi.value = ""; if (!file) return;
      file.arrayBuffer().then(function (buf) {
        var r = window.ExcelImport.parseReporte(window.XLSX, buf);
        if (!r.filas.length) { toast(r.otros ? "El reporte no trae carros con destino ITALCOL VGR CUCUTA." : "El reporte no trae carros."); return; }
        var reps = Object.assign({}, LST().reportes || {}), prev = (reps[target] || {}).filas || [], seen = {};
        /* Se suman a lo anterior (sin repetir) para no perder carros que siguen esperando orden; se guardan 60 días. */
        var lim = Lg.addDays(r.filas.map(function (f) { return f.salida.slice(0, 10); }).sort().pop(), -60);
        var filas = r.filas.concat(prev).filter(function (f) { var k = f.placa + "|" + f.salida; if (seen[k] || f.salida.slice(0, 10) < lim) return false; seen[k] = 1; return true; });
        reps[target] = { archivo: file.name, fecha: Lg.ddmmyyyy(todayIso()), filas: filas };
        return saveListas({ reportes: reps }).then(function () { toast("Reporte de " + target + " cargado: " + r.filas.length + " carros para ITALCOL VGR CUCUTA" + (r.otros ? "; " + r.otros + " de otros destinos no se guardaron." : ".")); pasarReportes(); draw(); });
      }).catch(function (e) { toast((e && e.message) || "No se pudo leer el reporte."); });
    });
    draw(); D.abrir(cerrar);
  }

  /* ---------- exportar a Excel ---------- */
  function xd(iso) { var d = Lg.dateFromIso(iso); return d ? new Date(d.getTime() + 12 * 3600e3) : (iso || ""); }
  function exportXlsx() {
    if (!window.XLSX) { toast("No cargó la librería de Excel. Recargue la página."); return; }
    var d = derived(), book = XLSX.utils.book_new();
    function add(name, aoa, wch) {
      var ws = XLSX.utils.aoa_to_sheet(aoa, { cellDates: true });
      ws["!cols"] = wch.map(function (w) { return { wch: w }; });
      XLSX.utils.book_append_sheet(book, ws, name);
    }
    add("ÓRDENES", [["ORDEN", "PUERTO", "PRODUCTO", "MOTONAVE", "BL", "IMPORTACIÓN", "TRANSPORTADORA", "KILOS ORDEN", "VEHÍCULOS", "OBSERVACIONES"]].concat(
      S.ordenes.map(function (o) { return [o.orden, o.puerto, o.producto, o.motonave, o.bl, o.importacion, o.transportadora, o.kilos, o.vehiculos, o.obs]; })), [9, 26, 12, 18, 6, 14, 16, 12, 10, 40]);
    add("CARGUES", [["FECHA", "DÍA", "VEH.", "KILOS", "TRANSPORTADORA", "PRODUCTO", "ORDEN", "MOTONAVE", "LOTE", "PUERTO", "CUMPLIMIENTO"]].concat(
      S.cargues.slice().sort(function (a, b) { return a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : a.ord - b.ord; }).map(function (c) {
        var o = d.ordMap.get(c.orden); return [xd(c.fecha), Lg.dayName(c.fecha), c.veh, c.kilos, c.transportadora, c.producto, c.orden, o ? o.motonave : (c.orden ? "NO REGISTRADA" : ""), c.lote, c.puerto, c.cumplimiento];
      })), [12, 12, 6, 11, 16, 12, 8, 18, 16, 26, 36]);
    add("DESCARGUES", [["RIP (ORDEN)", "PTM", "TIS", "PUERTO", "FECHA SALIDA", "PLACA", "TURNO", "FECHA DESCARGUE", "HORA", "PESO", "ARTÍCULO", "TRANSPORTADORA", "MOTONAVE", "BL", "REMESA", "C.C CONDUCTOR", "CONDUCTOR"]].concat(
      S.descargues.map(function (r) { return [d.rip.get(r.id), r.ptm, r.tis, r.puerto, String(r.salida || "").replace("T", " "), r.placa, r.turno, xd(r.fechaDescargue), r.hora, r.peso, r.articulo, r.transportadora, r.motonave, r.bl, r.remesa, r.cc, r.conductor]; })),
      [14, 8, 8, 26, 17, 10, 7, 14, 7, 9, 24, 30, 20, 6, 10, 14, 32]);
    add("ESTADO DE ORDEN", [["ORDEN", "PRODUCTO", "MOTONAVE", "TRANSPORTADORA", "CARROS PEDIDOS", "CARROS QUE LLEGARON", "KILOS QUE LLEGARON", "CARROS QUE FALTAN", "ESTADO"]].concat(
      d.est.rows.map(function (r) { return [r.orden, r.producto, r.motonave, r.transportadora, r.pedidos, r.llegaron, r.kilos, r.faltan, r.estado]; })), [9, 12, 18, 16, 14, 18, 18, 16, 12]);
    var L = LST(), n = Math.max(L.transportadoras.length, L.productos.length, L.puertos.length), lrows = [["KILOS POR VEHÍCULO", L.kilosPorVehiculo], [], ["TRANSPORTADORAS", "PRODUCTOS", "PUERTOS"]];
    for (var i = 0; i < n; i++) lrows.push([L.transportadoras[i] || "", L.productos[i] || "", L.puertos[i] || ""]);
    add("LISTAS", lrows, [24, 16, 28]);
    var out = XLSX.write(book, { bookType: "xlsx", type: "array" });
    descargarXlsx("PROGRAMACION_GRANEL_" + todayIso() + ".xlsx", out);
  }
  function descargarXlsx(nombre, datos) {
    var u = URL.createObjectURL(new Blob([datos], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" })), a = el("a");
    a.href = u; a.download = nombre; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(u); }, 4000); toast("Archivo listo.");
  }

  /* ---------- datos en vivo ---------- */
  function listen(name) {
    S.db.collection(name).onSnapshot(function (snap) {
      S[name] = snap.docs.map(function (d) { var x = d.data(); x.id = d.id; return x; }).sort(function (a, b) { return (a.ord || 0) - (b.ord || 0); });
      S.loaded[name] = true; S.pend[name] = !!snap.metadata.hasPendingWrites; S.ver++; checkReady(); schedule();
    }, function () { setSync("off", "Sin conexión"); banner("No se pudo leer " + name + ". Recargue la página.", "bad"); });
  }
  var ready = false, readyTimer;
  function checkReady() {
    if (ready) return;
    if (S.loaded.ordenes && S.loaded.cargues && S.loaded.descargues && S.loaded.listas) {
      ready = true; clearTimeout(readyTimer); banner(""); route();
    }
  }
  async function boot() {
    buildNav();
    window.addEventListener("hashchange", route);
    var db = null;
    try { db = await window.SBDB.connect(); } catch (e) { db = null; }
    if (!db) {
      setSync("off", "Sin conexión");
      banner("No se pudieron cargar los datos. Recargue la página o revise que su correo esté autorizado.", "warn");
      return;
    }
    S.db = db;
    banner("Cargando datos compartidos…");
    readyTimer = setTimeout(function () { if (!ready) banner("Aún no se alcanzan los datos compartidos. Revise su conexión; el panel seguirá intentando.", "warn"); }, 10000);
    listen("ordenes"); listen("cargues"); listen("descargues");
    db.doc("config/listas").onSnapshot(function (snap) {
      S.listas = snap.exists ? snap.data() : null; S.loaded.listas = true; repartirVehiculos(); S.pend.listas = !!snap.metadata.hasPendingWrites; S.ver++; checkReady(); schedule();
    }, function () { setSync("off", "Sin conexión"); });
    setSync("live", "En vivo");
  }
  boot();
})();
