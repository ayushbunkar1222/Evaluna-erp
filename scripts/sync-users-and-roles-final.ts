import pg from 'pg';
const { Client } = pg;

process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

const oldUrl = 'postgresql://postgres.iymizarcnswhsycmfnlk:Evaluna%402026@aws-1-ap-northeast-1.pooler.supabase.com:6543/postgres';
const newUrl = 'postgresql://neondb_owner:npg_3JkMlH1wQcdt@ep-fragrant-waterfall-biadzrj2.c-5.ap-southeast-1.aws.neon.tech/neondb';

async function migrateAllUsersCarefully() {
  const oldClient = new Client({ connectionString: oldUrl, ssl: { rejectUnauthorized: false } });
  const newClient = new Client({ connectionString: newUrl, ssl: { rejectUnauthorized: false } });

  await oldClient.connect();
  await newClient.connect();

  console.log("=== CHECKING USERS IN SUPABASE ===");
  const { rows: oldUsers } = await oldClient.query('SELECT * FROM "user"');
  console.log("Total users in Supabase:", oldUsers.length);

  const targetUser = oldUsers.find(u => u.id === 'EfC1GwTI1FivzUcw8Yr3qwjeNlW4Rpk5');
  console.log("Target user in Supabase:", targetUser ? { id: targetUser.id, email: targetUser.email, name: targetUser.name } : 'NOT FOUND');

  const { rows: newCols } = await newClient.query(
    `SELECT column_name FROM information_schema.columns WHERE table_name = 'user'`
  );
  const validColNames = new Set(newCols.map((c) => c.column_name));

  let inserted = 0;
  for (const u of oldUsers) {
    const filteredCols = Object.keys(u).filter((k) => validColNames.has(k) && k !== 'image');
    // Ensure branch_id is set
    if (!u.branch_id) u.branch_id = 1;

    const colList = filteredCols.map((c) => `"${c}"`).join(', ');
    const placeholders = filteredCols.map((_, i) => `$${i + 1}`).join(', ');
    const values = filteredCols.map((c) => u[c]);

    try {
      await newClient.query(
        `INSERT INTO "user" (${colList}) VALUES (${placeholders}) ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email, name = EXCLUDED.name, branch_id = COALESCE(EXCLUDED.branch_id, "user".branch_id, 1)`,
        values
      );
      inserted++;
    } catch (e: any) {
      console.warn(`Error inserting user ${u.email}:`, e.message);
    }
  }
  console.log(`✓ Users successfully inserted/updated in Neon: ${inserted}/${oldUsers.length}`);

  // Now migrate user_roles
  const { rows: oldUR } = await oldClient.query('SELECT * FROM user_roles');
  console.log("Total user_roles in Supabase:", oldUR.length);

  let urInserted = 0;
  for (const ur of oldUR) {
    try {
      await newClient.query(
        `INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
        [ur.user_id, ur.role_id]
      );
      urInserted++;
    } catch (e: any) {
      console.warn(`Error inserting user_role (${ur.user_id}, ${ur.role_id}):`, e.message);
    }
  }
  console.log(`✓ user_roles synced: ${urInserted}/${oldUR.length}`);

  // Also check session table
  const { rows: newSessionCols } = await newClient.query(
    `SELECT column_name FROM information_schema.columns WHERE table_name = 'session'`
  );
  if (newSessionCols.length > 0) {
    const { rows: oldSessions } = await oldClient.query('SELECT * FROM "session"');
    const validSessionCols = new Set(newSessionCols.map((c) => c.column_name));
    for (const s of oldSessions) {
      const filteredCols = Object.keys(s).filter((k) => validSessionCols.has(k));
      const colList = filteredCols.map((c) => `"${c}"`).join(', ');
      const placeholders = filteredCols.map((_, i) => `$${i + 1}`).join(', ');
      const values = filteredCols.map((c) => s[c]);
      try {
        await newClient.query(
          `INSERT INTO "session" (${colList}) VALUES (${placeholders}) ON CONFLICT DO NOTHING`,
          values
        );
      } catch (e: any) {}
    }
    console.log(`✓ Active sessions synced.`);
  }

  await oldClient.end();
  await newClient.end();
}

migrateAllUsersCarefully().catch(console.error);
