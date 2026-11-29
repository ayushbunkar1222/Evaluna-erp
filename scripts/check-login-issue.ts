import pg from 'pg';
const { Client } = pg;

process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

const newUrl = 'postgresql://neondb_owner:npg_3JkMlH1wQcdt@ep-fragrant-waterfall-biadzrj2.c-5.ap-southeast-1.aws.neon.tech/neondb';

async function checkUsersAndAuth() {
  const client = new Client({ connectionString: newUrl, ssl: { rejectUnauthorized: false } });
  await client.connect();

  console.log("=== CHECKING USERS & AUTH ACCOUNTS IN NEON ===");
  const users = await client.query(`
    SELECT u.id, u.email, u.name, u.status, u.locked_until, u.failed_login_count,
           a.id as account_id, a.password is not null as has_password, a.provider_id
    FROM "user" u
    LEFT JOIN "account" a ON u.id = a.user_id
    ORDER BY u.created_at DESC
    LIMIT 20;
  `);

  console.log(JSON.stringify(users.rows, null, 2));

  // Check if any user is LOCKED or failed_login_count > 0
  const locked = await client.query(`
    SELECT id, email, status, locked_until, failed_login_count 
    FROM "user" 
    WHERE status != 'ACTIVE' OR locked_until IS NOT NULL OR failed_login_count > 0;
  `);
  console.log("Locked or failed login users:", locked.rows);

  await client.end();
}

checkUsersAndAuth().catch(console.error);
