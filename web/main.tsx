import { siteHref } from "./layout/navigation";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { DashboardApp } from "./DashboardApp";
import { ToastViewport } from "./components/common/toast";
import "./styles/tailwind.css";

createRoot(document.getElementById("root")!).render(
  <BrowserRouter basename={siteHref}>
    <DashboardApp />
    <ToastViewport />
  </BrowserRouter>,
);
