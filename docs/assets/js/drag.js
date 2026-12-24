// Dragging pages around
// ---------------------
// With a mouse, press and move. On a phone, hold a page for a moment first, so an ordinary swipe
// still scrolls. Near the top or bottom of the screen, the page scrolls along.
//   Drag.start(list, { items, grab, drop })
//     items       a selector for what can be dragged, inside list
//     grab(item)  it's been picked up: gives back everything that moves with it
//     drop(moved, target, after)  let go beside target: before it, or after it
const Drag = (function () {
	const HOLD = 350, SLIP = 8, EDGE = 110;  // ms to hold; dots a finger can wander while holding, or a mouse before it's a drag; where scrolling starts

	function start(list, { items, grab, drop }) {
		let held = null;  // { item, x, y, id, timer, moved, travelled, ghost, target, after }
		let justDragged = false;

		list.addEventListener('pointerdown', e => {
			const item = e.target.closest(items);
			if (!item || held || e.button !== 0) return;
			held = { item, x: e.clientX, y: e.clientY, id: e.pointerId, moved: null };
			if (e.pointerType !== 'mouse') held.timer = setTimeout(lift, HOLD);
			justDragged = false;
		});
		addEventListener('pointermove', e => {
			if (!held || e.pointerId !== held.id) return;
			const far = Math.hypot(e.clientX - held.x, e.clientY - held.y) > SLIP;
			if (!held.moved) {
				if (held.timer) { if (far) letGo(); return; }  // a swipe, not a hold
				if (!far) return;
				lift();
			}
			held.travelled = held.travelled || far;
			held.x = e.clientX;
			held.y = e.clientY;
			follow();
		});
		addEventListener('pointerup', e => { if (held && e.pointerId === held.id) letGo(true); });
		addEventListener('pointercancel', e => { if (held && e.pointerId === held.id) letGo(); });
		addEventListener('keydown', e => { if (held && held.moved && e.key === 'Escape') letGo(); });
		// Once a page is held, a finger moves it instead of scrolling. (Browsers only listen if this was here from the start.)
		list.addEventListener('touchmove', e => { if (held && held.moved) e.preventDefault(); }, { passive: false });
		list.addEventListener('contextmenu', e => { if (held && held.timer) e.preventDefault(); });  // a long press opens a menu on some phones
		list.addEventListener('dragstart', e => e.preventDefault());  // the browser's own dragging of pictures
		// The tap that ends a drag shouldn't pick the page as well
		list.addEventListener('click', e => { if (justDragged) { e.preventDefault(); e.stopPropagation(); justDragged = false; } }, true);

		function lift() {
			held.moved = grab(held.item);
			held.ghost = held.item.cloneNode(true);
			held.ghost.classList.add('ghost');
			held.ghost.setAttribute('aria-hidden', 'true');
			held.ghost.style.width = `${held.item.offsetWidth}px`;
			if (held.moved.length > 1) held.ghost.dataset.count = held.moved.length;
			list.append(held.ghost);
			held.moved.forEach(item => item.classList.add('lifted'));
			if (navigator.vibrate && held.timer) navigator.vibrate(10);
			follow();
			scroll();
		}
		function follow() {
			held.ghost.style.left = `${held.x}px`;
			held.ghost.style.top = `${held.y}px`;
			const over = document.elementFromPoint(held.x, held.y), item = over && over.closest(items);
			mark(item && list.contains(item) && !held.moved.includes(item) ? item : null);
		}
		// Shows where it would land: a line before or after the page it's over
		function mark(target) {
			if (held.target) held.target.classList.remove('land-before', 'land-after');
			held.target = target;
			if (!target) return;
			const box = target.getBoundingClientRect();
			held.after = held.x > box.left + box.width / 2;
			target.classList.add(held.after ? 'land-after' : 'land-before');
		}
		function scroll() {
			if (!held || !held.moved) return;
			const push = !held.travelled ? 0 : held.y < EDGE ? held.y - EDGE : held.y > innerHeight - EDGE ? held.y - innerHeight + EDGE : 0;
			if (push) { scrollBy(0, push / 5); follow(); }
			requestAnimationFrame(scroll);
		}
		function letGo(dropped) {
			const { moved, ghost, target, after, timer } = held;
			clearTimeout(timer);
			if (moved) {
				ghost.remove();
				mark(null);
				moved.forEach(item => item.classList.remove('lifted'));
				justDragged = !!dropped;
				setTimeout(() => { justDragged = false; }, 50);
			}
			held = null;
			if (moved && dropped && target) drop(moved, target, after);
		}
	}

	return { start };
})();
