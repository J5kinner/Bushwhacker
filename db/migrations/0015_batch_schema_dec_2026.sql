CREATE TABLE "chore_completions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"chore_id" uuid NOT NULL,
	"household_id" uuid NOT NULL,
	"completed_by_id" uuid,
	"completed_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "shopping_item_memory" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid NOT NULL,
	"name_key" text NOT NULL,
	"name" text NOT NULL,
	"category" text,
	"times_added" smallint DEFAULT 1 NOT NULL,
	"last_added_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "shopping_item_memory_household_name" UNIQUE("household_id","name_key")
);
--> statement-breakpoint
ALTER TABLE "chores" ADD COLUMN "snoozed_until" timestamp;--> statement-breakpoint
ALTER TABLE "chores" ADD COLUMN "next_turn_user_id" uuid;--> statement-breakpoint
ALTER TABLE "households" ADD COLUMN "home_latitude" double precision;--> statement-breakpoint
ALTER TABLE "households" ADD COLUMN "home_longitude" double precision;--> statement-breakpoint
ALTER TABLE "shopping_items" ADD COLUMN "quantity" smallint DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "chore_completions" ADD CONSTRAINT "chore_completions_chore_id_chores_id_fk" FOREIGN KEY ("chore_id") REFERENCES "public"."chores"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chore_completions" ADD CONSTRAINT "chore_completions_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chore_completions" ADD CONSTRAINT "chore_completions_completed_by_id_users_id_fk" FOREIGN KEY ("completed_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shopping_item_memory" ADD CONSTRAINT "shopping_item_memory_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "chore_completions_chore_idx" ON "chore_completions" USING btree ("chore_id","completed_at");--> statement-breakpoint
ALTER TABLE "chores" ADD CONSTRAINT "chores_next_turn_user_id_users_id_fk" FOREIGN KEY ("next_turn_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN "activity_seen_at";--> statement-breakpoint
ALTER TABLE "shopping_items" ADD CONSTRAINT "shopping_items_quantity_range" CHECK ("shopping_items"."quantity" between 1 and 99);--> statement-breakpoint
-- Hand-written backfill: seed the history tables from what already exists, so undo and
-- "last done" work on existing chores and the list already knows the household's items.
INSERT INTO "chore_completions" ("chore_id", "household_id", "completed_by_id", "completed_at")
SELECT "id", "household_id", "last_completed_by_id", "last_completed_at"
FROM "chores"
WHERE "last_completed_at" IS NOT NULL;--> statement-breakpoint
INSERT INTO "shopping_item_memory" ("household_id", "name_key", "name", "category", "last_added_at")
SELECT DISTINCT ON ("household_id", lower(trim("name")))
  "household_id", lower(trim("name")), trim("name"), "category", "created_at"
FROM "shopping_items"
ORDER BY "household_id", lower(trim("name")), "created_at" DESC;
