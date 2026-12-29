---
id: K02
title: Maturity ratings and the highest rating guests can see
path: safety
summary: Choose the right rating for a video and see what each rating lets people watch.
role: editor
roleNote: Editors set ratings on videos. Only the developer changes what guests can see.
needs: [S04]
related: [K01]
readMinutes: 4
watchSeconds: 79
video:
  id: VK02
screens: ["/admin/videos", "/admin/videos/[id]"]
actions: [video.edit, video.publish]
aliases: [rating, age, age limit, pg, "18", guest limit, maturity]
flow: K02
dependsOn: ["apps/web/src/components/admin/VideoEditor.tsx", "apps/web/src/components/admin/PublishDialog.tsx", "packages/shared/src/maturity.ts"]
updated: 2026-11-25
locale: en
status: draft
---
## What you will do
Learn the five maturity ratings and where Publish shows one. You end by choosing a rating in the Publish box.

## Before you start
You need to be an Editor, Admin or Super admin. Read [Find your way around](help:S04) if you have not yet.

The five ratings, from lowest to highest:

| Rating | In plain words | Who can see it |
|---|---|---|
| **G** | All ages | Everyone, including Kids profiles |
| **PG** | Parental guidance | Profiles set to PG or higher |
| **12** | Ages 12 and up | Profiles set to 12 or higher |
| **15** | Ages 15 and up | Profiles set to 15 or higher |
| **18** | Adults only | Adult profiles set to 18 |

How to choose: think of the youngest person who might watch the video alone. Scary scenes, strong words or grown up subjects push the rating up. If you are torn between two ratings, choose the higher one.

Who sees what:
- A profile sees only videos at or below its own limit. The default limit for a new adult profile is **12**.
- A Kids profile and Kids mode see **G** only.
- Visitors without an account see up to **12** unless the developer has set a different limit. There is no screen for this yet, so ask the developer to change it.
- A video with no rating is set to **PG** when you publish it. A video published before this change with no rating counts as **18** until you choose one.
- A site can rename the five labels. This guide uses the standard ones.

What viewers see: the rating shows as a small label on the title page. **G** shows no label on cards. Viewers with an account can mark a title **Not for me**, **I like this** or **Love this**. Kids profiles cannot rate. After enough people rate a title it can get a **Most liked** label.

## Steps
<!-- kb:steps K02 -->
1. Choose **Videos** in the side menu.
2. Type "Counting" in the **Search** box.
3. Click **Counting Money in Naira** to open the video.
4. Scroll to **Maturity rating**.
   The five ratings run from G, for everyone, up to 18, for adults only.
   ![The Maturity rating list on the video screen, marked 1](../../media/K02/K02-04-rating-list-desktop.webp)
5. Click **Publish**.
   A video with no rating is set to PG when you publish it. The box shows this, and you can change it.
6. Check that **Maturity rating** is in the box.
7. Select **PG** from **Maturity rating**.
   PG means parental guidance. Kids profiles cannot see it.
8. Click **Cancel**.
   Cancel so that this video stays a draft. The other steps still need doing.
9. Scroll to **Before you publish**.
   ![The Before you publish list, marked 1](../../media/K02/K02-09-checklist-desktop.webp)
<!-- /kb:steps -->

## What you should see
The Publish box has the rating list filled in. Press **Publish now** to make the video live with that rating.

## If something goes wrong
- **The video does not show in Kids profiles.** It was published as PG. Set **Maturity rating** to G on the video screen.
- **Publish is grey.** Another step is still open. Read the list in the box and finish each step. Still stuck? [What to send ARKDEV](help:T11)
