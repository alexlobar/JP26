/* ============================================================
   store.js — Persistencia y CRUD. Única capa que habla con
   localStorage. No toca el DOM: notifica cambios por suscripción.

   Modelo normalizado: cada colección es { id: entidad } y las
   relaciones van por id (una actividad enlaza placeId/restaurantId
   en vez de copiar la ubicación; las fechas de una ciudad se
   derivan de los días). Así no hay datos duplicados.
   ============================================================ */
window.JT = window.JT || {};

JT.store = (function () {
  'use strict';

  const U = JT.utils;
  const D = JT.data;

  const KEY = 'japonTravel.v1';
  const BACKUP_KEY = 'japonTravel.corrupt-backup';
  const SCHEMA = 1;
  const COLLECTIONS = Object.keys(D.emptyCollections());

  let state = null;
  let listeners = [];
  let writable = true;
  let lastError = null;

  /* ── Carga y guardado ─────────────────────────────────────── */

  function normalize(data) {
    const out = Object.assign(D.emptyCollections(), data);
    COLLECTIONS.forEach(function (c) { if (!out[c] || typeof out[c] !== 'object') out[c] = {}; });
    out.settings = Object.assign({}, D.DEFAULT_SETTINGS, data.settings || {});
    // v1.15.0: el yen ya no se redondea al alza, sino a la baja −1 o −2.
    if (['down1', 'down2', 'down3', 'exact'].indexOf(out.settings.yenRounding) === -1) out.settings.yenRounding = 'down1';
    out.trip = Object.assign({ timezoneOffsetMinutes: 540, mainCurrency: 'JPY', emoji: '🇯🇵' }, data.trip || {});
    out.emergency = Object.assign({}, data.emergency || {}); // ficha de emergencia (sin cifrar: se ve sin PIN)
    out.customTypes = Object.assign({}, data.customTypes || {}); // tus tipos propios de sitio, comida, gasto…
    fixPhrases(out.phrases); // antes de añadir las que falten, para no duplicar las corregidas
    addMissingPhrases(out.phrases);
    addMissingFoods(out.foods);
    addMoveChecklist(out);
    out.schema = SCHEMA;
    return out;
  }

  /** Corrige frases de serie ya guardadas (conserva favorita e id). Las tuyas no se tocan. */
  function fixPhrases(phrases) {
    D.PHRASE_FIXES.forEach(function (f) {
      Object.values(phrases).forEach(function (p) {
        if (!p.isCustom && p.ja === f[0]) { p.ja = f[2]; p.romaji = f[3]; p.es = f[1]; }
      });
    });
  }

  /** v1.17.0: la checklist «Cambio de ciudad» llega una vez a los viajes ya guardados (si la borras, no vuelve). */
  function addMoveChecklist(out) {
    if (out.settings.moveListSeeded) return;
    out.settings.moveListSeeded = true;
    if (Object.values(out.checklists).some((l) => l.section === 'move')) return;
    const ts = Date.now(), id = U.uid('cl'), m = D.MOVE_CHECKLIST;
    out.checklists[id] = { id: id, title: m[0], section: m[1], order: Object.keys(out.checklists).length, createdAt: ts, updatedAt: ts };
    m[2].forEach(function (text, j) {
      const iid = U.uid('ci');
      out.checklistItems[iid] = { id: iid, checklistId: id, text: text, done: false, order: j, createdAt: ts, updatedAt: ts };
    });
  }

  /** Comidas que probar: las de serie llegan a todos los viajes (por su clave); las tuyas se quedan. */
  function addMissingFoods(foods) {
    const known = new Set(Object.values(foods).map((x) => x.key).filter(Boolean));
    const ts = Date.now();
    D.FOODS.forEach(function (f, i) {
      if (known.has(f[0])) return;
      const id = U.uid('fo');
      foods[id] = { id: id, key: f[0], name: f[1], emoji: f[2], where: f[3] || undefined, order: i, tried: false, createdAt: ts, updatedAt: ts };
    });
  }

  /** Las frases de serie nuevas llegan también a los viajes ya guardados (no se pueden borrar, así que no se duplican). */
  function addMissingPhrases(phrases) {
    const known = new Set(Object.values(phrases).map((p) => p.ja));
    const ts = Date.now();
    D.PHRASES.forEach(function (p) {
      if (known.has(p[2])) return;
      const id = U.uid('ph');
      phrases[id] = { id: id, category: p[0], es: p[1], ja: p[2], romaji: p[3], favorite: false, createdAt: ts, updatedAt: ts };
    });
  }

  function load() {
    let raw = null;
    try {
      raw = localStorage.getItem(KEY);
    } catch (e) {
      writable = false;
      lastError = 'El navegador bloquea el almacenamiento: los cambios no se guardarán.';
    }
    if (raw) {
      try {
        state = normalize(JSON.parse(raw));
        syncAllLinks(); // reservas y trayectos guardados antes de la v1.0.5 entran también en el itinerario
        applyCustomTypes();
        save();
        return;
      } catch (e) {
        // Datos corruptos: se guarda una copia para no perderlos y se arranca con el ejemplo.
        try { localStorage.setItem(BACKUP_KEY, raw); } catch (_) { /* sin espacio */ }
        lastError = 'Los datos guardados estaban dañados. Se ha guardado una copia y se carga el viaje de ejemplo.';
      }
    }
    state = normalize(D.sampleTrip());
    syncAllLinks();
    applyCustomTypes();
    save();
  }

  function save() {
    if (!writable) return;
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch (e) {
      lastError = 'No se pudo guardar (almacenamiento lleno o bloqueado). Mira el espacio en Ajustes → Esta instalación y exporta una copia.';
      emit();
    }
  }

  function emit() { listeners.forEach(function (fn) { fn(state); }); }
  let rev = 0; // sube con cada cambio guardado (para saber si «Deshacer» puede dejarlo todo exacto)
  function commit() { rev++; applyCustomTypes(); save(); emit(); }

  /* ── Tus tipos propios (v1.11.0) ──────────────────────────────
     Se guardan en state.customTypes y se añaden a los catálogos de data.js
     (antes de «Otro»), así toda la app los muestra como uno más. */
  const CUSTOM_KINDS = {
    place: ['PLACE', 'places', 'category'], cuisine: ['CUISINE', 'restaurants', 'cuisine'], expense: ['EXPENSE', 'expenses', 'category'],
    activity: ['ACTIVITY', 'activities', 'category'], reservation: ['RESERVATION', 'reservations', 'type']
  };
  const appliedCustom = {};
  function applyCustomTypes() {
    if (!state) return;
    const ct = state.customTypes || {};
    Object.keys(CUSTOM_KINDS).forEach(function (kind) {
      const cat = D[CUSTOM_KINDS[kind][0]], mine = ct[kind] || {};
      (appliedCustom[kind] || []).forEach((k) => { if (!mine[k]) delete cat[k]; });
      const other = cat.other;
      delete cat.other;
      Object.keys(mine).forEach(function (k) {
        cat[k] = [mine[k][0], mine[k][1] || '⭐'];
        if (kind === 'place' && !D.VISIT_MIN[k]) D.VISIT_MIN[k] = 60;
      });
      if (other) cat.other = other; // «Otro» siempre al final
      appliedCustom[kind] = Object.keys(mine);
    });
  }

  function addCustomType(kind, label, emoji) {
    if (locked()) return null;
    if (!CUSTOM_KINDS[kind] || !label) return null;
    const key = U.uid('c_');
    const ct = Object.assign({}, state.customTypes);
    ct[kind] = Object.assign({}, ct[kind], { [key]: [String(label).trim(), (emoji || '').trim() || '⭐'] });
    state.customTypes = ct;
    commit();
    return key;
  }
  function updateCustomType(kind, key, label, emoji) {
    if (locked()) return;
    const ct = Object.assign({}, state.customTypes);
    if (!ct[kind] || !ct[kind][key]) return;
    ct[kind] = Object.assign({}, ct[kind], { [key]: [String(label).trim() || ct[kind][key][0], (emoji || '').trim() || ct[kind][key][1]] });
    state.customTypes = ct;
    commit();
  }
  /** Lo que lo usaba pasa a «Otro» (no se pierde nada). */
  function removeCustomType(kind, key) {
    if (locked()) return;
    const k = CUSTOM_KINDS[kind], ct = Object.assign({}, state.customTypes);
    if (!k || !ct[kind]) return;
    Object.values(state[k[1]]).forEach((x) => { if (x[k[2]] === key) x[k[2]] = 'other'; });
    ct[kind] = Object.assign({}, ct[kind]);
    delete ct[kind][key];
    state.customTypes = ct;
    commit();
  }
  function customTypeUses(kind, key) {
    const k = CUSTOM_KINDS[kind];
    return k ? Object.values(state[k[1]]).filter((x) => x[k[2]] === key).length : 0;
  }
  function subscribe(fn) { listeners.push(fn); return function () { listeners = listeners.filter((f) => f !== fn); }; }
  function get() { return state; }

  /** Viaje archivado (v1.35.0): sólo lectura. Se bloquea cambiar los datos del viaje (los ajustes de la app, la ficha
      de emergencia, importar o empezar otro viaje siguen funcionando). Devuelve true si está bloqueado y lo avisa. */
  function locked() {
    if (!state || !state.settings || !state.settings.archived) return false;
    if (JT.ui && JT.ui.toast) JT.ui.toast('🔒 Viaje archivado: sólo lectura. Para cambiar algo, desarchívalo en «Cerrar el viaje».');
    return true;
  }
  const isArchived = () => !!(state && state.settings && state.settings.archived);

  /* ── CRUD genérico ────────────────────────────────────────── */

  function create(col, data) {
    if (locked()) return null;
    const id = data.id || U.uid(col.slice(0, 2));
    const ts = Date.now();
    state[col][id] = Object.assign({}, data, { id: id, createdAt: ts, updatedAt: ts });
    if (LINKED[col]) syncLinked(col, id);
    commit();
    return id;
  }

  function update(col, id, patch) {
    if (locked()) return;
    const cur = state[col][id];
    if (!cur) return;
    state[col][id] = Object.assign({}, cur, patch, { id: id, updatedAt: Date.now() });
    if (LINKED[col]) syncLinked(col, id);
    commit();
  }

  function remove(col, id) {
    if (locked()) return;
    const s = state;
    const unsetCity = (rec) => Object.values(rec).forEach((v) => { if (v.cityId === id) delete v.cityId; });
    const dropNotes = (scope) => Object.keys(s.notes).forEach((k) => { if (s.notes[k].scope === scope && s.notes[k].refId === id) delete s.notes[k]; });

    if (col === 'days') return; // los días se gestionan con setTripDates
    const entity = s[col][id];
    delete s[col][id];

    if (col === 'cities') {
      ['days', 'places', 'restaurants', 'expenses', 'reservations'].forEach((c) => unsetCity(s[c]));
      dropNotes('city');
    } else if (col === 'places' || col === 'restaurants') {
      // Las actividades enlazadas conservan una copia de la ubicación.
      const key = col === 'places' ? 'placeId' : 'restaurantId';
      Object.values(s.activities).forEach((a) => {
        if (a[key] === id) {
          delete a[key];
          a.location = { name: entity && entity.name, address: entity && entity.address, coords: entity && entity.coords };
        }
      });
      dropNotes(col === 'places' ? 'place' : 'restaurant');
    } else if (LINKED[col]) {
      // La actividad creada para la reserva/trayecto se va con él; las que enlazaste tú se quedan, sin enlace.
      const field = LINKED[col];
      Object.values(s.activities).forEach((a) => {
        if (a[field] !== id) return;
        if (a.auto === col) dropActivity(a.id); else delete a[field];
      });
      // El gasto apuntado desde la reserva/trayecto se queda (ya está pagado); sólo pierde el enlace.
      Object.values(s.expenses).forEach((e) => { if (e[field] === id) delete e[field]; });
    } else if (col === 'activities') {
      if (entity) reindex(dayActivities(entity.dayId));
      Object.values(s.expenses).forEach((e) => { if (e.activityId === id) delete e.activityId; });
      // Si era la actividad de una reserva/trayecto, no se vuelve a crear: el usuario la quitó del itinerario.
      const src = entity && entity.auto && s[entity.auto] && s[entity.auto][entity[LINKED[entity.auto]]];
      if (src) src.inItinerary = false;
    } else if (col === 'gifts') {
      Object.values(s.expenses).forEach((e) => { if (e.giftId === id) delete e.giftId; }); // el gasto se queda
    } else if (col === 'travelers') {
      Object.values(s.expenses).forEach((e) => {
        if (e.paidById === id) delete e.paidById;
        e.splitWithIds = (e.splitWithIds || []).filter((t) => t !== id);
      });
    } else if (col === 'checklists') {
      Object.keys(s.checklistItems).forEach((k) => { if (s.checklistItems[k].checklistId === id) delete s.checklistItems[k]; });
    }
    commit();
  }

  /** Borra y devuelve la función de «Deshacer». Si no ha cambiado nada más desde el borrado, todo vuelve exactamente
      como estaba (también lo tocado en cascada: enlaces, actividades, «quién pagó»…); si no, recupera lo borrado. */
  function removeUndoable(col, id) {
    if (locked()) return null;
    const before = JSON.stringify(state), ent = state[col] && state[col][id] ? JSON.parse(JSON.stringify(state[col][id])) : null;
    remove(col, id);
    const at = rev;
    return function undo() {
      if (rev === at) { state = JSON.parse(before); commit(); return true; }
      if (!ent || !state[col] || state[col][id]) return false;
      state[col][id] = ent;
      if (LINKED[col]) syncLinked(col, id);
      if (col === 'activities') reindex(dayActivities(ent.dayId).sort((a, b) => a.order - b.order));
      commit();
      return true;
    };
  }

  /* ── Viaje y ajustes ──────────────────────────────────────── */

  function setTrip(patch) { if (locked()) return; state.trip = Object.assign({}, state.trip, patch); commit(); }
  function setSettings(patch) { state.settings = Object.assign({}, state.settings, patch); commit(); }
  function setEmergency(data) { state.emergency = Object.assign({}, data); commit(); }

  /** Cambia las fechas y regenera los días. Falla si se perderían días con actividades. */
  function setTripDates(start, end) {
    if (locked()) return { ok: false, error: 'El viaje está archivado (sólo lectura)' };
    if (!U.isISODate(start) || !U.isISODate(end)) return { ok: false, error: 'Fechas no válidas' };
    if (end < start) return { ok: false, error: 'La fecha de fin es anterior a la de inicio' };
    const dates = U.dateRange(start, end);
    if (dates.length > 120) return { ok: false, error: 'Máximo 120 días' };
    const keep = new Set(dates);
    const lost = Object.values(state.days).filter((d) => !keep.has(d.date));
    // Las actividades de reservas/trayectos no bloquean: siguen a su reserva (y salen del itinerario si queda fuera).
    const blocked = lost.filter((d) => Object.values(state.activities).some((a) => a.dayId === d.id && !a.auto));
    if (blocked.length) return { ok: false, error: 'Hay actividades en ' + blocked.length + ' día(s) que quedarían fuera. Muévelas primero.' };
    const byDate = {};
    Object.values(state.days).forEach((d) => (byDate[d.date] = d));
    const days = {};
    const ts = Date.now();
    dates.forEach((date) => {
      const ex = byDate[date];
      if (ex) days[ex.id] = ex;
      else { const id = U.uid('d'); days[id] = { id: id, date: date, createdAt: ts, updatedAt: ts }; }
    });
    state.days = days;
    state.trip = Object.assign({}, state.trip, { startDate: start, endDate: end });
    syncAllLinks();
    commit();
    return { ok: true };
  }

  /* ── Actividades: orden y hora ────────────────────────────────
     `order` manda; al crear o cambiar la hora, la actividad se coloca
     según su hora y las que no tienen hora mantienen su posición. */

  function dayActivities(dayId) {
    return Object.values(state.activities).filter((a) => a.dayId === dayId).sort((a, b) => a.order - b.order);
  }

  function reindex(list) { list.forEach((a, i) => { state.activities[a.id].order = i; }); }

  function insertIndex(list, time) {
    if (!time) return list.length;
    const i = list.findIndex((a) => a.startTime && U.cmpTime(time, a.startTime) < 0);
    return i === -1 ? list.length : i;
  }

  /* Versiones sin guardar (las usan también las reservas y trayectos); las públicas hacen commit. */

  function insertActivity(data) {
    const id = U.uid('a');
    const ts = Date.now();
    const list = dayActivities(data.dayId);
    const a = Object.assign({ priority: 'medium', status: 'pending' }, data, { id: id, createdAt: ts, updatedAt: ts, order: 0 });
    state.activities[id] = a;
    list.splice(data.order !== undefined ? data.order : insertIndex(list, data.startTime), 0, a);
    reindex(list);
    return id;
  }

  function placeActivity(id, patch) {
    const cur = state.activities[id];
    const upd = Object.assign({}, cur, patch, { id: id, updatedAt: Date.now() });
    state.activities[id] = upd;
    const timeChanged = 'startTime' in patch && patch.startTime !== cur.startTime;
    const dayChanged = 'dayId' in patch && patch.dayId !== cur.dayId;
    if (timeChanged || dayChanged) {
      if (dayChanged) reindex(dayActivities(cur.dayId));
      const list = dayActivities(upd.dayId).filter((a) => a.id !== id);
      list.splice(insertIndex(list, upd.startTime), 0, upd);
      reindex(list);
    }
    return { cur: cur, upd: upd, moved: timeChanged || dayChanged };
  }

  function dropActivity(id) {
    const a = state.activities[id];
    if (!a) return;
    delete state.activities[id];
    reindex(dayActivities(a.dayId));
    Object.values(state.expenses).forEach((e) => { if (e.activityId === id) delete e.activityId; });
  }

  function addActivity(data) {
    if (locked()) return null;
    const id = insertActivity(data);
    commit();
    return id;
  }

  function updateActivity(id, patch) {
    if (locked()) return;
    if (!state.activities[id]) return;
    const r = placeActivity(id, patch);
    // Mover la actividad de una reserva/trayecto (de día u hora) mueve también la reserva/trayecto.
    if (r.moved && r.upd.auto) pushToSource(r.upd);
    commit();
  }

  /* ── Reservas y trayectos en el itinerario ────────────────────
     Cada reserva o trayecto con fecha dentro del viaje tiene su
     actividad en ese día (marcada `auto` con la colección de la que
     sale), así aparece en el día, en Inicio y en el Modo viaje.
     - Si ya había una actividad igual (mismo día, hora y tipo), se
       enlaza esa en vez de duplicarla.
     - Al editar la reserva/trayecto se actualiza su actividad; al
       mover la actividad, se mueve la reserva/trayecto.
     - Si quitas la actividad del itinerario, la reserva sigue y no
       se vuelve a crear (`inItinerary: false`). */

  const LINKED = { reservations: 'reservationId', transports: 'transportId' };
  const RES_CATEGORY = { hotel: 'hotel', restaurant: 'restaurant', train: 'transport', flight: 'transport', activity: 'activity', other: 'other' };

  function linkSpec(col, x) {
    if (col === 'reservations') {
      return { date: x.date, startTime: x.time, category: RES_CATEGORY[x.type] || 'other',
        title: JT.data.isLodging(x.type) ? 'Check-in · ' + x.name : x.name, location: x.location };
    }
    const k = D.TRANSPORT[x.kind] || ['Trayecto'];
    const sameDay = !x.arriveDate || x.arriveDate === x.date;
    const end = sameDay && x.departTime && x.arriveTime && U.toMin(x.arriveTime) > U.toMin(x.departTime) ? x.arriveTime : undefined;
    return { date: x.date, startTime: x.departTime, endTime: end, category: 'transport',
      title: k[0] + ' ' + x.origin + ' → ' + x.destination, location: x.origin ? { name: x.origin } : undefined };
  }

  /** ¿La actividad habla del mismo sitio que la reserva? Comparte alguna palabra con sustancia (no «cena», «hotel»…). */
  const GENERIC = ['cena', 'comida', 'almuerzo', 'reserva', 'hotel', 'entrada', 'entradas', 'visita', 'ficticio', 'restaurante'];
  function sameName(name, a) {
    const words = (t) => U.normalize(t).split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && GENERIC.indexOf(w) === -1);
    const mine = words(name), theirs = words(a.title + ' ' + (resolveLocation(a).name || ''));
    return mine.some((w) => theirs.indexOf(w) > -1);
  }

  /** Crea, actualiza o quita la actividad de una reserva/trayecto. No guarda. */
  function syncLinked(col, id) {
    const x = state[col][id], field = LINKED[col];
    if (!x) return;
    const spec = linkSpec(col, x);
    const day = Object.values(state.days).find((d) => d.date === spec.date);
    const linked = Object.values(state.activities).filter((a) => a[field] === id);
    const own = linked.filter((a) => a.auto === col);
    if (x.inItinerary === false || !day) { own.forEach((a) => dropActivity(a.id)); return; }
    if (!linked.length) {
      const twin = spec.startTime && dayActivities(day.id).find((a) => !a[field] && a.startTime === spec.startTime && a.category === spec.category &&
        (col === 'transports' || sameName(x.name, a)));
      if (twin) { twin[field] = id; return; }
      const data = { dayId: day.id, title: spec.title, category: spec.category, startTime: spec.startTime || undefined, endTime: spec.endTime,
        location: spec.location, auto: col, autoTitle: spec.title, isSample: x.isSample || undefined };
      data[field] = id;
      insertActivity(data);
      return;
    }
    own.forEach(function (a) {
      const patch = { dayId: day.id, startTime: spec.startTime || undefined, endTime: spec.endTime, autoTitle: spec.title };
      if (a.title === a.autoTitle) patch.title = spec.title; // si le cambiaste el título, se respeta
      if (!a.placeId && !a.restaurantId && spec.location) patch.location = spec.location;
      placeActivity(a.id, patch);
    });
  }

  /** La actividad de una reserva/trayecto cambió de día u hora: se lleva el cambio a la reserva/trayecto. */
  function pushToSource(a) {
    const src = state[a.auto] && state[a.auto][a[LINKED[a.auto]]];
    const day = state.days[a.dayId];
    if (!src || !day) return;
    // Una estancia de hotel o un vuelo que llega otro día se desplazan enteros.
    const shift = U.diffDays(src.date, day.date);
    const endKey = a.auto === 'reservations' ? 'endDate' : 'arriveDate';
    if (src[endKey] && shift) src[endKey] = U.addDays(src[endKey], shift);
    src.date = day.date;
    src[a.auto === 'reservations' ? 'time' : 'departTime'] = a.startTime;
    src.updatedAt = Date.now();
  }

  /** Repasa todas las reservas y trayectos (al cargar, importar o cambiar fechas). No guarda. */
  function syncAllLinks() {
    Object.keys(LINKED).forEach((col) => Object.keys(state[col]).forEach((id) => syncLinked(col, id)));
    // Actividades automáticas cuya reserva/trayecto ya no existe.
    Object.values(state.activities).forEach((a) => {
      if (a.auto && !(state[a.auto] && state[a.auto][a[LINKED[a.auto]]])) dropActivity(a.id);
    });
  }

  /** Crea una reserva para una actividad que ya existe y las deja enlazadas (sin duplicar la actividad). */
  function addReservationFor(activityId, data) {
    if (locked()) return null;
    const a = state.activities[activityId];
    if (!a) return null;
    const id = U.uid('re');
    const ts = Date.now();
    state.reservations[id] = Object.assign({}, data, { id: id, createdAt: ts, updatedAt: ts });
    a.reservationId = id;
    commit();
    return id;
  }

  /** «Día 3 · jue 21 nov» del día en que quedó la actividad de una reserva/trayecto, o '' si no está en el itinerario. */
  function linkedDayLabel(col, id) {
    const a = Object.values(state.activities).find((x) => x[LINKED[col]] === id);
    const d = a && state.days[a.dayId];
    return d ? 'Día ' + dayNumber(d.id) + ' · ' + U.fmtShort(d.date) : '';
  }

  function toggleDone(id) {
    if (locked()) return;
    const a = state.activities[id];
    if (a) updateActivity(id, { status: a.status === 'done' ? 'pending' : 'done' });
  }

  function duplicateActivity(id) {
    if (locked()) return null;
    const a = state.activities[id];
    if (!a) return null;
    const copy = Object.assign({}, a, { title: a.title + ' (copia)', status: 'pending', order: a.order + 1 });
    // La copia es una actividad normal: no pertenece a la reserva/trayecto del original.
    delete copy.id; delete copy.isSample; delete copy.auto; delete copy.autoTitle; delete copy.reservationId; delete copy.transportId;
    return addActivity(copy);
  }

  function shiftActivity(id, dir) {
    if (locked()) return;
    const a = state.activities[id];
    if (!a) return;
    const list = dayActivities(a.dayId);
    const i = list.findIndex((x) => x.id === id), j = i + dir;
    if (j < 0 || j >= list.length) return;
    const tmp = list[i]; list[i] = list[j]; list[j] = tmp;
    reindex(list);
    commit();
  }

  function sortDayByTime(dayId) {
    if (locked()) return;
    const list = dayActivities(dayId).map((a, i) => ({ a: a, i: i }))
      .sort((x, y) => U.cmpTime(x.a.startTime, y.a.startTime) || x.i - y.i).map((x) => x.a);
    reindex(list);
    commit();
  }

  /* ── Datos completos ──────────────────────────────────────── */

  function replaceAll(data) { state = normalize(data); syncAllLinks(); commit(); }
  function loadSample() { state = normalize(D.sampleTrip()); syncAllLinks(); commit(); }

  function startEmptyTrip(input) {
    const ts = Date.now();
    const days = {};
    U.dateRange(input.startDate, input.endDate).forEach((date) => { const id = U.uid('d'); days[id] = { id: id, date: date, createdAt: ts, updatedAt: ts }; });
    const meId = U.uid('p');
    const next = Object.assign(D.emptyCollections(), D.baseContent(ts), {
      trip: { id: U.uid('t'), name: input.name, emoji: '🇯🇵', startDate: input.startDate, endDate: input.endDate, mainCurrency: input.mainCurrency, totalBudget: input.totalBudget, timezoneOffsetMinutes: 540 },
      settings: Object.assign({}, state.settings, { simulatedDate: '', simulatedTime: '', archived: null, tripClose: null, rateFixed: null, cashCount: null, bankCheck: null, manualRates: state.settings.rateFixed ? {} : state.settings.manualRates }),
      emergency: state.emergency, // la ficha de emergencia es tuya, no del viaje
      customTypes: state.customTypes, // tus tipos propios también
      days: days,
      travelers: {}
    });
    next.travelers[meId] = { id: meId, name: 'Yo', color: '#C8102E', isMe: true, createdAt: ts, updatedAt: ts };
    state = normalize(next);
    commit();
  }

  /** Quita lo de ejemplo; conserva lo del usuario, los días, frases, info y checklists. */
  function removeSample() {
    if (locked()) return;
    const keepBase = ['phrases', 'infoArticles', 'checklists', 'checklistItems', 'days'];
    COLLECTIONS.forEach(function (c) {
      if (keepBase.includes(c)) return;
      Object.keys(state[c]).forEach((k) => { if (state[c][k].isSample) delete state[c][k]; });
    });
    Object.values(state.days).forEach((d) => {
      if (d.cityId && !state.cities[d.cityId]) { delete d.cityId; delete d.title; }
      delete d.isSample;
    });
    syncAllLinks(); // quita las actividades automáticas de las reservas/trayectos de ejemplo
    state.trip = Object.assign({}, state.trip, { isSample: false });
    commit();
  }

  function exportJson() {
    // Los valores sensibles de Documentos están cifrados aparte (vault) y no se exportan.
    return JSON.stringify({ app: 'japon-travel', schema: SCHEMA, exportedAt: new Date().toISOString(), data: state }, null, 2);
  }

  function parseImport(text) {
    let p;
    try { p = JSON.parse(text); } catch (e) { return { ok: false, error: 'El fichero no es un JSON válido' }; }
    if (p && p.app && p.app !== 'japon-travel') return { ok: false, error: 'El fichero es de otra aplicación' };
    const data = p && p.data ? p.data : p;
    if (!data || !data.trip) return { ok: false, error: 'No contiene un viaje de esta app' };
    if ((p.schema || 1) > SCHEMA) return { ok: false, error: 'El fichero es de una versión más nueva de la app' };
    const t = data.trip;
    if (typeof t.name !== 'string' || !U.isISODate(t.startDate) || !U.isISODate(t.endDate)) return { ok: false, error: 'Datos del viaje incompletos (nombre o fechas)' };
    const n = normalize(data);
    const c = (k) => Object.keys(n[k]).length;
    return { ok: true, data: n, summary: t.name + ': ' + c('days') + ' días, ' + c('activities') + ' actividades, ' + c('places') + ' lugares, ' + c('restaurants') + ' restaurantes, ' + c('expenses') + ' gastos, ' + c('notes') + ' notas' };
  }

  /* ── Selectores (derivados, sin guardar) ──────────────────── */

  function sortedDays() { return Object.values(state.days).sort((a, b) => a.date.localeCompare(b.date)); }
  function dayNumber(dayId) { return sortedDays().findIndex((d) => d.id === dayId) + 1; }

  /** Tramos consecutivos en la misma ciudad (Tokyo puede aparecer dos veces). */
  function cityStays() {
    const out = [];
    sortedDays().forEach(function (d) {
      const last = out[out.length - 1];
      if (d.cityId && last && last.cityId === d.cityId && U.diffDays(last.end, d.date) === 1) { last.end = d.date; last.dayIds.push(d.id); }
      else if (d.cityId) out.push({ cityId: d.cityId, start: d.date, end: d.date, dayIds: [d.id], nights: 0 });
    });
    out.forEach(function (s, i) {
      const next = out[i + 1];
      s.nights = U.diffDays(s.start, s.end) + (next && U.diffDays(s.end, next.start) === 1 ? 1 : 0);
    });
    return out;
  }

  /** Ubicación efectiva de una actividad: lugar o restaurante enlazado, o ubicación libre. */
  function resolveLocation(a) {
    if (a.placeId && state.places[a.placeId]) { const p = state.places[a.placeId]; return { source: 'place', refId: p.id, name: p.name, address: p.address, coords: p.coords }; }
    if (a.restaurantId && state.restaurants[a.restaurantId]) { const r = state.restaurants[a.restaurantId]; return { source: 'restaurant', refId: r.id, name: r.name, address: r.address, coords: r.coords }; }
    if (a.location && (a.location.name || a.location.coords || a.location.address)) return Object.assign({ source: 'free' }, a.location);
    return { source: 'none' };
  }

  function now() {
    const s = state.settings;
    return U.tripNow(state.trip.timezoneOffsetMinutes, s.simulatedDate, s.simulatedTime);
  }

  function today(n) {
    n = n || now();
    const days = sortedDays();
    const t = state.trip;
    const phase = n.date < t.startDate ? 'before' : n.date > t.endDate ? 'after' : 'during';
    const day = phase === 'during' ? days.find((d) => d.date === n.date) : phase === 'before' ? days[0] : days[days.length - 1];
    const idx = day ? days.indexOf(day) : -1;
    const nextDiff = days.slice(idx + 1).find((d) => d.cityId && d.cityId !== (day && day.cityId));
    return {
      now: n, phase: phase, day: day, dayNumber: idx + 1, totalDays: days.length,
      daysUntil: Math.max(0, U.diffDays(n.date, t.startDate)),
      city: day && day.cityId ? state.cities[day.cityId] : undefined,
      nextCity: nextDiff ? state.cities[nextDiff.cityId] : undefined
    };
  }

  function travelModeActive() {
    const m = state.settings.travelMode;
    return m === 'on' || (m === 'auto' && today().phase === 'during');
  }

  /** Actividades pendientes desde "ahora". */
  function upcoming(n, limit) {
    const out = [];
    for (const day of sortedDays().filter((d) => d.date >= n.date)) {
      const isToday = day.date === n.date;
      for (const a of dayActivities(day.id)) {
        if (a.status === 'done') continue;
        if (isToday && a.startTime) {
          const s = U.toMin(a.startTime), e = a.endTime ? U.toMin(a.endTime) : s + 60;
          if (e <= n.minutes) continue;
          out.push({ activity: a, day: day, isToday: true, minutesUntil: s - n.minutes, inProgress: s <= n.minutes && n.minutes < e });
        } else out.push({ activity: a, day: day, isToday: isToday, inProgress: false });
        if (out.length >= (limit || 5)) return out;
      }
    }
    return out;
  }

  function reservationsOn(date) {
    return Object.values(state.reservations)
      .filter((r) => r.date === date || (JT.data.isLodging(r.type) && r.endDate && r.date <= date && date < r.endDate))
      .sort((a, b) => U.cmpTime(a.time, b.time));
  }

  /** El hotel donde se duerme la noche de esa fecha (el día de salida ya no cuenta). */
  function hotelTonight(date) {
    return reservationsOn(date).find((r) => JT.data.isLodging(r.type) && (r.endDate ? date < r.endDate : r.date === date));
  }

  /** Las reservas de ese día que NO salen ya en su timeline (p. ej. el hotel las noches sin check-in). */
  function reservationsOffTimeline(day) {
    const inDay = new Set(dayActivities(day.id).map((a) => a.reservationId).filter(Boolean));
    return reservationsOn(day.date).filter((r) => !inDay.has(r.id));
  }

  /** "Dónde estoy" sin GPS: la última actividad empezada de hoy, o el hotel. */
  function inferArea(day, n) {
    if (!day) return undefined;
    let best;
    for (const a of dayActivities(day.id)) {
      const l = resolveLocation(a);
      if (!l.coords) continue;
      if (!best) best = l.coords;
      if (!a.startTime || U.toMin(a.startTime) <= n.minutes) best = l.coords;
    }
    if (best) return best;
    const h = reservationsOn(day.date).find((r) => JT.data.isLodging(r.type) && r.location && r.location.coords);
    return h ? h.location.coords : undefined;
  }

  function savedNear(center, maxKm) {
    return Object.values(state.restaurants).filter((r) => r.coords)
      .map((r) => ({ restaurant: r, km: U.haversine(center, r.coords) }))
      .filter((x) => x.km <= (maxKm || 1.5)).sort((a, b) => a.km - b.km);
  }

  return {
    load, get, isArchived, guard: locked, subscribe, create, update, remove, removeUndoable, setTrip, setSettings, setEmergency, setTripDates,
    addActivity, updateActivity, toggleDone, duplicateActivity, shiftActivity, sortDayByTime, addReservationFor, linkedDayLabel,
    replaceAll, loadSample, startEmptyTrip, removeSample, exportJson, parseImport,
    addCustomType, updateCustomType, removeCustomType, customTypeUses, CUSTOM_KINDS,
    sortedDays, dayNumber, dayActivities, cityStays, resolveLocation, now, today, travelModeActive,
    upcoming, reservationsOn, reservationsOffTimeline, hotelTonight, inferArea, savedNear,
    isWritable: () => writable, lastError: () => lastError, clearError: () => { lastError = null; }
  };
})();
