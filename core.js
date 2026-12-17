// Shared logic: Firebase, auth, live data, units, cart/plan logic, small UI helpers.
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  GoogleAuthProvider, signInWithPopup, signOut, sendPasswordResetEmail
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  getFirestore, collection, doc, onSnapshot, setDoc, deleteDoc, writeBatch, query, where, getDocs
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";

/* ---------- tiny helpers ---------- */
export const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const money = n => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(n || 0);
export const fmtNum = n => String(Math.round((n || 0) * 100) / 100);
export const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const parseYmd = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
export const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
export const startOfWeek = d => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; }; // Monday
export const TYPES = {
  main: { label: "Main course", short: "Main", emoji: "🍽️" },
  side: { label: "Side", short: "Side", emoji: "🥔" },
  veg: { label: "Veggie", short: "Veggie", emoji: "🥦" }
};
export const MEALS = {
  breakfast: { label: "Breakfast", emoji: "🍳" },
  lunch: { label: "Lunch", emoji: "🥪" },
  dinner: { label: "Dinner", emoji: "🍽️" }
};
export const LEFTOVERS = "leftovers"; // special value for the lunch slot
export const mealOf = r => r.meal || "dinner"; // recipes saved before meals existed are dinners
export const SLOT_META = {
  breakfast: { label: "Breakfast", emoji: "🍳" },
  lunch: { label: "Lunch", emoji: "🥪" },
  lunchHealthy: { label: "Lunch healthy option", emoji: "🥗" },
  main: { label: "Dinner main", emoji: "🍽️" },
  side: { label: "Dinner side", emoji: "🥔" },
  veg: { label: "Dinner veggie", emoji: "🥦" }
};
// How the household rated a recipe. Shown as colored circles everywhere a recipe appears.
export const RATINGS = {
  both: { label: "Liked it", color: "#2f9e57" },            // green
  kaitlynn: { label: "Kaitlynn liked it", color: "#f08a24" }, // orange
  brandon: { label: "Brandon liked it", color: "#8a4fd1" },   // purple
  neither: { label: "Neither liked it", color: "#d64545" }    // red
};
export const ratingDot = (rating, cls = "") => RATINGS[rating]
  ? `<span class="dot ${cls}" style="background:${RATINGS[rating].color}" title="${RATINGS[rating].label}" aria-label="${RATINGS[rating].label}"></span>` : "";
export async function setRecipeRating(id, rating) {
  const r = state.recipes.find(x => x.id === id);
  if (r) r.rating = rating || null;
  await setDoc(uref("recipes", id), { rating: rating || null }, { merge: true });
}

export const DEFAULT_CATEGORIES = ["Produce", "Protein", "Dairy & Eggs", "Grains & Pasta", "Canned Goods", "Sauces & Condiments", "Spices", "Frozen", "Other"];
export const DEFAULT_SECTIONS = ["Produce", "Meat & Seafood", "Dairy & Eggs", "Bakery", "Canned & Dry Goods", "Frozen", "Spices & Baking", "Beverages", "Other"];

export function toast(msg) {
  const t = document.createElement("div");
  t.className = "toast"; t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 2600);
}

export function openModal(title, html, opts = {}) {
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.innerHTML = `<div class="modal ${opts.wide ? "wide" : ""}" role="dialog" aria-modal="true"><div class="modal-head"><h2>${esc(title)}</h2><button class="icon" data-close aria-label="Close">✕</button></div><div class="modal-body">${html}</div></div>`;
  const close = () => { overlay.remove(); document.removeEventListener("keydown", onKey); };
  const onKey = e => { if (e.key === "Escape" && [...document.querySelectorAll(".modal-overlay")].pop() === overlay) close(); }; // only the top-most modal
  overlay.addEventListener("mousedown", e => { if (e.target === overlay) close(); });
  overlay.querySelector("[data-close]").onclick = close;
  document.addEventListener("keydown", onKey);
  document.body.appendChild(overlay);
  return { el: overlay.querySelector(".modal-body"), close };
}

// Resize + compress a photo so it fits comfortably inside a Firestore document (1 MB limit).
export function fileToDataUrl(file, max = 800, quality = 0.72) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height));
      const w = Math.round(img.width * s), h = Math.round(img.height * s);
      const c = document.createElement("canvas");
      c.width = w; c.height = h;
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL("image/jpeg", quality));
    };
    img.onerror = () => reject(new Error("Could not read that image"));
    img.src = url;
  });
}

// For recipe instruction pages: keeps text readable but shrinks until it fits under Firestore's 1 MB document limit.
export async function fileToDataUrlFit(file, maxChars = 880000) {
  for (const [max, q] of [[1800, 0.72], [1600, 0.65], [1400, 0.6], [1200, 0.55], [1000, 0.5]]) {
    const url = await fileToDataUrl(file, max, q);
    if (url.length <= maxChars) return url;
  }
  throw new Error("That image is too large even after shrinking. Try a smaller screenshot.");
}

/* ---------- units ---------- */
// Weight converts to grams, volume to ml. Each count-type unit (can, bunch, ...) only matches itself.
const W = "weight", V = "volume";
export const UNITS = {
  oz: { dim: W, f: 28.3495 }, lb: { dim: W, f: 453.592 }, g: { dim: W, f: 1 }, kg: { dim: W, f: 1000 },
  tsp: { dim: V, f: 4.92892 }, tbsp: { dim: V, f: 14.7868 }, "fl oz": { dim: V, f: 29.5735 }, cup: { dim: V, f: 236.588 },
  pt: { dim: V, f: 473.176 }, qt: { dim: V, f: 946.353 }, gal: { dim: V, f: 3785.41 }, ml: { dim: V, f: 1 }, l: { dim: V, f: 1000 },
  each: { dim: "each", f: 1 }, can: { dim: "can", f: 1 }, bunch: { dim: "bunch", f: 1 }, clove: { dim: "clove", f: 1 },
  head: { dim: "head", f: 1 }, slice: { dim: "slice", f: 1 }, stick: { dim: "stick", f: 1 }, bottle: { dim: "bottle", f: 1 },
  jar: { dim: "jar", f: 1 }, bag: { dim: "bag", f: 1 }, pkg: { dim: "pkg", f: 1 }
};
export const UNIT_GROUPS = [
  ["Weight", ["oz", "lb", "g", "kg"]],
  ["Volume", ["tsp", "tbsp", "fl oz", "cup", "pt", "qt", "gal", "ml", "l"]],
  ["Count", ["each", "can", "bunch", "clove", "head", "slice", "stick", "bottle", "jar", "bag", "pkg"]]
];
export const unitOptions = sel => UNIT_GROUPS.map(([g, us]) => `<optgroup label="${g}">${us.map(u => `<option value="${esc(u)}" ${u === sel ? "selected" : ""}>${u}</option>`).join("")}</optgroup>`).join("");
export const unitDef = u => UNITS[u] || UNITS.each;
export const sameDim = (a, b) => unitDef(a).dim === unitDef(b).dim;
const isMeasure = u => [W, V].includes(unitDef(u).dim);

/* ---------- firebase + live state ---------- */
const configured = !String(firebaseConfig.apiKey).startsWith("PASTE");
let app, auth, db;
if (configured) { app = initializeApp(firebaseConfig); auth = getAuth(app); db = getFirestore(app); }

export const state = {
  user: null, recipes: [], ingredients: [], plan: {}, cart: [],
  settings: { categories: DEFAULT_CATEGORIES, sections: DEFAULT_SECTIONS }
};
const ready = {};
let unsubs = [];
let renderFn = null;
let pending = false;
let migrating = false;
const SLOT_KEYS = ["main", "side", "veg", "breakfast", "lunch", "lunchHealthy"];

// Which recipes can go in a given day slot.
export function poolFor(slot) {
  const r = state.recipes;
  if (slot === "breakfast") return r.filter(x => mealOf(x) === "breakfast");
  if (slot === "lunch") return r.filter(x => mealOf(x) === "lunch" && x.type !== "veg");
  if (slot === "lunchHealthy") return r.filter(x => x.type === "veg" && ["lunch", "dinner"].includes(mealOf(x)));
  return r.filter(x => mealOf(x) === "dinner" && x.type === slot); // main / side / veg
}

const ucol = name => collection(db, "users", state.user.uid, name);
const uref = (name, id) => doc(db, "users", state.user.uid, name, id);

function schedule() {
  if (pending) return;
  pending = true;
  requestAnimationFrame(() => {
    pending = false;
    updateNav();
    if (!migrating && ["recipes", "ingredients", "plan", "cart", "settings"].every(k => ready[k]) && state.settings.cartModel !== 3) {
      migrating = true; // one-time: switch to the "cart holds one chosen week" model
      resetPlannedCart().then(() => setDoc(uref("meta", "settings"), { cartModel: 3, cartWeek: null }, { merge: true })).catch(e => console.error("cart reset failed", e));
    }
    if (renderFn && ["recipes", "ingredients", "plan", "cart", "settings"].every(k => ready[k])) renderFn(document.getElementById("app"));
  });
}

// Cart docs from the first version only had `qty` (packages); convert them on the fly.
function normCart(d) {
  const x = { id: d.id, ...d.data() };
  if (x.needBase == null) { x.manual = x.qty || 1; x.needBase = 0; x.legacy = true; } // first-version doc: qty included planned meals
  x.manual = x.manual || 0; x.fixed = x.fixed || 0; x.override = x.override ?? null; x.checked = !!x.checked;
  return x;
}

function subscribe() {
  const listen = (name, assign) => unsubs.push(onSnapshot(ucol(name), snap => { assign(snap); ready[name] = true; schedule(); }, err => { console.error(err); toast("Database error: " + err.message); }));
  listen("recipes", s => state.recipes = s.docs.map(d => ({ id: d.id, ...d.data() })));
  listen("ingredients", s => state.ingredients = s.docs.map(d => ({ id: d.id, ...d.data() })));
  listen("plan", s => { state.plan = {}; s.docs.forEach(d => state.plan[d.id] = d.data()); });
  listen("cart", s => state.cart = s.docs.map(normCart));
  unsubs.push(onSnapshot(uref("meta", "settings"), snap => {
    if (!snap.exists()) { setDoc(uref("meta", "settings"), { categories: DEFAULT_CATEGORIES, sections: DEFAULT_SECTIONS }); return; }
    const d = snap.data();
    state.settings = { categories: d.categories || DEFAULT_CATEGORIES, sections: d.sections || DEFAULT_SECTIONS, cartModel: d.cartModel || 1, cartWeek: d.cartWeek || null };
    ready.settings = true; schedule();
  }));
}

/* ---------- page boot, nav, login ---------- */
const PAGES = [
  ["planner", "planner.html", "🍽️ Planner"],
  ["recipes", "recipes.html", "📖 Recipes"],
  ["calendar", "calendar.html", "📅 Calendar"],
  ["ingredients", "ingredients.html", "🥕 Ingredients"],
  ["cart", "cart.html", "🛒 Cart"]
];

function renderNav(page) {
  document.getElementById("nav").innerHTML = `
    <a class="brand" href="planner.html">🥘 Meal Planner</a>
    <nav>${PAGES.map(([id, href, label]) => `<a href="${href}" class="${id === page ? "active" : ""}">${label}${id === "cart" ? '<span class="badge" id="cartBadge" hidden></span>' : ""}</a>`).join("")}</nav>
    <div class="user" id="user"></div>`;
}

function updateNav() {
  const u = document.getElementById("user");
  if (u) {
    u.innerHTML = state.user ? `<span>${esc(state.user.email || "Signed in")}</span><span title="App version">v${APP_VERSION}</span><button id="signout">Sign out</button>` : "";
    const b = document.getElementById("signout");
    if (b) b.onclick = () => signOut(auth);
  }
  const badge = document.getElementById("cartBadge");
  if (badge) {
    const n = state.cart.filter(c => !c.checked).length;
    badge.hidden = !n; badge.textContent = n;
  }
}

function showSetup(app) {
  app.innerHTML = `<div class="card login"><h2>One-time setup needed</h2>
    <p>Open <code>firebase-config.js</code> and paste in your Firebase web app config. The README walks through it step by step.</p></div>`;
}

function showLogin(app) {
  app.innerHTML = `<form class="card login" id="loginForm">
    <h2>Sign in to your meal planner</h2>
    <label class="field">Email<input type="email" id="email" required autocomplete="email"></label>
    <label class="field">Password<input type="password" id="password" required minlength="6" autocomplete="current-password"></label>
    <div class="err" id="err"></div>
    <div class="row"><button class="primary" type="submit">Sign in</button><button type="button" id="signup">Create account</button></div>
    <p class="row"><button type="button" id="google">Continue with Google</button><button type="button" id="reset" class="muted" style="border:0;background:none;text-decoration:underline">Forgot password?</button></p>
  </form>`;
  const err = m => document.getElementById("err").textContent = m || "";
  const nice = e => ({
    "auth/invalid-credential": "Wrong email or password.", "auth/user-not-found": "No account with that email.",
    "auth/wrong-password": "Wrong email or password.", "auth/email-already-in-use": "That email already has an account — try signing in.",
    "auth/weak-password": "Password must be at least 6 characters.", "auth/invalid-email": "That email doesn't look right.",
    "auth/popup-closed-by-user": "", "auth/unauthorized-domain": "This site's domain isn't authorized in Firebase (Authentication → Settings → Authorized domains)."
  }[e.code] ?? e.message);
  const creds = () => [document.getElementById("email").value.trim(), document.getElementById("password").value];
  document.getElementById("loginForm").onsubmit = async e => { e.preventDefault(); err(); try { await signInWithEmailAndPassword(auth, ...creds()); } catch (x) { err(nice(x)); } };
  document.getElementById("signup").onclick = async () => { err(); try { await createUserWithEmailAndPassword(auth, ...creds()); } catch (x) { err(nice(x)); } };
  document.getElementById("google").onclick = async () => { err(); try { await signInWithPopup(auth, new GoogleAuthProvider()); } catch (x) { err(nice(x)); } };
  document.getElementById("reset").onclick = async () => {
    const [email] = creds(); if (!email) return err("Enter your email first.");
    try { await sendPasswordResetEmail(auth, email); err(""); toast("Password reset email sent"); } catch (x) { err(nice(x)); }
  };
}

export const APP_VERSION = "2026.12.17";
export function boot(page, render, pageVersion) {
  renderNav(page);
  if (pageVersion !== APP_VERSION) {
    const b = document.createElement("div");
    b.className = "version-banner";
    b.innerHTML = `⚠️ <b>${esc(page)}.js</b> on your site is an old version (this site is ${APP_VERSION}). Upload the latest <b>${esc(page)}.js</b> using that exact file name, replacing the existing one, wait a minute, then reload (Ctrl+Shift+R or a private window).`;
    document.getElementById("nav").after(b);
  }
  renderFn = render;
  const appEl = document.getElementById("app");
  if (!configured) return showSetup(appEl);
  onAuthStateChanged(auth, user => {
    unsubs.forEach(u => u()); unsubs = [];
    Object.keys(ready).forEach(k => delete ready[k]);
    state.user = user;
    updateNav();
    if (!user) return showLogin(appEl);
    appEl.innerHTML = `<p class="muted">Loading your data…</p>`;
    subscribe();
  });
}

/* ---------- settings lists (categories / store sections) ---------- */
export async function setList(kind, arr) {
  state.settings[kind] = arr;
  await setDoc(uref("meta", "settings"), { [kind]: arr }, { merge: true });
}
export async function ensureInList(kind, value) {
  const v = (value || "").trim();
  if (!v || state.settings[kind].some(x => x.toLowerCase() === v.toLowerCase())) return;
  await setList(kind, [...state.settings[kind], v]);
}

/* ---------- package math ---------- */
// A recipe line is { ingredientId, amount, unit }. (Older lines have `qty` instead of `amount`.)
export const lineAmount = l => l.amount ?? l.qty ?? 1;
export const lineUnit = (l, ing) => l.unit || ing?.packUnit || "each";
// Size of one package in base units (g / ml / count). 0 = package size not set yet.
export const packBase = ing => (ing.packSize > 0 ? ing.packSize * unitDef(ing.packUnit || "each").f : 0);
export const packUnitOf = ing => ing.packUnit || "each";
export const toPackUnit = (ing, base) => base / unitDef(packUnitOf(ing)).f;
export const lineMismatch = (line, ing) => packBase(ing) > 0 && !sameDim(lineUnit(line, ing), packUnitOf(ing));

// Can this recipe line be converted into the ingredient's package unit? (cups → oz, oz → lb: yes; cups → "bunch": no)
export const convertible = (line, ing) => packBase(ing) > 0 && sameDim(lineUnit(line, ing), packUnitOf(ing));

// How much of the ingredient a recipe line needs, in base units. 0 when it can't be converted:
// those uses are tracked separately ("fixed") and simply mean "buy 1 package".
export function contribution(line, ing) {
  return convertible(line, ing) ? lineAmount(line) * unitDef(lineUnit(line, ing)).f : 0;
}

// Packages to buy for a cart item.
export function packagesFor(item, ing) {
  if (item.override != null) return item.override;
  const pb = packBase(ing), need = item.needBase || 0;
  const byAmount = need <= 1e-9 ? 0 : Math.ceil((pb > 0 ? need / pb : need) - 1e-9);
  // Any use that can't be converted to the package unit just needs 1 package (not 1 per recipe).
  return Math.max(byAmount, item.fixed > 0 ? 1 : 0) + (item.manual || 0);
}

// Leftover numbers for buying `packs` packages when `needBase` is actually used.
export function usage(ing, needBase, packs) {
  const pb = packBase(ing);
  if (!(pb > 0)) return null;
  const bought = packs * pb, price = ing.price || 0;
  const leftover = Math.max(0, bought - needBase);
  return {
    bought, leftover, needed: needBase,
    pct: bought > 0 ? leftover / bought : 0,
    leftoverValue: leftover / pb * price,
    usedValue: Math.min(needBase, bought) / pb * price,
    boughtText: `${fmtNum(toPackUnit(ing, bought))} ${packUnitOf(ing)}`,
    neededText: `${fmtNum(toPackUnit(ing, needBase))} ${packUnitOf(ing)}`,
    leftoverText: `${fmtNum(toPackUnit(ing, leftover))} ${packUnitOf(ing)}`
  };
}

// Per-ingredient breakdown for one recipe, assuming you buy whole packages just for it.
export function recipeAnalysis(recipe) {
  const rows = [];
  for (const line of recipe.ingredients || []) {
    const ing = state.ingredients.find(i => i.id === line.ingredientId);
    if (!ing) continue;
    const pb = packBase(ing), conv = convertible(line, ing);
    const need = conv ? contribution(line, ing) : pb; // can't convert → uses 1 whole package
    const packs = conv ? Math.max(1, Math.ceil(need / pb - 1e-9)) : 1;
    const u = usage(ing, need, packs);
    rows.push({
      line, ing, packs, usage: u, mismatch: lineMismatch(line, ing), noSize: !(pb > 0),
      packCost: packs * (ing.price || 0),
      usedCost: u ? u.usedValue : packs * (ing.price || 0)
    });
  }
  return {
    rows,
    usedCost: rows.reduce((s, r) => s + r.usedCost, 0),
    packCost: rows.reduce((s, r) => s + r.packCost, 0),
    leftoverValue: rows.reduce((s, r) => s + (r.usage?.leftoverValue || 0), 0)
  };
}

export const recipesUsing = ingredientId => state.recipes.filter(r => (r.ingredients || []).some(l => l.ingredientId === ingredientId));

/* ---------- ingredients ---------- */
export const findIngredient = name => state.ingredients.find(i => i.name.toLowerCase() === name.trim().toLowerCase());

export async function ensureIngredient(name, unit) {
  const hit = findIngredient(name);
  if (hit) return hit.id;
  const ref = doc(ucol("ingredients"));
  const data = { name: name.trim(), category: "", section: "", price: 0, packSize: 0, packUnit: unit || "each", unit: "", link: "", photo: "" };
  await setDoc(ref, data);
  state.ingredients.push({ id: ref.id, ...data });
  return ref.id;
}

export async function saveIngredient(data, id) {
  const old = id ? state.ingredients.find(x => x.id === id) : null;
  const ref = id ? uref("ingredients", id) : doc(ucol("ingredients"));
  await setDoc(ref, data);
  const rec = { id: ref.id, ...data };
  const i = state.ingredients.findIndex(x => x.id === ref.id);
  if (i >= 0) state.ingredients[i] = rec; else state.ingredients.push(rec);
  await ensureInList("categories", data.category);
  await ensureInList("sections", data.section);
  if (old && ((old.packSize || 0) !== (data.packSize || 0) || packUnitOf(old) !== packUnitOf(data))) if (state.settings.cartWeek && state.cart.some(c => c.id === ref.id)) await addWeekToCart(parseYmd(state.settings.cartWeek));
  return ref.id;
}

export async function deleteIngredient(id) {
  const batch = writeBatch(db);
  batch.delete(uref("ingredients", id));
  batch.delete(uref("cart", id));
  state.cart = state.cart.filter(c => c.id !== id);
  state.recipes.forEach(r => {
    if ((r.ingredients || []).some(l => l.ingredientId === id)) {
      batch.update(uref("recipes", r.id), { ingredients: r.ingredients.filter(l => l.ingredientId !== id) });
    }
  });
  await batch.commit();
}

/* ---------- cart ---------- */
// Cart item: { id (= ingredient id), needBase (from the chosen week's meals), manual (extra packages added by hand), override (packages, or null), checked }
export const cartLines = () => state.cart
  .map(item => ({ item, ing: state.ingredients.find(i => i.id === item.id) }))
  .filter(x => x.ing);
export const linePackages = ({ item, ing }) => packagesFor(item, ing);
export const lineTotal = l => (l.ing.price || 0) * packagesFor(l.item, l.ing);

const writeCartItem = c => setDoc(uref("cart", c.id), {
  ingredientId: c.id, needBase: c.needBase || 0, fixed: c.fixed || 0, manual: c.manual || 0, override: c.override ?? null, checked: !!c.checked
});

export async function addToCart(ingredientId, n = 1) {
  let cur = state.cart.find(c => c.id === ingredientId);
  if (cur) { cur.manual = (cur.manual || 0) + n; cur.override = null; cur.checked = false; }
  else { cur = { id: ingredientId, needBase: 0, manual: n, override: null, checked: false }; state.cart.push(cur); }
  await writeCartItem(cur);
}
export async function setCartQty(id, qty) {
  if (qty <= 0) return removeFromCart(id);
  const cur = state.cart.find(c => c.id === id); if (!cur) return;
  cur.override = qty;
  await writeCartItem(cur);
}
export async function resetCartQty(id) {
  const cur = state.cart.find(c => c.id === id); if (!cur) return;
  cur.override = null;
  await writeCartItem(cur);
}
export async function toggleChecked(id) {
  const cur = state.cart.find(c => c.id === id); if (!cur) return;
  cur.checked = !cur.checked;
  await writeCartItem(cur);
}
export async function removeFromCart(id) {
  state.cart = state.cart.filter(c => c.id !== id);
  await deleteDoc(uref("cart", id));
}
export async function clearCart(onlyChecked) {
  const targets = state.cart.filter(c => !onlyChecked || c.checked);
  state.cart = state.cart.filter(c => !targets.includes(c));
  for (let i = 0; i < targets.length; i += 400) {
    const batch = writeBatch(db);
    targets.slice(i, i + 400).forEach(c => batch.delete(uref("cart", c.id)));
    await batch.commit();
  }
}

/* ---------- weekly breakdown + cart ---------- */
const WEEK_SLOTS = ["breakfast", "lunch", "lunchHealthy", "main", "side", "veg"];
const shortDate = d => d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
export const weekLabel = ws => `${shortDate(ws)} – ${shortDate(addDays(ws, 6))}`;

// Everything planned for the 7 days starting at `ws` (a Date): ingredient lines per meal, and totals per ingredient.
export function weekBreakdown(ws) {
  const days = Array.from({ length: 7 }, (_, i) => {
    const key = ymd(addDays(ws, i)), p = state.plan[key] || {}, meals = [];
    for (const slot of WEEK_SLOTS) {
      const id = p[slot]; if (!id) continue;
      if (slot === "lunch" && id === LEFTOVERS) { meals.push({ slot, leftovers: true, lines: [] }); continue; }
      const recipe = state.recipes.find(r => r.id === id); if (!recipe) continue;
      const lines = (recipe.ingredients || []).map(line => {
        const ing = state.ingredients.find(x => x.id === line.ingredientId);
        return ing ? { line, ing, amount: lineAmount(line), unit: lineUnit(line, ing), conv: convertible(line, ing) } : null;
      }).filter(Boolean);
      meals.push({ slot, recipe, lines });
    }
    return { key, date: parseYmd(key), meals };
  });
  const map = new Map();
  for (const d of days) for (const m of d.meals) for (const l of m.lines) {
    let t = map.get(l.ing.id);
    if (!t) map.set(l.ing.id, t = { ing: l.ing, needBase: 0, fixed: 0, byUnit: new Map(), uses: 0 });
    if (l.conv) t.needBase += contribution(l.line, l.ing); else t.fixed++;
    t.byUnit.set(l.unit, (t.byUnit.get(l.unit) || 0) + l.amount);
    t.uses++;
  }
  const totals = [...map.values()].map(t => {
    const packs = packagesFor({ needBase: t.needBase, fixed: t.fixed, manual: 0, override: null }, t.ing);
    const pb = packBase(t.ing);
    const effNeed = t.fixed > 0 && pb > 0 ? Math.max(t.needBase, pb) : t.needBase; // can't-convert uses count as a whole package
    return { ...t, packs, cost: packs * (t.ing.price || 0), usage: usage(t.ing, effNeed, packs) };
  }).sort((x, y) => x.ing.name.localeCompare(y.ing.name));
  return {
    days, totals,
    mealCount: days.reduce((n, d) => n + d.meals.filter(m => !m.leftovers).length, 0),
    cost: totals.reduce((sum, t) => sum + t.cost, 0)
  };
}

// Put one week's ingredients in the cart. Replaces the previously planned items; hand-added extras stay.
export async function addWeekToCart(ws) {
  const key = ymd(ws), sameWeek = state.settings.cartWeek === key;
  const planned = new Map(weekBreakdown(ws).totals.map(t => [t.ing.id, t]));
  const keep = new Set([...planned.keys(), ...state.cart.filter(c => c.manual > 0).map(c => c.id)]);
  const ops = state.cart.filter(c => !keep.has(c.id)).map(c => ["del", c.id]);
  const next = [];
  for (const id of keep) {
    if (!state.ingredients.some(i => i.id === id)) continue;
    const cur = state.cart.find(c => c.id === id), t = planned.get(id);
    const item = { id, needBase: t?.needBase || 0, fixed: t?.fixed || 0, manual: cur?.manual || 0, override: null, checked: sameWeek && !!cur?.checked };
    next.push(item); ops.push(["set", item]);
  }
  state.cart = next; state.settings.cartWeek = key;
  for (let i = 0; i < ops.length; i += 400) {
    const batch = writeBatch(db);
    ops.slice(i, i + 400).forEach(([k, v]) => k === "del" ? batch.delete(uref("cart", v)) : batch.set(uref("cart", v.id), { ingredientId: v.id, needBase: v.needBase, fixed: v.fixed, manual: v.manual, override: null, checked: v.checked }));
    await batch.commit();
  }
  await setDoc(uref("meta", "settings"), { cartWeek: key }, { merge: true });
  return planned.size;
}

// Has the meal plan for the cart's week changed since it was added?
export function cartStale() {
  const key = state.settings.cartWeek; if (!key) return false;
  const planned = new Map(weekBreakdown(parseYmd(key)).totals.map(t => [t.ing.id, t]));
  for (const t of planned.values()) {
    const c = state.cart.find(x => x.id === t.ing.id);
    if (!c || Math.abs((c.needBase || 0) - t.needBase) > 1e-6 || (c.fixed || 0) !== t.fixed) return true;
  }
  return state.cart.some(c => ((c.needBase || 0) > 1e-9 || c.fixed > 0) && !planned.has(c.id));
}

// "Add to cart" for a week, asking first if that would replace a different week that's already there.
export async function addWeekWithConfirm(ws) {
  const w = weekBreakdown(ws);
  if (!w.totals.length) { toast("Nothing planned for this week yet"); return false; }
  const cur = state.settings.cartWeek, key = ymd(ws);
  const hasPlanned = state.cart.some(c => (c.needBase || 0) > 1e-9 || c.fixed > 0);
  if (hasPlanned && cur && cur !== key && !confirm(`Your cart currently has the week of ${weekLabel(parseYmd(cur))}.\n\nReplace it with ${weekLabel(ws)}? (Items you added by hand stay.)`)) return false;
  await addWeekToCart(ws);
  toast(`Cart now has ${w.totals.length} ingredients for ${weekLabel(ws)}`);
  return true;
}

// One-time: the cart used to follow every planned week. Clear that out; keep only things added by hand.
async function resetPlannedCart() {
  const ops = state.cart.map(c => (c.legacy || !(c.manual > 0)) ? ["del", c.id] : ["set", c]);
  state.cart = state.cart.filter(c => !c.legacy && c.manual > 0).map(c => ({ ...c, needBase: 0, fixed: 0, override: null }));
  for (let i = 0; i < ops.length; i += 400) {
    const batch = writeBatch(db);
    ops.slice(i, i + 400).forEach(([k, v]) => k === "del" ? batch.delete(uref("cart", v)) : batch.set(uref("cart", v.id), { ingredientId: v.id, needBase: 0, fixed: 0, manual: v.manual, override: null, checked: !!v.checked }));
    await batch.commit();
  }
}

// Popup: what each meal in the week needs, and the totals per ingredient. Includes an Add-to-cart button.
export function openWeekPopup(ws) {
  const w = weekBreakdown(ws), key = ymd(ws), inCart = state.settings.cartWeek === key;
  const unitsText = t => [...t.byUnit].map(([u, a]) => `${fmtNum(a)} ${esc(u)}`).join(" + ");
  const thumb = ing => ing.photo ? `<img src="${ing.photo}" alt="" style="width:28px;height:28px;border-radius:6px;object-fit:cover;vertical-align:middle;margin-right:.4rem">` : "";
  const totalsRows = w.totals.map(t => {
    const u = t.usage, noSize = !(packBase(t.ing) > 0);
    return `<tr><td>${thumb(t.ing)}<b>${esc(t.ing.name)}</b></td>
      <td>${unitsText(t)}<div class="muted">${t.uses} use${t.uses > 1 ? "s" : ""}${t.fixed ? ` · ${t.fixed} can't convert → counted as 1 package` : ""}</div></td>
      <td>${t.packs} × ${noSize ? "<span class='warn'>no size set</span>" : `${fmtNum(t.ing.packSize)} ${esc(t.ing.packUnit)}`}</td>
      <td>${u ? `${u.leftoverText}<div class="muted">${Math.round(u.pct * 100)}%</div>` : "—"}</td>
      <td>${t.ing.price ? money(t.cost) : "<span class='warn'>no price</span>"}</td></tr>`;
  }).join("");
  const byMeal = w.days.filter(d => d.meals.length).map(d => `<h3 style="margin-top:1rem">${d.date.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" })}</h3>` +
    d.meals.map(m => m.leftovers
      ? `<div class="wk-meal"><b>♻️ Lunch: Leftovers</b> <span class="muted">(nothing to buy)</span></div>`
      : `<div class="wk-meal"><b>${SLOT_META[m.slot].emoji} ${SLOT_META[m.slot].label}: ${esc(m.recipe.name)}</b>${m.lines.length
        ? `<table class="rtable"><tbody>${m.lines.map(l => `<tr><td>${thumb(l.ing)}${esc(l.ing.name)}</td><td>${fmtNum(l.amount)} ${esc(l.unit)}</td>${l.conv ? "<td></td>" : `<td class="muted">can't convert → 1 package</td>`}</tr>`).join("")}</tbody></table>`
        : `<div class="muted">No ingredients saved for this recipe</div>`}</div>`).join("")).join("");
  const m = openModal(`Ingredients for ${weekLabel(ws)}`, w.totals.length ? `
    <div class="seg" style="margin-bottom:.8rem"><button type="button" class="on" data-tab="totals">Totals for the week</button><button type="button" data-tab="meals">By meal</button></div>
    <div id="wk-totals"><div class="tablewrap"><table class="rtable"><thead><tr><th>Ingredient</th><th>Needed this week</th><th>Buy</th><th>Leftover</th><th>Cost</th></tr></thead><tbody>${totalsRows}</tbody></table></div>
      <p><b>${w.totals.length}</b> ingredients across <b>${w.mealCount}</b> meals · estimated <b>${money(w.cost)}</b></p></div>
    <div id="wk-meals" hidden>${byMeal}</div>
    <div class="modal-actions"><button type="button" id="wk-close">Close</button><button type="button" class="primary" id="wk-add">${inCart ? "🛒 Update cart" : "🛒 Add to cart"}</button></div>`
    : `<p class="muted">Nothing is planned for this week yet.</p><div class="modal-actions"><button type="button" id="wk-close">Close</button></div>`, { wide: true });
  m.el.querySelector("#wk-close").onclick = m.close;
  const add = m.el.querySelector("#wk-add");
  if (add) {
    add.onclick = async () => { if (await addWeekWithConfirm(ws)) { m.close(); location.href = "cart.html"; } };
    m.el.querySelectorAll("[data-tab]").forEach(b => b.onclick = () => {
      m.el.querySelectorAll("[data-tab]").forEach(x => x.classList.toggle("on", x === b));
      m.el.querySelector("#wk-totals").hidden = b.dataset.tab !== "totals";
      m.el.querySelector("#wk-meals").hidden = b.dataset.tab !== "meals";
    });
  }
}

/* ---------- meal plan ---------- */
export async function setPlanSlot(date, slot, newId) {
  const cur = state.plan[date] || {};
  const old = cur[slot] || null;
  newId = newId || null;
  if (old === newId) return;
  state.plan[date] = { ...cur, [slot]: newId };
  await setDoc(uref("plan", date), { [slot]: newId }, { merge: true });
}

/* ---------- recipes ---------- */
export async function saveRecipe(data, id) {
  const ref = id ? uref("recipes", id) : doc(ucol("recipes"));
  await setDoc(ref, data);
  const rec = { id: ref.id, ...data };
  const i = state.recipes.findIndex(r => r.id === ref.id);
  if (i >= 0) state.recipes[i] = rec; else state.recipes.push(rec);
  return ref.id;
}

export async function deleteRecipe(id) {
  for (const [date, day] of Object.entries(state.plan)) {
    for (const slot of SLOT_KEYS) if (day[slot] === id) await setPlanSlot(date, slot, null);
  }
  await saveDirectionImages(id, []); // remove its direction images
  await deleteDoc(uref("recipes", id));
  state.recipes = state.recipes.filter(r => r.id !== id);
}

/* ---------- recipe direction images (photos/screenshots of the instructions) ---------- */
// Stored one image per document in their own collection so a recipe can have several pages
// without hitting the 1 MB document limit, and so other pages don't download them.
export async function loadDirectionImages(recipeId) {
  const snap = await getDocs(query(ucol("directionImages"), where("recipeId", "==", recipeId)));
  return snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (a.n || 0) - (b.n || 0));
}

// `images` is the final ordered list: [{ id?, data }]. Items without an id are new.
export async function saveDirectionImages(recipeId, images) {
  const existing = await loadDirectionImages(recipeId);
  const keep = new Set(images.map(i => i.id).filter(Boolean));
  const batch = writeBatch(db);
  existing.filter(e => !keep.has(e.id)).forEach(e => batch.delete(uref("directionImages", e.id)));
  images.forEach((img, n) => {
    if (img.id) { if (existing.find(e => e.id === img.id)?.n !== n) batch.set(uref("directionImages", img.id), { n }, { merge: true }); }
    else batch.set(doc(ucol("directionImages")), { recipeId, n, data: img.data });
  });
  await batch.commit();
}
