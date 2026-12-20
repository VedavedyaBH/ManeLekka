// Entry point: mounts the app into index.html.
import { createRoot } from "react-dom/client";
import "./styles.css";
import "./pwa.js"; // service worker and install prompt
import App from "./App.jsx";

createRoot(document.getElementById("root")).render(<App />);
