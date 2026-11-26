// Author: Mugdha Vairagade
// Options page placeholder. The floor/price table editor (search, source badges,
// reset to default, JSON import/export) lands in W3-D.
import { render } from "preact";

function Options() {
  return (
    <main>
      <h1>n8n Run Estimator</h1>
      <p>Settings for the floor and price tables will appear here. Nothing leaves your browser.</p>
    </main>
  );
}

const root = document.getElementById("app");
if (root) render(<Options />, root);
