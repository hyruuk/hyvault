// The connection of this computer: see `setup` in main.js.
const { setup } = globalThis;
const $ = (id) => document.getElementById(id);

const { connected, repo, version, latest, plain } = await setup.state();
$('repo').value = repo;
$('version').textContent = `Version ${version}`;
if (plain) $('where').textContent = 'It opens this vault and nothing else. This computer has no keyring to encrypt it: it stays in a file that only your account can read.';
if (connected) {
  $('key').placeholder = 'Paste a new key, or leave empty';
  $('go').textContent = 'Save';
}
$('back').hidden = $('leave').hidden = !connected;
$('update').hidden = !latest;
$('update').textContent = `Download ${latest}`;

$('make').onclick = () => setup.key($('repo').value);
$('back').onclick = () => setup.back();
$('leave').onclick = () => setup.disconnect();
$('update').onclick = () => setup.update();
document.querySelector('form').onsubmit = async (event) => {
  event.preventDefault();
  const go = $('go'), before = go.textContent;
  $('wrong').textContent = '';
  go.disabled = true;
  go.textContent = 'Opening…';
  try { $('wrong').textContent = await setup.connect($('repo').value, $('key').value); } finally {
    go.disabled = false;
    go.textContent = before;
  }
};
