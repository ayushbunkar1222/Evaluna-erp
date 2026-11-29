import pg from 'pg';
const { Client } = pg;

process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

const newUrl = 'postgresql://neondb_owner:npg_3JkMlH1wQcdt@ep-fragrant-waterfall-biadzrj2.c-5.ap-southeast-1.aws.neon.tech/neondb';

async function finalStats() {
  const client = new Client({ connectionString: newUrl, ssl: { rejectUnauthorized: false } });
  await client.connect();

  const tables = [
    'user',
    'roles',
    'user_roles',
    'staff',
    'customers',
    'products',
    'product_categories',
    'branch_inventory',
    'stock_ledger',
    'daily_product_pricing',
    'orders',
    'order_items',
    'packages',
    'package_items',
    'delivery_routes',
    'route_stops',
    'delivery_trips',
    'trip_stops',
    'trip_collections',
    'pick_lists',
    'pick_list_items',
    'transactions'
  ];

  console.log("=== FINAL NEON DATABASE VERIFICATION COUNTS ===");
  for (const t of tables) {
    const res = await client.query(`SELECT count(*) FROM "${t}"`);
    console.log(`${t}: ${res.rows[0].count} rows`);
  }

  await client.end();
}

finalStats().catch(console.error);
