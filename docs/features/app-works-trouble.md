---
id: app-works-trouble
title: 'When Something Goes Wrong With an App'
sidebar_label: App Troubleshooting
description: Every message an App Work shows when its repository, App spec, Build, values, dependencies or Deployment has a problem, what it means and what to do next.
---

# When something goes wrong with an app

Eva opens her [App Work](./app-works.md) and it is not running. This page lists the messages she can meet, in the order an app is set up: the repository, the App spec, the Build, the values and dependencies, and the Deployment. Search the page for the words you see on the screen.

Start with these three places:

- The **Overview** shows whether the repository is ready, whether the App spec is valid and what the latest Build did.
- The **Builds** tab names the reason of a failed or blocked Build.
- The **Deploy** tab lists everything that has to be fixed before the app can run, and shows its logs once it runs.

A button you cannot press usually needs a different role. Most actions need edit access. Connecting a cluster, changing where the app runs, confirming a license and deleting data belong to the Work's owner.

## The repository does not get ready

These messages are on the **Overview** and, for a fork or a private copy, on the **Upstream** tab.

| Message                                                                          | What to do                                                                                                                                 |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| **Preparing**, for more than half an hour                                        | The background job did not run. Ask your operator: this step needs Trigger.dev, see [What happens next](./app-works.md#what-happens-next). |
| **Merge the setup pull request to finish.**                                      | Press **Open pull request**, read it and merge it. It adds `.works/works.yml` and nothing else.                                            |
| **The setup pull request was closed without merging.**                           | Press **Try again**. A new pull request is opened. Merge that one.                                                                         |
| **Your fork is taking longer than 15 minutes.**                                  | GitHub is slow with a large repository. Press **Try again**. It never makes a second fork.                                                 |
| **Ever Works lost access to GitHub while preparing this App Work.**              | Press **Reconnect GitHub**, then **Try again**.                                                                                            |
| **.works/works.yml on the default branch isn't valid YAML.**                     | Fix or remove the file, then press **Try again**.                                                                                          |
| **.works/works.yml already declares a different kind of Work.**                  | Write `kind: app` in the file or remove it, then press **Try again**.                                                                      |
| **Ever Works couldn't update .works/works.yml without rewriting the whole file** | Open the Work's **Activity**. It names the lines to add. Add them by hand, then press **Try again**.                                       |
| **GitHub kept rejecting the commit that adds .works/works.yml.**                 | A rule on the branch refuses the commit. Allow it in the repository's settings, then press **Try again**.                                  |
| **The repository is too large for a private copy.**                              | Create the App Work again and choose **Fork**. The same goes for a repository that uses Git LFS.                                           |
| **You've used all 3 retries for this hour.**                                     | Wait, then try again.                                                                                                                      |

## The App spec has errors

**Settings → App spec** lists each problem with the place in the file and, where there is one, the fix. While there are errors, nothing new is built or deployed. An app that runs keeps running on the last valid version.

| Message                                                     | What to do                                                                                                                            |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| **The file is not valid YAML.**                             | Check the indentation of the named line. Tabs are not allowed.                                                                        |
| **Unknown field**, followed by a name                       | A typing mistake, or a field in the wrong block. The [works.yml schema](../agent-services/works-yml-schema.md#app) lists every field. |
| **No App spec yet.**                                        | Press **Browse Blueprints** to use a ready one, or **Run the App Provisioner** to have it [written for you](./app-provisioner.md).    |
| **We couldn't read .works/works.yml**, followed by a branch | GitHub did not answer, or the platform lost access. Press **Re-check now**. If it stays, check your GitHub connection.                |

You don't have to edit the file yourself. Press **Request a change** on the Overview and describe the problem: an Agent opens a pull request with the fix.

## The automatic set-up does not finish

The states of the **Provisioning** card are explained on [Let an agent work out how to run your app](./app-provisioner.md#read-the-provisioning-card). When it is blocked, the reason is the last message on its Task.

## A Build is blocked

A blocked Build has not started and has spent nothing. A Build you started yourself usually starts again once the reason is gone. For any other, press **Start build**.

| Message                                                                 | What to do                                                                                                               |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| **Waiting for the build workflow to be merged.**                        | Press **Review pull request** and merge it. It adds the one workflow file a Build needs.                                 |
| **The build workflow was edited by hand.**                              | Press **Review pull request**. It restores the file. Keep your own steps in another workflow.                            |
| **Ever Works couldn't write the build workflow to the repository.**     | A rule on the repository refuses the change. Allow it, then press **Rebuild**.                                           |
| **Your GitHub connection can't write workflow files**                   | Press **Reconnect GitHub** and allow the `workflow` permission.                                                          |
| **GitHub Actions is turned off for this repository.**                   | Press **Turn it on** and allow Actions in the repository's settings.                                                     |
| **Waiting for 1 build value**, followed by its name                     | Set it on the **Deploy** tab, under **Environment**.                                                                     |
| **This build needs** more memory than the runner allows                 | Lower `build.resources.memory` in the App spec, or name a larger runner in **Build settings**.                           |
| **This build uses** more than 50 build values                           | Mark the values only the running app needs as `phase: runtime` in the App spec.                                          |
| **is too large to pass to a build (48 KB maximum)**                     | Shorten the value, or let the running app read it instead of the build.                                                  |
| **is reserved by Ever Works and can't be passed to a build**            | Rename the entry in the App spec.                                                                                        |
| **The repository has no room for more secrets.**                        | Press **Open repository settings** and delete secrets nobody uses.                                                       |
| **GitHub-hosted runners can't build with the "auto" strategy.**         | Add a Dockerfile and write `strategy: dockerfile` under `build` in the App spec. **Request a change** can do it for you. |
| **The App spec at this commit has errors.**                             | See [The App spec has errors](#the-app-spec-has-errors).                                                                 |
| **Ever Works can't reach this repository with your GitHub connection.** | Press **Reconnect GitHub**. For an organization's repository, its owner may have to approve the access.                  |
| **is archived, deleted or no longer available**                         | Restore or unarchive the repository on GitHub.                                                                           |
| **needs a port**, for a build service                                   | Write the `port` of that service in the App spec.                                                                        |
| **Waiting for other builds**                                            | Nothing. It starts when another one ends.                                                                                |

## A Build failed

| Message                                                 | What to do                                                                                                                                                      |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Ran out of memory**                                   | Raise `build.resources.memory` in the App spec, or lower the memory the build tool may use. If the runner has no more, name a larger one in **Build settings**. |
| **Ran out of disk space**                               | Turn on **Reclaim runner disk before building** in **Build settings**, or keep large files out of the build with a `.dockerignore` file.                        |
| **The Dockerfile failed at step** 4 of 12, for example  | Open the Build. It shows the command that failed and the last lines of the log. Fix it and push, or press **Request a change** on the Overview and paste them.  |
| **Couldn't download dependencies**                      | A package registry did not answer. Rebuild in a few minutes. If it keeps failing, pin the versions you use.                                                     |
| **Couldn't push the image**                             | On GitHub, open the repository's **Settings**, then **Actions**, **General**, **Workflow permissions**, and allow workflows to write packages. Then rebuild.    |
| **A build value is missing**                            | Set it on the **Deploy** tab, under **Environment**, then rebuild.                                                                                              |
| **A secret would have been published inside the image** | Nothing was pushed. Use the value only in an earlier build stage, or pass it as a build secret.                                                                 |
| **Took longer than** the time limit                     | Raise `build.resources.timeoutMinutes` in the App spec, up to 180.                                                                                              |
| **The workflow file is invalid**                        | Merge the open pull request from Ever Works. It restores the file.                                                                                              |
| **The pushed image could not be confirmed**             | Rebuild. An unconfirmed image is never deployed.                                                                                                                |
| **The app didn't pass its smoke tests**                 | Open the Build. It lists each test with what was expected and what came back.                                                                                   |
| **Network access was blocked**                          | The build tried to reach an address that is not allowed. Get the file from your repository or from a package registry instead.                                  |
| **Lost track of this build**                            | Press **View logs on GitHub** to see how it ended, then rebuild.                                                                                                |
| **Something else went wrong**                           | Press **View logs on GitHub**. The last lines usually name the reason.                                                                                          |

A Build that succeeded and still cannot be deployed is explained on [Deployable or not](./app-builds.md#deployable-or-not).

## A value is refused

| Message                                                                 | What to do                                                                  |
| ----------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| **The App spec doesn't declare this name.**                             | Add the name to `env` in the App spec first, or correct the typing mistake. |
| **Must be exactly**, **at least** or **at most** a number of characters | The app asks for that length. Create a new value that fits.                 |
| **That doesn't match the pattern this app asks for.**                   | Look at the app's own documentation for the form of the value.              |
| **This value is generated. Rotate it to replace it.**                   | Press **Rotate**. A generated value can't be typed.                         |
| **Secure storage isn't configured on this installation**                | Ask your operator. Until then no value can be stored.                       |
| **This file has more lines than allowed.**                              | Import the `.env` file in parts of at most 500 lines and 64 KB.             |

## A dependency is not ready

The row under **Dependencies** on the **Deploy** tab says why. Fix the reason, then press **Retry**. Deploying again retries too.

| Message                                                                           | What to do                                                                                                 |
| --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| **This app isn't set to deploy anywhere yet.**                                    | Choose a target under **Where should it run?**                                                             |
| **Your cluster hasn't passed its check yet.**                                     | Press **Change cluster connection**, then **Check connection**.                                            |
| **Couldn't reach your cluster.**                                                  | Check that the cluster runs and answers at a public address, then press **Retry**.                         |
| **Your cluster has no default storage class.**                                    | Mark one storage class of the cluster as the default.                                                      |
| **The volume didn't become ready**                                                | The cluster could not create the disk. Check its free storage and its storage class.                       |
| **Ever Works doesn't have permission to create this dependency in your cluster.** | Give the service account of your kubeconfig the missing right. The connection check lists what is missing. |
| **can't grow this volume**                                                        | The storage class does not allow growing. Keep the size, or move the data to a new volume yourself.        |
| **A dependency's storage can't be shrunk.**                                       | Enter a size that is at least the current one.                                                             |
| **Couldn't connect to the mail server.**, **Sign-in was refused by the server.**  | Press **Configure** on **SMTP mail** and check the host, the port, the user and the password.              |
| **Extensions not available**, followed by names                                   | Remove the extension from the App spec, or use a database that has it.                                     |
| **Provisioning didn't finish in time.**                                           | Press **Retry**. If it happens again, look at the app's namespace in your cluster.                         |

## The cluster connection fails

| Message                                                     | What to do                                                                                                                     |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| **Ever Works can only reach clusters at a public address.** | Use a kubeconfig whose server address is reachable from the internet.                                                          |
| **Use a service account token instead.**                    | Your kubeconfig runs a command, reads a local file or uses a proxy. Create a service account in the cluster and use its token. |
| **Missing**, followed by a permission                       | Give the service account that right, then press **Check again**. **Save** works once every required permission is there.       |
| **The check didn't finish within 30 seconds.**              | The cluster answers slowly or not at all. Try again, then check its firewall.                                                  |
| **This kubeconfig is larger than 64 KiB.**                  | Keep only the one cluster, user and context this app needs.                                                                    |

## Deploying is refused

**Deploy now** checks everything first. When something is missing, it lists all of it under **Fix these before deploying**, and nothing is deployed.

| Message                                                                                               | What to do                                                                                                                                                           |
| ----------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Pick where the app should run first.**                                                              | Choose a target under **Where should it run?** and press **Use this target**.                                                                                        |
| **Check the cluster connection first.**                                                               | Press **Connect your cluster**, then **Check connection**.                                                                                                           |
| **There's no successful Build to deploy yet.**                                                        | Open the **Builds** tab and press **Start build**.                                                                                                                   |
| **The latest commit on the deploy branch hasn't built successfully yet.**                             | Wait for its Build, or fix it.                                                                                                                                       |
| **Some required env values aren't set yet.**                                                          | Look for rows marked **Required — not set** under **Environment**.                                                                                                   |
| **A dependency the app needs isn't ready yet.**                                                       | See [A dependency is not ready](#a-dependency-is-not-ready).                                                                                                         |
| **The App spec (.works/works.yml) has errors.**                                                       | See [The App spec has errors](#the-app-spec-has-errors).                                                                                                             |
| **Attest the app's license before deploying it.**                                                     | The owner presses **Review and confirm** on the license card.                                                                                                        |
| **The app's license doesn't allow hosting it on this target.**                                        | Choose **Your cluster**.                                                                                                                                             |
| **The cluster changed since the last Deployment.**                                                    | The owner confirms the new cluster once, with `confirmClusterChange: true` in the [deploy request](./app-runtime.md#deploying). The screen has no button for it yet. |
| **Another member saved this cluster connection, so the Work owner has to deploy once to confirm it.** | The owner presses **Deploy now** once. After that every editor can deploy.                                                                                           |
| **The credential to pull the image isn't available.**                                                 | Add a [pull token](./app-builds.md#give-your-cluster-access-to-a-private-image) on the **Builds** tab.                                                               |
| **This image can't be downloaded without credentials.**                                               | Make the published image public, or let Ever Works build it from the repository.                                                                                     |
| **The image can't be found in its registry.**                                                         | Check the image name and its digest in the App spec.                                                                                                                 |
| **A component listens on a port below 1024.**                                                         | Let the app listen on a higher port, such as 8080, and write it in the App spec.                                                                                     |
| **A component with a volume can run only one replica.**                                               | Set that component to one replica in the App spec.                                                                                                                   |
| **A scheduled call needs an auth value that isn't set.**, or the same for a job                       | Set the value the App spec names for it under **Environment**.                                                                                                       |
| **The app is paused. Resume it to deploy.**                                                           | Press **Resume**.                                                                                                                                                    |
| **Another Deployment is running.**                                                                    | Wait for it to finish.                                                                                                                                               |
| **That namespace already belongs to something else on the cluster.**                                  | Give the app its own namespace with `PUT /api/works/:id/app-target`. The screen shows the namespace and can't change it.                                             |
| **Deployments can't start yet: this instance has no isolated App cluster worker.**                    | Ask your operator to set up [the isolated worker](./app-runtime.md#the-isolated-worker). You can't solve this yourself.                                              |

## The app was deployed and does not work

Look at **History** first. **Rolled back** means that the new version did not start or did not pass its checks, and the version before it runs again. **Failed** and **Timed out** mean that the new version did not come up.

Then look at **Running now**:

1. Press **Refresh**, so you see the state of this minute.
2. Look at **Components**. A component that restarts again and again has a reason: "out of memory in the last 24 hours" means it needs more memory in the App spec.
3. Press **Logs** next to the component. After a restart, tick **Previous container** to see why the last one stopped. Secret values are hidden.
4. Look at **Smoke checks**, or press **Run smoke checks**.

| Message                                  | What to do                                                                                                            |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| **DNS doesn't point at the cluster yet** | For your own domain, create the record shown on the domain card of the **Deploy** tab. A new record can take an hour. |
| **the certificate isn't ready yet**      | Wait some minutes. If it stays, check the certificate issuer of your cluster.                                         |
| **unreachable**                          | The app does not answer. Check that it listens on the port the App spec names.                                        |
| **Can't reach your cluster**             | The app may well be running. Check the cluster and its address.                                                       |
| **Network isolation: not enforced**      | The network of your cluster ignores isolation rules, so other workloads there can reach the app and its databases.    |
| **No isolated worker is available**      | Nothing was started. Try again later. If it stays, ask your operator.                                                 |

**Roll back** runs an earlier version again without building anything. It changes the image and the App spec, and never the data. If the newer version changed the database, check that the older one can still read it.

## The original project cannot be synced

For a fork or a private copy, the **Upstream** tab says why a sync stopped.

| Message                                                   | What to do                                                                                                                                          |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Conflicts need resolving — a Task was created.**        | Press **Open the Task**. Your Agents resolve it, or you do it in the pull request.                                                                  |
| **Upstream changed 1 workflow file. Nothing was synced.** | Press **Review the changes**. A changed workflow can run with your repository's secrets, so only the owner can let it through with **Sync anyway**. |
| **Upstream changed its license**                          | Read the new license before you merge the sync pull request. You may have to confirm it again before the next Deployment.                           |
| **Upstream rewrote its history.**                         | Close the sync pull request, then press **Sync now**.                                                                                               |
| **is no longer reachable. Sync is paused.**               | The original project was deleted or made private. Your app keeps working from your own copy.                                                        |
| **GitHub rate limit reached**                             | Nothing. The sync runs again at the time shown.                                                                                                     |
| **You need admin access** to switch off its workflows     | Ask an admin of the repository to open this tab, or to give you that role.                                                                          |

## A change cannot be requested

| Message                                                         | What to do                                                                                     |
| --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| **No Agent is set up to change this App Work yet.**             | Create an Agent, for example from the App Engineer template, and assign it to the Work.        |
| **This App Work has no App spec yet.**                          | Merge its setup pull request first.                                                            |
| **Changes to apps are paused by the operator.**                 | Wait. Your Tasks and history are kept, and waiting runs start by themselves.                   |
| **Only a run on one of your computers can publish this change** | Connect a computer through [Fleet](./fleet.md). A run in the cloud keeps the change to itself. |

## Related

- [App Works](./app-works.md): creating one, the App spec, licenses and syncing.
- [Builds](./app-builds.md): reading the Builds tab.
- [Values, databases and mail for your app](./app-env-and-dependencies.md): the Environment and Dependencies cards.
- [App Builds & Deployments](./app-runtime.md): targets, the isolated worker and addresses.
- [Evolving an App Work](./app-works-evolve.md): what happens to a change after you ask for it.
