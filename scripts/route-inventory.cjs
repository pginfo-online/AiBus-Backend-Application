// Enumerate the Express registration graph locally without listening on a port.
const express = require("express");
const routes = new Map();
function record(router) {
  const stack = [];
  routes.set(router, stack);
  const use = router.use;
  router.use = function (path, ...handlers) {
    if (typeof path === "string")
      for (const handler of handlers)
        if (routes.has(handler)) stack.push({ path, handler });
    return use.call(this, path, ...handlers);
  };
  const route = router.route;
  router.route = function (path) {
    const r = route.call(this, path);
    stack.push({ path, route: r });
    return r;
  };
  return router;
}
const original = express.Router;
express.Router = new Proxy(original, {
  apply(target, self, args) {
    return record(Reflect.apply(target, self, args));
  },
  construct(target, args) {
    return record(Reflect.construct(target, args));
  },
});
const modules = [
  "health",
  "auth",
  "users",
  "cities",
  "search",
  "seats",
  "holds",
  "bookings",
  "payments",
  "cancellations",
  "tickets",
  "coupons",
  "agents",
  "admin",
];
const seen = new Set();
function walk(router, prefix) {
  for (const { path, handler, route } of routes.get(router) || []) {
    const name = (prefix + path).replace(/\/$/, "");
    if (handler) walk(handler, name);
    else
      for (const method of Object.keys(route.methods))
        seen.add(method.toUpperCase() + " " + name);
  }
}
for (const name of modules) {
  const router = require(
    "../dist/modules/" + name + "/" + name + ".routes",
  ).default;
  walk(router, (name === "health" ? "/api/" : "/api/v1/") + name);
}
process.stdout.write([...seen].sort().join("\n") + "\n", () => process.exit(0));
