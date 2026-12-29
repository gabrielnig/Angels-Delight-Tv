---
id: S06
title: Your first video from start to finish
path: start
summary: Upload a video, add its details, and see what is left before you publish.
role: editor
needs: [S02, S04]
related: [D05, D08]
readMinutes: 4
watchSeconds: 89
video:
  id: VS06
  captions: burned
screens: ["/admin/videos/upload", "/admin/videos/[id]", "/admin/videos/[id]/poster"]
actions: [video.upload, video.edit]
aliases: [first video, begin, tutorial, publish first video, walk through]
flow: S06
dependsOn: [apps/web/src/components/admin/UploadScreen.tsx, apps/web/src/components/admin/VideoEditor.tsx, apps/web/src/components/admin/PosterPicker.tsx]
updated: 2026-11-25
locale: en
status: draft
---
## What you will do
Take one video from your computer to the point where it only needs a click on Publish. This guide covers upload, details and where to find the poster. The details and the poster are optional: a title is enough.

## Before you start
- **Who can do this:** Editors, Admins and Super admins.
- **Time:** about 4 minutes, plus the time your connection needs to send the file.
- You need a video file in MP4, MOV, MKV or WebM format.
- Read [Find your way around](help:S04) first if the side menu is new to you.
- You do not have to do every step. The title comes from the file name, so you can choose **Publish** on the upload row and stop there. See [Publish or unpublish a video](help:D08).

## Steps
<!-- kb:steps S06 -->
1. Choose **Upload** in the side menu.
2. Click **Choose videos**.
3. Choose a file from your computer.
   ![The Upload queue with the file uploading, marked 1](../../media/S06/S06-03-queue-desktop.webp)
4. Wait until you see **Uploaded just now**.
5. Click **Edit details for demo_lesson.mp4**.
6. Type "Learn how to save money on mobile data." in the **Description** box.
   ![The Description box filled in, marked 1](../../media/S06/S06-06-details-desktop.webp)
7. Tick **Life Skills**.
8. Select **G** from the **Maturity rating** list.
9. Click **Save changes**.
10. Wait until you see **Changes saved**.
11. Check that **Before you publish** shows what is left to do.
   ![The Before you publish checklist marked 1](../../media/S06/S06-11-checklist-desktop.webp)
12. Click **Choose poster**.
   ![The poster picker with the Save poster button marked 1](../../media/S06/S06-12-poster-desktop.webp)
13. Check that **Save poster** is on the screen.
   ![The Save poster button marked 1](../../media/S06/S06-13-save-poster-desktop.webp)
<!-- /kb:steps -->

## What you should see
The card **Before you publish** shows how many steps are done. Steps marked optional never stop you from publishing. Follow [Choose or upload a poster](help:D06) if you want your own picture. If you do not choose one, a frame from the video is used.

> [!TIP]
> Open the **Encoding** screen to watch a new video get ready. It can take a while for a long video.

## If something goes wrong
- **The upload stops.** Check your connection and choose **Retry** on the row. The part that was sent is kept.
- **Save changes is grey.** Nothing has changed yet. Edit a box and it turns on.
- **You cannot find the poster button.** Open the video again from **Videos**. The button is in the card **Before you publish**. Still stuck? [What to send ARKDEV](help:T11)
