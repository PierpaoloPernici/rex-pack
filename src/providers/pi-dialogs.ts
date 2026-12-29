import { z } from "zod";
import { type Decision, type RequestDraft, RequestDraft as requestDraftSchema } from "../protocol/session.ts";

export type PiDialogMethod = "select" | "confirm" | "input" | "editor";
export type PiDialogResponse =
  | { type: "extension_ui_response"; id: string; cancelled: true }
  | { type: "extension_ui_response"; id: string; value: string }
  | { type: "extension_ui_response"; id: string; confirmed: boolean };

const methods = new Set<string>(["select", "confirm", "input", "editor"]);
const selectOptions = z.array(z.string().min(1)).min(1);

export function isPiDialogMethod(value: unknown): value is PiDialogMethod {
  return typeof value === "string" && methods.has(value);
}

export function piDialogDraft(rec: Record<string, unknown>, nativeTurnId: string | null): RequestDraft | undefined {
  const id = rec.id;
  const method = rec.method;
  if (typeof id !== "string" || !id || !isPiDialogMethod(method)) return undefined;
  if (method === "confirm" && rec.message !== undefined && typeof rec.message !== "string") return undefined;
  const rawTitle = rec.title;
  const title = rawTitle === undefined || rawTitle === "" ? method : rawTitle;
  if (typeof title !== "string") return undefined;

  let options: string[] | undefined;
  if (method === "confirm") options = ["Yes", "No"];
  if (method === "select") {
    const parsed = selectOptions.safeParse(rec.options);
    if (!parsed.success) return undefined;
    options = parsed.data;
  }
  const message = rec.message;
  const text =
    method === "confirm" && typeof message === "string" && message.length > 0 ? `${title}\n\n${message}` : title;
  const question = { id, text, secret: false, ...(options === undefined ? {} : { options }) };
  const parsed = requestDraftSchema.safeParse({
    kind: "question",
    blocking: true,
    nativeId: id,
    method,
    nativeTurnId,
    title,
    questions: [question],
  });
  return parsed.success ? parsed.data : undefined;
}

export function piDialogResponse(draft: RequestDraft, decision: Decision | undefined): PiDialogResponse {
  const id = draft.nativeId;
  const cancel = (): PiDialogResponse => ({ type: "extension_ui_response", id, cancelled: true });
  const question = draft.questions?.[0];
  if (!isPiDialogMethod(draft.method) || !question || decision?.kind !== "answer") return cancel();
  const answer = decision.answers[question.id];
  if (typeof answer !== "string") return cancel();

  if (draft.method === "confirm") {
    const choice = answer.trim().toLowerCase();
    if (choice === "yes") return { type: "extension_ui_response", id, confirmed: true };
    if (choice === "no") return { type: "extension_ui_response", id, confirmed: false };
    return cancel();
  }
  if (draft.method === "select" && !question.options?.includes(answer)) return cancel();
  return { type: "extension_ui_response", id, value: answer };
}
