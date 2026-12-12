/* ============================================================
   views-places.js — Pestaña Sitios (lugares para visitar +
   restaurantes), restaurantes cerca y ciudades.
   ============================================================ */
(function () {
  'use strict';

  const U = JT.utils, D = JT.data, S = JT.store, L = JT.logic, UI = JT.ui, C = JT.cards, SV = JT.services;
  const esc = U.esc;
  const V = JT.views, F = JT.forms, A = JT.actions;
  JT.changes = JT.changes || {};

  A.fav = (el) => { const e = S.get()[el.dataset.col][el.dataset.id]; if (e) S.update(el.dataset.col, e.id, { favorite: !e.favorite }); };
  A.go = (el) => JT.go(el.dataset.to);
  A.back = () => (history.length > 1 ? history.back() : JT.go(''));

  /** Filtro genérico guardado en JT.uiState[view][key]; data-value vacío = quitar. */
  A.filter = function (el) {
    const st = JT.uiState[el.dataset.view];
    const v = el.dataset.value;
    st[el.dataset.key] = st[el.dataset.key] === v && el.dataset.toggle ? '' : v;
    JT.app.render();
  };
  function fchips(view, key, opts, allLabel) {
    const cur = JT.uiState[view][key] || '';
    return '<div class="chips chips--scroll">' + [{ value: '', label: allLabel || 'Todos' }].concat(opts).map((o) =>
      '<button type="button" class="chip chip--btn' + (String(o.value) === String(cur) ? ' is-on' : '') + '" aria-pressed="' + (String(o.value) === String(cur)) + '" data-act="filter" data-view="' + view + '" data-key="' + key + '" data-value="' + esc(o.value) + '"><span>' + (o.emoji ? o.emoji + ' ' : '') + esc(o.label) + '</span></button>').join('') + '</div>';
  }
  JT.fchips = fchips;

  function searchBox(view, placeholder) {
    return '<label class="search"><span class="search__icon">' + U.icon('search', 18) + '</span><input class="input" type="search" placeholder="' + esc(placeholder) + '" value="' + esc(JT.uiState[view].q || '') + '" data-input="filterText" data-view="' + view + '" aria-label="' + esc(placeholder) + '"></label>';
  }
  JT.searchBox = searchBox;
  JT.changes.filterText = (el) => { JT.uiState[el.dataset.view].q = el.value; JT.app.render({ keepFocus: true }); };

  /* ══ SITIOS ══════════════════════════════════════════════════
     Una pestaña con dos listas: «Para visitar» (#/places) y
     «Para comer» (#/food). #/sites abre la última que usaste. */

  /* Sitios en lista o en cuadrícula (se recuerda en este dispositivo mientras la app está abierta). */
  const gridOn = () => JT.uiState.sites.layout === 'grid';
  function layoutToggle() {
    return '<div class="layout-toggle" role="group" aria-label="Vista">' + UI.iconBtn('rows', 'Ver en lista', { act: 'sitesLayout', value: 'list' }, { size: 18, active: !gridOn() }) + UI.iconBtn('grid', 'Ver en cuadrícula', { act: 'sitesLayout', value: 'grid' }, { size: 18, active: gridOn() }) + '</div>';
  }
  A.sitesLayout = (el) => { JT.uiState.sites.layout = el.dataset.value; JT.app.render(); };

  V.sites = (p, q) => ({ food: V.food, dishes: V.dishes, stamps: V.stamps }[JT.uiState.sites.kind] || V.places)(p, q);

  function sitesHeader(kind) {
    const s = S.get();
    JT.uiState.sites.kind = kind;
    const foods = Object.values(s.foods), tried = foods.filter((f) => f.tried).length;
    const tabs = [['visit', 'places', '📍 Visitar', Object.keys(s.places).length], ['food', 'food', '🍜 Comer', Object.keys(s.restaurants).length], ['dishes', 'dishes', '🍱 Probar', tried + '/' + foods.length], ['stamps', 'stamps', '🔖 Sellos', Object.keys(s.stamps || {}).length]];
    // Cuatro pestañas: el número va debajo, para que quepan en el móvil.
    const seg = '<div class="seg seg--4" role="tablist">' + tabs.map((t) => '<button type="button" role="tab" class="seg__item' + (t[0] === kind ? ' is-on' : '') + '" aria-selected="' + (t[0] === kind) + '" data-act="go" data-to="' + t[1] + '">' + t[2] + '<small class="seg__n">' + t[3] + '</small></button>').join('') + '</div>';
    const add = kind === 'food' ? UI.iconBtn('plus', 'Nuevo restaurante', { act: 'newRestaurant', city: JT.uiState.food.city })
      : kind === 'dishes' ? UI.iconBtn('plus', 'Nueva comida', { act: 'newFood' })
      : kind === 'stamps' ? UI.iconBtn('plus', 'Nuevo sello', { act: 'newStamp' })
      : UI.iconBtn('plus', 'Nuevo lugar', { act: 'newPlace', city: JT.uiState.places.city });
    return UI.header({ title: 'Sitios', subtitle: 'Qué ver y dónde comer', actions: UI.iconBtn('clipboard', 'Importar texto o enlace', { act: 'go', to: 'import' }) + add }) + C.sampleBanner() + seg;
  }

  /* ── Para visitar ── */

  V.places = function () {
    const s = S.get(), st = JT.uiState.places, nq = U.normalize(st.q || '');
    const list = Object.values(s.places)
      .filter((p) => !st.city || p.cityId === st.city)
      .filter((p) => !st.cat || p.category === st.cat)
      .filter((p) => !st.status || (st.status === 'fav' ? p.favorite : p.status === st.status))
      .filter((p) => !nq || U.normalize(p.name + ' ' + (p.neighborhood || '') + ' ' + (p.description || '')).indexOf(nq) > -1)
      .sort((a, b) => b.favorite - a.favorite || (a.priority === 'high' ? -1 : 0) - (b.priority === 'high' ? -1 : 0) || a.name.localeCompare(b.name));
    let html = sitesHeader('visit');
    html += '<div class="row search-row">' + searchBox('places', 'Buscar lugares…') + layoutToggle() + '</div>' +
      fchips('places', 'status', [{ value: 'pending', label: 'Pendientes' }, { value: 'visited', label: 'Visitados' }, { value: 'fav', label: '♥ Favoritos' }]) +
      fchips('places', 'city', C.cityOptions(), 'Todas las ciudades') +
      fchips('places', 'cat', D.options(D.PLACE), 'Todas las categorías');
    // Agrupados por ciudad en el orden del viaje, con su color y sus fechas (como el Itinerario).
    html += list.length ? (gridOn() ? C.byCityGroups(list, (p) => C.siteTile(p, false), 'tiles') : C.byCityGroups(list, (p) => C.placeCard(p)))
      : UI.empty('📍', 'Sin lugares', 'Guarda templos, barrios, miradores… o pega un enlace de Google Maps.', UI.btn('Añadir lugar', { data: { act: 'newPlace', city: st.city } }));
    return { html: html };
  };

  V.place = function (p) {
    const s = S.get(), x = s.places[p.id];
    if (!x) return { html: UI.header({ title: 'Lugar no encontrado', back: true }) + UI.empty('📍', 'Este lugar ya no existe') };
    const c = D.PLACE[x.category], city = x.cityId && s.cities[x.cityId];
    const dir = U.directionsUrl(x, null, 'train');
    const linked = Object.values(s.activities).filter((a) => a.placeId === x.id);
    const notes = Object.values(s.notes).filter((n) => n.scope === 'place' && n.refId === x.id);
    let html = UI.header({ back: true, eyebrow: (c[1] + ' ' + c[0] + (city ? ' · ' + city.name : '')).toUpperCase(), title: x.name, subtitle: x.neighborhood,
      actions: UI.iconBtn('heart', 'Favorito', { act: 'fav', col: 'places', id: x.id }, { active: x.favorite }) + UI.iconBtn('share', 'Compartir', { act: 'sharePlace', id: x.id }) + UI.iconBtn('edit', 'Editar', { act: 'editPlace', id: x.id }) });
    if (x.imageUrl) html += '<img class="hero-img" src="' + esc(x.imageUrl) + '" alt="' + esc(x.name) + '" loading="lazy" onerror="this.remove()">';
    html += '<div class="row row--wrap">' + UI.btn(x.status === 'visited' ? 'Visitado' : 'Marcar visitado', { icon: 'check', size: 'sm', variant: x.status === 'visited' ? 'soft' : 'primary', data: { act: 'toggleVisited', id: x.id } }) +
      (dir ? '<a class="btn btn--secondary btn--sm" href="' + esc(dir) + '" target="_blank" rel="noopener">' + U.icon('nav', 16) + '<span>Cómo llegar</span></a>' : '') +
      UI.btn('Al itinerario', { icon: 'calendar', size: 'sm', variant: 'secondary', data: { act: 'newActivity', place: x.id, title: x.name } }) + '</div>';
    html += UI.card('<div class="pills">' + UI.pill('Prioridad ' + D.PRIORITY[x.priority][0].toLowerCase(), x.priority === 'high' ? 'accent' : 'neutral') + UI.openBadge(x.hours) + (x.priceApprox ? UI.pill(x.priceApprox) : '') + '</div>' +
      (x.hours ? UI.listRow({ icon: 'clock', title: 'Horario', sub: x.hours }) : '') +
      (x.address || x.coords ? UI.listRow({ icon: 'pin', title: x.address || 'Ubicación', sub: x.coords ? x.coords.lat.toFixed(5) + ', ' + x.coords.lng.toFixed(5) : '' }) : '<small class="faint">Sin ubicación: edítalo para buscar coordenadas y tener «Cómo llegar».</small>') +
      (x.url ? UI.listRow({ icon: 'link', title: 'Web', sub: x.url, data: { act: 'openUrl', url: x.url } }) : ''), { cls: 'stack' });
    if (x.description) html += UI.section('Descripción', '<p class="pre">' + esc(x.description) + '</p>');
    if (x.notes) html += UI.section('Notas personales', UI.card('<p class="pre">' + esc(x.notes) + '</p>', { tone: 'warn' }));
    if (linked.length) html += UI.section('En el itinerario', UI.card(linked.map((a) => UI.listRow({ icon: 'calendar', title: a.title, sub: (s.days[a.dayId] ? U.fmtDay(s.days[a.dayId].date) : '') + (a.startTime ? ' · ' + a.startTime : ''), data: { act: 'go', to: 'activity/' + a.id } })).join('')));
    html += UI.section('Notas', notes.map((n) => C.noteCard(n, false)).join(''), UI.btn('Nota', { size: 'sm', variant: 'ghost', icon: 'plus', data: { act: 'newNote', scope: 'place', ref: x.id } }));
    return { html: html };
  };

  A.toggleVisited = (el) => { const x = S.get().places[el.dataset.id]; S.update('places', x.id, { status: x.status === 'visited' ? 'pending' : 'visited' }); };
  A.sharePlace = async (el) => { const r = await SV.share(L.sharePlace(S.get().places[el.dataset.id], false)); if (r === 'copied') UI.toast('Copiado'); };

  function hoursHint(v) {
    return v ? (U.parseHours(v) ? '✓ Horario reconocido: se mostrará si está abierto' : 'Formato no reconocido: se mostrará tal cual') : 'Formato: Mo-Su 09:00-17:00 · Tu-Su 10:00-18:00; Mo off · 24/7';
  }
  function bindHoursHint(form) {
    const i = form.querySelector('[name="hours"]'), h = form.querySelector('#hoursHint');
    if (i && h) i.addEventListener('input', () => (h.textContent = hoursHint(i.value.trim())));
  }

  F.place = function (id, def) {
    const s = S.get(), ex = id ? s.places[id] : null;
    def = def || {};
    const x = ex || { name: def.name || '', cityId: def.cityId, category: def.category || 'temple', priority: 'medium', coords: def.coords, url: def.url, address: def.address };
    const body = '<form id="fPlace" class="stack" novalidate>' +
      UI.field('Nombre', UI.input('name', x.name, { placeholder: 'p.ej. Fushimi Inari Taisha', autofocus: !ex && !def.name })) +
      UI.field('Ciudad', UI.chips('cityId', C.cityOptions(), x.cityId, { allowNone: true, noneLabel: 'Sin ciudad' })) +
      UI.field('Categoría', C.typePicker('category', D.PLACE, x.category, 'place')) +
      C.coordsField(x.coords) +
      UI.moreFields(
        UI.field('Prioridad', UI.chips('priority', D.options(D.PRIORITY), x.priority)) +
        '<div class="row row--top">' + UI.field('Barrio', UI.input('neighborhood', x.neighborhood || ''), { optional: true }) + UI.field('Precio aprox.', UI.input('priceApprox', x.priceApprox || '', { placeholder: '≈ ¥500' }), { optional: true }) + '</div>' +
        UI.field('Horario', UI.input('hours', x.hours || ''), { optional: true, hint: hoursHint(x.hours), hintId: 'hoursHint' }) +
        UI.field('Duración de la visita (min)', UI.input('visitMinutes', x.visitMinutes || '', { inputmode: 'numeric', placeholder: String(D.VISIT_MIN[x.category]) }), { optional: true, hint: 'La usa la planificación inteligente del día.' }) +
        UI.field('Dirección', UI.input('address', x.address || ''), { optional: true }) +
        UI.field('Descripción', UI.textarea('description', x.description), { optional: true }) +
        UI.field('Notas personales', UI.textarea('notes', x.notes), { optional: true }) +
        UI.field('URL', UI.input('url', x.url || '', { type: 'url' }), { optional: true }) +
        UI.field('Imagen (URL)', UI.input('imageUrl', x.imageUrl || '', { type: 'url' }), { optional: true, hint: 'Necesita conexión la primera vez que se ve.' }), !!ex) +
      '<p class="error" hidden></p></form>';
    const close = UI.sheet({
      title: ex ? 'Editar lugar' : 'Nuevo lugar', body: body,
      footer: '<div class="row">' + (ex ? UI.btn('Eliminar', { variant: 'danger', icon: 'trash', data: { del: '1' } }) : '') + UI.btn('Guardar', { type: 'submit', form: 'fPlace', block: true }) + '</div>',
      onMount: function (root) {
        const form = root.querySelector('#fPlace');
        bindHoursHint(form);
        C.bindCoords(form, () => { const f = UI.formData(form); return [f.name, f.cityId && s.cities[f.cityId] ? s.cities[f.cityId].name : ''].filter(Boolean).join(', '); });
        const del = root.querySelector('[data-del]');
        if (del) del.addEventListener('click', async () => { if (await UI.confirm('¿Eliminar lugar?', 'Las actividades que lo usan conservarán su ubicación.')) { C.delUndo('places', ex.id, 'Lugar eliminado'); close(); if (location.hash.indexOf(ex.id) > -1) history.back(); } });
        form.addEventListener('submit', function (ev) {
          ev.preventDefault();
          const f = UI.formData(form), err = form.querySelector('.error');
          const vm = f.visitMinutes ? Number(f.visitMinutes) : undefined;
          const problem = !f.name ? 'Escribe un nombre' : f.coords && !C.parseCoords(f.coords) ? 'Coordenadas no válidas (formato: lat, lng)' : vm !== undefined && !(vm > 0) ? 'Duración no válida' : '';
          if (problem) { err.textContent = problem; err.hidden = false; return; }
          const data = { name: f.name, cityId: f.cityId || undefined, category: f.category, coords: C.parseCoords(f.coords), priority: f.priority || 'medium', neighborhood: f.neighborhood || undefined, priceApprox: f.priceApprox || undefined, hours: f.hours || undefined, visitMinutes: vm, address: f.address || undefined, description: f.description || undefined, notes: f.notes || undefined, url: f.url || undefined, imageUrl: f.imageUrl || undefined };
          if (ex) S.update('places', ex.id, data); else S.create('places', Object.assign(data, { status: 'pending', favorite: false }));
          UI.toast(ex ? 'Lugar guardado' : 'Lugar añadido');
          close();
        });
      }
    });
  };
  A.newPlace = (el) => F.place(null, { cityId: el.dataset.city || undefined });
  A.editPlace = (el) => F.place(el.dataset.id);

  /* ── Para comer (restaurantes guardados) ── */

  V.food = function () {
    const s = S.get(), st = JT.uiState.food, t = S.today(), nq = U.normalize(st.q || '');
    if (st.city === undefined) st.city = t.phase === 'during' && t.city ? t.city.id : '';
    const list = Object.values(s.restaurants)
      .filter((r) => !st.city || r.cityId === st.city).filter((r) => !st.cuisine || r.cuisine === st.cuisine)
      .filter((r) => !st.status || (st.status === 'fav' ? r.favorite : r.status === st.status))
      .filter((r) => !nq || U.normalize(r.name + ' ' + (r.neighborhood || '') + ' ' + D.CUISINE[r.cuisine][0] + ' ' + (r.notes || '')).indexOf(nq) > -1)
      .sort((a, b) => b.favorite - a.favorite || a.name.localeCompare(b.name));
    let html = sitesHeader('food');
    html += '<div class="row search-row">' + searchBox('food', 'Buscar restaurantes…') + layoutToggle() + '</div>' +
      fchips('food', 'status', [{ value: 'want', label: 'Quiero ir' }, { value: 'tried', label: 'Probados' }, { value: 'fav', label: '♥ Favoritos' }]) +
      fchips('food', 'city', C.cityOptions(), 'Todas las ciudades') + fchips('food', 'cuisine', D.options(D.CUISINE), 'Toda la comida');
    html += list.length ? (gridOn() ? C.byCityGroups(list, (r) => C.siteTile(r, true), 'tiles') : C.byCityGroups(list, (r) => C.restaurantCard(r)))
      : UI.empty('🍜', 'Nada por aquí', 'Guarda restaurantes que quieras probar o busca cerca de tu próxima actividad.', UI.btn('Añadir restaurante', { data: { act: 'newRestaurant', city: st.city } }));
    return { html: html };
  };

  /* ── Sellos: la colección del viaje (estaciones, templos y santuarios, museos…) ── */
  const STAMP_KIND = { eki: ['Estación', '🚉'], goshuin: ['Templo o santuario', '⛩️'], shop: ['Museo o tienda', '🏛️'], other: ['Otro', '🔖'] };
  function stampCard(x) {
    const k = STAMP_KIND[x.kind] || STAMP_KIND.other;
    return '<button type="button" class="stamp" data-act="editStamp" data-id="' + x.id + '"><span class="stamp__seal" aria-hidden="true">' + k[1] + '</span>' +
      '<span class="stamp__name">' + esc(x.name) + '</span><small class="muted">' + esc([k[0], x.date ? U.fmtShort(x.date) : ''].filter(Boolean).join(' · ')) + '</small>' +
      (x.note ? '<small class="stamp__note">' + esc(x.note) + '</small>' : '') + '</button>';
  }
  V.stamps = function () {
    const s = S.get(), all = Object.values(s.stamps || {}).sort((a, b) => (a.date || '').localeCompare(b.date || '') || a.createdAt - b.createdAt);
    let html = sitesHeader('stamps');
    if (!all.length) return { html: html + UI.empty('🔖', 'Tu colección de sellos', 'En muchas estaciones, templos, santuarios y museos hay sellos para coleccionar. Apunta cada uno: dónde, cuándo y de qué tipo, y ve cuántos llevas en cada ciudad.', UI.btn('Añadir sello', { data: { act: 'newStamp' } })) };
    const byKind = {};
    all.forEach((x) => { const k = STAMP_KIND[x.kind] ? x.kind : 'other'; byKind[k] = (byKind[k] || 0) + 1; });
    html += UI.card('<div class="stamp-hero"><span class="stamp-hero__n mono">' + all.length + '</span><span class="grow"><strong class="block">' + (all.length === 1 ? 'sello' : 'sellos') + ' en tu colección</strong><small class="muted">' +
      Object.keys(byKind).map((k) => STAMP_KIND[k][1] + ' ' + byKind[k]).join(' · ') + '</small></span>' + UI.btn('Añadir', { icon: 'plus', size: 'sm', data: { act: 'newStamp' } }) + '</div>');
    return { html: html + C.byCityGroups(all, stampCard, 'stamps') };
  };
  F.stamp = function (id) {
    const s = S.get(), ex = id ? (s.stamps || {})[id] : null, t = S.today();
    const x = ex || { kind: 'eki', date: t.now.date, cityId: t.phase === 'during' && t.city ? t.city.id : undefined };
    const close = UI.sheet({
      title: ex ? 'Editar sello' : 'Nuevo sello',
      body: '<form id="fStamp" class="stack" novalidate>' + UI.field('Dónde', UI.input('name', x.name || '', { placeholder: 'p.ej. Estación de Kanazawa, Kinkaku-ji…', autofocus: !ex })) +
        UI.field('Tipo', UI.chips('kind', Object.keys(STAMP_KIND).map((k) => ({ value: k, label: STAMP_KIND[k][1] + ' ' + STAMP_KIND[k][0] })), x.kind)) +
        UI.field('Fecha', UI.input('date', x.date || '', { type: 'date' })) +
        UI.field('Ciudad', UI.chips('cityId', C.cityOptions(), x.cityId, { allowNone: true, noneLabel: '—' }), { optional: true }) +
        UI.field('Nota', UI.input('note', x.note || '', { placeholder: 'p.ej. En la página 3 del cuaderno, costó 500 ¥' }), { optional: true }) +
        '<p class="error" hidden></p></form>',
      footer: '<div class="row">' + (ex ? UI.btn('Eliminar', { variant: 'danger', icon: 'trash', data: { del: '1' } }) : '') + UI.btn('Guardar', { type: 'submit', form: 'fStamp', block: true }) + '</div>',
      onMount: function (root) {
        const form = root.querySelector('#fStamp'), del = root.querySelector('[data-del]');
        if (del) del.addEventListener('click', async () => { if (await UI.confirm('¿Eliminar el sello?', ex.name)) { C.delUndo('stamps', ex.id, 'Sello eliminado'); close(); } });
        form.addEventListener('submit', function (ev) {
          ev.preventDefault();
          const f = UI.formData(form), err = form.querySelector('.error');
          if (!f.name) { err.textContent = 'Escribe dónde lo conseguiste'; err.hidden = false; return; }
          const data = { name: f.name, kind: f.kind || 'other', date: f.date || undefined, cityId: f.cityId || undefined, note: f.note || undefined };
          if (ex) S.update('stamps', ex.id, data); else S.create('stamps', data);
          close();
          UI.toast(ex ? 'Sello guardado' : '🔖 ¡Sello nº ' + Object.keys(S.get().stamps).length + '!');
        });
      }
    });
  };
  A.newStamp = () => F.stamp();
  A.editStamp = (el) => F.stamp(el.dataset.id);

  /* ── Por probar: comidas típicas para ir tachando ──
     Al tacharla se guarda la fecha y la ciudad de ese día. Las de serie no se borran; las tuyas sí. */

  function foodRow(f) {
    const s = S.get(), city = f.cityId && s.cities[f.cityId];
    const done = f.tried ? 'Probado' + (f.triedDate ? ' el ' + U.fmtShort(f.triedDate) : '') + (city ? ' en ' + city.name : '') : f.where;
    return '<div class="dish' + (f.tried ? ' is-tried' : '') + '">' +
      '<button type="button" class="dish__check" data-act="toggleFood" data-id="' + f.id + '" aria-pressed="' + !!f.tried + '" aria-label="' + esc((f.tried ? 'Probado: ' : 'Marcar probado: ') + f.name) + '"><span class="check__box">' + U.icon('check', 14) + '</span></button>' +
      '<button type="button" class="dish__main" data-act="editFood" data-id="' + f.id + '"><span class="dish__emoji" aria-hidden="true">' + esc(f.emoji || '🍽️') + '</span>' +
        '<span class="grow"><span class="dish__name">' + esc(f.name) + '</span>' + (done ? '<small class="' + (f.tried ? 'success' : 'muted') + '">' + esc(done) + '</small>' : '') +
        (f.note ? '<small class="dish__note">' + esc(f.note) + '</small>' : '') + '</span></button></div>';
  }

  V.dishes = function () {
    const s = S.get(), t = S.today(), st = JT.uiState.dishes || (JT.uiState.dishes = { show: 'pending' });
    const all = Object.values(s.foods).sort((a, b) => (a.order === undefined ? 999 : a.order) - (b.order === undefined ? 999 : b.order) || (a.createdAt || 0) - (b.createdAt || 0));
    const tried = all.filter((f) => f.tried).length;
    let html = sitesHeader('dishes');
    html += UI.card('<div class="row row--between"><strong>' + tried + ' de ' + all.length + ' probadas</strong><small class="muted">' + (tried === all.length && all.length ? '¡Todas! 🎉' : 'Tacha cada una al probarla') + '</small></div>' + UI.progress(all.length ? tried / all.length : 0, 'success'), { cls: 'stack-sm' });
    html += '<div class="seg" role="tablist">' + [['pending', 'Por probar · ' + (all.length - tried)], ['tried', 'Probadas · ' + tried], ['all', 'Todas']].map((o) =>
      '<button type="button" role="tab" class="seg__item' + (st.show === o[0] ? ' is-on' : '') + '" aria-selected="' + (st.show === o[0]) + '" data-act="dishShow" data-value="' + o[0] + '">' + o[1] + '</button>').join('') + '</div>';
    const list = all.filter((f) => st.show === 'all' || (st.show === 'tried' ? f.tried : !f.tried));
    // Durante el viaje, arriba lo típico de la ciudad donde estás.
    const here = t.phase === 'during' && t.city ? list.filter((f) => f.where && (L.matchCity(f.where) || {}).id === t.city.id) : [];
    if (here.length) html += UI.section('Típico de ' + t.city.name, UI.card(here.map(foodRow).join(''), { cls: 'card--list dishes' }));
    const rest = list.filter((f) => here.indexOf(f) === -1);
    html += rest.length ? UI.section(here.length ? 'El resto' : '', UI.card(rest.map(foodRow).join(''), { cls: 'card--list dishes' }))
      : !here.length ? '<p class="muted center">' + (st.show === 'tried' ? 'Aún no has tachado ninguna.' : '¡Las has probado todas! 🎉') + '</p>' : '';
    return { html: html };
  };
  A.dishShow = (el) => { JT.uiState.dishes.show = el.dataset.value; JT.app.render(); };

  A.toggleFood = function (el) {
    const f = S.get().foods[el.dataset.id];
    if (!f) return;
    if (f.tried) return S.update('foods', f.id, { tried: false, triedDate: undefined, cityId: undefined });
    const t = S.today();
    S.update('foods', f.id, { tried: true, triedDate: S.now().date, cityId: t.phase === 'during' && t.city ? t.city.id : f.cityId });
    UI.toast(f.emoji + ' ' + f.name + ': ¡probado!');
  };

  F.food = function (id) {
    const s = S.get(), ex = id ? s.foods[id] : null;
    const f = ex || { name: '', emoji: '🍽️', tried: false };
    const custom = !ex || !ex.key;
    const close = UI.sheet({
      title: ex ? f.emoji + ' ' + f.name : 'Nueva comida',
      body: '<form id="fFood" class="stack" novalidate>' +
        (custom ? UI.field('Nombre', UI.input('name', f.name || '', { placeholder: 'p.ej. Anguila (unagi)', autofocus: !ex })) + UI.field('Emoji', UI.input('emoji', f.emoji || '🍽️'), { optional: true }) +
          UI.field('Dónde es típica', UI.input('where', f.where || ''), { optional: true }) : (f.where ? '<p class="muted">Típico: ' + esc(f.where) + '</p>' : '')) +
        UI.chipsMulti('tried', [{ value: '1', label: '✓ Ya la he probado' }], f.tried ? ['1'] : []) +
        '<div class="row row--top">' + UI.field('Fecha', UI.input('triedDate', f.triedDate || '', { type: 'date' }), { optional: true }) + '</div>' +
        UI.field('Ciudad', UI.chips('cityId', C.cityOptions(), f.cityId, { allowNone: true, noneLabel: '—' }), { optional: true }) +
        UI.field('¿Qué tal? ¿Dónde?', UI.textarea('note', f.note || '', 'p.ej. El mejor, en un puesto de Dotonbori'), { optional: true }) +
        '<p class="error" hidden></p></form>',
      footer: '<div class="row">' + (ex && custom ? UI.btn('Eliminar', { variant: 'danger', icon: 'trash', data: { del: '1' } }) : '') + UI.btn('Guardar', { type: 'submit', form: 'fFood', block: true }) + '</div>',
      onMount: function (root) {
        const form = root.querySelector('#fFood');
        const del = root.querySelector('[data-del]');
        if (del) del.addEventListener('click', async () => { if (await UI.confirm('¿Eliminar comida?', ex.name)) { C.delUndo('foods', ex.id, 'Comida eliminada'); close(); } });
        form.addEventListener('submit', function (ev) {
          ev.preventDefault();
          const d = UI.formData(form), err = form.querySelector('.error');
          if (custom && !d.name) { err.textContent = 'Escribe un nombre'; err.hidden = false; return; }
          const isTried = !!d.tried;
          const data = { tried: isTried, triedDate: isTried ? d.triedDate || f.triedDate || S.now().date : undefined, cityId: d.cityId || undefined, note: d.note || undefined };
          if (custom) Object.assign(data, { name: d.name, emoji: d.emoji || '🍽️', where: d.where || undefined });
          if (ex) S.update('foods', ex.id, data); else S.create('foods', data);
          UI.toast('Guardado');
          close();
        });
      }
    });
  };
  A.newFood = () => F.food(null);
  A.editFood = (el) => F.food(el.dataset.id);


  V.restaurant = function (p) {
    const s = S.get(), r = s.restaurants[p.id];
    if (!r) return { html: UI.header({ title: 'Restaurante no encontrado', back: true }) + UI.empty('🍜', 'Este restaurante ya no existe') };
    const c = D.CUISINE[r.cuisine], city = r.cityId && s.cities[r.cityId], dir = U.directionsUrl(r, null, 'walk');
    const linked = Object.values(s.activities).filter((a) => a.restaurantId === r.id);
    const notes = Object.values(s.notes).filter((n) => n.scope === 'restaurant' && n.refId === r.id);
    let html = UI.header({ back: true, eyebrow: (c[1] + ' ' + c[0] + (r.priceLevel ? ' · ' + D.PRICE[r.priceLevel] : '')).toUpperCase(), title: r.name, subtitle: [r.neighborhood, city && city.name].filter(Boolean).join(' · '),
      actions: UI.iconBtn('heart', 'Favorito', { act: 'fav', col: 'restaurants', id: r.id }, { active: r.favorite }) + UI.iconBtn('share', 'Compartir', { act: 'shareRestaurant', id: r.id }) + UI.iconBtn('edit', 'Editar', { act: 'editRestaurant', id: r.id }) });
    html += '<div class="row row--wrap">' + (dir ? '<a class="btn btn--primary btn--sm" href="' + esc(dir) + '" target="_blank" rel="noopener">' + U.icon('nav', 16) + '<span>Cómo llegar</span></a>' : '') +
      UI.btn('Al itinerario', { icon: 'calendar', size: 'sm', variant: 'secondary', data: { act: 'newActivity', restaurant: r.id, title: r.name, category: r.cuisine === 'cafe' ? 'cafe' : 'restaurant' } }) +
      UI.btn('Gasto', { icon: 'plus', size: 'sm', variant: 'secondary', data: { act: 'newExpense', city: r.cityId, place: r.name } }) +
      UI.btn('Reserva', { icon: 'ticket', size: 'sm', variant: 'secondary', data: { act: 'newReservation', type: 'restaurant', name: r.name } }) +
      (C.hasAllergies && C.hasAllergies() ? UI.btn('Mis alergias', { icon: 'alert', size: 'sm', variant: 'secondary', data: { act: 'allergyCard' } }) : '') + '</div>';
    html += UI.card('<div class="chips">' + [['want', '📌 Quiero ir'], ['tried', '✅ Probado']].map((o) => '<button type="button" class="chip chip--btn' + (r.status === o[0] ? ' is-on' : '') + '" aria-pressed="' + (r.status === o[0]) + '" data-act="restStatus" data-id="' + r.id + '" data-value="' + o[0] + '"><span>' + o[1] + '</span></button>').join('') + '</div>' +
      '<div class="stack-sm"><small class="muted">Mi valoración</small>' + UI.stars(r.rating, { act: 'rate', id: r.id }) + '</div>', { cls: 'stack' });
    html += UI.card('<div class="pills">' + UI.openBadge(r.hours) + '</div>' + (r.hours ? UI.listRow({ icon: 'clock', title: 'Horario', sub: r.hours }) : '') + (r.priceApprox ? UI.listRow({ icon: 'wallet', title: 'Precio', sub: r.priceApprox }) : '') +
      (r.address || r.coords ? UI.listRow({ icon: 'pin', title: r.address || 'Ubicación', sub: r.coords ? r.coords.lat.toFixed(5) + ', ' + r.coords.lng.toFixed(5) : '' }) : '<small class="faint">Sin ubicación: edítalo para añadir coordenadas.</small>') +
      (r.url ? UI.listRow({ icon: 'link', title: 'Web / reserva', sub: r.url, data: { act: 'openUrl', url: r.url } }) : ''), { cls: 'stack' });
    if (r.notes) html += UI.section('Notas', UI.card('<p class="pre">' + esc(r.notes) + '</p>', { tone: 'warn' }));
    if (linked.length) html += UI.section('En el itinerario', UI.card(linked.map((a) => UI.listRow({ icon: 'calendar', title: a.title, sub: (s.days[a.dayId] ? U.fmtDay(s.days[a.dayId].date) : '') + (a.startTime ? ' · ' + a.startTime : ''), data: { act: 'go', to: 'activity/' + a.id } })).join('')));
    html += UI.section('Más notas', notes.map((n) => C.noteCard(n, false)).join(''), UI.btn('Nota', { size: 'sm', variant: 'ghost', icon: 'plus', data: { act: 'newNote', scope: 'restaurant', ref: r.id } }));
    return { html: html };
  };

  A.restStatus = (el) => { const r = S.get().restaurants[el.dataset.id]; S.update('restaurants', r.id, { status: r.status === el.dataset.value ? 'none' : el.dataset.value }); };
  A.rate = (el) => { const v = Number(el.dataset.value); const r = S.get().restaurants[el.dataset.id]; S.update('restaurants', r.id, { rating: v || undefined, status: v ? 'tried' : r.status }); };
  A.shareRestaurant = async (el) => { const r = await SV.share(L.sharePlace(S.get().restaurants[el.dataset.id], true)); if (r === 'copied') UI.toast('Copiado'); };

  F.restaurant = function (id, def) {
    const s = S.get(), ex = id ? s.restaurants[id] : null;
    def = def || {};
    const r = ex || { name: def.name || '', cityId: def.cityId, cuisine: def.cuisine || 'ramen', status: 'want', coords: def.coords, url: def.url, address: def.address, hours: def.hours, priceLevel: def.priceLevel, notes: def.notes };
    const body = '<form id="fRest" class="stack" novalidate>' +
      UI.field('Nombre', UI.input('name', r.name, { placeholder: 'p.ej. Ichiran Shibuya', autofocus: !ex && !def.name })) +
      UI.field('Tipo de comida', C.typePicker('cuisine', D.CUISINE, r.cuisine, 'cuisine')) +
      UI.field('Ciudad', UI.chips('cityId', C.cityOptions(), r.cityId, { allowNone: true, noneLabel: 'Sin ciudad' })) +
      '<div class="row row--top row--wrap">' + UI.field('Precio', UI.chips('priceLevel', [1, 2, 3, 4].map((n) => ({ value: n, label: D.PRICE[n] })), r.priceLevel, { allowNone: true, noneLabel: '—' })) +
      UI.field('Estado', UI.chips('status', [{ value: 'want', label: 'Quiero ir' }, { value: 'tried', label: 'Probado' }], r.status, { allowNone: true, noneLabel: '—' })) + '</div>' +
      C.coordsField(r.coords) +
      UI.moreFields(
        '<div class="row row--top">' + UI.field('Barrio', UI.input('neighborhood', r.neighborhood || ''), { optional: true }) + UI.field('Precio aprox.', UI.input('priceApprox', r.priceApprox || '', { placeholder: '¥1.000–2.000' }), { optional: true }) + '</div>' +
        UI.field('Dirección', UI.input('address', r.address || ''), { optional: true }) +
        UI.field('Horario', UI.input('hours', r.hours || ''), { optional: true, hint: hoursHint(r.hours), hintId: 'hoursHint' }) +
        UI.field('URL', UI.input('url', r.url || '', { type: 'url' }), { optional: true }) +
        UI.field('Notas', UI.textarea('notes', r.notes), { optional: true }), !!ex) +
      '<p class="error" hidden></p></form>';
    const close = UI.sheet({
      title: ex ? 'Editar restaurante' : 'Nuevo restaurante', body: body,
      footer: '<div class="row">' + (ex ? UI.btn('Eliminar', { variant: 'danger', icon: 'trash', data: { del: '1' } }) : '') + UI.btn('Guardar', { type: 'submit', form: 'fRest', block: true }) + '</div>',
      onMount: function (root) {
        const form = root.querySelector('#fRest');
        bindHoursHint(form);
        C.bindCoords(form, () => { const f = UI.formData(form); return [f.name, f.neighborhood, f.cityId && s.cities[f.cityId] ? s.cities[f.cityId].name : ''].filter(Boolean).join(', '); });
        const del = root.querySelector('[data-del]');
        if (del) del.addEventListener('click', async () => { if (await UI.confirm('¿Eliminar restaurante?', ex.name)) { C.delUndo('restaurants', ex.id, 'Restaurante eliminado'); close(); if (location.hash.indexOf(ex.id) > -1) history.back(); } });
        form.addEventListener('submit', function (ev) {
          ev.preventDefault();
          const f = UI.formData(form), err = form.querySelector('.error');
          const problem = !f.name ? 'Escribe un nombre' : f.coords && !C.parseCoords(f.coords) ? 'Coordenadas no válidas (formato: lat, lng)' : '';
          if (problem) { err.textContent = problem; err.hidden = false; return; }
          const data = { name: f.name, cuisine: f.cuisine, cityId: f.cityId || undefined, priceLevel: f.priceLevel ? Number(f.priceLevel) : undefined, status: f.status || 'none', coords: C.parseCoords(f.coords), neighborhood: f.neighborhood || undefined, priceApprox: f.priceApprox || undefined, address: f.address || undefined, hours: f.hours || undefined, url: f.url || undefined, notes: f.notes || undefined };
          let newId;
          if (ex) S.update('restaurants', ex.id, data); else newId = S.create('restaurants', Object.assign(data, { favorite: false }));
          UI.toast(ex ? 'Restaurante guardado' : 'Restaurante añadido');
          close();
          if (def.openAfter && newId) JT.go('restaurant/' + newId);
        });
      }
    });
  };
  A.newRestaurant = (el) => F.restaurant(null, { cityId: el.dataset.city || (S.today().phase === 'during' && S.today().city ? S.today().city.id : undefined) });
  A.editRestaurant = (el) => F.restaurant(el.dataset.id);

  /* «Restaurantes cerca» (buscar en OpenStreetMap / Google) se quitó en la v1.9.0: no se usaba. */

  /* ══ CIUDADES ════════════════════════════════════════════════
     Las fechas de una ciudad se derivan de los días asignados. */

  V.cities = function () {
    const s = S.get(), stays = S.cityStays(), main = s.trip.mainCurrency;
    const scheduled = new Set(stays.map((x) => x.cityId));
    let html = UI.header({ back: true, title: 'Ciudades', actions: UI.iconBtn('plus', 'Nueva ciudad', { act: 'newCity' }) });
    html += stays.map(function (st) {
      const c = s.cities[st.cityId];
      if (!c) return '';
      const np = Object.values(s.places).filter((p) => p.cityId === c.id).length, nr = Object.values(s.restaurants).filter((r) => r.cityId === c.id).length;
      return '<div class="card card--tap city" tabindex="0" data-act="go" data-to="city/' + c.id + '"><span class="city__bar" style="background:' + esc(c.color || '#C8102E') + '"></span><div class="grow">' +
        '<div class="row"><h2 class="title">' + esc(c.name) + '</h2>' + (C.cityJa(c) ? '<span class="ja-name" lang="ja">' + esc(C.cityJa(c)) + '</span>' : '') + '</div>' +
        '<p class="muted">' + U.fmtRange(st.start, st.end) + '</p><small class="muted">' + esc([st.nights + (st.nights === 1 ? ' noche' : ' noches'), c.budget ? U.money(c.budget, main) + ' presupuesto' : '', np + ' lugares', nr + ' restaurantes'].filter(Boolean).join(' · ')) + '</small></div></div>';
    }).join('');
    html += Object.values(s.cities).filter((c) => !scheduled.has(c.id)).map((c) => UI.card('<strong>' + esc(c.name) + '</strong><small class="muted block">Sin días asignados</small>', { tone: 'muted', data: { act: 'go', to: 'city/' + c.id } })).join('');
    if (!Object.keys(s.cities).length) html += UI.empty('🏙️', 'Sin ciudades', 'Añade las ciudades y asígnales los días del viaje.', UI.btn('Añadir ciudad', { data: { act: 'newCity' } }));
    return { html: html };
  };

  V.city = function (p) {
    const s = S.get(), c = s.cities[p.id];
    if (!c) return { html: UI.header({ title: 'Ciudad no encontrada', back: true }) + UI.empty('🏙️', 'Esta ciudad ya no existe') };
    const stays = S.cityStays().filter((x) => x.cityId === c.id), main = s.trip.mainCurrency;
    const nights = stays.reduce((a, x) => a + x.nights, 0);
    const spent = C.moneySum(Object.values(s.expenses).filter((e) => e.cityId === c.id));
    const hotels = Object.values(s.reservations).filter((r) => JT.data.isLodging(r.type) && r.cityId === c.id);
    const places = Object.values(s.places).filter((x) => x.cityId === c.id), rests = Object.values(s.restaurants).filter((x) => x.cityId === c.id);
    const notes = Object.values(s.notes).filter((n) => n.scope === 'city' && n.refId === c.id);
    let html = UI.header({ back: true, title: c.name, subtitle: stays.map((x) => U.fmtRange(x.start, x.end)).join(' · ') || 'Sin días asignados', actions: UI.iconBtn('edit', 'Editar ciudad', { act: 'editCity', id: c.id }) });
    // Ficha con el kanji en grande y el color de la ciudad, y una línea con lo guardado.
    const ja = C.cityJa(c), dishes = Object.values(s.foods).filter((f) => f.where && (L.matchCity(f.where) || {}).id === c.id);
    html += '<div class="card city-hero" style="--city:' + esc(c.color || '#C8102E') + '">' + (ja ? '<div class="city-hero__ja" lang="ja">' + esc(ja) + '</div>' : '') +
      '<div class="city-hero__info"><strong>' + esc(c.name) + '</strong><small>' + esc(nights ? nights + (nights === 1 ? ' noche' : ' noches') + ' · ' + stays.map((x) => U.fmtRange(x.start, x.end)).join(' · ') : 'Sin días asignados') + '</small>' +
      '<small>' + esc([hotels.length ? hotels.length + (hotels.length === 1 ? ' alojamiento' : ' alojamientos') : 'sin alojamiento', places.length + ' lugares', rests.length + ' restaurantes', dishes.length ? dishes.length + ' comidas típicas' : ''].filter(Boolean).join(' · ')) + '</small></div></div>';
    html += UI.card('<div class="stats">' + UI.stat('Noches', String(nights)) + UI.stat('Gastado', spent.text, '', true) + UI.stat('Presupuesto', c.budget ? U.money(c.budget, main) : '—') + '</div>' + (c.budget ? UI.progress(spent.total / c.budget, spent.total > c.budget ? 'accent' : 'info') : ''), { cls: 'stack' });
    html += '<div class="row row--wrap">' + (stays[0] ? UI.btn('Ver días', { icon: 'calendar', size: 'sm', variant: 'secondary', data: { act: 'go', to: 'day/' + stays[0].dayIds[0] } }) : '') +
      UI.btn('Planificar día', { icon: 'sparkle', size: 'sm', variant: 'secondary', data: { act: 'go', to: 'planner' + (stays[0] ? '?day=' + stays[0].dayIds[0] : '') } }) + '</div>';
    html += UI.section('Alojamiento', hotels.length ? hotels.map(C.reservationCard).join('') : '<p class="muted small">Sin alojamiento guardado.</p>', UI.btn('Añadir', { size: 'sm', variant: 'ghost', icon: 'plus', data: { act: 'newReservation', type: 'hotel', date: stays[0] && stays[0].start, city: c.id } }));
    html += UI.section('Lugares (' + places.length + ')', places.map((x) => C.placeCard(x)).join(''), UI.btn('Añadir', { size: 'sm', variant: 'ghost', icon: 'plus', data: { act: 'newPlace', city: c.id } }));
    html += UI.section('Restaurantes (' + rests.length + ')', rests.map((x) => C.restaurantCard(x)).join(''), UI.btn('Añadir', { size: 'sm', variant: 'ghost', icon: 'plus', data: { act: 'newRestaurant', city: c.id } }));
    html += UI.section('Notas', notes.map((n) => C.noteCard(n, false)).join(''), UI.btn('Nota', { size: 'sm', variant: 'ghost', icon: 'plus', data: { act: 'newNote', scope: 'city', ref: c.id } }));
    return { html: html };
  };

  const COLORS = ['#C8102E', '#2F6F73', '#B0893E', '#6B8E4E', '#5B5B9A', '#1C1C1E'];

  F.city = function (id) {
    const s = S.get(), ex = id ? s.cities[id] : null, days = S.sortedDays();
    const c = ex || { name: '', color: COLORS[Object.keys(s.cities).length % COLORS.length] };
    const body = '<form id="fCity" class="stack" novalidate>' +
      UI.field('Nombre', UI.input('name', c.name, { placeholder: 'Kyoto', autofocus: !ex })) +
      UI.field('Nombre en japonés', UI.input('nameJa', c.nameJa || '', { placeholder: '京都' }), { optional: true }) +
      UI.field('Días en esta ciudad', UI.chipsMulti('days', days.map((d, i) => ({ value: d.id, label: 'D' + (i + 1) + ' · ' + U.fmtShort(d.date) + (d.cityId && (!ex || d.cityId !== ex.id) && s.cities[d.cityId] ? ' (' + s.cities[d.cityId].name + ')' : '') })), ex ? days.filter((d) => d.cityId === ex.id).map((d) => d.id) : []),
        { hint: 'Las fechas de la ciudad se calculan a partir de estos días. Un día asignado a otra ciudad se moverá a esta.' }) +
      UI.field('Presupuesto (' + s.trip.mainCurrency + ')', UI.input('budget', c.budget || '', { inputmode: 'decimal' }), { optional: true }) +
      UI.field('Color', '<div class="swatches">' + COLORS.map((col) => '<label class="swatch" style="--c:' + col + '"><input type="radio" name="color" value="' + col + '"' + (col === c.color ? ' checked' : '') + ' aria-label="Color ' + col + '"><span></span></label>').join('') + '</div>') +
      C.coordsField(c.coords) + '<p class="error" hidden></p></form>';
    const close = UI.sheet({
      title: ex ? 'Editar ciudad' : 'Nueva ciudad', body: body,
      footer: '<div class="row">' + (ex ? UI.btn('Eliminar', { variant: 'danger', icon: 'trash', data: { del: '1' } }) : '') + UI.btn('Guardar', { type: 'submit', form: 'fCity', block: true }) + '</div>',
      onMount: function (root) {
        const form = root.querySelector('#fCity');
        C.bindCoords(form, () => form.querySelector('[name="name"]').value + ', Japón');
        const del = root.querySelector('[data-del]');
        if (del) del.addEventListener('click', async () => { if (await UI.confirm('¿Eliminar ' + ex.name + '?', 'Los lugares, días y gastos quedarán sin ciudad.')) { C.delUndo('cities', ex.id, ex.name + ' eliminada'); close(); if (location.hash.indexOf(ex.id) > -1) history.back(); } });
        form.addEventListener('submit', function (ev) {
          ev.preventDefault();
          const f = UI.formData(form), err = form.querySelector('.error');
          const budget = f.budget ? U.parseAmount(f.budget) : undefined;
          const problem = !f.name ? 'Escribe el nombre' : budget === null ? 'Presupuesto no válido' : f.coords && !C.parseCoords(f.coords) ? 'Coordenadas no válidas' : '';
          if (problem) { err.textContent = problem; err.hidden = false; return; }
          const data = { name: f.name, nameJa: f.nameJa || undefined, budget: budget || undefined, color: f.color, coords: C.parseCoords(f.coords) };
          const cid = ex ? ex.id : S.create('cities', data);
          if (ex) S.update('cities', cid, data);
          const sel = UI.list(f.days);
          days.forEach(function (d) {
            const on = sel.indexOf(d.id) > -1;
            if (on && d.cityId !== cid) S.update('days', d.id, { cityId: cid });
            if (!on && d.cityId === cid) S.update('days', d.id, { cityId: undefined });
          });
          UI.toast('Ciudad guardada');
          close();
        });
      }
    });
  };
  A.newCity = () => F.city(null);
  A.editCity = (el) => F.city(el.dataset.id);
})();
