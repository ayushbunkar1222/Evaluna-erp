import pg from 'pg';
const { Client } = pg;

process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

const newUrl = 'postgresql://neondb_owner:npg_3JkMlH1wQcdt@ep-fragrant-waterfall-biadzrj2.c-5.ap-southeast-1.aws.neon.tech/neondb';

async function testQuery() {
  const client = new Client({ connectionString: newUrl, ssl: { rejectUnauthorized: false } });
  await client.connect();

  const userId = 'EfC1GwTl1FivzUcw8Yn3qwjeNiW4Rpk5'; // Note the 'l' vs '1' in id
  console.log("Checking user with exact id:", userId);

  // Run the exact query from the error screenshot
  const query = `
    select "user"."id", "user"."email", "user"."name", "user"."status", "user"."force_password_change",
           "user"."is_superadmin", "user"."branch_id", "user"."warehouse_id", "user"."locked_until",
           "user_staff"."data" as "staff", "user_userRoles"."data" as "userRoles"
    from "user" "user"
    left join lateral (
      select json_build_array("user_staff"."id", "user_staff"."name", "user_staff"."staff_code", "user_staff"."branch_id", "user_staff"."role") as "data"
      from (
        select * from "staff" "user_staff" where "user_staff"."id" = "user"."staff_id" limit 1
      ) "user_staff"
    ) "user_staff" on true
    left join lateral (
      select coalesce(json_agg(json_build_array("user_userRoles"."role_id", "user_userRoles_role"."data")), '[]'::json) as "data"
      from "user_roles" "user_userRoles"
      left join lateral (
        select json_build_array("user_userRoles_role"."name", "user_userRoles_role"."permissions") as "data"
        from (
          select * from "roles" "user_userRoles_role" where "user_userRoles_role"."id" = "user_userRoles"."role_id" limit 1
        ) "user_userRoles_role"
      ) "user_userRoles_role" on true
      where "user_userRoles"."user_id" = "user"."id"
    ) "user_userRoles" on true
    where "user"."id" = $1 limit 1;
  `;

  try {
    const res = await client.query(query, [userId]);
    console.log("Query SUCCESS:", JSON.stringify(res.rows[0], null, 2));
  } catch (e: any) {
    console.error("Query FAILED with exact error:", e.message);
  }

  await client.end();
}

testQuery().catch(console.error);
