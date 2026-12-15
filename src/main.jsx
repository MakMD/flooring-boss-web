// src/main.jsx

import React from "react";
import ReactDOM from "react-dom/client";
import { installDiagnostics } from "./utils/diagnostics.js";
import { supabase } from "./supabaseClient";
import App from "./components/App/App";
import "../index.css";

const dispose = installDiagnostics(supabase);
if (import.meta.hot) import.meta.hot.dispose(dispose);

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
