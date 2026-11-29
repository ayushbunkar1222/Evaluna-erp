import pg from 'pg';
const { Client } = pg;

process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

const newUrl = 'postgresql://neondb_owner:npg_3JkMlH1wQcdt@ep-fragrant-waterfall-biadzrj2.c-5.ap-southeast-1.aws.neon.tech/neondb';

async function testFullQuery() {
  const client = new Client({ connectionString: newUrl, ssl: { rejectUnauthorized: false } });
  await client.connect();

  // Full query from the screenshot
  const query = `
    select "deliveryTrips"."id", "deliveryTrips"."route_id", "deliveryTrips"."driver_id", "deliveryTrips"."vehicle_id",
           "deliveryTrips"."status", "deliveryTrips"."start_time", "deliveryTrips"."end_time", "deliveryTrips"."total_distance",
           "deliveryTrips"."expected_cash_collection", "deliveryTrips"."actual_cash_collection", "deliveryTrips"."expected_stops",
           "deliveryTrips"."loader_id", "deliveryTrips"."released_at", "deliveryTrips"."released_by_id", "deliveryTrips"."loaded_at",
           "deliveryTrips"."loaded_by_id", "deliveryTrips"."dispatched_at", "deliveryTrips"."dispatched_by_id", "deliveryTrips"."created_at",
           "deliveryTrips"."updated_at",
           "deliveryTrips_route"."data" as "route",
           "deliveryTrips_vehicle"."data" as "vehicle",
           "deliveryTrips_driver"."data" as "driver",
           "deliveryTrips_stops"."data" as "stops",
           "deliveryTrips_collections"."data" as "collections"
    from "delivery_trips" "deliveryTrips"
    left join lateral (
      select json_build_array("deliveryTrips_route"."id", "deliveryTrips_route"."name", "deliveryTrips_route"."code", "deliveryTrips_route"."branch_id", "deliveryTrips_route"."is_active", "deliveryTrips_route"."created_at", "deliveryTrips_route"."updated_at") as "data"
      from (
        select * from "delivery_routes" "deliveryTrips_route" where "deliveryTrips_route"."id" = "deliveryTrips"."route_id" limit 1
      ) "deliveryTrips_route"
    ) "deliveryTrips_route" on true
    left join lateral (
      select json_build_array("deliveryTrips_vehicle"."id", "deliveryTrips_vehicle"."name", "deliveryTrips_vehicle"."registration_number", "deliveryTrips_vehicle"."type", "deliveryTrips_vehicle"."capacity_kg", "deliveryTrips_vehicle"."branch_id", "deliveryTrips_vehicle"."status", "deliveryTrips_vehicle"."created_at", "deliveryTrips_vehicle"."updated_at") as "data"
      from (
        select * from "vehicles" "deliveryTrips_vehicle" where "deliveryTrips_vehicle"."id" = "deliveryTrips"."vehicle_id" limit 1
      ) "deliveryTrips_vehicle"
    ) "deliveryTrips_vehicle" on true
    left join lateral (
      select json_build_array("deliveryTrips_driver"."id", "deliveryTrips_driver"."name", "deliveryTrips_driver"."email", "deliveryTrips_driver"."email_verified", "deliveryTrips_driver"."image", "deliveryTrips_driver"."created_at", "deliveryTrips_driver"."updated_at", "deliveryTrips_driver"."twoFactorEnabled", "deliveryTrips_driver"."given_name", "deliveryTrips_driver"."family_name", "deliveryTrips_driver"."locale", "deliveryTrips_driver"."date_of_birth", "deliveryTrips_driver"."last_login_at", "deliveryTrips_driver"."last_profile_sync_at", "deliveryTrips_driver"."staff_id", "deliveryTrips_driver"."branch_id", "deliveryTrips_driver"."warehouse_id", "deliveryTrips_driver"."status", "deliveryTrips_driver"."is_superadmin", "deliveryTrips_driver"."force_password_change", "deliveryTrips_driver"."failed_login_count", "deliveryTrips_driver"."locked_until", "deliveryTrips_driver"."password_changed_at", "deliveryTrips_driver"."last_active_at", "deliveryTrips_driver"."offline_token_hash", "deliveryTrips_driver"."offline_token_expires_at", "deliveryTrips_driver"."remember_me_token", "deliveryTrips_driver"."two_factor_enabled", "deliveryTrips_driver"."two_factor_secret", "deliveryTrips_driver"."two_factor_backup_codes") as "data"
      from (
        select * from "user" "deliveryTrips_driver" where "deliveryTrips_driver"."id" = "deliveryTrips"."driver_id" limit 1
      ) "deliveryTrips_driver"
    ) "deliveryTrips_driver" on true
    left join lateral (
      select coalesce(json_agg(json_build_array("deliveryTrips_stops"."id", "deliveryTrips_stops"."trip_id", "deliveryTrips_stops"."customer_id", "deliveryTrips_stops"."sequence", "deliveryTrips_stops"."status", "deliveryTrips_stops"."comments", "deliveryTrips_stops"."arrival_time", "deliveryTrips_stops"."departure_time", "deliveryTrips_stops"."created_at", "deliveryTrips_stops"."resolved_at", "deliveryTrips_stops_customer"."data")), '[]'::json) as "data"
      from "trip_stops" "deliveryTrips_stops"
      left join lateral (
        select json_build_array("deliveryTrips_stops_customer"."id", "deliveryTrips_stops_customer"."customer_code", "deliveryTrips_stops_customer"."name", "deliveryTrips_stops_customer"."email", "deliveryTrips_stops_customer"."phone", "deliveryTrips_stops_customer"."address", "deliveryTrips_stops_customer"."latitude", "deliveryTrips_stops_customer"."longitude", "deliveryTrips_stops_customer"."user_uid", "deliveryTrips_stops_customer"."status", "deliveryTrips_stops_customer"."gst_number", "deliveryTrips_stops_customer"."pan_number", "deliveryTrips_stops_customer"."credit_limit", "deliveryTrips_stops_customer"."credit_used", "deliveryTrips_stops_customer"."credit_hold", "deliveryTrips_stops_customer"."store_credit", "deliveryTrips_stops_customer"."payment_terms", "deliveryTrips_stops_customer"."customer_type", "deliveryTrips_stops_customer"."loyalty_tier", "deliveryTrips_stops_customer"."loyalty_points", "deliveryTrips_stops_customer"."tier_override", "deliveryTrips_stops_customer"."total_spent", "deliveryTrips_stops_customer"."lifetime_value", "deliveryTrips_stops_customer"."marketing_opt_in", "deliveryTrips_stops_customer"."created_at", "deliveryTrips_stops_customer"."updated_at", "deliveryTrips_stops_customer"."deleted_at", "deliveryTrips_stops_customer"."is_deleted") as "data"
        from (
          select * from "customers" "deliveryTrips_stops_customer" where "deliveryTrips_stops_customer"."id" = "deliveryTrips_stops"."customer_id" limit 1
        ) "deliveryTrips_stops_customer"
      ) "deliveryTrips_stops_customer" on true
      where "deliveryTrips_stops"."trip_id" = "deliveryTrips"."id"
    ) "deliveryTrips_stops" on true
    left join lateral (
      select coalesce(json_agg(json_build_array("deliveryTrips_collections"."id", "deliveryTrips_collections"."trip_id", "deliveryTrips_collections"."payment_method", "deliveryTrips_collections"."amount", "deliveryTrips_collections"."transaction_id", "deliveryTrips_collections"."reference_number", "deliveryTrips_collections"."screenshot_url", "deliveryTrips_collections"."collected_by", "deliveryTrips_collections"."collected_at", "deliveryTrips_collections"."created_at")), '[]'::json) as "data"
      from "trip_collections" "deliveryTrips_collections"
      where "deliveryTrips_collections"."trip_id" = "deliveryTrips"."id"
    ) "deliveryTrips_collections" on true
    limit 1;
  `;

  try {
    const res = await client.query(query);
    console.log("Full Delivery Trips Query Success! Rows:", res.rows.length);
  } catch (e: any) {
    console.error("Full Query Error:", e.message);
  }

  await client.end();
}

testFullQuery().catch(console.error);
