CREATE TYPE "public"."exam_attempt_status" AS ENUM('in_progress', 'completed', 'expired');--> statement-breakpoint
CREATE TABLE "easyshell_exam_attempt_question" (
	"id" serial PRIMARY KEY NOT NULL,
	"attempt_id" integer NOT NULL,
	"position" integer NOT NULL,
	"problem_id" integer NOT NULL,
	"problem_slug" varchar(255) NOT NULL,
	"domain_slug" varchar(100) NOT NULL,
	"domain_title" varchar(255) NOT NULL,
	"weight" integer NOT NULL,
	"flagged" boolean DEFAULT false NOT NULL,
	"submission_id" integer,
	"earned_points" integer DEFAULT 0 NOT NULL,
	"max_points" integer NOT NULL,
	"passed" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "easyshell_exam_attempt" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" varchar(255) NOT NULL,
	"exam_slug" varchar(100) NOT NULL,
	"track_slug" varchar(100) NOT NULL,
	"title" varchar(255) NOT NULL,
	"duration_seconds" integer NOT NULL,
	"passing_score" integer DEFAULT 67 NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"submitted_at" timestamp with time zone,
	"status" "exam_attempt_status" DEFAULT 'in_progress' NOT NULL,
	"total_score" integer DEFAULT 0 NOT NULL,
	"max_score" integer DEFAULT 100 NOT NULL,
	"domain_scores" jsonb
);
--> statement-breakpoint
ALTER TABLE "easyshell_exam_attempt_question" ADD CONSTRAINT "easyshell_exam_attempt_question_attempt_id_easyshell_exam_attempt_id_fk" FOREIGN KEY ("attempt_id") REFERENCES "public"."easyshell_exam_attempt"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "easyshell_exam_attempt_question" ADD CONSTRAINT "easyshell_exam_attempt_question_submission_id_easyshell_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."easyshell_submissions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "easyshell_exam_attempt" ADD CONSTRAINT "easyshell_exam_attempt_user_id_easyshell_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."easyshell_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "exam_attempt_question_attempt_position_idx" ON "easyshell_exam_attempt_question" USING btree ("attempt_id","position");--> statement-breakpoint
CREATE INDEX "exam_attempt_question_attempt_id_idx" ON "easyshell_exam_attempt_question" USING btree ("attempt_id");--> statement-breakpoint
CREATE INDEX "exam_attempt_user_id_started_at_idx" ON "easyshell_exam_attempt" USING btree ("user_id","started_at");--> statement-breakpoint
CREATE INDEX "exam_attempt_user_id_status_idx" ON "easyshell_exam_attempt" USING btree ("user_id","status");