---
id: app-builds
title: 'Builds: Read, Start and Fix a Build of Your App'
sidebar_label: Builds
description: What a Build of an App Work is, what starts one, how to read its status, why a finished Build may still not be deployable, and the settings that change how your app is built.
---

# Builds

Eva merges a change to her app. A minute later her App Work's **Builds** tab shows a new row, **Running**, and then **Succeeded** with a **Deployable** mark. That row is a **Build**: one container image, made from one commit of your repository.

:::info Preview
Builds belong to [App Works](./app-works.md), a preview that is off by default. If you see no **Builds** tab, the Work is not an App Work or App Works are switched off on your installation.
:::

This page explains the **Builds** tab. Where a Build runs, what is written to your repository and who pays for the minutes are on [App Builds & Deployments](./app-runtime.md#builds).

## What starts a Build

| The row says     | What happened                                                                                        |
| ---------------- | ---------------------------------------------------------------------------------------------------- |
| **Push**         | A commit reached the branch your app is built from, for example because a pull request was merged.   |
| **PR #12**       | A pull request was opened or updated. The Build proves that the change builds. It is never deployed. |
| **Manual**       | Someone pressed **Start build**, or **Rebuild this commit** inside a Build.                          |
| **Verification** | The platform built the app to check a proposed App spec. It is never deployed.                       |

You need edit access to start or cancel a Build. A member can start 10 Builds an hour, and pressing the button twice for the same commit within 10 seconds gives you the same Build.

An App spec that names a published image (`build.strategy: image`) needs no Build. **Start build** then says so.

## Read the status

| Status        | Meaning                                                                                                                                      |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| **Queued**    | The Build is waiting for a runner.                                                                                                           |
| **Running**   | The image is being built.                                                                                                                    |
| **Succeeded** | The image was built and pushed.                                                                                                              |
| **Failed**    | The Build stopped. The row names the reason. Open it for the suggestion and the last lines of the log.                                       |
| **Blocked**   | The Build has not started, because something has to be fixed first. The row says what, with a button that takes you there when there is one. |
| **Cancelled** | A member cancelled it, or a newer Build replaced it.                                                                                         |

What to do about a failed or blocked Build is listed message by message on [When something goes wrong with an app](./app-works-trouble.md#a-build-is-blocked).

## Deployable or not

Only a **Deployable** Build can go to your cluster. A Build can succeed and still not be deployable:

| Not deployable because                           | What to do                                                                                                         |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| **The build did not succeed**                    | Fix the failure and build again.                                                                                   |
| **Built from a pull request**                    | Nothing. Merge the pull request, and the merged commit gets its own Build.                                         |
| **Built for verification**                       | Nothing. Start a Build of the branch when you want to deploy.                                                      |
| **The App spec at this commit has errors**       | Fix the errors under **Settings → App spec**, then build the new commit.                                           |
| **Built with older build values**                | A value the build uses has changed since. Start a new Build.                                                       |
| **The secret check did not pass**                | A secret value would end up inside the image. Use it only in an earlier build stage, or pass it as a build secret. |
| **The pushed image could not be confirmed**      | Start a new Build. An image that was not confirmed never reaches a cluster.                                        |
| **A critical vulnerability has a fix available** | Only for apps hosted on Ever Works Apps. Update the package or the base image, then build again.                   |
| **The image is not signed**                      | Only for apps hosted on Ever Works Apps. Start a new Build.                                                        |

When a Build of your branch is deployable and the app already has a [deploy target](./app-runtime.md#deploy-targets), it is deployed on its own. This is the default. An operator can pause it for the whole installation, and the automatic deployment of one app can be turned off in its target settings. **Deploy now** on the **Deploy** tab always works.

## Open a Build

Click a row for its details: who or what started it, the commit and branch, the runner, how long it waited and ran, the image and its tags, the names of the build values it received, and the receipt with the runner minutes and who paid for them. The values themselves are never shown.

From there you can:

- **View logs on GitHub**, the full log of the run;
- **Rebuild this commit**, for example after a registry did not answer;
- **Cancel**, while the Build is waiting or running.

When the commit came from a Task on this app, you don't have to report a failed Build: a follow-up Task is opened for it with the failing log. See [Evolving an App Work](./app-works-evolve.md#from-merge-to-live).

## Give your cluster access to a private image

When your repository is private, its image is private too, and your cluster needs a credential to download it. The **Builds** tab then shows **Add a pull token**:

1. Create a classic GitHub token with only `read:packages` checked.
2. Paste it and press **Check and save**.

A token that can do more than read packages is refused, and so is a fine-grained one. The card tells you when the token expires, and warns you before that day. Until a first Build has finished there is no image to check the token against, so add it after that.

## Change how the app is built

**Build settings** apply to the next Build:

| Setting                                                         | Use it when                                                                                                                                                |
| --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Larger runner**                                               | The build needs more memory than the standard runner has. Private repositories only. Enter the runner's label and its memory.                              |
| **Reclaim runner disk before building**                         | A large image does not fit on the runner. Preinstalled tools the build does not need are removed first.                                                    |
| **Publish build provenance attestations**                       | You want anyone to be able to check where the image was built. Public repositories only.                                                                   |
| **Send stored build values to pull requests**                   | A pull request cannot build without a stored value. Off by default, because any code in a pull request can read these values while it builds.              |
| **Require approval before a verification uses prompted values** | You want to approve a verification before it receives the values you typed. Without your approval it gets them only when the change touches no build file. |

Memory, processors and the time limit of a build are in the App spec, under `build.resources`.

## Related

- [App Builds & Deployments](./app-runtime.md): build strategies, deploy targets, addresses and the API.
- [Values, databases and mail for your app](./app-env-and-dependencies.md): where a missing build value is set.
- [When something goes wrong with an app](./app-works-trouble.md): every message and what to do next.
- [App Works](./app-works.md): creating one, the App spec and licenses.
