import pg from 'pg';
const { Client } = pg;

process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

const oldUrl = 'postgresql://postgres.iymizarcnswhsycmfnlk:Evaluna%402026@aws-1-ap-northeast-1.pooler.supabase.com:6543/postgres';
const newUrl = 'postgresql://neondb_owner:npg_3JkMlH1wQcdt@ep-fragrant-waterfall-biadzrj2.c-5.ap-southeast-1.aws.neon.tech/neondb';

// Priority ordered tables from the populated list
const TABLES_TO_MIGRATE = [
  'roles',
  'permissions',
  'role_permissions',
  'companies',
  'branches',
  'branch_locations',
  'branch_geofences',
  'warehouses',
  'product_categories',
  'products',
  'product_barcodes',
  'product_batches',
  'product_slab_pricing',
  'daily_product_pricing',
  'price_change_history',
  'branch_inventory',
  'stock_ledger',
  'bank_accounts',
  'payment_categories',
  'payment_methods',
  'suppliers',
  'purchases',
  'purchase_items',
  'goods_receipt_notes',
  'goods_receipt_items',
  'putaway_tasks',
  'putaway_task_items',
  'user',
  'account',
  'staff',
  'user_roles',
  'shifts',
  'attendance_settings',
  'enhanced_attendance',
  'attendance_breaks',
  'leave_types',
  'leave_applications',
  'payroll',
  'payroll_audit',
  'customers',
  'vehicles',
  'delivery_routes',
  'route_stops',
  'delivery_trips',
  'trip_stops',
  'trip_collections',
  'orders',
  'order_items',
  'packages',
  'package_items',
  'pick_lists',
  'pick_list_items',
  'proof_of_deliveries',
  'sales_returns',
  'sales_return_items',
  'transactions',
  'carts',
  'cart_items',
  'chat_sessions',
  'chat_messages',
  'van_stock_plans',
  'van_stock_plan_items',
  'van_stock_audits',
  'employee_expenses',
  'expenses',
  'approvals'
];

async function syncAllTables() {
  const oldClient = new Client({ connectionString: oldUrl, ssl: { rejectUnauthorized: false } });
  const newClient = new Client({ connectionString: newUrl, ssl: { rejectUnauthorized: false } });

  await oldClient.connect();
  await newClient.connect();

  console.log('--- STARTING TOTAL DATA SYNC TO NEON ---');

  for (const table of TABLES_TO_MIGRATE) {
    try {
      // Check if table exists in both DBs
      const oldCheck = await oldClient.query(`SELECT 1 FROM information_schema.tables WHERE table_name = $1`, [table]);
      if (oldCheck.rows.length === 0) continue;

      const newColsRes = await newClient.query(
        `SELECT column_name, data_type FROM information_schema.columns WHERE table_name = $1`,
        [table]
      );
      if (newColsRes.rows.length === 0) {
        console.log(`! Table "${table}" does not exist in target Neon DB, skipping.`);
        continue;
      }

      const validColNames = new Set(newColsRes.rows.map((c) => c.column_name));
      const { rows } = await oldClient.query(`SELECT * FROM "${table}"`);

      if (rows.length === 0) {
        console.log(`- Table "${table}": 0 rows`);
        continue;
      }

      console.log(`Migrating "${table}": ${rows.length} rows...`);

      let inserted = 0;
      for (const row of rows) {
        // Exclude raw base64 data and non-existent columns
        const filteredCols = Object.keys(row).filter((k) => {
          if (!validColNames.has(k)) return false;
          if (k === 'image' && typeof row[k] === 'string' && row[k].length > 1000) return false;
          if (k === 'file_data') return false;
          return true;
        });

        if (filteredCols.length === 0) continue;

        const colList = filteredCols.map((c) => `"${c}"`).join(', ');
        const placeholders = filteredCols.map((_, i) => `$${i + 1}`).join(', ');
        const values = filteredCols.map((c) => {
          const val = row[c];
          if (val !== null && typeof val === 'object' && !(val instanceof Date)) {
            return JSON.stringify(val);
          }
          return val;
        });

        try {
          await newClient.query(
            `INSERT INTO "${table}" (${colList}) VALUES (${placeholders}) ON CONFLICT DO NOTHING`,
            values
          );
          inserted++;
        } catch (insertErr: any) {
          // If conflict or specific row issue, log first error
          if (inserted === 0) {
            console.warn(`  [${table}] Row error:`, insertErr.message);
          }
        }
      }
      console.log(`✓ Table "${table}": migrated ${inserted}/${rows.length} rows.`);
    } catch (tblErr: any) {
      console.warn(`! Table "${table}" general error:`, tblErr.message);
    }
  }

  // Also ensure User manager & warehouse user have branch_id = 1 if null
  try {
    await newClient.query(`UPDATE "user" SET branch_id = 1 WHERE branch_id IS NULL;`);
    console.log(`✓ Updated users with default branch_id = 1`);
  } catch (e: any) {
    console.warn(`Branch update notice:`, e.message);
  }

  await oldClient.end();
  await newClient.end();
  console.log('=== COMPLETE SYNC FINISHED ===');
}

syncAllTables().catch(console.error);
