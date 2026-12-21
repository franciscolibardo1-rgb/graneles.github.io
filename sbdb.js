/* Adaptador: ofrece la misma interfaz de base de datos que usa app.js
   (doc/collection/onSnapshot/set/update/delete) pero guardando en Supabase. */
(function () {
  var TABLE = { ordenes: "granel_ordenes", cargues: "granel_cargues", descargues: "granel_descargues" };
  var COLS = {
    ordenes: ["ord", "orden", "puerto", "producto", "motonave", "bl", "importacion", "transportadora", "kilos", "vehiculos", "obs"],
    cargues: ["fecha", "ord", "veh", "kilos", "kilosManual", "transportadora", "producto", "orden", "lote", "puerto", "cumplimiento"],
    descargues: ["ord", "ptm", "tis", "puerto", "salida", "placa", "turno", "fechaDescargue", "hora", "peso", "articulo", "transportadora", "motonave", "bl", "remesa", "cc", "conductor"]
  };
  var DB_NAME = { kilosManual: "kilos_manual", fechaDescargue: "fecha_descargue" };
  var APP_NAME = { kilos_manual: "kilosManual", fecha_descargue: "fechaDescargue" };
  var sb, subs = {}, cache = {}, listasCache = null;
  /* Columnas que el panel conoce pero que aún no existen en Supabase (p. ej. "cc" antes de correr el SQL del README):
     se dejan de enviar y se avisa, para que lo demás se siga guardando. */
  var sinColumna = {};
  async function conReintento(coll, fn) {
    var res = await fn(), m = res.error && /'(\w+)' column/.exec(res.error.message || "");
    if (m && COLS[coll].map(function (k) { return DB_NAME[k] || k; }).indexOf(m[1]) > -1 && !sinColumna[m[1]]) { sinColumna[m[1]] = true; res = await fn(); }
    return res;
  }

  function toRow(coll, data) {
    var row = {}, ok = COLS[coll];
    Object.keys(data).forEach(function (k) {
      if (ok.indexOf(k) < 0 || sinColumna[DB_NAME[k] || k]) return;
      var v = data[k];
      if (v === undefined) return;
      if (k === "fecha" || k === "fechaDescargue") { if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) v = null; }
      if (k === "salida") { if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v)) v = null; }
      row[DB_NAME[k] || k] = v;
    });
    return row;
  }
  function fromRow(r) {
    var d = {};
    Object.keys(r).forEach(function (k) {
      if (k === "id" || k === "updated_at") return;
      var v = r[k]; if (v === null || v === undefined) return;
      var n = APP_NAME[k] || k;
      if (n === "salida" && typeof v === "string") v = v.slice(0, 16);
      if (n === "orden" && typeof v === "string" && v.trim() !== "" && !isNaN(v)) v = Number(v);
      d[n] = v;
    });
    return d;
  }
  function newId() { return "n" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function fail(err) { var e = new Error(err.message || "error"); e.code = (err.code === "42501" || err.code === "PGRST301" || err.status === 401 || err.status === 403) ? "not_granted" : (err.code || "error"); throw e; }

  function emit(coll) {
    (subs[coll] || []).forEach(function (s) { s(); });
  }
  function snapColl(coll) {
    var m = cache[coll] || new Map();
    return { docs: Array.from(m.entries()).map(function (e) { return { id: e[0], data: function () { return Object.assign({}, e[1]); } }; }), metadata: { hasPendingWrites: false } };
  }
  function snapListas() {
    return { exists: !!listasCache, data: function () { return Object.assign({}, listasCache); }, metadata: { hasPendingWrites: false } };
  }

  async function writeColl(coll, id, data, mode) {
    var m = cache[coll] || (cache[coll] = new Map());
    var prev = m.get(id), nextDoc = mode === "set" ? Object.assign({}, data) : Object.assign({}, prev || {}, data);
    if (mode === "set") m.set(id, nextDoc); else if (prev) m.set(id, nextDoc);
    emit(coll);
    var res;
    res = await conReintento(coll, function () {
      return mode === "set" ? sb.from(TABLE[coll]).upsert(Object.assign({ id: id }, toRow(coll, data), { updated_at: new Date().toISOString() }))
        : sb.from(TABLE[coll]).update(Object.assign(toRow(coll, data), { updated_at: new Date().toISOString() })).eq("id", id);
    });
    if (res.error) { if (prev) m.set(id, prev); else m.delete(id); emit(coll); fail(res.error); }
  }
  async function delColl(coll, id) {
    var m = cache[coll] || (cache[coll] = new Map()), prev = m.get(id);
    m.delete(id); emit(coll);
    var res = await sb.from(TABLE[coll]).delete().eq("id", id);
    if (res.error) { if (prev) m.set(id, prev); emit(coll); fail(res.error); }
  }
  async function writeListas(data, mode) {
    var next = mode === "set" ? Object.assign({}, data) : Object.assign({}, listasCache || {}, data), prev = listasCache;
    listasCache = next; emit("listas");
    var res = await sb.from("granel_listas").upsert({ id: "listas", data: next, updated_at: new Date().toISOString() });
    if (res.error) { listasCache = prev; emit("listas"); fail(res.error); }
  }

  async function loadAll(coll) {
    var all = [], from = 0, step = 1000;
    for (;;) {
      var r = await sb.from(TABLE[coll]).select("*").range(from, from + step - 1);
      if (r.error) throw r.error;
      all = all.concat(r.data);
      if (r.data.length < step) break; from += step;
    }
    var m = new Map(); all.forEach(function (row) { m.set(row.id, fromRow(row)); }); cache[coll] = m;
  }
  function watch(coll) {
    sb.channel("rt-" + coll).on("postgres_changes", { event: "*", schema: "public", table: TABLE[coll] }, function (p) {
      var m = cache[coll] || (cache[coll] = new Map());
      if (p.eventType === "DELETE") m.delete(p.old.id); else m.set(p.new.id, fromRow(p.new));
      emit(coll);
    }).subscribe();
  }
  function watchListas() {
    sb.channel("rt-listas").on("postgres_changes", { event: "*", schema: "public", table: "granel_listas" }, function (p) {
      listasCache = p.eventType === "DELETE" ? null : p.new.data; emit("listas");
    }).subscribe();
  }

  function makeDb() {
    return {
      collection: function (coll) {
        return {
          doc: function () { var id = newId(); return { id: id, set: function (d) { return writeColl(coll, id, d, "set"); } }; },
          onSnapshot: function (ok, bad) {
            (subs[coll] = subs[coll] || []).push(function () { ok(snapColl(coll)); });
            ok(snapColl(coll));
          }
        };
      },
      doc: function (path) {
        var p = path.split("/"), coll = p[0], id = p[1];
        if (coll === "config") {
          return {
            update: function (d) { return writeListas(d, "update"); },
            set: function (d) { return writeListas(d, "set"); },
            onSnapshot: function (ok) { (subs.listas = subs.listas || []).push(function () { ok(snapListas()); }); ok(snapListas()); }
          };
        }
        return {
          update: function (d) { return writeColl(coll, id, d, "update"); },
          set: function (d) { return writeColl(coll, id, d, "set"); },
          delete: function () { return delColl(coll, id); }
        };
      }
    };
  }

  /* ---------- pantalla de acceso ---------- */
  function loginUi() {
    var ov = document.createElement("div");
    ov.id = "login";
    ov.innerHTML =
      '<form>' +
      '<img class="logo" src="assets/italcol-logo.png" alt="Italcol" width="72" height="56">' +
      '<h1>Programación de granel</h1><p class="sub">VGR Italcol del Norte</p>' +
      '<label for="lg-mail">Correo</label><input id="lg-mail" type="email" required autocomplete="username">' +
      '<label for="lg-pass">Contraseña</label><input id="lg-pass" type="password" required autocomplete="current-password">' +
      '<div id="lg-err" role="alert"></div>' +
      '<button id="lg-btn" type="submit">Entrar</button>' +
      '<a id="lg-mode" href="#">Crear cuenta (solo correos autorizados)</a>' +
      '</form>';
    document.body.appendChild(ov);
    return ov;
  }

  window.SBDB = {
    replaceAll: async function (obj) {
      var n = 0;
      for (var coll in TABLE) {
        var docs = obj[coll] || [], keep = new Set(docs.map(function (d) { return d.id; }));
        for (var i = 0; i < docs.length; i += 200) {
          var part = docs.slice(i, i + 200), rows = part;
          var r = await conReintento(coll, function () { rows = part.map(function (d) { return Object.assign({ id: d.id }, toRow(coll, d)); }); return sb.from(TABLE[coll]).upsert(rows); });
          if (r.error) fail(r.error);
          n += rows.length;
        }
        var sobran = Array.from((cache[coll] || new Map()).keys()).filter(function (id) { return !keep.has(id); });
        for (var j = 0; j < sobran.length; j += 100) {
          var del = await sb.from(TABLE[coll]).delete().in("id", sobran.slice(j, j + 100)); if (del.error) fail(del.error);
        }
        await loadAll(coll); emit(coll);
      }
      await writeListas(obj.listas, "set");
      return n;
    },
    importAll: async function (obj) {
      var n = 0;
      for (var coll in TABLE) {
        var docs = obj[coll] || [];
        for (var i = 0; i < docs.length; i += 200) {
          var part = docs.slice(i, i + 200), rows = part;
          var r = await conReintento(coll, function () { rows = part.map(function (d) { return Object.assign({ id: d.id }, toRow(coll, d)); }); return sb.from(TABLE[coll]).upsert(rows); });
          if (r.error) fail(r.error);
          n += rows.length;
        }
        await loadAll(coll); emit(coll);
      }
      if (obj.listas) { await writeListas(obj.listas, "set"); n++; }
      return n;
    },
    faltaColumna: function (c) { return !!sinColumna[c]; },
    signOut: async function () { if (sb) { await sb.auth.signOut(); location.reload(); } },
    connect: function () {
      var cfg = window.SB_CONFIG;
      sb = window.supabase.createClient(cfg.url, cfg.key);
      return new Promise(function (resolve) {
        async function start() {
          try {
            await Promise.all(Object.keys(TABLE).map(loadAll));
            var l = await sb.from("granel_listas").select("data").eq("id", "listas").maybeSingle();
            if (l.error) throw l.error; listasCache = l.data ? l.data.data : null;
            Object.keys(TABLE).forEach(watch); watchListas();
            resolve(makeDb());
          } catch (e) { resolve(null); }
        }
        sb.auth.getSession().then(function (r) {
          if (r.data && r.data.session) { start(); return; }
          var ov = loginUi(), f = ov.querySelector("form"), err = ov.querySelector("#lg-err"), btn = ov.querySelector("#lg-btn");
          var signup = false, mode = ov.querySelector("#lg-mode");
          mode.addEventListener("click", function (e) {
            e.preventDefault(); signup = !signup; err.textContent = "";
            btn.textContent = signup ? "Crear cuenta" : "Entrar";
            mode.textContent = signup ? "Ya tengo cuenta: entrar" : "Crear cuenta (solo correos autorizados)";
            ov.querySelector("#lg-pass").autocomplete = signup ? "new-password" : "current-password";
          });
          f.addEventListener("submit", async function (e) {
            e.preventDefault(); err.className = ""; err.textContent = ""; btn.disabled = true;
            var email = ov.querySelector("#lg-mail").value.trim(), password = ov.querySelector("#lg-pass").value, res;
            if (signup) {
              if (password.length < 8) { err.textContent = "La contraseña debe tener al menos 8 caracteres."; btn.disabled = false; return; }
              res = await sb.auth.signUp({ email: email, password: password, options: { emailRedirectTo: location.origin + location.pathname } });
              btn.disabled = false;
              if (res.error) { err.textContent = "No se pudo crear la cuenta: " + res.error.message; return; }
              if (!res.data.session) { err.className = "ok"; err.textContent = "Listo. Revise su correo, confirme la cuenta y luego entre aquí."; return; }
            } else {
              res = await sb.auth.signInWithPassword({ email: email, password: password });
              btn.disabled = false;
              if (res.error) { err.textContent = "Correo o contraseña incorrectos."; return; }
            }
            ov.remove(); start();
          });
        });
      });
    }
  };
})();
