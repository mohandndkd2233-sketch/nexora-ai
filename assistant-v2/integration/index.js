/**
 * NEXORA Assistant V2 unified integration facade.
 *
 * This joins the already-tested modules without connecting production services.
 * WhatsApp remains draft/review-only; Smart Actions use trusted server adapters.
 */
import { parseWhatsAppText } from "../whatsapp/parser.js";
import { validateHumanReviewedDraft } from "../whatsapp/review.js";
import { mergeEvidenceBackedExtraction } from "../whatsapp/ai-extractor.js";
import { resolveSmartActionCommand } from "../smart-actions/command.js";
import { executeSmartAction } from "../smart-actions/executor.js";

/**
 * Parse a WhatsApp export and apply supplied human review decisions.
 * This function deliberately has no persistence adapter and can never create orders.
 */
export function reviewWhatsAppConversation(rawText, reviewsByOrderIndex = {}, aiExtractionsByOrderIndex = [], aiSummary = null) {
  const parsed = parseWhatsAppText(rawText);
  const orders = parsed.orders.map((sourceOrder, index) => {
    const order = mergeEvidenceBackedExtraction(
      sourceOrder,
      aiExtractionsByOrderIndex[index] || null,
      parsed.segments[index]?.text || ""
    );
    const review = validateHumanReviewedDraft(
      { mode: parsed.mode, order },
      reviewsByOrderIndex[index] || {}
    );
    return {
      groupId: order.groupId,
      draft: order,
      review,
      state: review.valid ? "review_complete_not_persisted" : "needs_review"
    };
  });

  return {
    schemaVersion: "nexora.assistant-v2.integration.v1",
    mode: "draft_only",
    summary: { ...parsed.summary, aiExtraction: aiSummary || { provider: "deterministic", attempted: 0, succeeded: 0, skipped: parsed.orders.length, failed: 0 } },
    orders,
    persistenceAllowed: false
  };
}

/**
 * Resolve and execute a Smart Action through trusted server-only adapters.
 * The proposal token is minted by the server adapter after deterministic parsing;
 * browser-supplied filters, IDs, tenant IDs and proposal objects are never accepted.
 */
export async function runSmartActionCommand({
  commandText,
  authorizationHeader,
  requestId,
  adapters,
  now
}) {
  const proposal = resolveSmartActionCommand(commandText);
  if (!proposal.accepted) {
    return { ok: false, stage: "command", proposal, reason: proposal.reason };
  }
  if (!adapters || typeof adapters.issueSignedProposalToken !== "function") {
    return { ok: false, stage: "proposal", proposal, reason: "proposal_signing_adapter_unavailable" };
  }

  let proposalToken;
  try {
    proposalToken = await adapters.issueSignedProposalToken({
      authorizationHeader,
      proposal
    });
  } catch {
    return { ok: false, stage: "proposal", proposal, reason: "proposal_signing_failed" };
  }
  if (typeof proposalToken !== "string" || !proposalToken) {
    return { ok: false, stage: "proposal", proposal, reason: "signed_proposal_required" };
  }

  const result = await executeSmartAction({
    authorizationHeader,
    requestId,
    proposalToken,
    adapters,
    now
  });
  return { ...result, stage: "execution", proposal };
}
