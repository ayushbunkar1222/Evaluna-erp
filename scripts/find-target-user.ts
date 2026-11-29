import pg from 'pg';
const { Client } = pg;

process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

const newUrl = 'postgresql://neondb_owner:npg_3JkMlH1wQcdt@ep-fragrant-waterfall-biadzrj2.c-5.ap-southeast-1.aws.neon.tech/neondb';

async function findOrFixUser() {
  const client = new Client({ connectionString: newUrl, ssl: { rejectUnauthorized: false } });
  await client.connect();

  console.log("Searching in Neon for all users:");
  const users = await client.query('SELECT id, email, name, branch_id FROM "user";');
  console.log(`Found ${users.rows.length} users in Neon:`);
  for (const u of users.rows) {
    console.log(`- ${u.id}: ${u.email} (${u.name})`);
  }

  // Check if session exists with EfC1GwTI1FivzUcw8Yr3qwjeNlW4Rpk5
  try {
    const sess = await client.query('SELECT * FROM "session" WHERE token = $1 OR user_id = $1 OR id = $1;', ['EfC1GwTI1FivzUcw8Yr3qwjeNlW4Rpk5']);
    console.log("Session lookup:", sess.rows);
  } catch (e: any) {
    console.log("Session lookup error:", e.message);
  }

  await client.end();
}

findOrFixUser().catch(console.error);
