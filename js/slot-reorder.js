const DRAG_THRESHOLD = 6;
const SCROLL_EDGE = 32;
const SCROLL_STEP = 10;

/**
 * Adds pointer and keyboard reordering to a horizontally scrolling film strip.
 *
 * @param {HTMLElement} strip The film strip containing slot buttons.
 * @param {{canMove: () => boolean, move: (source: number, destination: number) => void}} actions Slide-order callbacks.
 */
export function bindSlotReordering(strip, { canMove, move }) {
  let drag = null;
  let animation = 0;
  let suppressClick = false;

  /**
   * Sets the visible drop marker and remembers the destination.
   *
   * @param {HTMLElement|null} target The slot under or nearest the pointer.
   */
  function markTarget(target) {
    if (target === drag.source) target = null;
    if (target === drag.target) return;
    drag.target?.classList.remove('drop-before', 'drop-after');
    drag.target = target;
    if (target) {
      const before = Number(target.dataset.i) < Number(drag.source.dataset.i);
      target.classList.add(before ? 'drop-before' : 'drop-after');
    }
  }

  /**
   * Updates the closest drop slot and scrolls when the pointer is near an edge.
   *
   * @param {boolean} scroll Whether to scroll the strip in this update.
   */
  function updateTarget(scroll) {
    const { x, y } = drag;
    const bounds = strip.getBoundingClientRect();
    if (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) {
      markTarget(null);
      return;
    }
    if (scroll) {
      const edge = Math.min(SCROLL_EDGE, (bounds.right - bounds.left) / 3);
      if (x < bounds.left + edge) strip.scrollLeft -= SCROLL_STEP;
      if (x > bounds.right - edge) strip.scrollLeft += SCROLL_STEP;
    }
    let target = null;
    let distance = Infinity;
    for (const frame of strip.querySelectorAll('.frame')) {
      const { left, right } = frame.getBoundingClientRect();
      if (right <= bounds.left || left >= bounds.right) continue;
      const offset = Math.abs(x - (left + right) / 2);
      if (offset < distance) { target = frame; distance = offset; }
    }
    markTarget(target);
  }

  /** Tracks the destination while the drag is active, including during auto-scroll. */
  function track() {
    if (!drag?.active) return;
    updateTarget(true);
    animation = requestAnimationFrame(track);
  }

  /**
   * Ends a pointer gesture and, for a valid drop, moves the source slide.
   *
   * @param {PointerEvent} event The pointer that ended the gesture.
   * @param {boolean} dropped Whether the pointer was released normally.
   */
  function finish(event, dropped) {
    if (drag?.id !== event.pointerId) return;
    if (drag.active && dropped) {
      drag.x = event.clientX;
      drag.y = event.clientY;
      updateTarget(false);
    }
    const { source, target, active } = drag;
    markTarget(null);
    drag = null;
    cancelAnimationFrame(animation);
    strip.classList.remove('reordering');
    source.classList.remove('drag-source');
    if (active) suppressClick = true;
    if (active && dropped && target && canMove()) move(Number(source.dataset.i), Number(target.dataset.i));
  }

  strip.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    suppressClick = false;
    const source = event.target.closest('.frame');
    if (!source || !canMove()) return;
    // Swiping a thumbnail on a touch screen still scrolls the film strip.
    if (event.pointerType === 'touch' && !event.target.closest('.frame-grip')) return;
    source.setPointerCapture(event.pointerId);
    drag = { source, target: null, id: event.pointerId, x: event.clientX, y: event.clientY, active: false };
  });
  strip.addEventListener('pointermove', (event) => {
    if (drag?.id !== event.pointerId) return;
    if (!drag.active && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < DRAG_THRESHOLD) return;
    drag.x = event.clientX;
    drag.y = event.clientY;
    if (drag.active) return;
    drag.active = true;
    drag.source.classList.add('drag-source');
    strip.classList.add('reordering');
    animation = requestAnimationFrame(track);
  });
  strip.addEventListener('pointerup', (event) => finish(event, true));
  strip.addEventListener('pointercancel', (event) => finish(event, false));
  strip.addEventListener('lostpointercapture', (event) => finish(event, false));
  strip.addEventListener('click', (event) => {
    if (!suppressClick || event.detail === 0) return;
    suppressClick = false;
    event.stopImmediatePropagation();
    event.preventDefault();
  }, true);
  strip.addEventListener('keydown', (event) => {
    if (!event.shiftKey || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
    const source = event.target.closest('.frame');
    if (!source || !canMove()) return;
    event.preventDefault();
    const target = event.key === 'ArrowLeft' ? source.previousElementSibling : source.nextElementSibling;
    if (target?.matches('.frame')) move(Number(source.dataset.i), Number(target.dataset.i));
  });
}
