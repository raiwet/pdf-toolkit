// The PDF Toolkit's tests. tests/files/ has small made-up PDFs:
//   report.pdf      five pages, tall. Page 1 links to the others, and page 4 says SECRET
//   log.pdf         two pages, wide
//   locked.pdf      log.pdf with the password "core"
//   no-changes.pdf  log.pdf, open to anyone but locked against changes
//   legacy.pdf      three pages with bookmarks and a form, locked against changes the old way (40-bit RC4)
//   scan.pdf        one page that's a JPEG 2000 picture, like some scanners make: white, with a green box
import fs from 'node:fs/promises';
import { test, expect, toolTests } from './.site/tests/kit/common.mjs';

toolTests({ name: 'PDF Toolkit' });

const add = async (page, ...names) => {
	const before = await page.locator('.page').count();
	await page.setInputFiles('#files', names.map(name => `files/${name}`));
	await expect.poll(() => page.locator('.page').count()).toBeGreaterThan(before);
	await expect(page.locator('#choose')).toBeEnabled();
};
const how = (page, value) => page.click(`label:has([name="save"][value="${value}"])`);
const pick = async (page, ...numbers) => { for (const number of numbers) await page.locator('.page button').nth(number - 1).click(); };
async function save(page) {
	const [file] = await Promise.all([page.waitForEvent('download'), page.click('#save')]);
	return { name: file.suggestedFilename(), bytes: await fs.readFile(await file.path()) };
}
// What a PDF says on each page, which way it's turned, and where its links go
const read = (page, bytes) => page.evaluate(async data => {
	const { getDocument } = await import('/pdf-toolkit/assets/lib/pdfjs/pdf.min.mjs'), pdf = await getDocument({ data: Uint8Array.from(atob(data), letter => letter.charCodeAt(0)) }).promise, pages = [];
	for (let i = 1; i <= pdf.numPages; i++) {
		const one = await pdf.getPage(i), links = [];
		for (const { dest } of await one.getAnnotations()) links.push(Array.isArray(dest) && dest[0] ? await pdf.getPageIndex(dest[0]).then(at => at + 1, () => 'lost') : 'nowhere');
		pages.push({ says: (await one.getTextContent()).items.map(item => item.str).join(''), turned: one.rotate, links });
	}
	return pages;
}, bytes.toString('base64'));
const says = async (page, bytes) => (await read(page, bytes)).map(each => each.says);
// The files inside a .zip that isn't squeezed
const unzip = bytes => {
	const files = {};
	for (let at = 0; bytes.readUInt32LE(at) === 0x04034b50;) {
		const size = bytes.readUInt32LE(at + 18), name = at + 30, start = name + bytes.readUInt16LE(at + 26);
		files[bytes.toString('utf8', name, start)] = bytes.subarray(start, start + size);
		at = start + size;
	}
	return files;
};

test('merges PDFs in order, on a phone too', async ({ page }) => {
	await page.goto('./');
	await add(page, 'log.pdf', 'report.pdf');
	await expect(page.locator('.page')).toHaveCount(7);
	await expect(page.locator('.page img[src]').first()).toBeVisible();
	const { name, bytes } = await save(page);
	expect(name).toBe('merged.pdf');
	expect(await says(page, bytes)).toEqual(['Log one', 'Log two', 'Report one', 'Report two', 'Report three', 'SECRET four', 'Report five']);
	await expect(page.locator('#status')).toContainText('Saved merged.pdf, 7 pages');
});

test('turns, moves and removes picked pages, and undoes it', async ({ page }) => {
	await page.goto('./');
	await add(page, 'report.pdf');
	await expect(page.locator('#turn-right')).toBeDisabled();
	await pick(page, 1);
	await page.click('#turn-right');
	await page.click('#later');
	await pick(page, 2, 5);  // unpicks the one that moved, and picks the last
	await page.click('#turn-left');
	await page.click('#remove');
	const { name, bytes } = await save(page);
	expect(name).toBe('report-edited.pdf');
	expect((await read(page, bytes)).map(({ says, turned }) => [says, turned])).toEqual([['Report two', 0], ['Report one', 90], ['Report three', 0], ['SECRET four', 0]]);
	await page.click('#undo');
	await expect(page.locator('.page')).toHaveCount(5);
	expect((await read(page, (await save(page)).bytes)).map(each => each.turned)).toEqual([0, 90, 0, 0, 270]);
	for (let i = 0; i < 3; i++) await page.click('#undo');
	await expect(page.locator('#undo')).toBeDisabled();
	expect(await says(page, (await save(page)).bytes)).toEqual(['Report one', 'Report two', 'Report three', 'SECRET four', 'Report five']);
});

// Page 1 links to page 4, which a plain copy would bring along, hidden
test('a removed page is really gone, and links go to the pages that are left', async ({ page }) => {
	await page.goto('./');
	await add(page, 'report.pdf');
	await pick(page, 4);
	await page.click('#remove');
	await pick(page, 4);
	await page.click('#earlier');  // Report five, now third
	const { bytes } = await save(page), whole = bytes.toString('latin1');
	expect((await fs.readFile('files/report.pdf')).toString('latin1')).toContain('SECRET');
	expect(whole).not.toContain('SECRET');
	expect((await read(page, bytes))[0]).toEqual({ says: 'Report one', turned: 0, links: [2, 4, 'nowhere', 3] });
	expect(whole).not.toContain('RaiwetFrom');
	expect(whole.split('(Report two)').length - 1, 'each page is in it once').toBe(1);
});

test('splits at the picked pages, or every few, into a .zip', async ({ page }) => {
	await page.goto('./');
	await add(page, 'report.pdf');
	await how(page, 'before');
	await expect(page.locator('#save')).toBeDisabled();
	await expect(page.locator('#status')).toContainText('should start a new PDF');
	await pick(page, 3, 5);
	await expect(page.locator('#save')).toHaveText('Save 3 PDFs');
	let { name, bytes } = await save(page), files = unzip(bytes);
	expect(name).toBe('report.zip');
	expect(Object.keys(files)).toEqual(['report-1.pdf', 'report-2.pdf', 'report-3.pdf']);
	expect(await says(page, files['report-2.pdf'])).toEqual(['Report three', 'SECRET four']);
	await how(page, 'every');
	await page.fill('#every', '2');
	files = unzip((await save(page)).bytes);
	expect(await says(page, files['report-3.pdf'])).toEqual(['Report five']);
	await page.fill('#every', '0');
	await expect(page.locator('#save')).toBeDisabled();
	await how(page, 'picked');
	expect(await says(page, (await save(page)).bytes)).toEqual(['Report three', 'Report five']);
});

test('a mouse drags pages, with the picked ones together', async ({ page }) => {
	await page.goto('./');
	await add(page, 'report.pdf');
	const middle = async (i, part) => { const box = await page.locator('.page').nth(i - 1).boundingBox(); return [box.x + box.width * part, box.y + box.height / 2]; };
	await page.mouse.move(...await middle(5, 0.5));
	await page.mouse.down();
	await page.mouse.move(...await middle(1, 0.2), { steps: 8 });
	await expect(page.locator('.land-before')).toHaveCount(1);
	await page.mouse.up();
	await expect(page.locator('.page').first()).toContainText('was 5');
	await expect(page.locator('[aria-pressed="true"]')).toHaveCount(0);  // dragging doesn't pick it
	await pick(page, 1, 2);
	await page.mouse.move(...await middle(1, 0.5));
	await page.mouse.down();
	await page.mouse.move(...await middle(4, 0.8), { steps: 8 });
	await expect(page.locator('.ghost')).toHaveAttribute('data-count', '2');
	await page.mouse.up();
	expect(await says(page, (await save(page)).bytes)).toEqual(['Report two', 'Report three', 'Report five', 'Report one', 'SECRET four']);
});

test('on a phone, holding a page picks it up, and swiping doesn’t', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 900 });
	await page.goto('./');
	await add(page, 'report.pdf');
	const finger = (type, from, to) => page.evaluate(([type, from, to]) => {
		const item = document.querySelectorAll('.page:not(.ghost)')[from - 1].firstChild, box = document.querySelectorAll('.page:not(.ghost)')[to - 1].getBoundingClientRect();
		item.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 5, pointerType: 'touch', button: 0, clientX: box.left + box.width * 0.2, clientY: box.top + box.height / 2 }));
	}, [type, from, to]);
	await finger('pointerdown', 3, 3);
	await finger('pointermove', 3, 1);  // straight away: a swipe
	await finger('pointerup', 3, 1);
	await expect(page.locator('.page').first()).not.toContainText('was');
	await finger('pointerdown', 3, 3);
	await expect(page.locator('.ghost')).toHaveCount(1);
	await finger('pointermove', 3, 1);
	await finger('pointerup', 3, 1);
	await expect(page.locator('.page').first()).toContainText('was 3');
	await expect(page.locator('.ghost')).toHaveCount(0);
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('asks for a password', async ({ page }) => {
	await page.goto('./');
	await page.setInputFiles('#files', 'files/locked.pdf');
	await page.fill('#password-text', 'wrong');
	await page.click('#password-form button');
	await expect(page.locator('#password-wrong')).toBeVisible();
	await page.fill('#password-text', 'core');
	await page.click('#password-form button');
	await expect(page.locator('.page')).toHaveCount(2);
	expect(await says(page, (await save(page)).bytes)).toEqual(['Log one', 'Log two']);
	await page.setInputFiles('#files', 'files/locked.pdf');
	await page.click('#password [data-close]');
	await expect(page.locator('#status')).toContainText('locked.pdf needs its password');
	await page.setInputFiles('#files', { name: 'notes.pdf', mimeType: 'application/pdf', buffer: Buffer.from('hello') });
	await expect(page.locator('#status')).toContainText('notes.pdf isn’t a PDF');
	await expect(page.locator('.page')).toHaveCount(2);
});

// What a PDF has besides its pages, and whether it's still locked
const extras = (page, bytes) => page.evaluate(async data => {
	const { getDocument } = await import('/pdf-toolkit/assets/lib/pdfjs/pdf.min.mjs'), pdf = await getDocument({ data: Uint8Array.from(atob(data), letter => letter.charCodeAt(0)) }).promise;
	return { locked: await pdf.getPermissions() !== null, bookmarks: (await pdf.getOutline() || []).map(each => each.title), form: (await (await pdf.getPage(1)).getAnnotations()).filter(each => each.fieldName).map(each => each.fieldValue) };
}, bytes.toString('base64'));

test('unlocks a PDF without its password, bookmarks and forms kept, on a phone too', async ({ page }) => {
	await page.goto('./');
	await add(page, 'report.pdf');
	await expect(page.locator('#locked')).toBeHidden();
	await page.click('#clear');
	await add(page, 'legacy.pdf');
	const original = await fs.readFile('files/legacy.pdf');
	const kept = { bookmarks: ['Section 1', 'Section 2', 'Section 3'], form: ['S-1234'] };
	expect(await extras(page, original)).toEqual({ locked: true, ...kept });
	await expect(page.locator('#locked')).toContainText('legacy.pdf is locked.');
	const [file] = await Promise.all([page.waitForEvent('download'), page.click('#unlock')]), bytes = await fs.readFile(await file.path());
	expect(file.suggestedFilename()).toBe('legacy-unlocked.pdf');
	expect(await extras(page, bytes)).toEqual({ locked: false, ...kept });
	expect(bytes.toString('latin1'), 'the form itself, not only its boxes').toMatch(/AcroForm/);
	expect(await says(page, bytes)).toEqual(['Assessment 1', 'Assessment 2', 'Assessment 3']);
	await expect(page.locator('#status')).toContainText('Saved legacy-unlocked.pdf');
});

test('unlocks several at once, and locked pages can be arranged', async ({ page }) => {
	await page.goto('./');
	await add(page, 'no-changes.pdf', 'legacy.pdf', 'report.pdf');
	await page.setInputFiles('#files', 'files/locked.pdf');
	await page.fill('#password-text', 'core');
	await page.click('#password-form button');
	await expect(page.locator('#unlock')).toHaveText('Save 3 unlocked copies');
	const [file] = await Promise.all([page.waitForEvent('download'), page.click('#unlock')]), files = unzip(await fs.readFile(await file.path()));
	expect(Object.keys(files)).toEqual(['no-changes-unlocked.pdf', 'legacy-unlocked.pdf', 'locked-unlocked.pdf']);
	for (const [name, bytes] of Object.entries(files)) expect((await extras(page, bytes)).locked, name).toBe(false);
	const merged = (await save(page)).bytes;
	expect(await says(page, merged)).toHaveLength(12);
	expect((await extras(page, merged)).locked).toBe(false);
});

test('draws a scanned page', async ({ page }) => {
	await page.goto('./');
	await add(page, 'scan.pdf');
	const image = page.locator('.page img[src]');
	await expect(image).toBeVisible();
	const [red, green, blue] = await image.evaluate(async picture => {
		await picture.decode();
		const pen = Object.assign(document.createElement('canvas'), { width: picture.naturalWidth, height: picture.naturalHeight }).getContext('2d');
		pen.drawImage(picture, 0, 0);
		return [...pen.getImageData(picture.naturalWidth / 2, picture.naturalHeight / 4, 1, 1).data];
	});
	expect(green - red, `${red} ${green} ${blue}`).toBeGreaterThan(50);
});

test('works with no connection, thumbnails and all', async ({ page, context }) => {
	await page.goto('./');
	await page.evaluate(() => navigator.serviceWorker.ready);
	await page.reload();
	await page.waitForTimeout(500);
	await context.setOffline(true);
	await page.reload();
	await add(page, 'report.pdf');
	await expect(page.locator('.page img[src]').first()).toBeVisible();
	expect(await says(page, (await save(page)).bytes)).toHaveLength(5);
	await context.setOffline(false);
});
