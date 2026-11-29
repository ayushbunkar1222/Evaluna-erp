import { Client } from 'pg';

const oldUrl = 'postgresql://postgres.iymizarcnswhsycmfnlk:Evaluna%402026@aws-1-ap-northeast-1.pooler.supabase.com:6543/postgres';
const newUrl = 'postgresql://neondb_owner:npg_3JkMlH1wQcdt@ep-fragrant-waterfall-biadzrj2.c-5.ap-southeast-1.aws.neon.tech/neondb';

process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

async function checkAndFix() {
  const oldClient = new Client({ connectionString: oldUrl, ssl: { rejectUnauthorized: false } });
  const newClient = new Client({ connectionString: newUrl, ssl: { rejectUnauthorized: false } });

  await oldClient.connect();
  await newClient.connect();

  console.log('--- Checking User Roles & Staff Links ---');

  // Check user_roles in old vs new
  const { rows: oldUR } = await oldClient.query('SELECT * FROM user_roles');
  const { rows: newUR } = await newClient.query('SELECT count(*) FROM user_roles');
  console.log(`Old user_roles count: ${oldUR.length}, New count: ${newUR[0].count}`);

  if (oldUR.length > 0) {
    for (const r of oldUR) {
      await newClient.query(
        'INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
        [r.user_id, r.role_id]
      );
    }
    console.log(`✓ user_roles synced: ${oldUR.length}`);
  }

  // Check manager user
  const { rows: mgrRows } = await newClient.query(
    'SELECT u.id, u.email, u.name, ur.role_id, r.name as role_name FROM "user" u LEFT JOIN user_roles ur ON u.id = ur.user_id LEFT JOIN roles r ON ur.role_id = r.id WHERE u.email = $1',
    ['manager@evaluna.com']
  );
  console.log('Manager profile in new DB:', mgrRows);

  await oldClient.end();
  await newClient.end();
}

checkAndFix().catch(console.error);
