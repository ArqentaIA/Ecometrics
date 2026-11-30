import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";

// Load the font from the document, not a remote CSS @import resolved by Vite.
const fontLink = document.createElement("link");
fontLink.rel = "stylesheet";
fontLink.href = "https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Inter:wght@300;400;500;600;700&display=swap";
document.head.appendChild(fontLink);

const root = document.getElementById("root");
if (root) createRoot(root).render(<App />);
