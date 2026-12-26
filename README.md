# PDF Toolkit

Merges, splits, reorders, turns and removes the pages of PDFs, with page thumbnails to drag around, and saves unlocked copies of locked ones.

Live at **[raiwet.ca/pdf-toolkit](https://raiwet.ca/pdf-toolkit/)**, served by GitHub Pages from `docs/`.

## Before relying on it

- **It doesn't black out words.** Removed pages are really gone, but there's no way here to take out part of a page. A black box drawn in another program can still have the words under it.
- **Changing a PDF breaks its digital signature or seal.** Keep the original of anything signed or authenticated.
- **Bookmarks don't come along** when pages are rearranged, and forms may not be fillable any more.
- **What it saves is unlocked,** even if the original wasn't.
- **It can't open a PDF without its password,** and it's only for ones you have the right to change.
- **Check the new file before deleting the old one,** most of all with odd or damaged PDFs.

## Files

| File | What it is |
| --- | --- |
| `docs/index.html` | The page |
| `docs/assets/css/style.css` | This tool's own styles |
| `docs/assets/js/documents.js` | Reads and writes the PDFs |
| `docs/assets/js/drag.js` | Dragging pages, with a mouse or a finger |
| `docs/assets/lib/` | The two libraries (see below) |
| `docs/assets/js/app.js` | The page itself |
| `docs/assets/svg/icon.svg`, `docs/assets/png/icon.png` | Its icon (the PNG is for home screens) |

## Tests

The tests check that it opens without errors, can be installed, works offline, opens its Guide, and does its job. They run on GitHub after every push.

To run them on your own computer (needs Node):

```
cd tests
git clone https://github.com/raiwet/raiwet.github.io .site
npm ci
npx playwright install chromium
npx playwright test
```

## Shared files

It also loads files shared by all the tools from the main site (raiwet.github.io), by
dated release. This one uses **2026-12-23**:

- `/projects/assets/css/2026-12-23/`: `tool.css` (the base look), `popup.css` (the Guide pop-up) and `scroll.css` (scroll bars)
- `/projects/assets/js/2026-12-23/`: `look.js`, `remember.js`, `guide.js`, `popup.js`, `install.js`, `store.js` and `files.js` (choosing, dropping and saving files)

To move it to a newer release, change `2026-12-23` in `docs/index.html` and `docs/sw.js`, and check
the tool still looks and works right. Details are in the main site's `docs/projects/assets/README.md`.

Nothing is saved.

## Libraries

Both are unchanged, and work without any other website.

| Library | What it does | Licence | Size |
| --- | --- | --- | --- |
| [PDF.js](https://mozilla.github.io/pdf.js/) 6.5.438 (`pdfjs-dist`, the `legacy` build, for older phones) | Draws the thumbnails | Apache 2.0 (`docs/assets/lib/pdfjs/LICENSE.txt`) | 1.9 MB, plus 0.4 MB that loads only for some scanned pages |
| [pdf-lib](https://github.com/cantoo-scribe/pdf-lib) 2.11.1 (`@cantoo/pdf-lib`, the copy that's still looked after) | Writes the new PDFs | MIT (`docs/assets/lib/pdf-lib/LICENSE.txt`) | 0.6 MB |

To update one, copy the same files from the newer npm package, change the version here, and run the tests.
