import pg from 'pg';
const { Client } = pg;

process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

const newUrl = 'postgresql://neondb_owner:npg_3JkMlH1wQcdt@ep-fragrant-waterfall-biadzrj2.c-5.ap-southeast-1.aws.neon.tech/neondb';

async function fixRolesTable() {
  const client = new Client({ connectionString: newUrl, ssl: { rejectUnauthorized: false } });
  await client.connect();

  console.log("Checking columns of 'roles' table...");
  const cols = await client.query(`SELECT column_name, data_type FROM information_schema.columns WHERE table_name = 'roles'`);
  console.log("Existing columns in roles:", cols.rows.map(c => c.column_name));

  const hasPermissions = cols.rows.some(c => c.column_name === 'permissions');
  if (!hasPermissions) {
    console.log("Adding 'permissions' column to roles table...");
    await client.query(`ALTER TABLE "roles" ADD COLUMN IF NOT EXISTS "permissions" jsonb DEFAULT '[]'::jsonb;`);
    console.log("✓ Added permissions column to roles!");
  }

  // Populate default permissions if empty
  await client.query(`
    UPDATE "roles" 
    SET "permissions" = '["*"]'::jsonb 
    WHERE ("permissions" IS NULL OR "permissions" = '[]'::jsonb) 
      AND "name" IN ('super_admin', 'superadmin', 'admin', 'manager', 'sales_person', 'salesperson', 'warehouse', 'warehouse_supervisor', 'driver');
  `);

  console.log("✓ Roles permissions initialized.");

  // Also check packages vs package_items issue from sync
  const pkgCount = await client.query(`SELECT count(*) FROM packages`);
  console.log("Current packages count:", pkgCount.rows[0].count);

  await client.end();
}

fixRolesTable().catch(console.error);
