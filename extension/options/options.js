// Options page (SPEC 4.1, 4.2): edits the size threshold and the gray shade in chrome.storage.local. Classic script
// after lib/size-threshold.js and lib/gray.js. Every valid edit is saved at once; content scripts follow
// storage.onChanged.
(() => {
  const { size, gray } = globalThis.__imageHider;
  const form = document.getElementById('form');
  const inputs = { width: form.elements.width, height: form.elements.height };
  const grayInputs = { level: form.elements.grayLevel, hex: form.elements.grayHex };
  const grayFieldset = document.getElementById('gray');
  const swatch = document.getElementById('gray-swatch');
  const status = document.getElementById('status');
  let statusTimer = 0;

  function show(t) {
    inputs.width.value = String(t.width);
    inputs.height.value = String(t.height);
  }

  function showGray(g, { hex = true } = {}) {
    grayInputs.level.value = String(gray.level(g));
    if (hex) grayInputs.hex.value = g;
    swatch.style.background = g;
  }

  function say(text) {
    status.textContent = text;
    clearTimeout(statusTimer);
    if (text) statusTimer = setTimeout(() => (status.textContent = ''), 2000);
  }

  function save(items) {
    chrome.storage.local.set(items).then(
      () => say('Saved'),
      () => say('Could not save'),
    );
  }

  function load() {
    chrome.storage.local.get([size.KEY, gray.KEY]).then((items) => {
      show(size.normalize(items[size.KEY]));
      showGray(gray.normalize(items[gray.KEY]));
    });
  }

  load();

  form.addEventListener('submit', (e) => e.preventDefault());
  form.addEventListener('input', (e) => {
    if (grayFieldset.contains(e.target)) {
      if (e.target === grayInputs.level) {
        const g = gray.fromLevel(grayInputs.level.value);
        showGray(g);
        save({ [gray.KEY]: g });
        return;
      }
      // Typed colour code: save only a valid gray; while it is incomplete or not gray, keep the stored value.
      const g = gray.parse(grayInputs.hex.value);
      grayInputs.hex.setCustomValidity(g ? '' : 'Enter a gray such as #808080');
      if (!g) return;
      showGray(g, { hex: false }); // leave the field as typed (for example #444) until it loses focus
      save({ [gray.KEY]: g });
      return;
    }
    // Save only whole numbers in range; while a field is empty or invalid, keep the stored value.
    if (!Object.values(inputs).every((i) => i.value !== '' && i.checkValidity())) return;
    save({ [size.KEY]: size.normalize({ width: inputs.width.value, height: inputs.height.value }) });
  });
  form.addEventListener('change', () => {
    grayInputs.hex.setCustomValidity('');
    load();
  });
})();
