import pg from 'pg';
const { Client } = pg;
const newUrl = 'postgresql://neondb_owner:npg_3JkMlH1wQcdt@ep-fragrant-waterfall-biadzrj2.c-5.ap-southeast-1.aws.neon.tech/neondb';

async function main() {
  const client = new Client({ connectionString: newUrl, ssl: { rejectUnauthorized: false } });
  await client.connect();

  const res = await client.query(`
    SELECT column_name, data_type 
    FROM information_schema.columns 
    WHERE table_name = 'orders' 
    AND column_name IN ('previous_balance_adjustment', 'adjustment_details');
  `);
  console.log('Columns in orders:', res.rows);

  const ledgerCols = await client.query(`
    SELECT column_name, data_type 
    FROM information_schema.columns 
    WHERE table_name = 'customer_ledger';
  `);
  console.log('Columns in customer_ledger:', ledgerCols.rows.map(r => r.column_name));

  await client.end();
}

main().catch(console.error);
