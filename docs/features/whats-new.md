---
id: whats-new
title: What's new
sidebar_label: What's new
description: The top-bar panel and the full page that list the product updates of the version you run, with an unread count, filters by area, read marks that follow you and a link for every update.
---

# What's new

**What's new** lists the product updates that ship with the version of Ever Works you are running: new features, improvements, fixes and security changes.

## Opening it

Click the sparkles button labelled **What's new** in the top bar, next to the notification bell. A number on the button counts the updates you have not read. Above nine it reads **9+**, and with nothing unread it shows no number. The count only looks at the newest 50 updates.

## What the panel lists

The panel slides in from the right. Its subtitle says how many updates you have not read, or **All caught up**.

The pinned update, if there is one, comes first, then the others, newest first. The panel shows the newest 20. Each update shows:

- a dot while you have not read it, and **Pinned** on the pinned one;
- its kind: **New**, **Improved**, **Fixed** or **Security**;
- the date and a short text;
- sometimes a button that opens the related page in the app. Following it marks the update read and closes the panel.

The chips at the top show one area at a time: **All**, **Agents & Missions**, **Decisions & Safety**, **Knowledge & Memory**, **Connections & Computers**, **Runs & Costs** or **Platform**. An area with no updates yet has its chip greyed out. The panel opens on **All** each time.

**See all updates** at the end of the panel opens the full page.

## All updates on one page

The page at `/whats-new` lists every update of your version under a heading per month, newest first, with the pinned one on top. You reach it from the panel or by searching for **What's new** in the [command palette](./command-palette.md).

- It shows 20 updates, and **Load more** adds the next 20. It goes back 200 updates at most. At that point it says so and links to the release notes of the project.
- The chips work as in the panel, and the address follows them: `/whats-new?category=costs` opens **Runs & Costs** for anyone you send it to.
- **Mark all as read** and the read marks are the same as in the panel, and the number in the top bar follows.

### Sending someone one update

The link icon on an update copies its address, for example `/whats-new?entry=stop-the-whole-fleet`. Whoever opens it, signed in, lands on the full page at that update, which stays marked for two seconds. The link names no Organization, so it works for people outside yours.

If their deployment runs a version without that update, the page says **That update isn't available on this version.** with **See all updates**. The same message appears for an update that is not out yet.

## Read and unread

- An update counts as read once at least half of it has stayed on screen for a second.
- **Mark all as read** clears the count at once.
- Read marks belong to you and follow you into every workspace.
- Updates published before your account was created count as read.

If the list cannot load, the panel and the page say **Couldn't load updates.** with **Try again**, and the button shows no count.

## Where updates come from

The updates are part of each Ever Works release, so a deployment only lists the changes its own version contains. Nothing is fetched from elsewhere. An update dated in the future stays hidden until that date.

## Related

- [Dashboard](./dashboard.md): the top bar and its other controls
- [Command Palette](./command-palette.md)
