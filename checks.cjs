// Cumulative learner checks. Run npm run check -- 0 through -- 11.
// These tests use mock requests and an in-memory collection. They do not read .env.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { Readable } = require('node:stream');
const { once } = require('node:events');
const { ObjectId } = require('mongodb');
const source = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
const target = Number(process.argv[2] ?? 11);
const valid = { customerName: ' Alex ', telephone: '912345678', item: 'soup', quantity: 2, notes: ' No onions ' };
function request(value, contentType = 'application/json', raw = false) {
  const text = raw ? value : JSON.stringify(value);
  // Deliberately split the body to check that readJson handles more than one chunk.
  const req = Readable.from([Buffer.from(text.slice(0, 3)), Buffer.from(text.slice(3))]);
  req.headers = { 'content-type': contentType };
  return req;
}
function response() {
  return {
    headers: {}, status: null, body: null,
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    writeHead(status, headers) { this.status = status; for (const [k,v] of Object.entries(headers)) this.setHeader(k,v); },
    end(body) { this.body = body; },
  };
}
function collection() {
  const documents = [];
  return {
    documents,
    async insertOne(doc) { const _id = new ObjectId(); documents.push({ ...doc, _id }); return { insertedId: _id }; },
    async findOne({ _id }) { return documents.find(doc => doc._id.equals(_id)) || null; },
    async updateOne({ _id }, { $set }) {
      const doc = await this.findOne({ _id });
      if (!doc) return { matchedCount: 0, modifiedCount: 0 };
      Object.assign(doc, $set);
      // Deliberately report zero modified: existence must use matchedCount.
      return { matchedCount: 1, modifiedCount: 0 };
    },
    async deleteOne({ _id }) {
      const index = documents.findIndex(doc => doc._id.equals(_id));
      if (index < 0) return { deletedCount: 0 };
      documents.splice(index, 1); return { deletedCount: 1 };
    },
    find() {
      let offset = 0, count = 26;
      return {
        sort(){ return this; }, skip(n){ offset = n; return this; }, limit(n){ count = n; return this; },
        maxTimeMS(){ return this; },
        async toArray(){ return [...documents].sort((a,b) => b._id.toString().localeCompare(a._id.toString())).slice(offset, offset+count); },
      };
    },
  };
}
async function main() {
  assert.ok(Number.isInteger(target) && target >= 0 && target <= 11, 'Use npm run check -- N, where N is 0 through 11.');
  new vm.Script(source); // Syntax check works even when every TODO is still commented.
  console.log('PASS 00: server.js has valid JavaScript syntax.');
  const app = require('./server');
  function needs(number, names) {
    for (const name of names) assert.equal(typeof app[name], 'function', `TODO ${String(number).padStart(2,'0')} is not enabled: missing ${name}. Uncomment its complete region, including the export.`);
  }
  if (target >= 1) {
    needs(1, ['json']); const res = response(); app.json(res, 201, { saved: true });
    assert.equal(res.status, 201); assert.match(res.headers['content-type'], /application\/json/);
    assert.deepEqual(JSON.parse(res.body), { saved: true });
    assert.deepEqual(app.assets['/app.js'], ['app.js', 'text/javascript']);
    assert.equal(app.assets['/.env'], undefined);
    console.log('PASS 01: path lookup and JSON response.');
  }
  if (target >= 2) {
    needs(2, ['validateOrder', 'publicOrder']);
    assert.deepEqual(app.validateOrder(valid), { ...valid, customerName: 'Alex', notes: 'No onions' });
    assert.deepEqual(app.validateOrder({ quantity: 3 }, true), { quantity: 3 });
    assert.deepEqual(app.validateOrder({ notes: '' }, true), { notes: '' });
    for (const value of [{ ...valid, quantity: '2' }, { ...valid, telephone: 'abc' }, { ...valid, _id: 'bad' }, {}]) assert.throws(() => app.validateOrder(value), { status: 400 });
    assert.throws(() => app.validateOrder({}, true), { status: 400 });
    assert.deepEqual(app.publicOrder({ item: 'soup', editKeyHash: 'old' }), { item: 'soup' });
    console.log('PASS 02: validation, partial changes, and public fields.');
  }
  if (target >= 3) {
    needs(3, ['readJson']); assert.deepEqual(await app.readJson(request(valid)), valid);
    await assert.rejects(app.readJson(request({}, 'text/plain')), { status: 415 });
    await assert.rejects(app.readJson(request('{', 'application/json', true)), { status: 400 });
    await assert.rejects(app.readJson(request({ notes: 'x'.repeat(9000) })), { status: 413 });
    console.log('PASS 03: multi-chunk JSON, wrong type, invalid JSON, and body limit.');
  }
  if (target >= 4) {
    needs(4, ['serveAsset']);
    for (const route of ['/', '/kitchen', '/app.js', '/kitchen.js', '/style.css']) {
      const res = response(); assert.equal(await app.serveAsset({ method:'GET' }, res, new URL(route,'http://localhost')), true);
      assert.equal(res.status, 200); assert.ok(res.body.length > 0);
    }
    assert.equal(await app.serveAsset({ method:'GET' }, response(), new URL('/.env','http://localhost')), false);
    console.log('PASS 04: all public assets served; private paths excluded.');
  }
  if (target >= 5) {
    needs(5, ['createOrder']); const db = collection(); const order = await app.createOrder(request(valid), db);
    assert.equal(db.documents.length, 1); assert.ok(order._id instanceof ObjectId);
    assert.equal(order.customerName, 'Alex'); assert.ok(order.createdAt instanceof Date);
    await assert.rejects(app.createOrder(request({ ...valid, quantity:0 }), db), { status:400 });
    assert.equal(db.documents.length, 1);
    console.log('PASS 05: creation, generated fields, and no insert on invalid input.');
  }
  if (target >= 6) {
    needs(6, ['listOrders']); const db = collection();
    for (let n=0;n<26;n++) await db.insertOne({ ...valid, editKeyHash:'legacy' });
    const first = await app.listOrders(new URL('http://localhost/api/orders'), db);
    const second = await app.listOrders(new URL('http://localhost/api/orders?page=2'), db);
    assert.equal(first.orders.length,25); assert.equal(first.hasNext,true);
    assert.equal(second.orders.length,1); assert.equal(second.hasNext,false);
    assert.ok(!('editKeyHash' in first.orders[0]));
    await assert.rejects(app.listOrders(new URL('http://localhost/api/orders?page=-1'), db), { status:400 });
    console.log('PASS 06: pagination, hasNext, and invalid page handling.');
  }
  if (target >= 7) {
    needs(7, ['findOrder']); const db=collection(); const order=await app.createOrder(request(valid), db);
    assert.equal((await app.findOrder(order._id.toString(), db)).quantity,2);
    await assert.rejects(app.findOrder('invalid',db), { status:400 });
    await assert.rejects(app.findOrder(new ObjectId().toString(),db), { status:404 });
    console.log('PASS 07: ID conversion, malformed ID, and missing order.');
  }
  if (target >= 8) {
    needs(8, ['updateOrder']); const db=collection(); const order=await app.createOrder(request(valid),db);
    const updated=await app.updateOrder(request({ quantity:3 }), order,db);
    assert.equal(updated.quantity,3); assert.ok(updated._id.equals(order._id));
    assert.equal(updated.createdAt.getTime(),order.createdAt.getTime());
    assert.equal(updated.telephone,order.telephone); assert.equal(db.documents.length,1);
    assert.equal((await app.updateOrder(request({ quantity:3 }),order,db)).quantity,3);
    await assert.rejects(app.updateOrder(request({ createdAt:'fake' }),order,db), { status:400 });
    console.log('PASS 08: partial update, stable ID/time, and unchanged-value update.');
  }
  if (target >= 9) {
    needs(9, ['deleteOrder']); const db=collection(); const order=await app.createOrder(request(valid),db);
    assert.equal((await app.deleteOrder(order,db)).message,'Order deleted.');
    assert.equal(db.documents.length,0);
    await assert.rejects(app.deleteOrder(order,db), { status:404 });
    console.log('PASS 09: delete once, then report missing.');
  }
  if (target >= 10) {
    needs(10, ['createServer']); const db=collection(); const server=app.createServer(db);
    server.listen(0,'127.0.0.1'); await once(server,'listening');
    const base=`http://127.0.0.1:${server.address().port}`;
    const send=(route,method='GET',body)=>fetch(base+route,{method,headers:{'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});
    try {
      assert.equal((await send('/')).status,200); assert.equal((await send('/kitchen')).status,200);
      assert.equal((await send('/.env')).status,404);
      const created=await send('/api/orders','POST',valid); assert.equal(created.status,201);
      const { order }=await created.json(); const route='/api/orders/'+order._id;
      assert.equal((await send(route)).status,200);
      assert.equal((await (await send(route,'PATCH',{quantity:3})).json()).order.quantity,3);
      assert.equal((await (await send('/api/orders')).json()).orders.length,1);
      assert.equal((await send('/api/orders','PUT')).status,405);
      assert.equal((await send(route,'DELETE')).status,200); assert.equal((await send(route)).status,404);
      db.insertOne=async()=>{throw new Error('private database details');};
      const failed=await send('/api/orders','POST',valid); assert.equal(failed.status,503);
      assert.ok(!(await failed.text()).includes('private database details'));
      console.log('PASS 10: real HTTP create/read/update/delete and safe error responses.');
    } finally { await new Promise(resolve=>server.close(resolve)); }
  }
  if (target >= 11) {
    needs(11, ['main']);
    // Execute startup against mock Node/MongoDB services so this check never
    // uses .env, Atlas, port 3000, or existing classroom documents.
    for (const configured of [false,true]) {
      const events=[];
      const fakeProcess={env:configured?{MONGODB_URI:'test-uri',MONGODB_DATABASE:'classroom',PORT:'3000'}:{},on:()=>{}};
      class FakeClient {
        constructor(uri){ assert.equal(uri,'test-uri'); }
        async connect(){events.push('connected');}
        db(name){assert.equal(name,'classroom');return {collection(name){assert.equal(name,'orders');return {};}};}
        async close(){events.push('closed');}
      }
      const fakeServer={on(){},listen(port,host,ready){assert.equal(port,3000);assert.equal(host,'0.0.0.0');events.push('listening');ready();},address(){return {port:3000};},close(done){done();}};
      const sandbox={module:{exports:{}},__dirname,process:fakeProcess,Buffer,URL,console:{log(){},error(){}}};
      sandbox.require=name=>name==='mongodb'?{MongoClient:FakeClient,ObjectId}:name==='node:http'?{createServer(){return fakeServer;}}:require(name);
      // require.main differs from sandbox.module, so importing does not auto-start.
      vm.runInNewContext(source,sandbox);
      await sandbox.module.exports.main();
      assert.deepEqual(events,configured?['connected','listening']:[]);
      assert.equal(fakeProcess.exitCode,configured?undefined:1);
    }
    console.log('PASS 11: configuration guard and connect-before-listen startup.');
  }
  console.log(`Checkpoint ${target} passed. ${target===11?'Next: configure .env and run the live browser checklist.':'Continue with TODO '+String(target+1).padStart(2,'0')+'.'}`);
}
main().catch(error=>{console.error('CHECK FAILED:',error.message);process.exitCode=1;});
