---
id: app-provisioner
title: 'Let an Agent Work Out How to Run Your App'
sidebar_label: Automatic Set-Up
description: What the App Provisioner does when a repository has no App spec and no Blueprint, what it may change, how to start, restart or cancel it, and what each state on the Provisioning card means.
---

# Let an agent work out how to run your app

Paulo points a new App Work at a small web app he found on GitHub. The repository says nothing about how Ever Works should build and run it, and no [Blueprint](./app-blueprints.md) covers it. He leaves **Let an agent work out how to run it** ticked. Some minutes later the **Provisioning** card on the Work's **Overview** says: "A pull request with the App spec is ready for review."

That agent is the **App Provisioner**. It reads the repository and writes its [App spec](./app-works.md#the-app-spec), the file that says how the app is built and run.

:::info Preview
App Works are a preview and off by default.
:::

## When it is needed

Only when nothing else describes the app:

1. The repository already has a valid `.works/works.yml`: that file is used.
2. A Blueprint matches the repository: the App spec comes from the Blueprint, and the card says "Not needed: this App's spec comes from its Blueprint."
3. Neither: the App Provisioner starts when the repository is ready, unless the box was unticked.

You can start it later with **Provision** on the card.

## What it does

1. **It looks.** It reads the files that show how the app runs: the Dockerfile, compose and Helm files, the package lists and the example of environment values.
2. **It drafts.** It writes a first App spec and checks it with the same rules every App spec must pass.
3. **It hands over to an Agent.** A Task named "Provision: make … build and run" is filed on the Work, and its Agent finishes the App spec on a branch.
4. **It opens a pull request.** You read it and merge it. Nothing is merged without you.

The pull request may change only `.works/works.yml` and the files under `.works/overlay/`. The app's own code stays as it is.

**When no Agent can do it**, the platform still tries to help: it refines its own draft with one call to your AI provider, when one is set up, and opens the pull request itself. You get a notification, and the Task waits for you to assign an Agent. This happens when the Work has no suitable Agent, and also when its Agent could not publish the result: by default a change to an app is published only from one of your own computers, connected through [Fleet](./fleet.md).

## After you merge

The first Build starts, and what it shows goes back to the provisioning Task. When the app does not build or start, the Agent gets the failure and tries again, up to three times. Then it stops and says that a person has to look.

## Who can start it

- **The owner** of the Work: it starts at once, with the owner's Agent.
- **Another member with edit access**: the Task is filed and waits. The card says "Waiting for the Work owner to start it." The run would use the owner's Agent and credentials, so the owner presses **Run** on the Task.

A Work has one provisioning at a time, and it can be started 10 times an hour.

## Read the Provisioning card

| The card says                                                                        | What it means and what you can do                                                                     |
| ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| "Not provisioned yet."                                                               | Press **Provision**.                                                                                  |
| "Not started: automatic provisioning was turned off when this App Work was created." | Press **Provision** when you want it.                                                                 |
| "Queued — waiting for its Agent to start."                                           | Nothing. If it stays like this, look at the Task: the Agent may be waiting for one of your computers. |
| "Provisioning is running."                                                           | Nothing, or **Cancel**.                                                                               |
| "A pull request with the App spec is ready for review."                              | Press **Open the pull request**, read it and merge it.                                                |
| "Provisioning is blocked and needs your input on the Task."                          | Press **Open Task**, read the last message and answer there.                                          |
| "Provisioned."                                                                       | Done. **Re-provision** starts a new round, for example after the app changed a lot.                   |
| "The last provisioning was cancelled."                                               | Press **Provision** to start again.                                                                   |

**Start over** files a new Task while one is open. The open one stays as it is, so cancel it when you no longer need it. **Cancel** stops the run and cancels the Task. What was already pushed stays on its branch.

## When the original project changes

When an update from the original project breaks your app's smoke tests, a new provisioning Task is filed and the card says so. By default it waits for you. To let it start on its own, write `autoReprovision: true` under `provisioning` in the App spec. It then runs at most once for each update and twice in seven days.

## What it costs

A run spends AI tokens like any other Task, and the Builds it needs spend your GitHub Actions minutes. The Task's **Cost** section shows the tokens. A [budget](./budgets-and-usage.md) on the Work limits them.

## Related

- [App Works](./app-works.md): creating one, and what an App spec holds.
- [App Blueprints](./app-blueprints.md): ready-made App specs for known apps.
- [Builds](./app-builds.md): read the Build that follows.
- [When something goes wrong with an app](./app-works-trouble.md): every message and what to do next.
