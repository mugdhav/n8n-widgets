// Author: Mugdha Vairagade
// Example workflows bundled at build time from fixtures/synthetic and fixtures/templates.
// Missing or empty folders just yield no examples. `*.expected.json` files are skipped.

const modules = import.meta.glob<unknown>(
  [
    "../../../fixtures/synthetic/*.json",
    "../../../fixtures/templates/*.json",
    "!../../../fixtures/**/*.expected.json",
  ],
  { import: "default" },
);

export interface Example {
  id: string;
  label: string;
  load: () => Promise<unknown>;
}

export const EXAMPLES: Example[] = Object.entries(modules)
  .map(([path, load]) => {
    const m = /fixtures\/([^/]+)\/([^/]+)\.json$/.exec(path);
    return { id: path, label: m ? `${m[1]} / ${m[2]}` : path, load };
  })
  .sort((a, b) => a.label.localeCompare(b.label));
