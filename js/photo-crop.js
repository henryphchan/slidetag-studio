/**
 * Lets the user position and zoom a fixed-ratio photo crop.
 *
 * @param {HTMLDialogElement} dialog The photo crop dialog.
 * @param {ImageBitmap} image The decoded source photo.
 * @param {number} width Output width in pixels.
 * @param {number} height Output height in pixels.
 * @returns {Promise<HTMLCanvasElement|null>} The resized photo, or null on cancellation.
 */
export function cropPhoto(dialog, image, width, height) {
  const canvas = dialog.querySelector('canvas');
  const zoom = dialog.querySelector('input[type="range"]');
  const ctx = canvas.getContext('2d');
  const baseScale = Math.max(width / image.width, height / image.height);
  const events = new AbortController();
  const { signal } = events;
  let centerX = image.width / 2;
  let centerY = image.height / 2;
  let drag = null;

  canvas.width = width;
  canvas.height = height;
  zoom.value = '1';
  dialog.returnValue = '';
  dialog.querySelector('.note').textContent =
    `${width} × ${height} pixels · Drag or use the arrow keys to position the photo.`;

  /**
   * Draws the crop at its final pixel size and keeps the image inside the crop bounds.
   */
  function draw() {
    const scale = baseScale * zoom.valueAsNumber;
    const cropWidth = Math.min(width / scale, image.width);
    const cropHeight = Math.min(height / scale, image.height);
    const halfWidth = cropWidth / 2;
    const halfHeight = cropHeight / 2;
    centerX = Math.max(halfWidth, Math.min(centerX, image.width - halfWidth));
    centerY = Math.max(halfHeight, Math.min(centerY, image.height - halfHeight));

    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width, height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, centerX - halfWidth, centerY - halfHeight, cropWidth, cropHeight, 0, 0, width, height);
  }

  /**
   * Moves the image within the preview.
   *
   * @param {number} dx Horizontal movement in output pixels.
   * @param {number} dy Vertical movement in output pixels.
   */
  function move(dx, dy) {
    const scale = baseScale * zoom.valueAsNumber;
    centerX -= dx / scale;
    centerY -= dy / scale;
    draw();
  }

  zoom.addEventListener('input', draw, { signal });
  canvas.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary || e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
  }, { signal });
  canvas.addEventListener('pointermove', (e) => {
    if (drag?.id !== e.pointerId) return;
    const rect = canvas.getBoundingClientRect();
    move((e.clientX - drag.x) * width / rect.width, (e.clientY - drag.y) * height / rect.height);
    drag.x = e.clientX;
    drag.y = e.clientY;
  }, { signal });
  canvas.addEventListener('lostpointercapture', () => { drag = null; }, { signal });

  const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  canvas.addEventListener('keydown', (e) => {
    const direction = arrows[e.key];
    if (!direction) return;
    e.preventDefault();
    const step = e.shiftKey ? 16 : 4;
    move(direction[0] * step, direction[1] * step);
  }, { signal });

  draw();
  dialog.showModal();
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => {
      events.abort();
      resolve(dialog.returnValue === 'use' ? canvas : null);
    }, { once: true });
  });
}
