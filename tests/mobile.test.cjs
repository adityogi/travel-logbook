const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');

const app = vm.createContext({ Path2D: class {} });
for (const script of ['vendor/geo.min', 'globe', 'views']) {
  vm.runInContext(readFileSync(join(__dirname, '../js', script + '.js'), 'utf8'), app);
}

function pointer(pointerId, clientX, clientY = 0) {
  return { pointerId, clientX, clientY, isPrimary: pointerId === 1, button: 0 };
}

test('photo and recap gestures distinguish horizontal swipes from taps and page scrolling', () => {
  const surface = { setPointerCapture() {} };
  const actions = [];
  app.onSwipe(surface, direction => actions.push(direction), () => actions.push('tap'));
  for (const end of [pointer(1, 10), pointer(1, 190), pointer(1, 101), pointer(1, 150, 100)]) {
    surface.onpointerdown(pointer(1, 100));
    surface.onpointerup(end);
  }
  surface.onpointerdown(pointer(1, 100));
  surface.onpointercancel();
  surface.onpointerup(pointer(1, 10));
  surface.onpointerdown(pointer(1, 100));
  surface.onpointerdown(pointer(2, 50));
  surface.onpointerup(pointer(1, 10));
  assert.deepEqual(actions, [1, -1, 'tap']);
});

test('pinching zooms the globe and lifting a finger resumes dragging without jumping', () => {
  const globe = { setPointerCapture() {} };
  const moves = [], scales = [];
  app.globeGestures(globe, (...delta) => moves.push(delta), scale => scales.push(scale));
  globe.onpointerdown(pointer(1, 10));
  globe.onpointermove(pointer(1, 20));
  globe.onpointerdown(pointer(2, 60));
  globe.onpointermove(pointer(2, 100));
  globe.onpointermove(pointer(1, 60));
  globe.onpointerup(pointer(2, 100));
  globe.onpointermove(pointer(1, 56, 9));
  globe.onpointercancel(pointer(1, 56, 9));
  globe.onpointermove(pointer(1, 100));
  assert.deepEqual(scales, [2, 0.5]);
  assert.deepEqual(moves, [[-10, 0], [4, 9]]);
});

test('swiping through a gallery keeps each photo, trip title and caption together', () => {
  const nodes = {
    '#photoDialog': { showModal() {} },
    '#fullPhoto': { setPointerCapture() {}, removeAttribute(name) { delete this[name]; } },
    '#photoControls': { classList: { toggle(_name, hidden) { assert.equal(hidden, false); } } },
    '#prevPhoto': {}, '#nextPhoto': {}, '#photoDialogTitle': {}, '#photoCaption': {}, '#photoPosition': {}
  };
  app.document = { querySelector: selector => nodes[selector] };
  const photos = [['Japan', 'Fuji', 'japan'], ['Iceland', 'Vík', 'iceland']].map(([tripName, caption, id]) => ({
    dataset: { tripName, caption },
    querySelector: () => ({ src: 'assets/' + id + '.webp', alt: caption }),
    closest: () => ({ querySelectorAll: () => photos })
  }));
  app.openPhoto(photos[0]);
  const image = nodes['#fullPhoto'];
  assert.equal(image.src, 'assets/japan.webp');
  image.onpointerdown(pointer(1, 170));
  image.onpointerup(pointer(1, 30));
  assert.equal(image.src, 'assets/iceland.webp');
  assert.equal(nodes['#photoCaption'].textContent, 'Vík');
  assert.equal(nodes['#photoDialogTitle'].textContent, 'Iceland');
  assert.equal(nodes['#photoPosition'].textContent, '2 / 2');
  nodes['#nextPhoto'].onclick();
  assert.equal(image.alt, 'Fuji');
  nodes['#prevPhoto'].onclick();
  assert.equal(image.alt, 'Vík');
  nodes['#photoDialog'].onclose();
  assert.equal(image.src, undefined);
});
