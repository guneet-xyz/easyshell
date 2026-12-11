CREATE TYPE "public"."bug_report_category" AS ENUM('terminal', 'grading', 'problem', 'exam', 'ui', 'other');--> statement-breakpoint
CREATE TYPE "public"."bug_report_status" AS ENUM('open', 'triaged', 'resolved');--> statement-breakpoint
CREATE TABLE "easyshell_bug_report" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" varchar(255),
	"category" "bug_report_category" NOT NULL,
	"description" text NOT NULL,
	"page_url" varchar(512) NOT NULL,
	"problem_slug" varchar(255),
	"terminal_session_id" integer,
	"status" "bug_report_status" DEFAULT 'open' NOT NULL,
	"metadata" jsonb,
	"breadcrumbs" jsonb,
	"replay_events" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "easyshell_telemetry_event" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" varchar(255),
	"event_name" varchar(100) NOT NULL,
	"route" varchar(255) NOT NULL,
	"problem_slug" varchar(255),
	"properties" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "easyshell_bug_report" ADD CONSTRAINT "easyshell_bug_report_user_id_easyshell_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."easyshell_user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "easyshell_telemetry_event" ADD CONSTRAINT "easyshell_telemetry_event_user_id_easyshell_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."easyshell_user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bug_report_status_created_at_idx" ON "easyshell_bug_report" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "telemetry_event_name_created_at_idx" ON "easyshell_telemetry_event" USING btree ("event_name","created_at");--> statement-breakpoint
CREATE INDEX "telemetry_event_problem_name_idx" ON "easyshell_telemetry_event" USING btree ("problem_slug","event_name");--> statement-breakpoint
CREATE INDEX "telemetry_event_created_at_idx" ON "easyshell_telemetry_event" USING btree ("created_at");