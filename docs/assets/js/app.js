(function () {
	const $ = id => document.getElementById(id);
	const el = (tag, set, ...inside) => { const made = Object.assign(document.createElement(tag), set); made.append(...inside); return made; };
	const count = (number, word) => `${number} ${word}${number === 1 ? '' : 's'}`;
	const THUMBNAIL = 320;  // dots on its longest side: sharp on a phone, and light enough for hundreds

	let documents = [];
	let pages = [];  // in the order shown: { document, index, turn, picked, item, image, drawn }
	const undo = [];  // how the pages were before each change: [{ page, turn }]
	let busy = 0, lastPicked = null, problems = [];

	// ── Taking PDFs in ───────────────────────────
	async function add(files) {
		busy++;
		problems = [];
		show();
		for (const file of files) {
			$('status').textContent = `Opening ${file.name}…`;
			try {
				const opened = await Documents.open(file, wrong => askPassword(file.name, wrong));
				documents.push(opened);
				if (pages.length) remember();
				for (let index = 0; index < opened.count; index++) pages.push(newPage(opened, index));
				arrange();
			} catch (e) {
				problems.push(/password/i.test(e.message) ? `${file.name} needs its password.`
					: `${file.name} isn’t a PDF it can open.`);
			}
		}
		busy--;
		show();
	}

	const asking = $('password');
	function askPassword(name, wrong) {
		return new Promise(done => {
			let given = null;
			$('password-file').textContent = name;
			$('password-wrong').hidden = !wrong;
			$('password-text').value = '';
			$('password-form').onsubmit = e => { e.preventDefault(); given = $('password-text').value; asking.close(); };
			asking.addEventListener('close', () => { $('password-text').value = ''; done(given); }, { once: true });
			asking.showModal();
			$('password-text').focus();
		});
	}

	// ── A page on the board ──────────────────────
	function newPage(document, index) {
		const image = el('img', { alt: '', draggable: false }), button = el('button', { type: 'button' }, el('span', { className: 'paper' }, image), el('span', { className: 'page-number' }), el('span', { className: 'page-from' }));
		const page = { document, index, turn: 0, picked: false, image, drawn: false, item: el('li', { className: 'page' }, button) };
		page.item.page = page;
		button.addEventListener('click', e => {
			const range = e.shiftKey && lastPicked && pages.includes(lastPicked) ? [pages.indexOf(lastPicked), pages.indexOf(page)].sort((a, b) => a - b) : null;
			if (range) pages.slice(range[0], range[1] + 1).forEach(each => { each.picked = true; }); else page.picked = !page.picked;
			lastPicked = page;
			show();
		});
		seen.observe(page.item);
		return page;
	}

	// Pages are drawn as they come into view, one at a time, so a long PDF opens quickly
	const waiting = [];
	let drawing = false;
	const seen = new IntersectionObserver(entries => {
		for (const { isIntersecting, target: { page } } of entries) {
			if (isIntersecting && !page.drawn) { page.drawn = true; waiting.push(page); } else if (!isIntersecting && waiting.includes(page)) { waiting.splice(waiting.indexOf(page), 1); page.drawn = false; }
		}
		draw();
	}, { rootMargin: '400px' });
	async function draw() {
		if (drawing) return;
		drawing = true;
		while (waiting.length) {
			const page = waiting.shift();
			try { page.image.src = URL.createObjectURL(await Documents.picture(page.document, page.index, THUMBNAIL)); } catch (e) { page.item.classList.add('undrawn'); }  // it can still be moved and saved
		}
		drawing = false;
	}

	// ── Changing things ──────────────────────────
	const picked = () => pages.filter(page => page.picked);
	const remember = () => { undo.push(pages.map(page => ({ page, turn: page.turn }))); if (undo.length > 100) undo.shift(); };
	function change(make) { remember(); make(); arrange(); show(); }
	// The board in the same order as the list, touching only what moved
	function arrange() {
		const items = pages.map(page => page.item);
		for (const item of [...$('pages').children]) if (!items.includes(item)) item.remove();
		items.forEach((item, i) => { if ($('pages').children[i] !== item) $('pages').insertBefore(item, $('pages').children[i] || null); });
	}
	const turn = by => change(() => picked().forEach(page => { page.turn += by; }));
	function moveBeside(moving, target, after) {
		change(() => {
			pages = pages.filter(page => !moving.includes(page));
			pages.splice(pages.indexOf(target) + (after ? 1 : 0), 0, ...moving);
		});
	}
	// One place earlier (-1) or later (1), all the picked pages together
	function step(by) {
		const moving = picked(), edge = by < 0 ? pages.indexOf(moving[0]) - 1 : pages.indexOf(moving[moving.length - 1]) + 1;
		if (pages[edge]) moveBeside(moving, pages[edge], by > 0);
		moving[0].item.scrollIntoView({ block: 'nearest' });
	}

	Drag.start($('pages'), {
		items: '.page:not(.ghost)',
		grab: ({ page }) => (page.picked ? picked() : [page]).map(each => each.item),
		drop: (moved, target, after) => moveBeside(moved.map(item => item.page), target.page, after),
	});

	// ── Saving ───────────────────────────────────
	// The PDFs that would be made: [[page, …], …], or null with what's missing in the status line
	function plan() {
		const how = document.querySelector('[name="save"]:checked').value, chosen = picked();
		if (how === 'one') return [pages];
		if (how === 'picked') return chosen.length ? [chosen] : null;
		if (how === 'before') {
			const files = [];
			pages.forEach((page, i) => { if (i === 0 || page.picked) files.push([]); files[files.length - 1].push(page); });
			return files.length > 1 ? files : null;
		}
		const every = Number($('every').value);
		return Number.isInteger(every) && every > 0 ? Array.from({ length: Math.ceil(pages.length / every) }, (_, i) => pages.slice(i * every, (i + 1) * every)) : null;
	}
	async function made() {
		const files = plan(), sources = new Map(), from = new Set(pages.map(page => page.document)), base = from.size === 1 ? [...from][0].name.replace(/\.pdf$/i, '') : 'merged';
		const width = String(files.length).length, results = [];
		for (const [i, list] of files.entries()) {
			$('status').textContent = files.length > 1 ? `Making ${i + 1} of ${files.length}…` : 'Making your PDF…';
			await new Promise(done => setTimeout(done, 0));  // lets the words show
			results.push({ name: files.length > 1 ? `${base}-${String(i + 1).padStart(width, '0')}.pdf` : from.size === 1 ? `${base}-edited.pdf` : `${base}.pdf`, blob: await Documents.write(list, sources) });
		}
		return { files: results, zip: `${base}.zip` };
	}
	async function unlocked() {
		const locked = documents.filter(each => each.locked), files = [];
		for (const each of locked) {
			$('status').textContent = `Unlocking ${each.name}…`;
			files.push({ name: `${each.name.replace(/\.pdf$/i, '')}-unlocked.pdf`, blob: await Documents.unlock(each) });
		}
		const names = Files.ownNames(files.map(({ name }) => name));
		return { files: files.map(({ blob }, i) => ({ name: names[i], blob })), zip: 'unlocked.zip' };
	}
	let ready = null;  // what was made last, until something changes: sharing has to follow a tap straight away
	async function save(make) {
		busy++;
		show();
		let problem = '';
		try {
			ready = await make();
			await Files.saveAll(ready.files, ready.zip);
		} catch (e) { problem = 'Something went wrong, so nothing was saved. If one PDF is damaged, try without it.'; ready = null; }
		busy--;
		show(true);
		$('status').textContent = problem || `Saved ${ready.files.length > 1 ? `${ready.files.length} PDFs in ${ready.zip}` : `${ready.files[0].name}${make === made ? `, ${count(plan()[0].length, 'page')}` : ''}`}, ${Files.size(ready.files.reduce((total, { blob }) => total + blob.size, 0))}.`;
	}

	// ── The page ─────────────────────────────────
	function show(keep) {
		if (!keep) ready = null;
		const any = pages.length > 0, chosen = picked(), how = document.querySelector('[name="save"]:checked').value, several = documents.length > 1;
		$('choose').textContent = documents.length ? 'Add another' : 'Choose PDFs';
		$('choose').classList.toggle('main', !documents.length);
		$('choose').disabled = busy > 0;
		$('work').hidden = $('board').hidden = !documents.length;
		$('every-row').hidden = how !== 'every';

		// Each PDF, to pick all of its pages at once
		$('documents').hidden = !several;
		$('documents').replaceChildren(...(several ? documents : []).map(each => {
			const own = pages.filter(page => page.document === each), all = own.length > 0 && own.every(page => page.picked);
			const button = el('button', { type: 'button', disabled: !own.length, textContent: `${each.name} (${own.length})`, onclick: () => { own.forEach(page => { page.picked = !all; }); show(); } });
			button.setAttribute('aria-pressed', all);
			return button;
		}));

		const locked = documents.filter(each => each.locked);
		$('locked').hidden = !locked.length;
		$('locked-names').textContent = locked.length === 1 ? `${locked[0].name} is locked.` : `${locked.length} of these are locked.`;
		$('unlock').textContent = locked.length === 1 ? 'Save unlocked copy' : `Save ${locked.length} unlocked copies`;
		$('unlock').disabled = busy > 0;

		pages.forEach((page, i) => {
			const button = page.item.firstChild, from = several ? `${page.document.name}, ${page.index + 1}` : page.index === i ? '' : `was ${page.index + 1}`;
			button.setAttribute('aria-pressed', page.picked);
			button.setAttribute('aria-label', `Page ${i + 1}${from && `, ${from}`}${page.turn % 360 ? ', turned' : ''}`);
			button.children[1].textContent = i + 1;
			button.children[2].textContent = from;
			page.image.style.transform = page.turn ? `rotate(${page.turn}deg)` : '';
			page.item.classList.toggle('starts-file', how === 'before' && page.picked && i > 0);
		});

		$('picked-count').textContent = chosen.length ? `${chosen.length} of ${pages.length} picked` : any ? 'Tap pages to pick them' : 'No pages left';
		$('pick-all').textContent = any && chosen.length === pages.length ? 'Pick none' : 'Pick all';
		$('pick-all').disabled = !any;
		for (const id of ['turn-left', 'turn-right', 'remove']) $(id).disabled = !chosen.length || busy > 0;
		$('earlier').disabled = !chosen.length || busy > 0 || (chosen[0] === pages[0] && chosen.every((page, i) => page === pages[i]));
		$('later').disabled = !chosen.length || busy > 0 || chosen.every((page, i) => page === pages[pages.length - chosen.length + i]);
		$('undo').disabled = !undo.length || busy > 0;

		const files = any ? plan() : null;
		$('save').disabled = !files || busy > 0;
		$('save').textContent = files && files.length > 1 ? `Save ${files.length} PDFs` : 'Save PDF';
		$('share').hidden = !ready || !Files.canShare(ready.files);
		if (busy) return;
		$('status').textContent = [...problems, !any ? '' : files ? '' : { picked: 'Pick the pages to save.', before: 'Pick each page that should start a new PDF.', every: 'Type how many pages each PDF should have.' }[how]].filter(Boolean).join(' ');
	}

	Files.choose($('choose'), $('files'), add);
	Files.drop(files => { if (!busy) add(files); });
	$('pick-all').addEventListener('click', () => { const all = picked().length === pages.length; pages.forEach(page => { page.picked = !all; }); show(); });
	$('turn-left').addEventListener('click', () => turn(-90));
	$('turn-right').addEventListener('click', () => turn(90));
	$('earlier').addEventListener('click', () => step(-1));
	$('later').addEventListener('click', () => step(1));
	$('remove').addEventListener('click', () => change(() => { picked().forEach(page => { page.picked = false; page.item.remove(); page.gone = true; }); pages = pages.filter(page => !page.gone); }));
	$('undo').addEventListener('click', () => {
		pages = undo.pop().map(({ page, turn }) => { page.turn = turn; page.gone = false; return page; });
		arrange();
		show();
	});
	$('clear').addEventListener('click', () => {
		documents.forEach(each => each.close());
		[...undo.flat().map(each => each.page), ...pages].forEach(page => { seen.unobserve(page.item); if (page.image.src) URL.revokeObjectURL(page.image.src); });
		documents = []; pages = []; undo.length = 0; waiting.length = 0; problems = [];
		arrange();
		show();
	});
	$('save').addEventListener('click', () => save(made));
	$('unlock').addEventListener('click', () => save(unlocked));
	$('share').addEventListener('click', () => Files.share(ready.files).catch(() => { $('status').textContent = 'Couldn’t share it from here. It’s in your downloads.'; }));
	document.querySelectorAll('[name="save"]').forEach(choice => choice.addEventListener('change', () => show()));
	$('every').addEventListener('input', () => show());
	show();
})();
