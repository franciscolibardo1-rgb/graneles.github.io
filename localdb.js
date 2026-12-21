/* Modo local (rama no-oficial): la misma interfaz que sbdb.js, pero los datos se guardan solo en este navegador
   (localStorage). No se conecta a Supabase ni pide inicio de sesión. */
(function () {
  var CLAVE = "granel-local", COLS = ["ordenes", "cargues", "descargues"];
  var M = {}, listas = null, subs = {};
  try {
    var g = JSON.parse(localStorage.getItem(CLAVE) || "null") || {};
    COLS.forEach(function (c) { M[c] = new Map(Object.entries(g[c] || {})); });
    listas = g.listas || null;
  } catch (e) { COLS.forEach(function (c) { M[c] = new Map(); }); }

  function guardar() {
    var g = { listas: listas };
    COLS.forEach(function (c) { g[c] = Object.fromEntries(M[c]); });
    try { localStorage.setItem(CLAVE, JSON.stringify(g)); return Promise.resolve(); }
    catch (e) { return Promise.reject(Object.assign(new Error("No hay espacio en el navegador para guardar."), { code: "espacio" })); }
  }
  function emit(c) { (subs[c] || []).forEach(function (f) { f(); }); }
  function snap(c) {
    return { docs: Array.from(M[c].entries()).map(function (e) { return { id: e[0], data: function () { return Object.assign({}, e[1]); } }; }), metadata: { hasPendingWrites: false } };
  }
  function nuevoId() { return "l" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function escribir(c, id, d, modo) {
    M[c].set(id, modo === "set" ? Object.assign({}, d) : Object.assign({}, M[c].get(id) || {}, d));
    emit(c); return guardar();
  }

  var db = {
    collection: function (c) {
      return {
        doc: function () { var id = nuevoId(); return { id: id, set: function (d) { return escribir(c, id, d, "set"); } }; },
        onSnapshot: function (ok) { (subs[c] = subs[c] || []).push(function () { ok(snap(c)); }); ok(snap(c)); }
      };
    },
    doc: function (path) {
      var p = path.split("/"), c = p[0], id = p[1];
      if (c === "config") {
        var aviso = function (ok) { return function () { ok({ exists: !!listas, data: function () { return Object.assign({}, listas); }, metadata: { hasPendingWrites: false } }); }; };
        return {
          update: function (d) { listas = Object.assign({}, listas || {}, d); emit("listas"); return guardar(); },
          set: function (d) { listas = Object.assign({}, d); emit("listas"); return guardar(); },
          onSnapshot: function (ok) { var f = aviso(ok); (subs.listas = subs.listas || []).push(f); f(); }
        };
      }
      return {
        update: function (d) { return escribir(c, id, d, "update"); },
        set: function (d) { return escribir(c, id, d, "set"); },
        delete: function () { M[c].delete(id); emit(c); return guardar(); }
      };
    }
  };

  window.SBDB = {
    local: true,
    connect: function () { return Promise.resolve(db); },
    replaceAll: function (obj) {
      var n = 0;
      COLS.forEach(function (c) { M[c] = new Map((obj[c] || []).map(function (d) { var x = Object.assign({}, d); delete x.id; n++; return [d.id, x]; })); emit(c); });
      listas = Object.assign({}, obj.listas || {}); emit("listas");
      return guardar().then(function () { return n; });
    },
    importAll: function (obj) { return window.SBDB.replaceAll(obj); },
    faltaColumna: function () { return false; },
    /* "Cerrar sesión" no aplica: en modo local ofrece borrar los datos de este navegador. */
    signOut: function () {
      if (confirm("¿Borrar todos los datos del modo local guardados en este navegador? Esta acción no se puede deshacer.")) { localStorage.removeItem(CLAVE); location.reload(); }
    }
  };
})();
