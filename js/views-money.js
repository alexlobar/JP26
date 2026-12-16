/* ============================================================
   views-money.js — Gastos: resumen con gráficos, lista,
   reparto entre viajeros y formulario rápido
   (importe → categoría → guardar).
   ============================================================ */
(function () {
  'use strict';

  const U = JT.utils, D = JT.data, S = JT.store, L = JT.logic, UI = JT.ui, C = JT.cards, SV = JT.services;
  const esc = U.esc;
  const V = JT.views, F = JT.forms, A = JT.actions;

  V.expenses = function () {
    const s = S.get(), st = JT.uiState.expenses;
    const list = Object.values(s.expenses).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
    let html = UI.header({ title: 'Gastos', subtitle: s.trip.totalBudget ? 'Presupuesto ' + U.money(s.trip.totalBudget, s.trip.mainCurrency) : '',
      actions: UI.iconBtn('swap', s.settings.moneyView === 'eur' ? 'Ver importes en yenes' : 'Ver importes en euros', { act: 'moneyToggle' }) + UI.iconBtn('share', 'Compartir resumen', { act: 'shareExpenses' }) + UI.iconBtn('download', 'Exportar CSV', { act: 'exportCsv' }) }) + C.sampleBanner();
    html += '<div class="seg seg--4" role="tablist">' + [['summary', 'Resumen'], ['list', 'Lista (' + list.length + ')'], ['split', 'Reparto'], ['cuadre', 'Cuadre']].map((t) =>
      '<button type="button" role="tab" class="seg__item' + (st.tab === t[0] ? ' is-on' : '') + '" aria-selected="' + (st.tab === t[0]) + '" data-act="expTab" data-value="' + t[0] + '">' + t[1] + '</button>').join('') + '</div>';
    if (st.tab === 'cuadre') return { html: html + cuadre() };
    if (st.tab === 'summary' || !list.length) html += walletCard();
    if (!list.length) html += UI.empty('💴', 'Sin gastos', 'Pulsa + para registrar uno en 3 toques.', UI.btn('Añadir gasto', { data: { act: 'newExpense' } }));
    else if (st.tab === 'list') html += expenseList(list);
    else if (st.tab === 'split') html += split(list);
    else html += summary(list);
    return { html: html };
  };

  /* ── Conversor ¥ ⇄ € a pantalla entera (atajo del icono, botón ⇄ de Inicio) ──
     Escribes yenes y ves los euros en grande (o al revés con ⇄), con importes rápidos y cómo se dice en japonés. */
  V.convert = function () {
    const st = JT.uiState.conv || (JT.uiState.conv = { dir: 'jpy', value: '' });
    const rates = SV.rates(), main = S.get().trip.mainCurrency, other = main === 'JPY' ? 'EUR' : main;
    const quick = st.dir === 'jpy' ? [100, 500, 1000, 3000, 5000, 10000] : [5, 10, 20, 50, 100, 200];
    return {
      html: UI.header({ back: true, title: 'Conversor', subtitle: st.dir === 'jpy' ? 'Yenes → ' + (other === 'EUR' ? 'euros' : other) : (other === 'EUR' ? 'Euros' : other) + ' → yenes' }) +
        '<div class="convpage">' + C.quickConverter() +
        (rates ? '<div class="chips convpage__quick">' + quick.map((v) => '<button type="button" class="chip chip--btn" data-act="convQuick" data-v="' + v + '"><span>' + (st.dir === 'jpy' ? U.money(v, 'JPY') : U.money(v, other)) + '</span></button>').join('') + '</div>' : '') +
        (rates ? cmpCard() : '') +
        '<small class="faint center block">' + (rates ? (rates.source === 'manual' ? 'Tipo manual' : 'Tipo del BCE' + (rates.date ? ' del ' + U.fmtShort(rates.date) : '') + (rates.rounding ? ' · yen a la baja −' + ({ down1: 1, down2: 2, down3: 3 }[rates.rounding] || 1) : '')) + '. Funciona sin conexión.' : '') + '</small></div>',
      mount: function (root) { const i = root.querySelector('.conv__in'); if (i && !st.value) setTimeout(() => i.focus(), 50); }
    };
  };
  /** «Apuntar este gasto»: abre el gasto con el importe del conversor, en la moneda que escribiste. */
  A.convToExpense = function () {
    const st = JT.uiState.conv || {}, n = U.parseAmount(st.value || '');
    if (!n) return UI.toast('Escribe primero un importe en el conversor');
    const main = S.get().trip.mainCurrency, other = main === 'JPY' ? 'EUR' : main;
    F.expense(null, { amount: n, currency: st.dir === 'jpy' ? 'JPY' : other });
  };

  /* Comparar con España: precio aquí (¥) frente a lo que costaría allí (€). */
  function cmpResult() {
    const c = JT.uiState.cmp || {}, jp = U.parseAmount(c.jp || ''), es = U.parseAmount(c.es || '');
    if (!jp || !es) return 'Escribe los dos precios y te digo dónde sale más barato.';
    const jpEur = U.convert(jp, 'JPY', 'EUR', SV.rates());
    if (jpEur === null) return 'Sin tipo de cambio guardado.';
    const diff = es - jpEur, pct = Math.round(Math.abs(diff) / es * 100);
    if (Math.abs(diff) < 0.01 * es) return '≈ Lo mismo: ' + U.money(jpEur, 'EUR') + ' aquí frente a ' + U.money(es, 'EUR') + ' en España.';
    return diff > 0 ? '✅ Aquí te ahorras un ' + pct + ' % (' + U.money(diff, 'EUR') + '): ' + U.money(jpEur, 'EUR') + ' frente a ' + U.money(es, 'EUR') + ' en España.'
      : '⚠️ Aquí es un ' + pct + ' % más caro (' + U.money(-diff, 'EUR') + ' más): ' + U.money(jpEur, 'EUR') + ' frente a ' + U.money(es, 'EUR') + ' en España.';
  }
  function cmpCard() {
    const c = JT.uiState.cmp || (JT.uiState.cmp = {}), conv = JT.uiState.conv || {};
    if (!c.jp && conv.dir === 'jpy' && conv.value) c.jp = conv.value;
    return UI.card('<small class="eyebrow muted">COMPARAR CON ESPAÑA</small>' +
      '<div class="cmp"><label class="field"><span class="field__label">Precio aquí (¥)</span><input class="input" inputmode="decimal" placeholder="3000" value="' + esc(c.jp || '') + '" data-input="cmpJp" autocomplete="off"></label>' +
      '<label class="field"><span class="field__label">En España (€)</span><input class="input" inputmode="decimal" placeholder="25" value="' + esc(c.es || '') + '" data-input="cmpEs" autocomplete="off"></label></div>' +
      '<p class="cmp__out" id="cmpOut" data-noeur>' + esc(cmpResult()) + '</p>', { cls: 'stack-sm' });
  }
  JT.changes.cmpJp = (el) => { (JT.uiState.cmp = JT.uiState.cmp || {}).jp = el.value; const o = document.getElementById('cmpOut'); if (o) o.textContent = cmpResult(); };
  JT.changes.cmpEs = (el) => { (JT.uiState.cmp = JT.uiState.cmp || {}).es = el.value; const o = document.getElementById('cmpOut'); if (o) o.textContent = cmpResult(); };

  A.convQuick = function (el) {
    const i = document.querySelector('.conv__in');
    if (!i) return;
    i.value = el.dataset.v;
    JT.changes.quickConv(i);
  };

  A.expTab = (el) => { JT.uiState.expenses.tab = el.dataset.value; JT.app.render(); };
  A.expSort = () => S.setSettings({ expSort: S.get().settings.expSort === 'desc' ? 'asc' : 'desc' });
  /* Mantener pulsado un gasto: cambiar mañana · tarde · noche sin abrir el formulario (también en días anteriores). */
  A.expenseMenu = function (el) {
    const e = S.get().expenses[el.dataset.id];
    if (!e) return;
    const c = D.EXPENSE[e.category] || ['Gasto', '•'], cur = D.MOMENT[e.moment] ? e.moment : '', guess = cur ? '' : C.momentGuess(e);
    const setMoment = function (k) {
      S.update('expenses', e.id, { moment: k || undefined });
      UI.toast((e.description || c[0]) + ': ' + (k ? D.MOMENT[k][1] + ' ' + D.MOMENT[k][0].toLowerCase() : 'sin momento'));
    };
    const items = Object.keys(D.MOMENT).map((k) => ({ emoji: D.MOMENT[k][1], label: D.MOMENT[k][0] + (cur === k ? ' ✓' : ''),
      hint: cur === k ? 'Es el que tiene ahora' : guess === k ? 'Por la hora a la que lo apuntaste' : '', run: () => setMoment(k) }));
    if (cur) items.push({ emoji: '—', label: 'Sin momento', hint: 'Se ordena por la hora a la que lo apuntaste', run: () => setMoment('') });
    items.push({ icon: 'edit', label: 'Abrir el gasto', run: () => A.editExpense({ dataset: { id: e.id } }) });
    UI.menu('¿Cuándo fue? · ' + (e.description || c[0]), items);
  };
  A.shareExpenses = async () => { const r = await SV.share(L.shareExpenses(SV.rates()), 'Gastos'); if (r === 'copied') UI.toast('Copiado'); };
  A.exportCsv = () => SV.download('gastos-japon.csv', L.expensesCsv(), 'text/csv');

  /** «1 EUR = ¥178 (BCE 177,32)»: el yen siempre como yenes por unidad, que es como se lee en las casas de cambio. */
  function rateText(c, main, rates) {
    const yen = c === 'JPY' && main !== 'JPY';
    const from = yen ? main : c, to = yen ? 'JPY' : main;
    const v = U.convert(1, from, to, rates);
    if (!v) return c + ': sin tipo';
    const manual = (S.get().settings.manualRates || {})[c] > 0;
    const ex = rates.rounding && to === 'JPY' && !manual ? U.convert(1, from, to, { base: rates.base, perUnit: rates.exact }) : null;
    return '1 ' + from + ' = ' + U.money(v, to) + (ex && Math.abs(ex - v) > 0.005 ? ' (BCE ' + ex.toFixed(2).replace('.', ',') + ')' : '');
  }

  function ratesInfo(list) {
    const s = S.get(), main = s.trip.mainCurrency, rates = SV.rates();
    const foreign = Array.from(new Set(list.map((e) => e.currency).filter((c) => c !== main)));
    if (!foreign.length) return '';
    const line = rates ? foreign.map((c) => rateText(c, main, rates)).join(' · ') : foreign.join(', ') + ': sin tipo';
    const msg = rates
      ? (rates.source === 'manual' ? 'Tipo manual' : 'BCE vía Frankfurter' + (rates.date ? ', ' + rates.date : '')) + (rates.source === 'mixed' ? ' + manual' : '') +
        (rates.rounding ? ' · yen a la baja −' + ({ down1: 1, down2: 2, down3: 3 }[rates.rounding] || 1) : '') + (SV.online() ? '' : ' · sin conexión (último guardado)')
      : 'Conéctate una vez para obtener el tipo de cambio (se guarda para usarlo sin conexión).';
    return UI.banner(rates ? 'neutral' : 'warn', 'swap', line, msg, { action: SV.online() ? UI.btn('Actualizar', { size: 'sm', variant: 'ghost', data: { act: 'refreshRates' } }) : '' });
  }

  A.refreshRates = async function () {
    try { await SV.fetchRates(S.get().trip.mainCurrency); UI.toast('Tipo de cambio actualizado'); JT.app.render(); } catch (e) { UI.toast(e.message); }
  };

  /* Resumen por ciudad: los chips de arriba cambian TODO el resumen a esa ciudad (no sólo la lista). */
  A.sumCity = (el) => { JT.uiState.expenses.sumCity = el.dataset.value || ''; JT.app.render(); };
  function summary(listAll) {
    const s = S.get(), main = s.trip.mainCurrency, rates = SV.rates(), t = S.today(), st = JT.uiState.expenses;
    const order = S.sortedDays().map((d) => d.cityId).filter((v, i, a) => v && s.cities[v] && a.indexOf(v) === i);
    const withExp = order.filter((id) => listAll.some((e) => e.cityId === id)), hasNone = listAll.some((e) => !e.cityId || !s.cities[e.cityId]);
    const sel = st.sumCity && (st.sumCity === 'none' ? hasNone : withExp.indexOf(st.sumCity) > -1) ? st.sumCity : '';
    const list = !sel ? listAll : listAll.filter((e) => (sel === 'none' ? !e.cityId || !s.cities[e.cityId] : e.cityId === sel));
    const cityChips = withExp.length > 1 || (withExp.length && hasNone) ? UI.filterChips([{ value: '', label: 'Todo el viaje' }].concat(withExp.map((id) => ({ value: id, label: s.cities[id].name }))).concat(hasNone ? [{ value: 'none', label: 'Sin ciudad / antes' }] : []), sel, 'sumCity') : '';
    const selName = sel === 'none' ? 'Sin ciudad / antes del viaje' : sel ? s.cities[sel].name : '';
    const total = C.moneySum(list), budget = sel ? (sel !== 'none' && s.cities[sel].budget) || 0 : s.trip.totalBudget;
    const inTrip = list.filter((e) => e.date >= s.trip.startDate && e.date <= s.trip.endDate);
    const nDays = new Set(inTrip.map((e) => e.date)).size;
    const avg = nDays ? C.moneySum(inTrip).total / nDays : 0;
    const group = function (keyFn) {
      const m = {};
      list.forEach((e) => { const k = keyFn(e); if (k === undefined) return; const v = U.convert(e.amount, e.currency, main, rates); if (v !== null) m[k] = (m[k] || 0) + v; });
      return Object.keys(m).map((k) => [k, m[k]]).sort((a, b) => b[1] - a[1]);
    };
    const byCat = C.byCategory(list), byCity = group((e) => e.cityId || 'none');
    const byDay = group((e) => (e.date >= s.trip.startDate && e.date <= s.trip.endDate ? e.date : undefined)).sort((a, b) => a[0].localeCompare(b[0]));
    let html = (cityChips ? '<div class="sumcity">' + cityChips + '</div>' : '') +
      UI.card((sel ? '<small class="eyebrow muted">RESUMEN DE ' + esc(selName.toUpperCase()) + '</small>' : '') +
      '<div class="stats">' + UI.stat(sel ? 'Gastado en ' + selName : meInfo().multi ? 'Total del viaje (todos)' : 'Total gastado', total.text, sel ? list.length + (list.length === 1 ? ' gasto' : ' gastos') : '', true) + (budget ? UI.stat('Restante', U.money(budget - total.total, main), Math.round((total.total / budget) * 100) + '% del presupuesto' + (sel ? ' de la ciudad' : '')) : '') + '</div>' +
      (budget ? UI.progress(total.total / budget, total.total > budget ? 'accent' : 'info') : '') +
      '<div class="stats">' + UI.stat('Hoy', C.moneySum(list.filter((e) => e.date === t.now.date)).text) + UI.stat('Media diaria', U.money(avg, main), nDays ? nDays + ' días con gastos' : 'en el viaje') + '</div>' +
      (total.extra ? '<small class="warn">Sin convertir: ' + esc(total.extra) + '</small>' : '') + (sel ? '' : netLine(total.total) + forecast(list, total.total)) +
      (sel ? UI.btn('Ver sus gastos en la lista', { icon: 'list', size: 'sm', variant: 'ghost', data: { act: 'expFilter', k: 'cityId', v: sel === 'none' ? '' : sel } }) : ''), { cls: 'stack' });
    html += ratesInfo(list);
    html += phaseSection(list, total.total);
    html += personSection(list, selName);
    if (!sel) html += refundsSection();
    // Reparto de un vistazo (barra de colores) y, debajo, cada categoría con su color y su %.
    const catTotal = byCat.reduce((a, x) => a + x[1], 0);
    html += topFive(list, sel ? selName : '');
    html += UI.section('Por categoría', UI.card('<div class="stack">' + donut(byCat, catTotal, main) +
      UI.bars(byCat.map((x) => ({ label: D.EXPENSE[x[0]][0], emoji: D.EXPENSE[x[0]][1], value: x[1], color: C.catColor(x[0]),
        display: U.money(x[1], main) + ' · ' + C.pctText(x[1], catTotal), data: { act: 'expFilter', k: 'category', v: x[0] } }))) + '</div>'), '<small class="faint">Toca una para ver sus gastos</small>');
    // Cómo has pagado: efectivo, tarjeta, Suica… (el total es el mismo; esto es sólo el reparto).
    const byPay = group((e) => e.paymentMethod || 'none'), payTotal = byPay.reduce((a, x) => a + x[1], 0);
    if (byPay.length) html += UI.section('Por forma de pago', UI.card(UI.bars(byPay.map((x) => ({
      label: x[0] === 'none' ? 'Sin indicar' : (D.PAYMENT[x[0]] || ['Otro'])[0], emoji: x[0] === 'none' ? '·' : (D.PAYMENT[x[0]] || ['', '•'])[1], value: x[1],
      color: 'var(--t-' + (PAY_TONE[x[0]] || 'slate') + ')', display: U.money(x[1], main) + ' · ' + C.pctText(x[1], payTotal), data: { act: 'expFilter', k: 'paymentMethod', v: x[0] === 'none' ? '' : x[0] }
    })))));
    // Por ciudad, con la media por día de estancia (para ver qué ciudad sale más cara).
    const daysIn = {};
    S.sortedDays().forEach((d) => { if (d.cityId) daysIn[d.cityId] = (daysIn[d.cityId] || 0) + 1; });
    if (!sel) html += UI.section('Por ciudad', UI.card(UI.bars(byCity.map(function (x) {
      const c = s.cities[x[0]], nd = c ? daysIn[c.id] : 0;
      return { label: (c ? c.name : 'Sin ciudad / antes del viaje') + (nd ? ' · ' + nd + (nd === 1 ? ' día' : ' días') : ''), value: x[1],
        display: U.money(x[1], main) + (nd ? ' · ' + U.money(x[1] / nd, main) + '/día' : '') + (c && c.budget ? ' / ' + U.money(c.budget, main, true) : ''),
        data: { act: 'expFilter', k: 'cityId', v: c ? c.id : '' } };
    }), '#2F6F73')), '<small class="faint">toca una para ver sus gastos</small>');
    if (byDay.length) html += UI.section('Por día', UI.card(UI.bars(byDay.map((x) => ({ label: U.fmtDay(x[0]), value: x[1], display: U.money(x[1], main), data: { act: 'expFilter', k: 'date', v: x[0] } })), '#B0893E')));
    html += taxFreeSection(list);
    if (!sel) html += UI.btn('Informe final de gastos (imprimir o PDF)', { icon: 'download', block: true, variant: 'secondary', data: { act: 'go', to: 'report' } });
    return html;
  }

  /* ── Gráfico circular de categorías: cada porción se toca para ver sus gastos; en el centro, el total ── */
  function donut(byCat, total, main) {
    if (!total || !byCat.length) return '';
    let acc = 0;
    const segs = byCat.map(function (x) {
      const pct = (x[1] / total) * 100, off = 25 - acc; // empieza arriba (las 12) y va en el sentido del reloj
      acc += pct;
      return '<circle class="donut__seg" cx="21" cy="21" r="15.9155" fill="none" stroke-width="6.5" style="stroke:' + C.catColor(x[0]) + '" stroke-dasharray="' + Math.max(0, pct - 0.4).toFixed(2) + ' ' + (100 - Math.max(0, pct - 0.4)).toFixed(2) + '" stroke-dashoffset="' + off.toFixed(2) + '" data-act="expFilter" data-k="category" data-v="' + esc(x[0]) + '"><title>' + esc(D.EXPENSE[x[0]][0] + ' · ' + C.pctText(x[1], total)) + '</title></circle>';
    }).join('');
    const top = byCat.slice(0, 4);
    return '<div class="donut"><div class="donut__chart"><svg viewBox="0 0 42 42" role="img" aria-label="Gasto por categoría">' + segs + '</svg>' +
      '<span class="donut__c"><small class="muted">Total</small><strong class="mono" data-noeur>' + U.money(total, main) + '</strong></span></div>' +
      '<div class="donut__legend">' + top.map((x) => '<button type="button" class="donut__li" data-act="expFilter" data-k="category" data-v="' + esc(x[0]) + '"><i style="background:' + C.catColor(x[0]) + '"></i><span class="grow">' + D.EXPENSE[x[0]][1] + ' ' + esc(D.EXPENSE[x[0]][0]) + '</span><b>' + C.pctText(x[1], total) + '</b></button>').join('') +
      (byCat.length > 4 ? '<small class="faint">y ' + (byCat.length - 4) + ' más abajo</small>' : '') + '</div></div>';
  }

  /* ── Los 5 gastos más caros (del viaje o de la ciudad elegida); se tocan para abrirlos ── */
  function topFive(list, selName) {
    const main = S.get().trip.mainCurrency, rates = SV.rates(), s = S.get();
    const top = list.map((e) => ({ e: e, v: U.convert(e.amount, e.currency, main, rates) })).filter((x) => x.v !== null).sort((a, b) => b.v - a.v).slice(0, 5);
    if (top.length < 3) return '';
    return UI.section('Los 5 más caros' + (selName ? ' · ' + selName : ''), UI.card(top.map(function (x, i) {
      const e = x.e, c = D.EXPENSE[e.category] || ['Gasto', '•'], city = e.cityId && s.cities[e.cityId];
      return '<button type="button" class="top5" data-act="editExpense" data-id="' + e.id + '"><span class="top5__n">' + (i + 1) + '</span><span class="top5__e" style="--cc:' + C.catColor(e.category) + '" aria-hidden="true">' + c[1] + '</span>' +
        '<span class="grow"><strong class="block">' + esc(e.description || c[0]) + '</strong><small class="muted">' + esc([U.fmtShort(e.date), c[0], city ? city.name : ''].filter(Boolean).join(' · ')) + '</small></span><strong class="mono">' + U.money(e.amount, e.currency) + '</strong></button>';
    }).join(''), { cls: 'card--list' }));
  }

  /* ── Por persona: lo que le corresponde a cada uno (su parte) y lo que ha pagado ── */
  function personSection(list, selName) {
    const s = S.get(), main = s.trip.mainCurrency, people = Object.values(s.travelers).sort((a, b) => a.createdAt - b.createdAt);
    if (people.length < 2 || !list.length) return '';
    const loose = list.filter((e) => !e.paidById || !s.travelers[e.paidById]);
    return UI.section('Por persona' + (selName ? ' · ' + selName : ''), pbLegend() + people.map(function (p) {
      const n = personNums(list, p.id), diff = n.paid - n.share;
      return '<div class="card prow stack-sm" style="--pc:' + esc(p.color || 'var(--accent)') + '"><div class="row"><span class="avatar" style="background:' + esc(p.color) + '" aria-hidden="true">' + esc(p.name.charAt(0).toUpperCase()) + '</span><strong class="grow">' + esc(p.name) + (p.isMe ? ' (tú)' : '') + '</strong>' +
        (Math.abs(diff) > 0.5 ? '<span class="pill pill--' + (diff > 0 ? 'success">' + (p.isMe ? 'adelantaste ' : 'adelantó ') + U.money(diff, main) : 'accent">' + (p.isMe ? 'te adelantaron ' : 'le adelantaron ') + U.money(-diff, main)) + '</span>' : '<span class="pill pill--neutral">en paz</span>') + '</div>' +
        personBreak(p, list) +
        '<div class="row row--end row--wrap">' + UI.btn(p.isMe ? 'Lo que te toca' : 'Lo que le toca', { size: 'sm', variant: 'ghost', data: { act: 'expFilter', k: 'person', v: p.id } }) + UI.btn(p.isMe ? 'Lo que pagaste' : 'Lo que pagó', { size: 'sm', variant: 'ghost', data: { act: 'expFilter', k: 'paidById', v: p.id } }) + '</div></div>';
    }).join('') + (loose.length ? '<small class="warn">' + loose.length + (loose.length === 1 ? ' gasto sin indicar quién pagó: no cuenta' : ' gastos sin indicar quién pagó: no cuentan') + ' para nadie (' + C.moneySum(loose).text + ').</small>' : ''),
      '<small class="faint">sin contar pagos entre vosotros</small>');
  }

  /* ── Antes, durante y después del viaje ── */
  const PHASE = { pre: ['✈️', 'Antes del viaje'], trip: ['🗾', 'Durante el viaje'], post: ['🏠', 'Después del viaje'] };
  function phaseOf(e) { const t = S.get().trip; return e.date < t.startDate ? 'pre' : e.date > t.endDate ? 'post' : 'trip'; }
  C.phaseOf = phaseOf;
  function phaseSection(list, total) {
    const s = S.get(), main = s.trip.mainCurrency, rates = SV.rates();
    const parts = ['pre', 'trip', 'post'].map((k) => ({ k: k, list: list.filter((e) => phaseOf(e) === k) })).filter((x) => x.list.length);
    if (!parts.length) return '';
    return UI.section('Antes y durante el viaje', '<div class="phases">' + parts.map(function (x) {
      const sum = C.moneySum(x.list), days = x.k === 'trip' ? new Set(x.list.map((e) => e.date)).size : 0;
      return '<div class="phase card--tap" role="button" tabindex="0" data-act="expFilter" data-k="phase" data-v="' + x.k + '">' +
        '<span class="phase__head">' + PHASE[x.k][0] + ' ' + PHASE[x.k][1] + '</span><strong class="phase__v mono">' + esc(sum.text) + '</strong>' +
        '<small class="muted">' + x.list.length + (x.list.length === 1 ? ' gasto' : ' gastos') + (total ? ' · ' + C.pctText(sum.total, total) + ' del total' : '') + (days ? ' · ' + U.money(sum.total / days, main) + '/día' : '') + '</small>' +
        C.catStack(x.list, 3) + '</div>';
    }).join('') + '</div>', '<small class="faint">toca para ver sus gastos</small>');
  }

  /* ── Dinero recibido: lo que te pagan personas de fuera del viaje (regalos, devoluciones…) ──
     Salda tus gastos: el total sigue siendo lo gastado y aparte ves lo recibido y el neto (lo que pones tú).
     Puede ir ligado a un gasto (lo marca como «cubierto») o ser general. Lo que te paga otro viajero va en Reparto. */
  const REFUND_KIND = { gift: ['Regalo', '🎁'], refund: ['Devolución', '↩️'], other: ['Otro', '💶'] };
  function refundsTotal() {
    const s = S.get(), main = s.trip.mainCurrency, rates = SV.rates();
    return Object.values(s.refunds || {}).reduce((a, r) => { const v = U.convert(r.amount, r.currency || main, main, rates); return a + (v || 0); }, 0);
  }
  /** Lo cubierto de un gasto (en su moneda) y por quién. */
  function coveredOf(e) {
    const rs = Object.values(S.get().refunds || {}).filter((r) => r.expenseId === e.id);
    if (!rs.length) return null;
    const amt = rs.reduce((a, r) => { const v = r.currency === e.currency ? r.amount : U.convert(r.amount, r.currency, e.currency, SV.rates()); return a + (v || 0); }, 0);
    return { amount: amt, full: amt >= e.amount - 0.5, from: Array.from(new Set(rs.map((r) => r.from).filter(Boolean))).join(', '), list: rs };
  }
  C.coveredOf = coveredOf;
  /* Con varios viajeros, el total es lo que cuesta el viaje a todos. Aparte, «Tú»: lo que has puesto de tu bolsillo
     (lo que pagaste + lo que diste a otros − lo que te devolvieron − lo que te pagaron de fuera) y tu parte del viaje. */
  function netLine(total) {
    const s = S.get(), main = s.trip.mainCurrency, rates = SV.rates(), rec = refundsTotal(), mi = meInfo();
    if (mi.multi && mi.id) {
      const ids = Object.keys(s.travelers);
      const setts = Object.values(s.settlements || {}).map((x) => ({ fromId: x.fromId, toId: x.toId, value: U.convert(x.amount, x.currency || main, main, rates) }));
      const r = L.balances(Object.values(s.expenses), ids, (e) => U.convert(e.amount, e.currency, main, rates), setts);
      const b = r.list.find((x) => x.id === mi.id);
      if (!b) return '';
      const pocket = b.paid + b.sent - b.got - rec;
      const debt = b.balance > 0.5 ? 'te deben ' + U.money(b.balance, main) : b.balance < -0.5 ? 'debes ' + U.money(-b.balance, main) : 'estáis en paz';
      return '<div class="you"><small class="eyebrow muted block">TÚ · ' + esc((mi.me.name || '').toUpperCase()) + '</small><div class="stats">' +
        UI.stat('Has puesto tú', U.money(pocket, main), b.got || rec ? 'ya restado lo que te han pagado' : 'de tu bolsillo', true) +
        UI.stat('Tu parte del viaje', U.money(b.share, main), debt) + '</div>' +
        (b.got || rec ? '<small class="muted">Te han pagado ' + U.money(b.got + rec, main) + (b.got ? ' (' + U.money(b.got, main) + ' otros viajeros' + (rec ? ', ' + U.money(rec, main) + ' de fuera' : '') + ')' : ' de fuera del viaje') + '.</small>' : '') + '</div>';
    }
    if (!rec) return '';
    return '<div class="stats net">' + UI.stat('Te han pagado', U.money(rec, main), 'regalos y devoluciones') + UI.stat('Neto (lo que pones tú)', U.money(total - rec, main), '', true) + '</div>';
  }
  function refundsSection() {
    const s = S.get(), main = s.trip.mainCurrency, list = Object.values(s.refunds || {}).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
    const rows = list.map(function (r) {
      const k = REFUND_KIND[r.kind] || REFUND_KIND.other, e = r.expenseId && s.expenses[r.expenseId];
      return '<button type="button" class="suica__row" data-act="editRefund" data-id="' + r.id + '"><span class="mono faint">' + U.fmtShort(r.date) + '</span><span class="grow">' + k[1] + ' ' + esc(r.from || k[0]) +
        '<small class="muted block">' + esc(e ? 'Para «' + (e.description || (D.EXPENSE[e.category] || ['gasto'])[0]) + '»' : k[0] + ' · general') + (r.note ? ' · ' + esc(r.note) : '') + '</small></span><strong class="mono success">+' + U.money(r.amount, r.currency || main) + '</strong></button>';
    }).join('');
    return UI.section('Dinero recibido', (list.length ? UI.card(rows + '<div class="row row--between tf__total"><strong>Total recibido</strong><strong class="mono success">' + U.money(refundsTotal(), main) + '</strong></div>', { cls: 'card--list' })
      : '<p class="muted small">¿Alguien te ha pagado algo o te lo ha regalado? Apúntalo y verás lo que pones tú de verdad.</p>'),
      UI.btn('Apuntar', { icon: 'plus', size: 'sm', variant: 'ghost', data: { act: 'newRefund' } }));
  }
  A.newRefund = (el) => F.refund(null, el && el.dataset && el.dataset.exp ? { expenseId: el.dataset.exp } : null);
  A.editRefund = (el) => F.refund(el.dataset.id);
  F.refund = function (id, def) {
    const s = S.get(), ex = id ? s.refunds[id] : null, main = s.trip.mainCurrency, t = S.today();
    const base = def && def.expenseId && s.expenses[def.expenseId];
    const cov = base ? coveredOf(base) : null;
    const x = ex || { currency: base ? base.currency : main, date: t.now.date, kind: 'gift', expenseId: base ? base.id : '', amount: base ? Math.max(0, base.amount - (cov ? cov.amount : 0)) : undefined };
    const froms = Array.from(new Set(Object.values(s.refunds || {}).map((r) => r.from).filter(Boolean))).sort();
    const exps = Object.values(s.expenses).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 80);
    const body = '<form id="fRefund" class="stack" novalidate>' +
      '<label class="field"><span class="field__label">Importe recibido</span><input class="input input--lg" name="amount" inputmode="decimal" placeholder="0" value="' + esc(x.amount ? String(x.amount).replace('.', ',') : '') + '" autocomplete="off"><span class="field__hint" id="refConv"></span></label>' +
      UI.chips('currency', D.CURRENCIES.map((c) => ({ value: c, label: c })), x.currency || main) +
      UI.field('Qué es', UI.chips('kind', Object.keys(REFUND_KIND).map((k) => ({ value: k, label: REFUND_KIND[k][1] + ' ' + REFUND_KIND[k][0] })), x.kind || 'gift')) +
      UI.field('De quién', '<input class="input" name="from" list="refFrom" value="' + esc(x.from || '') + '" placeholder="p.ej. Los abuelos, Ana…" autocomplete="off"><datalist id="refFrom">' + froms.map((f) => '<option value="' + esc(f) + '">').join('') + '</datalist>', { optional: true }) +
      UI.field('Para qué gasto', '<select class="input" name="expenseId"><option value="">— General (no es de un gasto concreto)</option>' + exps.map((e) => '<option value="' + e.id + '"' + (e.id === x.expenseId ? ' selected' : '') + '>' + esc(U.fmtShort(e.date) + ' · ' + (e.description || (D.EXPENSE[e.category] || ['Gasto'])[0]) + ' · ' + U.money(e.amount, e.currency)) + '</option>').join('') + '</select>', { optional: true, hint: 'Si es de un gasto, ese gasto sale como «cubierto».' }) +
      UI.field('Fecha', UI.input('date', x.date, { type: 'date' })) +
      UI.field('Nota', UI.input('note', x.note || '', { placeholder: 'p.ej. Por Bizum, en mano…' }), { optional: true }) +
      '<small class="faint">Para lo que te pagan personas de fuera del viaje. Lo que te paga otro viajero va en Gastos → Reparto → «Saldado».</small>' +
      '<p class="error" hidden></p></form>';
    const close = UI.sheet({
      title: ex ? 'Editar dinero recibido' : 'Dinero recibido', body: body,
      footer: '<div class="row">' + (ex ? UI.btn('Eliminar', { variant: 'danger', icon: 'trash', data: { del: '1' } }) : '') + UI.btn('Guardar', { type: 'submit', form: 'fRefund', block: true }) + '</div>',
      onMount: function (root) {
        const form = root.querySelector('#fRefund'), conv = root.querySelector('#refConv');
        const upd = () => { const f = UI.formData(form), v = U.parseAmount(f.amount); conv.textContent = v && f.currency !== 'EUR' ? C.eurOf(v, f.currency) : ''; };
        form.addEventListener('input', upd); form.addEventListener('change', upd); upd();
        const del = root.querySelector('[data-del]');
        if (del) del.addEventListener('click', async () => { close(); C.delUndo('refunds', ex.id, 'Dinero recibido eliminado · ' + U.money(ex.amount, ex.currency || main)); });
        form.addEventListener('submit', function (ev) {
          ev.preventDefault();
          const f = UI.formData(form), err = form.querySelector('.error'), amount = U.parseAmount(f.amount);
          const problem = !amount ? 'Introduce un importe' : !U.isISODate(f.date) ? 'Fecha no válida' : '';
          if (problem) { err.textContent = problem; err.hidden = false; return; }
          const data = { amount: amount, currency: f.currency || main, kind: f.kind || 'other', from: (f.from || '').trim() || undefined, expenseId: f.expenseId || undefined, date: f.date, note: f.note || undefined };
          if (ex) S.update('refunds', ex.id, data); else S.create('refunds', data);
          close();
          UI.toast('💝 ' + U.money(amount, data.currency) + ' recibidos' + (data.from ? ' de ' + data.from : ''));
        });
      }
    });
  };

  /** Durante el viaje: al ritmo de gasto de los días ya vividos, cuánto acabarás gastando (comparado con el presupuesto). */
  function forecast(list, totalNow) {
    const s = S.get(), t = S.today(), main = s.trip.mainCurrency;
    if (t.phase !== 'during' || t.dayNumber < 2) return '';
    const lived = list.filter((e) => e.date >= s.trip.startDate && e.date <= t.now.date);
    const perDay = C.moneySum(lived).total / t.dayNumber, left = t.totalDays - t.dayNumber;
    const end = totalNow + perDay * left, budget = s.trip.totalBudget;
    return '<div class="forecast"><span class="grow"><small class="eyebrow muted block">PREVISIÓN AL ACABAR</small><strong class="forecast__v mono">' + U.money(end, main) + '</strong>' +
      '<small class="muted block">Al ritmo de ' + U.money(perDay, main) + '/día durante los ' + left + (left === 1 ? ' día' : ' días') + ' que quedan</small></span>' +
      (budget ? '<span class="pill pill--' + (end > budget ? 'accent' : 'success') + '">' + (end > budget ? 'Te pasarías ' + U.money(end - budget, main) : 'Te sobrarían ' + U.money(budget - end, main)) + '</span>' : '') + '</div>';
  }

  /** Compras marcadas como tax free, para tenerlas localizadas antes del vuelo. */
  function taxFreeSection(list) {
    const tf = list.filter((e) => e.taxFree).sort((a, b) => a.date.localeCompare(b.date));
    if (!tf.length) return '';
    return UI.section('Compras tax free · ' + tf.length, UI.card(tf.map((e) => '<button type="button" class="suica__row" data-act="editExpense" data-id="' + e.id + '"><span class="mono faint">' + U.fmtShort(e.date) + '</span><span class="grow">🛍️ ' + esc(e.description || (D.EXPENSE[e.category] || ['Compra'])[0]) + (e.placeName ? '<small class="muted block">' + esc(e.placeName) + '</small>' : '') + '</span><strong class="mono">' + U.money(e.amount, e.currency) + '</strong></button>').join('') +
      '<div class="row row--between tf__total"><strong>Total</strong><strong class="mono">' + C.moneySum(tf).text + '</strong></div>', { cls: 'card--list' }), '<small class="faint">para tenerlas a mano antes del vuelo</small>');
  }

  const PAY_TONE = C.PAY_TONE;

  /* ── Filtros de la lista de gastos (se pueden combinar) ──
     Cuándo, ciudad, día, categoría, forma de pago, quién pagó, tax free, «te lo han pagado» y búsqueda por texto.
     Al tocar una barra del Resumen (categoría, forma de pago, ciudad, día, antes/durante) se abre la lista con ese filtro. */
  const FILTER_LABEL = { phase: 'Cuándo', cityId: 'Ciudad', date: 'Día', category: 'Categoría', paymentMethod: 'Pagado con', person: 'Le toca a', paidById: 'Pagó', mine: 'Quién', share: 'Parte de', taxFree: 'Tax free', covered: 'Te lo han pagado', q: 'Busca' };
  /* Formas de pago agrupadas (desde el Cuadre): lo que sale del banco, el efectivo en yenes y «lo demás». */
  const PAY_SET = {
    'card+mobile': ['💳 Tarjeta y móvil', (e) => e.paymentMethod === 'card' || e.paymentMethod === 'mobile'],
    cashjpy: ['💴 Efectivo en yenes', (e) => e.paymentMethod === 'cash' && e.currency === 'JPY'],
    rest: ['• Otras o sin indicar', (e) => ['card', 'mobile', 'cash', 'ic'].indexOf(e.paymentMethod) < 0]
  };
  /** «Lo tuyo» como en el Cuadre: lo que pagaste tú y lo que no tiene «quién pagó». */
  function isMine(e) { const mi = meInfo(); return !mi.multi || !e.paidById || e.paidById === mi.id; }
  function filtersOf() { const st = JT.uiState.expenses; if (st.filter) { st.filters = { [st.filter.k]: st.filter.v }; st.filter = null; } return (st.filters = st.filters || {}); }
  function filterValueLabel(k, v) {
    const s = S.get();
    if (k === 'category') return D.EXPENSE[v] ? D.EXPENSE[v][1] + ' ' + D.EXPENSE[v][0] : v;
    if (k === 'paymentMethod' && PAY_SET[v]) return PAY_SET[v][0];
    if (k === 'mine') return 'Pagado por ti';
    if (k === 'share') return v && s.travelers[v] ? s.travelers[v].name : '¿?';
    if (k === 'paymentMethod') return v ? (D.PAYMENT[v] ? D.PAYMENT[v][1] + ' ' + D.PAYMENT[v][0] : v) : 'Sin forma de pago';
    if (k === 'paidById') return v && s.travelers[v] ? s.travelers[v].name : 'Sin indicar quién pagó';
    if (k === 'person') return v && s.travelers[v] ? s.travelers[v].name : '¿?';
    if (k === 'cityId') return v && s.cities[v] ? s.cities[v].name : 'Sin ciudad';
    if (k === 'phase') return PHASE[v] ? PHASE[v][0] + ' ' + PHASE[v][1] : v;
    if (k === 'date') return U.fmtDay(v);
    if (k === 'taxFree') return '🛍️ Sólo tax free';
    if (k === 'covered') return '💝 Sólo los que te han pagado';
    if (k === 'q') return '«' + v + '»';
    return v;
  }
  function applyFilters(list, f) {
    const s = S.get(), aq = f.q ? L.parseAmountQuery(f.q) : { text: '', conds: [] }, q = aq.text, main = s.trip.mainCurrency, rates = SV.rates();
    return list.filter(function (e) {
      if (f.phase !== undefined && phaseOf(e) !== f.phase) return false;
      for (const k of ['cityId', 'date', 'category', 'paymentMethod', 'paidById']) if (f[k] !== undefined && !(k === 'paymentMethod' && PAY_SET[f[k]]) && (e[k] || '') !== f[k]) return false;
      if (f.paymentMethod !== undefined && PAY_SET[f.paymentMethod] && !PAY_SET[f.paymentMethod][1](e)) return false;
      if (f.mine && !isMine(e)) return false;
      if (f.share !== undefined && partsOf(e).indexOf(f.share) < 0) return false;
      if (f.person !== undefined && partsOf(e).indexOf(f.person) < 0 && e.paidById !== f.person) return false;
      if (f.taxFree && !e.taxFree) return false;
      if (f.covered && !coveredOf(e)) return false;
      if (q || aq.conds.length) {
        const c = D.EXPENSE[e.category], city = e.cityId && s.cities[e.cityId];
        const hay = U.normalize([e.description, e.placeName, e.notes, c && c[0], city && city.name].filter(Boolean).join(' '));
        if (q && hay.indexOf(q) < 0) return false;
        // Importes: cada condición se cumple por el importe; un número suelto («7») vale también si sale en el texto («Línea 7»).
        if (!aq.conds.every((cd) => L.amountMatch(e, [cd], main, rates) || (cd.op === '=' && !cd.unit && hay.indexOf(cd.raw) > -1))) return false;
      }
      return true;
    });
  }
  /** Desde el Resumen (o cualquier botón con data-k / data-v): la lista con ese único filtro. */
  A.expFilter = function (el) {
    const st = JT.uiState.expenses;
    st.filter = null;
    st.filters = { [el.dataset.k]: el.dataset.v || '' };
    st.tab = 'list';
    if (location.hash.indexOf('#/expenses') === 0) JT.app.render(); else JT.go('expenses');
    window.scrollTo(0, 0);
  };
  /** Varios filtros a la vez (data-f="k=v;k2=v2"): p.ej. lo que pagó Eva con tarjeta. Abre la Lista. */
  A.expFilterSet = function (el) {
    const st = JT.uiState.expenses, f = {};
    String(el.dataset.f || '').split(';').forEach((p) => { const i = p.indexOf('='); if (i > 0) f[p.slice(0, i)] = p.slice(i + 1); });
    st.filter = null; st.filters = f; st.tab = 'list';
    if (location.hash.indexOf('#/expenses') === 0) JT.app.render(); else JT.go('expenses');
    window.scrollTo(0, 0);
  };
  A.expFilterClear = () => { const st = JT.uiState.expenses; st.filter = null; st.filters = {}; JT.app.render(); };
  A.expFilterDel = (el) => { const f = filtersOf(); delete f[el.dataset.k]; JT.app.render(); };
  JT.changes.expSearch = function (el) { const f = filtersOf(); if (el.value.trim()) f.q = el.value; else delete f.q; JT.app.render({ keepFocus: true }); };
  A.expAll = function () {
    const st = JT.uiState.expenses;
    st.filter = null; st.filters = {}; st.tab = 'list';
    if (location.hash.indexOf('#/expenses') === 0) JT.app.render(); else JT.go('expenses');
  };
  A.expSummary = function () {
    JT.uiState.expenses.tab = 'summary';
    if (location.hash.indexOf('#/expenses') === 0) JT.app.render(); else JT.go('expenses');
  };

  /** Hoja de filtros: chips por grupo (sólo con lo que existe en tus gastos); se combinan. */
  A.expFilters = function () {
    const s = S.get(), all = Object.values(s.expenses), f = Object.assign({}, filtersOf());
    const uniq = (fn) => Array.from(new Set(all.map(fn)));
    const group = (k, title, opts) => (opts.length ? '<div class="fgroup"><span class="field__label">' + title + '</span><div class="chips">' + opts.map((o) =>
      '<button type="button" class="chip chip--btn' + (f[k] === o[0] ? ' is-on' : '') + '" data-fk="' + k + '" data-fv="' + esc(o[0]) + '"><span>' + esc(o[1]) + '</span></button>').join('') + '</div></div>' : '');
    const order = S.sortedDays().map((d) => d.cityId).filter((v, i, a) => v && a.indexOf(v) === i);
    const cities = uniq((e) => e.cityId || '').sort((a, b) => (a ? order.indexOf(a) : 999) - (b ? order.indexOf(b) : 999));
    const body = '<div class="stack">' +
      group('phase', 'Cuándo', ['pre', 'trip', 'post'].filter((k) => all.some((e) => phaseOf(e) === k)).map((k) => [k, PHASE[k][0] + ' ' + PHASE[k][1]])) +
      group('cityId', 'Ciudad', cities.map((c) => [c, filterValueLabel('cityId', c)])) +
      group('category', 'Categoría', uniq((e) => e.category).filter((c) => D.EXPENSE[c]).map((c) => [c, filterValueLabel('category', c)])) +
      group('paymentMethod', 'Pagado con', uniq((e) => e.paymentMethod || '').map((p) => [p, filterValueLabel('paymentMethod', p)])) +
      (Object.keys(s.travelers).length > 1 ? group('person', 'Persona (lo que le toca)', Object.values(s.travelers).sort((a, b) => a.createdAt - b.createdAt).map((p) => [p.id, p.name + (p.isMe ? ' (tú)' : '')])) +
        group('paidById', 'Quién pagó', uniq((e) => e.paidById || '').map((p) => [p, filterValueLabel('paidById', p)])) : '') +
      (function () {
        const others = (all.some((e) => e.taxFree) ? '<button type="button" class="chip chip--btn' + (f.taxFree ? ' is-on' : '') + '" data-fk="taxFree" data-fv="1"><span>🛍️ Tax free</span></button>' : '') +
          (all.some((e) => coveredOf(e)) ? '<button type="button" class="chip chip--btn' + (f.covered ? ' is-on' : '') + '" data-fk="covered" data-fv="1"><span>💝 Te lo han pagado</span></button>' : '');
        return others ? '<div class="fgroup"><span class="field__label">Otros</span><div class="chips">' + others + '</div></div>' : '';
      })() +
      '<p class="muted small" id="fCount"></p></div>';
    const close = UI.sheet({
      title: 'Filtrar gastos', body: body,
      footer: '<div class="row">' + UI.btn('Quitar todo', { variant: 'secondary', data: { fclear: '1' } }) + UI.btn('Ver gastos', { block: true, data: { fapply: '1' } }) + '</div>',
      onMount: function (root) {
        const count = () => { const n = applyFilters(all, f).length; root.querySelector('#fCount').textContent = n + (n === 1 ? ' gasto' : ' gastos') + ' con estos filtros'; };
        count();
        root.addEventListener('click', function (ev) {
          const chip = ev.target.closest('[data-fk]');
          if (chip) {
            const k = chip.dataset.fk, v = chip.dataset.fv;
            if (f[k] === v || (k === 'taxFree' || k === 'covered') && f[k]) delete f[k]; else f[k] = k === 'taxFree' || k === 'covered' ? true : v;
            chip.closest('.chips').querySelectorAll('[data-fk]').forEach((c) => c.classList.toggle('is-on', f[c.dataset.fk] !== undefined && (f[c.dataset.fk] === c.dataset.fv || f[c.dataset.fk] === true)));
            count();
          }
          if (ev.target.closest('[data-fclear]')) { Object.keys(f).forEach((k) => { if (k !== 'q') delete f[k]; }); root.querySelectorAll('[data-fk]').forEach((c) => c.classList.remove('is-on')); count(); }
          if (ev.target.closest('[data-fapply]')) { JT.uiState.expenses.filters = f; close(); JT.app.render(); }
        });
      }
    });
  };

  /* ── Desglose por persona ──
     Entre quién se reparte un gasto: los marcados en «Para quién»; si no hay nadie marcado, es de quien pagó (igual que en Reparto). */
  function partsOf(e) {
    const s = S.get();
    return ((e.splitWithIds && e.splitWithIds.length) ? e.splitWithIds : e.paidById ? [e.paidById] : []).filter((id) => s.travelers[id]);
  }
  /** Lo que le toca a una persona de un gasto (en la moneda del gasto). */
  function shareOf(e, id) { const p = partsOf(e); return p.indexOf(id) > -1 ? e.amount / p.length : 0; }
  C.partsOf = partsOf; C.shareOf = shareOf;
  /** Suma «lo que le toca» y «lo que ha pagado» de una persona en una lista de gastos. */
  function personSums(list, id) {
    const sh = list.map((e) => ({ amount: shareOf(e, id), currency: e.currency })).filter((x) => x.amount);
    const paid = list.filter((e) => e.paidById === id);
    return { share: C.moneySum(sh), paid: C.moneySum(paid), nShare: sh.length, nPaid: paid.length };
  }
  /** Cuentas de una persona en una lista de gastos, en la moneda principal:
      paid = todo lo que pagó · own = de eso, lo suyo · forOthers = lo que pagó por los demás
      share = lo que le corresponde · byOthers = lo suyo que pagaron otros. */
  function personNums(list, id) {
    const main = S.get().trip.mainCurrency, rates = SV.rates(), cv = (v, c) => U.convert(v, c || main, main, rates) || 0;
    let paid = 0, own = 0, share = 0, nPaid = 0, nShare = 0;
    const s = S.get();
    list.forEach(function (e) {
      if (!e.paidById || !s.travelers[e.paidById]) return; // como en Reparto: sin «quién pagó» no cuenta para nadie
      const sh = shareOf(e, id);
      if (e.paidById === id) { paid += cv(e.amount, e.currency); own += cv(sh, e.currency); nPaid++; }
      if (sh) { share += cv(sh, e.currency); nShare++; }
    });
    return { paid: paid, own: own, forOthers: paid - own, share: share, byOthers: share - own, nPaid: nPaid, nShare: nShare };
  }
  C.personNums = personNums;
  /* Desglose de una persona en dos columnas, siempre con los mismos colores:
     azul = lo que ha PAGADO (lo suyo + por los demás) · ámbar = lo que le CORRESPONDE (lo pagó él/ella + se lo pagaron otros). */
  function personBreak(p, list) {
    const main = S.get().trip.mainCurrency, n = personNums(list, p.id), me = p.isMe;
    const pct = (v, t) => (t > 0 ? Math.max(0, Math.min(100, (v / t) * 100)) : 0);
    const line = (cls, label, v) => '<div class="pbreak__line"><span><i class="pbreak__dot ' + cls + '"></i>' + label + '</span><b class="mono">' + U.money(v, main) + '</b></div>';
    const col = (kind, icon, title, total, sub, a, b, la, lb) => '<div class="pbreak__col pbreak--' + kind + '"><small class="pbreak__lbl">' + icon + ' ' + title + '</small><strong class="pbreak__v mono">' + U.money(total, main) + '</strong>' +
      '<small class="faint pbreak__n">' + sub + '</small><div class="pbreak__bar"><i class="is-own" style="width:' + pct(a, total) + '%"></i><i class="is-other" style="width:' + pct(b, total) + '%"></i></div>' +
      line('is-own', la, a) + line('is-other', lb, b) + '</div>';
    return '<div class="pbreak">' +
      col('paid', '💳', me ? 'Has pagado' : 'Ha pagado', n.paid, n.nPaid + (n.nPaid === 1 ? ' gasto' : ' gastos'), n.own, n.forOthers, me ? 'Lo tuyo' : 'Lo suyo', 'Por los demás') +
      col('share', '🧾', me ? 'Te corresponde' : 'Le corresponde', n.share, n.nShare + (n.nShare === 1 ? ' gasto' : ' gastos') + ' con parte', n.own, n.byOthers, me ? 'Lo pagaste tú' : 'Lo pagó ' + (p.name.length > 9 ? 'él/ella' : p.name), me ? 'Te lo pagaron' : 'Se lo pagaron') +
      '</div>';
  }
  C.personBreak = personBreak;
  /** Leyenda de colores del desglose (azul = pagado, ámbar = le corresponde; barra llena = lo suyo, clara = de los demás). */
  const pbLegend = () => '<div class="pblegend"><span><i class="pbreak__dot is-paid"></i>💳 Pagado: lo que salió de su bolsillo</span><span><i class="pbreak__dot is-share"></i>🧾 Le corresponde: su parte de los gastos</span><span class="faint">Color fuerte: lo suyo · claro: lo de los demás</span></div>';
  C.pbLegend = pbLegend;
  /** Bloque de la persona filtrada en la lista: su desglose con lo que hay en pantalla. */
  function personBlock(list, id, viaPaid) {
    const s = S.get(), p = s.travelers[id], main = s.trip.mainCurrency;
    if (!p) return '';
    const n = personNums(list, id), diff = n.paid - n.share, me = p.isMe;
    return '<div class="pblock" style="--pc:' + esc(p.color || 'var(--accent)') + '"><div class="pblock__head"><span class="avatar" style="background:' + esc(p.color) + '" aria-hidden="true">' + esc(p.name.charAt(0).toUpperCase()) + '</span><strong class="grow">' + esc(p.name) + (me ? ' (tú)' : '') + '</strong><small class="muted">en estos gastos</small></div>' +
      personBreak(p, list) +
      (Math.abs(diff) > 0.5 ? '<small class="pblock__diff">' + (diff > 0 ? (me ? 'Has adelantado ' : esc(p.name) + ' ha adelantado ') + '<b>' + U.money(diff, main) + '</b> a los demás' : (me ? 'Los demás te han adelantado ' : 'Los demás le han adelantado a ' + esc(p.name) + ' ') + '<b>' + U.money(-diff, main) + '</b>') + '</small>' : '') +
      (viaPaid ? UI.btn('Ver todo lo que ' + (me ? 'te' : 'le') + ' toca (también lo que pagó otro)', { size: 'sm', variant: 'ghost', icon: 'users', data: { act: 'expFilter', k: 'person', v: id } }) : '') + '</div>';
  }

  const markToday = (yes, h) => (yes ? h.replace('<section class="section">', '<section class="section sec--today">') : h);
  function expenseList(list) {
    const main = S.get().trip.mainCurrency, rates = SV.rates(), groups = {};
    const f = filtersOf(), keys = Object.keys(f).filter((k) => f[k] !== undefined && k !== 'q'), nAll = list.length;
    list = applyFilters(list, f);
    // Filtrando por persona (o por quién pagó): cada gasto enseña la parte de esa persona.
    const multi = Object.keys(S.get().travelers).length > 1, pid = multi ? (f.person || f.paidById || '') : '';
    const person = pid && S.get().travelers[pid] ? pid : '';
    // Barra: búsqueda + «Filtros», y los filtros activos como chips que se quitan tocándolos.
    let head = '<div class="fbar"><label class="search grow"><span class="search__icon">' + U.icon('search', 16) + '</span><input class="input" type="search" placeholder="Buscar gasto, lugar, nota o importe…" value="' + esc(f.q || '') + '" data-input="expSearch" aria-label="Buscar gastos" autocomplete="off" enterkeyhint="search"></label>' +
      UI.btn('Filtros' + (keys.length ? ' · ' + keys.length : ''), { icon: 'list', size: 'sm', variant: keys.length ? 'primary' : 'secondary', data: { act: 'expFilters' } }) + '</div>';
    if (keys.length || f.q) {
      head += '<div class="filter-on"><div class="grow"><div class="fchips">' + keys.map((k) => '<button type="button" class="fchip" data-act="expFilterDel" data-k="' + k + '"><small>' + esc(FILTER_LABEL[k] || k) + '</small> ' + esc(filterValueLabel(k, f[k])) + ' ✕</button>').join('') + '</div>' +
        '<strong class="mono ftotal">' + C.moneySum(list).text + '</strong><small class="muted block">' + list.length + ' de ' + nAll + (nAll === 1 ? ' gasto' : ' gastos') + '</small></div>' +
        UI.btn('Quitar', { icon: 'x', size: 'sm', variant: 'ghost', data: { act: 'expFilterClear' } }) + '</div>';
      const aq = f.q ? L.parseAmountQuery(f.q) : null;
      if (aq && aq.conds.length) head += '<small class="fsearch-hint" data-noeur>🔎 Importe: <b>' + esc(L.amountQueryText(aq.conds, main)) + '</b>' + (aq.text ? ' · texto «' + esc(aq.text) + '»' : '') + '</small>';
      if (!list.length) return head + '<p class="muted center">No hay gastos con estos filtros.</p>' + (f.q ? '<p class="faint small center">Puedes buscar importes: <b>1500</b>, <b>20€</b>, <b>&gt;5000</b>, <b>1000-3000</b>, <b>~1500</b> o «ramen &gt;1000».</p>' : '');
      if (person) head += personBlock(list, person, !f.person);
    }
    // Orden cronológico (fecha → mañana/tarde/noche → cuándo se apuntó): de lo más antiguo a lo más reciente,
    // o al revés con el botón de orden.
    const asc = S.get().settings.expSort !== 'desc', dir = asc ? 1 : -1;
    head += '<div class="fsort"><small class="muted">' + (asc ? 'De lo más antiguo a lo más reciente' : 'De lo más reciente a lo más antiguo') + '</small>' +
      UI.btn(asc ? 'Recientes primero' : 'Antiguos primero', { icon: 'swap', size: 'sm', variant: 'ghost', data: { act: 'expSort' } }) + '</div>';
    // Agrupar por día (como siempre), ciudad, categoría o forma de pago; y la leyenda de colores de la franja.
    const gk = GROUP_BY[S.get().settings.expGroup] ? S.get().settings.expGroup : 'day';
    head += '<div class="fgroupby"><small class="muted">Agrupar por</small>' + UI.filterChips(Object.keys(GROUP_BY).map((k) => ({ value: k, label: GROUP_BY[k] })), gk, 'expGroup', { scroll: false }) + '</div>' + payLegend(list);
    const sorted = list.slice().sort((a, b) => dir * C.expCompare(a, b));
    const rowOf = (e, o) => { const v = e.currency !== main ? U.convert(e.amount, e.currency, main, rates) : null; return C.expenseRow(e, v !== null ? '≈ ' + U.money(v, main) : '', Object.assign({ person: person }, o)); };
    const foot = '<p class="faint small center">Desliza un gasto a la izquierda para duplicarlo o eliminarlo. Mantenlo pulsado para cambiar mañana · tarde · noche.</p>';
    if (gk !== 'day') return head + groupedList(sorted, gk, rowOf) + foot;
    sorted.forEach((e) => (groups[e.date] = (groups[e.date] || []).concat(e)));
    // Hoy: cabecera en color y fija arriba mientras bajas por los gastos de hoy.
    const today = S.today().now.date;
    const days = Object.keys(groups).sort();
    if (!asc) days.reverse();
    return head + days.map((date) => markToday(date === today, UI.section((date === today ? 'Hoy · ' : '') + U.fmtDay(date),
      groups[date].map((e) => rowOf(e)).join(''),
      person ? '<small class="muted mono" data-noeur>' + esc((S.get().travelers[person].isMe ? 'tu parte ' : 'su parte ') + personSums(groups[date], person).share.text) + ' · de ' + C.moneySum(groups[date]).text + '</small>'
        : '<small class="muted mono">' + C.moneySum(groups[date]).text + '</small>'))).join('') + foot;
  }

  /* ── Agrupar la lista: por día (por defecto), ciudad, categoría o forma de pago ── */
  const GROUP_BY = { day: 'Día', city: 'Ciudad', category: 'Categoría', pay: 'Forma de pago' };
  A.expGroup = (el) => S.setSettings({ expGroup: el.dataset.value });
  /** Nombre, emoji y color de un grupo. */
  function groupInfo(gk, k) {
    const s = S.get();
    if (gk === 'city') { const c = s.cities[k]; return c ? [c.name, '📍', c.color || 'var(--t-teal)'] : ['Sin ciudad', '📍', 'var(--t-slate)']; }
    if (gk === 'category') return D.EXPENSE[k] ? [D.EXPENSE[k][0], D.EXPENSE[k][1], C.catColor(k)] : ['Otros', '•', 'var(--t-slate)'];
    return D.PAYMENT[k] ? [D.PAYMENT[k][0], D.PAYMENT[k][1], 'var(--t-' + (PAY_TONE[k] || 'slate') + ')'] : ['Sin forma de pago', '❓', 'var(--t-slate)'];
  }
  function groupedList(sorted, gk, rowOf) {
    const s = S.get(), main = s.trip.mainCurrency, groups = {};
    const keyOf = (e) => (gk === 'city' ? (e.cityId && s.cities[e.cityId] ? e.cityId : '') : gk === 'category' ? e.category || '' : D.PAYMENT[e.paymentMethod] ? e.paymentMethod : '');
    sorted.forEach((e) => { const k = keyOf(e); (groups[k] = groups[k] || []).push(e); });
    const tot = {}; Object.keys(groups).forEach((k) => (tot[k] = C.moneySum(groups[k]).total));
    const all = Object.keys(tot).reduce((a, k) => a + tot[k], 0);
    // Ciudades en el orden de la ruta; lo demás, de mayor a menor gasto. «Sin …» siempre al final.
    const route = S.sortedDays().map((d) => d.cityId).filter((v, i, a) => v && a.indexOf(v) === i);
    const keys = Object.keys(groups).sort((a, b) => (a === '') - (b === '') || (gk === 'city' ? route.indexOf(a) - route.indexOf(b) : tot[b] - tot[a]));
    return keys.map(function (k) {
      const g = groupInfo(gk, k), pct = all > 0 ? (tot[k] / all) * 100 : 0;
      return UI.section(g[1] + ' ' + g[0] + ' · ' + groups[k].length, '<div class="gbar" aria-hidden="true"><i style="width:' + pct.toFixed(1) + '%;background:' + esc(g[2]) + '"></i></div>' +
        groups[k].map((e) => rowOf(e, { showDate: true })).join(''),
        '<small class="muted mono">' + U.money(tot[k], main) + (all > 0 ? ' · ' + C.pctText(tot[k], all) : '') + '</small>');
    }).join('');
  }
  /** Leyenda de la franja de color de cada gasto (sólo las formas de pago que hay en la lista). */
  function payLegend(list) {
    const ks = Object.keys(D.PAYMENT).filter((k) => list.some((e) => e.paymentMethod === k));
    if (!ks.length) return '';
    return '<div class="paylegend" aria-hidden="true">' + ks.map((k) => '<span><i style="background:var(--t-' + (PAY_TONE[k] || 'slate') + ')"></i>' + esc(D.PAYMENT[k][0].replace(/ \(.*\)$/, '')) + '</span>').join('') +
      (list.some((e) => !D.PAYMENT[e.paymentMethod]) ? '<span><i class="is-none"></i>Sin indicar</span>' : '') + '</div>';
  }

  function split(list) {
    const s = S.get(), main = s.trip.mainCurrency, rates = SV.rates(), ids = Object.keys(s.travelers);
    if (ids.length < 2) return UI.empty('👥', 'Viaje individual', 'Añade viajeros en Ajustes para repartir gastos: quién pagó y entre quién se divide.', UI.btn('Ajustes', { data: { act: 'go', to: 'settings' } }));
    const toMain = (amount, cur) => U.convert(amount, cur || main, main, rates);
    const setts = Object.values(s.settlements || {}).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
    const r = L.balances(list, ids, (e) => toMain(e.amount, e.currency), setts.map((x) => ({ fromId: x.fromId, toId: x.toId, value: toMain(x.amount, x.currency) })));
    const tr = (id) => s.travelers[id] || { name: '?', color: 'var(--border)' };
    const who = (id) => '<span class="who"><span class="avatar" style="background:' + esc(tr(id).color) + '" aria-hidden="true">' + esc(tr(id).name.charAt(0).toUpperCase()) + '</span>' + esc(tr(id).name) + '</span>';
    const round = (v) => (main === 'JPY' ? Math.round(v) : Math.round(v * 100) / 100);
    // 1) Lo que hay que hacer: quién paga a quién (con «Saldado» para apuntarlo cuando ocurra).
    let html = UI.section('Para quedar en paz', (r.transfers.length ? r.transfers.map((x) =>
      '<div class="card debt"><div class="debt__who">' + who(x.from) + '<span class="debt__arrow" aria-hidden="true">→</span>' + who(x.to) + '</div>' +
      '<div class="row row--between"><span><small class="muted block">' + esc(tr(x.from).name) + ' debe a ' + esc(tr(x.to).name) + '</small><strong class="debt__amt mono">' + U.money(round(x.amount), main) + '</strong></span>' +
      UI.btn('Saldado', { icon: 'check', size: 'sm', data: { act: 'settle', from: x.from, to: x.to, amount: round(x.amount) } }) + '</div></div>').join('')
      : UI.card('<p class="success"><strong>Todo cuadrado 🎉</strong></p><small class="muted">Nadie debe nada a nadie.</small>', { cls: 'stack-sm' })),
      UI.btn('Apuntar un pago', { icon: 'plus', size: 'sm', variant: 'ghost', data: { act: 'settle' } }));
    html += UI.btn('Enviar las cuentas', { icon: 'share', variant: 'secondary', block: true, data: { act: 'sendAccounts' } });
    // 2) Cada persona: lo que ha pagado (lo suyo y por los demás), lo que le corresponde, los pagos entre vosotros y cómo queda.
    html += UI.section('Cada uno', pbLegend() + r.list.map(function (b) {
      const p = tr(b.id), me = p.isMe, st = b.balance > 0.5 ? (me ? 'te deben' : 'le deben') : b.balance < -0.5 ? (me ? 'debes' : 'debe') : 'en paz';
      const line = (label, v, cls) => '<div class="row row--between bal__line"><span class="muted">' + label + '</span><span class="mono ' + (cls || '') + '">' + v + '</span></div>';
      return '<div class="card bal stack-sm" style="--pc:' + esc(p.color || 'var(--accent)') + '"><div class="row row--between">' + who(b.id) + '<span class="pill pill--' + (b.balance > 0.5 ? 'success' : b.balance < -0.5 ? 'accent' : 'neutral') + '">' + st + '</span></div>' +
        personBreak(Object.assign({ id: b.id }, p), list) +
        line(me ? 'Pagado − te corresponde' : 'Pagado − le corresponde', (b.paid - b.share >= 0 ? '+' : '−') + U.money(Math.abs(b.paid - b.share), main)) +
        (b.sent ? line('Pagos hechos a otros', '+' + U.money(b.sent, main)) : '') + (b.got ? line('Pagos recibidos', '−' + U.money(b.got, main)) : '') +
        '<div class="row row--between bal__total"><strong>' + (b.balance > 0.5 ? (me ? 'Te deben' : 'Le deben') : b.balance < -0.5 ? (me ? 'Debes' : 'Debe') : 'Saldo') + '</strong><strong class="mono ' + (b.balance > 0.5 ? 'success' : b.balance < -0.5 ? 'accent' : 'muted') + '">' + U.money(Math.abs(round(b.balance)), main) + '</strong></div>' +
        '<div class="row row--end row--wrap">' + UI.btn(me ? 'Lo que te toca' : 'Lo que le toca', { size: 'sm', variant: 'ghost', data: { act: 'expFilter', k: 'person', v: b.id } }) + UI.btn(me ? 'Lo que pagaste' : 'Lo que pagó', { size: 'sm', variant: 'ghost', data: { act: 'expFilter', k: 'paidById', v: b.id } }) + '</div></div>';
    }).join(''));
    // 3) Pagos entre vosotros (deudas saldadas): tocar para corregir o borrar.
    if (setts.length) html += UI.section('Pagos entre vosotros', UI.card(setts.map((x) => '<button type="button" class="suica__row" data-act="editSettle" data-id="' + x.id + '"><span class="mono faint">' + U.fmtShort(x.date) + '</span><span class="grow">' + esc(tr(x.fromId).name) + ' → ' + esc(tr(x.toId).name) + (x.method === 'cash' ? ' · 💴' : x.method === 'transfer' ? ' · 📱' : '') + (x.note ? '<small class="muted block">' + esc(x.note) + '</small>' : '') + '</span><strong class="mono">' + U.money(x.amount, x.currency || main) + '</strong></button>').join(''), { cls: 'card--list' }));
    // 4) Gastos compartidos, con lo que le toca a cada uno.
    const shared = list.filter((e) => e.paidById && s.travelers[e.paidById] && (e.splitWithIds || []).filter((id) => s.travelers[id]).length && ((e.splitWithIds || []).length > 1 || e.splitWithIds[0] !== e.paidById));
    if (shared.length) html += UI.section('Gastos compartidos · ' + shared.length, UI.card(shared.slice(0, 60).map(function (e) {
      const parts = e.splitWithIds.filter((id) => s.travelers[id]), each = e.amount / parts.length;
      return '<button type="button" class="shrow" data-act="editExpense" data-id="' + e.id + '"><span class="grow"><strong class="block">' + esc(e.description || (D.EXPENSE[e.category] || ['Gasto'])[0]) + '</strong>' +
        '<small class="muted block">' + esc(U.fmtShort(e.date) + ' · pagó ' + tr(e.paidById).name + ' · entre ' + parts.length) + '</small>' +
        '<span class="shrow__parts">' + parts.map((id) => '<span class="part"><i style="background:' + esc(tr(id).color) + '"></i>' + esc(tr(id).name) + ' ' + U.money(each, e.currency) + '</span>').join('') + '</span></span>' +
        '<strong class="mono">' + U.money(e.amount, e.currency) + '</strong></button>';
    }).join('') + (shared.length > 60 ? '<small class="faint">y ' + (shared.length - 60) + ' más</small>' : ''), { cls: 'card--list' }));
    html += (r.skipped ? '<small class="warn">' + r.skipped + ' gasto(s) en otra moneda sin tipo de cambio no se han incluido.</small>' : '') +
      '<p class="faint small">Sólo cuentan los gastos con «quién pagó». Si no se indica entre quién, se considera personal. Los pagos entre vosotros no son gasto del viaje: sólo saldan deudas.</p>';
    return html;
  }

  /* ── Pagos entre viajeros (saldar deudas) ── */
  A.settle = (el) => F.settlement(null, { fromId: el.dataset.from, toId: el.dataset.to, amount: el.dataset.amount ? Number(el.dataset.amount) : undefined });
  A.editSettle = (el) => F.settlement(el.dataset.id);
  F.settlement = function (id, def) {
    const s = S.get(), ex = id ? s.settlements[id] : null, main = s.trip.mainCurrency, t = S.today();
    const x = ex || Object.assign({ currency: main, date: t.now.date }, def || {});
    const people = Object.values(s.travelers).map((p) => ({ value: p.id, label: p.name }));
    const body = '<form id="fSettle" class="stack" novalidate>' +
      UI.field('Quién paga', UI.chips('fromId', people, x.fromId)) + UI.field('A quién', UI.chips('toId', people, x.toId)) +
      '<label class="field"><span class="field__label">Importe</span><input class="input input--lg" name="amount" inputmode="decimal" placeholder="0" value="' + esc(x.amount ? String(x.amount).replace('.', ',') : '') + '" autocomplete="off"><span class="field__hint">' + (def && def.amount ? 'Es lo que falta para quedar en paz. Si sólo pagó una parte, cámbialo.' : '') + '</span></label>' +
      UI.chips('currency', D.CURRENCIES.map((c) => ({ value: c, label: c })), x.currency || main) +
      // Cómo se pagó: en efectivo y en yenes, cambia tu efectivo de la Cartera (entra si te pagan, sale si pagas tú).
      UI.field('Cómo se pagó', UI.chips('method', [{ value: 'cash', label: '💴 Efectivo' }, { value: 'transfer', label: '📱 Bizum / transferencia' }, { value: 'other', label: 'Otro' }], ex ? ex.method || '' : 'cash', { allowNone: !!ex && !ex.method, noneLabel: '—' }),
        { hint: 'En efectivo y en yenes, entra (o sale) de tu efectivo en la Cartera. No es un gasto ni cambia el total del viaje: sólo salda la deuda.' }) +
      UI.field('Fecha', UI.input('date', x.date, { type: 'date' })) +
      UI.field('Nota', UI.input('note', x.note || '', { placeholder: 'p.ej. En el hotel, por la cena…' }), { optional: true }) +
      '<p class="error" hidden></p></form>';
    const close = UI.sheet({
      title: ex ? 'Editar pago' : 'Deuda saldada', body: body,
      footer: '<div class="row">' + (ex ? UI.btn('Eliminar', { variant: 'danger', icon: 'trash', data: { del: '1' } }) : '') + UI.btn('Guardar', { type: 'submit', form: 'fSettle', block: true }) + '</div>',
      onMount: function (root) {
        const form = root.querySelector('#fSettle'), del = root.querySelector('[data-del]');
        if (del) del.addEventListener('click', async () => { close(); C.delUndo('settlements', ex.id, 'Pago eliminado: la deuda vuelve a aparecer'); });
        form.addEventListener('submit', function (ev) {
          ev.preventDefault();
          const f = UI.formData(form), err = form.querySelector('.error'), amount = U.parseAmount(f.amount);
          const problem = !f.fromId || !f.toId ? 'Elige quién paga y a quién' : f.fromId === f.toId ? 'Tienen que ser dos personas distintas' : !amount ? 'Introduce un importe' : !U.isISODate(f.date) ? 'Fecha no válida' : '';
          if (problem) { err.textContent = problem; err.hidden = false; return; }
          const data = { fromId: f.fromId, toId: f.toId, amount: amount, currency: f.currency || main, method: f.method || undefined, date: f.date, note: f.note || undefined };
          if (ex) S.update('settlements', ex.id, data); else S.create('settlements', data);
          close();
          const cash = walletInfo('cash'), mi = meInfo(), touchesMe = data.method === 'cash' && data.currency === 'JPY' && (data.toId === mi.id || data.fromId === mi.id);
          UI.toast('Pago apuntado: ' + s.travelers[f.fromId].name + ' → ' + s.travelers[f.toId].name + ' ' + U.money(amount, data.currency) + (touchesMe && cash.active ? ' · tu efectivo: ' + U.money(cash.balance, 'JPY') : ''));
        });
      }
    });
  };

  A.dupExpense = function (el) {
    const e = Object.assign({}, S.get().expenses[el.dataset.id]);
    delete e.id; delete e.isSample;
    S.create('expenses', e);
    UI.toast('Gasto duplicado');
  };
  /** Borra sin preguntar y deja unos segundos «Deshacer» (vuelve igual: mismo id, misma fecha de creación). */
  function removeExpenseUndo(e) {
    C.delUndo('expenses', e.id, 'Gasto eliminado: ' + (e.description || (D.EXPENSE[e.category] || ['gasto'])[0]) + ' · ' + U.money(e.amount, e.currency));
  }
  C.removeExpenseUndo = removeExpenseUndo;
  A.delExpense = function (el) {
    const e = S.get().expenses[el.dataset.id];
    if (e) removeExpenseUndo(e);
  };

  /* ── Enviar las cuentas (WhatsApp, Telegram…): cuánto ha pagado cada uno, lo suyo, lo que le toca y quién debe a quién ── */
  A.sendAccounts = async function () {
    const s = S.get(), main = s.trip.mainCurrency, rates = SV.rates(), ids = Object.keys(s.travelers), all = Object.values(s.expenses);
    const toMain = (amount, cur) => U.convert(amount, cur || main, main, rates);
    const m = (v) => U.money(v, main) + (main !== 'EUR' && C.eurOf(v, main) ? ' (' + C.eurOf(v, main) + ')' : '');
    const setts = Object.values(s.settlements || {});
    const r = L.balances(all, ids, (e) => toMain(e.amount, e.currency), setts.map((x) => ({ fromId: x.fromId, toId: x.toId, value: toMain(x.amount, x.currency) })));
    const name = (id) => (s.travelers[id] || { name: '?' }).name;
    const lines = ['💴 Cuentas de «' + s.trip.name + '» · ' + U.fmtShort(S.today().now.date), '', 'Total del viaje: ' + m(C.moneySum(all).total), ''];
    Object.values(s.travelers).sort((a, b) => a.createdAt - b.createdAt).forEach(function (p) {
      const n = personNums(all, p.id);
      lines.push('👤 ' + p.name);
      lines.push('  Ha pagado: ' + m(n.paid) + (n.forOthers > 0.5 ? ' (lo suyo ' + U.money(n.own, main) + ' + por los demás ' + U.money(n.forOthers, main) + ')' : ''));
      lines.push('  Le corresponde: ' + m(n.share) + (n.byOthers > 0.5 ? ' (le pagaron otros ' + U.money(n.byOthers, main) + ')' : ''));
    });
    lines.push('');
    if (r.transfers.length) { lines.push('Para quedar en paz:'); r.transfers.forEach((x) => lines.push('  ➡️ ' + name(x.from) + ' paga a ' + name(x.to) + ' ' + m(Math.round(x.amount)))); }
    else lines.push('✅ Todo cuadrado: nadie debe nada.');
    if (setts.length) { lines.push('', 'Ya pagado entre vosotros:'); setts.sort((a, b) => a.date.localeCompare(b.date)).forEach((x) => lines.push('  ' + U.fmtShort(x.date) + ' · ' + name(x.fromId) + ' → ' + name(x.toId) + ' ' + U.money(x.amount, x.currency || main))); }
    const res = await SV.share(lines.join('\n'), 'Cuentas del viaje');
    if (res === 'copied') UI.toast('Cuentas copiadas: pégalas en WhatsApp');
  };

  /* ── Formulario: importe → categoría → guardar; lo demás plegado ── */

  F.expense = function (id, def) {
    const s = S.get(), ex = id ? s.expenses[id] : null, t = S.today();
    def = def || {};
    const travelers = Object.values(s.travelers);
    const me = travelers.find((x) => x.isMe) || travelers[0];
    const last = Object.values(s.expenses).filter((e) => !e.isSample).sort((a, b) => b.createdAt - a.createdAt)[0];
    const e = ex || {
      currency: def.currency || (last ? last.currency : 'JPY'), paymentMethod: def.paymentMethod || (last ? last.paymentMethod : undefined),
      date: def.date || t.now.date, cityId: def.cityId || (t.phase === 'during' && t.city ? t.city.id : undefined),
      // Mañana · tarde · noche: si es de hoy, el de ahora (lo puedes cambiar).
      moment: def.moment || (!def.date || def.date === t.now.date ? C.momentAt(t.now.minutes) : undefined),
      placeName: def.placeName, activityId: def.activityId, paidById: me && me.id, splitWithIds: me ? [me.id] : [],
      // Desde una reserva o un trayecto con coste: llega ya relleno.
      amount: def.amount, category: def.category, description: def.description, reservationId: def.reservationId, transportId: def.transportId, giftId: def.giftId
    };
    const main = s.trip.mainCurrency;
    const body = '<form id="fExp" class="stack" novalidate>' +
      '<label class="field"><span class="field__label">Importe</span><input class="input input--lg" name="amount" inputmode="decimal" placeholder="0" value="' + esc(e.amount ? String(e.amount).replace('.', ',') : '') + '"' + (ex || e.amount ? '' : ' autofocus') + ' autocomplete="off"><span class="field__hint" id="conv"></span></label>' +
      UI.chips('currency', D.CURRENCIES.map((c) => ({ value: c, label: c })), e.currency) +
      UI.field('Categoría', C.typePicker('category', D.EXPENSE, e.category, 'expense')) +
      // Sólo para saber cómo se pagó: el total de gastos es uno solo, se pague como se pague.
      UI.field('Pagado con', UI.chips('paymentMethod', D.options(D.PAYMENT), e.paymentMethod, { allowNone: true, noneLabel: '—' }), { optional: true, hint: ' ', hintId: 'suicaHint' }) +
      UI.field('Descripción', UI.input('description', e.description || '', { placeholder: 'p.ej. Cena ramen' }), { optional: true }) +
      UI.chipsMulti('taxFree', [{ value: '1', label: '🛍️ Compra tax free' }], e.taxFree ? ['1'] : []) +
      UI.moreFields(
        UI.field('Fecha', UI.input('date', e.date, { type: 'date' })) +
        UI.field('Momento del día', UI.chips('moment', Object.keys(D.MOMENT).map((k) => ({ value: k, label: D.MOMENT[k][1] + ' ' + D.MOMENT[k][0] })), e.moment, { allowNone: true, noneLabel: '—' }), { optional: true, hint: 'Ordena los gastos del día: mañana → tarde → noche.' }) +
        UI.field('Ciudad', UI.chips('cityId', C.cityOptions(), e.cityId, { allowNone: true, noneLabel: 'Sin ciudad' }), { optional: true }) +
        UI.field('Lugar', UI.input('placeName', e.placeName || ''), { optional: true }) +
        (travelers.length > 1 ? UI.field('Pagó', UI.chips('paidById', travelers.map((x) => ({ value: x.id, label: x.name })), e.paidById)) +
          UI.field('Para quién', UI.chipsMulti('split', travelers.map((x) => ({ value: x.id, label: x.name })), e.splitWithIds), { hint: 'Marca a todos los que comparten el gasto.' }) : '') +
        UI.field('Notas', UI.textarea('notes', e.notes), { optional: true }), !!ex) +
      (ex ? '<div class="row row--end row--wrap">' + UI.btn('💝 Me lo han pagado', { size: 'sm', variant: 'ghost', data: { act: 'newRefund', exp: ex.id } }) + '</div>' : '') +
      '<p class="error" hidden></p></form>';
    const close = UI.sheet({
      title: ex ? 'Editar gasto' : 'Nuevo gasto', body: body,
      footer: '<div class="row">' + (ex ? UI.btn('Eliminar', { variant: 'danger', icon: 'trash', data: { del: '1' } }) : '') + UI.btn('Guardar', { type: 'submit', form: 'fExp', block: true }) + '</div>',
      onMount: function (root) {
        const form = root.querySelector('#fExp'), conv = form.querySelector('#conv'), sHint = form.querySelector('#suicaHint');
        // Pagado con Suica o en efectivo: cuánto te quedará (sin contar este gasto si ya estaba pagado así).
        const wInfo = { ic: walletInfo('ic'), cash: walletInfo('cash') };
        const wBase = (w) => wInfo[w].balance + (ex && ex.paymentMethod === w && (w !== 'cash' || ex.currency === 'JPY') ? toJpy(ex) || 0 : 0);
        const updateConv = function () {
          const f = UI.formData(form), v = U.parseAmount(f.amount);
          if (sHint) {
            const w = f.paymentMethod, x = wInfo[w];
            const counts = x && x.active && (w !== 'cash' || f.currency === 'JPY');
            const jpy = v ? toJpy({ amount: v, currency: f.currency }) : 0;
            // Sólo Suica y efectivo tienen saldo (con tarjeta o sin indicar no hay nada que calcular).
            const after = counts ? wBase(w) - (jpy || 0) : 0;
            sHint.textContent = counts ? x.name + ' después: ' + U.money(after, 'JPY') + eurP(after) : '';
          }
          // Lo que vale en tu moneda principal y, si no es en euros, también en euros.
          const parts = [];
          if (v && f.currency !== main) {
            const c = U.convert(v, f.currency, main, SV.rates());
            parts.push(c !== null ? '≈ ' + U.money(c, main) : 'Sin tipo de cambio ' + f.currency + '→' + main + ': se sumará cuando lo haya');
          }
          if (v && f.currency !== 'EUR' && main !== 'EUR' && C.eurOf(v, f.currency)) parts.push(C.eurOf(v, f.currency));
          conv.textContent = parts.join(' · ');
        };
        form.addEventListener('input', updateConv);
        form.addEventListener('change', updateConv);
        updateConv();
        const del = root.querySelector('[data-del]');
        if (del) del.addEventListener('click', () => { close(); removeExpenseUndo(ex); });
        form.addEventListener('submit', function (ev) {
          ev.preventDefault();
          const f = UI.formData(form), err = form.querySelector('.error'), amount = U.parseAmount(f.amount);
          const problem = !amount ? 'Introduce un importe' : !f.category ? 'Elige una categoría' : f.date && !U.isISODate(f.date) ? 'Fecha no válida' : '';
          if (problem) { err.textContent = problem; err.hidden = false; return; }
          const splitIds = travelers.length > 1 ? UI.list(f.split) : e.splitWithIds;
          const paid = travelers.length > 1 ? f.paidById : e.paidById;
          const data = { amount: amount, currency: f.currency, category: f.category, description: f.description || undefined, date: f.date || e.date, moment: D.MOMENT[f.moment] ? f.moment : undefined, cityId: f.cityId || undefined,
            placeName: f.placeName || undefined, paymentMethod: f.paymentMethod || undefined, paidById: paid, splitWithIds: splitIds.length ? splitIds : paid ? [paid] : [], notes: f.notes || undefined, taxFree: f.taxFree ? true : undefined, activityId: e.activityId, reservationId: e.reservationId, transportId: e.transportId, giftId: e.giftId };
          if (ex) S.update('expenses', ex.id, data); else S.create('expenses', data);
          UI.savedFx(U.money(amount, f.currency));
          UI.toast('Gasto de ' + U.money(amount, f.currency) + ' guardado');
          close();
        });
      }
    });
  };

  /* ── Cartera: Suica (o cualquier tarjeta IC) y efectivo en yenes ──
     saldo = entradas (saldo inicial, recargas, cajero) + ajustes − lo pagado con ella.
     Recargar la Suica con efectivo baja el efectivo. Las entradas no son gasto: el gasto es lo que pagas. */
  const WALLETS = {
    ic: {
      coll: 'suicaMoves', pay: 'ic', low: 1000, jpyOnly: false,
      name: () => S.get().settings.suicaName || 'Welcome Suica',
      inLabel: 'Recargar', firstLabel: 'Saldo inicial', inNote: 'Recarga', firstNote: 'Saldo inicial', quick: [1000, 2000, 3000, 5000],
      amountLabel: 'Importe cargado (¥)', inHint: 'La recarga no cuenta como gasto: cuenta lo que pagas con la tarjeta.',
      re: /recarga|carga suica|チャージ|charge/i, adjust: ['transport', 'Trayectos con Suica'],
      realHint: 'Lo ves al pasar por el torno, en las máquinas de billetes o en el tique de la konbini.',
      lessText: ' más de lo apuntado (p.ej. trenes y metro).'
    },
    cash: {
      coll: 'cashMoves', pay: 'cash', low: 3000, jpyOnly: true,
      name: () => 'Efectivo',
      inLabel: 'Sacar o cambiar', firstLabel: 'Efectivo inicial', inNote: 'Cajero', firstNote: 'Efectivo inicial', quick: [10000, 20000, 30000, 50000],
      amountLabel: 'Yenes que entran (¥)', inHint: 'Sacar dinero no es gasto: cuenta lo que pagas en efectivo. Si el cajero cobra comisión, apúntala como gasto aparte.',
      re: /cajero|\batm\b|retirada|sacar dinero/i, adjust: ['other', 'Gastos en efectivo sin apuntar'],
      realHint: 'Cuenta los billetes y monedas que llevas.',
      lessText: ' más de lo apuntado (gastos sin apuntar).'
    }
  };
  /** « (≈ 6,93 €)» para textos que cambian al escribir (los fijos los pone C.addEur). */
  function eurP(v) { const e = C.eurOf(v, 'JPY'); return e ? ' (' + e + ')' : ''; }
  /** Tu tipo real medio (yenes por euro) con los cambios y cajeros en los que apuntaste lo que te costó. */
  /** Una entrada de la cartera (saldo inicial, cajero, recarga): ni ajuste ni lo guardado para el próximo viaje. */
  const isIn = (m) => m.kind !== 'adjust' && m.kind !== 'keep';
  C.isWalletIn = isIn;
  function realRate() {
    const list = Object.values(S.get().cashMoves || {}).filter((m) => isIn(m) && m.eur > 0 && m.amount > 0);
    if (!list.length) return null;
    const y = list.reduce((a, m) => a + m.amount, 0), e = list.reduce((a, m) => a + m.eur, 0);
    return { rate: y / e, n: list.length };
  }
  C.realRate = realRate;
  /** « · la app usa 173 ¥ (BCE 174,35)», para comparar con tu tipo real. */
  function rateCompare() {
    const r = SV.rates();
    if (!r) return '';
    const used = U.convert(1, 'EUR', 'JPY', r), ex = r.exact ? U.convert(1, 'EUR', 'JPY', { base: r.base, perUnit: r.exact }) : null;
    return used ? ' · la app usa ' + Math.round(used) + ' ¥' + (ex ? ' (BCE ' + ex.toFixed(2).replace('.', ',') + ')' : '') : '';
  }
  C.rateCompare = rateCompare;
  function toJpy(e) { return e.currency === 'JPY' ? Number(e.amount) || 0 : U.convert(e.amount, e.currency, 'JPY', SV.rates()); }
  /** Tu id de viajero (el marcado «Yo») y si hay más de uno. */
  function meInfo() {
    const tr = Object.values(S.get().travelers), me = tr.find((p) => p.isMe) || tr[0];
    return { id: me && me.id, multi: tr.length > 1, me: me };
  }
  C.meInfo = meInfo;
  function walletInfo(w) {
    const s = S.get(), cfg = WALLETS[w], mi = meInfo();
    const moves = Object.values(s[cfg.coll] || {});
    // La cartera es la tuya: con varios viajeros sólo cuenta lo que pagaste tú (o sin «quién pagó»).
    // En efectivo sólo cuentan los pagos en yenes (lo pagado en euros en España no sale de tu cartera de yenes).
    const spent = Object.values(s.expenses).filter((e) => e.paymentMethod === cfg.pay && (!cfg.jpyOnly || e.currency === 'JPY') && (!mi.multi || !e.paidById || e.paidById === mi.id));
    const toSuica = w === 'cash' ? Object.values(s.suicaMoves || {}).filter((m) => isIn(m) && m.from === 'cash') : [];
    // Deudas saldadas en efectivo y en yenes con otro viajero: lo que te dan entra en tu efectivo; lo que das, sale.
    const setts = w === 'cash' && mi.multi ? Object.values(s.settlements || {}).filter((x) => x.method === 'cash' && (x.currency || 'JPY') === 'JPY' && (x.toId === mi.id || x.fromId === mi.id)) : [];
    let ins = 0, adjust = 0, used = 0, unconv = 0, out = 0, settIn = 0, settOut = 0, kept = 0;
    // «keep» (v1.35.0): lo que te llevas a casa para el próximo viaje. Sale de la cartera, pero no es un gasto.
    moves.forEach((m) => { if (m.kind === 'adjust') adjust += Number(m.amount) || 0; else if (m.kind === 'keep') kept += Number(m.amount) || 0; else ins += Number(m.amount) || 0; });
    spent.forEach((e) => { const v = toJpy(e); if (v === null) unconv++; else used += v; });
    toSuica.forEach((m) => { out += Number(m.amount) || 0; });
    setts.forEach((x) => { if (x.toId === mi.id) settIn += Number(x.amount) || 0; else settOut += Number(x.amount) || 0; });
    ins += settIn; out += settOut;
    // Recargas o retiradas apuntadas como gasto: se pueden pasar a la cartera para no contarlas dos veces.
    const asExpense = Object.values(s.expenses).filter((e) => e.paymentMethod !== cfg.pay && cfg.re.test(e.description || ''));
    const name = cfg.name();
    return { w: w, cfg: cfg, name: name, balance: Math.round(ins + adjust - used - out - kept), kept: kept, ins: ins, used: used, out: out, unconv: unconv,
      moves: moves, spent: spent, toSuica: toSuica, asExpense: asExpense, setts: setts, meId: mi.id,
      // El efectivo sólo cuenta cuando apuntas lo que llevas (todo el mundo paga algo en efectivo).
      active: moves.length > 0 || (w === 'ic' && spent.length > 0), welcome: w === 'ic' && /welcome/i.test(name) };
  }
  const suicaInfo = () => walletInfo('ic');
  C.walletInfo = walletInfo;
  C.suicaInfo = suicaInfo;

  /** Una tarjeta con aspecto de tarjeta: la Suica en verde con su chip y el efectivo como un billete. */
  function walletTile(x) {
    const neg = x.balance < 0, low = !neg && x.balance < x.cfg.low;
    return '<button type="button" class="wcard wcard--' + x.w + (neg ? ' is-neg' : low ? ' is-low' : '') + '" data-act="wallet" data-w="' + x.w + '" aria-label="' + esc(x.name + ': ' + U.money(x.balance, 'JPY')) + '">' +
      '<span class="wcard__top"><span class="wcard__name">' + esc(x.name) + '</span>' + (x.w === 'ic' ? '<span class="wcard__chip" aria-hidden="true"></span>' : '<span class="wcard__yen" aria-hidden="true">¥</span>') + '</span>' +
      '<span class="wcard__bal mono">' + U.money(x.balance, 'JPY') + '</span>' +
      '<span class="wcard__sub">' + (neg ? '⚠ Revisa el saldo' : low ? '⚠ Saldo bajo' : 'Ver movimientos') + '</span></button>';
  }
  function addTile(w) {
    const cfg = WALLETS[w];
    return '<button type="button" class="wcard wcard--add" data-act="walletIn" data-w="' + w + '">' + U.icon('plus', 20) +
      '<strong>' + (w === 'ic' ? 'Suica' : 'Efectivo') + '</strong><small>' + esc(cfg.firstLabel) + '</small></button>';
  }

  /** «Cartera» (Gastos y Modo viaje): Suica y efectivo lado a lado, avisos y accesos. */
  function walletCard(o) {
    o = o || {};
    const ic = walletInfo('ic'), cash = walletInfo('cash'), t = S.today();
    if (!ic.active && !cash.active) return UI.banner('neutral', 'wallet', '¿Pagas con Suica o en efectivo?', 'Apunta lo que llevas y verás cuánto te queda en cada uno.', { data: { act: 'walletIn', w: 'ic' } });
    const daysLeft = t.phase === 'during' ? t.totalDays - t.dayNumber : null;
    const notes = [];
    if (ic.active && ic.balance < 0) notes.push('<small class="accent">' + esc(ic.name) + ': has apuntado más pagos que cargas. Añade la recarga que falta o ajusta al saldo real.</small>');
    if (cash.active && cash.balance < 0) notes.push('<small class="accent">Efectivo: has apuntado más pagos que dinero. Añade lo que sacaste o ajusta al real.</small>');
    if (ic.welcome && daysLeft !== null && daysLeft <= 2 && ic.balance > 0) notes.push('<small class="warn">Te vas ' + (daysLeft === 0 ? 'hoy' : daysLeft === 1 ? 'mañana' : 'en 2 días') + ': el saldo de la Welcome Suica no se devuelve. Gástalo en konbinis o máquinas.</small>');
    return UI.section('Cartera', '<div class="stack-sm"><div class="wallets' + (o.big ? ' wallets--big' : '') + '">' + (ic.active ? walletTile(ic) : addTile('ic')) + (cash.active ? walletTile(cash) : addTile('cash')) + '</div>' + notes.join('') +
      '<div class="row row--wrap">' + (ic.active ? UI.btn('Gasto con Suica', { icon: 'card', size: 'sm', variant: 'secondary', data: { act: 'newExpense', pay: 'ic' } }) + UI.btn('Recargar', { icon: 'plus', size: 'sm', variant: 'ghost', data: { act: 'walletIn', w: 'ic' } }) : '') +
      (cash.active ? UI.btn('Cajero', { icon: 'cash', size: 'sm', variant: 'ghost', data: { act: 'walletIn', w: 'cash' } }) : '') + '</div></div>',
      SV.rates() ? UI.btn(S.get().settings.moneyView === 'eur' ? '€ → ¥' : '¥ → €', { size: 'sm', variant: 'ghost', data: { act: 'moneyToggle' } }) : '');
  }
  C.walletCard = walletCard;
  C.suicaCard = walletCard;

  /** Detalle de una cartera: saldo, accesos y todos los movimientos. */
  function walletSheet(w) {
    const x = walletInfo(w), cfg = x.cfg;
    const sign = (v) => (v >= 0 ? '+' : '−') + U.money(Math.abs(v), 'JPY');
    const rows = x.moves.map((m) => ({ date: m.date, ts: m.createdAt || 0, html: '<button type="button" class="suica__row" data-w-move="' + m.id + '"><span class="mono faint">' + U.fmtShort(m.date) + '</span><span class="grow">' + (m.kind === 'keep' ? '📦 ' : '') + esc(m.note || (m.kind === 'adjust' ? 'Ajuste al saldo real' : m.kind === 'keep' ? 'Guardado para el próximo viaje' : cfg.inNote)) + (m.from === 'cash' ? ' · 💴' : m.from === 'card' ? ' · 💳' : '') + (m.eur > 0 && m.amount > 0 ? '<small class="muted block">' + U.money(m.eur, 'EUR') + ' → 1 € = ' + (m.amount / m.eur).toFixed(1).replace('.', ',') + ' ¥</small>' : '') + '</span><strong class="mono ' + ((Number(m.amount) || 0) >= 0 && m.kind !== 'keep' ? 'success' : 'accent') + '">' + sign((m.kind === 'keep' ? -1 : 1) * (Number(m.amount) || 0)) + '</strong></button>' }))
      .concat((x.setts || []).map(function (st) {
        const s2 = S.get(), inn = st.toId === x.meId, other = s2.travelers[inn ? st.fromId : st.toId];
        return { date: st.date, ts: st.createdAt || 0, html: '<button type="button" class="suica__row" data-w-sett="' + st.id + '"><span class="mono faint">' + U.fmtShort(st.date) + '</span><span class="grow">↔️ ' + (inn ? 'Te pagó ' : 'Pagaste a ') + esc(other ? other.name : '?') + '<small class="muted block">Deuda saldada en efectivo</small></span><strong class="mono ' + (inn ? 'success' : 'accent') + '">' + sign(inn ? st.amount : -st.amount) + '</strong></button>' };
      }))
      .concat(x.toSuica.map((m) => ({ date: m.date, ts: m.createdAt || 0, html: '<button type="button" class="suica__row" data-w-ic="' + m.id + '"><span class="mono faint">' + U.fmtShort(m.date) + '</span><span class="grow">🚃 Recarga de la Suica</span><strong class="mono accent">' + sign(-(Number(m.amount) || 0)) + '</strong></button>' })))
      .concat(x.spent.map(function (e) {
        const v = toJpy(e), c = D.EXPENSE[e.category];
        return { date: e.date, ts: e.createdAt || 0, html: '<button type="button" class="suica__row" data-w-exp="' + e.id + '"><span class="mono faint">' + U.fmtShort(e.date) + '</span><span class="grow">' + (c ? c[1] + ' ' : '') + esc(e.description || (c ? c[0] : 'Gasto')) + '</span><strong class="mono">' + (v === null ? U.money(e.amount, e.currency) : '−' + U.money(v, 'JPY')) + '</strong></button>' };
      }))
      .sort((a, b) => b.date.localeCompare(a.date) || b.ts - a.ts);
    const body = '<div class="stack">' +
      '<div class="wallets wallets--one">' + walletTile(x).replace('data-act="wallet"', 'tabindex="-1"') + '</div>' +
      '<div class="row row--wrap">' + UI.btn(x.moves.length ? cfg.inLabel : cfg.firstLabel, { icon: 'plus', size: 'sm', data: { 'w-go': 'in' } }) + UI.btn('Ajustar al saldo real', { icon: 'refresh', size: 'sm', variant: 'secondary', data: { 'w-go': 'adjust' } }) +
        (w === 'ic' ? UI.btn('Gasto con Suica', { icon: 'card', size: 'sm', variant: 'ghost', data: { 'w-go': 'expense' } }) : '') + '</div>' +
      (x.asExpense.length ? UI.banner('warn', 'swap', (x.asExpense.length === 1 ? 'Tienes 1 ' : 'Tienes ' + x.asExpense.length + ' ') + (w === 'ic' ? (x.asExpense.length === 1 ? 'recarga apuntada' : 'recargas apuntadas') : (x.asExpense.length === 1 ? 'retirada de cajero apuntada' : 'retiradas de cajero apuntadas')) + ' como gasto',
        'Pásalas a la cartera: así suben el saldo y no cuentan dos veces.', { action: UI.btn('Pasar', { size: 'sm', variant: 'secondary', data: { 'w-go': 'convert' } }) }) : '') +
      (rows.length ? '<div class="suica__list">' + rows.map((r) => r.html).join('') + '</div>' : '<p class="muted small">Aún no hay movimientos. Empieza por «' + esc(cfg.firstLabel) + '»: lo que llevas ahora.</p>') +
      (w === 'ic' ? '<form id="fSuicaName" class="row"><input class="input" name="name" value="' + esc(x.name) + '" aria-label="Nombre de la tarjeta">' + UI.btn('Renombrar', { type: 'submit', size: 'sm', variant: 'ghost' }) + '</form>' +
        '<small class="faint">Para que un gasto baje el saldo, marca «Pagado con: Suica/IC». Los trayectos en tren no hace falta apuntarlos uno a uno: cuando veas el saldo en el torno, en una máquina o en el tique de la konbini, usa «Ajustar al saldo real».</small>'
        : '<small class="faint">Bajan el efectivo los gastos en yenes con «Pagado con: Efectivo» y las recargas de la Suica pagadas en efectivo. Si pierdes la cuenta, cuenta lo que llevas y usa «Ajustar al saldo real».</small>') + '</div>';
    const close = UI.sheet({
      title: x.name, body: body,
      onMount: function (root) {
        root.addEventListener('click', function (ev) {
          const go = ev.target.closest('[data-w-go]'), mv = ev.target.closest('[data-w-move]'), exp = ev.target.closest('[data-w-exp]'), icm = ev.target.closest('[data-w-ic]'), sett = ev.target.closest('[data-w-sett]');
          if (!go && !mv && !exp && !icm && !sett) return;
          close();
          if (sett) return F.settlement(sett.dataset.wSett);
          if (go) ({ in: () => F.walletMove(w), adjust: () => walletAdjust(w), convert: () => walletConvert(w), expense: () => F.expense(null, { paymentMethod: 'ic', currency: 'JPY' }) })[go.dataset.wGo]();
          else if (mv) F.walletMove(w, mv.dataset.wMove);
          else if (icm) F.walletMove('ic', icm.dataset.wIc);
          else F.expense(exp.dataset.wExp);
        });
        const fn = root.querySelector('#fSuicaName');
        if (fn) fn.addEventListener('submit', function (ev) {
          ev.preventDefault();
          const v = UI.formData(ev.target).name;
          if (v) { S.setSettings({ suicaName: v }); UI.toast('Tarjeta renombrada'); close(); }
        });
      }
    });
  }

  /** Entrada (saldo inicial, recarga, cajero) o ajuste, nuevo o editado. */
  F.walletMove = function (w, id) {
    const cfg = WALLETS[w], s = S.get(), m = id ? (s[cfg.coll] || {})[id] : null, t = S.today(), first = !Object.keys(s[cfg.coll] || {}).length;
    if (m && m.kind === 'keep') return F.keepMoney(w, id);
    const isAdj = m && m.kind === 'adjust';
    const body = '<form id="fWallet" class="stack" novalidate>' +
      '<label class="field"><span class="field__label">' + (isAdj ? 'Ajuste (¥, en negativo si bajó)' : cfg.amountLabel) + '</span><input class="input input--lg" name="amount" inputmode="' + (isAdj ? 'text' : 'numeric') + '" placeholder="0" value="' + esc(m ? String(m.amount) : '') + '"' + (m ? '' : ' autofocus') + ' autocomplete="off"></label>' +
      (m ? '' : '<div class="chips">' + cfg.quick.map((v) => '<button type="button" class="chip chip--btn" data-amount="' + v + '"><span>' + U.money(v, 'JPY') + '</span></button>').join('') + '</div>') +
      // Recargar la Suica con efectivo (lo habitual en máquinas y konbinis) baja el efectivo.
      (w === 'ic' && !isAdj ? UI.field('Pagada con', UI.chips('from', [{ value: 'cash', label: '💴 Efectivo' }, { value: 'card', label: '💳 Tarjeta' }], m ? m.from : 'cash', { allowNone: !!m, noneLabel: '—' }), { hint: 'Si la pagas en efectivo, se descuenta de tu efectivo.' }) : '') +
      // Efectivo: lo que te costó en euros (casa de cambio o cargo del banco por el cajero) → tu tipo real.
      (w === 'cash' && !isAdj ? UI.field('Te costó (€)', UI.input('eur', m && m.eur ? String(m.eur).replace('.', ',') : '', { inputmode: 'decimal', placeholder: 'p.ej. 120' }), { optional: true, hint: ' ', hintId: 'realRate' }) : '') +
      UI.field('Fecha', UI.input('date', m ? m.date : t.now.date, { type: 'date' })) +
      UI.field('Nota', UI.input('note', m ? m.note || '' : first ? cfg.firstNote : '', { placeholder: w === 'ic' ? 'p.ej. Máquina de la estación' : 'p.ej. Cajero 7-Eleven' }), { optional: true }) +
      (isAdj ? '' : '<small class="faint">' + esc(cfg.inHint) + '</small>') +
      '<p class="error" hidden></p></form>';
    const close = UI.sheet({
      title: m ? (isAdj ? 'Editar ajuste' : 'Editar · ' + cfg.name()) : (first ? cfg.firstLabel : cfg.inLabel) + ' · ' + cfg.name(),
      body: body,
      footer: '<div class="row">' + (m ? UI.btn('Eliminar', { variant: 'danger', icon: 'trash', data: { del: '1' } }) : '') + UI.btn('Guardar', { type: 'submit', form: 'fWallet', block: true }) + '</div>',
      onMount: function (root) {
        const form = root.querySelector('#fWallet');
        const rr = root.querySelector('#realRate');
        const showRate = function () {
          if (!rr) return;
          const y = U.parseAmount(form.amount.value), e = U.parseAmount(form.eur ? form.eur.value : '');
          rr.textContent = y && e ? 'Te lo cobran a 1 € = ' + rateTxt(y / e) + ' ¥' + rateCompare() + '. La diferencia son comisiones: la app sigue usando su cambio.' : 'Lo que te cobra el banco por el cajero (o das en la casa de cambio): así se ve lo que salió del banco y las comisiones.';
        };
        root.querySelectorAll('[data-amount]').forEach((b) => b.addEventListener('click', () => { form.amount.value = b.dataset.amount; showRate(); }));
        form.addEventListener('input', showRate);
        showRate();
        const del = root.querySelector('[data-del]');
        if (del) del.addEventListener('click', async () => { close(); C.delUndo(cfg.coll, m.id, (isAdj ? 'Ajuste eliminado' : 'Movimiento eliminado') + ' · ' + U.money(m.amount, 'JPY')); });
        form.addEventListener('submit', function (ev) {
          ev.preventDefault();
          const f = UI.formData(form), err = form.querySelector('.error');
          const raw = String(f.amount || '').replace(/[−–]/g, '-'), neg = /^\s*-/.test(raw), v = U.parseAmount(raw.replace('-', ''));
          const amount = v ? Math.round(v) * (isAdj && neg ? -1 : 1) : 0;
          const problem = !amount ? 'Introduce un importe' : !U.isISODate(f.date) ? 'Fecha no válida' : '';
          if (problem) { err.textContent = problem; err.hidden = false; return; }
          const eur = w === 'cash' && !isAdj ? U.parseAmount(f.eur) : null;
          const data = { kind: isAdj ? 'adjust' : 'topup', amount: amount, date: f.date, note: f.note || undefined, from: w === 'ic' && !isAdj ? f.from || undefined : undefined, eur: eur || undefined };
          if (m) S.update(cfg.coll, m.id, data); else S.create(cfg.coll, data);
          close();
          let msg = (isAdj ? 'Ajuste guardado' : U.money(amount, 'JPY') + ' guardados') + ' · ' + cfg.name() + ' ' + U.money(walletInfo(w).balance, 'JPY');
          if (data.from === 'cash' && walletInfo('cash').active) msg += ' · efectivo ' + U.money(walletInfo('cash').balance, 'JPY');
          UI.toast(msg);
        });
      }
    });
  };

  /** Pones el saldo real; la diferencia se apunta como gasto (trayectos / gastos sin apuntar) o como ajuste. */
  function walletAdjust(w) {
    const x = walletInfo(w), cfg = x.cfg, t = S.today();
    const body = '<form id="fWalletAdj" class="stack" novalidate>' +
      '<p class="muted small">Según la app tienes <strong class="mono">' + U.money(x.balance, 'JPY') + '</strong>.</p>' +
      '<label class="field"><span class="field__label">' + (w === 'ic' ? 'Saldo real (¥)' : 'Efectivo real (¥)') + '</span><input class="input input--lg" name="real" inputmode="numeric" placeholder="0" autofocus autocomplete="off">' +
      '<span class="field__hint">' + esc(cfg.realHint) + '</span></label>' +
      '<p class="small" id="adjDiff"></p>' +
      '<label class="row small" id="adjAsExp" hidden><input type="checkbox" name="asExpense" checked> <span>Apuntar la diferencia como gasto («' + esc(cfg.adjust[1]) + '»)</span></label>' +
      '<p class="error" hidden></p></form>';
    const close = UI.sheet({
      title: 'Ajustar · ' + x.name, body: body,
      footer: UI.btn('Guardar', { type: 'submit', form: 'fWalletAdj', block: true }),
      onMount: function (root) {
        const form = root.querySelector('#fWalletAdj'), out = root.querySelector('#adjDiff'), chk = root.querySelector('#adjAsExp');
        const diffOf = () => { const raw = form.real.value.trim(); if (raw === '') return null; const v = U.parseAmount(raw); return v === null ? null : Math.round(v) - x.balance; };
        form.addEventListener('input', function () {
          const d = diffOf();
          out.textContent = d === null ? '' : d === 0 ? 'Cuadra: no hay que ajustar nada.' : d < 0 ? 'Has gastado ' + U.money(-d, 'JPY') + eurP(-d) + cfg.lessText : 'Tienes ' + U.money(d, 'JPY') + ' (' + C.eurOf(d, 'JPY') + ') más de lo apuntado (¿una entrada sin apuntar?).';
          chk.hidden = !(d < 0);
        });
        form.addEventListener('submit', function (ev) {
          ev.preventDefault();
          const d = diffOf(), err = form.querySelector('.error');
          if (d === null) { err.textContent = 'Introduce el saldo real'; err.hidden = false; return; }
          if (d === 0) { close(); UI.toast('Cuadra: ' + U.money(x.balance, 'JPY')); return; }
          if (d < 0 && form.asExpense.checked) {
            const s = S.get(), me = Object.values(s.travelers).find((p) => p.isMe) || Object.values(s.travelers)[0];
            S.create('expenses', { amount: -d, currency: 'JPY', category: cfg.adjust[0], paymentMethod: cfg.pay, description: cfg.adjust[1], date: t.now.date, moment: C.momentAt(t.now.minutes),
              cityId: t.phase === 'during' && t.city ? t.city.id : undefined, paidById: me && me.id, splitWithIds: me ? [me.id] : [] });
          } else S.create(cfg.coll, { kind: 'adjust', amount: d, date: t.now.date, note: 'Ajuste al saldo real' });
          close();
          UI.toast(x.name + ' ajustado: ' + U.money(walletInfo(w).balance, 'JPY'));
        });
      }
    });
  }

  /** Recargas / retiradas apuntadas como gasto → entradas de la cartera (dejan de contar como gasto). */
  async function walletConvert(w) {
    const x = walletInfo(w), list = x.asExpense;
    if (!list.length) return;
    const msg = list.map((e) => U.fmtShort(e.date) + ' · ' + (e.description || '') + ' · ' + U.money(e.amount, e.currency)).join('\n');
    if (!(await UI.confirm('¿Pasar a ' + x.name + '?', msg + '\n\nDejarán de contar como gasto y sumarán al saldo' + (list.some((e) => e.currency !== 'JPY') ? ' (lo que no esté en yenes se convierte al tipo de cambio de la app)' : '') + '.', { ok: 'Pasar', danger: false }))) return;
    let n = 0;
    list.forEach(function (e) {
      const v = toJpy(e);
      if (v === null) return;
      S.create(x.cfg.coll, { kind: 'topup', amount: Math.round(v), date: e.date, note: e.description || x.cfg.inNote, from: w === 'ic' && e.paymentMethod === 'cash' ? 'cash' : w === 'ic' && e.paymentMethod === 'card' ? 'card' : undefined });
      S.remove('expenses', e.id);
      n++;
    });
    UI.toast(n + (n === 1 ? ' movimiento pasado' : ' movimientos pasados') + ' · ' + x.name + ' ' + U.money(walletInfo(w).balance, 'JPY'));
  }

  /* ── Cuadre (como en contabilidad): 572 Bancos → 570 Caja → gastos ──
     · 572 Bancos (€): lo que salió de tu cuenta: pagos con tarjeta o móvil, efectivo sacado o cambiado,
       recargas de la Suica con tarjeta y transferencias entre viajeros.
     · 570 Caja (¥): el efectivo que entra (cajeros, te pagan) y sale (gastos en efectivo, recargas, pagas a otros).
     · Arqueo: cuentas lo que llevas; si no coincide con lo que dice la app, hay gastos (o entradas) sin apuntar.
     · Banco: escribes lo que dice tu banco y se compara con lo apuntado (la diferencia: cambio, comisiones o algo sin apuntar).
     Con varios viajeros sólo cuenta lo tuyo (lo que pagaste tú), igual que la Cartera. */
  function cuadreData() {
    const s = S.get(), mi = meInfo(), rates = SV.rates(), main = s.trip.mainCurrency;
    const mine = (e) => !mi.multi || !e.paidById || e.paidById === mi.id;
    const appRate = rates ? U.convert(1, 'EUR', 'JPY', rates) : null; // yenes por euro
    // Un solo tipo de cambio para todo: el de la app (BCE con el redondeo elegido en Ajustes, o el manual).
    // Lo que te cobró de verdad el cajero sólo cuenta como «lo que salió del banco»; la diferencia son comisiones y cambio.
    const rr = realRate(), cashRate = appRate;
    const toEur = (amount, cur) => ((cur || 'JPY') === 'EUR' ? Number(amount) || 0 : U.convert(Number(amount) || 0, cur || 'JPY', 'EUR', rates));
    const sum = (list, f) => list.reduce((a, x) => { const v = f(x); return v === null || v === undefined || isNaN(v) ? a : a + v; }, 0);
    const eurOf = (e) => toEur(e.amount, e.currency);
    const exps = Object.values(s.expenses).filter(mine);
    const card = exps.filter((e) => e.paymentMethod === 'card' || e.paymentMethod === 'mobile');
    const cash = exps.filter((e) => e.paymentMethod === 'cash' && e.currency === 'JPY');
    const ic = exps.filter((e) => e.paymentMethod === 'ic');
    const other = exps.filter((e) => e.paymentMethod === 'other' || (e.paymentMethod === 'cash' && e.currency !== 'JPY'));
    const none = exps.filter((e) => !D.PAYMENT[e.paymentMethod]);
    // 570 Caja (efectivo en yenes) y Suica: los mismos números que la Cartera.
    const cx = walletInfo('cash'), icx = walletInfo('ic');
    const buys = cx.moves.filter((m) => isIn(m) && (Number(m.amount) || 0) > 0);
    const withEur = buys.filter((m) => m.eur > 0), noEur = buys.filter((m) => !(m.eur > 0));
    const adj = (list) => ({ pos: sum(list.filter((m) => m.kind === 'adjust' && m.amount > 0), (m) => m.amount), neg: sum(list.filter((m) => m.kind === 'adjust' && m.amount < 0), (m) => -m.amount) });
    const icTop = icx.moves.filter(isIn);
    const caja = {
      active: cx.active, buysYen: sum(buys, (m) => m.amount), nBuys: buys.length,
      settIn: sum(cx.setts.filter((x) => x.toId === cx.meId), (x) => Number(x.amount) || 0), settOut: sum(cx.setts.filter((x) => x.fromId === cx.meId), (x) => Number(x.amount) || 0),
      adj: adj(cx.moves), spent: cx.used, nSpent: cash.length, toSuica: sum(cx.toSuica, (m) => Number(m.amount) || 0), kept: cx.kept, balance: cx.balance
    };
    const suica = {
      active: icx.active, name: icx.name, fromCash: sum(icTop.filter((m) => m.from === 'cash'), (m) => m.amount), fromCard: sum(icTop.filter((m) => m.from === 'card'), (m) => m.amount),
      fromOther: sum(icTop.filter((m) => m.from !== 'cash' && m.from !== 'card'), (m) => m.amount), adj: adj(icx.moves), spent: icx.used, nSpent: ic.length, kept: icx.kept, balance: icx.balance
    };
    // 572 Bancos (€)
    const trs = mi.multi ? Object.values(s.settlements || {}).filter((x) => x.method === 'transfer' && (x.fromId === mi.id || x.toId === mi.id)) : [];
    const bank = {
      card: sum(card, eurOf), nCard: card.length,
      buys: sum(withEur, (m) => m.eur) + (cashRate ? sum(noEur, (m) => m.amount / cashRate) : 0), nNoEur: noEur.length,
      icCard: appRate ? suica.fromCard / appRate : 0,
      trOut: sum(trs.filter((x) => x.fromId === mi.id), (x) => toEur(x.amount, x.currency || main)),
      trIn: sum(trs.filter((x) => x.toId === mi.id), (x) => toEur(x.amount, x.currency || main))
    };
    bank.total = bank.card + bank.buys + bank.icCard + bank.trOut - bank.trIn;
    // Margen para «cuadra salvo el cambio»: un 2 % de lo que no se pagó en euros (lo pagado en € es exacto), mínimo 1 €.
    bank.tol = Math.max(1, 0.02 * Math.max(0, bank.total - sum(card.filter((e) => e.currency === 'EUR'), (e) => Number(e.amount) || 0)));
    // Gasto total en € por forma de pago, todo al cambio de la app.
    const spend = {
      card: bank.card, cash: cashRate ? caja.spent / cashRate : null, ic: appRate ? suica.spent / appRate : null,
      other: sum(other, eurOf), nOther: other.length, none: sum(none, eurOf), nNone: none.length,
      unconv: exps.filter((e) => eurOf(e) === null).length
    };
    spend.total = spend.card + (spend.cash || 0) + (spend.ic || 0) + spend.other + spend.none;
    // Lo que te costó el efectivo frente al cambio oficial (comisiones del cajero y peor cambio).
    const fx = withEur.length && appRate ? sum(withEur, (m) => m.eur) - sum(withEur, (m) => m.amount) / appRate : null;

    // Día a día: lo que salió del banco, lo que entró y salió de la caja (y cómo queda al acabar el día) y lo gastado.
    // Sirve para encontrar el día del descuadre (p.ej. el día en que la caja se queda en negativo).
    const days = {};
    const day = (date) => days[date] || (days[date] = { date: date, bank: 0, cashIn: 0, cashOut: 0, spent: 0, n: 0, adj: 0, kept: 0 });
    const add = (date, k, v) => { if (date && v !== null && v !== undefined && !isNaN(v)) day(date)[k] += v; };
    exps.forEach(function (e) {
      if (!e.date) return;
      const dd = day(e.date); dd.n++;
      if (e.paymentMethod === 'cash' && e.currency === 'JPY') { const y = toJpy(e) || 0; add(e.date, 'cashOut', y); add(e.date, 'spent', cashRate ? y / cashRate : null); }
      else if (e.paymentMethod === 'ic') { const y = toJpy(e); add(e.date, 'spent', y !== null && appRate ? y / appRate : null); }
      else { const v = eurOf(e); add(e.date, 'spent', v); if (e.paymentMethod === 'card' || e.paymentMethod === 'mobile') add(e.date, 'bank', v); }
    });
    cx.moves.forEach(function (m) {
      const v = Number(m.amount) || 0;
      if (m.kind === 'adjust') { add(m.date, v > 0 ? 'cashIn' : 'cashOut', Math.abs(v)); add(m.date, 'adj', v); return; }
      if (m.kind === 'keep') { add(m.date, 'cashOut', v); add(m.date, 'kept', v); return; }
      add(m.date, 'cashIn', v);
      if (v > 0) add(m.date, 'bank', m.eur > 0 ? m.eur : cashRate ? v / cashRate : null);
    });
    cx.toSuica.forEach((m) => add(m.date, 'cashOut', Number(m.amount) || 0));
    icTop.filter((m) => m.from === 'card').forEach((m) => add(m.date, 'bank', appRate ? (Number(m.amount) || 0) / appRate : null));
    cx.setts.forEach((x) => add(x.date, x.toId === cx.meId ? 'cashIn' : 'cashOut', Number(x.amount) || 0));
    trs.forEach((x) => add(x.date, 'bank', (x.fromId === mi.id ? 1 : -1) * (toEur(x.amount, x.currency || main) || 0)));
    let run = 0, firstNeg = null;
    const dayList = Object.keys(days).sort().map(function (k) {
      const x = days[k];
      run += x.cashIn - x.cashOut;
      x.cashEnd = Math.round(run);
      if (cx.active && x.cashEnd < 0 && !firstNeg) { firstNeg = k; x.firstNeg = true; }
      return x;
    });
    return { me: mi, appRate: appRate, cashRate: cashRate, real: rr, caja: caja, suica: suica, bank: bank, spend: spend, fx: fx, none: none, rates: !!rates, days: dayList, firstNeg: firstNeg };
  }
  C.cuadreData = cuadreData;

  const yen = (v) => U.money(Math.round(v), 'JPY');
  const euro = (v) => U.money(Math.round(v * 100) / 100, 'EUR');
  /** «173» o «172,4»: yenes por euro sin decimales de más. */
  const rateTxt = (r) => (Math.abs(r - Math.round(r)) < 0.05 ? String(Math.round(r)) : r.toFixed(1).replace('.', ','));
  const fmtWhen = (ts) => { const d = new Date(ts); return d.getDate() + '/' + (d.getMonth() + 1) + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
  /** Resultado del arqueo mientras escribes cuánto efectivo llevas. */
  function countOut(raw, inId) {
    const din = inId && inId !== 'cqIn' ? { in: inId } : {};
    raw = String(raw || '').trim();
    const v = raw === '' ? null : U.parseAmount(raw);
    if (v === null) return '';
    const d = cuadreData(), bal = d.caja.balance, diff = Math.round(v) - bal, R = d.cashRate;
    const e = (x) => (R ? ' (≈ ' + euro(Math.abs(x) / R) + ')' : '');
    const msg = diff === 0 ? '<p class="cq__res cq__res--ok">✅ Cuadra: llevas lo mismo que dice la app.</p>'
      : diff < 0 ? '<p class="cq__res cq__res--bad">⚠️ Faltan <b class="mono">' + yen(-diff) + '</b>' + e(diff) + ': has gastado en efectivo más de lo apuntado.</p>'
        : '<p class="cq__res cq__res--bad">⚠️ Sobran <b class="mono">' + yen(diff) + '</b>' + e(diff) + ': hay dinero que entró y no está apuntado (un cajero, un cambio o te pagaron).</p>';
    return msg + '<div class="row row--wrap">' + (diff !== 0 ? UI.btn(diff < 0 ? 'Apuntar ' + yen(-diff) + ' como gasto sin justificar' : 'Apuntar ' + yen(diff) + ' como entrada', { size: 'sm', data: Object.assign({ act: 'cuadreFixCount' }, din) }) : '') +
      UI.btn('Guardar arqueo', { size: 'sm', variant: diff !== 0 ? 'ghost' : 'secondary', data: Object.assign({ act: 'cuadreSaveCount' }, din) }) + '</div>';
  }
  /** Comparación con lo que dice el banco mientras escribes. */
  function bankOut(raw, inId) {
    const din = inId && inId !== 'cbIn' ? { in: inId } : {};
    raw = String(raw || '').trim();
    const v = raw === '' ? null : U.parseAmount(raw);
    if (v === null) return '';
    const d = cuadreData(), diff = Math.round((v - d.bank.total) * 100) / 100, tol = d.bank.tol;
    const msg = Math.abs(diff) < 0.5 ? '<p class="cq__res cq__res--ok">✅ Cuadra con tu banco.</p>'
      : Math.abs(diff) <= tol ? '<p class="cq__res cq__res--ok">✅ Cuadra salvo <b class="mono">' + euro(Math.abs(diff)) + '</b>: es el cambio que aplica el banco' + (diff > 0 ? ' y sus comisiones' : '') + '.</p>'
        : diff > 0 ? '<p class="cq__res cq__res--bad">⚠️ Tu banco dice <b class="mono">' + euro(diff) + '</b> más: falta apuntar algún pago con tarjeta, un cajero o comisiones.</p>'
          : '<p class="cq__res cq__res--bad">⚠️ Tu banco dice <b class="mono">' + euro(-diff) + '</b> menos: puede haber cargos pendientes, o algo apuntado con tarjeta que fue en efectivo.</p>';
    return msg + '<div class="row row--wrap">' + (diff >= 0.5 ? UI.btn('Apuntar ' + euro(diff) + ' como comisiones', { size: 'sm', variant: Math.abs(diff) <= tol ? 'secondary' : 'primary', data: Object.assign({ act: 'cuadreBankFee' }, din) }) : '') +
      UI.btn('Guardar', { size: 'sm', variant: 'ghost', data: Object.assign({ act: 'cuadreSaveBank' }, din) }) + '</div>';
  }
  JT.changes.cuadreCount = (el) => { const o = document.getElementById(el.dataset.out || 'cqOut'); if (o) o.innerHTML = countOut(el.value, el.id); };
  JT.changes.cuadreBank = (el) => { const o = document.getElementById(el.dataset.out || 'cbOut'); if (o) o.innerHTML = bankOut(el.value, el.id); };

  /** Partes de lo salido del banco, cada una con su color:
      [emoji y nombre, €, color, detalle, qué abre al tocarla (data-*)]. */
  function bankParts(d) {
    const b = d.bank, c = d.caja, R = d.cashRate, parts = [], mine = d.me.multi ? ';mine=1' : '';
    const moves = (k) => ({ act: 'cuadreGo', to: 'cqMoves', mv: k });
    if (b.card) parts.push(['💳 Pagos con tarjeta y móvil', b.card, 'var(--t-blue)', n2(b.nCard, 'gasto', 'gastos'), { act: 'expFilterSet', f: 'paymentMethod=card+mobile' + mine }]);
    if (c.nBuys) {
      if (R) {
        parts.push(['🏧 Efectivo sacado en cajeros', c.buysYen / R, 'var(--t-amber)', n2(c.nBuys, 'retirada', 'retiradas') + ' · ' + yen(c.buysYen) + ' a 1 € = ' + rateTxt(R) + ' ¥', moves('atm')]);
        if (d.fx !== null && d.fx >= 0.005) parts.push(['🧾 Comisiones de los cajeros', d.fx, 'var(--t-red)', 'lo que te cobraron de más sobre el cambio de la app', moves('atm')]);
        else if (d.fx !== null && d.fx <= -0.005) parts.push(['🧾 Cambio a tu favor', d.fx, 'var(--t-red)', 'te cobraron menos que el cambio de la app', moves('atm')]);
      } else parts.push(['🏧 Efectivo sacado en cajeros', b.buys, 'var(--t-amber)', yen(c.buysYen), moves('atm')]);
    }
    if (b.icCard) parts.push(['🚃 Recargas de la Suica con tarjeta', b.icCard, 'var(--t-green)', yen(d.suica.fromCard), moves('ic')]);
    if (b.trOut) parts.push(['↔️ Transferencias que hiciste', b.trOut, 'var(--t-violet)', 'a otros viajeros', moves('sett')]);
    if (b.trIn) parts.push(['↔️ Transferencias que te hicieron', -b.trIn, 'var(--t-violet)', 'vuelven a tu cuenta: restan', moves('sett')]);
    return parts;
  }
  const dataAttrs = (o) => Object.keys(o).map((k) => ' data-' + k + '="' + esc(o[k]) + '"').join('');
  /** Barra apilada (sólo lo positivo) y filas «● nombre ...... importe» con su %. Con p[4], la fila se puede tocar. */
  function partsBlock(parts, total) {
    const pos = parts.filter((p) => p[1] > 0), sumPos = pos.reduce((a, p) => a + p[1], 0);
    return (sumPos > 0 ? '<div class="sbar" aria-hidden="true">' + pos.map((p) => '<i style="width:' + ((p[1] / sumPos) * 100).toFixed(2) + '%;background:' + p[2] + '"></i>').join('') + '</div>' : '') +
      '<div class="slist">' + parts.map(function (p) {
        const tag = p[4] ? 'button' : 'div', attrs = p[4] ? ' type="button"' + dataAttrs(p[4]) : '';
        return '<' + tag + attrs + ' class="slist__row' + (p[4] ? ' slist__row--tap' : '') + '"><i class="slist__dot" style="background:' + p[2] + '"></i><span class="grow">' + p[0] + (p[3] ? '<small class="muted block">' + p[3] + '</small>' : '') + '</span>' +
          '<span class="slist__v"><b class="mono">' + (p[1] < 0 ? '−' : '') + euro(Math.abs(p[1])) + '</b>' + (total > 0 && p[1] > 0 ? '<small class="muted">' + C.pctText(p[1], total) + '</small>' : '') + '</span>' +
          (p[4] ? '<span class="slist__go" aria-hidden="true">›</span>' : '') + '</' + tag + '>';
      }).join('') + '</div>';
  }
  /** Lo tuyo gastado, por categoría (en €), para tocar y ver los gastos. */
  function spendByCategory(d) {
    const s = S.get(), rates = SV.rates(), mi = d.me, g = {};
    Object.values(s.expenses).filter((e) => !mi.multi || !e.paidById || e.paidById === mi.id).forEach(function (e) {
      const v = e.currency === 'EUR' ? Number(e.amount) || 0 : U.convert(Number(e.amount) || 0, e.currency, 'EUR', rates);
      if (v === null) return;
      const k = D.EXPENSE[e.category] ? e.category : 'other';
      g[k] = g[k] || { v: 0, n: 0 };
      g[k].v += v; g[k].n++;
    });
    return Object.keys(g).map((k) => ({ k: k, v: g[k].v, n: g[k].n })).filter((x) => x.v > 0.004).sort((a, b) => b.v - a.v);
  }
  /** Lo primero del Cuadre: el total salido del banco en grande, qué lo forma (cada parte se puede tocar) y lo gastado. */
  function cuadreHero(d) {
    const b = d.bank, c = d.caja, su = d.suica, R = d.cashRate, sp = d.spend, multi = d.me.multi, parts = bankParts(d);
    const tile = (lbl, v, sub, cls, data) => '<button type="button" class="chero__tile' + (cls ? ' ' + cls : '') + '"' + dataAttrs(data) + '><small>' + lbl + '</small><b class="mono">' + v + '</b>' + (sub ? '<span>' + sub + '</span>' : '') + '</button>';
    const eq = parts.length > 1 ? '<div class="chero__eq mono">' + parts.map((p, i) => (i ? (p[1] < 0 ? ' − ' : ' + ') : '') + euro(Math.abs(p[1]))).join('') + ' = <b>' + euro(b.total) + '</b></div>' : '';
    const cats = spendByCategory(d), catTot = cats.reduce((a, x) => a + x.v, 0), mine = multi ? ';mine=1' : '';
    const catBlock = cats.length ? '<details class="chero__cats"' + (cats.length <= 3 ? ' open' : '') + '><summary>🧾 ¿En qué se ha ido? <small class="muted">lo gastado por categoría · toca una para ver sus gastos</small></summary>' +
      partsBlock(cats.map((x) => [(D.EXPENSE[x.k][1] || '•') + ' ' + esc(D.EXPENSE[x.k][0]), x.v, C.catColor ? C.catColor(x.k) : 'var(--t-slate)', n2(x.n, 'gasto', 'gastos'), { act: 'expFilterSet', f: 'category=' + x.k + mine }]), catTot) + '</details>' : '';
    return '<div class="card chero" data-noeur><div class="chero__head"><small class="chero__lbl">🏦 Total salido de tu banco</small><b class="chero__big mono">' + euro(b.total) + '</b>' +
      '<small class="chero__what">Todo lo que ha salido de <b>tu cuenta</b> por el viaje' + (multi ? ' (sólo lo tuyo, no lo de los demás)' : '') + ', en euros. Es la suma de estas partes:</small></div>' +
      (parts.length ? partsBlock(parts, b.total) + eq : '<p class="muted small">Aún no ha salido nada: apunta pagos con tarjeta o lo que sacas en el cajero.</p>') +
      '<small class="chero__not">✋ No suma los gastos en efectivo ni con la Suica: ese dinero ya salió del banco al sacarlo del cajero o al recargar.</small>' +
      '<div class="chero__tiles">' + tile('🧾 Gastado', euro(sp.total), multi ? 'pagado por ti' : 'todo en €', '', { act: 'expFilterSet', f: multi ? 'mine=1' : '' }) +
      (c.active ? tile('💴 En caja', yen(c.balance), R ? '≈ ' + euro(c.balance / R) : '', c.balance < 0 ? 'is-neg' : '', { act: 'cuadreGo', to: 'cqCash' }) : '') +
      (c.kept || su.kept ? tile('📦 Guardado', yen((c.kept || 0) + (su.kept || 0)), R ? '≈ ' + euro(((c.kept || 0) + (su.kept || 0)) / R) + ' · próximo viaje' : 'próximo viaje', '', { act: 'cuadreGo', to: 'cqMoves', mv: 'keep' }) : '') +
      (su.active ? tile('🚃 Suica', yen(su.balance), R ? '≈ ' + euro(su.balance / (d.appRate || R)) : '', su.balance < 0 ? 'is-neg' : '', { act: 'cuadreGo', to: 'cqIc' }) : '') + '</div>' + catBlock + '</div>';
  }
  /** Bajar a una parte del Cuadre (y, en el registro, con ese tipo de movimiento elegido). */
  A.cuadreGo = function (el) {
    if (el.dataset.mv) JT.uiState.cuadreMoves = el.dataset.mv;
    JT.app.render();
    setTimeout(function () { const x = document.getElementById(el.dataset.to); if (x) window.scrollTo(0, Math.max(0, x.getBoundingClientRect().top + window.scrollY - 64)); }, 30);
  };
  /** Lo que ha pagado cada viajero, por forma de pago (en €), y lo que le corresponde. */
  function payByPerson(pid) {
    const s = S.get(), rates = SV.rates(), by = { card: 0, cash: 0, ic: 0, other: 0 };
    let cashY = 0, icY = 0, n = 0, unconv = 0;
    Object.values(s.expenses).filter((e) => e.paidById === pid).forEach(function (e) {
      const v = e.currency === 'EUR' ? Number(e.amount) || 0 : U.convert(Number(e.amount) || 0, e.currency, 'EUR', rates);
      if (v === null) { unconv++; return; }
      n++;
      const pm = e.paymentMethod;
      if (pm === 'card' || pm === 'mobile') by.card += v;
      else if (pm === 'cash') { by.cash += v; if (e.currency === 'JPY') cashY += Number(e.amount) || 0; }
      else if (pm === 'ic') { by.ic += v; icY += toJpy(e) || 0; }
      else by.other += v;
    });
    return { by: by, cashY: cashY, icY: icY, n: n, unconv: unconv, total: by.card + by.cash + by.ic + by.other };
  }
  C.payByPerson = payByPerson;
  function perPerson(d) {
    const s = S.get(), main = s.trip.mainCurrency, rates = SV.rates(), ids = Object.keys(s.travelers);
    if (ids.length < 2) return '';
    const all = Object.values(s.expenses), toMain = (e) => U.convert(e.amount, e.currency, main, rates);
    const r = L.balances(all, ids, toMain, Object.values(s.settlements || {}).map((x) => ({ fromId: x.fromId, toId: x.toId, value: U.convert(x.amount, x.currency || main, main, rates) })));
    const eurM = (v) => (main === 'EUR' ? v : U.convert(v, main, 'EUR', rates));
    const eurTxt = (v) => { const e = eurM(v); return e === null ? U.money(Math.round(v), main) : euro(e); };
    const both = (v) => eurTxt(v) + (main !== 'EUR' ? '<small class="muted block">' + U.money(Math.round(v), main) + '</small>' : '');
    const noPayer = all.filter((e) => !e.paidById || !s.travelers[e.paidById]).length;
    const nm = (id) => esc((s.travelers[id] || { name: '?' }).name);
    // A quién ha dado dinero (from) o quién se lo ha dado (to), según los pagos entre viajeros.
    const setNames = (id, dir) => { const xs = Object.values(s.settlements || {}).filter((x) => (dir === 'from' ? x.fromId : x.toId) === id).map((x) => (dir === 'from' ? x.toId : x.fromId)); return xs.filter((v, i) => xs.indexOf(v) === i).map(nm).join(' y ') || 'otros'; };
    const cards = Object.values(s.travelers).sort((a, b) => a.createdAt - b.createdAt).map(function (p) {
      const me = p.isMe, x = payByPerson(p.id), rb = r.list.find((y) => y.id === p.id) || { paid: 0, share: 0, sent: 0, got: 0, balance: 0 }, bal = rb.balance, name = esc(p.name);
      const pf = 'paidById=' + p.id + ';paymentMethod=';
      const parts = [['💳 Con tarjeta y móvil', x.by.card, 'var(--t-blue)', me ? 'sale de tu banco' : 'sale de su banco', { act: 'expFilterSet', f: pf + 'card+mobile' }],
        ['💴 En efectivo', x.by.cash, 'var(--t-amber)', x.cashY ? yen(x.cashY) : '', { act: 'expFilterSet', f: pf + 'cash' }],
        ['🚃 Con la Suica', x.by.ic, 'var(--t-green)', x.icY ? yen(x.icY) : '', { act: 'expFilterSet', f: pf + 'ic' }],
        ['• De otra forma o sin indicar', x.by.other, 'var(--t-slate)', '', { act: 'expFilterSet', f: pf + 'rest' }]].filter((q) => q[1] > 0.004);
      // Las cuentas, paso a paso: pagado − su gasto ± lo ya devuelto = lo que queda.
      const owes = r.transfers.filter((y) => y.from === p.id).map((y) => nm(y.to)), owed = r.transfers.filter((y) => y.to === p.id).map((y) => nm(y.from));
      const st = bal > 0.5 ? [owed.length === 1 ? owed[0] + (me ? ' te debe' : ' le debe') : (me ? 'Te deben' : 'Le deben'), 'success']
        : bal < -0.5 ? [(me ? 'Debes' : 'Debe') + (owes.length ? ' a ' + owes.join(' y ') : ''), 'accent'] : ['En paz: nadie debe nada', 'muted'];
      const diff = rb.paid - rb.share, sentGot = rb.sent - rb.got;
      const eqRow = (lbl, v, sign) => '<div class="pp__eqrow"><span>' + lbl + '</span><b class="mono">' + (sign && Math.abs(v) >= 0.5 ? (v > 0 ? '+' : '−') : '') + eurTxt(Math.abs(v)) + '</b></div>';
      const eqHtml = '<div class="pp__eq">' +
        eqRow(Math.abs(diff) < 0.5 ? 'Ha pagado justo lo suyo' : diff > 0 ? (me ? 'Has adelantado por los demás' : 'Ha adelantado por los demás') : (me ? 'Los demás han pagado por ti' : 'Los demás han pagado por ' + name), diff, true) +
        (rb.sent >= 0.5 ? eqRow((me ? 'Ya has dado' : 'Ya ha dado') + ' a ' + setNames(p.id, 'from'), rb.sent, true) : '') +
        (rb.got >= 0.5 ? eqRow((me ? 'Ya te ha dado ' : 'Ya le ha dado ') + setNames(p.id, 'to'), -rb.got, true) : '') + '</div>';
      const num = (lbl, v, sub, f) => '<button type="button" class="pp__num" data-act="expFilterSet" data-f="' + esc(f) + '"><small>' + lbl + '</small><b class="mono">' + v + '</b><span>' + sub + '</span></button>';
      return '<div class="card pp" style="--pc:' + esc(p.color || 'var(--accent)') + '"><div class="pp__head"><span class="avatar" style="background:' + esc(p.color || 'var(--accent)') + '" aria-hidden="true">' + esc(p.name.charAt(0).toUpperCase()) + '</span>' +
        '<strong class="grow">' + name + (me ? ' (tú)' : '') + '</strong><small class="muted">' + n2(x.n, 'gasto pagado', 'gastos pagados') + '</small></div>' +
        '<div class="pp__nums">' + num(me ? '💳 Has pagado tú' : '💳 Ha pagado ' + name, eurTxt(rb.paid), (me ? 'de tu dinero' : 'de su dinero') + ', también lo pagado por otros', 'paidById=' + p.id) +
        num(me ? '🧾 Tu parte del gasto' : '🧾 Parte de ' + name, eurTxt(rb.share), 'lo que le toca de cada gasto', 'share=' + p.id) + '</div>' +
        (parts.length ? '<small class="pp__sub">' + (me ? 'Cómo has pagado' : 'Cómo ha pagado') + '</small>' + partsBlock(parts, x.total) : '<p class="muted small">No ha pagado nada todavía.</p>') +
        (me ? '<div class="pp__bank"><span>🏦 Salido de tu banco</span><b class="mono">' + euro(d.bank.total) + '</b></div>' : '') +
        (Math.abs(diff) >= 0.5 || Math.abs(sentGot) >= 0.5 ? eqHtml : '') +
        '<div class="pp__bal is-' + st[1] + '"><span>' + st[0] + '</span><b class="mono">' + (Math.abs(bal) < 0.5 ? '—' : both(Math.abs(bal))) + '</b></div>' +
        UI.btn(me ? 'Compartir mis cuentas' : 'Enviar a ' + p.name + ' sus cuentas', { icon: 'share', size: 'sm', variant: 'ghost', block: true, data: { act: 'personShare', id: p.id } }) + '</div>';
    }).join('');
    return UI.section('Por persona', '<div class="stack-sm" data-noeur>' + cards +
      '<small class="faint"><b>Ha pagado</b>: todo lo que salió de su dinero (tarjeta, efectivo o Suica), aunque fuera para otros. <b>Su parte</b>: lo que le toca de cada gasto, lo que ha disfrutado. ' +
      'Lo pagado de más o de menos, quitando lo que ya os habéis devuelto, es lo que se debe. Toca cualquier cifra para ver sus gastos. ' +
      'De los demás sólo se ven sus pagos: sus cajeros no se apuntan aquí.' + (noPayer ? ' ' + n2(noPayer, 'gasto sin «quién pagó» no cuenta', 'gastos sin «quién pagó» no cuentan') + ' para nadie.' : '') + '</small></div>',
      UI.btn('Reparto', { size: 'sm', variant: 'ghost', data: { act: 'expTab', value: 'split' } }));
  }

  function cuadre() {
    const d = cuadreData(), s = S.get(), st = s.settings, R = d.cashRate, AR = d.appRate, c = d.caja, su = d.suica, b = d.bank, sp = d.spend;
    const yE = (v, rate) => '<span class="mono">' + yen(v) + '</span>' + (rate ? '<small class="ledger__eur">≈ ' + euro(v / rate) + '</small>' : '');
    const row = (label, val, o) => '<div class="ledger__row' + (o && o.cls ? ' ' + o.cls : '') + '"><span>' + label + (o && o.sub ? '<small class="muted block">' + o.sub + '</small>' : '') + '</span><span class="ledger__v">' + val + '</span></div>';
    const n = (k, one, many) => k + ' ' + (k === 1 ? one : many);
    // 1) ¿Cuadra? Lo que está bien, lo que no y lo que falta por comprobar.
    const checks = [];
    const li = (kind, icon, t, sub, btn) => checks.push('<li class="cq cq--' + kind + '"><span class="cq__i" aria-hidden="true">' + icon + '</span><span class="grow">' + t + (sub ? '<small class="muted block">' + sub + '</small>' : '') + (btn || '') + '</span></li>');
    const cc = st.cashCount, bc = st.bankCheck;
    if (!c.active) li('todo', '👉', 'Apunta el efectivo que sacas', 'Cartera → Efectivo: así se puede cuadrar la caja (570).', UI.btn('Apuntar efectivo', { size: 'sm', variant: 'ghost', data: { act: 'walletIn', w: 'cash' } }));
    else if (c.balance < 0) li('bad', '⚠️', 'La caja está en negativo: ' + yen(c.balance) + (R ? ' (≈ ' + euro(-c.balance / R) + ')' : ''), 'Has apuntado más pagos en efectivo que dinero sacado: falta apuntar algún cajero o cambio' + (d.firstNeg ? ' (desde el ' + U.fmtShort(d.firstNeg) + ', míralo en «Día a día»)' : '') + '.', UI.btn('Apuntar cajero', { size: 'sm', variant: 'ghost', data: { act: 'walletIn', w: 'cash' } }));
    // Cuadra al final, pero algún día se quedó en negativo: casi siempre es la fecha de un cajero o de un gasto mal puesta.
    else if (d.firstNeg) li('todo', '👉', 'El ' + U.fmtShort(d.firstNeg) + ' la caja se quedó en negativo', 'Ese día gastaste en efectivo más de lo que tenías apuntado: revisa la fecha de algún cajero o gasto (lo ves en «Día a día»).');
    if (c.active && cc) {
      const diff = cc.real - cc.app, when = 'Arqueo del ' + fmtWhen(cc.ts);
      // Si después del arqueo has apuntado más movimientos de efectivo, el resultado ya no vale: hay que volver a contar.
      const moved = c.balance + (c.kept || 0) - (cc.kept || 0) - (cc.fixed ? cc.real : cc.app), later = moved ? ' Desde entonces has apuntado ' + yen(Math.abs(moved)) + (moved < 0 ? ' más de gastos' : ' más de entradas') + ': vuelve a contar.' : '';
      if (diff === 0 || cc.fixed) li(moved ? 'todo' : 'ok', moved ? '👉' : '✅', (moved ? 'La caja cuadraba' : 'La caja cuadra') + (cc.fixed ? ' (apuntaste la diferencia de ' + yen(Math.abs(diff)) + ')' : ''), when + ': contaste ' + yen(cc.real) + '.' + later);
      else li('bad', '⚠️', (diff < 0 ? 'Faltan ' : 'Sobran ') + yen(Math.abs(diff)) + ' en caja' + (R ? ' (≈ ' + euro(Math.abs(diff) / R) + ')' : ''), when + ': contaste ' + yen(cc.real) + ' y la app decía ' + yen(cc.app) + (diff < 0 ? '. Son gastos en efectivo sin apuntar.' : '. Es dinero que entró sin apuntar.') + later);
    } else if (c.active && c.balance >= 0) li('todo', '👉', 'Cuenta el efectivo que llevas', 'Según lo apuntado deberías llevar ' + yen(c.balance) + (R ? ' (≈ ' + euro(c.balance / R) + ')' : '') + '. Compruébalo abajo, en «570 · Caja».');
    if (bc) {
      const diff = Math.round((bc.eur - bc.app) * 100) / 100, tol = bc.tol || b.tol, when = 'Comparado el ' + fmtWhen(bc.ts) + ': banco ' + euro(bc.eur) + ', apuntado ' + euro(bc.app);
      const moved = b.total - (bc.fixed ? bc.eur : bc.app), later = Math.abs(moved) >= 0.5 ? ' Desde entonces han salido ' + euro(Math.abs(moved)) + (moved > 0 ? ' más' : ' menos') + ' según lo apuntado: vuelve a comparar.' : '';
      if (Math.abs(diff) <= tol || bc.fixed) li(later ? 'todo' : 'ok', later ? '👉' : '✅', (later ? 'El banco cuadraba' : 'El banco cuadra') + (bc.fixed ? ' (apuntaste ' + euro(Math.abs(diff)) + ' de comisiones)' : Math.abs(diff) < 0.5 ? '' : ' salvo ' + euro(Math.abs(diff)) + ' de cambio'), when + '.' + later);
      else li('bad', '⚠️', 'Diferencia con tu banco: ' + euro(Math.abs(diff)), when + (diff > 0 ? '. Falta apuntar algún pago con tarjeta, cajero o comisión.' : '. Puede haber cargos pendientes.') + later);
    } else li('todo', '👉', 'Compara con tu banco', 'Escribe abajo, en «572 · Bancos», lo que te han cargado en el viaje.');
    // Con varios viajeros, un gasto sin «quién pagó» cuenta como tuyo aquí pero no cuenta para nadie en el Reparto.
    const noPayer = d.me.multi ? Object.values(s.expenses).filter((e) => !e.paidById || !s.travelers[e.paidById]) : [];
    if (noPayer.length) li('todo', '👉', n(noPayer.length, 'gasto sin «quién pagó»', 'gastos sin «quién pagó»') + ' (' + euro(noPayer.reduce((a, e) => a + (e.currency === 'EUR' ? Number(e.amount) || 0 : U.convert(Number(e.amount) || 0, e.currency, 'EUR', SV.rates()) || 0), 0)) + ')',
      'Aquí cuentan como tuyos, pero en el Reparto y en «Por persona» no cuentan para nadie. Pon quién pagó para que todo coincida.', UI.btn('Ver y completar', { size: 'sm', variant: 'ghost', data: { act: 'expFilter', k: 'paidById', v: '' } }));
    if (sp.nNone) li('bad', '⚠️', n(sp.nNone, 'gasto sin «Pagado con»', 'gastos sin «Pagado con»') + ' (' + euro(sp.none) + ')', 'No se sabe si salieron del banco o de la caja, así que no entran en el cuadre.', UI.btn('Ver y completar', { size: 'sm', variant: 'ghost', data: { act: 'expFilter', k: 'paymentMethod', v: '' } }));
    if (b.nNoEur) li('todo', '👉', n(b.nNoEur, 'cajero o cambio sin «Te costó (€)»', 'cajeros o cambios sin «Te costó (€)»'), 'Apúntalo para saber lo que salió de verdad del banco (con sus comisiones). Mientras, se estima al cambio de la app' + (R ? ' (1 € = ' + rateTxt(R) + ' ¥)' : '') + '.', UI.btn('Ver efectivo', { size: 'sm', variant: 'ghost', data: { act: 'wallet', w: 'cash' } }));
    if (su.active && su.balance < 0) li('bad', '⚠️', su.name + ' en negativo: ' + yen(su.balance), 'Falta apuntar alguna recarga, o ajusta al saldo real.', UI.btn('Comprobar saldo', { size: 'sm', variant: 'ghost', data: { act: 'suicaAdjust' } }));
    if (!d.rates) li('todo', '👉', 'Sin tipo de cambio', 'Conéctate una vez para descargarlo (o ponlo a mano en Ajustes): sin él no se pueden pasar los yenes a euros.');
    // Primero las cifras: el total salido del banco (grande y desglosado) y cada persona; después «¿Cuadra?».
    let html = cuadreHero(d) + perPerson(d);
    html += UI.section('¿Cuadra?', '<ul class="cqs card" data-noeur>' + checks.join('') + '</ul>');

    // 3) 572 Bancos (€)
    const bankRows = row('💳 Pagos con tarjeta o móvil', '<span class="mono">' + euro(b.card) + '</span>', { sub: n(b.nCard, 'gasto', 'gastos') + ' · los yenes al cambio de la app' }) +
      // El efectivo, separado en dos: los yenes al cambio de la app (cambia con el redondeo de Ajustes) y lo que te
      // cobraron de más (comisiones y cambio del cajero). La suma es lo que salió de verdad del banco y no cambia.
      (R && c.nBuys ? row('🏧 Efectivo sacado o cambiado', '<span class="mono">' + euro(c.buysYen / R) + '</span>', { sub: yen(c.buysYen) + ' en ' + n(c.nBuys, 'vez', 'veces') + ' · al cambio de la app (1 € = ' + rateTxt(R) + ' ¥)' }) +
        (d.fx !== null && Math.abs(d.fx) >= 0.005 ? row('🧾 Comisiones y cambio del cajero', '<span class="mono">' + (d.fx < 0 ? '−' : '') + euro(Math.abs(d.fx)) + '</span>', { sub: 'Te cobraron ' + euro(b.buys) + ' por esos yenes' + (b.nNoEur ? ' (' + b.nNoEur + ' sin «Te costó (€)», sin comisión)' : '') }) : '')
        : row('🏧 Efectivo sacado o cambiado', '<span class="mono">' + euro(b.buys) + '</span>', { sub: yen(c.buysYen) + ' en ' + n(c.nBuys, 'vez', 'veces') + (b.nNoEur ? ' · ' + b.nNoEur + ' sin € apuntado (estimado)' : '') })) +
      (su.fromCard ? row('🚃 Recargas de la Suica con tarjeta', '<span class="mono">' + euro(b.icCard) + '</span>', { sub: yen(su.fromCard) }) : '') +
      (b.trOut ? row('↔️ Transferencias a otros viajeros', '<span class="mono">' + euro(b.trOut) + '</span>') : '') +
      (b.trIn ? row('↔️ Transferencias que te hicieron', '<span class="mono">−' + euro(b.trIn) + '</span>') : '') +
      row('<strong>Total salido del banco</strong>', '<strong class="mono">' + euro(b.total) + '</strong>', { cls: 'ledger__total', sub: 'de tu cuenta, en euros' });
    html += UI.section('🏦 572 · Bancos', '<div class="card ledger ledger--bank stack-sm" data-noeur><small class="muted">Lo que ha salido de tu cuenta, en euros.</small>' + bankRows +
      '<label class="field"><span class="field__label">Lo que dice tu banco (€)</span><input class="input" id="cbIn" inputmode="decimal" placeholder="' + (bc ? String(bc.eur).replace('.', ',') : 'p.ej. ' + Math.round(b.total)) + '" data-input="cuadreBank" autocomplete="off">' +
      '<span class="field__hint">Suma los cargos del viaje en tu cuenta: tarjeta, cajeros, comisiones (y vuelos o reservas pagados antes, si los apuntaste).</span></label><div id="cbOut"></div></div>');

    // 4) 570 Caja (¥)
    if (c.active) {
      const ins = row('🏧 Sacado o cambiado', yE(c.buysYen, R), { sub: n(c.nBuys, 'vez', 'veces') }) + (c.settIn ? row('↔️ Te pagaron en efectivo', yE(c.settIn, R)) : '') + (c.adj.pos ? row('➕ Ajustes al alza', yE(c.adj.pos, R)) : '');
      const outs = row('💴 Gastos en efectivo', yE(c.spent, R), { sub: n(c.nSpent, 'gasto', 'gastos') }) + (c.toSuica ? row('🚃 Recargas de la Suica', yE(c.toSuica, R)) : '') + (c.settOut ? row('↔️ Pagaste a otros', yE(c.settOut, R)) : '') + (c.adj.neg ? row('➖ Ajustes a la baja', yE(c.adj.neg, R)) : '') +
        (c.kept ? row('📦 Guardado para el próximo viaje', yE(c.kept, R), { sub: 'te lo llevas a casa: no es un gasto' }) : '');
      html += '<div id="cqCash"></div>' + UI.section('💴 570 · Caja', '<div class="card ledger ledger--cash stack-sm" data-noeur><small class="muted">Tu efectivo en yenes' + (R ? ' · en € al cambio de la app: 1 € = ' + rateTxt(R) + ' ¥' : '') + '.</small>' +
        '<div class="ledger__grp ledger__grp--in">Entra (debe)</div>' + ins + '<div class="ledger__grp ledger__grp--out">Sale (haber)</div>' + outs +
        row('<strong>Deberías llevar</strong>', '<strong>' + yE(c.balance, R) + '</strong>', { cls: 'ledger__total' + (c.balance < 0 ? ' is-neg' : ''), sub: 'entra − sale' }) +
        '<label class="field"><span class="field__label">Arqueo: ¿cuánto llevas ahora? (¥)</span><input class="input" id="cqIn" inputmode="numeric" placeholder="' + (cc ? String(cc.real) : 'Cuenta billetes y monedas') + '" data-input="cuadreCount" autocomplete="off"></label><div id="cqOut"></div>' +
        (cc ? '<small class="faint">Último arqueo: ' + fmtWhen(cc.ts) + ' · contaste ' + yen(cc.real) + '</small>' : '') + '</div>');
    } else html += UI.section('💴 570 · Caja', UI.card('<p class="muted small">Aún no has apuntado efectivo. Apunta lo que sacas en el cajero (y lo que te costó en €) para cuadrar la caja.</p>' + UI.btn('Apuntar efectivo', { icon: 'plus', size: 'sm', data: { act: 'walletIn', w: 'cash' } }), { cls: 'stack-sm' }));

    // 4 bis) Registro de retiradas y demás movimientos, día a día (como la lista de gastos).
    html += '<div id="cqMoves"></div>' + movesRegister(d);

    // 5) Suica: lo mismo, más corto.
    if (su.active) {
      html += '<div id="cqIc"></div>' + UI.section('🚃 ' + su.name, '<div class="card ledger ledger--ic stack-sm" data-noeur>' +
        '<div class="ledger__grp ledger__grp--in">Entra</div>' + (su.fromCash ? row('💴 Recargas en efectivo', yE(su.fromCash, AR)) : '') + (su.fromCard ? row('💳 Recargas con tarjeta', yE(su.fromCard, AR)) : '') + (su.fromOther ? row('Saldo inicial y otras', yE(su.fromOther, AR)) : '') + (su.adj.pos ? row('➕ Ajustes', yE(su.adj.pos, AR)) : '') +
        '<div class="ledger__grp ledger__grp--out">Sale</div>' + row('🚃 Pagos con la tarjeta', yE(su.spent, AR), { sub: n(su.nSpent, 'gasto', 'gastos') }) + (su.adj.neg ? row('➖ Ajustes (trayectos sin apuntar)', yE(su.adj.neg, AR)) : '') + (su.kept ? row('📦 Guardado en la tarjeta', yE(su.kept, AR), { sub: 'para el próximo viaje' }) : '') +
        row('<strong>Saldo</strong>', '<strong>' + yE(su.balance, AR) + '</strong>', { cls: 'ledger__total' + (su.balance < 0 ? ' is-neg' : '') }) +
        '<div class="row">' + UI.btn('Comprobar saldo real', { size: 'sm', variant: 'ghost', icon: 'refresh', data: { act: 'suicaAdjust' } }) + '</div></div>');
    }

    // 6) Gasto total en € (lo tuyo), con el cambio usado.
    const spRows = row('💳 Tarjeta y móvil', '<span class="mono">' + euro(sp.card) + '</span>') +
      row('💴 Efectivo', sp.cash === null ? '—' : '<span class="mono">' + euro(sp.cash) + '</span>', { sub: yen(c.spent) + (R ? ' · al cambio de la app (1 € = ' + rateTxt(R) + ' ¥)' : '') }) +
      (su.spent ? row('🚃 Suica', sp.ic === null ? '—' : '<span class="mono">' + euro(sp.ic) + '</span>', { sub: yen(su.spent) + ' · al cambio de la app' }) : '') +
      (sp.nOther ? row('• Otras formas de pago', '<span class="mono">' + euro(sp.other) + '</span>', { sub: n(sp.nOther, 'gasto', 'gastos') + ' (no pasan ni por el banco ni por la caja)' }) : '') +
      (sp.nNone ? row('❓ Sin forma de pago', '<span class="mono">' + euro(sp.none) + '</span>', { sub: n(sp.nNone, 'gasto', 'gastos'), cls: 'is-warn' }) : '') +
      row('<strong>Total gastado</strong>', '<strong class="mono">' + euro(sp.total) + '</strong>', { cls: 'ledger__total', sub: d.me.multi ? 'lo que pagaste tú' : '' });
    const fx = d.fx === null ? '' : '<small class="' + (d.fx > 0.5 ? 'warn' : 'muted') + '">' + (Math.abs(d.fx) < 0.5 ? 'Los cajeros te cobraron lo mismo que el cambio de la app.' : 'Los cajeros te cobraron ' + euro(Math.abs(d.fx)) + (d.fx > 0 ? ' más' : ' menos') + ' que el cambio de la app (comisiones y cambio del cajero o la casa de cambio). Ya está en «572 · Bancos».') + '</small>';
    html += UI.section('🧾 Gasto total en €', '<div class="card ledger ledger--spend stack-sm" data-noeur>' + spRows + fx + (sp.unconv ? '<small class="warn">' + n(sp.unconv, 'gasto no se puede', 'gastos no se pueden') + ' pasar a euros (falta el tipo de cambio).</small>' : '') + '</div>');
    // 7) Día a día: banco, caja (y cómo queda al acabar el día) y lo gastado. Tocar un día abre sus gastos.
    if (d.days.length) {
      const today = S.today().now.date, off = s.trip.timezoneOffsetMinutes || 540;
      const ccDay = cc ? U.tripNow(off, '', '', cc.ts).date : null, bcDay = bc ? U.tripNow(off, '', '', bc.ts).date : null;
      const list = st.expSort === 'desc' ? d.days.slice().reverse() : d.days;
      const sgn = (v) => (v ? '<span class="success">+' + yen(v) + '</span>' : '');
      html += UI.section('Día a día', '<div class="cdays" data-noeur>' + list.map(function (x) {
        const neg = c.active && x.cashEnd < 0;
        const cajaTxt = x.cashIn || x.cashOut ? '💴 ' + [sgn(x.cashIn), x.cashOut ? '<span class="accent">−' + yen(x.cashOut) + '</span>' : ''].filter(Boolean).join(' ') + ' · ' : '';
        const marks = (x.firstNeg ? '<small class="cday__mark is-bad">⚠ Aquí la caja se queda en negativo</small>' : '') + (x.adj ? '<small class="cday__mark">Ajuste de caja: ' + (x.adj > 0 ? '+' : '−') + yen(Math.abs(x.adj)) + '</small>' : '') + (x.kept ? '<small class="cday__mark">📦 Guardado para el próximo viaje: ' + yen(x.kept) + '</small>' : '') +
          (ccDay === x.date ? '<small class="cday__mark">🧮 Arqueo: contaste ' + yen(cc.real) + (cc.real !== cc.app ? ' (la app decía ' + yen(cc.app) + ')' : ' ✓') + '</small>' : '') +
          (bcDay === x.date ? '<small class="cday__mark">🏦 Comparado con el banco: ' + euro(bc.eur) + '</small>' : '');
        return '<button type="button" class="cday' + (neg ? ' is-neg' : '') + (x.date === today ? ' is-today' : '') + '" data-act="expFilter" data-k="date" data-v="' + x.date + '">' +
          '<span class="cday__top"><strong>' + (x.date === today ? 'Hoy · ' : '') + esc(U.fmtDay(x.date)) + '</strong><span class="mono">' + euro(x.spent) + '</span></span>' +
          '<small class="cday__line">' + (Math.abs(x.bank) >= 0.005 ? '🏦 ' + euro(x.bank) + ' · ' : '') + cajaTxt + (c.active ? 'caja al acabar <b class="mono' + (neg ? ' accent' : '') + '">' + yen(x.cashEnd) + '</b>' : '') +
          (x.n ? ' · ' + x.n + (x.n === 1 ? ' gasto' : ' gastos') : '') + '</small>' + marks + '</button>';
      }).join('') + '</div><small class="faint">Arriba a la derecha, lo gastado ese día en €. 🏦 lo que salió del banco · 💴 lo que entró (+) y salió (−) de la caja. Toca un día para ver sus gastos.</small>');
    }
    html += '<p class="faint small">' + (d.me.multi ? 'Sólo cuenta lo tuyo: lo que pagaste tú (y lo que no tiene «quién pagó»). ' : '') + 'Es como en contabilidad: el dinero sale del banco (572) a la caja (570, tu efectivo en yenes) y de ahí a los gastos. Si el arqueo o el banco no cuadran, falta algo por apuntar.</p>' +
      UI.btn('Informe final de gastos (imprimir o PDF)', { icon: 'download', block: true, variant: 'secondary', data: { act: 'go', to: 'report' } }) +
      UI.btn('Cerrar el viaje (arqueo final, deudas, banco y archivo)', { icon: 'flag', block: true, variant: 'secondary', data: { act: 'go', to: 'close' } });
    return html;
  }

  /** Todos los movimientos de dinero que no son gastos: cajeros y cambios, recargas de la Suica, ajustes y pagos entre viajeros. */
  function moveItems(d) {
    const s = S.get(), cx = walletInfo('cash'), icx = walletInfo('ic'), mi = d.me, R = d.cashRate;
    const name = (id) => (s.travelers[id] ? s.travelers[id].name : '?');
    const items = [];
    const keepItem = (m, coll, where) => items.push({ k: 'keep', coll: coll, id: m.id, date: m.date, ts: m.createdAt || 0, emoji: '📦', tone: 'amber', title: m.note || 'Guardado para el próximo viaje',
      yen: -(Number(m.amount) || 0), eur: null, line: where + ' · no es un gasto' + (R ? ' · ≈ ' + euro((Number(m.amount) || 0) / R) : '') });
    cx.moves.forEach(function (m) {
      if (m.kind === 'keep') return keepItem(m, 'cash', '💴 Sale de caja: te lo llevas a casa');
      const v = Number(m.amount) || 0, adj = m.kind === 'adjust';
      const rr = !adj && m.eur > 0 && v > 0 ? v / m.eur : null;
      items.push({ k: adj ? 'adj' : 'atm', coll: 'cash', id: m.id, date: m.date, ts: m.createdAt || 0, emoji: adj ? '⚖️' : '🏧', tone: adj ? 'slate' : 'green',
        title: m.note || (adj ? 'Ajuste de caja' : 'Cajero o cambio'), yen: v, eur: adj ? null : m.eur > 0 ? m.eur : null,
        line: adj ? '💴 Ajuste al efectivo real' : '💴 Entra en caja · ' + (rr ? 'te costó ' + euro(m.eur) + ' · 1 € = ' + rateTxt(rr) + ' ¥' : 'sin «Te costó (€)»' + (R ? ' · ≈ ' + euro(v / R) + ' al cambio de la app' : '')) });
    });
    icx.moves.forEach(function (m) {
      if (m.kind === 'keep') return keepItem(m, 'ic', '🚃 Se queda en la ' + icx.name);
      const v = Number(m.amount) || 0, adj = m.kind === 'adjust';
      items.push({ k: adj ? 'adj' : 'ic', coll: 'ic', id: m.id, date: m.date, ts: m.createdAt || 0, emoji: adj ? '⚖️' : '🚃', tone: adj ? 'slate' : 'teal',
        title: m.note || (adj ? 'Ajuste de ' + icx.name : 'Recarga de ' + icx.name), yen: v, eur: null,
        line: adj ? '🚃 Ajuste al saldo real' : m.from === 'cash' ? '🚃 Recarga pagada en efectivo (sale de caja)' : m.from === 'card' ? '🚃 Recarga con tarjeta (sale del banco)' : '🚃 Saldo de la tarjeta' });
    });
    if (mi.multi) Object.values(s.settlements || {}).filter((x) => x.fromId === mi.id || x.toId === mi.id).forEach(function (x) {
      const inn = x.toId === mi.id, cur = x.currency || s.trip.mainCurrency, cash = x.method === 'cash';
      items.push({ k: 'sett', sett: true, id: x.id, date: x.date, ts: x.createdAt || 0, emoji: '↔️', tone: 'violet', title: (inn ? 'Te pagó ' : 'Pagaste a ') + name(inn ? x.fromId : x.toId),
        yen: cur === 'JPY' ? (inn ? 1 : -1) * (Number(x.amount) || 0) : null, eur: cur === 'EUR' ? Number(x.amount) || 0 : null, sign: inn ? 1 : -1,
        line: cash ? '💴 En efectivo (' + (inn ? 'entra en' : 'sale de') + ' caja)' : x.method === 'transfer' ? '🏦 Transferencia (' + (inn ? 'entra en' : 'sale de') + 'l banco)' : 'Deuda saldada' });
    });
    return items;
  }
  const MOVE_FILTERS = [['all', 'Todo', ''], ['atm', 'Cajeros', '🏧'], ['ic', 'Suica', '🚃'], ['adj', 'Ajustes', '⚖️'], ['sett', 'Entre viajeros', '↔️'], ['keep', 'Guardado', '📦']];
  function movesRegister(d) {
    const all = moveItems(d), R = d.cashRate;
    const add = UI.btn('Cajero', { icon: 'plus', size: 'sm', variant: 'ghost', data: { act: 'walletIn', w: 'cash' } });
    if (!all.length) return UI.section('Registro de movimientos', UI.card('<p class="muted small">Aquí saldrán tus retiradas de cajero, cambios de moneda, recargas de la Suica y ajustes, día a día y con su suma.</p>'), add);
    const kinds = MOVE_FILTERS.filter((f) => f[0] === 'all' || all.some((x) => x.k === f[0]));
    let k = JT.uiState.cuadreMoves || 'all';
    if (!kinds.some((f) => f[0] === k)) k = 'all';
    const list = k === 'all' ? all : all.filter((x) => x.k === k);
    // Resumen de arriba: la suma de las retiradas (lo que pide el banco) y lo demás.
    const atm = all.filter((x) => x.k === 'atm'), atmY = atm.reduce((a, x) => a + x.yen, 0), withE = atm.filter((x) => x.eur), atmE = withE.reduce((a, x) => a + x.eur, 0), withEY = withE.reduce((a, x) => a + x.yen, 0);
    const stat = (label, val, sub) => '<div class="mvsum__it"><small>' + label + '</small><b class="mono">' + val + '</b>' + (sub ? '<small class="muted">' + sub + '</small>' : '') + '</div>';
    const sum = atm.length ? '<div class="card mvsum" data-noeur>' +
      stat('Sacado', yen(atmY), n2(atm.length, 'retirada', 'retiradas')) +
      stat('Te costó', withE.length ? euro(atmE) : '—', withE.length < atm.length ? (atm.length - withE.length) + ' sin € apuntado' : 'del banco') +
      stat('Tu cambio medio', withE.length ? '1 € = ' + rateTxt(withEY / atmE) + ' ¥' : '—', R ? 'la app: ' + rateTxt(R) + ' ¥' : '') + '</div>' : '';
    const chips = kinds.length > 2 ? UI.filterChips(kinds.map((f) => ({ value: f[0], label: f[1] + (f[0] === 'all' ? '' : ' · ' + all.filter((x) => x.k === f[0]).length), emoji: f[2] })), k, 'cuadreMoves') : '';
    // Por días, en el mismo orden que la lista de gastos.
    const asc = S.get().settings.expSort !== 'desc', groups = {}, today = S.today().now.date;
    list.forEach((x) => (groups[x.date] = (groups[x.date] || []).concat(x)));
    const days = Object.keys(groups).sort();
    if (!asc) days.reverse();
    // Las recargas de la Suica no llevan signo: suben la Suica, pero si son en efectivo bajan la caja.
    const amt = (x) => (x.k === 'ic' ? '<strong class="mono">' + yen(x.yen) + '</strong>'
      : x.yen !== null ? '<strong class="mono ' + (x.yen >= 0 ? 'success' : 'accent') + '">' + (x.yen >= 0 ? '+' : '−') + yen(Math.abs(x.yen)) + '</strong>' + (x.eur ? '<small class="muted">' + euro(x.eur) + '</small>' : '')
      : '<strong class="mono ' + (x.sign > 0 ? 'success' : 'accent') + '">' + (x.sign > 0 ? '+' : '−') + euro(x.eur || 0) + '</strong>');
    const rowOf = (x) => '<button type="button" class="exp card--tap mvrow" data-act="cuadreMove" data-c="' + (x.sett ? 'sett' : x.coll) + '" data-id="' + x.id + '">' +
      '<span class="exp__emoji tone-' + x.tone + '" aria-hidden="true">' + x.emoji + '</span><span class="grow"><strong class="exp__title">' + esc(x.title) + '</strong><small class="muted block">' + x.line + '</small></span>' +
      '<span class="exp__amount">' + amt(x) + '</span></button>';
    const body = days.map(function (date) {
      const g = groups[date].slice().sort((a, b) => (asc ? 1 : -1) * (a.ts - b.ts)), dy = g.filter((x) => x.k === 'atm').reduce((a, x) => a + x.yen, 0);
      return '<div class="mvday' + (date === today ? ' is-today' : '') + '"><div class="mvday__h"><span>' + (date === today ? 'Hoy · ' : '') + esc(U.fmtDay(date)) + '</span>' + (dy ? '<small class="mono">sacado ' + yen(dy) + '</small>' : '') + '</div>' + g.map(rowOf).join('') + '</div>';
    }).join('');
    return UI.section('Registro de movimientos', '<div class="stack-sm" data-noeur>' + sum + chips + (body || '<p class="muted small center">Nada de este tipo.</p>') +
      '<small class="faint">Toca un movimiento para corregirlo o borrarlo. Los gastos están en la Lista.</small></div>', add);
  }
  const n2 = (k, one, many) => k + ' ' + (k === 1 ? one : many);
  A.cuadreMoves = function (el) { JT.uiState.cuadreMoves = el.dataset.value; JT.app.render(); };
  A.cuadreMove = function (el) {
    const c = el.dataset.c, id = el.dataset.id;
    if (c === 'sett') return F.settlement(id);
    F.walletMove(c === 'ic' ? 'ic' : 'cash', id);
  };

  /* ══ INFORME FINAL DE GASTOS (#/report) ═════════════════════
     Todo en una página para guardar o imprimir (Imprimir → Guardar como PDF): total, por ciudad, categoría y forma
     de pago, el reparto entre viajeros, el cuadre del banco y la caja, las retiradas y el día a día. */
  V.report = function () {
    const s = S.get(), main = s.trip.mainCurrency, rates = SV.rates(), t = S.today(), all = Object.values(s.expenses), d = cuadreData();
    const toMain = (e) => U.convert(e.amount, e.currency, main, rates);
    const m = (v) => U.money(Math.round(v), main);
    const mE = (v) => { const e = main === 'EUR' ? v : U.convert(v, main, 'EUR', rates); return e === null ? '—' : euro(e); };
    const pc = (v, tot) => (tot > 0 ? C.pctText(v, tot) : '');
    const table = (heads, rows, foot, cls) => '<table class="rep__t' + (cls ? ' ' + cls : '') + '"><thead><tr>' + heads.map((h, i) => '<th' + (i ? ' class="num"' : '') + '>' + h + '</th>').join('') + '</tr></thead><tbody>' +
      rows.map((r) => '<tr' + (r.cls ? ' class="' + r.cls + '"' : '') + '>' + r.map((c, i) => '<td' + (i ? ' class="num"' : '') + '>' + c + '</td>').join('') + '</tr>').join('') + '</tbody>' +
      (foot ? '<tfoot><tr>' + foot.map((c, i) => '<td' + (i ? ' class="num"' : '') + '>' + c + '</td>').join('') + '</tr></tfoot>' : '') + '</table>';
    const sec = (title, body, note) => '<section class="book__sec rep__sec"><h2>' + esc(title) + '</h2>' + body + (note ? '<p class="rep__note">' + note + '</p>' : '') + '</section>';
    const groupSum = function (keyFn) {
      const g = {};
      all.forEach((e) => { const v = toMain(e), k = keyFn(e); if (v === null) return; (g[k] = g[k] || { v: 0, n: 0 }).v += v; g[k].n++; });
      return g;
    };
    const tot = C.moneySum(all), T = tot.total;
    const inTrip = all.filter((e) => e.date >= s.trip.startDate && e.date <= s.trip.endDate), byDay = {};
    inTrip.forEach((e) => { const v = toMain(e); if (v !== null) byDay[e.date] = (byDay[e.date] || 0) + v; });
    const dayKeys = Object.keys(byDay).sort(), tripTot = dayKeys.reduce((a, k) => a + byDay[k], 0), top = dayKeys.slice().sort((a, b) => byDay[b] - byDay[a])[0];
    const status = t.phase === 'during' ? 'Hasta hoy · día ' + t.dayNumber + ' de ' + t.totalDays : t.phase === 'before' ? 'Antes del viaje' : 'Viaje completo';

    let html = UI.header({ back: true, title: 'Informe de gastos', subtitle: status }) +
      '<div class="book__actions stack-sm">' + UI.btn('Imprimir o guardar en PDF', { icon: 'download', block: true, data: { act: 'printBook' } }) +
      '<small class="faint center">En el móvil: Compartir o el menú ⋮ → Imprimir → Guardar como PDF.</small></div>';
    html += '<article class="book rep" data-noeur>';
    // Portada con las cifras grandes.
    const kpi = (label, v, sub, cls) => '<div class="rep__kpi' + (cls ? ' ' + cls : '') + '"><small>' + label + '</small><b class="mono">' + v + '</b>' + (sub ? '<span>' + sub + '</span>' : '') + '</div>';
    html += '<header class="rep__cover"><h1 class="book__title">' + esc(s.trip.name) + '</h1><p class="book__dates">' + esc(U.fmtRange(s.trip.startDate, s.trip.endDate)) + ' · ' + esc(status.toLowerCase()) + '</p>' +
      '<div class="rep__kpis">' + kpi(d.me.multi ? 'Total del viaje (todos)' : 'Total gastado', m(T), mE(T)) + kpi('Gastos apuntados', String(all.length), dayKeys.length ? nDaysTxt(dayKeys.length) + ' con gastos' : '') +
      kpi('Media por día', dayKeys.length ? m(tripTot / dayKeys.length) : '—', dayKeys.length ? mE(tripTot / dayKeys.length) : '') + kpi('Día más caro', top ? m(byDay[top]) : '—', top ? esc(U.fmtDay(top)) : '') +
      kpi('🏦 Salido de tu banco', euro(d.bank.total), d.me.multi ? 'lo tuyo' : 'tarjeta, cajeros y comisiones', 'is-bank') + kpi('💴 En caja', d.caja.active ? yen(d.caja.balance) : '—', d.caja.active && d.cashRate ? '≈ ' + euro(d.caja.balance / d.cashRate) : '') +
      (d.caja.kept || d.suica.kept ? kpi('📦 Guardado', yen((d.caja.kept || 0) + (d.suica.kept || 0)), (d.cashRate ? '≈ ' + euro(((d.caja.kept || 0) + (d.suica.kept || 0)) / d.cashRate) + ' · ' : '') + 'para el próximo viaje') : '') + '</div>' +
      (tot.extra ? '<p class="rep__note">Sin convertir (falta el tipo de cambio): ' + esc(tot.extra) + '</p>' : '') + '</header>';
    if (!all.length) return { html: html + '<p class="muted center">Aún no hay gastos apuntados.</p></article>' };

    if (C.budgetReport) html += C.budgetReport({ sec: sec, table: table });
    // Por ciudad (en el orden de la ruta), con los días de estancia y la media.
    const daysIn = {};
    S.sortedDays().forEach((x) => { if (x.cityId) daysIn[x.cityId] = (daysIn[x.cityId] || 0) + 1; });
    const route = S.sortedDays().map((x) => x.cityId).filter((v, i, a) => v && s.cities[v] && a.indexOf(v) === i);
    const byCity = groupSum((e) => (e.cityId && s.cities[e.cityId] ? e.cityId : ''));
    const cityKeys = Object.keys(byCity).sort((a, b) => (a === '') - (b === '') || route.indexOf(a) - route.indexOf(b));
    html += sec('Por ciudad', table(['Ciudad', '¥', '€', '%', 'Media/día'], cityKeys.map(function (k) {
      const c = s.cities[k], nd = c ? daysIn[k] || 0 : 0, g = byCity[k];
      return ['<i class="rep__dot" style="background:' + esc(c ? c.color || 'var(--t-teal)' : 'var(--t-slate)') + '"></i>' + esc(c ? c.name : 'Sin ciudad / antes del viaje') + (nd ? ' <small>' + nDaysTxt(nd) + '</small>' : ''), m(g.v), mE(g.v), pc(g.v, T), nd ? m(g.v / nd) : '—'];
    }), ['Total', m(T), mE(T), '100%', '']));
    // Por categoría y por forma de pago (de mayor a menor).
    const byCat = groupSum((e) => e.category || 'other'), catKeys = Object.keys(byCat).sort((a, b) => byCat[b].v - byCat[a].v);
    html += sec('Por categoría', table(['Categoría', '¥', '€', '%'], catKeys.map((k) => {
      const c = D.EXPENSE[k] || ['Otros', '•'];
      return [c[1] + ' ' + esc(c[0]) + ' <small>' + byCat[k].n + '</small>', m(byCat[k].v), mE(byCat[k].v), pc(byCat[k].v, T)];
    }), ['Total', m(T), mE(T), '100%']));
    const byPay = groupSum((e) => (D.PAYMENT[e.paymentMethod] ? e.paymentMethod : '')), payKeys = Object.keys(byPay).sort((a, b) => (a === '') - (b === '') || byPay[b].v - byPay[a].v);
    html += sec('Por forma de pago', table(['Pagado con', '¥', '€', '%'], payKeys.map((k) => {
      const p = D.PAYMENT[k] || ['Sin indicar', '❓'];
      return [p[1] + ' ' + esc(p[0]) + ' <small>' + byPay[k].n + '</small>', m(byPay[k].v), mE(byPay[k].v), pc(byPay[k].v, T)];
    }), ['Total', m(T), mE(T), '100%']));

    // Reparto entre viajeros.
    const ids = Object.keys(s.travelers);
    if (ids.length > 1) {
      const setts = Object.values(s.settlements || {});
      const r = L.balances(all, ids, toMain, setts.map((x) => ({ fromId: x.fromId, toId: x.toId, value: U.convert(x.amount, x.currency || main, main, rates) })));
      const name = (id) => esc((s.travelers[id] || { name: '?' }).name);
      const people = Object.values(s.travelers).sort((a, b) => a.createdAt - b.createdAt);
      html += sec('Reparto entre viajeros', table(['Persona', 'Ha pagado', 'Le corresponde', 'Saldo'], people.map(function (p) {
        const n = personNums(all, p.id), b = r.list.find((x) => x.id === p.id) || { balance: 0 };
        return ['<i class="rep__dot" style="background:' + esc(p.color || 'var(--accent)') + '"></i>' + esc(p.name) + (p.isMe ? ' <small>(tú)</small>' : ''), m(n.paid), m(n.share),
          Math.abs(b.balance) < 0.5 ? 'en paz' : (b.balance > 0 ? 'le deben ' : 'debe ') + m(Math.abs(b.balance))];
      })) +
        // Cómo ha pagado cada uno, en €: lo que salió de su banco (tarjeta), en efectivo y con la Suica.
        table(['Cómo ha pagado (€)', '💳 Tarjeta', '💴 Efectivo', '🚃 Suica', 'Total'], people.map(function (p) {
          const x = C.payByPerson(p.id), v = (k) => (x.by[k] ? euro(x.by[k]) : '—');
          return ['<i class="rep__dot" style="background:' + esc(p.color || 'var(--accent)') + '"></i>' + esc(p.name), v('card'), v('cash'), v('ic'), '<b>' + euro(x.total) + '</b>' + (x.by.other ? ' <small>(' + euro(x.by.other) + ' otras)</small>' : '')];
        }), null, 'rep__t--pay') + (r.transfers.length ? '<p><strong>Para quedar en paz:</strong> ' + r.transfers.map((x) => name(x.from) + ' paga a ' + name(x.to) + ' <b class="mono">' + m(x.amount) + '</b> (' + mE(x.amount) + ')').join(' · ') + '</p>' : '<p><strong>✅ Todo cuadrado:</strong> nadie debe nada.</p>') +
        (setts.length ? table(['Ya pagado entre vosotros', 'Importe', 'Cómo'], setts.sort((a, b) => a.date.localeCompare(b.date)).map((x) => [esc(U.fmtShort(x.date)) + ' · ' + name(x.fromId) + ' → ' + name(x.toId), U.money(x.amount, x.currency || main), x.method === 'cash' ? 'efectivo' : x.method === 'transfer' ? 'transferencia' : '—'])) : ''),
        'Ha pagado: lo que salió de su bolsillo. Le corresponde: su parte de los gastos. Sólo cuentan los gastos con «quién pagó».');
    }

    // Cuadre: banco (572), caja (570) y gasto total en € (lo tuyo).
    const b = d.bank, c = d.caja, R = d.cashRate, bc = s.settings.bankCheck, cc = s.settings.cashCount;
    const brows = [['💳 Pagos con tarjeta o móvil', euro(b.card)]];
    if (c.nBuys) {
      if (R) { brows.push(['🏧 Efectivo sacado: ' + yen(c.buysYen) + ' al cambio de la app (1 € = ' + rateTxt(R) + ' ¥)', euro(c.buysYen / R)]); if (d.fx !== null && Math.abs(d.fx) >= 0.005) brows.push(['🧾 Comisiones y cambio del cajero', (d.fx < 0 ? '−' : '') + euro(Math.abs(d.fx))]); }
      else brows.push(['🏧 Efectivo sacado (' + yen(c.buysYen) + ')', euro(b.buys)]);
    }
    if (b.icCard) brows.push(['🚃 Recargas de la Suica con tarjeta', euro(b.icCard)]);
    if (b.trOut) brows.push(['↔️ Transferencias a otros viajeros', euro(b.trOut)]);
    if (b.trIn) brows.push(['↔️ Transferencias que te hicieron', '−' + euro(b.trIn)]);
    let cuad = '<div class="rep__big"><span>🏦 Total salido de tu banco' + (d.me.multi ? ' <small>(lo tuyo)</small>' : '') + '</span><b class="mono">' + euro(b.total) + '</b></div>' +
      table(['572 · Bancos (lo que salió de tu cuenta)', '€'], brows, ['Total salido del banco', euro(b.total)]) +
      (bc ? '<p class="rep__note">Comparado con tu banco el ' + esc(fmtWhen(bc.ts)) + ': el banco decía ' + euro(bc.eur) + ' y lo apuntado ' + euro(bc.app) + (Math.abs(bc.eur - bc.app) < 0.5 || bc.fixed ? ' → cuadra.' : Math.abs(bc.eur - bc.app) <= (bc.tol || b.tol) ? ' → cuadra salvo ' + euro(Math.abs(bc.eur - bc.app)) + ' de cambio.' : ' → diferencia de ' + euro(Math.abs(bc.eur - bc.app)) + '.') + '</p>' : '');
    if (c.active) {
      const crows = [['Entra · 🏧 sacado o cambiado (' + c.nBuys + ')', yen(c.buysYen)]];
      if (c.settIn) crows.push(['Entra · ↔️ te pagaron en efectivo', yen(c.settIn)]);
      if (c.adj.pos) crows.push(['Entra · ➕ ajustes', yen(c.adj.pos)]);
      crows.push(['Sale · 💴 gastos en efectivo (' + c.nSpent + ')', '−' + yen(c.spent)]);
      if (c.toSuica) crows.push(['Sale · 🚃 recargas de la Suica', '−' + yen(c.toSuica)]);
      if (c.settOut) crows.push(['Sale · ↔️ pagaste a otros', '−' + yen(c.settOut)]);
      if (c.adj.neg) crows.push(['Sale · ➖ ajustes', '−' + yen(c.adj.neg)]);
      if (c.kept) crows.push(['Sale · 📦 guardado para el próximo viaje (no es gasto)', '−' + yen(c.kept) + (R ? ' <small>≈ ' + euro(c.kept / R) + '</small>' : '')]);
      cuad += table(['570 · Caja (tu efectivo)', '¥'], crows, ['Deberías llevar', yen(c.balance) + (R ? ' <small>≈ ' + euro(c.balance / R) + '</small>' : '')]) +
        (cc ? '<p class="rep__note">Último arqueo (' + esc(fmtWhen(cc.ts)) + '): contaste ' + yen(cc.real) + ' y la app decía ' + yen(cc.app) + (cc.real === cc.app || cc.fixed ? ' → cuadra.' : ' → ' + (cc.real < cc.app ? 'faltaban ' : 'sobraban ') + yen(Math.abs(cc.real - cc.app)) + '.') + '</p>' : '');
    }
    const sp = d.spend, srows = [['💳 Tarjeta y móvil', euro(sp.card)], ['💴 Efectivo (' + yen(c.spent) + ')', sp.cash === null ? '—' : euro(sp.cash)]];
    if (d.suica.spent) srows.push(['🚃 Suica (' + yen(d.suica.spent) + ')', sp.ic === null ? '—' : euro(sp.ic)]);
    if (sp.nOther) srows.push(['• Otras formas de pago', euro(sp.other)]);
    if (sp.nNone) srows.push(['❓ Sin forma de pago', euro(sp.none)]);
    cuad += table(['Gasto total en € ' + (d.me.multi ? '(lo tuyo)' : ''), '€'], srows, ['Total gastado', euro(sp.total)]);
    html += sec('Cuadre: banco y caja', cuad, (d.me.multi ? 'Sólo lo tuyo: lo que pagaste tú (y lo que no tiene «quién pagó»). ' : '') + 'Los yenes, al cambio de la app' + (R ? ' (1 € = ' + rateTxt(R) + ' ¥)' : '') + '; lo que salió del banco por el efectivo es lo que te cobraron.');

    // Retiradas de efectivo y cambios.
    const atm = moveItems(d).filter((x) => x.k === 'atm').sort((a, b) => a.date.localeCompare(b.date) || a.ts - b.ts);
    if (atm.length) {
      const ay = atm.reduce((a, x) => a + x.yen, 0), we = atm.filter((x) => x.eur), ae = we.reduce((a, x) => a + x.eur, 0), wy = we.reduce((a, x) => a + x.yen, 0);
      html += sec('Retiradas de efectivo y cambios', table(['Fecha · nota', '¥', 'Te costó', '1 € ='], atm.map((x) => [esc(U.fmtShort(x.date)) + ' · ' + esc(x.title), yen(x.yen), x.eur ? euro(x.eur) : '—', x.eur ? rateTxt(x.yen / x.eur) + ' ¥' : '—']),
        ['Total (' + atm.length + ')', yen(ay), we.length ? euro(ae) : '—', we.length ? rateTxt(wy / ae) + ' ¥' : '—']), we.length < atm.length ? (atm.length - we.length) + ' sin «Te costó (€)» apuntado.' : '');
    }
    // Día a día (sólo los días del viaje).
    if (dayKeys.length) {
      const dayCity = {};
      S.sortedDays().forEach((x) => { if (x.cityId && s.cities[x.cityId]) dayCity[x.date] = s.cities[x.cityId].name; });
      html += sec('Día a día', table(['Día', 'Ciudad', '¥', '€'], dayKeys.map((k) => Object.assign([esc(U.fmtDay(k)) + (k === top ? ' <small>💸 el más caro</small>' : ''), esc(dayCity[k] || '—'), m(byDay[k]), mE(byDay[k])], { cls: k === top ? 'is-top' : '' })),
        ['Total en el viaje', '', m(tripTot), mE(tripTot)], 'rep__t--days'));
    }
    html += '<footer class="book__foot">Japón Travel · informe del ' + esc(U.fmtShort(t.now.date)) + (rates && rates.date ? ' · tipo de cambio del ' + esc(U.fmtShort(rates.date)) : '') + '</footer></article>';
    return { html: html };
  };
  const nDaysTxt = (n) => n + (n === 1 ? ' día' : ' días');

  /* ── Hoja de una persona (v1.33.0): sólo sus gastos, su parte y lo que debe o le deben.
     En texto (WhatsApp, Telegram…) o para imprimir / guardar en PDF (#/sheet/<id>). ── */
  function personSheet(pid) {
    const s = S.get(), main = s.trip.mainCurrency, rates = SV.rates(), p = s.travelers[pid];
    if (!p) return null;
    const ids = Object.keys(s.travelers), all = Object.values(s.expenses), toMain = (v, cur) => U.convert(v, cur || main, main, rates);
    const r = L.balances(all, ids, (e) => toMain(e.amount, e.currency), Object.values(s.settlements || {}).map((x) => ({ fromId: x.fromId, toId: x.toId, value: toMain(x.amount, x.currency) })));
    const me = r.list.find((x) => x.id === pid) || { paid: 0, share: 0, sent: 0, got: 0, balance: 0 };
    const name = (id) => (s.travelers[id] || { name: '?' }).name;
    // Sus gastos: los que pagó o en los que tiene parte (los que no tienen «quién pagó» no cuentan, como en el Reparto).
    const rows = all.filter((e) => e.paidById && s.travelers[e.paidById] && (e.paidById === pid || shareOf(e, pid) > 0)).sort(C.expCompare).map(function (e) {
      const n = partsOf(e).length, total = toMain(e.amount, e.currency), share = toMain(shareOf(e, pid), e.currency);
      return { e: e, n: n, total: total, share: share || 0, paidBy: e.paidById, mine: e.paidById === pid, eff: (e.paidById === pid ? total || 0 : 0) - (share || 0) };
    });
    const setts = Object.values(s.settlements || {}).filter((x) => x.fromId === pid || x.toId === pid).sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    const owes = r.transfers.filter((x) => x.from === pid), owed = r.transfers.filter((x) => x.to === pid);
    return { p: p, main: main, me: me, rows: rows, setts: setts, owes: owes, owed: owed, name: name, rates: rates };
  }
  const mainEur = (v, main, rates) => (main === 'EUR' ? v : U.convert(v, main, 'EUR', rates));
  function personSheetText(pid) {
    const h = personSheet(pid);
    if (!h) return '';
    const s = S.get(), main = h.main, nm = h.p.name;
    const m = (v) => U.money(Math.round(v), main) + (main !== 'EUR' && mainEur(v, main, h.rates) !== null ? ' (' + euro(mainEur(v, main, h.rates)) + ')' : '');
    const L1 = ['🧾 Cuentas de ' + nm + ' · ' + s.trip.name + ' · ' + U.fmtShort(S.today().now.date), '',
      '💳 Ha pagado: ' + m(h.me.paid), '🧾 Su parte de los gastos: ' + m(h.me.share), ''];
    L1.push('Sus gastos (' + h.rows.length + '):');
    h.rows.forEach(function (x) {
      const e = x.e, what = e.description || (D.EXPENSE[e.category] || ['Gasto'])[0];
      L1.push('• ' + U.fmtShort(e.date) + ' · ' + what + ' · ' + U.money(e.amount, e.currency) + (x.n > 1 ? ' entre ' + x.n + ' → su parte ' + U.money(Math.round(x.share), main) : x.share ? ' (todo suyo)' : ' (para otros)') +
        ' · pagó ' + (x.mine ? nm : h.name(x.paidBy)));
    });
    if (h.setts.length) {
      L1.push('', 'Pagos entre vosotros:');
      h.setts.forEach((x) => L1.push('• ' + U.fmtShort(x.date) + ' · ' + h.name(x.fromId) + ' → ' + h.name(x.toId) + ' ' + U.money(x.amount, x.currency || main) + (x.method === 'cash' ? ' (efectivo)' : x.method === 'transfer' ? ' (transferencia)' : '')));
    }
    L1.push('');
    if (h.owes.length) h.owes.forEach((x) => L1.push('➡️ ' + nm + ' paga a ' + h.name(x.to) + ' ' + m(x.amount)));
    else if (h.owed.length) h.owed.forEach((x) => L1.push('⬅️ ' + h.name(x.from) + ' paga a ' + nm + ' ' + m(x.amount)));
    else L1.push('✅ ' + nm + ' está en paz: no debe nada ni le deben.');
    return L1.join('\n');
  }
  A.personShare = function (el) {
    const pid = el.dataset.id, p = S.get().travelers[pid];
    if (!p) return;
    UI.menu(p.name + ': sus cuentas', [
      { icon: 'share', label: 'Enviar en texto (WhatsApp…)', run: async function () { const res = await SV.share(personSheetText(pid), 'Cuentas de ' + p.name); if (res === 'copied') UI.toast('Copiado: pégalo en WhatsApp'); } },
      { icon: 'download', label: 'Ver para imprimir o PDF', run: () => JT.go('sheet/' + pid) }
    ]);
  };
  V.personSheet = function (params) {
    const h = personSheet(params.id);
    if (!h) return { html: UI.header({ title: 'Persona no encontrada', back: true }) + UI.empty('👤', 'Esta persona ya no está en el viaje') };
    const s = S.get(), main = h.main, nm = esc(h.p.name), rates = h.rates;
    const m = (v) => U.money(Math.round(v), main), mE = (v) => { const x = mainEur(v, main, rates); return x === null ? '—' : euro(x); };
    const kpi = (label, v, sub, cls) => '<div class="rep__kpi' + (cls ? ' ' + cls : '') + '"><small>' + label + '</small><b class="mono">' + v + '</b>' + (sub ? '<span>' + sub + '</span>' : '') + '</div>';
    const res = h.owes.length ? h.owes.map((x) => nm + ' paga a ' + esc(h.name(x.to)) + ' <b class="mono">' + m(x.amount) + '</b> (' + mE(x.amount) + ')').join(' · ')
      : h.owed.length ? h.owed.map((x) => esc(h.name(x.from)) + ' paga a ' + nm + ' <b class="mono">' + m(x.amount) + '</b> (' + mE(x.amount) + ')').join(' · ') : '✅ En paz: no debe nada ni le deben.';
    let html = UI.header({ back: true, title: 'Cuentas de ' + h.p.name, subtitle: s.trip.name }) +
      '<div class="book__actions stack-sm">' + UI.btn('Imprimir o guardar en PDF', { icon: 'download', block: true, data: { act: 'printBook' } }) +
      UI.btn('Enviar en texto', { icon: 'share', block: true, variant: 'secondary', data: { act: 'personShareText', id: h.p.id } }) + '</div>' +
      '<article class="book rep" data-noeur><header class="rep__cover"><h1 class="book__title">Cuentas de ' + nm + '</h1><p class="book__dates">' + esc(s.trip.name) + ' · ' + esc(U.fmtShort(S.today().now.date)) + '</p>' +
      '<div class="rep__kpis">' + kpi('💳 Ha pagado', m(h.me.paid), mE(h.me.paid)) + kpi('🧾 Su parte', m(h.me.share), mE(h.me.share)) +
      kpi(h.me.balance > 0.5 ? '⬅️ Le deben' : h.me.balance < -0.5 ? '➡️ Debe' : '✅ En paz', Math.abs(h.me.balance) < 0.5 ? '—' : m(Math.abs(h.me.balance)), Math.abs(h.me.balance) < 0.5 ? '' : mE(Math.abs(h.me.balance)), 'is-bank') + '</div>' +
      '<p class="rep__res">' + res + '</p></header>';
    const th = ['Gasto', 'Total', 'Su parte', 'De más'];
    html += '<section class="book__sec rep__sec"><h2>Sus gastos (' + h.rows.length + ')</h2>' + (h.rows.length ? '<table class="rep__t rep__t--sheet"><thead><tr>' + th.map((x, i) => '<th' + (i ? ' class="num"' : '') + '>' + x + '</th>').join('') + '</tr></thead><tbody>' +
      h.rows.map((x) => '<tr><td>' + esc(x.e.description || (D.EXPENSE[x.e.category] || ['Gasto'])[0]) + '<small class="block">' + esc(U.fmtShort(x.e.date)) + ' · pagó ' + esc(x.mine ? h.p.name : h.name(x.paidBy)) + (x.n > 1 ? ' · entre ' + x.n : '') + '</small></td>' +
        '<td class="num">' + U.money(x.e.amount, x.e.currency) + '</td><td class="num">' + (x.share ? m(x.share) : '—') + '</td><td class="num">' + (Math.abs(x.eff) < 0.5 ? '—' : (x.eff > 0 ? '+' : '−') + m(Math.abs(x.eff))) + '</td></tr>').join('') +
      '</tbody><tfoot><tr><td>Total <small class="block">pagado por ' + nm + ': ' + m(h.me.paid) + '</small></td><td class="num"></td><td class="num">' + m(h.me.share) + '</td><td class="num">' + ((h.me.paid - h.me.share) >= 0 ? '+' : '−') + m(Math.abs(h.me.paid - h.me.share)) + '</td></tr></tfoot></table>' : '<p class="muted">Sin gastos.</p>') +
      '<p class="rep__note">«De más»: lo que pagó menos su parte (+ adelantó por otros, − otros pagaron por ' + nm + '). Los gastos sin «quién pagó» no cuentan.</p></section>';
    if (h.setts.length) html += '<section class="book__sec rep__sec"><h2>Pagos entre vosotros</h2><table class="rep__t"><thead><tr><th>Día</th><th>De → a</th><th class="num">Importe</th></tr></thead><tbody>' +
      h.setts.map((x) => '<tr><td>' + esc(U.fmtShort(x.date)) + '</td><td>' + esc(h.name(x.fromId) + ' → ' + h.name(x.toId)) + (x.method === 'cash' ? ' <small>efectivo</small>' : x.method === 'transfer' ? ' <small>transferencia</small>' : '') + '</td><td class="num">' + U.money(x.amount, x.currency || main) + '</td></tr>').join('') + '</tbody></table></section>';
    html += '<section class="book__sec rep__sec"><h2>Resultado</h2><table class="rep__t"><tbody>' +
      '<tr><td>Ha pagado de más (o de menos)</td><td class="num">' + ((h.me.paid - h.me.share) >= 0 ? '+' : '−') + m(Math.abs(h.me.paid - h.me.share)) + '</td></tr>' +
      (h.me.sent >= 0.5 ? '<tr><td>Ya ha dado a otros</td><td class="num">+' + m(h.me.sent) + '</td></tr>' : '') + (h.me.got >= 0.5 ? '<tr><td>Ya le han dado</td><td class="num">−' + m(h.me.got) + '</td></tr>' : '') +
      '</tbody><tfoot><tr><td>' + (h.me.balance > 0.5 ? 'Le deben' : h.me.balance < -0.5 ? 'Debe' : 'En paz') + '</td><td class="num">' + (Math.abs(h.me.balance) < 0.5 ? '—' : m(Math.abs(h.me.balance)) + ' · ' + mE(Math.abs(h.me.balance))) + '</td></tr></tfoot></table><p class="rep__res">' + res + '</p></section>' +
      '<footer class="book__foot">Japón Travel · cuentas del ' + esc(U.fmtShort(S.today().now.date)) + (rates && rates.date ? ' · tipo de cambio del ' + esc(U.fmtShort(rates.date)) : '') + '</footer></article>';
    return { html: html };
  };
  A.personShareText = async function (el) { const p = S.get().travelers[el.dataset.id]; if (!p) return; const res = await SV.share(personSheetText(p.id), 'Cuentas de ' + p.name); if (res === 'copied') UI.toast('Copiado: pégalo en WhatsApp'); };
  C.personSheetText = personSheetText;

  A.cuadreSaveCount = function (el) {
    const i = document.getElementById((el && el.dataset && el.dataset.in) || 'cqIn'), v = i ? U.parseAmount(i.value) : null;
    if (v === null) return UI.toast('Escribe cuánto efectivo llevas');
    const wi = walletInfo('cash'), bal = wi.balance;
    S.setSettings({ cashCount: { real: Math.round(v), app: bal, kept: wi.kept, ts: Date.now() } });
    UI.toast(Math.round(v) === bal ? 'Arqueo guardado: la caja cuadra' : 'Arqueo guardado: hay un descuadre de ' + yen(Math.abs(Math.round(v) - bal)));
  };
  /** Apunta la diferencia del arqueo: si falta dinero, un gasto en efectivo sin justificar; si sobra, una entrada. */
  A.cuadreFixCount = function (el) {
    const i = document.getElementById((el && el.dataset && el.dataset.in) || 'cqIn'), v = i ? U.parseAmount(i.value) : null;
    if (v === null) return UI.toast('Escribe cuánto efectivo llevas');
    if (S.guard()) return;
    const wi = walletInfo('cash'), real = Math.round(v), bal = wi.balance, diff = real - bal, t = S.today(), me = meInfo().me;
    if (!diff) return A.cuadreSaveCount(el);
    if (diff < 0) S.create('expenses', { amount: -diff, currency: 'JPY', category: 'other', paymentMethod: 'cash', description: 'Gastos en efectivo sin apuntar', notes: 'Diferencia del arqueo de caja', date: t.now.date, moment: C.momentAt(t.now.minutes),
      cityId: t.phase === 'during' && t.city ? t.city.id : undefined, paidById: me && me.id, splitWithIds: me ? [me.id] : [] });
    else S.create('cashMoves', { kind: 'adjust', amount: diff, date: t.now.date, note: 'Arqueo: dinero sin apuntar' });
    S.setSettings({ cashCount: { real: real, app: bal, kept: wi.kept, ts: Date.now(), fixed: true } });
    UI.toast((diff < 0 ? 'Gasto sin justificar de ' + yen(-diff) : 'Entrada de ' + yen(diff)) + ' apuntada · la caja cuadra');
  };
  A.cuadreSaveBank = function (el) {
    const i = document.getElementById((el && el.dataset && el.dataset.in) || 'cbIn'), v = i ? U.parseAmount(i.value) : null;
    if (v === null) return UI.toast('Escribe lo que dice tu banco');
    const bk = cuadreData().bank, app = Math.round(bk.total * 100) / 100;
    S.setSettings({ bankCheck: { eur: v, app: app, tol: Math.round(bk.tol * 100) / 100, ts: Date.now() } });
    UI.toast(Math.abs(v - app) < 0.5 ? 'Guardado: cuadra con tu banco' : 'Guardado: diferencia de ' + euro(Math.abs(v - app)));
  };
  /** La diferencia con el banco (cuando el banco dice más) se apunta como comisiones pagadas con tarjeta. */
  A.cuadreBankFee = function (el) {
    const i = document.getElementById((el && el.dataset && el.dataset.in) || 'cbIn'), v = i ? U.parseAmount(i.value) : null;
    if (v === null) return;
    const app = Math.round(cuadreData().bank.total * 100) / 100, diff = Math.round((v - app) * 100) / 100, t = S.today(), me = meInfo().me;
    if (diff < 0.5) return A.cuadreSaveBank(el);
    if (S.guard()) return;
    S.create('expenses', { amount: diff, currency: 'EUR', category: 'other', paymentMethod: 'card', description: 'Comisiones y cambio del banco', notes: 'Diferencia con el banco', date: t.now.date, moment: C.momentAt(t.now.minutes),
      paidById: me && me.id, splitWithIds: me ? [me.id] : [] });
    S.setSettings({ bankCheck: { eur: v, app: app, tol: 1, ts: Date.now(), fixed: true } });
    UI.toast('Comisiones de ' + euro(diff) + ' apuntadas · el banco cuadra');
  };

  /** Lo que te llevas a casa (v1.35.0): yenes en efectivo o saldo de la Suica «guardado para el próximo viaje».
      Sale de la cartera (la caja queda a 0) pero no es un gasto; se ve su valor en € al cambio de la app. */
  F.keepMoney = function (w, id) {
    const cfg = WALLETS[w], s = S.get(), m = id ? (s[cfg.coll] || {})[id] : null, t = S.today(), x = walletInfo(w);
    const max = x.balance + (m ? Number(m.amount) || 0 : 0), R = cuadreData().cashRate;
    const welcome = w === 'ic' && x.welcome;
    const body = '<form id="fKeep" class="stack" novalidate>' +
      '<p class="muted small">' + (w === 'ic' ? 'El saldo que se queda en la ' + esc(x.name) + ' para usarla en el próximo viaje.' : 'Los yenes que te llevas a casa para el próximo viaje.') +
      ' Salen de la ' + (w === 'ic' ? 'tarjeta' : 'caja') + ', pero <b>no cuentan como gasto</b>.</p>' +
      (welcome ? '<p class="small warn">⚠️ La Welcome Suica caduca a los 28 días de comprarla: ese saldo no te servirá en otro viaje. Mejor gástalo o ajústalo al saldo real.</p>' : '') +
      '<label class="field"><span class="field__label">' + (w === 'ic' ? 'Saldo que guardas (¥)' : 'Yenes que te llevas (¥)') + '</span><input class="input input--lg" name="amount" inputmode="numeric" placeholder="0" value="' + esc(m ? String(m.amount) : max > 0 ? String(max) : '') + '" autocomplete="off">' +
      '<span class="field__hint" id="keepEur"></span></label>' +
      UI.field('Fecha', UI.input('date', m ? m.date : t.now.date, { type: 'date' })) +
      UI.field('Nota', UI.input('note', m ? m.note || '' : '', { placeholder: w === 'ic' ? 'p.ej. En la funda del pasaporte' : 'p.ej. En el sobre de Japón' }), { optional: true }) +
      '<p class="error" hidden></p></form>';
    const close = UI.sheet({
      title: m ? 'Editar lo guardado' : '📦 Guardar para el próximo viaje',
      body: body,
      footer: '<div class="row">' + (m ? UI.btn('Eliminar', { variant: 'danger', icon: 'trash', data: { del: '1' } }) : '') + UI.btn('Guardar', { type: 'submit', form: 'fKeep', block: true }) + '</div>',
      onMount: function (root) {
        const form = root.querySelector('#fKeep'), out = root.querySelector('#keepEur');
        const show = function () {
          const v = U.parseAmount(form.amount.value);
          out.textContent = (v && R ? '≈ ' + euro(v / R) + ' al cambio de la app (1 € = ' + rateTxt(R) + ' ¥). ' : '') + 'Según la app te quedan ' + yen(max) + '.';
        };
        form.addEventListener('input', show);
        show();
        const del = root.querySelector('[data-del]');
        if (del) del.addEventListener('click', () => { close(); C.delUndo(cfg.coll, m.id, 'Quitado de lo guardado · ' + yen(m.amount)); });
        form.addEventListener('submit', function (ev) {
          ev.preventDefault();
          const f = UI.formData(form), err = form.querySelector('.error'), v = U.parseAmount(f.amount), amount = v ? Math.round(v) : 0;
          const problem = !amount || amount < 0 ? 'Introduce un importe' : amount > max ? 'Según la app sólo te quedan ' + yen(max) + '. Si llevas más, haz antes el arqueo (cuenta lo que llevas).' : !U.isISODate(f.date) ? 'Fecha no válida' : '';
          if (problem) { err.textContent = problem; err.hidden = false; return; }
          const data = { kind: 'keep', amount: amount, date: f.date, note: f.note || undefined };
          if (m) S.update(cfg.coll, m.id, data); else if (!S.create(cfg.coll, data)) return;
          close();
          UI.toast('📦 ' + yen(amount) + (R ? ' (≈ ' + euro(amount / R) + ')' : '') + ' guardados para el próximo viaje · ' + x.name + ' ' + yen(walletInfo(w).balance));
        });
      }
    });
  };
  A.keepMoney = (el) => F.keepMoney(el.dataset.w || 'cash');
  C.countOut = countOut;
  C.bankOut = bankOut;
  C.rateTxt = rateTxt;
  C.fmtWhen = fmtWhen;

  A.wallet = (el) => walletSheet(el.dataset.w || 'ic');
  A.walletIn = (el) => F.walletMove(el.dataset.w || 'ic');
  // Nombres de la v1.15.0 (por si quedó algún botón con ellos).
  A.suica = () => walletSheet('ic');
  A.suicaTopup = () => F.walletMove('ic');
  A.suicaAdjust = () => walletAdjust('ic');

  A.newExpense = (el) => F.expense(null, { paymentMethod: el.dataset.pay, date: el.dataset.date, cityId: el.dataset.city, placeName: el.dataset.place, activityId: el.dataset.activity });
  /* Los gastos de días anteriores se abren bloqueados (para no cambiarlos sin querer): se ve todo el detalle
     y «Editar» los desbloquea. Al guardar vuelven a quedar bloqueados. Los de hoy se editan directamente. */
  A.editExpense = function (el) {
    const e = S.get().expenses[el.dataset.id];
    if (!e) return;
    if (e.date < S.today().now.date && !el.dataset.unlock) return expenseView(e.id);
    F.expense(e.id);
  };
  function expenseView(id) {
    const s = S.get(), e = s.expenses[id], main = s.trip.mainCurrency;
    const c = D.EXPENSE[e.category] || ['Gasto', '•'], pay = e.paymentMethod && D.PAYMENT[e.paymentMethod], city = e.cityId && s.cities[e.cityId];
    const multi = Object.keys(s.travelers).length > 1, parts = (e.splitWithIds || []).filter((x) => s.travelers[x]);
    const v = e.currency !== main ? U.convert(e.amount, e.currency, main, SV.rates()) : null;
    const row = (k, val) => (val ? '<div class="xv__row"><span class="muted">' + k + '</span><span>' + val + '</span></div>' : '');
    const body = '<div class="stack">' +
      '<div class="xv__head"><span class="exp__emoji" style="background:color-mix(in srgb, ' + C.catColor(e.category) + ' 18%, transparent)" aria-hidden="true">' + c[1] + '</span>' +
        '<div class="grow"><strong class="xv__title">' + esc(e.description || c[0]) + '</strong><small class="muted block">' + esc(U.fmtLong(e.date) + (D.MOMENT[e.moment] ? ' · ' + D.MOMENT[e.moment][1] + ' ' + D.MOMENT[e.moment][0].toLowerCase() : '')) + '</small></div></div>' +
      '<div class="xv__amt mono">' + U.money(e.amount, e.currency) + (v !== null ? '<small class="muted block" data-noeur>≈ ' + U.money(v, main) + '</small>' : '') + '</div>' +
      '<div class="xv__rows">' + row('Categoría', esc(c[1] + ' ' + c[0])) + row('Pagado con', pay ? esc(pay[1] + ' ' + pay[0]) : '') + row('Ciudad', city ? esc(city.name) : '') + row('Lugar', e.placeName ? esc(e.placeName) : '') +
        row('Pagó', multi && e.paidById && s.travelers[e.paidById] ? esc(s.travelers[e.paidById].name) : '') +
        row('Para quién', multi && parts.length ? parts.map((x) => esc(s.travelers[x].name) + ' <span class="mono">' + U.money(e.amount / parts.length, e.currency) + '</span>').join('<br>') : '') +
        row('Tax free', e.taxFree ? '🛍️ Sí' : '') + row('Notas', e.notes ? '<span class="pre">' + esc(e.notes) + '</span>' : '') +
        (function () { const cv = coveredOf(e); return cv ? row('Te lo han pagado', '💝 ' + (cv.full ? 'Todo' : U.money(cv.amount, e.currency)) + (cv.from ? ' · ' + esc(cv.from) : '')) : ''; })() + '</div>' +
      '<div class="row row--center">' + UI.btn('💝 Me lo han pagado', { size: 'sm', variant: 'ghost', data: { act: 'newRefund', exp: e.id } }) + '</div>' +
      '<p class="xv__lock small muted">🔒 Es de un día anterior: está bloqueado para no cambiarlo sin querer.</p></div>';
    const close = UI.sheet({
      title: 'Gasto', body: body,
      footer: '<div class="row">' + UI.btn('Duplicar', { icon: 'copy', variant: 'secondary', data: { xv: 'dup' } }) + UI.btn('Editar', { icon: 'lock', block: true, data: { xv: 'edit' } }) + '</div>',
      onMount: function (root) {
        root.querySelectorAll('[data-xv]').forEach((b) => b.addEventListener('click', function () {
          close();
          if (b.dataset.xv === 'edit') F.expense(id);
          else { const d = Object.assign({}, e); delete d.id; delete d.isSample; d.date = S.today().now.date; const nid = S.create('expenses', d); UI.toast('Duplicado para hoy', { label: 'Deshacer', run: () => S.remove('expenses', nid) }); }
        }));
      }
    });
  }
})();
