-- Alter columns of demo_requests to support string types for feedback as expected by frontend and display logic
ALTER TABLE demo_requests ALTER COLUMN feedback_rating TYPE VARCHAR(20) USING feedback_rating::text;
ALTER TABLE demo_requests ALTER COLUMN feedback_ready_to_join TYPE VARCHAR(20) USING feedback_ready_to_join::text;
ALTER TABLE demo_requests ALTER COLUMN feedback_need_different_teacher TYPE VARCHAR(10) USING feedback_need_different_teacher::text;
