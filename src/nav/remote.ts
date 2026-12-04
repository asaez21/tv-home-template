// Remote-control navigation ("spatial navigation").
// Any element with `data-nav` can take focus. Arrow keys move focus to the
// nearest such element in that direction. While an overlay is open, the last
// element marked `data-nav-scope` on the page limits where focus can go.

export type Direction = 'up' | 'down' | 'left' | 'right';

const KEY_DIRECTIONS: Record<string, Direction> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right'
};

// Back buttons: browsers send Escape/Backspace; LG webOS sends 461, Samsung Tizen 10009.
const BACK_KEY_CODES = new Set([27, 8, 461, 10009]);

export function directionFor(e: KeyboardEvent): Direction | null {
  return KEY_DIRECTIONS[e.key] ?? null;
}

export function isBackKey(e: KeyboardEvent): boolean {
  return e.key === 'Escape' || e.key === 'Backspace' || e.key === 'GoBack' || BACK_KEY_CODES.has(e.keyCode);
}

function activeScope(): ParentNode {
  const scopes = document.querySelectorAll('[data-nav-scope]');
  return scopes.length ? scopes[scopes.length - 1] : document;
}

function focusables(scope: ParentNode): HTMLElement[] {
  return Array.from(scope.querySelectorAll<HTMLElement>('[data-nav]')).filter((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  });
}

export function focusFirst(scope: ParentNode = activeScope()): void {
  const target = scope.querySelector<HTMLElement>('[data-autofocus]') ?? focusables(scope)[0];
  if (target) focusEl(target);
}

/**
 * Focus without letting the browser scroll the page (TV web views may lay the
 * page out larger than the screen, and scrolling would push the UI off-screen).
 * Horizontal rows marked `data-scroll-x` are scrolled by hand instead.
 */
export function focusEl(el: HTMLElement): void {
  el.focus({ preventScroll: true });
  const row = el.closest<HTMLElement>('[data-scroll-x]');
  if (row) {
    const pad = 96;
    const left = el.offsetLeft - row.offsetLeft;
    const right = left + el.offsetWidth;
    if (left - pad < row.scrollLeft) row.scrollLeft = Math.max(0, left - pad);
    else if (right + pad > row.scrollLeft + row.clientWidth) row.scrollLeft = right + pad - row.clientWidth;
  }
  // Lists marked `data-scroll-y` (e.g. a league's teams) scroll up and down the same way.
  const col = el.closest<HTMLElement>('[data-scroll-y]');
  if (col) {
    const pad = 24;
    // the stage is scaled to the screen: convert on-screen distances back to page pixels
    const box = col.getBoundingClientRect();
    const k = col.offsetHeight / (box.height || 1);
    const r = el.getBoundingClientRect();
    const top = (r.top - box.top) * k + col.scrollTop;
    const bottom = top + r.height * k;
    if (top - pad < col.scrollTop) col.scrollTop = Math.max(0, top - pad);
    else if (bottom + pad > col.scrollTop + col.clientHeight) col.scrollTop = bottom + pad - col.clientHeight;
  }
}

export function moveFocus(dir: Direction): void {
  const scope = activeScope();
  let items = focusables(scope);
  const current = document.activeElement as HTMLElement | null;
  if (!current || !items.includes(current)) {
    focusFirst(scope);
    return;
  }
  // Inside a `data-nav-group` (a column such as a list), up/down stay in it.
  const group = current.closest('[data-nav-group]');
  if (group && (dir === 'up' || dir === 'down')) {
    items = items.filter((el) => group.contains(el));
  }
  // Inside a scrolling row, left/right stay in it: at its end nothing happens. (Otherwise, at the
  // start of a row, the row above's tiles that are scrolled off to the left counted as "to the
  // left", so focus jumped up and that row scrolled.)
  const row = current.closest('[data-scroll-x]');
  if (row && (dir === 'left' || dir === 'right')) {
    items = items.filter((el) => row.contains(el));
  }
  const a = current.getBoundingClientRect();
  // Left/right never change rows (that's what up/down are for): only what sits level with the
  // current item counts, i.e. overlaps at least a third of the smaller one's height.
  if (dir === 'left' || dir === 'right') {
    items = items.filter((el) => {
      const b = el.getBoundingClientRect();
      const overlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      return overlap > Math.min(a.height, b.height) / 3;
    });
  }
  const ax = a.left + a.width / 2;
  const ay = a.top + a.height / 2;

  let best: HTMLElement | null = null;
  let bestScore = Infinity;
  for (const el of items) {
    if (el === current) continue;
    const b = el.getBoundingClientRect();
    const bx = b.left + b.width / 2;
    const by = b.top + b.height / 2;
    let along: number;
    let across: number;
    switch (dir) {
      case 'right': along = b.left - a.right; across = by - ay; if (bx <= ax) continue; break;
      case 'left': along = a.left - b.right; across = by - ay; if (bx >= ax) continue; break;
      case 'down': along = b.top - a.bottom; across = bx - ax; if (by <= ay) continue; break;
      default: along = a.top - b.bottom; across = bx - ax; if (by >= ay) continue; break; // 'up'
    }
    // Up/down: something lined up with this item's left edge wins (the rows all start at the same
    // place, so from the first widget Up goes to the first app, Live TV, even if a wider tile's
    // middle happens to sit closer).
    if ((dir === 'up' || dir === 'down') && Math.abs(b.left - a.left) < 8) across = 0;
    // Prefer elements straight ahead; sideways distance counts more.
    const score = Math.max(along, 0) + Math.abs(across) * 2;
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }
  if (best) focusEl(best);
}
