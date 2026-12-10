CREATE TABLE "easyshell_user_daily_activity" (
	"user_id" varchar(255) NOT NULL,
	"activity_date" varchar(10) NOT NULL,
	"solves_count" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "easyshell_user_daily_activity_user_id_activity_date_pk" PRIMARY KEY("user_id","activity_date")
);
--> statement-breakpoint
CREATE TABLE "easyshell_user_hint_reveal" (
	"user_id" varchar(255) NOT NULL,
	"problem_id" integer NOT NULL,
	"hint_index" integer NOT NULL,
	"revealed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "easyshell_user_hint_reveal_user_id_problem_id_hint_index_pk" PRIMARY KEY("user_id","problem_id","hint_index")
);
--> statement-breakpoint
ALTER TABLE "easyshell_user_daily_activity" ADD CONSTRAINT "easyshell_user_daily_activity_user_id_easyshell_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."easyshell_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "easyshell_user_hint_reveal" ADD CONSTRAINT "easyshell_user_hint_reveal_user_id_easyshell_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."easyshell_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "user_daily_activity_user_date_idx" ON "easyshell_user_daily_activity" USING btree ("user_id","activity_date");--> statement-breakpoint
CREATE INDEX "user_hint_reveal_user_problem_idx" ON "easyshell_user_hint_reveal" USING btree ("user_id","problem_id");