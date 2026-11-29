import pg from 'pg';
const { Client } = pg;

process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

const oldUrl = 'postgresql://postgres.iymizarcnswhsycmfnlk:Evaluna%402026@aws-1-ap-northeast-1.pooler.supabase.com:6543/postgres';
const newUrl = 'postgresql://neondb_owner:npg_3JkMlH1wQcdt@ep-fragrant-waterfall-biadzrj2.c-5.ap-southeast-1.aws.neon.tech/neondb';

async function fixUserRoles() {
  const oldClient = new Client({ connectionString: oldUrl, ssl: { rejectUnauthorized: false } });
  const newClient = new Client({ connectionString: newUrl, ssl: { rejectUnauthorized: false } });

  await oldClient.connect();
  await newClient.connect();

  console.log('--- Migrating ALL user_roles ---');
  const { rows: oldUR } = await oldClient.query('SELECT * FROM user_roles');
  console.log(`Found ${oldUR.length} user_roles in Supabase.`);

  // Also check if any users in Supabase have roles in user table or user_roles
  for (const ur of oldUR) {
    try {
      await newClient.query(
        `INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
        [ur.user_id, ur.role_id]
      );
    } catch (e: any) {
      console.warn(`Error inserting user_role (${ur.user_id}, ${ur.role_id}):`, e.message);
    }
  }

  // Check user EfC1GwTI1FivzUcw8Yr3qwjeNlW4Rpk5 specifically
  const salesUser = await newClient.query(
    'SELECT u.id, u.email, u.name, ur.role_id, r.name as role_name FROM "user" u LEFT JOIN user_roles ur ON u.id = ur.user_id LEFT JOIN roles r ON ur.role_id = r.id WHERE u.id = $1',
    ['EfC1GwTI1FivzUcw8Yr3qwjeNlW4Rpk5']
  );
  console.log('Salesperson User check:', salesUser.rows);

  if (salesUser.rows.length === 0 || !salesUser.rows[0].role_id) {
    console.log('User has no role in user_roles! Checking Supabase for this user...');
    const oldU = await oldClient.query('SELECT * FROM "user" WHERE id = $1', ['EfC1GwTI1FivzUcw8Yr3qwjeNlW4Rpk5']);
    console.log('Supabase user row:', oldU.rows[0]);
    const oldURforU = await oldClient.query('SELECT * FROM user_roles WHERE user_id = $1', ['EfC1GwTI1FivzUcw8Yr3qwjeNlW4Rpk5']);
    console.log('Supabase user_roles row:', oldURforU.rows);
  }

  await oldClient.end();
  await newClient.end();
  console.log('--- USER ROLES COMPLETED ---');
}

fixUserRoles().catch(console.error);
