import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261212095029 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "rayo_sms_delivery" drop constraint if exists "rayo_sms_delivery_message_id_unique";`,
    );
    this.addSql(
      `create table if not exists "rayo_sms_delivery" ("id" text not null, "message_id" text not null, "request_id" text null, "notification_id" text not null, "status" text not null, "error_description" text null, "status_updated_at" timestamptz not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "rayo_sms_delivery_pkey" primary key ("id"));`,
    );
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_rayo_sms_delivery_message_id_unique" ON "rayo_sms_delivery" ("message_id") WHERE deleted_at IS NULL;`,
    );
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_rayo_sms_delivery_notification_id" ON "rayo_sms_delivery" ("notification_id") WHERE deleted_at IS NULL;`,
    );
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_rayo_sms_delivery_deleted_at" ON "rayo_sms_delivery" ("deleted_at") WHERE deleted_at IS NULL;`,
    );
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "rayo_sms_delivery" cascade;`);
  }
}
