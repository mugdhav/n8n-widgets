# Privacy

Cost & Time Widget for n8n works entirely in your browser. It sends nothing to the author or to anyone else, and has no analytics or tracking.

## What it reads

On n8n Cloud pages (`*.app.n8n.cloud`), it reads the workflow open in the editor:

- node names, types, versions, settings and connections
- the type and name of each credential, not its secret
- how many items are pinned to a node, not their contents

Setting values that look like secrets are blanked before the estimator uses them. This check goes by pattern, so it may not catch every secret you type into a node.

## What it stores

In Chrome's extension storage:

- numbers you edit, with the workspace address, workflow ID, node type or node name they apply to
- display preferences

Edited numbers use Chrome's synced storage. If Chrome sync is on, Google syncs them across your browsers.

## Permissions

- `storage`: to save the items above.
- `*.app.n8n.cloud`: to show the estimate on your n8n canvas.
- Other `https://` sites (optional): declared for planned self-hosted support. It is not granted when you install.

## Removing your data

Remove the extension on `chrome://extensions`.

## Contact

contact@vmugdha.in
