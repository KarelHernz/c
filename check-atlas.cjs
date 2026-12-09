const { MongoClient } = require('mongodb');
async function check() {
  const client = new MongoClient(process.env.MONGODB_URI);
  try {
    await client.connect();
    await client.db(process.env.MONGODB_DATABASE).command({ ping: 1 });
    console.log('Atlas connection OK');
  } finally { await client.close(); }
}
check().catch(() => { console.error('Connection failed'); process.exitCode = 1; });
