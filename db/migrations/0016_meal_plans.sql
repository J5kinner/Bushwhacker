CREATE TABLE "meal_plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid NOT NULL,
	"date" date NOT NULL,
	"slot" text NOT NULL,
	"title" text NOT NULL,
	"recipe_id" uuid,
	"cook_id" uuid,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "meal_plans_household_date_slot" UNIQUE("household_id","date","slot"),
	CONSTRAINT "meal_plans_slot_known" CHECK ("meal_plans"."slot" in ('breakfast', 'lunch', 'dinner'))
);
--> statement-breakpoint
ALTER TABLE "meal_plans" ADD CONSTRAINT "meal_plans_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meal_plans" ADD CONSTRAINT "meal_plans_recipe_id_recipes_id_fk" FOREIGN KEY ("recipe_id") REFERENCES "public"."recipes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meal_plans" ADD CONSTRAINT "meal_plans_cook_id_users_id_fk" FOREIGN KEY ("cook_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;