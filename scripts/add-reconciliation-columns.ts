import pg from 'pg';
const { Client } = pg;
const newUrl = 'postgresql://neondb_owner:npg_3JkMlH1wQcdt@ep-fragrant-waterfall-biadzrj2.c-5.ap-southeast-1.aws.neon.tech/neondb';

async function main() {
  const client = new Client({ connectionString: newUrl, ssl: { rejectUnauthorized: false } });
  await client.connect();

  console.log('Adding columns to orders...');
  await client.query(`
    ALTER TABLE orders 
    ADD COLUMN IF NOT EXISTS previous_balance_adjustment numeric(12, 2) DEFAULT '0',
    ADD COLUMN IF NOT EXISTS adjustment_details jsonb;
  `);

  console.log('Adding columns to customer_ledger...');
  await client.query(`
    ALTER TABLE customer_ledger 
    ADD COLUMN IF NOT EXISTS balance_type varchar(30) DEFAULT 'credit',
    ADD COLUMN IF NOT EXISTS remaining_amount numeric(12, 2) DEFAULT '0',
    ADD COLUMN IF NOT EXISTS status varchar(30) DEFAULT 'open',
    ADD COLUMN IF NOT EXISTS payment_method varchar(50),
    ADD COLUMN IF NOT EXISTS original_invoice_id integer,
    ADD COLUMN IF NOT EXISTS applied_invoice_id integer;
  `);

  console.log('Migration done!');
  await client.end();
}

main().catch(console.error);
