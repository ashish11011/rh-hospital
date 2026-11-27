ALTER TABLE "workshop" ADD COLUMN "slug" varchar;--> statement-breakpoint
ALTER TABLE "workshop" ADD COLUMN "created_at" timestamp DEFAULT now();--> statement-breakpoint
ALTER TABLE "workshop" ADD COLUMN "updated_at" timestamp DEFAULT now();--> statement-breakpoint
CREATE INDEX "contact_created_at_idx" ON "contact" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "idx_course_title" ON "course" USING btree ("title");--> statement-breakpoint
CREATE INDEX "idx_course_slug" ON "course" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "idx_course_enrolment_created_at" ON "course_enrolment" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "idx_course_enrolment_user_id" ON "course_enrolment" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_course_item_course_id" ON "course_item" USING btree ("course_id");--> statement-breakpoint
CREATE INDEX "idx_course_review_course_id" ON "course_review" USING btree ("course_id");--> statement-breakpoint
CREATE INDEX "email_logs_created_at_idx" ON "email_logs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "idx_invoice_payment_id" ON "invoice" USING btree ("payment_id");--> statement-breakpoint
CREATE INDEX "idx_lesson_progress_user_id" ON "lesson_progress" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_lesson_progress_course_item_id" ON "lesson_progress" USING btree ("course_item_id");--> statement-breakpoint
CREATE INDEX "idx_payment_created_at" ON "payment" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "idx_payment_email" ON "payment" USING btree ("email");--> statement-breakpoint
CREATE INDEX "idx_payment_order_id" ON "payment" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "idx_payment_gateway_order_id" ON "payment" USING btree ("gateway_order_id");--> statement-breakpoint
CREATE INDEX "idx_user_created_at" ON "user" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "user_card_created_at_idx" ON "user_card" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "user_card_user_id_idx" ON "user_card" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "workshop_created_at_idx" ON "workshop" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "workshop_slug_idx" ON "workshop" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "workshop_image_workshop_id_idx" ON "workshop_image" USING btree ("workshop_id");--> statement-breakpoint
CREATE INDEX "idx_workshop_registration_email" ON "workshop_registration" USING btree ("email");