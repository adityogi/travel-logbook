const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function library(saved) {
  const elements = {};
  const document = {
    querySelector: key => elements[key] ??= {},
    addEventListener() {}
  };
  const app = vm.createContext({ document, ENTRY_TYPES: {}, lastValueGet: () => saved });
  for (const file of ['views', 'app']) {
    vm.runInContext(fs.readFileSync(`${__dirname}/../js/${file}.js`, 'utf8'), app);
  }
  return { app, elements };
}

test('saved card order skips deleted trips and keeps new trips first', () => {
  const { app } = library('1,3,2');
  const journals = [5,4,3,1].map(id => ({ trip: { id } }));
  assert.deepEqual(Array.from(app.orderedTrips(journals), j => j.trip.id), [5,4,1,3]);
  assert.deepEqual(journals.map(j => j.trip.id), [5,4,3,1]);
});

test('moves selected groups one position without reversing them or crossing an edge', () => {
  const { app } = library();
  const ids = [1,2,3,4,5,6];
  const selected = new Set([1,3,4,6]);
  assert.deepEqual([...app.moveTrips(ids, selected, -1)], [1,3,4,2,6,5]);
  assert.deepEqual([...app.moveTrips(ids, selected, 1)], [2,1,5,3,4,6]);
});

test('trip deletion checks the exact name on close and resets between prompts', async () => {
  const { app, elements } = library();
  let close;
  const dialog = elements['#confirmDialog'] = {
    showModal() {},
    addEventListener(event, callback) { close = callback; }
  };
  const input = elements['#confirmName'] = { focus() {} };
  for (const name of ['rome', 'Rome ', 'Rome']) {
    const result = app.ask('Delete?', '', 'Delete', 'Rome');
    assert.equal(input.value, '');
    assert.equal(elements['#confirmOk'].disabled, true);
    input.value = name;
    input.oninput();
    assert.equal(elements['#confirmOk'].disabled, name !== 'Rome');
    dialog.returnValue = 'ok';
    close();
    assert.equal(await result, name === 'Rome');
  }
  const ordinary = app.ask('Continue?', '', 'OK');
  assert.equal(elements['#confirmNameLabel'].hidden, true);
  assert.equal(elements['#confirmOk'].disabled, false);
  close();
  assert.equal(await ordinary, false);
});

test('dragging inserts a card or ordered selection at the target and ignores self drops', () => {
  const { app } = library();
  const ids = [1,2,3,4,5];
  assert.deepEqual([...app.dropTrips(ids, new Set([2]), 2, 5)], [1,3,4,5,2]);
  const group = new Set([4,2]);
  assert.deepEqual([...app.dropTrips(ids, group, 4, 1)], [2,4,1,3,5]);
  assert.deepEqual([...app.dropTrips(ids, group, 2, 5)], [1,3,5,2,4]);
  assert.equal(app.dropTrips(ids, group, 2, 4), ids);
});

test('Edit reveals trip controls and Done clears the selection and restores plain links', () => {
  const { app, elements } = library();
  const node = tag => ({
    tag, children: [], classList: { toggle() {} }, setAttribute() {},
    append(...items) { this.children.push(...items); },
    replaceChildren() { this.children = []; },
    querySelector() { return {}; }
  });
  app.document.createElement = node;
  app.document.querySelector = key => elements[key] ??= node();
  app.dateRange = app.currencySymbol = () => '';
  app.spending = () => ({ total: 0 });
  elements['#tripSearch'] = { value: '' };
  app.renderHome([1,2].map(id => ({ trip: { id, name: 'Trip ' + id }, bundle: { activities: [] } })));
  const list = elements['#tripList'];
  const edit = elements['#editTrips'];
  assert.equal(edit.textContent, 'Edit');
  assert.equal(list.children[0].tag, 'a');
  edit.onclick();
  assert.equal(edit.textContent, 'Done');
  const controls = list.children[0].children;
  assert.equal(controls[0].className, 'trip-grip');
  const checkbox = controls.find(el => el.tag === 'label').children[0];
  checkbox.checked = true;
  checkbox.onchange();
  assert.equal(elements['#tripSelection'].hidden, false);
  edit.onclick();
  assert.equal(elements['#tripSelection'].hidden, true);
  assert.equal(list.children[0].tag, 'a');
  assert.equal(list.onpointerdown, null);
});
