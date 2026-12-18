# Recipes

A personal recipe box on GitHub Pages. Search covers recipe titles and ingredient lines only, never the instructions.

## Put it online

1. Create a GitHub repo and push the contents of this folder to the `main` branch.
2. In the repo, go to Settings → Pages. Set the source to "Deploy from a branch", branch `main`, folder `/ (root)`.
3. Go to Settings → Actions → General → Workflow permissions and choose "Read and write permissions". This lets the Action rebuild `index.json` after a recipe changes.

The site is at `https://<your-username>.github.io/<repo-name>/`. It carries a `noindex` tag so search engines skip it.

## Preview on your Mac

```
python3 -m http.server
```

Then open http://localhost:8000. (Opening index.html directly won't work because the browser blocks loading index.json from a file.)

## How it's organised

- `recipes/<name>.json`: one file per recipe (title, source, tags, ingredients, steps, cook log).
- `index.json`: built from those files by `build_index.py`. Don't edit it by hand.
- `migrate.py`: one-time import from the Google Doc. It refuses to run again while `recipes/` has files, so logged cooks are safe.

## Fixing imported recipes

The "To tidy" page lists recipes that didn't import cleanly. Open it from the link at the bottom of the home page (shown once editing is on) or at `#/tidy`. Open the file in `recipes/`, fix it, set `"review": false`, and push.

## Cook log

Each entry in a recipe's `cooked` list has a date and a note together: `{"date": "2026-12-20", "note": "Doubled the ginger", "photos": []}`. Notes from the old document appear as an undated "Notes" entry at the bottom of the same Cook Log. An entry with a date and no note shows the date and a check mark. Add entries from the site with Made it (see Editing below).

## Seasons

On the home page, Type and Season narrow the list; nothing is listed until you search or choose one. Seasons follow the astronomical calendar: spring from Mar 20, summer from Jun 21, autumn from Sep 22, winter from Dec 21.

A recipe's season comes from its last cooked date. Until a recipe has a date, set its `"season"` field by hand to `"spring"`, `"summer"`, `"autumn"` or `"winter"`. Once a cook is logged, the logged date takes over and the flag is ignored. Choose **All year** for dishes that suit any season. It beats the date, and those recipes show under every season filter as well as under All year.

### Pre-set seasons

Existing recipes have no dates, so their seasons were estimated and marked `"season_auto": true`. The estimate assumes recipes were made on Sundays in the order they appear in the original document, ending with Chicken and White Bean Stew on Dec 13, 2026, at roughly 1.5 recipes per week. Then: anything grilled is summer; soups, stews and anything that uses the oven are autumn and winter; everything else takes the season of its estimated date. Change `"season"` in a recipe file to correct one. A recipe can list more than one season.

## Reference pages

Grilling, To Do and Do not make again are reference pages (`"kind": "reference"`). They appear under "Reference" on the home page and are left out of recipe search and season counts.

## Categories

Each recipe has a `"category"`: Main, Soup & stew, Side & salad, Sauce & basics, Breakfast, Dessert & baking or Drink. The first pass was assigned from titles (`"category_auto": true`), so some will be wrong; edit the field to correct one. The collection currently has very few desserts: a tart, a granola and some banana dishes.

## No ingredients yet

Search only reads titles and ingredient lines. Recipes that are just a link plus your notes have no ingredient lines, so ingredient searches can't find them. The "To tidy" page lists them; type the ingredients into the recipe file (one per line) to make them searchable.

## Editing (Mac only)

Editing is built into the site. It switches on only in a browser where you've saved a GitHub token, so your phone and anyone else with the link see a read-only cookbook.

**One-time setup:** open `https://<your-username>.github.io/<repo>/#/settings` (bookmark it; there is deliberately no link to it on the site) and follow the steps there. In short: create a fine-grained GitHub token limited to this one repo with Contents set to Read and write, then paste it in with the repo name (`username/repo`). The token is stored only in that browser. Tokens expire (one year at most), so repeat this when it does. "Remove token from this browser" turns editing off again.

**What you can do:**
- **Add recipe:** paste the whole recipe and click Fill the form, or type it in. It splits out the title, link, ingredients, steps and notes for you to check. Set the Made on date (it starts as today) and the notes from that cook; they are saved together as the first entry in the cook log. Tick "I haven't made it yet" to add a recipe with no entry, and pick its season by hand. A panel shows how search will read each ingredient, and a warning appears if the title or link is already in the cookbook. Add measurements to the steps by hand.
- **Made it:** on any recipe, log a date, a note and photos together. Edit or delete an entry later, and add photos to an old entry or to the recipe in general.
- **Edit recipe:** change any field, including category and season, or delete the recipe. Saving a recipe clears its "needs review" flag.

**How saving works:** every save is a commit to this repo. The site shows your change at once, and GitHub Pages republishes in about a minute. If you reload before then, your change is still shown from this browser's memory for up to 15 minutes. Photos you've just uploaded may show as blank until the republish finishes.

**Photos:** each is shrunk in your browser to 1600px (plus a small thumbnail) before upload, so they stay a few hundred KB. HEIC photos from an iPhone open in Safari; in Chrome, export them as JPEG first. Deleting a photo from an entry, or deleting a recipe, leaves the image file in the repo's `photos/` folder; remove it on GitHub if you want the space back.

**If a save fails:** the message says why. Usual causes are an expired token, a token without Contents write access, or the same recipe being edited in two places at once.

## Step numbering

Steps are shown as a numbered list, so a "Step 1" label or a typed "1." at the start of a step is hidden when the recipe is displayed. The text stays as it was in the recipe file.

## Menus, References, homepage (latest)

- **Menus**: on the homepage choose *Plan a menu*, paste the whole menu as plain text (first line like `43-22 Queens St Recipes - 12/13/26` fills in the date). Section headings end with a colon (`Dinner:`). NYT links that match a saved recipe open that recipe; other links show as plain links. Menus are saved as `menus/<date>.json`. A menu runs 7 days from its date; the following planned menu shows beneath as "Next week's menu". With no menu, the homepage shows only the search. Nothing is logged as "made" from a menu.
- The name shown above the menu is the `RESTAURANT` constant near the top of the script in `index.html`.
- **References** (Grilling, To Do, Do not make again) live on `#/references`, linked at the bottom of the homepage.
- Homepage starts vertically centered with no hint text; a **Clear** button appears once you search or filter.
- The workflow `.github/workflows/build-index.yml` must watch `menus/**` as well as `recipes/**` so saving a menu rebuilds `index.json`.


## Cocktails

A second section, reached from the Recipes | Cocktails switch at the top of the home page, with its own colors.

- Each cocktail is `recipes/c-<name>.json` (kind `cocktail`): title, source, base spirit, glass, garnish, ingredients, steps, notes and cook log. The `c-` prefix keeps them apart from food recipes, so nothing else about the build changes.
- **What I have** works from My bar (`#/bar`), a checklist saved as `recipes/_bar.json`. Spirits and liqueurs you tick once; syrups and juices you untick as they run out. Ice, water, salt and sugar are always assumed. The filter shows cocktails you can make now, or ones missing up to 1, 2 or 3 ingredients, with the missing items listed.
- Each cocktail's needs are worked out from its ingredient lines ("1 ½ oz Casamigos Reposado Tequila" counts as tequila). The Formatted preview on the edit page shows what each line counts as. Slices, twists and anything marked optional or garnish are not counted.
- Base spirit follows the biggest spirit in the ingredients unless you pick one. Search covers title, ingredients and notes, like recipes. Last made and Made it work the same way.
- Cocktail reference pages ("To try", "Stocking a home bar") are ordinary reference pages with `"section": "cocktail"`, so they show in the Cocktails section instead of References.
