---
id: task-templates
title: Task Templates
sidebar_label: Task Templates
---

# Task Templates

A template saves you typing the same [Task](./tasks.md) again. There are two kinds: one fills in the form for a single Task, the other, a workflow template, creates a whole tree of sub-tasks at once.

## Starting from a template

`/tasks/templates` lists pre-built Task shapes. **Use template** lands you on `/tasks/new?from=<slug>` with the title, description and the template's tags pre-filled into Labels (which counts as "touched", so the title no longer drives them). The form shows a notice whenever it was pre-filled from a URL — read the content before creating.

## Building a task tree from a workflow template

That catalog produces **one** Task. The other kind of template produces a whole tree.

`/tasks/new` opens on **Blank task**; the second radio, **From template**, swaps the form over to a _workflow_ template — a named, ordered list of steps that expands into a parent Task plus one sub-task per step, in a single transaction.

1. Go to `/tasks/new` and click **From template**. The template list loads on that first switch, so the blank path never pays for the round-trip.
2. Pick one in the **Workflow template** dropdown. Each option reads `<name> — <n> steps`.
3. Optionally set a **Branch name** (`feat/my-feature`, up to 200 characters) — it is stamped on the parent Task.
4. Fill **Feature name** and **Feature description** — the same two inputs the blank form calls Title and Description — and pick a **Work** if the tree should be filed under one.
5. **Create workflow** expands the tree and lands you on the parent Task's detail page.

Under the dropdown, **Will create a parent Task plus N sub-tasks** previews the steps in order and marks each one carrying an _approval_ gate. **Who does what** shows beside each step the Agent that gets it, and you can choose another one, or **Nobody yet**, before you start.

A step gets, in this order:

1. The Agent you choose here.
2. The Agent the step names itself.
3. Your own Agent made from the [ready-made Agent](./agents.md#ready-made-agents) the step is written for: one of the same Work, Mission or Idea first, then one for your whole Workspace, the oldest first. A paused Agent is taken only when there is no other, and the page says that it is paused.

Where you have no such Agent, **Add Planner** (or whichever the step is written for) makes it as a draft and puts it on the step. Otherwise the step stays open, and you can assign somebody later. An Agent you made before the platform kept where it came from is not found by itself: choose it in the list.

What each step turns into:

| The step carries         | The created sub-task gets                                                                                                      |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| A **prompt**             | Your feature description, then an `## Agent prompt` heading holding the step's prompt — which is what the Agent actually reads |
| A **`dependsOn`** entry  | A blocker row pointing at that step's sub-task, so this step cannot reach In progress or Done while the one it needs is open   |
| An **Agent** (see above) | An Agent assignee row — the kind of assignment no other screen creates                                                         |
| **`requiresApproval`**   | An approver row for you, plus _require all approvers_, so the step cannot reach Done unapproved                                |

Parent and children are all created in **To do** (not Backlog), at **P2** unless the caller sends another priority, carrying the template's labels and the Work / Mission / Idea you chose on the form. The parent's description records `Instantiated from template: <name> (<slug>)`.

Your workflow templates live under **My workflows**, at the top of `/tasks/templates` and above the single-Task catalog. Each card lists the steps in order, flags the ones that require approval, names who does each step when you start it now (or **Nobody yet**, with the ready-made Agent it is written for), and carries **Edit** and a delete button — deleting a template keeps every Task already created from it. The first time that list is ever read, the platform seeds one for you: **Compound Engineering Workflow** (`compound-engineering-workflow`), nine steps — _Write spec → Plan implementation → Plan review → Revise plan from review → Implement → AI review → Apply review fixes → Update wiki → Review & Deploy_, the last one deliberately a human step with no agent.

### Writing your own workflow

**New workflow** above the list opens a form, and **Edit** on a card opens the same form with that template in it. A workflow has a name, an optional description, optional labels (separated with commas) and 1 to 30 steps.

Each step has a **Title**, **Instructions** (what the Agent reads), an **Agent**, a switch **Needs my approval**, and **Starts after**: the steps that have to be done first. A new step starts after the one above it, and you can choose any other earlier step, or none so it starts right away. The arrows move a step, and the buttons next to them copy or remove it. When you move a step past the one it waits for, the two also change places in the order of work. When you remove a step, whatever waited for it now waits for what the removed step waited for.

Saving replaces the list of steps. A step can carry settings that this form only shows, not edits: its own Work, additional repositories and a suggested Agent template. They are kept as they are, and the form lets you take away the first two. When something a step uses is gone (an Agent, a Work, a repository), nothing is saved, and the step says what to change.

The same is available through the API:

| Endpoint                                   | What it does                                                                                                                                                                                                                  |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/task-templates`                  | Your templates with their steps embedded. Seeds the default template on your first call.                                                                                                                                      |
| `POST /api/task-templates`                 | Create one: `name`, optional `slug` / `description` / `labels`, and **1–30** `steps`.                                                                                                                                         |
| `PATCH /api/task-templates/:id`            | Update. A supplied `steps` array **replaces** the step list wholesale.                                                                                                                                                        |
| `DELETE /api/task-templates/:id`           | Delete the template. Tasks already instantiated from it are untouched.                                                                                                                                                        |
| `POST /api/task-templates/:id/instantiate` | The expansion above: `title`, plus optional `description`, `workId`, `missionId`, `ideaId`, `branchName`, `priority`, and `agents`: who does which step, by position (`{ "0": "<agent id>", "2": null }`, `null` for nobody). |
| `GET /api/task-templates/step-agents`      | Who does each step of your templates when they start now. Optional `workId`, `missionId`, `ideaId`: where they start.                                                                                                         |

A step that depends on a position which does not exist, on itself, or on a cycle is rejected at write time — so a stored template is always one that can actually expand.

A refusal of one step also carries a `code` (`task_template_step_agent`, `task_template_step_work`, `task_template_step_repository`) and the 0-based position of the `step`. A slug that is taken answers `409` with the code `task_template_slug_taken`.

:::note Saved workflow _graphs_ are a separate feature
`/api/workflows` stores executable graphs — nodes, edges, `llm_decide` branches, `agent.delegate` steps — validated on every write so a saved graph is a runnable one. `POST /api/workflows/:id/run` answers **202** with a run id and does not wait (a large graph walks for far longer than any HTTP timeout); poll `GET /api/workflows/runs/:runId` for the trace, or `GET /api/workflows/:id/runs` for history. Graphs are written through the API; the **Workflows** page of the Catalog (`/catalog/workflows`) lists them, runs them and shows the trace of every run. Agents can run or check an inline graph through their `run_workflow_graph` / `validate_workflow_graph` tools. Graphs are not Task templates.

A step of the kind `agent.delegate` gives work to an Agent. `config.objective` says what to do and `config.agentId` says which Agent does it. A workflow whose step names no Agent, or one you cannot use, is not saved: the API answers **400** with the name of the step (_Step “Write the summary” gives work to an Agent. Choose which one._). On the page of a workflow you can choose the Agents of its steps. When the step runs, its Agent gets a Task and works with its own permissions; `config.allowedTools` can only take tools away. The step waits 5 minutes for the Agent, or as long as `config.maxDurationMs` says, up to 10 minutes. One run can have five such steps. If the Agent is paused, archived, gone or belongs to another Work by then, the step fails and says so. The other kinds of steps create no Task.

**Stop** on that page, or `POST /api/workflows/runs/:runId/cancel`, ends a run that waits or runs. A waiting run never starts. A running one starts no further step and asks no further AI question; the steps it finished stay in its trace, and the page says how far it came (_Stopped after step 3 of 12_). A run that had already ended answers **409** and stays as it was. While a run is going on, every finished step is in the trace at once.
:::

## A template step can live in another repository

Instantiating a template normally files the parent Task and every sub-task against the same Work. A
step may instead name its **own Work** and its **own extra repositories**, so one template expresses
"write the spec in the platform, update the docs in the website, publish the announcement in the
marketing repo". A step that names neither inherits the tree's Work, which is what every template
written before this did.

Both are checked against you — the person instantiating — twice: when the template is saved, and again
when it is instantiated. A step naming a Work you do not own, or a repository connection that has since
been disabled, **refuses the whole instantiation** and names the step. It never quietly falls back to
the parent's Work: a sub-task silently re-homed onto another repository files work, and pushes
branches, in the wrong place.

Extra repositories on a step obey exactly the rules a Task's own extra repositories obey — the
connection must be yours and enabled, mount directories must be single safe names and unique, and a
Task mounts at most eight of them.

## Related

- [Tasks](./tasks.md): creating, running and following the Tasks a template makes.
- [Recurring Tasks](./recurring-tasks.md): a Task that repeats on a schedule.
- [Agents](./agents.md): what works on the steps you hand to one.
- API reference: [Tasks API](../api/tasks.md).
