// Options page (SPEC 4.1): edits the size threshold in chrome.storage.local. Classic script after
// lib/size-threshold.js. Every valid edit is saved at once; content scripts follow storage.onChanged.
(() => {
  const { size } = globalThis.__imageHider;
  const form = document.getElementById('form');
  const inputs = { width: form.elements.width, height: form.elements.height };
  const status = document.getElementById('status');
  let statusTimer = 0;

  function show(t) {
    inputs.width.value = String(t.width);
    inputs.height.value = String(t.height);
  }

  function say(text) {
    status.textContent = text;
    clearTimeout(statusTimer);
    if (text) statusTimer = setTimeout(() => (status.textContent = ''), 2000);
  }

  chrome.storage.local.get(size.KEY).then((items) => show(size.normalize(items[size.KEY])));

  form.addEventListener('submit', (e) => e.preventDefault());
  form.addEventListener('input', () => {
    // Save only whole numbers in range; while a field is empty or invalid, keep the stored value.
    if (!Object.values(inputs).every((i) => i.value !== '' && i.checkValidity())) return;
    const t = size.normalize({ width: inputs.width.value, height: inputs.height.value });
    chrome.storage.local.set({ [size.KEY]: t }).then(
      () => say('Saved'),
      () => say('Could not save'),
    );
  });
  form.addEventListener('change', () => {
    chrome.storage.local.get(size.KEY).then((items) => show(size.normalize(items[size.KEY])));
  });
})();
