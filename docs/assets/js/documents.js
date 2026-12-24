// ═════════════════════════════════════════════
// The PDF work. Two libraries, kept in assets/lib/: PDF.js draws the pages, pdf-lib writes the files.
//
//   await Documents.open(file, askPassword)     { name, file, pdf, count, password, locked }. askPassword(wrong) gives a
//                                               password, or null to give up
//   await Documents.picture(document, i, width) a page (from 0) as a picture, for its thumbnail
//   await Documents.write(pages, sources)       a PDF, as a Blob. pages: [{ document, index, turn }]. sources is a
//                                               Map kept between calls, so each file is read once
//   await Documents.unlock(document)            the whole PDF as it was, with no password or lock, as a Blob
// ═════════════════════════════════════════════
const Documents = (function () {
	const LIBRARY = new URL('assets/lib/pdfjs/', location.href).href;
	let library = null;
	const pdfjs = () => library || (library = import(`${LIBRARY}pdf.min.mjs`).then(found => { found.GlobalWorkerOptions.workerSrc = `${LIBRARY}pdf.worker.min.mjs`; return found; }));

	async function open(file, askPassword) {
		const { getDocument, PasswordResponses } = await pdfjs();
		const loading = getDocument({ data: await file.arrayBuffer(), wasmUrl: `${LIBRARY}wasm/`, useWorkerFetch: true, enableXfa: false });
		let password = '';
		loading.onPassword = async (answer, reason) => {
			const given = await askPassword(reason === PasswordResponses.INCORRECT_PASSWORD);
			if (given === null) answer(new Error('No password')); else { password = given; answer(given); }
		};
		const pdf = await loading.promise, locked = await pdf.getPermissions() !== null;  // a password to open it, or a lock against changes
		return { name: file.name, file, pdf, count: pdf.numPages, password, locked, close: () => loading.destroy() };
	}

	async function picture({ pdf }, index, width) {
		const page = await pdf.getPage(index + 1), plain = page.getViewport({ scale: 1 });
		const viewport = page.getViewport({ scale: width / Math.max(plain.width, plain.height) });
		const canvas = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(viewport.width)), height: Math.max(1, Math.round(viewport.height)) });
		await page.render({ canvas, viewport, background: '#fff' }).promise;
		page.cleanup();
		const blob = await new Promise(done => canvas.toBlob(done, 'image/jpeg', 0.85));
		canvas.width = canvas.height = 0;  // gives a phone its memory back
		return blob;
	}

	// ── Writing ──────────────────────────────────
	async function write(pages, sources) {
		const { PDFDocument, PDFName, PDFNumber, degrees } = PDFLib, FROM = PDFName.of('RaiwetFrom');
		const made = await PDFDocument.create();
		// Copy each file's pages in one go, so what they share (fonts, a logo) is kept once
		const wanted = new Map();
		for (const page of pages) wanted.set(page.document, [...(wanted.get(page.document) || []), page]);
		const copies = new Map();
		let number = 0;
		for (const [document, list] of wanted) {
			if (!sources.has(document)) sources.set(document, await PDFDocument.load(await document.file.arrayBuffer(), { password: document.password, updateMetadata: false }));
			const source = sources.get(document);
			// Each page carries a number while it's copied, so links to it can be found again after (see keepOnly)
			source.getPages().forEach((page, i) => page.node.set(FROM, PDFNumber.of(number + i)));
			number += source.getPageCount();
			const copied = await made.copyPages(source, list.map(page => page.index));
			list.forEach((page, i) => copies.set(page, copied[i]));
		}
		for (const page of pages) {
			const copy = made.addPage(copies.get(page));
			if (page.turn) copy.setRotation(degrees(((copy.getRotation().angle + page.turn) % 360 + 360) % 360));
		}
		await made.flush();
		keepOnly(made, FROM);
		return new Blob([await made.save({ addDefaultPage: false })], { type: 'application/pdf' });
	}

	// A link to another page brings a hidden copy of that page along with it, even one that was taken
	// out. Point links at the pages that are here, drop the rest, and leave nothing behind in the file.
	function keepOnly(made, FROM) {
		const { PDFName, PDFRef, PDFDict, PDFArray, PDFStream, PDFNull } = PDFLib, { context } = made, PAGE = PDFName.of('Page');
		const here = new Map(), pageRefs = new Set();
		for (const page of made.getPages()) { here.set(String(page.node.get(FROM)), page.ref); pageRefs.add(page.ref); }
		const reached = new Set(), waiting = [];
		// What to put where this was: itself, unless it's a page that isn't one of ours
		const settle = value => {
			if (!(value instanceof PDFRef)) { waiting.push(value); return value; }
			const target = context.lookup(value);
			if (target instanceof PDFDict && target.get(PDFName.of('Type')) === PAGE && !pageRefs.has(value)) {
				const real = here.get(String(target.get(FROM)));
				return real ? settle(real) : PDFNull;
			}
			if (target !== undefined && !reached.has(value)) { reached.add(value); waiting.push(target); }
			return value;
		};
		for (const start of [context.trailerInfo.Root, context.trailerInfo.Info]) if (start) settle(start);
		while (waiting.length) {
			const value = waiting.pop(), inside = value instanceof PDFStream ? value.dict : value;
			if (inside instanceof PDFDict) { for (const [key, child] of inside.entries()) { const settled = settle(child); if (settled !== child) inside.set(key, settled); } }
			else if (inside instanceof PDFArray) for (let i = 0; i < inside.size(); i++) { const child = inside.get(i), settled = settle(child); if (settled !== child) inside.set(i, settled); }
		}
		for (const [ref] of context.enumerateIndirectObjects()) if (!reached.has(ref)) context.delete(ref);
		for (const page of made.getPages()) page.node.delete(FROM);
	}

	// ── Unlocking ────────────────────────────────
	// Saves the file whole instead of page by page, so bookmarks and forms stay. A PDF that's only locked
	// against changes opens with an empty password; one that needs a password was opened with it already.
	async function unlock({ file, password, count }) {
		const whole = await PDFLib.PDFDocument.load(await file.arrayBuffer(), { password, updateMetadata: false });
		const bytes = await whole.save({ addDefaultPage: false, updateFieldAppearances: false });
		// Open it again, to be sure
		const { getDocument } = await pdfjs(), loading = getDocument({ data: bytes.slice(), enableXfa: false });
		try {
			const pdf = await loading.promise;
			if (pdf.numPages !== count || await pdf.getPermissions() !== null) throw new Error('Still locked');
		} finally { loading.destroy(); }
		return new Blob([bytes], { type: 'application/pdf' });
	}

	return { open, picture, write, unlock };
})();
