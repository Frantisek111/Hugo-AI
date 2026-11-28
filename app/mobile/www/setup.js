const form = document.querySelector('form');
const address = document.querySelector('#server');
const feedback = document.querySelector('#error');
const submit = form.querySelector('button');
const progress = document.querySelector('#progress');

function normalizeAddress(value) {
  const text = value.trim();
  const ip = /^\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?$/.test(text);
  return ip ? `http://${text}${text.includes(':') ? '' : ':5173'}` : text;
}

function error(message) {
  feedback.textContent = message;
  feedback.hidden = false;
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  feedback.hidden = true;
  if (!address.value.trim()) {
    error('Zadejte adresu centra.');
    address.focus();
    return;
  }
  if (!window.Capacitor?.nativePromise) {
    error('Připojení lze nastavit v aplikaci pro Android.');
    return;
  }
  submit.disabled = true;
  submit.textContent = 'Ověřuji připojení…';
  progress.textContent = 'Ověřuji připojení k centru.';
  try {
    address.value = normalizeAddress(address.value);
    await window.Capacitor.nativePromise('HugoServer', 'connect', { address: address.value });
  } catch (problem) {
    error(problem?.message || 'Spojení se nepodařilo ověřit.');
  } finally {
    submit.disabled = false;
    submit.textContent = 'Ověřit a připojit';
    progress.textContent = '';
  }
});
