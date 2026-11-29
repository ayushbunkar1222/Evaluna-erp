import pg from 'pg';
const { Client } = pg;

process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

const newUrl = 'postgresql://neondb_owner:npg_3JkMlH1wQcdt@ep-fragrant-waterfall-biadzrj2.c-5.ap-southeast-1.aws.neon.tech/neondb';

async function checkQuery() {
  const client = new Client({ connectionString: newUrl, ssl: { rejectUnauthorized: false } });
  await client.connect();

  console.log("Searching user with substring EfC1GwTI1FivzUcw8Yr3qwjeNlW4Rpk5:");
  const users = await client.query('SELECT id, email, name, status, branch_id FROM "user" WHERE id = $1;', ['EfC1GwTI1FivzUcw8Yr3qwjeNlW4Rpk5']);
  console.log("User:", users.rows);

  const ur = await client.query('SELECT * FROM user_roles WHERE user_id = $1;', ['EfC1GwTI1FivzUcw8Yr3qwjeNlW4Rpk5']);
  console.log("User roles:", ur.rows);

  const roles = await client.query('SELECT * FROM roles;');
  console.log("Roles in Neon:", roles.rows.map(r => ({ id: r.id, name: r.name })));

  await client.end();
}

checkQuery().catch(console.error);
