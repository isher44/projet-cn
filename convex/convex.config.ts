import { defineApp } from "convex/server";
import auth from "@convex-dev/auth/convex.config.js";
import authUsername from "@convex-dev/auth/components/username/convex.config.js";
import authPassword from "@convex-dev/auth/components/password/convex.config.js";

const app = defineApp();
app.use(auth);
app.use(authUsername, { name: "authUsername" });
app.use(authPassword, { name: "authPassword" });

export default app;
