const $ = selector => document.querySelector(selector);
let page = 1;
let hasNext = false;
let busy = false;
function setBusy(value) {
  busy = value;
  document.querySelectorAll('button').forEach(button => { button.disabled = value; });
  $('#previous').disabled = value || page <= 1;
  $('#next').disabled = value || !hasNext || page >= 10000;
}
async function deleteOrder(order) {
  if (busy || !window.confirm(`Delete the order for ${order.customerName} (${order.quantity} × ${order.item})? This cannot be undone.`)) return;
  setBusy(true);
  $('#status').textContent = 'Deleting order…';
  try {
    const response = await fetch(`/api/orders/${order._id}`, { method: 'DELETE' });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
  } catch (error) {
    $('#status').textContent = error.message || 'Unable to delete order. Please retry.';
    setBusy(false);
    return;
  }
  setBusy(false);
  await load('Order deleted. ');
}
async function load(message = '') {
  if (busy) return;
  setBusy(true);
  $('#status').textContent = 'Loading orders…';
  $('#rows').replaceChildren();
  try {
    let data;
    // Deleting the last order on a page may require moving to the previous page.
    do {
      const response = await fetch(`/api/orders?page=${page}`);
      data = await response.json();
      if (!response.ok) throw new Error(data.error);
      if (data.orders.length || page === 1) break;
      page--;
    } while (page >= 1);
    for (const order of data.orders) {
      const row = document.createElement('tr');
      for (const value of [order.customerName, order.telephone, order.item, order.quantity, order.notes || '—', new Date(order.createdAt).toLocaleString(), new Date(order.updatedAt).toLocaleString()]) {
        const cell = document.createElement('td');
        cell.textContent = value;
        row.append(cell);
      }
      const actions = document.createElement('td');
      const edit = document.createElement('a');
      edit.href = `/?order=${encodeURIComponent(order._id)}&edit=1`;
      edit.textContent = 'Edit';
      edit.setAttribute('aria-label', `Edit order for ${order.customerName}`);
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = 'Delete';
      remove.setAttribute('aria-label', `Delete order for ${order.customerName}`);
      remove.addEventListener('click', () => deleteOrder(order));
      actions.append(edit, document.createTextNode(' '), remove);
      row.append(actions);
      $('#rows').append(row);
    }
    hasNext = data.hasNext;
    $('#page').textContent = `Page ${page}`;
    $('#status').textContent = message + (data.orders.length ? `${data.orders.length} orders on this page.` : 'No orders yet.');
  } catch (error) { hasNext = false; $('#status').textContent = message + (error.message || 'Unable to load orders.'); }
  finally { setBusy(false); }
}
$('#refresh').addEventListener('click', () => { page = 1; load(); });
$('#previous').addEventListener('click', () => { if (!busy && page > 1) { page--; load(); } });
$('#next').addEventListener('click', () => { if (!busy && hasNext) { page++; load(); } });
load();
