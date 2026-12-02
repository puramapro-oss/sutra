export type BatchResult = {
  topic: string;
  status: "queued" | "processing" | "done" | "failed" | "unconfirmed" | "unsent";
  jobId?: string;
};

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function isId(value: unknown): value is string {
  return typeof value === "string" && uuid.test(value);
}

export function readBatchReceipt(topic: string, raw: unknown, expectedJob?: string): BatchResult {
  const unknown: BatchResult = { topic, status: "unconfirmed", ...(expectedJob && { jobId: expectedJob }) };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return unknown;
  const data = raw as Record<string, unknown>;
  if (!isId(data.jobId) || (expectedJob && data.jobId !== expectedJob) || data.error) return unknown;
  const jobId = data.jobId;
  if (data.status === "failed" || data.status === "cancelled") return { topic, jobId, status: "failed" };
  if (data.status === "queued" || data.status === "processing") {
    return data.success === true ? unknown : { topic, jobId, status: data.status };
  }
  const video = data.video as { id?: unknown } | null;
  if (data.success !== false && (data.status === "done" || (data.success === true && data.status == null))
      && isId(data.videoId ?? video?.id)) return { topic, jobId, status: "done" };
  return { ...unknown, jobId };
}

/** Keep prior receipts if a request is interrupted; never automatically repeat the POST. */
export async function submitBatchTopics(topics: string[], send: (topic: string) => Promise<unknown>) {
  const results: BatchResult[] = [];
  for (const topic of topics) {
    let receipt: BatchResult;
    try { receipt = readBatchReceipt(topic, await send(topic)); }
    catch (error) {
      const unsent = error instanceof Error && "submissionState" in error && error.submissionState === "not_submitted";
      receipt = { topic, status: unsent ? "unsent" : "unconfirmed" };
    }
    results.push(receipt);
    if (receipt.status === "unconfirmed" || receipt.status === "unsent") {
      for (const remaining of topics.slice(results.length)) results.push({ topic: remaining, status: "unsent" });
      break;
    }
  }
  return results;
}
