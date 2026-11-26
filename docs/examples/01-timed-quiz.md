# Example 1: Timed email-verified quiz

Author: Mugdha Vairagade

Original template: [Run a timed email-verified quiz with n8n forms, SMTP and data tables](https://n8n.io/workflows/20409-run-a-timed-email-verified-quiz-with-n8n-forms-smtp-and-data-tables/) (template 20409), by Mugdha Vairagade.

Fixture: `fixtures/templates/20409-timed-quiz.json`. This is the original workflow, copied verbatim.

## What the workflow does

A participant opens an entry form and asks for a quiz. The workflow checks data tables for earlier attempts, then emails a one-time code over SMTP. The participant types the code into a form page, takes a timed quiz on a second form page, and sees a result page.

A separate manual trigger creates the two data tables once. That chain is setup only.

## Node table

The numbers come from running the real engine with the shipped defaults (seed floors and the bundled pricing table). Time is in seconds. Cost is in USD.

The rule column shows the time rule, then the cost rule.

| Node | Type | Rule (time / cost) | Time (s) | Cost (USD) |
|---|---|---|---|---|
| Entry Form1 | formTrigger | fixed / free | 0 | $0 |
| Prepare Entry | code | fixed / free | 0.005 to 0.100 | $0 |
| Get Results | dataTable | fixed / free | 0.005 to 0.500 | $0 |
| Get Codes | dataTable | fixed / free | 0.005 to 0.500 | $0 |
| Get Hour Codes | dataTable | fixed / free | 0.005 to 0.500 | $0 |
| Check Request | code | fixed / free | 0.005 to 0.100 | $0 |
| Send Code? | if | fixed / free | 0.001 to 0.005 | $0 |
| Send Code Email | emailSend (SMTP) | fixed / plan-based | 0.3 to 10.0 | plan-based |
| Log Code | dataTable | fixed / free | 0.005 to 0.500 | $0 |
| Send Failed | code | fixed / free | 0.005 to 0.100 | $0 |
| Rejected? | if | fixed / free | 0.001 to 0.005 | $0 |
| Code Form | form (page) | fromParam / free | 0 to ∞ | $0 |
| Get Codes Fresh | dataTable | fixed / free | 0.005 to 0.500 | $0 |
| Get Results Fresh | dataTable | fixed / free | 0.005 to 0.500 | $0 |
| Verify Code | code | fixed / free | 0.005 to 0.100 | $0 |
| Has Code Row? | if | fixed / free | 0.001 to 0.005 | $0 |
| Update Code Row | dataTable | fixed / free | 0.005 to 0.500 | $0 |
| Code OK? | if | fixed / free | 0.001 to 0.005 | $0 |
| Start Participant | dataTable | fixed / free | 0.005 to 0.500 | $0 |
| Get Questions1 | dataTable | fixed / free | 0.005 to 0.500 | $0 |
| Pick Questions1 | code | fixed / free | 0.005 to 0.100 | $0 |
| Quiz Form1 | wait (form resume) | fromParam / free | 0 to ∞ | $0 |
| Score Answers1 | code | fixed / free | 0.005 to 0.100 | $0 |
| Save Result1 | dataTable | fixed / free | 0.005 to 0.500 | $0 |
| Page Waiting? | if | fixed / free | 0.001 to 0.005 | $0 |
| Result Form1 | form (completion) | fromParam / free | 0.001 to 0.050 | $0 |
| Can Retry? | if | fixed / free | 0.001 to 0.005 | $0 |
| Retry Notice | code | fixed / free | 0.005 to 0.100 | $0 |
| Verify Error | code | fixed / free | 0.005 to 0.100 | $0 |
| Error Page | form (completion) | fromParam / free | 0.001 to 0.050 | $0 |
| Run Once To Create Tables | manualTrigger | fixed / free | not counted | not counted |
| Create quiz_codes | dataTable | fixed / free | not counted | not counted |
| Create quiz_results | dataTable | fixed / free | not counted | not counted |

The 8 sticky notes are ignored.

## Totals

| | Min | Max |
|---|---|---|
| Time | 0.028 s (the panel shows `0.0s`) | ∞ |
| Cost | $0 | $0, with one plan-based node |

- **Critical path (max):** Entry Form1 → Prepare Entry → Get Results → Get Codes → Get Hour Codes → Check Request → Send Code? → Send Code Email → Log Code → Code Form → Get Codes Fresh → Get Results Fresh → Verify Code → Code OK? → Start Participant → Get Questions1 → Pick Questions1 → Quiz Form1 → Score Answers1 → Save Result1 → Page Waiting? → Result Form1.
- **Min path:** Entry Form1 → Prepare Entry → Get Results → Get Codes → Get Hour Codes → Check Request → Send Code? → Rejected? → Error Page. This is the "request rejected" branch. No email is sent, and nobody has to fill in a form.

Every priced part of this workflow costs $0, so the cost path tells you nothing here. The only open cost is the SMTP plan.

`Retry Notice` wires back to `Code Form`. This is a retry loop without a Loop node. The engine removes the back-edge and counts that branch once.

## Flags and why they appear

- **Human-in-the-loop.** `Code Form` is a form page. `Quiz Form1` is a Wait node that resumes on a form. Both wait for a person, so their max is ∞, and so is the workflow max. The min is 0 for each, because a person could answer at once.
- **Wait exact: does not apply.** `Quiz Form1` is a Wait node, but it waits for a form, not for a fixed time. A Wait set to "After time interval" (for example 30 seconds) would show an exact value of `30.0s`.
- **Expression in the wait limit.** `Quiz Form1` has a time limit, but the limit is an expression (`resumeAmount`). The engine cannot read it without running the workflow. So the max stays ∞, and the node gets a "set a value" prompt.
- **Plan-based.** `Send Code Email` uses your own SMTP provider. The price depends on your provider's plan. The panel shows "plan-based", never "$0".
- **Manual-only chain ignored.** `Run Once To Create Tables` is a manual trigger. It only runs when you click it in the editor. The form trigger is the real start, so the manual chain is listed with the note "manual-only chain (editor runs only)" and left out of the totals.
- **Static text only:** none. There is no LLM node.
- **Unknown host:** none. There is no HTTP Request node.

## How to change a value from the panel

1. Click a row in the **PER NODE** list, for example `Quiz Form1`.
2. Choose the scope:
   - **This node** changes only this node.
   - **This workflow** changes every node of this type in this workflow.
   - **All of type** changes every node of this type in all workflows.
3. Type the new value. For example, set `Quiz Form1` to the quiz length you use. The box takes milliseconds, and the panel shows seconds.
4. Click **Save**. Click **Reset** to go back to the default.

On the **Cost** tab, the same box edits the price, with its unit. For `Send Code Email`, you can enter what one email costs on your SMTP plan.

**Tip on assumed items.** This workflow has no Loop node, so the **Loops** tile shows `none`. In a workflow with a Loop Over Items node and no pinned data, the engine assumes 1 item. The tile then shows `×N (assumed)`. Pin sample data on the trigger, or set the assumed item count (the playground has an "Assumed items" box), to get a closer number.

## Canvas view

![Canvas view](./img/1-canvas.png)

(screenshot added after end-to-end testing)

## Read this first

- The time values are seed floors. They are assumptions, not measurements. Change them in the panel when you know your own numbers.
- On n8n Cloud, each run also counts against your plan's executions. That per-execution floor depends on your plan, so it is not included above. n8n prices plans in EUR. When the floor is shown, it is converted to USD and marked with `*`.
- These are estimates, not bills.
