/* ════════════════════════════════════════════════════════════
   ESTADO GLOBAL
════════════════════════════════════════════════════════════ */
var TOKEN        = sesionLeer("cas_gestor_token");
var TOKEN_TS_KEY = "cas_gestor_ts";
var SESSION_TTL  = 20 * 60 * 60 * 1000; // 20 horas
var filtroActual = "En Observación";
var tipoPago     = "digital";          // "digital" | "fisico"
var voucherB64   = "";                 // base64 del voucher cargado
var voucherNombre = "";
var modoVista    = "activo";           // "activo" (REGISTRO) | "archivo" (ARCHIVO)

/* Almacenamiento tolerante: si el navegador bloquea localStorage (incógnito),
   nunca debe romper la página. */
function sesionLeer(k)       { try { return localStorage.getItem(k) || ""; } catch (e) { return ""; } }
function sesionGuardar(k, v) { try { localStorage.setItem(k, String(v)); } catch (e) {} }
function sesionBorrar(k)     { try { localStorage.removeItem(k); } catch (e) {} }

var API_URL = (window.CASILLEROS_URL || "").trim();

/* ════════════════════════════════════════════════════════════
   COMUNICACIÓN CON APPS SCRIPT (HTTP · solo JSON, sin HTML)
════════════════════════════════════════════════════════════ */
function leerRespuesta(resp) {
  return resp.text().then(function (texto) {
    try { return JSON.parse(texto); }
    catch (e) {
      var fragmento = String(texto || "").replace(/\s+/g, " ").slice(0, 120);
      throw new Error("El servidor respondió algo que no era JSON" +
        (fragmento ? ": «" + fragmento + "…»" : "") +
        ". ¿Publicaste la versión del Web App sin HTML?");
    }
  });
}

function api(cuerpo) {
  if (!API_URL)
    return Promise.reject(new Error("Falta configurar window.CASILLEROS_URL."));
  return fetch(API_URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify(cuerpo)
  })
    .then(leerRespuesta)
    .then(function (r) {
      if (!r || r.ok === false)
        throw new Error((r && r.error) || "No se pudo conectar con el servidor.");
      return r;
    });
}

function obtenerEstado() {
  if (!API_URL)
    return Promise.reject(new Error("Falta configurar window.CASILLEROS_URL."));
  return fetch(API_URL + "?accion=estado")
    .then(leerRespuesta)
    .then(function (r) {
      if (!r || r.ok === false || !r.data)
        throw new Error((r && r.error) || "No se pudo obtener el estado de los casilleros.");
      return r.data;
    });
}

function errMsg(e, fb) { return (e && e.message) || fb || "Error."; }

/* ════════════════════════════════════════════════════════════
   LOGIN
════════════════════════════════════════════════════════════ */
document.getElementById("form-login").addEventListener("submit", function (ev) {
  ev.preventDefault();
  var err = document.getElementById("login-error");
  err.textContent = "Ingresando…";
  api({ accion: "admin", op: "login", clave: document.getElementById("clave").value })
    .then(function (r) {
      if (!r.ok) { err.textContent = r.error || "Error."; return; }
      TOKEN = r.token;
      sesionGuardar("cas_gestor_token", TOKEN);
      if (r.semestre) setSemestrePill(r.semestre);
      entrar();
    })
    .catch(function (e) { err.textContent = errMsg(e, "No se pudo conectar."); });
});

document.getElementById("btn-salir").addEventListener("click", function () {
  var t = TOKEN; limpiarSesion(); mostrarLogin();
  if (t && API_URL) {
    fetch(API_URL, { method:"POST", headers:{"Content-Type":"text/plain;charset=utf-8"},
      body: JSON.stringify({ accion:"admin", op:"logout", tok:t }) }).catch(function(){});
  }
});

function entrar() {
  sesionGuardar(TOKEN_TS_KEY, String(Date.now())); // renovar timestamp en cada ingreso
  toggle("vista-login", false); toggle("vista-dash", true);
  toggle("btn-salir", true);
  cargarResumen(); cargarPeriodo(); cargarLista(); cargarPlano();
}

function mostrarLogin() {
  toggle("vista-dash", false); toggle("vista-verificando", false); toggle("vista-login", true);
  toggle("btn-salir", false);
}

function setSemestrePill(s) {
  var el = document.getElementById("semestre-pill");
  el.textContent = "Semestre " + s;
  el.classList.remove("oculto");
}

/* ════════════════════════════════════════════════════════════
   DASHBOARD — resumen y lista
════════════════════════════════════════════════════════════ */
function cargarResumen() {
  api({ accion: "admin", op: "resumen", tok: TOKEN }).then(function (r) {
    if (!r || !r.ok) { if (r && r.error) sesionCaida(r.error); return; }
    setText("s-obs",    r.conteo["En Observación"] || 0);
    setText("s-act",    r.conteo["Activo"] || 0);
    setText("s-ven",    r.conteo["Vencido"] || 0);
    setText("s-rec",    r.conteo["Rechazado"] || 0);
    setText("s-lib",    r.conteo["Liberado"] || 0);
    setText("s-libres", r.libres);
    var rec = r.recaudacion || {};
    setText("s-cobrado", "S/ " + (rec.cobrado || 0));
    setText("s-pendiente", "S/ " + (rec.pendiente || 0));
    if (r.semestre) setSemestrePill(r.semestre);
    else {
      var pill = document.getElementById("semestre-pill");
      if (pill) pill.classList.add("oculto");
    }
    var tar = r.tarifas || {};
    if (tar.metal != null && tar.melamina != null) {
      setText("stats-nota", "Recaudación estimada por tarifa del período: metal (A) S/ " + tar.metal +
        ", melamina (C) S/ " + tar.melamina + ". No reemplaza el registro contable.");
      setText("ley-a", tar.metal);
      setText("ley-c", tar.melamina);
    }
    if (r.reservasHabilitadas !== undefined) mostrarAvisoReservas(r.reservasHabilitadas, r.motivoPausa);
  }).catch(function () {});
}

function cargarLista() {
  var q = document.getElementById("buscar").value.trim();
  var tbody = document.getElementById("tabla-body");
  tbody.innerHTML = "";
  show("cargando");
  var op = (modoVista === "archivo") ? "listararchivo" : "listar";
  api({ accion: "admin", op: op, tok: TOKEN, estado: filtroActual, q: q })
    .then(function (r) {
      hide("cargando");
      if (!r || !r.ok) { if (r && r.error) sesionCaida(r.error); return; }
      var aviso = document.getElementById("aviso-vacio");
      aviso.textContent = r.data.length ? "" :
        (modoVista === "archivo" ? "Historial vacío: los semestres cerrados aparecen aquí, ordenados del más reciente al más antiguo." :
        (filtroActual ? "No hay registros en \u201c" + filtroActual + "\u201d." : "No hay registros todavía."));
      r.data.forEach(function (f) { tbody.appendChild(construirFila(f)); });
    })
    .catch(function (e) {
      hide("cargando");
      document.getElementById("aviso-vacio").textContent = errMsg(e, "Error de conexión.");
    });
}

/* ════════════════════════════════════════════════════════════
   VISTA DEL CASILLERO — mismo plano que casilleros.html,
   con ficha de los datos registrados al hacer clic en una puerta
════════════════════════════════════════════════════════════ */
var FILAS_PLANO = 4;
var GRUPOS_PLANO = [
  { tipo: "A", cols: 3 }, { tipo: "A", cols: 3 },
  { tipo: "C", cols: 4 }, { tipo: "C", cols: 4 }, { tipo: "A", cols: 3 }
];
var casilleroSeleccionado = "";
var estadoPlano = {};
var fichaSeq = 0;

/** Construye las 68 puertas (36 A + 32 C), igual que el plano público. */
function construirPlanoAdmin() {
  var stage = document.getElementById("admin-stage");
  if (!stage) return;
  stage.innerHTML = "";
  var numPorSerie = { A: 0, C: 0 };

  GRUPOS_PLANO.forEach(function (grupo) {
    var seccion = document.createElement("section");
    seccion.className = "cas-locker-group " + (grupo.tipo === "A" ? "azul" : "celeste");
    var rejilla = document.createElement("div");
    rejilla.className = "cas-grid";
    rejilla.style.gridTemplateColumns = "repeat(" + grupo.cols + ", var(--cas-cell-w))";

    for (var f = 0; f < FILAS_PLANO; f++) {
      for (var c = 0; c < grupo.cols; c++) {
        numPorSerie[grupo.tipo]++;
        var num = grupo.tipo + numPorSerie[grupo.tipo];
        var celda = document.createElement("div");
        celda.className = "cas-cell free admin-cell";
        celda.dataset.num = num;
        celda.tabIndex = 0;
        celda.setAttribute("role", "button");
        celda.setAttribute("aria-label", "Casillero " + num);

        var tag = document.createElement("span");
        tag.className = "cas-tag"; tag.textContent = grupo.tipo;
        var label = document.createElement("span");
        label.className = "cas-num"; label.textContent = numPorSerie[grupo.tipo];
        celda.appendChild(tag); celda.appendChild(label);
        rejilla.appendChild(celda);
      }
    }
    seccion.appendChild(rejilla);
    stage.appendChild(seccion);
  });
  ajustarPlanoAdmin();
}

function ajustarPlanoAdmin() {
  var stage = document.getElementById("admin-stage");
  var wrap = document.querySelector(".cas-admin-stage-wrap");
  if (!stage || !wrap) return;
  if (window.innerWidth < 720) {
    stage.style.transform = "none";
    wrap.style.overflowX = "auto";
    return;
  }
  var ancho = wrap.clientWidth || 700;
  var scale = Math.min(1, ancho / (stage.scrollWidth || 1));
  stage.style.transform = "scale(" + scale + ")";
  wrap.style.overflowX = scale < 1 ? "hidden" : "auto";
}

function pintarPlanoAdmin(puertas) {
  estadoPlano = {};
  (puertas || []).forEach(function (p) { estadoPlano[String(p.n).toUpperCase()] = p.estado; });
  document.querySelectorAll("#admin-stage .cas-cell").forEach(function (celda) {
    var est = estadoPlano[celda.dataset.num] || "Disponible";
    celda.classList.remove("alquilado", "observado", "free");
    if (est === "En Observación") celda.classList.add("observado");
    else if (est === "Disponible") celda.classList.add("free");
    else celda.classList.add("alquilado");
    celda.classList.toggle("selected", celda.dataset.num === casilleroSeleccionado);
  });
}

function cargarPlano() {
  return obtenerEstado().then(function (res) {
    setText("semestre-plano", res.semestre ? "Semestre " + res.semestre : "—");
    pintarPlanoAdmin(res.puertas);
    ajustarPlanoAdmin();
  }).catch(function (e) {
    setText("semestre-plano", "No se pudo cargar el plano.");
    sesionCaida(e);
  });
}

/** Normaliza entradas como "a12", "A012" o " c5 " a "A12" / "C5". */
function canonCasillero(valor) {
  var m = String(valor || "").trim().toUpperCase().match(/^([AC])0*(\d{1,2})$/);
  return m ? m[1] + Number(m[2]) : "";
}

function seleccionarCasillero(num) {
  var canon = canonCasillero(num);
  var panel = document.getElementById("ficha-casillero");
  if (!canon) {
    casilleroSeleccionado = "";
    document.querySelectorAll("#admin-stage .cas-cell.selected").forEach(function (c) { c.classList.remove("selected"); });
    panel.innerHTML = String(num || "").trim()
      ? '<p class="cas-ficha-error">Formato no válido. Usa A1–A36 o C1–C32 (por ejemplo A12 o C5).</p>'
      : '<p class="cas-ficha-vacio">Selecciona un casillero en el plano o escribe su número.</p>';
    return;
  }
  var celda = document.querySelector('#admin-stage .cas-cell[data-num="' + canon + '"]');
  if (!celda) {
    casilleroSeleccionado = "";
    document.querySelectorAll("#admin-stage .cas-cell.selected").forEach(function (c) { c.classList.remove("selected"); });
    panel.innerHTML = '<p class="cas-ficha-error">El casillero ' + esc(canon) + ' no existe en el inventario.</p>';
    return;
  }
  casilleroSeleccionado = canon;
  document.querySelectorAll("#admin-stage .cas-cell.selected").forEach(function (c) { c.classList.remove("selected"); });
  celda.classList.add("selected");
  document.getElementById("buscar-casillero").value = canon;
  cargarFicha(canon);
}

function cargarFicha(num) {
  var panel = document.getElementById("ficha-casillero");
  var seq = ++fichaSeq;
  panel.innerHTML = "";
  var espera = document.createElement("p");
  espera.className = "cas-ficha-cargando";
  espera.textContent = "Consultando casillero " + num + "…";
  panel.appendChild(espera);

  api({ accion: "admin", op: "fichacasillero", tok: TOKEN, numero: num })
    .then(function (r) {
      if (seq !== fichaSeq) return;
      panel.innerHTML = "";
      if (!r || !r.ok) {
        var err = document.createElement("p");
        err.className = "cas-ficha-error";
        err.textContent = (r && r.error) || "No se pudo consultar el casillero.";
        panel.appendChild(err);
        sesionCaida(r && r.error);
        return;
      }
      renderFicha(panel, r.data);
    })
    .catch(function (e) {
      if (seq !== fichaSeq) return;
      panel.innerHTML = "";
      var err = document.createElement("p");
      err.className = "cas-ficha-error";
      err.textContent = errMsg(e, "Error de conexión.");
      panel.appendChild(err);
      sesionCaida(e);
    });
}

function fichaSeccion(titulo, abierto) {
  var d = document.createElement("details");
  d.className = "cas-ficha-seccion";
  if (abierto) d.open = true;
  var s = document.createElement("summary");
  s.textContent = titulo;
  d.appendChild(s);
  return d;
}

function renderFicha(panel, d) {
  var inv = d.inventario || {};
  var regs = d.registros || [];
  var r = regs[0] || null;
  var badgeClass = {
    "Ocupado": "b-activo", "En Observación": "b-obs", "Disponible": "b-liberado"
  }[inv.estado] || "b-liberado";

  // Encabezado: número, serie/tarifa y estado del inventario
  var head = document.createElement("div");
  head.className = "cas-ficha-head";
  var izq = document.createElement("div");
  var numEl = document.createElement("div");
  numEl.className = "cas-ficha-num"; numEl.textContent = d.numero;
  var tipoEl = document.createElement("div");
  tipoEl.className = "cas-ficha-tipo";
  tipoEl.textContent = d.serie + " · S/ " + d.tarifa + (d.semestre ? " · " + d.semestre : "");
  izq.appendChild(numEl); izq.appendChild(tipoEl);
  var badge = document.createElement("span");
  badge.className = "badge " + badgeClass;
  badge.textContent = inv.estado || "Sin inventario";
  head.appendChild(izq); head.appendChild(badge);
  panel.appendChild(head);

  // Alerta si hay varios registros vigentes en el mismo casillero
  var vigentes = regs.filter(function (x) { return x.estado === "Activo" || x.estado === "En Observación"; });
  if (vigentes.length > 1) {
    var alerta = document.createElement("div");
    alerta.className = "cas-ficha-alerta";
    alerta.textContent = "Este casillero tiene " + vigentes.length + " registros vigentes. Revisa la lista de registros y el reporte de conflictos.";
    panel.appendChild(alerta);
  }

  // Datos registrados (el más vigente)
  var caja = cajaDetalle("Datos registrados");
  if (r) {
    kvDetalle(caja, "Código", r.codigo);
    kvDetalle(caja, "Nombre", r.nombre);
    kvDetalle(caja, "Ciclo", r.ciclo || "—");
    kvDetalle(caja, "Correo", r.correo || "—");
    kvDetalle(caja, "Celular", r.telefono || "—");
    kvDetalle(caja, "Semestre", r.semestre || "—");
    kvDetalle(caja, "Inicio", r.inicio || "—");
    kvDetalle(caja, "Vence", r.vencimiento || "—");
    kvDetalle(caja, "Renovaciones", String(r.renovaciones || 0));
    kvDetalle(caja, "Estado", r.estado || "—");
  } else {
    var vacio = document.createElement("p");
    vacio.className = "cas-ficha-vacio";
    vacio.style.padding = "10px 0";
    vacio.textContent = "Sin registros en el semestre activo.";
    caja.appendChild(vacio);
  }
  // Cuerpo: datos registrados + voucher, en dos columnas
  var cuerpo = document.createElement("div");
  cuerpo.className = "cas-ficha-cuerpo";
  cuerpo.appendChild(caja);

  // Acciones contextuales (mismas que en la tabla / modal de detalle)
  var acciones = document.createElement("div");
  acciones.className = "cas-ficha-acciones";
  if (r && r.estado === "En Observación") {
    acciones.appendChild(crearBtn("Aprobar", "btn btn-sm btn-verde-2", function () { aprobar(r.codigo); }));
    acciones.appendChild(crearBtnRechazar(r));
  } else if (r && r.estado !== "Rechazado" && r.estado !== "Liberado") {
    acciones.appendChild(crearBtn("Liberar", "btn btn-sm btn-rojo", function () { liberar(r.codigo); }));
  }
  if (inv.estado === "Disponible") {
    acciones.appendChild(createBtnSimple("Reservar", "btn btn-sm btn-verde", function () { abrirReserva(d.numero); }));
  }
  if (r) {
    acciones.appendChild(createBtnSimple("Detalle", "btn btn-sm btn-azul", function () { verDetalle(r); }));
  }
  if (acciones.children.length) caja.appendChild(acciones);

  // Voucher del registro vigente
  if (r) {
    var secVou = fichaSeccion("Voucher de pago", true);
    if (r.voucher) secVou.appendChild(vistaVoucher(r));
    else {
      var ph = document.createElement("p");
      ph.className = "voucher-ph";
      ph.textContent = "Pago físico en persona (sin voucher digital).";
      secVou.appendChild(ph);
    }
    cuerpo.appendChild(secVou);
  }
  panel.appendChild(cuerpo);

  var extra = document.createElement("div");
  extra.className = "cas-ficha-extra";

  // Otros registros del mismo casillero en este semestre
  if (regs.length > 1) {
    var secReg = fichaSeccion("Otros registros (" + regs.length + ")");
    var ulR = document.createElement("ul"); ulR.className = "cas-ficha-lista";
    regs.slice(0, 10).forEach(function (x) {
      var li = document.createElement("li");
      var b = document.createElement("b");
      b.textContent = x.codigo + " · " + x.nombre;
      li.appendChild(b);
      li.appendChild(document.createTextNode(" — " + x.estado + (x.semestre ? " (" + x.semestre + ")" : "")));
      ulR.appendChild(li);
    });
    secReg.appendChild(ulR);
    extra.appendChild(secReg);
  }

  // Bitácora del casillero
  if ((d.historial || []).length) {
    var secHis = fichaSeccion("Últimos eventos");
    var ulH = document.createElement("ul"); ulH.className = "cas-ficha-lista";
    d.historial.forEach(function (h) {
      var li = document.createElement("li");
      var b = document.createElement("b");
      b.textContent = h.tipo + (h.fecha ? " · " + h.fecha : "");
      li.appendChild(b);
      li.appendChild(document.createTextNode(" — " + h.detalle));
      ulH.appendChild(li);
    });
    secHis.appendChild(ulH);
    extra.appendChild(secHis);
  }

  // Semestres anteriores
  if ((d.archivo || []).length) {
    var secArc = fichaSeccion("Semestres anteriores");
    var ulA = document.createElement("ul"); ulA.className = "cas-ficha-lista";
    d.archivo.forEach(function (a) {
      var li = document.createElement("li");
      var b = document.createElement("b");
      b.textContent = a.semestre || "—";
      li.appendChild(b);
      li.appendChild(document.createTextNode(" · " + a.codigo + " " + a.nombre + " (" + a.estado + ")"));
      ulA.appendChild(li);
    });
    secArc.appendChild(ulA);
    extra.appendChild(secArc);
  }
  if (extra.children.length) panel.appendChild(extra);
}

document.getElementById("admin-stage").addEventListener("click", function (ev) {
  var celda = ev.target.closest(".cas-cell");
  if (celda) seleccionarCasillero(celda.dataset.num);
});
document.getElementById("admin-stage").addEventListener("keydown", function (ev) {
  if (ev.key !== "Enter" && ev.key !== " ") return;
  var celda = ev.target.closest(".cas-cell");
  if (celda) { ev.preventDefault(); seleccionarCasillero(celda.dataset.num); }
});
window.addEventListener("resize", ajustarPlanoAdmin);
construirPlanoAdmin();

function irACasillero() {
  var valor = document.getElementById("buscar-casillero").value;
  if (!valor.trim()) return;
  seleccionarCasillero(valor);
  if (casilleroSeleccionado) {
    document.getElementById("ficha-casillero").scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
}
document.getElementById("btn-ir-casillero").addEventListener("click", irACasillero);
document.getElementById("buscar-casillero").addEventListener("keydown", function (ev) {
  if (ev.key === "Enter") { ev.preventDefault(); irACasillero(); }
});

/* ════════════════════════════════════════════════════════════
   TABLA — construir fila
════════════════════════════════════════════════════════════ */
function construirFila(f) {
  var tr = document.createElement("tr");
  if (f.estado === "En Observación") tr.className = "obs";

  var badgeClass = {
    "Activo": "b-activo", "En Observación": "b-obs",
    "Vencido": "b-vencido", "Liberado": "b-liberado", "Rechazado": "b-rechazado"
  }[f.estado] || "b-liberado";

  tr.innerHTML =
    "<td><strong>" + esc(f.codigo) + "</strong></td>" +
    "<td>" + esc(f.nombre) + "<br><small style='color:#64748b'>" + esc(f.ciclo || "—") + "</small></td>" +
    "<td>" + esc(f.telefono) + "</td>" +
    "<td><strong>" + esc(f.casillero) + "</strong></td>" +
    "<td>" + esc(f.semestre || "—") + "</td>" +
    "<td>" + (f.vencimiento || "—") + "</td>" +
    "<td><span class='badge " + badgeClass + "'>" + esc(f.estado) + "</span></td>";

  var tdVou = document.createElement("td");
  tdVou.appendChild(celdaVoucher(f));
  tr.appendChild(tdVou);

  var tdAcc = document.createElement("td");
  tdAcc.className = "acciones";
  tdAcc.appendChild(crearBtnVer(f));
  if (modoVista !== "archivo") {
    if (f.estado === "En Observación") {
      tdAcc.appendChild(crearBtn("Aprobar", "btn btn-sm btn-verde-2", function () { aprobar(f.codigo); }));
      tdAcc.appendChild(crearBtnRechazar(f));
    } else if (f.estado !== "Rechazado" && f.estado !== "Liberado") {
      tdAcc.appendChild(crearBtn("Liberar", "btn btn-sm btn-rojo", function () { liberar(f.codigo); }));
    }
  }

  tr.appendChild(tdAcc);
  return tr;
}

/* Celda de voucher: miniatura liviana (vía thumbnail de Drive) que abre el
   modal de detalle; badge "Físico" si no hay voucher. */
function celdaVoucher(f) {
  if (!f.voucher) {
    var badge = document.createElement("span");
    badge.className = "badge";
    badge.style.cssText = "background:#e0f2fe;color:#0369a1";
    badge.textContent = "Físico";
    return badge;
  }
  var id = driveIdDe(f.voucher);
  var btn = document.createElement("button");
  btn.type = "button";
  btn.className = "btn btn-sm btn-amarillo";
  btn.title = "Ver voucher y datos";
  btn.addEventListener("click", function () { verDetalle(f); });

  var img = document.createElement("img");
  img.src = id ? "https://drive.google.com/thumbnail?id=" + id + "&sz=w80" : f.voucher;
  img.alt = "Voucher";
  img.loading = "lazy";
  img.decoding = "async";
  img.style.cssText = "width:34px;height:34px;object-fit:cover;border-radius:6px;border:1px solid var(--borde);display:block";
  img.addEventListener("error", function () { img.remove(); btn.textContent = "Ver voucher"; });
  btn.appendChild(img);
  return btn;
}

/* Botón "Ver" de la fila: abre el modal de detalle sin confirmación. */
function crearBtnVer(f) {
  var b = document.createElement("button");
  b.type = "button";
  b.className = "btn btn-sm btn-azul";
  b.textContent = "Ver";
  b.addEventListener("click", function () { verDetalle(f); });
  return b;
}

function crearBtn(texto, clases, fn) {
  var b = document.createElement("button");
  b.type = "button"; b.className = clases; b.textContent = texto;
  b.addEventListener("click", function () {
    if (!confirm("¿Confirmar \u201c" + texto + "\u201d para este registro?")) return;
    fn();
  });
  return b;
}

/* Botón Rechazar: pide el motivo antes de confirmar (va al HISTORIAL como
   evento Rechazo y el casillero vuelve a Disponible). */
function crearBtnRechazar(f) {
  return createBtnSimple("Rechazar", "btn btn-sm btn-rojo", function () {
    var motivo = prompt("Motivo del rechazo (se guardará en el histórico):", "");
    if (motivo === null) return;
    rechazar(f.codigo, motivo.trim());
  });
}

/* ════════════════════════════════════════════════════════════
   DETALLE — ventana emergente con casillero, estudiante y voucher
════════════════════════════════════════════════════════════ */
function driveIdDe(url) {
  var m = String(url || "").match(/\/d\/([a-zA-Z0-9_-]+)\//);
  return m ? m[1] : null;
}

function verDetalle(f) {
  var badgeClass = {
    "Activo": "b-activo", "En Observación": "b-obs",
    "Vencido": "b-vencido", "Liberado": "b-liberado", "Rechazado": "b-rechazado"
  }[f.estado] || "b-liberado";

  document.getElementById("detalle-titulo").textContent =
    "Casillero " + f.casillero + " — Detalle";

  var grid = document.createElement("div");
  grid.className = "detalle-grid";

  // Caja: casillero
  var cCas = cajaDetalle("Casillero");
  var big = document.createElement("div");
  big.className = "casillero-big";
  big.textContent = f.casillero;
  cCas.appendChild(big);
  var wBadge = document.createElement("div");
  wBadge.style.cssText = "margin:6px 0 12px";
  var badge = document.createElement("span");
  badge.className = "badge " + badgeClass;
  badge.textContent = f.estado;
  wBadge.appendChild(badge);
  cCas.appendChild(wBadge);
  kvDetalle(cCas, "Semestre", f.semestre || "—");
  kvDetalle(cCas, "Fecha inicio", f.inicio || "—");
  kvDetalle(cCas, "Vence", f.vencimiento || "—");
  kvDetalle(cCas, "Renovaciones", String(f.renovaciones || 0));
  grid.appendChild(cCas);

  // Caja: estudiante
  var cPer = cajaDetalle("Estudiante");
  kvDetalle(cPer, "Código", f.codigo);
  kvDetalle(cPer, "Nombre", f.nombre);
  kvDetalle(cPer, "Ciclo", f.ciclo || "—");
  kvDetalle(cPer, "Correo", f.correo || "—");
  kvDetalle(cPer, "Celular", f.telefono);
  grid.appendChild(cPer);

  // Caja: voucher (a lo ancho)
  var cVou = cajaDetalle("Voucher de pago");
  if (!f.voucher) {
    var ph = document.createElement("div");
    ph.className = "voucher-ph";
    ph.textContent = "Pago físico en persona (sin voucher digital).";
    cVou.appendChild(ph);
  } else {
    cVou.appendChild(vistaVoucher(f));
  }
  cVou.style.gridColumn = "1 / -1";
  grid.appendChild(cVou);

  var cuerpo = document.getElementById("detalle-cuerpo");
  cuerpo.innerHTML = "";
  cuerpo.appendChild(grid);

  // Pie: acciones
  var pie = document.getElementById("detalle-pie");
  pie.innerHTML = "";
  var btnCerrar = createBtnSimple("Cerrar", "btn btn-gris", cerrarDetalle);
  if (modoVista !== "archivo") {
    if (f.estado === "En Observación") {
      pie.appendChild(createBtnSimple("Rechazar", "btn btn-rojo", function () {
        cerrarDetalle();
        var motivo = prompt("Motivo del rechazo:", "");
        if (motivo === null) return;
        rechazar(f.codigo, motivo.trim());
      }));
      pie.appendChild(crearBtn("Aprobar", "btn btn-verde", function () { aprobar(f.codigo); cerrarDetalle(); }));
    } else if (f.estado !== "Rechazado" && f.estado !== "Liberado") {
      pie.appendChild(crearBtn("Liberar", "btn btn-rojo", function () { liberar(f.codigo); cerrarDetalle(); }));
    }
  }
  pie.appendChild(btnCerrar);

  document.getElementById("modal-detalle").classList.add("abierto");
}

function cerrarDetalle() {
  document.getElementById("modal-detalle").classList.remove("abierto");
  document.getElementById("detalle-cuerpo").innerHTML = "";
  document.getElementById("detalle-pie").innerHTML = "";
}

function cajaDetalle(titulo) {
  var c = document.createElement("div");
  c.className = "detalle-caja";
  var h = document.createElement("h3");
  h.textContent = titulo;
  c.appendChild(h);
  return c;
}

function kvDetalle(caja, rotulo, valor) {
  var d = document.createElement("div");
  d.className = "kv";
  var b = document.createElement("b"); b.textContent = rotulo;
  var s = document.createElement("span"); s.textContent = valor;
  d.appendChild(b); d.appendChild(s);
  caja.appendChild(d);
}

function createBtnSimple(texto, clases, fn) {
  var b = document.createElement("button");
  b.type = "button"; b.className = clases; b.textContent = texto;
  b.addEventListener("click", fn);
  return b;
}

/* Miniatura del voucher (thumbnail liviano w500) + acciones. */
function vistaVoucher(f) {
  var wrap = document.createElement("div");
  wrap.className = "detalle-voucher";

  var id = driveIdDe(f.voucher);
  var img = document.createElement("img");
  img.src = id
    ? "https://drive.google.com/thumbnail?id=" + id + "&sz=w500"
    : f.voucher;
  img.alt = "Voucher de " + f.nombre;
  img.loading = "lazy";
  img.decoding = "async";
  img.addEventListener("error", function () {
    var nota = document.createElement("div");
    nota.className = "voucher-ph";
    nota.textContent = "Vista previa no disponible. Ábrelo en Drive con el botón de abajo.";
    wrap.insertBefore(nota, img);
    img.remove();
  });
  wrap.appendChild(img);

  var acciones = document.createElement("div");
  acciones.className = "voucher-acciones";

  var ver = createBtnSimple("Ver voucher completo", "btn btn-sm btn-amarillo", function () {
    abrirLightbox(f.voucher, f.nombre);
  });
  acciones.appendChild(ver);

  var abrir = document.createElement("a");
  abrir.className = "btn btn-sm btn-azul";
  abrir.target = "_blank";
  abrir.rel = "noopener";
  abrir.href = id ? "https://drive.google.com/file/d/" + id + "/view" : f.voucher;
  abrir.textContent = "Abrir en Drive";
  acciones.appendChild(abrir);

  wrap.appendChild(acciones);
  return wrap;
}

// Cerrar detalle al hacer clic fuera de la tarjeta
document.getElementById("modal-detalle").addEventListener("click", function (ev) {
  if (ev.target === this) cerrarDetalle();
});

/* ════════════════════════════════════════════════════════════
   APROBAR / LIBERAR
════════════════════════════════════════════════════════════ */
function aprobar(codigo) {
  api({ accion: "admin", op: "aprobar", tok: TOKEN, codigo: codigo })
    .then(function (r) {
      if (!r.ok) { alert(r.error || "No se pudo aprobar."); return; }
      despuesDeCambio();
    })
    .catch(function (e) { alert(errMsg(e, "Error.")); sesionCaida(e); });
}

function liberar(codigo) {
  api({ accion: "admin", op: "liberar", tok: TOKEN, codigo: codigo })
    .then(function (r) {
      if (!r.ok) { alert(r.error || "No se pudo liberar."); return; }
      despuesDeCambio();
    })
    .catch(function (e) { alert(errMsg(e, "Error.")); sesionCaida(e); });
}

function rechazar(codigo, motivo) {
  api({ accion: "admin", op: "rechazar", tok: TOKEN, codigo: codigo, motivo: motivo })
    .then(function (r) {
      if (!r.ok) { alert(r.error || "No se pudo rechazar."); return; }
      despuesDeCambio();
    })
    .catch(function (e) { alert(errMsg(e, "Error.")); sesionCaida(e); });
}

function despuesDeCambio() {
  cargarResumen(); cargarPeriodo(); cargarLista(); cargarPlano();
  if (casilleroSeleccionado) cargarFicha(casilleroSeleccionado);
}

function sesionCaida(e) {
  if (String((e && e.message) || e).indexOf("Sesión") === 0) {
    alert("Tu sesión expiró. Vuelve a ingresar la contraseña.");
    mostrarLogin();
  }
}

/* ════════════════════════════════════════════════════════════
   GESTIÓN DE SEMESTRE — período, vigencia, vencidos y cierre
════════════════════════════════════════════════════════════ */
var periodoActual = null;
var cierreCodigo  = "";
var modoPeriodo   = "nuevo";

function fechaLegible(iso) {
  var p = String(iso || "").split("-");
  return p.length === 3 ? p[2] + "/" + p[1] + "/" + p[0] : (iso || "—");
}

/** Suma días a una fecha ISO (solo para vista previa en el formulario). */
function sumarDiasAdmin(iso, dias) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(iso || ""))) return "";
  var d = new Date(Date.parse(iso + "T00:00:00Z") + Number(dias || 0) * 86400000);
  return isNaN(d.getTime()) ? "" : d.toISOString().slice(0, 10);
}

function cargarPeriodo() {
  return api({ accion: "admin", op: "periodos", tok: TOKEN })
    .then(function (r) {
      if (!r || !r.ok) { sesionCaida(r && r.error); return; }
      periodoActual = r;
      renderPeriodo(r);
    })
    .catch(function (e) { sesionCaida(e); });
}

function renderPeriodo(d) {
  var per = d.activo;
  var ven = d.ventana || {};
  setText("per-titulo", per ? (per.tipo || "Lectivo") + " activo: " + per.codigo : "Sin período activo");
  setText("per-sub", per
    ? "Vigencia: " + fechaLegible(per.inicio) + " al " + fechaLegible(per.fin) +
      " · Los registros Activos vencen el " + fechaLegible(per.fin) + "."
    : "El portal está pausado. Activa el siguiente período para reanudar reservas y renovaciones.");

  var badge = document.getElementById("per-badge");
  badge.className = "badge " + (per ? (d.vencido ? "b-vencido" : (ven.activa ? "b-obs" : "b-activo")) : "b-liberado");
  badge.textContent = per ? (d.vencido ? "Vencido" : (ven.activa ? "Renovación" : "Activo")) : "Pausado";

  setText("per-dias", (d.diasRestantes == null) ? "—" : (d.diasRestantes < 0 ? "Vencido" : d.diasRestantes));
  setText("per-vencen7", d.porVencer7 || 0);
  setText("per-activos", (d.conteo && d.conteo["Activo"]) || 0);
  setText("per-revision", (d.conteo && d.conteo["En Observación"]) || 0);

  var boxVen = document.getElementById("per-ventana");
  if (boxVen) {
    if (per && ven.configurada) {
      var estadoVen = ven.activa ? "En curso" : (ven.cerrada ? "Cerrada" : "Próxima");
      boxVen.textContent = "Ventana de renovación (" + estadoVen + "): " +
        fechaLegible(ven.inicio) + " al " + fechaLegible(ven.fin) + " (" + ven.dias +
        " día(s)). Reservas nuevas desde el " + fechaLegible(ven.aperturaReservas) +
        ". Sin renovación en plazo, el casillero queda libre para cualquiera.";
      boxVen.className = "periodo-ventana" + (ven.activa ? " en-curso" : "");
    } else {
      boxVen.textContent = "";
      boxVen.className = "periodo-ventana oculto";
    }
  }

  var av = document.getElementById("per-aviso");
  if (d.aviso) {
    av.textContent = d.aviso;
    av.classList.remove("oculto");
    av.classList.toggle("vencido", !!d.vencido);
  } else {
    av.textContent = "";
    av.classList.add("oculto");
    av.classList.remove("vencido");
  }

  toggle("per-acciones-activo", !!per);
  toggle("per-acciones-vacio", !per);
  toggle("per-form-extender", false);
  if (per) {
    document.getElementById("per-nueva-fin").value = per.fin || "";
    document.getElementById("per-tarifa-a").value = per.tarifaMetal;
    document.getElementById("per-tarifa-c").value = per.tarifaMelamina;
  }
  renderHistorialPeriodos(d.periodos || []);
}

function renderHistorialPeriodos(lista) {
  var box = document.getElementById("per-historial");
  box.innerHTML = "";
  if (!lista.length) {
    box.textContent = "Sin períodos registrados.";
    return;
  }
  var tabla = document.createElement("table");
  var thead = document.createElement("thead");
  var trH = document.createElement("tr");
  ["Código", "Tipo", "Inicio", "Fin", "Estado", "Registros", "Tarifas", "Renovación"].forEach(function (h) {
    var th = document.createElement("th"); th.textContent = h; trH.appendChild(th);
  });
  thead.appendChild(trH); tabla.appendChild(thead);

  var tbody = document.createElement("tbody");
  lista.forEach(function (p) {
    var tr = document.createElement("tr");
    [p.codigo, p.tipo || "Lectivo", fechaLegible(p.inicio), fechaLegible(p.fin), p.estado,
      String(p.registros || 0), "A S/ " + p.tarifaMetal + " · C S/ " + p.tarifaMelamina,
      p.renovDias > 0 ? fechaLegible(p.renovInicio) + " → " + fechaLegible(p.renovFin) + " (" + p.renovDias + "d)" : "—"
    ].forEach(function (v) {
      var td = document.createElement("td"); td.textContent = v; tr.appendChild(td);
    });
    tbody.appendChild(tr);
  });
  tabla.appendChild(tbody);
  box.appendChild(tabla);
}

/** Descarga CSV generados por el backend (sin HTML ni hojas nuevas). */
function descargarCsv(tipo, msgId) {
  return api({ accion: "admin", op: "csv", tok: TOKEN, tipo: tipo })
    .then(function (r) {
      var archivos = r.archivos && r.archivos.length
        ? r.archivos
        : [{ nombre: r.nombre || ("export_" + tipo + ".csv"), csv: r.csv || "" }];
      archivos.forEach(function (a) {
        var blob = new Blob([a.csv], { type: "text/csv;charset=utf-8" });
        var url = URL.createObjectURL(blob);
        var link = document.createElement("a");
        link.href = url;
        link.download = a.nombre || "respaldo.csv";
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      });
      if (msgId) setText(msgId, (r.detalle || "Descarga lista.") +
        (archivos.length > 1 ? " (" + archivos.length + " archivos)" : ""));
    })
    .catch(function (e) {
      if (msgId) setText(msgId, "Error: " + errMsg(e, "No se pudo exportar."));
      sesionCaida(e);
    });
}

function abrirCierre() {
  if (!periodoActual || !periodoActual.activo) return;
  cierreCodigo = periodoActual.activo.codigo;
  setText("cierre-lead", "Cierre de " + cierreCodigo + " · vigencia hasta " +
    fechaLegible(periodoActual.activo.fin) + ".");
  setText("cierre-codigo", cierreCodigo);
  setText("cierre-previa", "Cargando vista previa…");
  setText("cierre-error", "");
  setText("cierre-csv-msg", "");
  document.getElementById("cierre-confirmar").value = "";
  document.getElementById("btn-cierre-ejecutar").disabled = true;
  document.getElementById("modal-cierre").classList.add("abierto");

  api({ accion: "admin", op: "vistaprevia", tok: TOKEN })
    .then(function (r) {
      if (!r || !r.ok) { setText("cierre-previa", (r && r.error) || "No se pudo cargar la vista previa."); return; }
      var obs = (periodoActual.conteo && periodoActual.conteo["En Observación"]) || 0;
      var act = (periodoActual.conteo && periodoActual.conteo["Activo"]) || 0;
      var lineas = [
        "Registros Activos: " + act,
        "Activos con fecha vencida (se marcarán Vencido): " + r.total,
        "En revisión (deben resolverse antes de cerrar): " + obs
      ];
      if (r.muestra && r.muestra.length) lineas.push("Ejemplos: " + r.muestra.join(", "));
      if (obs > 0) lineas.push("Aprueba o rechaza esas reservas antes de continuar.");
      setText("cierre-previa", lineas.join("\n"));
    })
    .catch(function (e) { setText("cierre-previa", errMsg(e, "No se pudo cargar la vista previa.")); });
}

function cerrarCierre() {
  document.getElementById("modal-cierre").classList.remove("abierto");
}

/** Abre el formulario de período en modo 'nuevo' o 'configurar' (activo). */
function mostrarFormPeriodo(modo) {
  modoPeriodo = modo;
  var per = (periodoActual && periodoActual.activo) || null;
  var tar = (periodoActual && periodoActual.tarifas) || { metal: 15, melamina: 20 };
  setText("np-error", "");
  document.getElementById("form-periodo").reset();

  var edicion = (modo === "configurar" && !!per);
  setText("modal-periodo-titulo", edicion ? "Configurar semestre" : "Activar período");
  setText("modal-periodo-lead", edicion
    ? "Ajusta vigencia, tipo, tarifas y ventana de renovación del período activo sin cambiar su código ni archivar registros."
    : "El portal permanece pausado hasta que actives un período. Los registros y casilleros continúan como quedaron tras el cierre.");
  setText("btn-np-submit", edicion ? "Guardar configuración" : "Activar período");

  var fCodigo = document.getElementById("np-codigo");
  fCodigo.value = edicion ? per.codigo : "";
  fCodigo.readOnly = edicion;
  document.getElementById("np-tipo").value = edicion ? (per.tipo || "Lectivo") : "Lectivo";
  document.getElementById("np-inicio").value = edicion ? (per.inicio || "") : "";
  document.getElementById("np-fin").value = edicion ? (per.fin || "") : "";
  document.getElementById("np-tarifa-a").value = edicion ? per.tarifaMetal : tar.metal;
  document.getElementById("np-tarifa-c").value = edicion ? per.tarifaMelamina : tar.melamina;
  document.getElementById("np-dias").value = edicion ? (per.renovDias || 0) : 0;
  document.getElementById("np-notas").value = edicion ? (per.notas || "") : "";
  actualizarPreviewVentana();
  document.getElementById("modal-periodo").classList.add("abierto");
  setTimeout(function () { (edicion ? document.getElementById("np-dias") : fCodigo).focus(); }, 100);
}

function abrirPeriodo() { mostrarFormPeriodo("nuevo"); }
function abrirConfigurarPeriodo() {
  if (periodoActual && periodoActual.activo) mostrarFormPeriodo("configurar");
}
function cerrarPeriodo() {
  document.getElementById("modal-periodo").classList.remove("abierto");
}

/** Vista previa en vivo del rango de renovación y apertura de reservas nuevas. */
function actualizarPreviewVentana() {
  var ini = document.getElementById("np-inicio").value;
  var fin = document.getElementById("np-fin").value;
  var dias = Math.floor(Number(document.getElementById("np-dias").value) || 0);
  var el = document.getElementById("np-ventana-preview");
  var codigo = document.getElementById("np-codigo").value.toUpperCase();
  var tipo = document.getElementById("np-tipo");
  if (!tipo.dataset.manual && /-V$|VAC|VERANO/.test(codigo)) tipo.value = "Vacacional";

  var texto = "Sin ventana exclusiva: renovaciones y reservas nuevas están abiertas desde el inicio.";
  if (dias > 0 && /^\d{4}-\d{2}-\d{2}$/.test(ini)) {
    var finVen = sumarDiasAdmin(ini, dias - 1);
    if (fin && finVen > fin) finVen = fin;
    texto = "Ventana de renovación: " + fechaLegible(ini) + " al " + fechaLegible(finVen) +
            " · Reservas nuevas desde el " + fechaLegible(sumarDiasAdmin(finVen, 1)) + ".";
  }
  if (dias > 30) texto = "La ventana no puede superar los 30 días.";
  setText("np-ventana-preview", texto);
}

/* Extender vigencia del período activo */
document.getElementById("btn-per-extender").addEventListener("click", function () {
  var f = document.getElementById("per-form-extender");
  var abrir = f.classList.contains("oculto");
  toggle("per-form-extender", abrir);
  setText("per-extender-msg", "");
  if (abrir && periodoActual && periodoActual.activo)
    document.getElementById("per-nueva-fin").value = periodoActual.activo.fin || "";
});
document.getElementById("btn-per-extender-cancelar").addEventListener("click", function () {
  toggle("per-form-extender", false);
});
document.getElementById("btn-per-extender-aplicar").addEventListener("click", function () {
  var fin = document.getElementById("per-nueva-fin").value;
  var recalc = document.getElementById("per-recalcular").checked;
  if (!fin) { setText("per-extender-msg", "Elige la nueva fecha fin."); return; }
  setText("per-extender-msg", "Aplicando…");
  api({ accion: "admin", op: "extendervigencia", tok: TOKEN, fin: fin, recalcular: recalc })
    .then(function (r) {
      setText("per-extender-msg", r.detalle || "Vigencia actualizada.");
      toggle("per-form-extender", false);
      despuesDeCambio();
    })
    .catch(function (e) {
      setText("per-extender-msg", "Error: " + errMsg(e, "No se pudo extender."));
      sesionCaida(e);
    });
});

/* Marcar vencidos (sin liberar casilleros) */
document.getElementById("btn-per-vencidos").addEventListener("click", function () {
  api({ accion: "admin", op: "vistaprevia", tok: TOKEN })
    .then(function (r) {
      var total = (r && r.total) || 0;
      if (!confirm("Se marcarán como Vencido " + total +
        " registro(s) Activo(s) con fecha pasada.\n\nNo se liberarán casilleros automáticamente. ¿Continuar?")) return;
      return api({ accion: "admin", op: "vencidos", tok: TOKEN }).then(function (x) {
        alert(x.detalle || "Listo.");
        despuesDeCambio();
      });
    })
    .catch(function (e) { alert(errMsg(e, "No se pudo marcar vencidos.")); sesionCaida(e); });
});

/* Tarifas del período activo */
document.getElementById("btn-per-tarifas").addEventListener("click", function () {
  var a = Number(document.getElementById("per-tarifa-a").value);
  var c = Number(document.getElementById("per-tarifa-c").value);
  if (!(a > 0) || !(c > 0)) { setText("per-tarifas-msg", "Ingresa tarifas mayores a cero."); return; }
  setText("per-tarifas-msg", "Guardando…");
  api({ accion: "admin", op: "tarifas", tok: TOKEN, tarifaMetal: a, tarifaMelamina: c })
    .then(function (r) {
      setText("per-tarifas-msg", r.detalle || "Tarifas guardadas.");
      despuesDeCambio();
    })
    .catch(function (e) {
      setText("per-tarifas-msg", "Error: " + errMsg(e, "No se pudo guardar."));
      sesionCaida(e);
    });
});

/* Cierre asistido */
document.getElementById("btn-per-cerrar").addEventListener("click", abrirCierre);
document.getElementById("btn-cierre-csv").addEventListener("click", function () {
  descargarCsv("respaldo", "cierre-csv-msg");
});
document.getElementById("cierre-confirmar").addEventListener("input", function () {
  document.getElementById("btn-cierre-ejecutar").disabled =
    this.value.trim().toUpperCase() !== cierreCodigo;
});
document.getElementById("btn-cierre-ejecutar").addEventListener("click", function () {
  var btn = this;
  setText("cierre-error", "");
  btn.disabled = true; btn.textContent = "Cerrando…";
  api({ accion: "admin", op: "cerrarsemestre", tok: TOKEN,
    codigo: document.getElementById("cierre-confirmar").value.trim() })
    .then(function (r) {
      btn.disabled = false; btn.textContent = "Cerrar semestre";
      cerrarCierre();
      alert((r && r.detalle) || "Semestre cerrado.");
      despuesDeCambio();
      abrirPeriodo();
    })
    .catch(function (e) {
      btn.disabled = false; btn.textContent = "Cerrar semestre";
      setText("cierre-error", errMsg(e, "No se pudo cerrar el semestre."));
      sesionCaida(e);
    });
});
document.getElementById("modal-cierre").addEventListener("click", function (ev) {
  if (ev.target === this) cerrarCierre();
});

/* Activar / configurar período */
document.getElementById("btn-per-abrir").addEventListener("click", abrirPeriodo);
document.getElementById("btn-per-configurar").addEventListener("click", abrirConfigurarPeriodo);
["np-inicio", "np-dias", "np-codigo", "np-fin"].forEach(function (id) {
  document.getElementById(id).addEventListener("input", actualizarPreviewVentana);
});
document.getElementById("np-tipo").addEventListener("change", function () {
  this.dataset.manual = "1";
});
document.getElementById("form-periodo").addEventListener("submit", function (ev) {
  ev.preventDefault();
  var btn = document.getElementById("btn-np-submit");
  var err = document.getElementById("np-error");
  err.textContent = ""; btn.disabled = true;
  var edicion = modoPeriodo === "configurar";
  api({
    accion: "admin", op: edicion ? "configurarperiodo" : "nuevoperiodo", tok: TOKEN,
    codigo: document.getElementById("np-codigo").value.trim(),
    tipo: document.getElementById("np-tipo").value,
    inicio: document.getElementById("np-inicio").value,
    fin: document.getElementById("np-fin").value,
    tarifaMetal: Number(document.getElementById("np-tarifa-a").value),
    tarifaMelamina: Number(document.getElementById("np-tarifa-c").value),
    diasRenovacion: document.getElementById("np-dias").value,
    notas: document.getElementById("np-notas").value.trim()
  })
    .then(function (r) {
      btn.disabled = false;
      cerrarPeriodo();
      alert((r && r.detalle) || (edicion ? "Configuración guardada." : "Período activado."));
      despuesDeCambio();
    })
    .catch(function (e) {
      btn.disabled = false;
      err.textContent = errMsg(e, edicion ? "No se pudo guardar la configuración." : "No se pudo activar el período.");
      sesionCaida(e);
    });
});
document.getElementById("modal-periodo").addEventListener("click", function (ev) {
  if (ev.target === this) cerrarPeriodo();
});

/* CSV desde Opciones avanzadas */
document.getElementById("btn-csv-recaudacion").addEventListener("click", function () {
  descargarCsv("recaudacion");
});
document.getElementById("btn-csv-respaldo").addEventListener("click", function () {
  descargarCsv("respaldo");
});

/* ════════════════════════════════════════════════════════════
   ESTADÍSTICAS HISTÓRICAS (solo lectura)
═══════════════════════════════════════════════════════════ */
function abrirEstadisticas() {
  document.getElementById("modal-estadisticas").classList.add("abierto");
  setText("estadisticas-cuerpo", "Cargando…");
  api({ accion: "admin", op: "estadisticas", tok: TOKEN })
    .then(function (r) {
      if (!r || !r.ok) { setText("estadisticas-cuerpo", (r && r.error) || "No se pudieron cargar."); return; }
      renderEstadisticas(r);
    })
    .catch(function (e) {
      setText("estadisticas-cuerpo", "Error: " + errMsg(e, "No se pudieron cargar."));
      sesionCaida(e);
    });
}

function cerrarEstadisticas() {
  document.getElementById("modal-estadisticas").classList.remove("abierto");
}

function tablaEstadistica(titulo, encabezados, filas) {
  var wrap = document.createElement("div");
  wrap.className = "est-bloque";
  var h = document.createElement("h4");
  h.textContent = titulo;
  wrap.appendChild(h);
  if (!filas.length) {
    var vacio = document.createElement("p");
    vacio.className = "est-vacio";
    vacio.textContent = "Sin datos.";
    wrap.appendChild(vacio);
    return wrap;
  }
  var tabla = document.createElement("table");
  var thead = document.createElement("thead");
  var trH = document.createElement("tr");
  encabezados.forEach(function (t) {
    var th = document.createElement("th"); th.textContent = t; trH.appendChild(th);
  });
  thead.appendChild(trH); tabla.appendChild(thead);
  var tbody = document.createElement("tbody");
  filas.forEach(function (fila) {
    var tr = document.createElement("tr");
    fila.forEach(function (v) {
      var td = document.createElement("td"); td.textContent = String(v == null ? "—" : v); tr.appendChild(td);
    });
    tbody.appendChild(tr);
  });
  tabla.appendChild(tbody);
  wrap.appendChild(tabla);
  return wrap;
}

function renderEstadisticas(d) {
  var box = document.getElementById("estadisticas-cuerpo");
  box.innerHTML = "";
  var s = d.resumen || {};
  var resumen = document.createElement("div");
  resumen.className = "est-resumen";
  [
    ["Registros históricos", s.registros || 0],
    ["Activos hoy", s.activos || 0],
    ["Renovaciones", s.renovaciones || 0],
    ["Períodos", s.periodos || 0],
    ["Metal (A)", (s.metal || 0) + " (" + (s.pctMetal || 0) + "%)"],
    ["Melamina (C)", (s.melamina || 0) + " (" + (s.pctMelamina || 0) + "%)"],
    ["Ciclo que más alquila", (s.masAlquilaCiclo ? s.masAlquilaCiclo.ciclo + " · " + s.masAlquilaCiclo.total : "—")],
    ["Período con más alquileres", (s.masAlquilaPeriodo ? s.masAlquilaPeriodo.codigo + " · " + s.masAlquilaPeriodo.total : "—")],
    ["Casillero más alquilado", (s.casilleroMasAlquilado ? s.casilleroMasAlquilado.casillero + " · " + s.casilleroMasAlquilado.total : "—")]
  ].forEach(function (par) {
    var c = document.createElement("div");
    var b = document.createElement("b"); b.textContent = par[1];
    var sp = document.createElement("span"); sp.textContent = par[0];
    c.appendChild(b); c.appendChild(sp);
    resumen.appendChild(c);
  });
  box.appendChild(resumen);

  box.appendChild(tablaEstadistica("Alquileres por período",
    ["Código", "Tipo", "Vigencia", "Total", "Activos", "Renovaciones", "Recaudación est."],
    (d.porPeriodo || []).map(function (p) {
      return [p.codigo, p.tipo, fechaLegible(p.inicio) + " – " + fechaLegible(p.fin),
        p.total, p.activos, p.renovaciones, "S/ " + p.recaudacionEstimada];
    })));
  box.appendChild(tablaEstadistica("Alquileres por ciclo",
    ["Ciclo", "Total", "Activos", "Renovaciones", "Metal", "Melamina"],
    (d.porCiclo || []).map(function (c) {
      return [c.ciclo, c.total, c.activos, c.renovaciones, c.metal, c.melamina];
    })));
  box.appendChild(tablaEstadistica("Por material y posición física (módulo / fila / columna)",
    ["Módulo", "Serie", "Total", "Metal", "Melamina"],
    (d.porBloque || []).map(function (b) {
      return [b.bloque, b.serie, b.total, b.metal, b.melamina];
    })));
  box.appendChild(tablaEstadistica("Casilleros más alquilados",
    ["Casillero", "Material", "Posición", "Veces"],
    (d.casillerosTop || []).map(function (c) {
      return [c.casillero, c.serie, c.posicion, c.total];
    })));
  box.appendChild(tablaEstadistica("Primeros alquileres (fecha, posición y material)",
    ["Fecha", "Período", "Casillero", "Posición", "Material", "Ciclo"],
    (d.primeros || []).map(function (p) {
      return [fechaLegible(p.fecha), p.semestre, p.casillero, p.posicion, p.material, p.ciclo];
    })));
}

document.getElementById("btn-estadisticas").addEventListener("click", abrirEstadisticas);
document.getElementById("btn-estadisticas-csv").addEventListener("click", function () {
  descargarCsv("estadisticas");
});
document.getElementById("modal-estadisticas").addEventListener("click", function (ev) {
  if (ev.target === this) cerrarEstadisticas();
});

/* ════════════════════════════════════════════════════════════
   CONFIGURACIÓN — diagnóstico y mantenimiento desde el panel
════════════════════════════════════════════════════════════ */
function abrirConfig() {
  document.getElementById("modal-config").classList.add("abierto");
  revisarConfig();
}

function cerrarConfig() {
  document.getElementById("modal-config").classList.remove("abierto");
}

function revisarConfig() {
  reportarConfig("Revisando instalación…");
  api({ accion: "admin", op: "diagnostico", tok: TOKEN })
    .then(function (r) {
      if (!r || !r.ok) {
        reportarConfig("Error: " + ((r && r.error) || "sin respuesta."));
        return;
      }
      renderDiagnostico(r.data);
      pintarToggleReservas(r.data.reservasHabilitadas, r.data.motivoPausa);
    })
    .catch(function (e) { reportarConfig("Error: " + errMsg(e, "sin respuesta.")); sesionCaida(e); });
}

function renderDiagnostico(d) {
  var lineas = [];
  lineas.push("Semestre: " + (d.semestre || "—") + (d.finSemestre ? " (fin " + d.finSemestre + ")" : ""));
  lineas.push("Gestor configurado: " + (d.adminConfigurado ? "sí" : "NO — falta configurarAdmin()"));
  lineas.push("Carpeta de vouchers: " + (d.carpetaVouchers ? "accesible" : "NO accesible (revisa CARPETA_VOUCHER_ID)"));
  lineas.push("Mantenedor 10 min: " + (d.keepAliveInstalado ? "instalado" : "no instalado"));
  lineas.push("");
  (d.hojas || []).forEach(function (h) {
    lineas.push("• " + h.nombre + ": " + (h.existe ? h.filas + " fila(s)" : "falta — se creará al aplicar configuración"));
  });
  lineas.push("Inventario CASILLEROS: " + d.inventario + " de " + d.inventarioEsperado + " esperados");
  reportarConfig(lineas.join("\n"));
}

function pintarToggleReservas(activo, motivo) {
  document.getElementById("cfg-reservas-estado").textContent =
    activo ? "Habilitadas" : "DESHABILITADAS — " + (motivo || "el portal rechaza registrar/renovar");
  document.getElementById("cfg-reservas-toggle").checked = !!activo;
}

document.getElementById("btn-config").addEventListener("click", abrirConfig);
document.getElementById("btn-cfg-revisar").addEventListener("click", revisarConfig);

document.getElementById("btn-cfg-aplicar").addEventListener("click", function () {
  if (!confirm("¿Aplicar configuración?\n\nCrea las hojas que falten y siembra casilleros faltantes. No altera el período activo, no borra datos ni cambia la contraseña.")) return;
  reportarConfig("Aplicando configuración (puede tardar unos segundos)…");
  api({ accion: "admin", op: "aplicarconfig", tok: TOKEN })
    .then(function (r) {
      reportarConfig(r.detalle || (r.error || "Configuración aplicada."));
      revisarConfig();
    })
    .catch(function (e) { reportarConfig("Error: " + errMsg(e, "sin respuesta.")); sesionCaida(e); });
});

document.getElementById("btn-cfg-keepalive").addEventListener("click", function () {
  api({ accion: "admin", op: "keepalive", tok: TOKEN })
    .then(function (r) {
      reportarConfig(r.detalle || (r.error || "Listo."));
      revisarConfig();
    })
    .catch(function (e) { reportarConfig("Error: " + errMsg(e, "sin respuesta.")); sesionCaida(e); });
});

document.getElementById("btn-cfg-vencidos").addEventListener("click", function () {
  api({ accion: "admin", op: "vencidos", tok: TOKEN })
    .then(function (r) {
      reportarConfig(r.detalle || (r.error || "Listo."));
      cargarResumen(); cargarLista();
    })
    .catch(function (e) { reportarConfig("Error: " + errMsg(e, "sin respuesta.")); sesionCaida(e); });
});

document.getElementById("cfg-reservas-toggle").addEventListener("change", function () {
  var activo = this.checked;
  var el = this;
  api({ accion: "admin", op: "reservas", tok: TOKEN, activo: activo })
    .then(function (r) {
      pintarToggleReservas(activo, r.detalle || "");
      mostrarAvisoReservas(activo, (r.detalle && activo) ? "" : undefined);
      cargarResumen(); cargarPeriodo();
    })
    .catch(function (e) {
      el.checked = !activo;
      alert(errMsg(e, "No se pudo cambiar."));
      sesionCaida(e);
    });
});

/* Cambio de contraseña */
var btnCambiarClave = document.getElementById("btn-cambiar-clave");
if (btnCambiarClave) btnCambiarClave.addEventListener("click", abrirClave);
var formClave = document.getElementById("form-clave");
if (formClave) formClave.addEventListener("submit", enviarCambioClave);

/* Conflictos */
var btnConflictos = document.getElementById("btn-conflictos");
if (btnConflictos) btnConflictos.addEventListener("click", cargarConflictos);

function reportarConfig(texto) {
  document.getElementById("cfg-reporte").textContent = texto || "";
}

function mostrarAvisoReservas(activo, motivo) {
  var aviso = document.getElementById("aviso-reservas");
  if (activo) { aviso.textContent = ""; return; }
  aviso.textContent = motivo ||
    "Las reservas y renovaciones del portal están deshabilitadas. Revisa «Gestión de semestre».";
}



/* ════════════════════════════════════════════════════════════
   CONFLICTOS
════════════════════════════════════════════════════════════ */
function cargarConflictos() {
  var box = document.getElementById("conflictos-reporte");
  if (box) box.textContent = "Revisando conflictos…";
  api({ accion: "admin", op: "conflictos", tok: TOKEN })
    .then(function (r) {
      if (!box) return;
      var lista = (r && r.data && r.data.conflictos) || [];
      if (!lista.length) { box.innerHTML = '<span class="ok">No se detectaron conflictos entre REGISTRO e inventario.</span>'; return; }
      box.innerHTML = '<span class="bad">Se detectaron ' + lista.length + ' conflicto(s):</span>\n- ' +
        lista.map(function (c) { return esc(c.detalle); }).join("\n- ");
    })
    .catch(function (e) { if (box) box.textContent = errMsg(e, "No se pudo revisar conflictos."); sesionCaida(e); });
}

/* ════════════════════════════════════════════════════════════
   CAMBIAR CONTRASEÑA
════════════════════════════════════════════════════════════ */
function abrirClave() {
  ["clave-actual","clave-nueva","clave-nueva2"].forEach(function(id){ var el=document.getElementById(id); if(el) el.value=""; });
  var err = document.getElementById("clave-error"); if (err) err.textContent = "";
  document.getElementById("modal-clave").classList.add("abierto");
}
function cerrarClave() { document.getElementById("modal-clave").classList.remove("abierto"); }

function enviarCambioClave(ev) {
  ev.preventDefault();
  var actual = document.getElementById("clave-actual").value;
  var nueva = document.getElementById("clave-nueva").value;
  var nueva2 = document.getElementById("clave-nueva2").value;
  var err = document.getElementById("clave-error");
  var btn = document.getElementById("btn-clave-submit");
  err.textContent = "";
  if (nueva !== nueva2) { err.textContent = "La confirmación no coincide."; return; }
  if (nueva.length < 6) { err.textContent = "La nueva contraseña debe tener al menos 6 caracteres."; return; }
  btn.disabled = true; btn.textContent = "Guardando…";
  api({ accion:"admin", op:"cambiarclave", tok:TOKEN, actual: actual, nueva: nueva })
    .then(function(r) {
      if (r.token) { TOKEN = r.token; sesionGuardar("cas_gestor_token", TOKEN); sesionGuardar(TOKEN_TS_KEY, String(Date.now())); }
      cerrarClave();
      alert("Contraseña actualizada.");
    })
    .catch(function(e) { err.textContent = errMsg(e, "No se pudo cambiar la contraseña."); sesionCaida(e); })
    .finally(function(){ btn.disabled = false; btn.textContent = "Guardar contraseña"; });
}
/* ════════════════════════════════════════════════════════════
   LIGHTBOX — ver voucher
════════════════════════════════════════════════════════════ */
function abrirLightbox(url, nombre) {
  var lb = document.getElementById("lightbox");
  var img = document.getElementById("lb-img");
  var ifrWrap = document.getElementById("lb-iframe-wrap");
  var ifr = document.getElementById("lb-iframe");
  var link = document.getElementById("lb-link");

  document.getElementById("lb-nombre").textContent = nombre || "";
  link.href = url;

  // Google Drive → intenta mostrar como imagen (exportar como JPEG)
  var driveMatch = url.match(/\/d\/([a-zA-Z0-9_-]+)\//);
  var driveId = driveMatch ? driveMatch[1] : null;

  img.style.display = "none";
  ifrWrap.style.display = "none";
  img.decoding = "async";

  if (driveId) {
    // thumbnail de Drive (funciona sin autenticación adicional si es compartido con el dominio)
    var previewUrl = "https://drive.google.com/file/d/" + driveId + "/preview";
    ifr.src = previewUrl;
    ifrWrap.style.display = "block";
    link.href = "https://drive.google.com/file/d/" + driveId + "/view";
    link.textContent = "Abrir en Drive ↗";
  } else {
    img.src = url;
    img.style.display = "block";
    link.href = url;
    link.textContent = "Abrir original ↗";
  }

  lb.classList.add("abierto");
}

function cerrarLightbox() {
  var lb = document.getElementById("lightbox");
  lb.classList.remove("abierto");
  document.getElementById("lb-img").src = "";
  document.getElementById("lb-iframe").src = "";
}

// Cerrar lightbox al hacer clic fuera de la imagen/iframe
document.getElementById("lightbox").addEventListener("click", function (ev) {
  if (ev.target === this) cerrarLightbox();
});

/* ════════════════════════════════════════════════════════════
   FILTROS
════════════════════════════════════════════════════════════ */
document.querySelectorAll(".filtro").forEach(function (b) {
  b.addEventListener("click", function () {
    document.querySelectorAll(".filtro").forEach(function (x) { x.classList.remove("on"); });
    b.classList.add("on");
    filtroActual = b.dataset.estado;
    cargarLista();
  });
});
document.getElementById("buscar").addEventListener("input", cargarLista);

document.getElementById("btn-historial").addEventListener("click", function () {
  modoVista = (modoVista === "archivo") ? "activo" : "archivo";
  this.textContent = (modoVista === "archivo") ? "Semestre activo" : "Historial";
  document.getElementById("btn-nuevo").classList.toggle("oculto", modoVista === "archivo");
  if (modoVista === "archivo") {
    filtroActual = "";
    document.querySelectorAll(".filtro").forEach(function (x) { x.classList.remove("on"); });
    document.querySelector('.filtro[data-estado=""]').classList.add("on");
  } else {
    filtroActual = "En Observación";
    document.querySelectorAll(".filtro").forEach(function (x) { x.classList.remove("on"); });
    document.querySelector('.filtro[data-estado="En Observación"]').classList.add("on");
  }
  cargarLista();
});
/* ════════════════════════════════════════════════════════════
   MODAL NUEVA RESERVA — abrir / cerrar
════════════════════════════════════════════════════════════ */
document.getElementById("btn-nuevo").addEventListener("click", function () { abrirReserva(); });

function abrirReserva(numeroInicial) {
  document.getElementById("reserva-error").textContent = "";
  document.getElementById("form-reserva").reset();
  voucherB64 = ""; voucherNombre = "";
  document.getElementById("r-voucher-nombre").textContent = "";
  document.getElementById("r-preview").classList.remove("visible");
  setTipoPago("digital");

  var sel = document.getElementById("r-casillero");
  sel.innerHTML = "<option value=''>Cargando casilleros…</option>";
  var sugerido = canonCasillero(numeroInicial) ||
    ((estadoPlano[casilleroSeleccionado] === "Disponible") ? casilleroSeleccionado : "");

  document.getElementById("modal-reserva").classList.add("abierto");

  obtenerEstado().then(function (res) {
    sel.innerHTML = "";
    var libres = res.puertas.filter(function (p) { return p.estado === "Disponible"; });
    if (libres.length === 0) {
      sel.innerHTML = "<option value=''>No hay casilleros libres</option>";
      return;
    }
    libres.forEach(function (p) {
      var o = document.createElement("option");
      o.value = p.n; o.textContent = p.n;
      sel.appendChild(o);
    });
    if (sugerido) sel.value = sugerido;
  }).catch(function () {
    sel.innerHTML = "<option value=''>Error al cargar casilleros</option>";
  });

  setTimeout(function () { document.getElementById("r-codigo").focus(); }, 150);
}

function cerrarReserva() {
  document.getElementById("modal-reserva").classList.remove("abierto");
}

// Cerrar al hacer clic en overlay
document.getElementById("modal-reserva").addEventListener("click", function (ev) {
  if (ev.target === this) cerrarReserva();
});

/* ════════════════════════════════════════════════════════════
   TIPO DE PAGO — toggle digital / físico
════════════════════════════════════════════════════════════ */
function setTipoPago(tipo) {
  tipoPago = tipo;
  document.getElementById("tp-digital").classList.toggle("activo", tipo === "digital");
  document.getElementById("tp-fisico").classList.toggle("activo",  tipo === "fisico");
  toggle("seccion-voucher", tipo === "digital");
  toggle("seccion-fisico",  tipo === "fisico");

  // voucher no requerido en físico
  document.getElementById("r-voucher-file").required = (tipo === "digital");

  document.getElementById("modal-reserva-titulo").textContent =
    tipo === "digital" ? "Nueva reserva — con voucher" : "Nueva reserva — pago físico";
  document.getElementById("btn-reserva-submit").textContent =
    tipo === "digital" ? "Enviar a revisión" : "Registrar (activo)";
}

/* Escala imágenes de voucher antes de subirlas: una foto de cámara en alta
   resolución pesa 5-12 MB y "lentejea" la página cuando el gestor la carga.
   Se reduce a máx. 1280 px de lado mayor y se re-codifica en JPEG (~82%).
   PDFs y otros archivos pasan tal cual. */
function escalarImg(file, maxLado, calidad) {
  return new Promise(function (resolve) {
    if (!file.type || file.type.indexOf("image/") !== 0 ||
        !/^image\/(jpeg|png|gif|webp|bmp)$/i.test(file.type)) { resolve(file); return; }
    var url = URL.createObjectURL(file);
    var img = new Image();
    img.onload = function () {
      var ladoMayor = Math.max(img.width, img.height);
      var escala = Math.min(1, maxLado / (ladoMayor || 1));
      if (escala >= 1) { URL.revokeObjectURL(url); resolve(file); return; }
      var ancho = Math.max(1, Math.round(img.width * escala));
      var alto  = Math.max(1, Math.round(img.height * escala));
      var canvas = document.createElement("canvas");
      canvas.width = ancho; canvas.height = alto;
      var ctx = canvas.getContext("2d");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, ancho, alto);
      ctx.drawImage(img, 0, 0, ancho, alto);
      URL.revokeObjectURL(url);
      canvas.toBlob(function (blob) {
        if (!blob) { resolve(file); return; }
        var base = (file.name || "voucher").replace(/\.[^.]*$/, "");
        resolve(new File([blob], base + ".jpg", { type: "image/jpeg" }));
      }, "image/jpeg", calidad);
    };
    img.onerror = function () { URL.revokeObjectURL(url); resolve(file); };
    img.src = url;
  });
}

/* ════════════════════════════════════════════════════════════
   UPLOADER — drag & drop + preview
════════════════════════════════════════════════════════════ */
(function () {
  var fileInput = document.getElementById("r-voucher-file");
  var dropArea  = document.getElementById("drop-reserva");
  var preview   = document.getElementById("r-preview");
  var nombreEl  = document.getElementById("r-voucher-nombre");

  fileInput.addEventListener("change", function () { procesarArchivo(this.files[0]); });

  dropArea.addEventListener("dragover", function (ev) {
    ev.preventDefault(); dropArea.classList.add("drag");
  });
  dropArea.addEventListener("dragleave", function () { dropArea.classList.remove("drag"); });
  dropArea.addEventListener("drop", function (ev) {
    ev.preventDefault(); dropArea.classList.remove("drag");
    if (ev.dataTransfer.files[0]) procesarArchivo(ev.dataTransfer.files[0]);
  });

  function procesarArchivo(file) {
    if (!file) return;
    var esImagen = !!(file.type && file.type.indexOf("image/") === 0);
    var tope = esImagen ? 25 * 1024 * 1024 : 5 * 1024 * 1024;
    if (file.size > tope) {
      alert(esImagen ? "La imagen es demasiado grande." : "El archivo pesa más de 5 MB.");
      return;
    }
    voucherNombre = file.name;
    nombreEl.textContent = "Procesando…";

    escalarImg(file, 1280, 0.82).then(function (archivo) {
      voucherNombre = archivo.name;
      nombreEl.textContent = "✔ " + archivo.name;

      var reader = new FileReader();
      reader.onload = function (ev) {
        var dataUrl = ev.target.result;
        voucherB64 = dataUrl.split(",")[1] || "";

        // Preview solo para imágenes
        if (archivo.type && archivo.type.indexOf("image/") === 0) {
          preview.src = dataUrl;
          preview.classList.add("visible");
        } else {
          preview.classList.remove("visible");
          preview.src = "";
        }
      };
      reader.readAsDataURL(archivo);
    }).catch(function () {});
  }
})();

/* ════════════════════════════════════════════════════════════
   SUBMIT — nueva reserva
════════════════════════════════════════════════════════════ */
document.getElementById("form-reserva").addEventListener("submit", function (ev) {
  ev.preventDefault();
  var err = document.getElementById("reserva-error");
  var btn = document.getElementById("btn-reserva-submit");

  // Validación voucher digital
  if (tipoPago === "digital" && !voucherB64) {
    err.textContent = "Adjunta el voucher de pago antes de continuar.";
    return;
  }

  err.textContent = "Registrando…";
  btn.disabled = true;

  var payload = {
    accion: "admin",
    tok: TOKEN,
    casillero: document.getElementById("r-casillero").value,
    codigo: document.getElementById("r-codigo").value.trim(),
    nombre: document.getElementById("r-nombre").value.trim(),
    ciclo: document.getElementById("r-ciclo").value.trim(),
    correo: document.getElementById("r-correo").value.trim(),
    telefono: document.getElementById("r-celular").value.trim()
  };

  if (tipoPago === "digital") {
    // → pasa por revisión igual que el flujo del estudiante
    payload.op = "presencialConVoucher";
    payload.voucherBase64  = voucherB64;
    payload.voucherNombre  = voucherNombre;
  } else {
    // → activo al instante, sin voucher
    payload.op = "presencial";
  }

  api(payload)
    .then(function (r) {
      btn.disabled = false;
      if (!r.ok) { err.textContent = r.error || "Error al registrar."; return; }
      cerrarReserva();
      despuesDeCambio();
    })
    .catch(function (e) {
      btn.disabled = false;
      err.textContent = errMsg(e, "Error al registrar.");
    });
});

/* ════════════════════════════════════════════════════════════
   UTILIDADES DOM
════════════════════════════════════════════════════════════ */
function toggle(id, visible) {
  var el = document.getElementById(id);
  if (visible) el.classList.remove("oculto");
  else el.classList.add("oculto");
}
function show(id) { toggle(id, true); }
function hide(id) { toggle(id, false); }
function setText(id, v) { document.getElementById(id).textContent = v; }

function esc(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/* Tecla ESC cierra cualquier modal abierto */
document.addEventListener("keydown", function (ev) {
  if (ev.key !== "Escape") return;
  if (document.getElementById("lightbox").classList.contains("abierto")) { cerrarLightbox(); return; }
  if (document.getElementById("modal-detalle").classList.contains("abierto")) { cerrarDetalle(); return; }
  if (document.getElementById("modal-reserva").classList.contains("abierto")) { cerrarReserva(); return; }
  if (document.getElementById("modal-cierre").classList.contains("abierto")) { cerrarCierre(); return; }
  if (document.getElementById("modal-periodo").classList.contains("abierto")) { cerrarPeriodo(); return; }
  if (document.getElementById("modal-config").classList.contains("abierto")) { cerrarConfig(); return; }
  if (document.getElementById("modal-clave").classList.contains("abierto")) { cerrarClave(); return; }
});

/* ════════════════════════════════════════════════════════════
   ARRANQUE
════════════════════════════════════════════════════════════ */
function arrancar() {
  var ts = Number(sesionLeer(TOKEN_TS_KEY) || 0);
  var tokenViejoPorTTL = TOKEN && (Date.now() - ts > SESSION_TTL);

  if (!TOKEN || tokenViejoPorTTL) {
    // Sin token o TTL superado → login directo, sin parpadeo
    if (tokenViejoPorTTL) limpiarSesion();
    mostrarLogin();
    return;
  }

  // Hay token reciente → mostrar "Verificando sesión…" y confirmar con el backend
  toggle("vista-verificando", true);
  toggle("vista-login", false);

  api({ accion: "admin", op: "sesion", tok: TOKEN })
    .then(function (r) {
      toggle("vista-verificando", false);
      if (r && r.ok) {
        if (r.semestre) setSemestrePill(r.semestre);
        entrar();
      } else {
        limpiarSesion();
        mostrarLogin();
      }
    })
    .catch(function () {
      // Error de red / despliegue → no bloquear al gestor, mostrar login limpio
      toggle("vista-verificando", false);
      limpiarSesion();
      mostrarLogin();
    });
}

function limpiarSesion() {
  TOKEN = "";
  sesionBorrar("cas_gestor_token");
  sesionBorrar(TOKEN_TS_KEY);
}

arrancar();
