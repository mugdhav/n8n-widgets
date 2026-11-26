// Author: Mugdha Vairagade
import { render } from "preact";
import { App } from "./App";
import "./playground.css";

const root = document.getElementById("app");
if (root) render(<App />, root);
