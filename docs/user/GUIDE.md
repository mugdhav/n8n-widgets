# n8n Run Estimator: user guide

This guide is for people who use n8n. You do not need to be technical.

## What it does

It shows you, before you run a workflow:
- the **least time** one run may take, and
- the **least cost** one run may cost.

It never runs your workflow. It only reads the workflow you have open.

The numbers sit on the n8n canvas. A small bar shows the time and cost. Click it to see a list for each node.

> **Early version.** Some parts are still being built.
> - It is not in the Chrome Web Store yet, and there is no download file yet.
> - It does not read your open workflow yet. For now the bar shows demo numbers.
> - Daily price updates are not switched on yet.

## Install

You need Chrome on a computer. Other browsers based on Chrome may work. They are not tested.

**From the Chrome Web Store (coming soon)**
1. Open the extension page in the store.
2. Click **Add to Chrome**.

**From a download file (until the store version is ready)**
1. Download the zip file from the [Releases page](https://github.com/mugdhav/n8n-widgets/releases).
2. Unzip it into a folder you will keep. Do not delete the folder later.
3. In Chrome, type `chrome://extensions` in the address bar and press Enter.
4. Turn on **Developer mode** at the top right.
5. Click **Load unpacked**. Choose the unzipped folder.

**Then**
1. Log in to n8n Cloud and open a workflow.
2. Look at the bottom left of the canvas. The bar appears there.

**Update:** download the new zip, replace the folder, and click the refresh icon on the extension card.
**Remove:** on `chrome://extensions`, click **Remove**.

**What it may access:** only n8n Cloud pages (`*.app.n8n.cloud`) and Chrome's storage for your settings. Self-hosted n8n is planned. The extension will then ask your permission for your address.

## What you will see

- **The bar.** Bottom left of the canvas. It shows `⏱ ≥ 1.1s | ≥ $0.02`.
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
| Incomplete | Some node has no known price. The real total is higher. |

## Change a number

You know your setup best. You can change a value.

1. Click a node in the panel.
2. Choose where it applies: **this node**, **this workflow**, or **all nodes of that type**.
3. Type your number and click **Save**.

Click **Reset** to go back. Your numbers always win over the built-in ones.

## Where do the prices come from?

1. **Built in.** The extension comes with a price list. It works right away. You do not set up anything.
2. **Updates.** About once a day, the extension looks for a newer price list at `www.vmugdha.in/n8n-estimator/pricing/v1.json`. If it finds one, it uses it. If the site is down, it keeps the last list. The newest list always wins.
3. **Yours.** Prices you type in always win.

The daily update does not send your workflows or any personal data. It only asks for the list.

These are list prices. Each price shows its source and date.

## Your privacy

- Your workflow stays in your browser.
- Your edited numbers are saved in Chrome. If Chrome sync is on, they sync with your Google account.
- The extension does not read your passwords or keys.
- The only outside request is the daily price list. The site owner can see the usual web request, such as your IP address.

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
