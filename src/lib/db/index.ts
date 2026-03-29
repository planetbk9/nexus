/**
 * Data access layer barrel exports.
 *
 * Server-side (service-role):  import from "@/lib/db/jobs"
 * Client-side (anon key):      import from "@/lib/db/jobs.client"
 *
 * Do NOT re-export both from a single entry point — tree-shaking
 * cannot reliably strip server-only code from client bundles.
 */

export type {
  ListJobsOptions,
  JobNotFoundError,
  JobInsertError,
  JobUpdateError,
  JobDeleteError,
} from "./jobs";
