import pg from 'pg';
const { Client } = pg;

process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

const oldUrl = 'postgresql://postgres.iymizarcnswhsycmfnlk:Evaluna%402026@aws-1-ap-northeast-1.pooler.supabase.com:6543/postgres';
const newUrl = 'postgresql://neondb_owner:npg_3JkMlH1wQcdt@ep-fragrant-waterfall-biadzrj2.c-5.ap-southeast-1.aws.neon.tech/neondb';

async function syncPackages() {
  const oldClient = new Client({ connectionString: oldUrl, ssl: { rejectUnauthorized: false } });
  const newClient = new Client({ connectionString: newUrl, ssl: { rejectUnauthorized: false } });

  await oldClient.connect();
  await newClient.connect();

  console.log("=== SYNCING PACKAGES & PACKAGE ITEMS ===");
  const { rows: pkgs } = await oldClient.query('SELECT * FROM packages');
  console.log(`Found ${pkgs.length} packages in Supabase.`);

  const newColsRes = await newClient.query(
    `SELECT column_name FROM information_schema.columns WHERE table_name = 'packages'`
  );
  const validCols = new Set(newColsRes.rows.map(c => c.column_name));

  let pCount = 0;
  for (const p of pkgs) {
    const filteredCols = Object.keys(p).filter(k => validCols.has(k));
    const colList = filteredCols.map(c => `"${c}"`).join(', ');
    const placeholders = filteredCols.map((_, i) => `$${i + 1}`).join(', ');
    const values = filteredCols.map(c => p[c]);
    try {
      await newClient.query(
        `INSERT INTO packages (${colList}) VALUES (${placeholders}) ON CONFLICT DO NOTHING`,
        values
      );
      pCount++;
    } catch (e: any) {
      if (pCount === 0) console.log("Package insert err:", e.message);
    }
  }
  console.log(`✓ Packages migrated: ${pCount}/${pkgs.length}`);

  // Now package items
  const { rows: items } = await oldClient.query('SELECT * FROM package_items');
  const itemColsRes = await newClient.query(
    `SELECT column_name FROM information_schema.columns WHERE table_name = 'package_items'`
  );
  const validItemCols = new Set(itemColsRes.rows.map(c => c.column_name));

  let piCount = 0;
  for (const it of items) {
    const filteredCols = Object.keys(it).filter(k => validItemCols.has(k));
    const colList = filteredCols.map(c => `"${c}"`).join(', ');
    const placeholders = filteredCols.map((_, i) => `$${i + 1}`).join(', ');
    const values = filteredCols.map(c => it[c]);
    try {
      await newClient.query(
        `INSERT INTO package_items (${colList}) VALUES (${placeholders}) ON CONFLICT DO NOTHING`,
        values
      );
      piCount++;
    } catch (e: any) {}
  }
  console.log(`✓ Package items migrated: ${piCount}/${items.length}`);

  await oldClient.end();
  await newClient.end();
}

syncPackages().catch(console.error);
