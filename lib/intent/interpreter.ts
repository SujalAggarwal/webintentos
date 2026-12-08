import { buildClarification } from "@/lib/intent/clarification";
import { parseIntentWithRules } from "@/lib/intent/fallback-parser";
import { parseIntentWithClaude, parseIntentWithGemini } from "@/lib/intent/llm-parser";
import {
  AppContext,
  AppContextSchema,
  Intent,
  InterpretResult,
} from "@/lib/intent/schema";

export interface InterpretOptions {
  mode?: "auto" | "rule_only" | "llm_only";
  fetchFn?: typeof fetch;
  geminiApiKey?: string;
  anthropicApiKey?: string;
}

function hydrateContextEntities(intent: Intent, appContext: AppContext): Intent {
  const entities = { ...intent.entities };
  const missingInfo = [...intent.missingInfo];

  // Ensure deictic compare_products resolves against selectedProductIds if LLM left it empty
  if (
    intent.goal === "compare_products" &&
    (!entities.productIds || entities.productIds.length < 2) &&
    (appContext.selectedProductIds?.length ?? 0) >= 2
  ) {
    entities.productIds = appContext.selectedProductIds;
    const filtered = missingInfo.filter((m) => m !== "productIds");
    return {
      ...intent,
      entities,
      missingInfo: filtered,
      confidence: Math.max(intent.confidence, 0.88),
    };
  }

  return intent;
}

export async function interpretIntent(
  text: string,
  rawContext: AppContext = {},
  options: InterpretOptions = {}
): Promise<InterpretResult> {
  const appContext = AppContextSchema.parse(rawContext);
  const mode = options.mode ?? "auto";
  const geminiKey = options.geminiApiKey ?? process.env.GEMINI_API_KEY;
  const claudeKey = options.anthropicApiKey ?? process.env.ANTHROPIC_API_KEY;

  let intent: Intent | null = null;
  let parserUsed: InterpretResult["parserUsed"] = "rule_fallback";

  if (mode !== "rule_only") {
    if (geminiKey) {
      try {
        intent = await parseIntentWithGemini(text, appContext, geminiKey, options.fetchFn);
        if (intent) parserUsed = "llm_gemini";
      } catch {
        intent = null;
      }
    }

    if (!intent && claudeKey) {
      try {
        intent = await parseIntentWithClaude(text, appContext, claudeKey, options.fetchFn);
        if (intent) parserUsed = "llm_claude";
      } catch {
        intent = null;
      }
    }
  }

  if (!intent) {
    intent = parseIntentWithRules(text, appContext);
    parserUsed = "rule_fallback";
  } else {
    intent = hydrateContextEntities(intent, appContext);
  }

  const clarification = buildClarification(intent, appContext);
  const needsClarification = clarification !== null;

  return {
    intent,
    needsClarification,
    clarification,
    parserUsed,
  };
}
