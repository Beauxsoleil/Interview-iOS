import React from "react";
import ReactDOM from "react-dom/client";
import { HashRouter, Navigate, Route, Routes } from "react-router-dom";
import "./index.css";
import App from "./App.jsx";
import InterviewListPage from "./components/InterviewListPage.jsx";
import InterviewDetailPage from "./components/InterviewDetailPage.jsx";

// HashRouter: the app is served from the app bundle (capacitor:// scheme),
// so history-based routing has no server to fall back to.
ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <HashRouter>
      <Routes>
        <Route path="/" element={<App />}>
          <Route index element={<InterviewListPage />} />
          <Route path="interviews/:id" element={<InterviewDetailPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </HashRouter>
  </React.StrictMode>,
);
