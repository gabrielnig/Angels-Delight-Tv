---
id: D08
title: Publish or unpublish a video
path: daily
summary: Make a video visible to viewers, or hide it again.
role: editor
needs: [D02]
related: [D05, S07]
readMinutes: 3
watchSeconds: 63
video:
  id: VD08
  phone: true
  captions: burned
screens: ["/admin/videos", "/admin/videos/[id]"]
actions: [video.publish]
aliases: [go live, release, hide, take down, make public, unpublish]
flow: D08
dependsOn: [apps/web/src/components/admin/PublishDialog.tsx, apps/web/src/components/admin/VideoEditor.tsx, apps/web/src/components/admin/ChecklistCard.tsx]
updated: 2026-11-25
locale: en
status: draft
---
## What you will do
[Publish](glossary:publish) a video so viewers can watch it, then [unpublish](glossary:unpublish) it to hide it again.

## Before you start
- **Who can do this:** Editors, Admins and Super admins.
- **Time:** about 3 minutes.
- The video only needs a title and its file. The description, poster, categories and maturity rating are optional. A video with no rating is set to PG when you publish.
- You can press **Publish** while the video is still getting ready. It goes live by itself as soon as it is ready.
- To publish at a later time, choose **Schedule** in the same box instead of **Publish now**.

## Steps
<!-- kb:steps D08 -->
1. Choose **Videos** in the side menu.
2. Click **Edit Staying Safe Online**.
3. Check **Before you publish**.
4. Click **Publish**.
   ![The Publish this video box with Publish now marked 1](../../media/D08/D08-04-dialog-desktop.webp)
5. Click **Publish now**.
6. Wait until you see **Unpublish**.
   A message says the video is live for a few seconds. The Unpublish button stays.
   ![The message that the video is live, with the Unpublish button marked 1](../../media/D08/D08-06-live-desktop.webp)
7. Click **Unpublish** to hide the video again.
8. Click **Unpublish** to confirm.
   Viewers can no longer find or watch the video. You can publish it again any time.
9. Wait until you see **Publish**.
   ![The Publish button back on the screen, marked 1](../../media/D08/D08-09-unpublished-desktop.webp)
<!-- /kb:steps -->

## What you should see
The video shows the badge **Published** and viewers can find it. After you unpublish, the badge changes and viewers can no longer find or watch the video.

> [!TIP]
> Unpublish does not delete anything. Publish again whenever you are ready. If you pressed Publish on a video that is still getting ready, choose **Do not publish yet** to stop it.

## If something goes wrong
- **The Publish button is grey.** The file could not be prepared, or your role cannot publish. Point at the button to read the reason.
- **The box says a step is not finished.** The video has no title, or its file failed. Open the item in **Before you publish** and fix it.
- **Viewers still see the video after you unpublish.** Ask them to reload the page. It can take a moment to disappear. Still stuck? [What to send ARKDEV](help:T11)
