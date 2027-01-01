// Tiny, dependency-free input widgets shared by every capture form. Each
// factory renders into a container and returns a `{ get() }` handle read on
// submit — no state management library, no re-render cycle, just DOM.

function segmented(container, options, initial, onChange) {
  container.innerHTML = '';
  container.classList.add('segmented');
  let value = initial;
  const buttons = options.map((opt) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'seg-btn' + (opt.value === initial ? ' active' : '');
    btn.textContent = opt.label;
    btn.setAttribute('aria-pressed', opt.value === initial);
    btn.addEventListener('click', () => {
      const optional = ['activityCategory', 'activityDuration', 'stayPlatform'].includes(container.id);
      value = optional && value === opt.value ? undefined : opt.value;
      buttons.forEach((b, i) => {
        b.classList.toggle('active', options[i].value === value);
        b.setAttribute('aria-pressed', options[i].value === value);
      });
      if (onChange) onChange(value);
    });
    container.appendChild(btn);
    return btn;
  });
  return { get: () => value };
}

function chipGroup(container, options, initialSelected = []) {
  container.innerHTML = '';
  container.classList.add('chip-row');
  const selected = new Set(initialSelected);
  options.forEach((opt) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'chip' + (selected.has(opt) ? ' active' : '');
    chip.textContent = opt;
    chip.setAttribute('aria-pressed', selected.has(opt));
    chip.addEventListener('click', () => {
      if (selected.has(opt)) {
        selected.delete(opt);
        chip.classList.remove('active');
      } else {
        selected.add(opt);
        chip.classList.add('active');
      }
      chip.setAttribute('aria-pressed', selected.has(opt));
    });
    container.appendChild(chip);
  });
  return { get: () => Array.from(selected) };
}

// Open-ended tag input backed by the recent-values cache: tap a recent chip
// to add it instantly, or type a new one and press Enter/Add.
function tagInput(container, { recentField, initial = [] }) {
  container.innerHTML = '';
  container.classList.add('tag-input');

  const selectedRow = document.createElement('div');
  selectedRow.className = 'chip-row selected-row';
  const recentRow = document.createElement('div');
  recentRow.className = 'chip-row recent-row';
  const addRow = document.createElement('div');
  addRow.className = 'tag-add-row';
  const textInput = document.createElement('input');
  textInput.type = 'text';
  textInput.placeholder = recentField === 'destination' ? 'Add a destination' : 'Add a companion';
  textInput.setAttribute('aria-label', textInput.placeholder);
  const addBtn = document.createElement('button');
  addBtn.type = 'button';
  addBtn.textContent = '+';
  addBtn.setAttribute('aria-label', textInput.placeholder);
  addRow.appendChild(textInput);
  addRow.appendChild(addBtn);

  container.appendChild(selectedRow);
  container.appendChild(recentRow);
  container.appendChild(addRow);

  const values = [];

  function renderSelected() {
    for (const chip of recentRow.children) chip.hidden = values.includes(chip.textContent);
    selectedRow.innerHTML = '';
    values.forEach((v) => {
      const chip = document.createElement('span');
      chip.className = 'chip active removable';
      chip.textContent = v;
      const x = document.createElement('button');
      x.type = 'button';
      x.className = 'chip-remove';
      x.textContent = '×';
      x.setAttribute('aria-label', 'Remove ' + v);
      x.addEventListener('click', () => {
        values.splice(values.indexOf(v), 1);
        renderSelected();
      });
      chip.appendChild(x);
      selectedRow.appendChild(chip);
    });
  }

  function addValue(v) {
    v = v.trim();
    if (!v || values.includes(v)) return;
    values.push(v);
    renderSelected();
    textInput.value = '';
  }

  const recents = recentField ? recentGet(recentField) : [];
  recents.forEach((v) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'chip';
    chip.textContent = v;
    chip.addEventListener('click', () => addValue(v));
    recentRow.appendChild(chip);
  });

  addBtn.addEventListener('click', () => addValue(textInput.value));
  textInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addValue(textInput.value);
    }
  });

  initial.forEach(addValue);

  return { get: () => {
    addValue(textInput.value);
    return values.slice();
  } };
}

function starRating(container, initial = 0) {
  container.innerHTML = '';
  container.classList.add('star-row');
  let value = initial;
  const stars = [];
  for (let i = 1; i <= 5; i++) {
    const star = document.createElement('button');
    star.type = 'button';
    star.className = 'star-btn';
    star.setAttribute('aria-label', i + (i === 1 ? ' star' : ' stars'));
    star.setAttribute('aria-pressed', i === value);
    star.textContent = i <= value ? '★' : '☆';
    star.addEventListener('click', () => {
      value = value === i ? 0 : i;
      stars.forEach((s, idx) => {
        s.textContent = idx < value ? '★' : '☆';
        s.setAttribute('aria-pressed', idx + 1 === value);
      });
    });
    stars.push(star);
    container.appendChild(star);
  }
  return { get: () => value };
}

// Cost field = a numeric input plus quick-amount chips for the common cases.
// `zeroLabel` lets callers show "Free" instead of "0" for ticket-cost fields.
function costQuickChips(container, input, amounts, zeroLabel) {
  container.innerHTML = '';
  container.classList.add('chip-row');
  amounts.forEach((amt) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'chip';
    chip.textContent = amt === 0 && zeroLabel ? zeroLabel : String(amt);
    chip.addEventListener('click', () => { input.value = amt; });
    container.appendChild(chip);
  });
}

const CURRENCIES = [
  { code: 'USD', symbol: '$' }, { code: 'EUR', symbol: '€' }, { code: 'GBP', symbol: '£' },
  { code: 'INR', symbol: '₹' }, { code: 'JPY', symbol: '¥' }, { code: 'AUD', symbol: 'A$' },
  { code: 'CAD', symbol: 'C$' }, { code: 'THB', symbol: '฿' }, { code: 'SGD', symbol: 'S$' }
];

function currencySymbol(code) {
  const c = CURRENCIES.find((c) => c.code === code);
  return c ? c.symbol : (code ? code + ' ' : '');
}
