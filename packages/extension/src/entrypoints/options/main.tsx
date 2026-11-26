// Author: Mugdha Vairagade
// Options page entry: floor and price table editor per n8n workspace.
import { render } from "preact";
import { z } from "zod";
import { createOverrideStore } from "../../storage";
import { chromeBackend } from "../../storage/chrome";
import { Options } from "./Options";
import "./options.css";

// MV3 pages forbid eval: keep zod from probing `new Function` (and logging CSP errors).
z.config({ jitless: true });

const root =document.getElementById("app");
if (root) render(<Options store={createOverrideStore(chromeBackend())} />, root);
