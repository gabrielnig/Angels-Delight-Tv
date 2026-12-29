-- D-454: Publish can be pressed while a video is still being prepared. The encoder publishes it when it is ready.
ALTER TABLE "videos" ADD COLUMN "publish_when_ready" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- D-453: up to 50 tags instead of 10. Every existing row already fits.
ALTER TABLE "videos" DROP CONSTRAINT "videos_tags_count";--> statement-breakpoint
ALTER TABLE "videos" ADD CONSTRAINT "videos_tags_count" CHECK (cardinality("videos"."tags") <= 50);
