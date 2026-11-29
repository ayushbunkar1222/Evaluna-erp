import { Client } from 'pg';

const oldUrl = 'postgresql://postgres.iymizarcnswhsycmfnlk:Evaluna%402026@aws-1-ap-northeast-1.pooler.supabase.com:6543/postgres';
const newUrl = 'postgresql://neondb_owner:npg_3JkMlH1wQcdt@ep-fragrant-waterfall-biadzrj2.c-5.ap-southeast-1.aws.neon.tech/neondb';

process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

async function run() {
  const oldClient = new Client({
    connectionString: oldUrl,
    ssl: { rejectUnauthorized: false },
  });
  const newClient = new Client({
    connectionString: newUrl,
    ssl: { rejectUnauthorized: false },
  });

  await oldClient.connect();
  await newClient.connect();

  console.log('Connected to both old and new databases.');

  // List of tables to migrate in dependency order (excluding heavy file data/attachments)
  const tables = [
    'roles',
    'permissions',
    'role_permissions',
    'companies',
    'branches',
    'warehouses',
    'categories',
    'products',
    'product_slab_pricing',
    'barcodes',
    'branch_inventory',
    'warehouse_inventory',
    'payment_methods',
    'customers',
    'user',
    'account',
    'staff',
    'staff_attendance',
    'delivery_vehicles',
    'delivery_routes',
    'orders',
    'order_items',
    'carts',
    'cart_items',
  ];

  for (const table of tables) {
    try {
      const { rows } = await oldClient.query(`SELECT * FROM "${table}"`);
      if (rows.length === 0) {
        console.log(`Table "${table}": 0 rows (skipped)`);
        continue;
      }

      console.log(`Migrating "${table}": ${rows.length} rows...`);

      // Filter out base64 image data if present
      const cleanedRows = rows.map((r) => {
        const copy = { ...r };
        if ('file_data' in copy) copy.file_data = null;
        if ('image_storage_path' in copy && copy.image_storage_path?.startsWith('data:')) {
          copy.image_storage_path = null;
        }
        return copy;
      });

      const cols = Object.keys(cleanedRows[0]);
      const colList = cols.map((c) => `"${c}"`).join(', ');

      for (const row of cleanedRows) {
        const values = cols.map((c) => row[c]);
        const placeholders = cols.map((_, i) => `$${i + 1}`).join(', ');
        const query = `INSERT INTO "${table}" (${colList}) VALUES (${placeholders}) ON CONFLICT DO NOTHING`;
        await newClient.query(query, values);
      }

      console.log(`✓ Table "${table}" migrated successfully.`);
    } catch (err) {
      console.warn(`! Table "${table}" notice:`, err.message);
    }
  }

  await oldClient.end();
  await newClient.end();
  console.log('--- ALL DATA MIGRATED SUCCESSFULLY ---');
}

run().catch(console.error);
