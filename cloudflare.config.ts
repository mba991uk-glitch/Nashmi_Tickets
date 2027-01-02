import { bindings, defineConfig, defineWorker, triggers } from "cf/config";

export default defineConfig({
  worker: defineWorker({
    name: "nashmi-tickets",
    entrypoint: "./src/worker.ts",
    triggers: [triggers.scheduled({schedule: "*/2 * * * *"})],
    compatibilityDate: "2026-12-28",
    compatibilityFlags: ["nodejs_compat"],
    domains: ["nashmitickets.com", "admin.nashmitickets.com"],
    workersDev: true,
    assets: {
      htmlHandling: "none",
      notFoundHandling: "none",
      runWorkerFirst: true,
    },
    env: {
      ASSETS: bindings.assets(),
      MAILBOX_SERVICE: bindings.worker({worker: "nashmi-email-inbound"}),
      MAIL_INBOUND_TOKEN: bindings.secret(),
      ADVENTURES_ENABLED: bindings.text("false"),
      APP_URL: bindings.text("https://nashmitickets.com"),
      ADDITIONAL_APP_ORIGINS: bindings.text("https://nashmi-tickets.m-b-a-991-uk.workers.dev,https://admin.nashmitickets.com"),
      FLIGHTS_ENABLED: bindings.text("true"),
      HOTELS_ENABLED: bindings.text("true"),
      LIVE_BOOKING_ENABLED: bindings.text("false"),
      PUBLIC_SITE_ENABLED: bindings.text("true"),
      MARKUP_PERCENT: bindings.text("7"),
    },
  }),
});

