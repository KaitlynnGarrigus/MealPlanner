import {
  boot, state, esc, money, fmtNum, toast, cartLines, lineTotal, linePackages, setCartQty, resetCartQty, toggleChecked,
  removeFromCart, clearCart, addToCart, usage, packBase, parseYmd, weekLabel, cartStale, addWeekToCart, openWeekPopup
} from "./core.js";

function render(app) {
  const lines = cartLines();
  const cw = state.settings.cartWeek, stale = cartStale();
  const total = lines.reduce((s, l) => s + lineTotal(l), 0);
  const remaining = lines.filter(l => !l.item.checked).reduce((s, l) => s + lineTotal(l), 0);
  const noPrice = lines.filter(l => !l.ing.price).length;
  const noSize = lines.filter(l => !(packBase(l.ing) > 0)).length;

  // Uses that can't be converted count as using one whole package, so no leftover is reported for that package.
  const usages = new Map(lines.map(l => {
    const pb = packBase(l.ing);
    const need = l.item.fixed > 0 && pb > 0 ? Math.max(l.item.needBase || 0, pb) : (l.item.needBase || 0);
    return [l.item.id, usage(l.ing, need, linePackages(l))];
  }));
  const leftoverValue = [...usages.values()].reduce((s, u) => s + (u?.leftoverValue || 0), 0);
  const usedValue = [...usages.values()].reduce((s, u) => s + (u?.usedValue || 0), 0);
  const trackedTotal = leftoverValue + usedValue;

  // group by store section, in the order set on the Ingredients page
  const order = state.settings.sections || [];
  const map = new Map(order.map(o => [o, []]));
  lines.sort((a, b) => a.ing.name.localeCompare(b.ing.name)).forEach(l => {
    const k = l.ing.section || "Uncategorized";
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(l);
  });
  const groups = [...map].filter(([, items]) => items.length);

  const row = l => {
    const { item, ing } = l, pk = linePackages(l), u = usages.get(item.id);
    const fixedNote = item.fixed > 0 ? ` <span class="muted">· ${item.fixed} recipe use${item.fixed > 1 ? "s" : ""} can't be converted to this package's unit, so counted as 1 package</span>` : "";
    const detail = u
      ? (item.needBase > 0
        ? `Need ${u.neededText} · buying ${u.boughtText} → <b>${u.leftoverText}</b> left over (${Math.round(u.pct * 100)}%)`
        : `Buying ${u.boughtText}`)
      : `<span class="warn">No package size set, so leftovers can't be tracked</span>`;
    const short = u && item.needBase > u.bought + 1e-6;
    return `<li class="cart-row ${item.checked ? "done" : ""}">
    <input type="checkbox" data-act="check" data-id="${item.id}" ${item.checked ? "checked" : ""} aria-label="Got ${esc(ing.name)}">
    ${ing.photo ? `<img class="thumb" src="${ing.photo}" alt="${esc(ing.name)}">` : `<div class="thumb ph">🥕</div>`}
    <div class="grow"><div class="name">${ing.link ? `<a href="${esc(ing.link)}" target="_blank" rel="noopener noreferrer">${esc(ing.name)}</a>` : esc(ing.name)}</div>
      <div class="muted">${ing.price ? money(ing.price) + " per package" : "no price"}${ing.packSize > 0 ? ` · ${fmtNum(ing.packSize)} ${esc(ing.packUnit)}` : ""}</div>
      <div class="muted">${detail}${fixedNote}${short ? ` <span class="warn">— not enough for your meals</span>` : ""}${item.override != null ? ` <a href="#" data-act="reset" data-id="${item.id}">reset to suggested</a>` : ""}</div></div>
    <div class="qty"><button class="icon" data-act="dec" data-id="${item.id}">−</button><b title="Packages">${pk}</b><button class="icon" data-act="inc" data-id="${item.id}">+</button></div>
    <div class="line">${ing.price ? money(lineTotal(l)) : "—"}</div>
    <button class="icon" data-act="remove" data-id="${item.id}" aria-label="Remove">✕</button></li>`;
  };

  app.innerHTML = `
    <div class="toolbar"><h1 style="margin:0">My cart</h1>${cw ? `<span class="muted">Week of ${esc(weekLabel(parseYmd(cw)))}</span>` : ""}<span class="grow"></span>
      ${cw ? `<button data-act="breakdown">📋 Week ingredients</button>` : `<a class="btn" href="planner.html">Pick a week in the Planner</a>`}
      <button data-act="clear-checked" ${lines.some(l => l.item.checked) ? "" : "disabled"}>Clear checked</button>
      <button class="danger" data-act="clear-all" ${lines.length ? "" : "disabled"}>Empty cart</button></div>
    ${stale ? `<div class="card" style="border-color:#e3b04b;background:#fff8e6;margin-bottom:.8rem">Your meal plan for this week changed after you added it to the cart. <button data-act="refresh">Update cart from plan</button></div>` : ""}
    <div class="card totals">
      <div><div class="muted">Total</div><div class="big">${money(total)}</div></div>
      <div><div class="muted">Still to buy</div><div class="big">${money(remaining)}</div></div>
      <div><div class="muted">Items</div><div class="big">${lines.length}</div></div>
      <div><div class="muted">Leftover value</div><div class="big">${money(leftoverValue)}</div>
        <div class="muted">${trackedTotal > 0 ? Math.round(leftoverValue / trackedTotal * 100) + "% of tracked items" : "—"}</div></div>
    </div>
    ${noPrice ? `<p class="warn">${noPrice} item${noPrice > 1 ? "s have" : " has"} no price yet.</p>` : ""}
    ${noSize ? `<p class="warn">${noSize} item${noSize > 1 ? "s have" : " has"} no package size, so ${noSize > 1 ? "they're" : "it's"} left out of the leftover numbers. Set them on the Ingredients page.</p>` : ""}
    ${groups.length ? groups.map(([name, items]) => `<div class="card cart-group"><h3><span>${esc(name)}</span><span class="muted">${money(items.reduce((s, l) => s + lineTotal(l), 0))}</span></h3>
        <ul class="cart-list">${items.map(row).join("")}</ul></div>`).join("")
      : `<div class="empty">Your cart is empty. In the Planner, pick a week and press “Add week to cart” and that week's ingredients show up here.</div>`}
    <div class="card row"><b>Add something else:</b>
      <select id="add-sel"><option value="">Choose an ingredient…</option>${[...state.ingredients].sort((a, b) => a.name.localeCompare(b.name)).map(i => `<option value="${i.id}">${esc(i.name)}</option>`).join("")}</select>
      <button id="add-btn">Add</button></div>`;

  app.querySelector("#add-btn").onclick = async () => {
    const id = app.querySelector("#add-sel").value; if (!id) return;
    await addToCart(id, 1); render(app);
  };
  app.onclick = async e => {
    const t = e.target.closest("[data-act]"); if (!t) return;
    e.preventDefault();
    const { act, id } = t.dataset;
    const l = lines.find(x => x.item.id === id);
    try {
      if (act === "check") await toggleChecked(id);
      else if (act === "inc") await setCartQty(id, linePackages(l) + 1);
      else if (act === "dec") await setCartQty(id, linePackages(l) - 1);
      else if (act === "reset") await resetCartQty(id);
      else if (act === "remove") await removeFromCart(id);
      else if (act === "clear-checked") await clearCart(true);
      else if (act === "breakdown") { openWeekPopup(parseYmd(cw)); return; }
      else if (act === "refresh") await addWeekToCart(parseYmd(cw));
      else if (act === "clear-all") { if (!confirm("Remove everything from your cart?")) return; await clearCart(false); }
      render(app);
    } catch (err) { toast("Something went wrong: " + err.message); }
  };
}

boot("cart", render, "2026.12.13b");
