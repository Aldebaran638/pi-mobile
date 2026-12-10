import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles/tokens.css";
import "./styles/reset.css";
import {bootTheme} from "./theme/themeEngine";
import {startRuntime} from "./store/runtime";
import {bootPwa} from "./transport/pwa";

bootTheme();
startRuntime();
bootPwa(window);

const root = document.getElementById("root");
if (!root) throw new Error("Missing React mount point: #root");

createRoot(root).render(<StrictMode><App /></StrictMode>);
