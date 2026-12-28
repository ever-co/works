---
id: app-env-and-dependencies
title: 'Values, Databases and Mail for Your App'
sidebar_label: Values & Dependencies
description: Set the environment values an App Work needs, import a .env file, rotate a generated secret, and connect the database, cache, file storage and mail server the app depends on.
---

# Values, databases and mail for your app

Marie's app will not deploy. The **Deploy** tab says "Some required env values aren't set yet." She scrolls to **Environment**, finds one row marked **Required — not set**, presses **Set value**, pastes her key and saves. The next Deployment starts.

Both cards on this page are on the **Deploy** tab of an [App Work](./app-works.md): **Environment** for the values, **Dependencies** for the databases, caches, file storage and mail.

:::info Preview
App Works are a preview and off by default. Which values and dependencies an app has is decided by its [App spec](./app-works.md#the-app-spec). A name the App spec does not declare cannot be set here.
:::

## Where each value comes from

| The row says             | Meaning                                                                                                      |
| ------------------------ | ------------------------------------------------------------------------------------------------------------ |
| **Set**                  | Someone typed or imported a value.                                                                           |
| **Not set**              | No value. The app does not require it.                                                                       |
| **Required — not set**   | The app cannot be deployed until you set it.                                                                 |
| **From the App spec**    | A fixed value written in the App spec.                                                                       |
| **Injected by Postgres** | The value comes from a dependency, for example the address of the database. The row names the dependency.    |
| **Generated**            | Ever Works made the value once, for example a session secret. You replace it with **Rotate**, never by hand. |

Each row also says whether the value is a **Secret** and whether the build, the running app or both use it. A secret is stored encrypted and never shown again. You only see that it is set.

## Set a value

1. Open the App Work's **Deploy** tab and find the value under **Environment**.
2. Press **Set value**, or **Edit** when there is one already.
3. Type the value and press **Save**.

A build that waits for a value has a shortcut: **Set it** on the build opens this place with the first missing value ready to be typed. The card lists the others.

You need edit access. **Remove value** clears what you typed, and the row follows the App spec again. You can also give a value for a name a dependency normally provides, for example your own mail server's address. Yours then wins.

What happens next depends on who uses the value:

- **The running app.** When a version is live, Ever Works deploys it again with the new value, about 30 seconds after the first change. Everything you save in those 30 seconds goes into the same Deployment. When automatic deployments are off for the app, press **Deploy now** yourself.
- **The build.** The value is passed to the next Build. A Build you started that was waiting for this value starts by itself. Otherwise press **Start build** on the **Builds** tab.

## Import a .env file

Press **Import .env**, paste the contents or pick the file, then press **Preview changes**. The preview lists each line by name and says what would happen: added, replaced, removed, skipped or refused. No value appears in it.

- Only names the App spec declares are imported. When the file names others, remove those lines and preview again.
- A line with an empty value removes the stored one.
- When the same name is there twice, the last line counts.
- Generated values are never overwritten.
- A file can hold up to 64 KB and 500 lines. Import a longer one in parts.

## Rotate a generated value

**Rotate** makes a fresh value. You type the name to confirm, because some changes cannot be undone: data the app encrypted with the old value may become unreadable, and people who are signed in may have to sign in again. When a version is live, Ever Works deploys it again with the new value about 30 seconds later, as after any other change. You can rotate up to 10 times an hour.

## Limits for values

- A name starts with a letter or `_` and uses capital letters, digits and `_`. Names that start with `EVER_WORKS_` are reserved.
- One value holds up to 64 KB. An app holds up to 300 values and 1 MB in total.
- When the App spec gives a length or a pattern for a value, a value that does not match is refused with the reason.

## Databases, caches, files and mail

An app that needs a database says so in its App spec, and the **Dependencies** card shows one row for it. On your own cluster, Ever Works sets it up in the app's own namespace before the app starts:

| Dependency         | What you get on your cluster                                   | Default size |
| ------------------ | -------------------------------------------------------------- | ------------ |
| **Postgres**       | One database server                                            | 10 GiB       |
| **Redis**          | One cache server                                               | 1 GiB        |
| **Object storage** | One storage server with the buckets the App spec names         | 20 GiB       |
| **SMTP mail**      | A test mailbox that keeps every message and sends none onwards | None         |

:::warning No automatic backups
A dependency on your cluster is a single server with one volume. Ever Works makes no backup of it. If the volume is lost, the data is gone, so back it up yourself before you keep anything important in it.
:::

**Mail needs your own server.** Until you give one, the app's messages stay in the test mailbox and reach nobody. Press **Configure** on **SMTP mail** and enter the host, the port, the user, the password and the sender address.

**Configure** also sets the size of a volume. A volume can grow and never shrink, and growing works only when the storage class of your cluster allows it. **Save and provision** starts a new attempt.

### What a dependency's status means

| Status                                         | Meaning                                                                                                   |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| **Pending**, **Provisioning**                  | It is being set up. Postgres and object storage get up to 10 minutes, Redis 5.                            |
| **Ready**                                      | The app can use it.                                                                                       |
| **Needs your settings**                        | Press **Configure** and fill in what is missing.                                                          |
| **Degraded**                                   | It exists and has a problem. The row says which.                                                          |
| **Failed**                                     | The attempts are used up, or the reason will not go away by itself. Fix the reason, then press **Retry**. |
| **Kept — no longer managed**                   | You moved the app to another target. The old data is still where it was.                                  |
| **No longer used by the App spec — data kept** | The App spec stopped asking for it. Nothing was deleted.                                                  |

The reasons and what to do about each are on [When something goes wrong with an app](./app-works-trouble.md#a-dependency-is-not-ready).

### Delete a dependency's data

**Delete data** destroys the volume and everything on it. Only the Work's owner can do it, signed in to Ever Works, after typing the app's short name. It cannot be undone. Nothing else on this page deletes data: neither a retry, nor a change of target, nor a new App spec.

## Related

- [App Builds & Deployments](./app-runtime.md): targets, Deployments and addresses.
- [Builds](./app-builds.md): what a build value does.
- [When something goes wrong with an app](./app-works-trouble.md): every message and what to do next.
- [works.yml schema](../agent-services/works-yml-schema.md#app): how an App spec declares `env` and `dependencies`.
