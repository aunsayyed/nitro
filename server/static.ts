import express, { type Express } from "express";
import fs from "fs";
import path from "path";
import { applyHaulVinMeta } from "./portalMeta";

export function serveStatic(app: Express) {
  const distPath = path.resolve(__dirname, "public");
  if (!fs.existsSync(distPath)) {
    throw new Error(
      `Could not find the build directory: ${distPath}, make sure to build the client first`,
    );
  }

  app.use(express.static(distPath));

  app.use("*", (req, res) => {
    const indexPath = path.resolve(distPath, "index.html");
    const host = req.hostname || req.headers.host || "";
    if (host.includes("haul.vin")) {
      let html = fs.readFileSync(indexPath, "utf-8");
      html = applyHaulVinMeta(html);
      res.status(200).set({
        "Content-Type": "text/html",
        "Cache-Control": "no-cache, no-store, must-revalidate",
        "Pragma": "no-cache",
        "Expires": "0",
      }).end(html);
    } else {
      res.sendFile(indexPath);
    }
  });
}
