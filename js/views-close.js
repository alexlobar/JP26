/* ============================================================
   views-close.js — Cerrar el viaje (v1.35.0):
   el cierre paso a paso (arqueo final, lo que te llevas a casa,
   Suica, deudas, banco y tipo de cambio fijo), presupuesto frente
   a lo real, la copia final con el viaje archivado (sólo lectura)
   y el pack final para imprimir o guardar en PDF.
   ============================================================ */
(function () {
  'use strict';

  const U = JT.utils, D = JT.data, S = JT.store, L = JT.logic, UI = JT.ui, C = JT.cards, SV = JT.services;
  const esc = U.esc;
  const V = JT.views, A = JT.actions;

  const yen = (v) => U.money(Math.round(v), 'JPY');
  const euro = (v) => U.money(Math.round(v * 100) / 100, 'EUR');
  const fmtDate = (ts) => { const d = new Date(ts); return d.getDate() + '/' + (d.getMonth() + 1) + '/' + d.getFullYear(); };

  /* ── Presupuesto frente a lo real ──────────────────────────── */

  /** Lo gastado (de todos, como el presupuesto de Gastos) frente al presupuesto total y al de cada ciudad.
      Por categoría no hay presupuesto en la app: sólo lo real, su peso y la media por día. */
  function budgetData() {
    const s = S.get(), main = s.trip.mainCurrency, rates = SV.rates(), all = Object.values(s.expenses);
    const toMain = (e) => U.convert(e.amount, e.currency, main, rates);
    const tot = C.moneySum(all), days = S.sortedDays(), daysIn = {};
    days.forEach((x) => { if (x.cityId) daysIn[x.cityId] = (daysIn[x.cityId] || 0) + 1; });
    const route = days.map((x) => x.cityId).filter((v, i, a) => v && s.cities[v] && a.indexOf(v) === i);
    const byCity = {}, byCat = {};
    all.forEach(function (e) {
      const v = toMain(e);
      if (v === null) return;
      const ck = e.cityId && s.cities[e.cityId] ? e.cityId : '';
      byCity[ck] = (byCity[ck] || 0) + v;
      const k = D.EXPENSE[e.category] ? e.category : 'other';
      (byCat[k] = byCat[k] || { v: 0, n: 0 }).v += v;
      byCat[k].n++;
    });
    const ids = route.concat(Object.keys(s.cities).filter((id) => route.indexOf(id) < 0 && (byCity[id] || Number(s.cities[id].budget) > 0)));
    const cities = ids.map((id) => ({ id: id, c: s.cities[id], spent: byCity[id] || 0, budget: Number(s.cities[id].budget) || 0, days: daysIn[id] || 0 }));
    const cats = Object.keys(byCat).map((k) => ({ k: k, v: byCat[k].v, n: byCat[k].n })).filter((x) => x.v > 0.004).sort((a, b) => b.v - a.v);
    return {
      main: main, rates: rates, T: tot.total, extra: tot.extra, budget: Number(s.trip.totalBudget) || 0, cities: cities, noCity: byCity[''] || 0, cats: cats,
      nDays: days.length || 1, multi: Object.keys(s.travelers).length > 1, withBudget: cities.filter((x) => x.budget > 0)
    };
  }
  function moneyFns(b) {
    const m = (v) => U.money(Math.round(v), b.main);
    const mE = (v) => { const e = b.main === 'EUR' ? v : U.convert(v, b.main, 'EUR', b.rates); return e === null || b.main === 'EUR' ? '' : euro(e); };
    return { m: m, mE: mE };
  }
  /** «Te sobraron 12.000 ¥ (8 %)» o «Te pasaste…», con su tono. */
  function diffTxt(budget, spent, m) {
    const d = budget - spent, pct = budget > 0 ? Math.round((Math.abs(d) / budget) * 100) : 0;
    if (Math.abs(d) < 0.5) return ['Justo lo previsto', 'muted'];
    return d > 0 ? ['Te sobraron ' + m(d) + ' (' + pct + ' %)', 'success'] : ['Te pasaste ' + m(-d) + ' (' + pct + ' % más)', 'accent'];
  }

  function budgetHtml() {
    const b = budgetData(), f = moneyFns(b), m = f.m, mE = f.mE;
    const sub = (t) => '<small class="muted block">' + t + '</small>';
    let h = '';
    // Total
    if (b.budget) {
      const r = diffTxt(b.budget, b.T, m);
      h += UI.card('<div class="bud__top"><span>💰 Presupuesto del viaje</span><b class="mono">' + m(b.budget) + '</b></div>' +
        UI.progress(b.T / b.budget, b.T > b.budget ? 'accent' : 'info') +
        '<div class="bud__row"><span class="grow">🧾 Gastado' + (b.multi ? ' entre todos' : '') + sub(C.pctText(b.T, b.budget) + ' del presupuesto') + '</span><span class="bud__v"><b class="mono">' + m(b.T) + '</b>' + (mE(b.T) ? '<small class="muted">' + mE(b.T) + '</small>' : '') + '</span></div>' +
        '<p class="bud__res is-' + r[1] + '">' + (r[1] === 'success' ? '✅ ' : r[1] === 'accent' ? '⚠️ ' : '') + esc(r[0]) + (mE(Math.abs(b.budget - b.T)) && Math.abs(b.budget - b.T) >= 0.5 ? ' · ' + mE(Math.abs(b.budget - b.T)) : '') + '</p>', { cls: 'stack-sm bud' });
    } else {
      h += UI.card('<div class="bud__row"><span class="grow">🧾 Gastado' + (b.multi ? ' entre todos' : '') + sub('No pusiste presupuesto total: no hay con qué comparar (se pone en Ajustes → Viaje).') + '</span><span class="bud__v"><b class="mono">' + m(b.T) + '</b>' + (mE(b.T) ? '<small class="muted">' + mE(b.T) + '</small>' : '') + '</span></div>', { cls: 'stack-sm bud' });
    }
    // Por ciudad
    if (b.cities.length) {
      h += '<h3 class="bud__h">Por ciudad</h3>' + UI.card(b.cities.map(function (x) {
        const r = x.budget ? diffTxt(x.budget, x.spent, m) : null;
        return '<div class="bud__row"><i class="rep__dot" style="background:' + esc(x.c.color || 'var(--t-teal)') + '"></i><span class="grow">' + esc(x.c.name) +
          sub((x.days ? x.days + (x.days === 1 ? ' día' : ' días') + ' · ' + m(x.spent / x.days) + '/día' : 'sin días en la ruta') + (r ? ' · <span class="' + r[1] + '">' + esc(r[0]) + '</span>' : ' · sin presupuesto')) +
          (x.budget ? UI.progress(x.spent / x.budget, x.spent > x.budget ? 'accent' : 'info') : '') + '</span>' +
          '<span class="bud__v"><b class="mono">' + m(x.spent) + '</b><small class="muted">' + (x.budget ? 'de ' + m(x.budget) : mE(x.spent)) + '</small></span></div>';
      }).join('') + (b.noCity >= 0.5 ? '<div class="bud__row"><i class="rep__dot" style="background:var(--t-slate)"></i><span class="grow">Sin ciudad' + sub('vuelos, seguro, reservas de antes…') + '</span><span class="bud__v"><b class="mono">' + m(b.noCity) + '</b><small class="muted">' + mE(b.noCity) + '</small></span></div>' : ''), { cls: 'stack-sm bud' }) +
        (b.withBudget.length ? '' : '<small class="faint">Ninguna ciudad tiene presupuesto: se ve lo gastado y la media por día (el presupuesto se pone en cada ciudad).</small>');
    }
    // Por categoría (sin presupuesto: lo real)
    if (b.cats.length) {
      h += '<h3 class="bud__h">Por categoría</h3>' + UI.card(b.cats.map(function (x) {
        const c = D.EXPENSE[x.k] || ['Otros', '•'];
        return '<button type="button" class="bud__row bud__row--tap" data-act="expFilterSet" data-f="category=' + esc(x.k) + '"><i class="rep__dot" style="background:' + (C.catColor ? C.catColor(x.k) : 'var(--t-slate)') + '"></i><span class="grow">' + c[1] + ' ' + esc(c[0]) +
          sub(x.n + (x.n === 1 ? ' gasto' : ' gastos') + ' · ' + C.pctText(x.v, b.T) + ' del total · ' + m(x.v / b.nDays) + '/día') + '</span><span class="bud__v"><b class="mono">' + m(x.v) + '</b><small class="muted">' + mE(x.v) + '</small></span></button>';
      }).join(''), { cls: 'stack-sm bud' }) +
        '<small class="faint">En la app no hay presupuesto por categoría, así que aquí ves lo real: cuánto, qué parte del total y la media por día (' + b.nDays + ' días de viaje). Toca una para ver sus gastos.</small>';
    }
    if (b.extra) h += '<small class="warn">Sin convertir (falta el tipo de cambio): ' + esc(b.extra) + '</small>';
    return '<div class="stack-sm" data-noeur>' + h + '</div>';
  }
  C.budgetHtml = budgetHtml;

  /** Para el informe de gastos: una tabla con el presupuesto total y el de cada ciudad (si los hay). */
  C.budgetReport = function (o) {
    const b = budgetData();
    if (!b.budget && !b.withBudget.length) return '';
    const f = moneyFns(b), m = f.m, mE = f.mE;
    const row = (label, budget, spent) => { const r = diffTxt(budget, spent, m); return [label, m(budget), m(spent) + (mE(spent) ? ' <small>' + mE(spent) + '</small>' : ''), '<span class="' + r[1] + '">' + esc(r[0]) + '</span>']; };
    const rows = [];
    if (b.budget) rows.push(row('<b>Todo el viaje</b>', b.budget, b.T));
    b.withBudget.forEach((x) => rows.push(row('<i class="rep__dot" style="background:' + esc(x.c.color || 'var(--t-teal)') + '"></i>' + esc(x.c.name), x.budget, x.spent)));
    return o.sec('Presupuesto frente a lo real', o.table(['', 'Presupuesto', 'Gastado', 'Resultado'], rows),
      'Gastado entre todos. ' + (b.withBudget.length < b.cities.length ? 'Las ciudades sin presupuesto no salen aquí. ' : '') + 'Por categoría no hay presupuesto: mira «Por categoría» (lo real).');
  };

  /* ── El cierre, paso a paso ─────────────────────────────────── */

  /** Nombre de la copia final: «japon-2026-FINAL» (del nombre del viaje y su año). */
  function finalName() {
    const s = S.get(), y = String(s.trip.startDate || '').slice(0, 4);
    let b = String(s.trip.name || 'viaje').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'viaje';
    if (y && b.indexOf(y) < 0) b += '-' + y;
    return b + '-FINAL';
  }
  C.finalCopyName = finalName;
  /** ¿Hecha la copia final después de archivar? */
  function finalCopyDone() {
    const a = S.get().settings.archived;
    if (!a) return false;
    const last = SV.lastExport();
    return !!(a.copyTs || (last && last >= (a.ts || 0) - 60000));
  }
  /** Los tipos de cambio que usa la app ahora mismo (yenes por euro). */
  function eurJpy() { const r = SV.rates(); return r ? U.convert(1, 'EUR', 'JPY', r) : null; }

  function steps() {
    const s = S.get(), st = s.settings, d = C.cuadreData(), c = d.caja, su = d.suica, b = d.bank, R = d.cashRate, AR = d.appRate || R;
    const ro = S.isArchived(), out = [];
    const add = (k, state, icon, title, sub, body) => out.push({ k: k, state: state, icon: icon, title: title, sub: sub || '', body: ro ? '' : body || '' });
    const eu = (v, rate) => (rate ? ' (≈ ' + euro(v / rate) + ')' : '');

    // 1) Arqueo final del efectivo.
    const cc = st.cashCount;
    if (!c.active) add('cash', 'skip', '💴', 'Arqueo final', 'No apuntaste efectivo: no hay caja que contar.');
    else {
      const moved = cc ? c.balance + (c.kept || 0) - (cc.kept || 0) - (cc.fixed ? cc.real : cc.app) : null;
      const okCount = cc && !moved && (cc.real === cc.app || cc.fixed);
      const input = '<label class="field"><span class="field__label">¿Cuánto efectivo llevas? (¥)</span><input class="input" id="clCashIn" inputmode="numeric" placeholder="Cuenta billetes y monedas" data-input="cuadreCount" data-out="clCashOut" autocomplete="off"></label><div id="clCashOut"></div>';
      if (okCount) add('cash', 'ok', '💴', 'Arqueo final: la caja cuadra', 'Contaste ' + yen(cc.real) + ' el ' + C.fmtWhen(cc.ts) + (cc.fixed ? ' (apuntaste la diferencia)' : '') + '.');
      else if (cc && !moved) add('cash', 'bad', '💴', 'Arqueo final: ' + (cc.real < cc.app ? 'faltan ' : 'sobran ') + yen(Math.abs(cc.real - cc.app)), 'Contaste ' + yen(cc.real) + ' y la app decía ' + yen(cc.app) + '. Apunta la diferencia para que cuadre:', input);
      else add('cash', 'todo', '💴', 'Arqueo final', (cc ? 'Has apuntado cosas desde el último arqueo: vuelve a contar. ' : '') + 'Según la app deberías llevar ' + yen(c.balance) + eu(c.balance, R) + '.', input);
    }
    // 2) Los yenes que te sobran: guardados para el próximo viaje.
    if (c.active) {
      const kept = c.kept || 0;
      if (c.balance === 0) add('keep', 'ok', '📦', kept ? 'Yenes guardados: ' + yen(kept) : 'No te sobra efectivo', kept ? 'Para el próximo viaje' + eu(kept, R) + ' al cambio de la app. La caja queda a 0.' : 'La caja queda a 0.',
        kept ? UI.btn('Ver o cambiar', { size: 'sm', variant: 'ghost', data: { act: 'cuadreMoveKeep', w: 'cash' } }) : '');
      else if (c.balance < 0) add('keep', 'bad', '📦', 'La caja está en negativo', 'Faltan entradas por apuntar (un cajero o cambio): haz antes el arqueo.');
      else add('keep', 'todo', '📦', 'Te sobran ' + yen(c.balance) + eu(c.balance, R), 'Apúntalos como «guardado para el próximo viaje»: salen de la caja (queda a 0) pero no cuentan como gasto. Mejor después del arqueo.' + (kept ? ' Ya tienes guardados ' + yen(kept) + '.' : ''),
        UI.btn('Guardar ' + yen(c.balance) + ' para el próximo viaje', { size: 'sm', emoji: '📦', data: { act: 'keepMoney', w: 'cash' } }));
    }
    // 3) Saldo final de la Suica.
    if (su.active) {
      const ic = C.walletInfo('ic'), kept = su.kept || 0;
      if (su.balance === 0) add('ic', 'ok', '🚃', kept ? su.name + ': ' + yen(kept) + ' guardados en la tarjeta' : su.name + ': saldo a 0', kept ? 'Para el próximo viaje' + eu(kept, AR) + '.' : 'No queda nada en la tarjeta.');
      else if (su.balance < 0) add('ic', 'bad', '🚃', su.name + ' en negativo: ' + yen(su.balance), 'Falta apuntar alguna recarga, o ajusta al saldo real.', UI.btn('Comprobar saldo real', { size: 'sm', variant: 'secondary', icon: 'refresh', data: { act: 'suicaAdjust' } }));
      else add('ic', 'todo', '🚃', su.name + ': quedan ' + yen(su.balance) + eu(su.balance, AR), (ic.welcome ? '⚠️ La Welcome Suica caduca a los 28 días: lo que quede se pierde. ' : '') + 'Mira el saldo real (máquina, torno o tique de la konbini) y ajústalo; lo que quede' + (ic.welcome ? ', si no lo vas a gastar, ' : ' ') + 'guárdalo para el próximo viaje.',
        '<div class="row row--wrap">' + UI.btn('Comprobar saldo real', { size: 'sm', variant: 'secondary', icon: 'refresh', data: { act: 'suicaAdjust' } }) + UI.btn('Guardar el saldo', { size: 'sm', variant: 'ghost', emoji: '📦', data: { act: 'keepMoney', w: 'ic' } }) + '</div>');
    }
    // 4) Quedar en paz con los demás viajeros.
    const ids = Object.keys(s.travelers);
    if (ids.length > 1) {
      const main = s.trip.mainCurrency, rates = SV.rates(), all = Object.values(s.expenses);
      const r = L.balances(all, ids, (e) => U.convert(e.amount, e.currency, main, rates), Object.values(s.settlements || {}).map((x) => ({ fromId: x.fromId, toId: x.toId, value: U.convert(x.amount, x.currency || main, main, rates) })));
      const nm = (id) => esc((s.travelers[id] || { name: '?' }).name), mE = (v) => (main === 'EUR' ? '' : ' (≈ ' + euro(U.convert(v, main, 'EUR', rates) || 0) + ')');
      const noPayer = all.filter((e) => !e.paidById || !s.travelers[e.paidById]).length;
      const tr = r.transfers.filter((x) => x.amount >= 0.5);
      if (!tr.length) add('settle', noPayer ? 'todo' : 'ok', '↔️', 'Cuentas entre vosotros: en paz', noPayer ? noPayer + (noPayer === 1 ? ' gasto no tiene' : ' gastos no tienen') + ' «quién pagó» y no cuentan en el reparto.' : 'Nadie debe nada a nadie.',
        noPayer ? UI.btn('Ver y completar', { size: 'sm', variant: 'ghost', data: { act: 'expFilter', k: 'paidById', v: '' } }) : '');
      else add('settle', 'todo', '↔️', 'Saldar las deudas', tr.map((x) => nm(x.from) + ' paga a ' + nm(x.to) + ' <b class="mono">' + U.money(Math.round(x.amount), main) + '</b>' + mE(x.amount)).join(' · ') + '. Cuando lo hagáis, apúntalo. Si es en yenes y en efectivo, entra o sale de tu caja: hazlo antes del arqueo.',
        '<div class="row row--wrap">' + tr.map((x) => UI.btn('Apuntar: ' + (s.travelers[x.from] || { name: '?' }).name + ' → ' + (s.travelers[x.to] || { name: '?' }).name, { size: 'sm', data: { act: 'settle', from: x.from, to: x.to, amount: String(main === 'EUR' ? Math.round(x.amount * 100) / 100 : Math.round(x.amount)) } })).join('') + '</div>');
    }
    // 5) Comparar con el extracto del banco.
    const bc = st.bankCheck;
    const bankIn = '<label class="field"><span class="field__label">Lo que dice tu banco (€)</span><input class="input" id="clBankIn" inputmode="decimal" placeholder="p.ej. ' + Math.round(b.total) + '" data-input="cuadreBank" data-out="clBankOut" autocomplete="off"><span class="field__hint">Suma los cargos del viaje en tu extracto: tarjeta, cajeros y comisiones.</span></label><div id="clBankOut"></div>';
    if (b.total < 0.005 && !bc) add('bank', 'skip', '🏦', 'Extracto del banco', 'No ha salido nada de tu banco según lo apuntado.');
    else if (bc) {
      const diff = Math.round((bc.eur - bc.app) * 100) / 100, moved = b.total - (bc.fixed ? bc.eur : bc.app), later = Math.abs(moved) >= 0.5;
      const ok = !later && (Math.abs(diff) <= (bc.tol || b.tol) || bc.fixed);
      if (ok) add('bank', 'ok', '🏦', 'El banco cuadra', 'El ' + C.fmtWhen(bc.ts) + ': banco ' + euro(bc.eur) + ', apuntado ' + euro(bc.app) + (bc.fixed ? ' (apuntaste las comisiones)' : Math.abs(diff) >= 0.5 ? ' (' + euro(Math.abs(diff)) + ' de cambio)' : '') + '.');
      else add('bank', later ? 'todo' : 'bad', '🏦', later ? 'Vuelve a comparar con el banco' : 'Diferencia con el banco: ' + euro(Math.abs(diff)), later ? 'Desde la última comparación han cambiado ' + euro(Math.abs(moved)) + ' de lo apuntado. Ahora han salido ' + euro(b.total) + '.' : 'Banco ' + euro(bc.eur) + ', apuntado ' + euro(bc.app) + '. ' + (diff > 0 ? 'Falta algún pago, cajero o comisión.' : 'Puede haber cargos pendientes: espera a que lleguen y vuelve a comparar.'), bankIn);
    } else add('bank', 'todo', '🏦', 'Compara con el extracto del banco', 'Según lo apuntado han salido ' + euro(b.total) + ' de tu cuenta. Si aún faltan cargos por llegar, espera unos días: puedes hacer lo demás y volver.', bankIn);
    // 6) Dejar fijo el tipo de cambio.
    const rf = st.rateFixed, now = eurJpy();
    if (rf) add('rate', 'ok', '💱', 'Tipo de cambio fijo: 1 € = ' + C.rateTxt(rf.eurJpy || now || 0) + ' ¥', 'Desde el ' + fmtDate(rf.ts) + '. Las cuentas ya no cambian aunque se actualice el del BCE.', UI.btn('Volver al del BCE', { size: 'sm', variant: 'ghost', data: { act: 'clearManualRates' } }));
    else if (!now) add('rate', 'bad', '💱', 'Sin tipo de cambio', 'Conéctate una vez para descargarlo o ponlo a mano en Ajustes.');
    else {
      const r = SV.rates(), mr = s.settings.manualRates || {}, byHand = mr.EUR > 0 || mr.JPY > 0;
      add('rate', 'todo', '💱', 'Dejar fijo el tipo de cambio', 'La app usa 1 € = ' + C.rateTxt(now) + ' ¥' + (byHand ? ' (puesto a mano en Ajustes)' : r.date ? ' (BCE del ' + U.fmtShort(r.date) + (r.rounding ? ', redondeado' : '') + ')' : '') + '. Si lo dejas fijo, los euros del viaje no cambian cuando se actualice.',
        UI.btn('Dejar fijo 1 € = ' + C.rateTxt(now) + ' ¥', { size: 'sm', data: { act: 'closeFixRate' } }));
    }
    // 7) Copia final y archivo (sólo lectura).
    const arch = st.archived, name = finalName();
    if (arch && finalCopyDone()) out.push({ k: 'archive', state: 'ok', icon: '🔒', title: 'Archivado con copia final', sub: 'Copia «' + esc(arch.copyName || name) + '» y viaje en sólo lectura desde el ' + fmtDate(arch.ts) + '.', body: '' });
    else if (arch) out.push({ k: 'archive', state: 'todo', icon: '🔒', title: 'Falta la copia final', sub: 'El viaje está archivado, pero la copia «' + esc(name) + '» no se llegó a guardar.', body: UI.btn('Hacer la copia final', { size: 'sm', icon: 'download', data: { act: 'closeCopy' } }) });
    else add('archive', 'todo', '🔒', 'Copia final y archivar', 'Se guarda una copia con nombre propio («' + esc(name) + '») y el viaje queda en sólo lectura, para no cambiar nada sin querer. Se puede desarchivar.',
      UI.btn('Archivar y hacer la copia final', { size: 'sm', icon: 'lock', data: { act: 'closeArchive' } }));
    // Primero las deudas: si os pagáis en yenes en efectivo, cambia lo que hay en la caja (y el banco, si es por transferencia).
    const ORDER = ['settle', 'cash', 'keep', 'ic', 'bank', 'rate', 'archive'];
    return out.sort((a, b) => ORDER.indexOf(a.k) - ORDER.indexOf(b.k));
  }

  /** Banner de Inicio: el último día y después del viaje. */
  C.closeBanner = function () {
    const t = S.today(), arch = S.isArchived();
    if (!(t.phase === 'after' || (t.phase === 'during' && t.dayNumber >= t.totalDays - 1))) return '';
    if (arch) return UI.banner('success', 'check', 'Viaje cerrado', 'Archivado en sólo lectura. Toca para ver el cierre y el pack final.', { data: { act: 'go', to: 'close' } });
    const list = steps(), pend = list.filter((x) => x.state === 'todo' || x.state === 'bad').length;
    return UI.banner('accent', 'flag', 'Cerrar el viaje', pend ? pend + (pend === 1 ? ' paso' : ' pasos') + ' para dejar las cuentas cerradas: deudas, arqueo, yenes que sobran, Suica, banco y tipo de cambio.' : 'Todo listo: sólo falta archivarlo.', { data: { act: 'go', to: 'close' } });
  };

  V.close = function () {
    const s = S.get(), list = steps(), arch = s.settings.archived;
    const counted = list.filter((x) => x.state !== 'skip'), done = counted.filter((x) => x.state === 'ok').length, pend = counted.length - done;
    const d = C.cuadreData(), R = d.cashRate;
    let html = UI.header({ back: true, title: 'Cerrar el viaje', subtitle: s.trip.name + ' · ' + U.fmtRange(s.trip.startDate, s.trip.endDate) });
    if (arch) {
      const kept = (d.caja.kept || 0) + (d.suica.kept || 0), tot = C.moneySum(Object.values(s.expenses));
      const kpi = (label, v, sub) => '<div class="rep__kpi"><small>' + label + '</small><b class="mono">' + v + '</b>' + (sub ? '<span>' + sub + '</span>' : '') + '</div>';
      html += '<div class="card closed" data-noeur><div class="closed__head"><span class="closed__ok" aria-hidden="true">✅</span><div><strong>Viaje cerrado</strong><small class="muted block">Archivado el ' + fmtDate(arch.ts) + ' · sólo lectura' + (pend ? ' · ' + pend + (pend === 1 ? ' paso quedó' : ' pasos quedaron') + ' sin hacer' : '') + '</small></div></div>' +
        '<div class="rep__kpis">' + kpi('🧾 Gastado' + (d.me.multi ? ' (todos)' : ''), U.money(Math.round(tot.total), s.trip.mainCurrency), '') + kpi('🏦 Salido de tu banco', euro(d.bank.total), '') +
        (kept ? kpi('📦 Para el próximo viaje', yen(kept), R ? '≈ ' + euro(kept / R) : '') : '') + (s.settings.rateFixed ? kpi('💱 Cambio fijo', '1 € = ' + C.rateTxt(s.settings.rateFixed.eurJpy || 0) + ' ¥', '') : '') + '</div>' +
        '<div class="row row--wrap">' + UI.btn('Pack final (PDF)', { icon: 'book', size: 'sm', data: { act: 'go', to: 'pack' } }) + UI.btn('Desarchivar', { icon: 'edit', size: 'sm', variant: 'ghost', data: { act: 'closeUnarchive' } }) + '</div></div>';
    } else {
      html += '<div class="card closeintro stack-sm"><p class="small">Paso a paso para dejar las cuentas cerradas. Mejor en orden: primero saldad las deudas, luego cuenta el efectivo y guarda lo que sobra, la Suica, compara con el banco, deja fijo el cambio y, al final, archiva.</p>' +
        UI.progress(counted.length ? done / counted.length : 1, pend ? 'info' : 'success') + '<small class="muted">' + done + ' de ' + counted.length + ' hechos' + (pend ? '' : ' · ¡todo listo para archivar!') + '</small></div>';
    }
    const ICON = { ok: '✅', todo: '⏳', bad: '⚠️', skip: '➖' };
    html += UI.section('Los pasos', '<ol class="closesteps" data-noeur>' + list.map((x) => '<li class="closestep is-' + x.state + '"><span class="closestep__st" aria-label="' + (x.state === 'ok' ? 'Hecho' : x.state === 'skip' ? 'No hace falta' : x.state === 'bad' ? 'Revisar' : 'Pendiente') + '">' + ICON[x.state] + '</span>' +
      '<div class="closestep__main"><strong>' + x.icon + ' ' + x.title + '</strong>' + (x.sub ? '<small class="muted block">' + x.sub + '</small>' : '') + (x.body ? '<div class="closestep__body">' + x.body + '</div>' : '') + '</div></li>').join('') + '</ol>');
    html += UI.section('Presupuesto frente a lo real', budgetHtml());
    html += UI.section('Para guardar', '<div class="stack-sm">' + UI.btn('Pack final: libro, diario, gastos y cuentas (PDF)', { icon: 'book', block: true, data: { act: 'go', to: 'pack' } }) +
      UI.btn('Ver el cuadre completo', { icon: 'wallet', block: true, variant: 'secondary', data: { act: 'closeCuadre' } }) + '</div>');
    return { html: html };
  };

  /** Deja fijos los tipos de cambio que usa ahora la app (los del BCE con tu redondeo) para las monedas del viaje. */
  A.closeFixRate = function () {
    const r = SV.rates();
    if (!r) return UI.toast('Sin tipo de cambio: conéctate una vez o ponlo a mano en Ajustes');
    const s = S.get(), base = s.trip.mainCurrency, fixed = {};
    ['EUR', 'JPY'].concat(Object.values(s.expenses).map((e) => e.currency), Object.values(s.settlements || {}).map((x) => x.currency))
      .forEach((c) => { if (c && c !== base && r.perUnit[c] > 0) fixed[c] = r.perUnit[c]; });
    const now = eurJpy();
    S.setSettings({ manualRates: Object.assign({}, s.settings.manualRates || {}, fixed), rateFixed: { ts: Date.now(), eurJpy: now, date: r.date || null } });
    UI.toast('💱 Cambio fijo: 1 € = ' + C.rateTxt(now) + ' ¥');
  };
  /** Copia final con nombre propio. Se llama directamente desde el toque (el menú de compartir lo exige). */
  A.closeCopy = function () {
    const name = finalName();
    SV.saveCopy(name, S.exportJson(), function (how) {
      SV.markExported();
      const a = S.get().settings.archived;
      if (a) S.setSettings({ archived: Object.assign({}, a, { copyTs: Date.now(), copyName: name }) });
      UI.toast('💾 Copia final «' + name + '» ' + (how === 'shared' ? 'enviada' : 'descargada'));
      JT.app.render();
    });
  };
  /** Archiva (sólo lectura) y hace la copia final: la copia ya va archivada, así que al importarla sigue cerrada. */
  A.closeArchive = function () {
    if (!S.isArchived()) S.setSettings({ archived: { ts: Date.now() } });
    A.closeCopy();
  };
  A.closeUnarchive = async function () {
    const ok = await UI.confirm('¿Desarchivar el viaje?', 'Podrás volver a cambiar gastos, planes y todo lo demás. Cuando acabes, vuelve a archivarlo y haz otra copia final.', { ok: 'Desarchivar', danger: false });
    if (!ok) return;
    S.setSettings({ archived: null });
    UI.toast('Viaje desarchivado: ya puedes cambiarlo');
  };
  A.closeCuadre = function () { JT.uiState.expenses.tab = 'cuadre'; JT.go('expenses'); };
  A.cuadreMoveKeep = function (el) { JT.uiState.cuadreMoves = 'keep'; A.closeCuadre(el); };

  /* ── Pack final: todo en un único documento para imprimir o guardar en PDF ── */
  V.pack = function () {
    const s = S.get();
    const art = (html) => { const i = html.indexOf('<article'), j = html.lastIndexOf('</article>'); return i < 0 || j < 0 ? '' : html.slice(i, j + 10); };
    const part = (fn) => { try { return art(fn().html); } catch (e) { console.error(e); return ''; } };
    const parts = [['📖', 'Libro del viaje', 'la ruta y cada día con su diario, planes, comidas y sellos', part(() => V.book())],
      ['🧾', 'Informe de gastos', 'totales, presupuesto, ciudades, categorías, reparto y cuadre', part(() => V.report())]];
    const people = Object.values(s.travelers).sort((a, b) => a.createdAt - b.createdAt);
    if (people.length > 1) people.forEach((p) => parts.push(['👤', 'Cuentas de ' + p.name, 'sus gastos, su parte y lo que debe o le deben', part(() => V.personSheet({ id: p.id }))]));
    parts.push(['✅', 'Cierre del viaje', 'los pasos del cierre y el presupuesto frente a lo real', closeArticle()]);
    const ok = parts.filter((p) => p[3]);
    let html = UI.header({ back: true, title: 'Pack final', subtitle: 'Todo en un documento' }) +
      '<div class="book__actions stack-sm">' + UI.btn('Imprimir o guardar en PDF', { icon: 'download', block: true, data: { act: 'printBook' } }) +
      '<small class="faint center">En el móvil: Compartir o el menú ⋮ → Imprimir → Guardar como PDF. Cada parte empieza en una página nueva.</small></div>';
    html += '<div class="pack"><article class="book pack__cover"><header class="book__cover"><h1 class="book__title">' + esc(s.trip.name) + '</h1><p class="book__dates">' + esc(U.fmtRange(s.trip.startDate, s.trip.endDate)) + '</p><p class="pack__sub">Pack final del viaje</p></header>' +
      '<ol class="pack__toc">' + ok.map((p) => '<li><span aria-hidden="true">' + p[0] + '</span><div><strong>' + esc(p[1]) + '</strong><small>' + esc(p[2]) + '</small></div></li>').join('') + '</ol>' +
      '<footer class="book__foot">Japón Travel · ' + esc(U.fmtShort(S.today().now.date)) + (S.isArchived() ? ' · viaje archivado' : '') + '</footer></article>' +
      ok.map((p) => '<div class="pack__part">' + p[3] + '</div>').join('') + '</div>';
    return { html: html };
  };
  /** El cierre en papel: cada paso con su estado y el presupuesto frente a lo real. */
  function closeArticle() {
    const s = S.get(), list = steps(), ICON = { ok: '✅', todo: '⏳', bad: '⚠️', skip: '➖' };
    const strip = (h) => String(h).replace(/<[^>]+>/g, '');
    return '<article class="book rep" data-noeur><header class="rep__cover"><h1 class="book__title">Cierre del viaje</h1><p class="book__dates">' + esc(s.trip.name) + (s.settings.archived ? ' · archivado el ' + fmtDate(s.settings.archived.ts) : '') + '</p></header>' +
      '<section class="book__sec rep__sec"><h2>Los pasos</h2><table class="rep__t"><tbody>' + list.map((x) => '<tr><td>' + ICON[x.state] + ' ' + x.icon + ' <b>' + strip(x.title) + '</b>' + (x.sub ? '<small class="block">' + strip(x.sub) + '</small>' : '') + '</td></tr>').join('') + '</tbody></table></section>' +
      '<section class="book__sec rep__sec"><h2>Presupuesto frente a lo real</h2>' + budgetHtml().replace(/<button type="button" class="bud__row bud__row--tap"[^>]*>/g, '<div class="bud__row">').replace(/<\/button>/g, '</div>').replace(/<small class="faint">[^<]*Toca una para ver sus gastos\.<\/small>/, '') + '</section>' +
      '<footer class="book__foot">Japón Travel · cierre del ' + esc(U.fmtShort(S.today().now.date)) + '</footer></article>';
  }
})();
