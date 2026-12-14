import React from "react";
import ReactDOM from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { demoMode } from "./api/demo";
import { HashRouter, BrowserRouter } from "react-router-dom";
import App from "./App";
import "./styles.css";

const Router = demoMode ? HashRouter : BrowserRouter;
const queryClient = new QueryClient();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <Router>
        <App />
      </Router>
    </QueryClientProvider>
  </React.StrictMode>,
);
