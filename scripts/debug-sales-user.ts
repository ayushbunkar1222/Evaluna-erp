import pg from 'pg';
const { Client } = pg;

process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

const newUrl = 'postgresql://neondb_owner:npg_3JkMlH1wQcdt@ep-fragrant-waterfall-biadzrj2.c-5.ap-southeast-1.aws.neon.tech/neondb';

async function checkQuery() {
  const client = new Client({ connectionString: newUrl, ssl: { rejectUnauthorized: false } });
  await client.connect();

  console.log("Searching user with substring EfC1GwTI1FivzUcw8Yr3qwjeNlW4Rpk5:");
  const users = await client.query('SELECT id, email, name, role FROM "user" WHERE id LIKE \'%EfC1GwTI1%\' OR email LIKE \'%sale%\';');
  console.log("Matching users:", users.rows);

  const allRoles = await client.query('SELECT * FROM roles;');
  console.log("All roles in Neon:", allRoles.rows);

  await client.end();
}

checkQuery().catch(console.error);
