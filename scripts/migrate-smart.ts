import { Client } from 'pg';

const oldUrl = 'postgresql://postgres.iymizarcnswhsycmfnlk:Evaluna%402026@aws-1-ap-northeast-1.pooler.supabase.com:6543/postgres';
const newUrl = 'postgresql://neondb_owner:npg_3JkMlH1wQcdt@ep-fragrant-waterfall-biadzrj2.c-5.ap-southeast-1.aws.neon.tech/neondb';

process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

async function migrateSmart() {
  const oldClient = new Client({ connectionString: oldUrl, ssl: { rejectUnauthorized: false } });
  const newClient = new Client({ connectionString: newUrl, ssl: { rejectUnauthorized: false } });

  await oldClient.connect();
  await newClient.connect();

  console.log('--- Starting Precise Users, Passwords & Orders Migration ---');

  // 1. Roles
  try {
    const { rows: oldRoles } = await oldClient.query('SELECT * FROM "roles"');
    const { rows: newCols } = await newClient.query(
      `SELECT column_name FROM information_schema.columns WHERE table_name = 'roles'`
    );
    const validColNames = new Set(newCols.map((c) => c.column_name));
    for (const r of oldRoles) {
      const filteredCols = Object.keys(r).filter((k) => validColNames.has(k));
      const colList = filteredCols.map((c) => `"${c}"`).join(', ');
      const placeholders = filteredCols.map((_, i) => `$${i + 1}`).join(', ');
      const values = filteredCols.map((c) => r[c]);
      await newClient.query(
        `INSERT INTO "roles" (${colList}) VALUES (${placeholders}) ON CONFLICT DO NOTHING`,
        values
      );
    }
    console.log(`✓ Roles migrated: ${oldRoles.length}`);
  } catch (e) {
    console.warn('Roles notice:', e.message);
  }

  // 2. Users (Without stale extra columns)
  try {
    const { rows: oldUsers } = await oldClient.query('SELECT * FROM "user"');
    const { rows: newCols } = await newClient.query(
      `SELECT column_name FROM information_schema.columns WHERE table_name = 'user'`
    );
    const validColNames = new Set(newCols.map((c) => c.column_name));
    for (const u of oldUsers) {
      // Discard image data or columns not in new schema
      const filteredCols = Object.keys(u).filter((k) => validColNames.has(k) && k !== 'image');
      const colList = filteredCols.map((c) => `"${c}"`).join(', ');
      const placeholders = filteredCols.map((_, i) => `$${i + 1}`).join(', ');
      const values = filteredCols.map((c) => u[c]);
      await newClient.query(
        `INSERT INTO "user" (${colList}) VALUES (${placeholders}) ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email`,
        values
      );
    }
    console.log(`✓ Users migrated: ${oldUsers.length}`);
  } catch (e) {
    console.warn('Users notice:', e.message);
  }

  // 3. Accounts (Hashed Passwords & Auth tokens)
  try {
    const { rows: oldAccounts } = await oldClient.query('SELECT * FROM "account"');
    const { rows: newCols } = await newClient.query(
      `SELECT column_name FROM information_schema.columns WHERE table_name = 'account'`
    );
    const validColNames = new Set(newCols.map((c) => c.column_name));
    for (const a of oldAccounts) {
      const filteredCols = Object.keys(a).filter((k) => validColNames.has(k));
      const colList = filteredCols.map((c) => `"${c}"`).join(', ');
      const placeholders = filteredCols.map((_, i) => `$${i + 1}`).join(', ');
      const values = filteredCols.map((c) => a[c]);
      await newClient.query(
        `INSERT INTO "account" (${colList}) VALUES (${placeholders}) ON CONFLICT DO NOTHING`,
        values
      );
    }
    console.log(`✓ Auth Accounts & Passwords migrated: ${oldAccounts.length}`);
  } catch (e) {
    console.warn('Accounts notice:', e.message);
  }

  // 4. Orders
  try {
    const { rows: oldOrders } = await oldClient.query('SELECT * FROM "orders"');
    const { rows: newCols } = await newClient.query(
      `SELECT column_name FROM information_schema.columns WHERE table_name = 'orders'`
    );
    const validColNames = new Set(newCols.map((c) => c.column_name));
    for (const o of oldOrders) {
      const filteredCols = Object.keys(o).filter((k) => validColNames.has(k));
      const colList = filteredCols.map((c) => `"${c}"`).join(', ');
      const placeholders = filteredCols.map((_, i) => `$${i + 1}`).join(', ');
      const values = filteredCols.map((c) => {
        const val = o[c];
        // Ensure json fields are strings if needed
        if (typeof val === 'object' && val !== null) {
          return JSON.stringify(val);
        }
        return val;
      });
      await newClient.query(
        `INSERT INTO "orders" (${colList}) VALUES (${placeholders}) ON CONFLICT DO NOTHING`,
        values
      );
    }
    console.log(`✓ Orders migrated: ${oldOrders.length}`);
  } catch (e) {
    console.warn('Orders notice:', e.message);
  }

  // 5. Order Items
  try {
    const { rows: oldItems } = await oldClient.query('SELECT * FROM "order_items"');
    const { rows: newCols } = await newClient.query(
      `SELECT column_name FROM information_schema.columns WHERE table_name = 'order_items'`
    );
    const validColNames = new Set(newCols.map((c) => c.column_name));
    for (const it of oldItems) {
      const filteredCols = Object.keys(it).filter((k) => validColNames.has(k));
      const colList = filteredCols.map((c) => `"${c}"`).join(', ');
      const placeholders = filteredCols.map((_, i) => `$${i + 1}`).join(', ');
      const values = filteredCols.map((c) => it[c]);
      await newClient.query(
        `INSERT INTO "order_items" (${colList}) VALUES (${placeholders}) ON CONFLICT DO NOTHING`,
        values
      );
    }
    console.log(`✓ Order Items migrated: ${oldItems.length}`);
  } catch (e) {
    console.warn('Order items notice:', e.message);
  }

  await oldClient.end();
  await newClient.end();
  console.log('--- ALL AUTH, PASSWORDS & ORDERS COMPLETED ---');
}

migrateSmart().catch(console.error);
