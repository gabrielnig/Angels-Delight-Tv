---
id: T02
title: A video will not publish
path: troubleshooting
summary: Find what is missing and fix it so you can publish.
role: editor
readMinutes: 3
watchSeconds: 65
video:
  id: VT02
screens: ["/admin/videos/[id]"]
actions: [video.publish]
aliases: [publish, go live, greyed out, cannot publish, checklist]
flow: T02
dependsOn: [apps/web/src/components/admin/VideoEditor.tsx, apps/web/src/components/admin/ChecklistCard.tsx]
updated: 2026-11-25
locale: en
status: draft
---
## What you will do
Open the **Before you publish** list for a video and see what stops it. You end with a video that is ready to [publish](glossary:publish).

## Before you start
You need the Editor role or above. Only two things can stop a video: it has no title, or its file could not be prepared. The poster, description and maturity rating are optional.

## Steps
<!-- kb:steps T02 -->
1. Choose **Videos** in the side menu.
2. Type "Naira" in the **Search** box.
3. Click **Edit Counting Money in Naira**.
4. Check the **Before you publish** list on the right.
5. Check the **Needs attention** items.
   Each item says in plain words what is missing. Items marked optional do not stop you.
6. Click **Fix this** under Poster.
   ![The screen that opens to fix the missing item](../../media/T02/T02-06-fix-desktop.webp)
<!-- /kb:steps -->

## What you should see
Each item you fix changes to done, and the count in **Before you publish** goes up. **Publish** opens the publish choices as soon as the video has a title.

> [!NOTE]
> You can press **Publish** while the video is still preparing. It goes live by itself as soon as it is ready. Unsaved changes are saved for you.

## If something goes wrong
- **Encoded needs attention.** The video failed to prepare. Use **Retry** on the Encoding screen. [Stuck on Encoding](help:T01)
