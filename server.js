// Campus Café server challenge. Only server.js needs editing.
// Public HTML/CSS/JavaScript is complete. Do not edit checks to make them pass.
// Work through TODO 01 to TODO 11 in order. Each BEGIN/END region is one step.
// In the student file, remove ONE leading "// " from each line INSIDE that region.
// Keep BEGIN/END markers and the instruction comments unchanged.
// Select the region's contents and use your editor's Toggle Line Comment command.
// Explanation comments start with "// //" in the student file, so they remain
// comments after you remove one prefix. Do not uncomment the entire file at once.
// Run npm run check -- N after TODO N. Checks are cumulative and require no Atlas.
// The HTTP server is assembled at TODO 10. Real startup is added at TODO 11.

// TODO 01: imports, the static-file map, and a consistent JSON response.
// Predict: assets['/app.js'] returns a pair; assets['/api/orders'] is undefined.
// Check: npm run check -- 1
// BEGIN TODO 01
const http = require('node:http');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { MongoClient, ObjectId } = require('mongodb');
//
// // Keys are URL paths, not JavaScript variable names. We use assets[url.pathname]
// // to look up the key whose string equals the incoming pathname.
const assets = {
  '/': ['index.html', 'text/html'],
  '/kitchen': ['kitchen.html', 'text/html'],
  '/app.js': ['app.js', 'text/javascript'],
  '/kitchen.js': ['kitchen.js', 'text/javascript'],
  '/style.css': ['style.css', 'text/css'],
};
function json(res, code, body) {
  // The status and Content-Type tell the browser how to interpret this response.
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}
function fail(status, message) {
  // Route code can throw; the HTTP handler will turn the error into JSON.
  throw Object.assign(new Error(message), { status });
}
module.exports = { assets, json };
// END TODO 01

// TODO 02: server-side validation for a complete order and for a partial update.
// Predict: { quantity: 3 } is valid in partial mode, but not as a new order.
// Check: npm run check -- 2
// BEGIN TODO 02
function validateOrder(value, partial = false) {
  const invalid = message => fail(400, message);
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid('Send an order object.');
  const allowed = ['customerName', 'telephone', 'item', 'quantity', 'notes'];
  // Reject unknown fields rather than letting clients set IDs or timestamps.
  if (Object.keys(value).some(key => !allowed.includes(key))) invalid('Unexpected order field.');
  if (partial && !Object.keys(value).length) invalid('Send at least one field to update.');
  const order = {};
  for (const key of ['customerName', 'telephone', 'item']) {
    // In a PATCH, absence means "keep the current value". Empty text is different.
    if (partial && !Object.hasOwn(value, key)) continue;
    if (typeof value[key] !== 'string' || !value[key].trim()) invalid(`${key} is required.`);
    order[key] = value[key].trim();
  }
  if (order.customerName?.length > 120) invalid('Name is too long.');
  if (order.telephone !== undefined) {
    if (order.telephone.length > 40 || !/^\+?[0-9 ()-]+$/.test(order.telephone)) invalid('Enter a valid telephone number.');
    const digits = order.telephone.replace(/\D/g, '');
    if (digits.length < 7 || digits.length > 15) invalid('Telephone must contain 7 to 15 digits.');
  }
  if (order.item !== undefined && !['sandwich', 'salad', 'soup'].includes(order.item)) invalid('Choose a sandwich, salad, or soup.');
  if (!partial || Object.hasOwn(value, 'quantity')) {
    if (!Number.isInteger(value.quantity) || value.quantity < 1 || value.quantity > 10) invalid('Quantity must be an integer from 1 to 10.');
    order.quantity = value.quantity;
  }
  if (!partial || Object.hasOwn(value, 'notes')) {
    if (value.notes !== undefined && typeof value.notes !== 'string') invalid('Notes must be text.');
    order.notes = (value.notes || '').trim();
    if (order.notes.length > 300) invalid('Notes must be at most 300 characters.');
  }
  return order;
}
function publicOrder(document) {
  const order = {};
  const keys = ['_id', 'customerName', 'telephone', 'item', 'quantity',
                'notes', 'createdAt', 'updatedAt'];
  for (const key of keys) {
    if (Object.hasOwn(document, key)) order[key] = document[key];
  }
  return order;
}
module.exports.validateOrder = validateOrder;
module.exports.publicOrder = publicOrder;
// END TODO 02

// TODO 03: asynchronously read and parse the request body.
// Predict: Content-Type text/plain gives 415 even when the text looks like JSON.
// Check: npm run check -- 3
// BEGIN TODO 03
async function readJson(req) {
  if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') {
    fail(415, 'Send application/json.');
  }
  const chunks = [];
  let size = 0;
  // The body is a stream. Await each chunk, then parse only when all bytes arrive.
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 8192) fail(413, 'Request is too large.');
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString()); }
  catch { fail(400, 'Invalid JSON.'); }
}
module.exports.readJson = readJson;
// END TODO 03

// TODO 04: return the complete public files when their mapped URLs are requested.
// Predict: / serves index.html, but /.env is not in the map and is not served.
// Check: npm run check -- 4
// BEGIN TODO 04
async function serveAsset(req, res, url) {
  if (req.method !== 'GET' || !assets[url.pathname]) return false;
  // If pathname is '/app.js', this is assets['/app.js'], an array of two values.
  const [file, type] = assets[url.pathname];
  const body = await readFile(path.join(__dirname, 'public', file));
  res.writeHead(200, { 'Content-Type': `${type}; charset=utf-8` });
  res.end(body);
  return true; // Tells the dispatcher that this request already has a response.
}
module.exports.serveAsset = serveAsset;
// END TODO 04

// TODO 05: implement the database action used by POST /api/orders.
// Predict: the server supplies _id, createdAt, and updatedAt; the client cannot.
// Check: npm run check -- 5
// BEGIN TODO 05
async function createOrder(req, orders) {
  const fields = validateOrder(await readJson(req));
  const now = new Date();
  const order = { ...fields, createdAt: now, updatedAt: now };
  const result = await orders.insertOne(order);
  // Return a JS object here. TODO 10 will serialize it into an HTTP 201 response.
  return publicOrder({ ...order, _id: result.insertedId });
}
module.exports.createOrder = createOrder;
// END TODO 05

// TODO 06: implement the database action used by GET /api/orders?page=1.
//Predict: 26 matching documents means return 25 and set hasNext to true.
//Check: npm run check -- 6
//BEGIN TODO 06
async function listOrders(url, orders) {
  const page = Number(url.searchParams.get('page') || 1);
  if (!Number.isSafeInteger(page) || page < 1 || page > 10000) fail(400, 'Invalid page.');
  // find builds a cursor. toArray executes the query and returns a promise.
  // The extra document tells us whether another page exists without counting all rows.
  const documents = await orders.find({})
    .sort({ _id: -1 }).skip((page - 1) * 25).limit(26).maxTimeMS(10000).toArray();
  return { orders: documents.slice(0, 25).map(publicOrder), hasNext: documents.length > 25, page };
}
module.exports.listOrders = listOrders;
// END TODO 06

// TODO 07: load one record for GET, PATCH, or DELETE /api/orders/:id.
// Predict: malformed ID -> 400; valid but nonexistent ID -> 404.
// Check: npm run check -- 7
// BEGIN TODO 07
async function findOrder(id, orders) {
  if (!/^[a-fA-F0-9]{24}$/.test(id)) fail(400, 'Invalid order ID.');
  // The URL contains text, but MongoDB stores an ObjectId. Convert before querying.
  const order = await orders.findOne({ _id: new ObjectId(id) });
  if (!order) fail(404, 'Order not found.');
  return order;
}
module.exports.findOrder = findOrder;
// END TODO 07

// TODO 08: apply only allowed changes for PATCH /api/orders/:id.
// Predict: changing quantity preserves _id, createdAt, and omitted fields.
// Check: npm run check -- 8
// BEGIN TODO 08
async function updateOrder(req, order, orders) {
  const changes = validateOrder(await readJson(req), true);
  const _id = order._id;
  const result = await orders.updateOne({ _id }, { $set: { ...changes, updatedAt: new Date() } });
  // matchedCount tells us whether the record existed. modifiedCount can be zero
  // for an unchanged update, so it must not be used as the missing-record test.
  if (!result.matchedCount) fail(404, 'Order not found.');
  const updated = await orders.findOne({ _id });
  if (!updated) fail(404, 'Order not found.');
  return publicOrder(updated);
}
module.exports.updateOrder = updateOrder;
// END TODO 08

// TODO 09: delete exactly one selected record.
// Predict: the browser's confirmation happens before this server request arrives.
// Check: npm run check -- 9
// BEGIN TODO 09
async function deleteOrder(order, orders) {
  const result = await orders.deleteOne({ _id: order._id });
  if (!result.deletedCount) fail(404, 'Order not found.');
  // Return JSON-compatible data, not HTML. The browser will refresh its list.
  return { message: 'Order deleted.' };
}
module.exports.deleteOrder = deleteOrder;
// END TODO 09

// TODO 10: connect methods and paths to the helpers, then send HTTP responses.
// Read this dispatcher with the slide contract beside it. Each return ends one request.
// Check: npm run check -- 10  (includes real HTTP requests using a fake database)
// BEGIN TODO 10
function createServer(orders) {
  return http.createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    try {
      const url = new URL(req.url, 'http://localhost');
      if (await serveAsset(req, res, url)) return;
      // Match a single-order path, capturing the ID in orderRoute[1].
      const orderRoute = url.pathname.match(/^\/api\/orders\/([^/]+)$/);
      if (orderRoute) {
        if (!/^[a-fA-F0-9]{24}$/.test(orderRoute[1])) fail(400, 'Invalid order ID.');
        if (!['GET', 'PATCH', 'DELETE'].includes(req.method)) {
          res.setHeader('Allow', 'GET, PATCH, DELETE');
          return json(res, 405, { error: 'Method not allowed.' });
        }
        const order = await findOrder(orderRoute[1], orders);
        if (req.method === 'GET') return json(res, 200, { order: publicOrder(order) });
        if (req.method === 'PATCH') return json(res, 200, { order: await updateOrder(req, order, orders) });
        return json(res, 200, await deleteOrder(order, orders)); // Remaining method is DELETE.
      }
      if (url.pathname !== '/api/orders') return json(res, 404, { error: 'Not found.' });
      if (req.method === 'POST') return json(res, 201, { order: await createOrder(req, orders) });
      if (req.method === 'GET') return json(res, 200, await listOrders(url, orders));
      res.setHeader('Allow', 'GET, POST');
      return json(res, 405, { error: 'Method not allowed.' });
    } catch (error) {
      // Validation/body errors carry a status; unexpected failures get a generic 503.
      return json(res, error.status || 503, {
        error: error.status ? error.message : 'Database unavailable. Check your connection and database permissions, then retry.',
      });
    }
  });
}
module.exports.createServer = createServer;
// END TODO 10

// TODO 11: connect the real database and start the HTTP server.
// Check: npm run check -- 11, then npm test. These checks do not connect to Atlas.
// Live check: configure .env, run npm start, and use / and /kitchen in the browser.
// BEGIN TODO 11
async function main() {
  if (!process.env.MONGODB_URI || !process.env.MONGODB_DATABASE) {
    console.error('Set MONGODB_URI and MONGODB_DATABASE in the environment or local .env file.');
    process.exitCode = 1;
    return;
  }
  const client = new MongoClient(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 8000 });
  try {
    // One long-lived client, not one new connection per HTTP request.
    await client.connect();
    const orders = client.db(process.env.MONGODB_DATABASE).collection('orders');
    const server = createServer(orders);
    server.on('error', async error => {
      console.error(error.code === 'EADDRINUSE' ? 'Port is in use. Stop the previous app or set PORT in .env.' : 'Unable to start the local server.');
      await client.close();
      process.exitCode = 1;
    });
    // Render supplies PORT and requires listening on all network interfaces.
    const port = Number(process.env.PORT || 3000);
    server.listen(port, '0.0.0.0', () => {
      console.log(`Server listening on port ${port}`);
    });
    const shutdown = () => server.close(async () => { await client.close(); });
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  } catch (error) {
    console.error('MongoDB startup failed:', error.message);
    await client.close();
    process.exitCode = 1;
  }
}
module.exports.main = main;
// Tests import this module. Only direct execution should start the real app.
if (require.main === module) main();
// END TODO 11
//