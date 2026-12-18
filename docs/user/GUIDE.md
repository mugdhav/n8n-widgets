# Cost & Time Widget for n8n: user guide

This guide is for people who use n8n. You do not need to be technical.

## What it does

It shows you, before you run a workflow:
- the **least time** one run may take, and
- the **least cost** one run may cost.

It never runs your workflow. It only reads the workflow you have open.

The numbers sit on the n8n canvas. A small bar shows the time and cost. Click it to see a list for each node.

<img src="../assets/WidgetOnBlankCanvas.png" alt="The widget bar on a blank n8n canvas" width="621">

<img src="../assets/WidgetOnExistingWorkflow.png" alt="The widget bar on an existing n8n workflow" width="997">

> **Early version.** It is not in the Chrome Web Store yet.

## Install

You need Chrome on a computer. Other browsers based on Chrome may work. They are not tested.

**From the Chrome Web Store (coming soon)**
1. Open the extension page in the store.
2. Click **Add to Chrome**.

**From a download file (until the store version is ready)**
1. Open the **[releases page](https://github.com/mugdhav/n8n-widgets/releases)**. Under the newest release, open **Assets** and download `n8n-run-estimator.zip`.
2. Unzip it into a folder you will keep. Do not delete the folder later.
3. In Chrome, type `chrome://extensions` in the address bar and press Enter.
4. Turn on **Developer mode** at the top right.
5. Click **Load unpacked**. Choose the unzipped folder.
   The widget now appears among your Chrome extensions.

   <img src="../assets/WidgetExtension.png" alt="The widget in the Chrome extensions menu" width="316">
6. Log in to n8n Cloud and open a workflow.
7. Look at the bottom left of the canvas. The bar appears there.

   ![The widget bar at the bottom left of the canvas](../assets/BarExampleIncomplete.png)

## Update 
Repeat the download and unzip steps into the same folder, then click the refresh icon on the extension card.

## Uninstall / Remove
On `chrome://extensions`, click **Remove**.

## What does it access
Only n8n Cloud pages (`*.app.n8n.cloud`) and Chrome's storage for your settings.
**Note:** Self-hosted n8n is planned. The extension will then ask your permission for your address.

## What you will see

- **The bar.** Bottom left of the canvas. It shows something like this:

  ![The bar with a complete estimate](../assets/BarExampleComplete.png)

  or

  ![The bar with an incomplete estimate](../assets/BarExampleIncomplete.png)

- **The panel.** Click the bar. A card called "Run estimate" opens.
  - The **Time** and **Cost** tabs switch the view.
  - **Minimum** is the fastest or cheapest a run can be.
  - **Maximum** is the slowest or dearest a run can be.
  - **Per node** lists each node and its share.

## How to read the numbers

| You see | It means |
|---|---|
| `≥ 5.0s` | At least 5 seconds. A real run may take longer. |
| `∞` | The workflow waits for a person, for example a form. There is no fixed top. |
| `$0.0016` | Cost in US dollars. |
| `*` and orange text | The price was converted from another currency, such as euros. Hover to see the rate. |
| Plan-based | The price depends on your plan. It is never shown as $0. |
| Incomplete<br><img src="../assets/incomplete.png" alt="An incomplete estimate"> | Some node has no known price. The real total is higher. |

## Change a number

You know your setup best. You can change a value.

1. Click a node in the panel.
2. Choose where it applies: **this node**, **this workflow**, or **all nodes of that type**.
3. Type your number and click **Save**.

Click **Reset** to go back. Your numbers always win over the built-in ones.

## Where do the prices come from?

1. **Built in.** The extension comes with a price list. It works right away. You do not set up anything.
2. **New versions.** When prices change, a new version of the extension carries the new list. Each price shows its date.
3. **Yours.** Prices you type in always win.

These are list prices. Each price shows its source and date.

## Your privacy

- Your workflow stays in your browser.
- The extension makes no requests to outside sites.
- Your edited numbers are saved in Chrome. If Chrome sync is on, they sync with your Google account.
- The extension does not read your saved credentials.
- Details: [Privacy](../../PRIVACY.md).

## Good to know

- **It is an estimate, not a bill.** Your provider's invoice is the real number.
- Time values start from guesses. They are not measurements yet.
- It works on n8n Cloud. Self-hosted n8n is planned.
- Tested n8n versions are listed in [the developer notes](../developer/TESTED_VERSIONS.md).

## See it on real workflows

- [Timed email-verified quiz](../examples/01-timed-quiz.md)
- [Landing page review with OpenAI](../examples/02-landing-page-openai.md)
- [Email header IP reputation check](../examples/03-email-header-ip-reputation.md)

## Need help?

Open an issue on GitHub: https://github.com/mugdhav/n8n-widgets/issues
Or write to contact@vmugdha.in.
