import React, { StrictMode } from "react";
import { render } from "react-dom";
import CodemonGame from "./game/CodemonGame";
import "./index.css";

// Laid out like a CSC Game Channel page, so the game can be tried the way it
// will appear on the site.
render(
  <StrictMode>
    <main className="page">
      <h1>Codemon</h1>
      <p>A creature-collecting adventure across the University of Waterloo campus.</p>
      <CodemonGame />
    </main>
  </StrictMode>,
  document.getElementById("root")
);
