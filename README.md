# Meal Planner

A personal recipe + meal-planning site that runs on GitHub Pages and saves everything (recipes, photos, ingredients, plan, cart) to Firebase behind your login.

All files live in the **root** of the repo (no folders).

| File | What it is |
|---|---|
| `index.html`, `planner.html`, `recipes.html`, `calendar.html`, `ingredients.html`, `cart.html` | The pages |
| `core.js` | Shared logic (login, database, cart math) |
| `planner.js`, `recipes.js`, `calendar.js`, `ingredients.js`, `cart.js` | One script per page |
| `style.css` | Styling |
| `firebase-config.js` | **Your** Firebase keys. Not included in updates; keep the one you already have |
| `firestore.rules` | Security rules to paste into Firebase (not used by the site itself) |

## How the cart works
The cart holds **one week** at a time. In the Planner, pick a week, check it with **Week ingredients** (totals and per-meal tabs), then press **Add week to cart**. Adding a different week replaces the previous one (items you add by hand stay). If you change the plan afterwards, the Cart page offers **Update cart from plan**.

## Ratings
Open a recipe and click a circle: green = Liked it, orange = Kaitlynn liked it, purple = Brandon liked it, red = Neither liked it (click the chosen one again to clear). Circles show on recipe cards, in the Planner next to the chosen recipe, and on the Calendar. The Recipes tab can filter by rating.

## Setup
1. Firebase console → create a project → Authentication → enable Email/Password (and Google if you like).
2. Firestore Database → create → Rules tab → paste `firestore.rules` → Publish.
3. Project settings → Your apps → Web app → copy the config into `firebase-config.js`.
4. Upload everything to a GitHub repo, then Settings → Pages → Deploy from branch `main`, folder `/ (root)`.
5. Firebase → Authentication → Settings → Authorized domains → add `<your-username>.github.io`.

## Updating
Upload files with **Add file → Upload files**. Keep the exact file names (a name like `core (1).js` creates a second file and the site keeps using the old one). After committing, wait ~1 minute and hard-refresh (Ctrl+Shift+R). The version number next to your email in the top bar shows which build is live.
