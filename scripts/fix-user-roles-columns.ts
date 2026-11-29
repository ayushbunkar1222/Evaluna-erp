import pg from 'pg';
const { Client } = pg;

process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

const newUrl = 'postgresql://neondb_owner:npg_3JkMlH1wQcdt@ep-fragrant-waterfall-biadzrj2.c-5.ap-southeast-1.aws.neon.tech/neondb';

async function fixUserRolesSchema() {
  const client = new Client({ connectionString: newUrl, ssl: { rejectUnauthorized: false } });
  await client.connect();

  console.log("Checking columns of 'user_roles'...");
  const cols = await client.query(`SELECT column_name FROM information_schema.columns WHERE table_name = 'user_roles'`);
  console.log("Current user_roles columns:", cols.rows.map(c => c.column_name));

  if (!cols.rows.some(c => c.column_name === 'created_at')) {
    console.log("Adding column 'created_at' to user_roles...");
    await client.query(`ALTER TABLE "user_roles" ADD COLUMN IF NOT EXISTS "created_at" timestamp with time zone DEFAULT now();`);
    console.log("✓ Added created_at to user_roles!");
  }

  if (!cols.rows.some(c => c.column_name === 'assigned_at')) {
    console.log("Adding column 'assigned_at' to user_roles...");
    await client.query(`ALTER TABLE "user_roles" ADD COLUMN IF NOT EXISTS "assigned_at" timestamp with time zone DEFAULT now();`);
    console.log("✓ Added assigned_at to user_roles!");
  }

  // Test the exact query that failed during login:
  // select "id", "user_id", "role_id", "assigned_at", "created_at" from "user_roles" where "user_roles"."user_id" = $1 limit $2
  console.log("Testing login query...");
  const testRes = await client.query(
    'select "id", "user_id", "role_id", "assigned_at", "created_at" from "user_roles" where "user_roles"."user_id" = $1 limit $2',
    ['EfC1GwTl1FivzUcw8Yn3qwjeNiW4Rpk5', 1]
  );
  console.log("Login query SUCCESS:", testRes.rows);

  await client.end();
}

fixUserRolesSchema().catch(console.error);
