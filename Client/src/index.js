import React from "react";
import ReactDom from "react-dom/client";

import App from "./Components/App";

const rootElement = document.getElementById("root");
const root = ReactDom.createRoot(rootElement);

root.render(<App />);
