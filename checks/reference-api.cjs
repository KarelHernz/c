const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { ObjectId } = require('mongodb');
const { createServer, validateOrder } = require('../server');
const valid = { customerName: ' Ada Example ', telephone: '+351 912 345 678', item: 'sandwich', quantity: 2, notes: ' No onions ' };

test('editing a salad populates the item field despite the collection item method', () => {
  const { readFileSync } = require('node:fs');
  const { runInNewContext } = require('node:vm');
  const fields = Object.fromEntries(['customerName', 'telephone', 'item', 'quantity', 'notes']
    .map(name => [name, { value: '', focus() {} }]));
  fields.item.value = 'sandwich';
  const elements = { ...fields, item() {}, namedItem(name) { return fields[name]; } };
  const nodes = new Map();
  const document = {
    querySelector(selector) {
      if (!nodes.has(selector)) nodes.set(selector, { elements, addEventListener() {} });
      return nodes.get(selector);
    },
  };
  const salad = { ...valid, item: 'salad' };
  const source = readFileSync(require.resolve('../public/app.js'), 'utf8');
  runInNewContext(source + '\norder = selectedOrder; editOrder();', {
    document, sessionStorage: { getItem() { return null; } },
    location: { search: '' }, URLSearchParams, selectedOrder: salad,
  });
  for (const name of Object.keys(fields)) assert.equal(fields[name].value, salad[name]);
  assert.equal(nodes.get('#form-title').textContent, 'Edit your order');
});

test('order validation and partial-update validation', () => {
  assert.deepEqual(validateOrder(valid), { ...valid, customerName: 'Ada Example', notes: 'No onions' });
  assert.deepEqual(validateOrder({ quantity: 3 }, true), { quantity: 3 });
  assert.deepEqual(validateOrder({ notes: '' }, true), { notes: '' });
  for (const value of [null, [], {}, { ...valid, telephone: '123' }, { ...valid, telephone: 'abc1234567' }, { ...valid, item: 'pizza' }, { ...valid, quantity: '2' }, { ...valid, quantity: 0 }, { ...valid, quantity: 11 }, { ...valid, quantity: 1.5 }, { ...valid, createdAt: 'fake' }, { ...valid, customerName: ' ' }, { ...valid, notes: {} }, { ...valid, notes: 'x'.repeat(301) }]) {
    assert.throws(() => validateOrder(value), { status: 400 });
  }
  for (const value of [{}, { updatedAt: 'fake' }, { editKeyHash: 'fake' }, { telephone: '' }]) assert.throws(() => validateOrder(value, true), { status: 400 });
});

test('HTTP token-free create/read/update/delete, pagination, assets, and errors', async t => {
  const saved = [];
  const collection = {
    async insertOne(doc) { const _id = new ObjectId(); saved.push({ ...doc, _id }); return { insertedId: _id }; },
    async findOne({ _id }) { return saved.find(doc => doc._id.equals(_id)) || null; },
    async updateOne({ _id }, { $set }) {
      const doc = await this.findOne({ _id });
      if (!doc) return { matchedCount: 0 };
      Object.assign(doc, $set);
      return { matchedCount: 1, modifiedCount: 0 };
    },
    async deleteOne({ _id }) {
      const index = saved.findIndex(doc => doc._id.equals(_id));
      if (index < 0) return { deletedCount: 0 };
      saved.splice(index, 1);
      return { deletedCount: 1 };
    },
    find() {
      let offset = 0, limit = 26;
      return { sort() { return this; }, skip(n) { offset = n; return this; }, limit(n) { limit = n; return this; }, maxTimeMS() { return this; }, async toArray() { return saved.slice(offset, offset + limit); } };
    },
  };
  const server = createServer(collection);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const send = (path, method = 'GET', body) => fetch(base + path, { method, headers: { 'Content-Type': 'application/json' }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  for (const route of ['/', '/kitchen', '/app.js', '/kitchen.js', '/style.css']) assert.equal((await send(route)).status, 200);
  for (const route of ['/.env', '/api/registrations', '/api/collections']) assert.equal((await send(route)).status, 404);
  assert.equal((await send('/api/orders')).status, 200);
  assert.equal((await send('/api/orders', 'POST', { ...valid, telephone: 'bad' })).status, 400);
  assert.equal(saved.length, 0);
  const created = await send('/api/orders', 'POST', valid);
  assert.equal(created.status, 201);
  const createdBody = await created.json();
  const { order } = createdBody;
  assert.equal(order.telephone, valid.telephone);
  assert.ok(!('editKey' in createdBody));
  assert.ok(!('editKeyHash' in order));
  assert.ok(!('editKeyHash' in saved[0]));
  const route = `/api/orders/${order._id}`;
  assert.equal((await send(route)).status, 200);
  const changed = await send(route, 'PATCH', { quantity: 3, telephone: '+351 923 456 789' });
  assert.equal(changed.status, 200);
  const updated = (await changed.json()).order;
  assert.equal(updated._id, order._id);
  assert.equal(updated.createdAt, order.createdAt);
  assert.ok(updated.updatedAt >= order.updatedAt);
  assert.equal(updated.item, order.item);
  assert.equal(updated.notes, order.notes);
  assert.equal(updated.quantity, 3);
  assert.equal(updated.telephone, '+351 923 456 789');
  assert.equal(saved.length, 1);
  assert.deepEqual((await (await send(route, 'GET', undefined)).json()).order, updated);
  assert.equal((await send(route, 'PATCH', { quantity: 3 })).status, 200);
  for (const body of [{}, { _id: order._id }, { quantity: 0 }, { telephone: 'bad' }]) assert.equal((await send(route, 'PATCH', body)).status, 400);
  assert.equal((await send('/api/orders/bad', 'GET', undefined)).status, 400);
  assert.equal((await send(`/api/orders/${new ObjectId()}`, 'GET', undefined)).status, 404);
  assert.equal((await send(route, 'PUT')).status, 405);
  assert.equal((await send('/api/orders', 'PUT')).status, 405);
  // Repeated customers may place multiple orders with the same telephone.
  assert.equal((await send('/api/orders', 'POST', valid)).status, 201);
  for (let i = 0; i < 24; i++) await collection.insertOne({ ...saved[0] });
  const list = await (await send('/api/orders', 'GET', undefined)).json();
  assert.equal(list.orders.length, 25);
  assert.equal(list.hasNext, true);
  assert.ok(list.orders.every(doc => !('editKeyHash' in doc)));
  assert.equal((await (await send('/api/orders?page=2', 'GET', undefined)).json()).orders.length, 1);
  assert.equal((await send('/api/orders?page=-1', 'GET', undefined)).status, 400);
  assert.equal((await fetch(base + '/api/orders', { method: 'POST', body: '{}' })).status, 415);
  assert.equal((await fetch(base + '/api/orders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{' })).status, 400);
  assert.equal((await send('/api/orders', 'POST', { ...valid, notes: 'x'.repeat(9000) })).status, 413);
  // Legacy orders remain readable without exposing old key hashes.
  saved[0].editKeyHash = 'legacy-hash';
  assert.ok(!('editKeyHash' in (await (await send(route)).json()).order));
  const beforeDelete = saved.length;
  assert.equal((await send(route, 'DELETE')).status, 200);
  assert.equal(saved.length, beforeDelete - 1);
  assert.equal((await send(route)).status, 404);
  assert.equal((await send(route, 'PATCH', { quantity: 2 })).status, 404);
  assert.equal((await send(route, 'DELETE')).status, 404);
  assert.equal((await send('/api/orders/invalid', 'DELETE')).status, 400);
  collection.deleteOne = async () => { throw new Error('private connection details'); };
  const deleteFailure = await send(`/api/orders/${saved[0]._id}`, 'DELETE');
  assert.equal(deleteFailure.status, 503);
  assert.ok(!(await deleteFailure.text()).includes('private connection details'));
  collection.insertOne = async () => { throw new Error('private connection details'); };
  const failure = await send('/api/orders', 'POST', valid);
  assert.equal(failure.status, 503);
  assert.ok(!(await failure.text()).includes('private connection details'));
});
