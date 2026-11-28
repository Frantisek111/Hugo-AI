const form = document.querySelector('form');
const address = document.querySelector('#server');
const feedback = document.querySelector('#error');
const submit = form.querySelector('button');

function error(message) {
  feedback.textContent = message;
  feedback.hidden = false;
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  feedback.hidden = true;
  if (!window.Capacitor?.nativePromise) {
    error('Připojení lze nastavit v aplikaci pro Android.');
    return;
  }
  submit.disabled = true;
  submit.textContent = 'Ověřuji připojení…';
  try {
    await window.Capacitor.nativePromise('HugoServer', 'connect', { address: address.value });
  } catch (problem) {
    error(problem?.message || 'Spojení se nepodařilo ověřit.');
  } finally {
    submit.disabled = false;
    submit.textContent = 'Ověřit a připojit';
  }
});
