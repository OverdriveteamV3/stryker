import "../app/globals.css";
import { createRoot } from "react-dom/client";
import Home from "../app/page";

const root = document.getElementById("root");
if (!root) throw new Error("Missing root");
createRoot(root).render(<Home />);
