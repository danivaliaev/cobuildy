// "Update translation": re-translates the text of one digest card (or the intro / insight) into Russian after a person edited it.
// Internal reading copy only. Called from the admin page with the editor's own JWT.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, x-client-info, apikey, content-type", "access-control-allow-methods": "POST, OPTIONS" };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "content-type": "application/json" } });
const MODEL = "claude-haiku-5-5";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  const auth = req.headers.get("authorization") ?? "";
  const url = Deno.env.get("SUPABASE_URL")!;
  const user = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } }, db: { schema: "hub" }, auth: { persistSession: false } });
  const { data: ok } = await user.rpc("can_edit");
  if (ok !== true) return json({ error: "unauthorized" }, 401);
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { db: { schema: "hub" }, auth: { persistSession: false } });

  const { digest_item_id, digest_id, part } = await req.json().catch(() => ({}));
  const key = Deno.env.get("ANTHROPIC_API_KEY");
  if (!key) return json({ error: "ANTHROPIC_API_KEY is not set" }, 500);

  // What to translate: a card, or the intro ("market_pulse") / insight of a digest.
  let fields: Record<string, string> = {}, lang = "es";
  if (digest_item_id) {
    const { data: it, error } = await admin.from("digest_items").select("headline,summary,why_relevant,digest:digests(language,status)").eq("id", digest_item_id).single();
    if (error || !it) return json({ error: "card not found" }, 404);
    if ((it as any).digest?.status === "sent") return json({ error: "sent digests cannot be modified" }, 409);
    lang = (it as any).digest?.language ?? "es";
    fields = { headline: it.headline ?? "", summary: it.summary ?? "", why_relevant: it.why_relevant ?? "" };
  } else if (digest_id && (part === "market_pulse" || part === "insight")) {
    const { data: d, error } = await admin.from("digests").select("content,language,status").eq("id", digest_id).single();
    if (error || !d) return json({ error: "digest not found" }, 404);
    if (d.status === "sent") return json({ error: "sent digests cannot be modified" }, 409);
    lang = d.language ?? "es";
    fields = { text: (d.content as any)?.[part] ?? "" };
  } else return json({ error: "digest_item_id, or digest_id with part market_pulse|insight, is required" }, 400);

  const props = Object.fromEntries(Object.keys(fields).map((k) => [k, { type: "string", description: `Russian translation of ${k}` }]));
  const t0 = Date.now();
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST", headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" }, signal: AbortSignal.timeout(60_000),
    body: JSON.stringify({
      model: MODEL, max_tokens: 1500,
      system: `Translate the given ${lang === "pt" ? "Portuguese" : lang === "es" ? "Spanish" : "English"} real-estate news texts into Russian for an internal reader. Stay faithful: same facts, figures, names and hedging; add nothing, drop nothing. Empty input stays empty.`,
      messages: [{ role: "user", content: JSON.stringify(fields) }],
      tools: [{ name: "translate", description: "Return the Russian translation", input_schema: { type: "object", properties: props, required: Object.keys(fields) } }],
      tool_choice: { type: "tool", name: "translate" },
    }),
  });
  const j = await res.json();
  if (!res.ok) return json({ error: `Anthropic ${res.status}: ${j?.error?.message ?? "error"}` }, 502);
  const tr = (j.content ?? []).find((b: any) => b.type === "tool_use")?.input;
  if (!tr) return json({ error: "no translation returned" }, 502);

  if (digest_item_id) {
    const val = { headline: tr.headline ?? "", summary: tr.summary ?? "", why_relevant: tr.why_relevant ?? "" };
    const { error } = await admin.from("digest_items").update({ translation_ru: val, translation_stale: false }).eq("id", digest_item_id);
    if (error) return json({ error: error.message }, 500);
  } else {
    const { data: d } = await admin.from("digests").select("content").eq("id", digest_id).single();
    const c: any = { ...(d?.content ?? {}) };
    c.ru = { ...(c.ru ?? {}), [part]: tr.text ?? "" };
    c.ru_stale = { ...(c.ru_stale ?? {}), [part]: false };
    const { error } = await admin.from("digests").update({ content: c }).eq("id", digest_id);
    if (error) return json({ error: error.message }, 500);
  }
  // cost log (best effort; haiku pricing $1 / $5 per Mtok)
  const inT = j.usage?.input_tokens ?? 0, outT = j.usage?.output_tokens ?? 0;
  await admin.from("ai_generation_logs").insert({
    purpose: "other", provider: "anthropic", model: MODEL, input_tokens: inT, output_tokens: outT, cost_usd: inT / 1e6 * 1 + outT / 1e6 * 5,
    latency_ms: Date.now() - t0, status: "ok", entity_type: digest_item_id ? "digest_item" : "digest", entity_id: digest_item_id ?? digest_id,
  }).then(() => {}, () => {});
  return json({ ok: true });
});
