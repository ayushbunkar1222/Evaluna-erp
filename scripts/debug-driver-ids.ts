import pg from 'pg';
const { Client } = pg;
const newUrl = 'postgresql://neondb_owner:npg_3JkMlH1wQcdt@ep-fragrant-waterfall-biadzrj2.c-5.ap-southeast-1.aws.neon.tech/neondb';

async function main() {
  const client = new Client({ connectionString: newUrl, ssl: { rejectUnauthorized: false } });
  await client.connect();

  const res = await client.query('SELECT id, name, email FROM staff;');
  console.log('Staff count:', res.rows.length, res.rows.slice(0, 10));

  const u = await client.query('SELECT id, name, email FROM "user" WHERE email LIKE \'%driver%\' OR email LIKE \'%naitik%\';');
  console.log('Driver users:', u.rows);

  const trips = await client.query('SELECT id, driver_id, status FROM delivery_trips ORDER BY id DESC LIMIT 5;');
  console.log('Recent trips:', trips.rows);

  await client.end();
}

main().catch(console.error);
