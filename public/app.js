const $ = selector => document.querySelector(selector);
const form = $('#order-form');
const storageKey = 'campus-cafe-order';
let order = null;
let currentOrder = null;
let busy = false;
let storageWarning = '';

function remember() {
  try {
    if (currentOrder) sessionStorage.setItem(storageKey, JSON.stringify(currentOrder));
    else sessionStorage.removeItem(storageKey);
    storageWarning = '';
  } catch { storageWarning = ' Browser storage is unavailable; keep this page open to edit your order.'; }
}
function setBusy(value) {
  busy = value;
  document.querySelectorAll('button, input, select, textarea').forEach(element => { element.disabled = value; });
}
async function request(path, options = {}) {
  const response = await fetch(path, options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Unable to complete the request.');
  return data;
}
function showOrder() {
  $('#editor').hidden = true;
  $('#summary').hidden = false;
  $('#retry').hidden = true;
  $('#new').hidden = false;
  $('#details').replaceChildren();
  for (const [label, value] of Object.entries({
    'Order ID': order._id, Name: order.customerName, Telephone: order.telephone,
    Item: order.item, Quantity: order.quantity, Notes: order.notes || '—',
    Created: new Date(order.createdAt).toLocaleString(), Updated: new Date(order.updatedAt).toLocaleString(),
  })) {
    const term = document.createElement('dt');
    const detail = document.createElement('dd');
    term.textContent = label;
    detail.textContent = value;
    $('#details').append(term, detail);
  }
}
form.addEventListener('submit', async event => {
  event.preventDefault();
  if (busy) return;
  const fields = Object.fromEntries(new FormData(form));
  fields.quantity = Number(fields.quantity);
  const editing = Boolean(order);
  // PATCH contains only the fields that changed. An unchanged form needs no request.
  const body = editing ? Object.fromEntries(Object.entries(fields).filter(([key, value]) => value !== order[key])) : fields;
  if (editing && !Object.keys(body).length) {
    showOrder();
    $('#message').textContent = 'No changes to save.';
    return;
  }
  setBusy(true);
  $('#message').textContent = 'Saving your order…';
  try {
    const data = await request(editing ? `/api/orders/${currentOrder.id}` : '/api/orders', {
      method: editing ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    order = data.order;
    currentOrder = { id: order._id };
    remember();
    showOrder();
    $('#message').textContent = (editing ? 'Order updated.' : 'Order placed!') + storageWarning;
  } catch (error) { $('#message').textContent = error.message || 'Unable to save. Please retry.'; }
  finally { setBusy(false); }
});
function editOrder() {
  // namedItem also finds fields whose names overlap collection methods, like "item".
  for (const key of ['customerName', 'telephone', 'item', 'quantity', 'notes']) form.elements.namedItem(key).value = order[key];
  $('#form-title').textContent = 'Edit your order';
  $('#submit').textContent = 'Save changes';
  $('#cancel').hidden = false;
  $('#editor').hidden = false;
  $('#summary').hidden = true;
  $('#message').textContent = '';
  form.elements.customerName.focus();
}
$('#edit').addEventListener('click', editOrder);
$('#cancel').addEventListener('click', () => { showOrder(); $('#message').textContent = 'Changes discarded.'; });
$('#new').addEventListener('click', () => {
  order = null;
  currentOrder = null;
  history.replaceState(null, '', '/');
  remember();
  form.reset();
  $('#editor').hidden = false;
  $('#summary').hidden = true;
  $('#cancel').hidden = true;
  $('#new').hidden = true;
  $('#retry').hidden = true;
  $('#form-title').textContent = 'Your order';
  $('#submit').textContent = 'Place order';
  $('#message').textContent = '';
  form.elements.customerName.focus();
});
async function restoreOrder() {
  if (busy || !currentOrder) return;
  setBusy(true);
  $('#editor').hidden = true;
  $('#message').textContent = 'Loading your saved order…';
  try {
    const data = await request(`/api/orders/${currentOrder.id}`);
    order = data.order;
    showOrder();
    remember();
    $('#message').textContent = 'Your saved order is ready.';
    if (new URLSearchParams(location.search).get('edit') === '1') editOrder();
  } catch (error) {
    $('#message').textContent = error.message;
    $('#retry').hidden = false;
    $('#new').hidden = false;
  } finally { setBusy(false); }
}
$('#retry').addEventListener('click', restoreOrder);
try {
  const saved = JSON.parse(sessionStorage.getItem(storageKey));
  if (saved && /^[a-f0-9]{24}$/i.test(saved.id)) currentOrder = { id: saved.id };
} catch { /* An empty or unavailable session starts with a new order. */ }
const requestedId = new URLSearchParams(location.search).get('order');
if (requestedId) currentOrder = { id: requestedId };
if (currentOrder) restoreOrder();
