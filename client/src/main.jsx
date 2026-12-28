// Entry point: mounts the app into index.html.
import { createRoot } from "react-dom/client";
import "./styles.css";
import "./landing.css"; // the signed-out pages
import "./pwa.js"; // service worker and install prompt
import "./theme.js"; // follows the device when the theme is "Device"
import App from "./App.jsx";

createRoot(document.getElementById("root")).render(<App />);
