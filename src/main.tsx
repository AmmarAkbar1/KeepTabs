import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import Home from "./pages/Home";
import LogIn from "./pages/LogIn";
import Partner from "./pages/Partner";
import Register from "./pages/Register";
import ResetPassword from "./pages/ResetPassword";
import { createBrowserRouter, RouterProvider } from "react-router";
import { ErrorBoundary } from "./components/ErrorBoundary";
import "./index.css";

let router = createBrowserRouter([
  {
    element: <App />,
    children: [
      { path: "/", element: <Home /> },
      { path: "/login", element: <LogIn /> },
      { path: "/partner", element: <Partner /> },
      { path: "/partner/:partnerId", element: <Partner /> },
      { path: "/register", element: <Register /> },
      { path: "/reset-password", element: <ResetPassword /> },
    ],
  },
]);

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <ErrorBoundary>
      <RouterProvider router={router} />
    </ErrorBoundary>
  </React.StrictMode>,
);
