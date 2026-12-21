/** Shared by the read-only workspace and the public review walkthrough. */
export const RATE_LIMIT_DIFF = `diff --git a/src/middleware/rateLimit.ts b/src/middleware/rateLimit.ts
new file mode 100644
--- /dev/null
+++ b/src/middleware/rateLimit.ts
@@ -0,0 +1,20 @@
+import type { Handler } from "../http";
+
+/** A fixed window per account: limit requests every windowMs. */
+export function rateLimit({ limit, windowMs }: { limit: number; windowMs: number }): Handler {
+  const windows = new Map<string, { count: number; resetAt: number }>();
+  return (req, res, next) => {
+    const now = Date.now();
+    const window = windows.get(req.account.id);
+    if (!window || window.resetAt <= now) {
+      windows.set(req.account.id, { count: 1, resetAt: now + windowMs });
+      return next();
+    }
+    if (window.count >= limit) {
+      res.set("Retry-After", String(Math.ceil((window.resetAt - now) / 1000)));
+      return res.status(429).json({ error: "rate_limited" });
+    }
+    window.count += 1;
+    next();
+  };
+}
diff --git a/src/routes/checkout.ts b/src/routes/checkout.ts
--- a/src/routes/checkout.ts
+++ b/src/routes/checkout.ts
@@ -1,10 +1,12 @@
 import { Router } from "../http";
 import { requireAccount } from "../middleware/auth";
+import { rateLimit } from "../middleware/rateLimit";
 import { createPaymentIntent } from "../payments";

 export const checkout = Router();
+const perAccount = rateLimit({ limit: 10, windowMs: 60_000 });

-checkout.post("/checkout", requireAccount, async (req, res) => {
+checkout.post("/checkout", requireAccount, perAccount, async (req, res) => {
   const intent = await createPaymentIntent(req.account, req.body.cart);
   res.status(201).json({ id: intent.id, status: intent.status });
 });
diff --git a/test/rateLimit.test.ts b/test/rateLimit.test.ts
new file mode 100644
--- /dev/null
+++ b/test/rateLimit.test.ts
@@ -0,0 +1,16 @@
+import { test } from "node:test";
+import assert from "node:assert/strict";
+import { client } from "./helpers";
+
+test("checkout accepts 10 requests a minute per account", async () => {
+  const account = client.as("acct_test_1");
+  for (let i = 0; i < 10; i++) assert.equal((await account.post("/checkout")).status, 201);
+});
+
+test("the 11th request gets a 429 with Retry-After", async () => {
+  const account = client.as("acct_test_2");
+  for (let i = 0; i < 10; i++) await account.post("/checkout");
+  const response = await account.post("/checkout");
+  assert.equal(response.status, 429);
+  assert.ok(Number(response.headers["retry-after"]) > 0);
+});
`;
