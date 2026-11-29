import { runLlm } from "./llm.ts";
import { computeAndSelect, developerDueThisWeek, loadDeveloper, Section, SECTIONS, sectionFor } from "./personalize.ts";
import { Ctx, Defer, enqueue, ensureCampaign, pendingJobs, weekStart } from "./util.ts";

const LANG: Record<string, string> = { en: "English", es: "Spanish (Spain)", pt: "Portuguese (Portugal)" };
const WORDS: Record<string, number> = { brief: 30, standard: 45, detailed: 70 };

const SYSTEM = (lang: string) => `You are the senior analyst at Cobuildy, writing one personalised weekly intelligence digest for a real estate developer.
Write in ${LANG[lang] ?? "English"}. Style: professional, concise, insightful, data-driven, business-oriented. No generic AI language, no greetings or introductions, no filler.
Hard rules:
- Use ONLY facts contained in the provided items. Never add figures, names, dates, forecasts or market claims that are not in them. Keep amounts exactly as given.
- Keep attribution for claims: statements typed "reported_claim" must read as reported ("according to...", "reportedly"). Statements typed "ai_interpretation" may appear only as hedged implications.
- Do not repeat the same information across summaries, pulse and insight.
- "why_it_matters" must link the item to THIS developer's profile (assets, geography, financing, size). "impact" is the practical potential impact for them, hedged where it is interpretation.
- The Cobuildy insight explains what the week's developments mean for developers like this one, using only the provided items.
- Also give a Russian reading copy of every text you write (fields ending in _ru): a faithful translation of exactly the same text, same facts and figures, nothing added or dropped. It is for internal reading only.`;

function profileText(dev: any, prefs: any): string {
  const f = (k: string, v: any) => (v == null || (Array.isArray(v) && !v.length) || v === "" ? null : `${k}: ${Array.isArray(v) ? v.join(", ") : v}`);
  return [
    f("Company", dev.company_name), f("Type", dev.developer_type), f("Asset classes", dev.asset_classes), f("Geographic focus", dev.geographic_focus),
    f("Stages", dev.development_stages), f("Project size (EUR)", [dev.project_size_min, dev.project_size_max].filter(Boolean).join(" - ")),
    f("Financing requirements", dev.financing_requirements), f("Preferred instruments", dev.preferred_instruments), f("Typical ticket (EUR)", [dev.ticket_min, dev.ticket_max].filter(Boolean).join(" - ")),
    f("Target LTV %", dev.target_ltv), f("Preferred structures", dev.preferred_structures), f("Interests", JSON.stringify(prefs.interests ?? {}) === "{}" ? null : JSON.stringify(prefs.interests)),
  ].filter(Boolean).join("\n");
}

function itemPayload(i: any, section: Section, reason?: string | null) {
  return {
    item_id: i.id, section, title: i.title, summary: i.summary, key_takeaways: i.key_takeaways, implications: i.business_implications,
    location: [i.city, i.region, i.country].filter(Boolean).join(", "), publisher: i.publisher, date: i.publication_date,
    statements: i.statements, financial_figures: i.financial_figures, confidence: i.confidence, selected_because: reason ?? undefined,
  };
}

function schemaFor(parts: { pulse: boolean; insight: boolean; itemIds: string[] }, maxWords: number) {
  const props: Record<string, unknown> = {};
  const required: string[] = [];
  if (parts.pulse) {
    props.market_pulse = { type: "string", description: "Market pulse: 2-4 sentences on the most important developments for this developer, only from the items." };
    props.market_pulse_ru = { type: "string", description: "Russian translation of market_pulse" };
    required.push("market_pulse", "market_pulse_ru");
  }
  if (parts.itemIds.length) {
    props.items = {
      type: "array",
      items: {
        type: "object",
        properties: {
          item_id: { type: "string", enum: parts.itemIds }, headline: { type: "string", description: "Rewritten headline, max 14 words, factual" },
          summary: { type: "string", description: `Max ${maxWords} words` }, why_it_matters: { type: "string", description: "Max 35 words, specific to this developer" },
          impact: { type: "string", description: "Max 30 words, potential impact on this developer" },
          headline_ru: { type: "string", description: "Russian translation of headline" }, summary_ru: { type: "string", description: "Russian translation of summary" },
          why_it_matters_ru: { type: "string", description: "Russian translation of why_it_matters" },
        },
        required: ["item_id", "headline", "summary", "why_it_matters", "impact", "headline_ru", "summary_ru", "why_it_matters_ru"],
      },
    };
    required.push("items");
  }
  if (parts.insight) {
    props.cobuildy_insight = { type: "string", description: "Strategic observation, max 90 words." };
    props.cobuildy_insight_ru = { type: "string", description: "Russian translation of cobuildy_insight" };
    required.push("cobuildy_insight", "cobuildy_insight_ru");
  }
  return { type: "object", properties: props, required };
}

const ruOf = (t: any) => (t?.headline_ru ? { headline: t.headline_ru, summary: t.summary_ru ?? "", why_relevant: t.why_it_matters_ru ?? "" } : null);

export async function stageDigest(ctx: Ctx) {
  const { sb, job } = ctx;
  if ((await pendingJobs(sb, ["stage_research", "scan_source", "stage_analysis", "analyze_article", "stage_personalization", "personalize_developer"], job.id)) > 0)
    throw new Defer(45, "waiting for personalization to finish");
  const week = job.payload.week_start ?? weekStart();
  const campaign = await ensureCampaign(sb, week);
  let dq = sb.from("developers").select("id, prefs:developer_preferences(frequency)").eq("status", "active");
  if (job.payload.country) dq = dq.eq("country", job.payload.country);
  const { data: devs, error } = await dq;
  if (error) throw new Error(error.message);
  const force = !!job.payload.force;
  let n = 0, skipped = 0;
  for (const d of devs ?? []) {
    const prefs = Array.isArray(d.prefs) ? d.prefs[0] : d.prefs;
    if (!developerDueThisWeek(prefs, week)) { skipped++; continue; }
    const { data: ex } = await sb.from("digests").select("status").eq("campaign_id", campaign.id).eq("developer_id", d.id).maybeSingle();
    if (ex && (ex.status === "sent" || (!force && ["in_review", "approved"].includes(ex.status)))) { skipped++; continue; }
    await enqueue(sb, "generate_digest", { developer_id: d.id, campaign_id: campaign.id, include_analyzed: !!job.payload.include_analyzed, force, max_age_days: job.payload.max_age_days ?? null }, `gen:${job.id}:${d.id}`, job.id);
    n++;
  }
  return { digests_enqueued: n, skipped, campaign_id: campaign.id };
}

export async function generateDigest(ctx: Ctx) {
  const { sb, job } = ctx;
  const { developer_id, campaign_id, include_analyzed, force, max_age_days } = job.payload;
  const { dev, prefs } = await loadDeveloper(ctx, developer_id);
  const lang = prefs.language ?? "en";

  const { data: existing } = await sb.from("digests").select("id,status,current_version").eq("campaign_id", campaign_id).eq("developer_id", developer_id).maybeSingle();
  if (existing && (existing.status === "sent" || (!force && ["in_review", "approved"].includes(existing.status)))) return { skipped: `digest already ${existing.status}` };

  const load = async () => {
    const { data, error } = await sb.from("developer_relevance_scores")
      .select("personalization_score, reason, item:intelligence_items(*)").eq("developer_id", developer_id).eq("campaign_id", campaign_id).eq("selected", true)
      .order("personalization_score", { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []).filter((r: any) => r.item);
  };
  let sel = await load();
  if (!sel.length) { await computeAndSelect(ctx, developer_id, campaign_id, !!include_analyzed, max_age_days ?? null); sel = await load(); }

  const upsertDigest = async (patch: Record<string, unknown>) => {
    if (existing) {
      const { error } = await sb.from("digests").update(patch).eq("id", existing.id);
      if (error) throw new Error(error.message);
      return existing.id as string;
    }
    const { data, error } = await sb.from("digests").insert({ campaign_id, developer_id, language: lang, ...patch }).select("id").single();
    if (error) throw new Error(error.message);
    return data.id as string;
  };

  if (!sel.length) {
    await upsertDigest({ status: "failed", error: "No eligible approved intelligence items for this developer this week", title: `Cobuildy Weekly Intelligence - ${dev.company_name}` });
    return { digest: "failed", reason: "no eligible items" };
  }

  const { data: cats } = await sb.from("intelligence_categories").select("id,slug,parent_id");
  const byId = new Map((cats ?? []).map((c) => [c.id, c]));
  const topSlug = (i: any) => {
    const c = byId.get(i.subcategory_id ?? i.category_id);
    return c?.parent_id ? byId.get(c.parent_id)?.slug : c?.slug;
  };
  const rows = sel.map((r: any) => ({ ...r, section: sectionFor(topSlug(r.item)) as Section }));
  const words = WORDS[prefs.detail_level ?? "standard"] ?? 45;
  const perSection = ctx.settings.get<any>("digest", {}).per_section ?? 8;

  // Candidates: one Haiku call per section writes the card texts (market language + Russian), one Sonnet call writes intro and insight from the best of them.
  const profile = profileText(dev, prefs);
  const textsById = new Map<string, any>();
  let sectionModel = "";
  const writeCards = async (sec: Section, secRows: any[]) => {
    const user = `DEVELOPER PROFILE\n${profile}\n\nITEMS (the only allowed source of facts)\n${JSON.stringify(secRows.map((r: any) => itemPayload(r.item, r.section, r.reason)), null, 1)}\n\nTASK: write the card texts for every item of section "${sec}". Each item is independent: do not refer to other items. Return all ${secRows.length} items.`;
    const res = await runLlm(ctx, "digest_items", "digest", {
      system: SYSTEM(lang), user, toolName: "write_cards", toolDescription: "Write the candidate card texts",
      schema: schemaFor({ pulse: false, insight: false, itemIds: secRows.map((r: any) => r.item.id) }, words), maxTokens: 7000,
    }, { type: "developer", id: developer_id });
    sectionModel = res.model;
    let got = res.data?.items;
    if (typeof got === "string") { try { got = JSON.parse(got); } catch { got = []; } }
    for (const t of Array.isArray(got) ? got : []) if (t?.item_id && t.headline && t.headline_ru) textsById.set(t.item_id, t);
  };
  await Promise.all(SECTIONS.map(async (sec) => {
    const secRows = rows.filter((r: any) => r.section === sec);
    if (!secRows.length) return;
    await writeCards(sec, secRows);
    // the model sometimes leaves cards out: ask once more for exactly those
    const missing = secRows.filter((r: any) => !textsById.has(r.item.id));
    if (missing.length) await writeCards(sec, missing);
  }));

  const top = SECTIONS.flatMap((sec) => rows.filter((r: any) => r.section === sec).slice(0, 3));
  const topTexts = top.map((r: any) => { const t = textsById.get(r.item.id); return { ...itemPayload(r.item, r.section, r.reason), headline: t?.headline, summary: t?.summary }; });
  const pi = await runLlm(ctx, "digest", "digest", {
    system: SYSTEM(lang), user: `DEVELOPER PROFILE\n${profile}\n\nITEMS (the best candidates of the week, the only allowed source of facts)\n${JSON.stringify(topTexts, null, 1)}`,
    toolName: "write_digest", toolDescription: "Write the market pulse and the Cobuildy insight",
    schema: schemaFor({ pulse: true, insight: true, itemIds: [] }, words), maxTokens: 2500,
  }, { type: "developer", id: developer_id });
  const out = pi.data;
  const texts = textsById;

  const content = {
    title: `Cobuildy Weekly Intelligence`, subtitle: `Weekly Real Estate Development & Investment Update`, company: dev.company_name,
    market_pulse: out.market_pulse ?? "", insight: out.cobuildy_insight ?? "", generated_at: new Date().toISOString(), model: pi.model, items_model: sectionModel, language: lang,
    ru: { market_pulse: out.market_pulse_ru ?? "", insight: out.cobuildy_insight_ru ?? "" }, ru_stale: { market_pulse: false, insight: false },
    per_section: perSection, candidates: Object.fromEntries(SECTIONS.map((sec) => [sec, rows.filter((r: any) => r.section === sec).length])),
  };
  const digestId = await upsertDigest({ status: "generated", language: lang, title: `Cobuildy Weekly Intelligence - ${dev.company_name}`, content, html: null, error: null });
  await sb.from("digest_items").delete().eq("digest_id", digestId);

  const itemRows: any[] = [];
  for (const sec of SECTIONS) {
    let pos = 0;
    for (const r of rows.filter((x: any) => x.section === sec)) {
      const t = texts.get(r.item.id);
      itemRows.push({
        digest_id: digestId, item_id: r.item.id, section: sec, position: pos++, headline: t?.headline ?? r.item.title, summary: t?.summary ?? r.item.summary,
        why_relevant: t?.why_it_matters ?? r.reason ?? null, impact: t?.impact ?? null,
        location: [r.item.city, r.item.country].filter(Boolean).join(", ") || null, source_url: r.item.canonical_url, source_name: r.item.publisher,
        personalization_score: r.personalization_score, is_selected: false, translation_ru: ruOf(t), translation_stale: false,
      });
    }
  }
  const { error: ie } = await sb.from("digest_items").insert(itemRows);
  if (ie) throw new Error(ie.message);

  const version = (existing?.current_version ?? 0) + 1;
  await sb.from("digest_versions").insert({ digest_id: digestId, version, kind: "ai", content: { ...content, items: itemRows }, note: force ? "Full regeneration" : "Initial AI draft" });
  await sb.from("digests").update({ current_version: version }).eq("id", digestId);

  if ((await pendingJobs(sb, ["generate_digest"], job.id)) === 0) {
    await sb.from("notifications").insert({ kind: "digests_ready", title: "Digest drafts are ready for review", body: `Campaign ${campaign_id.slice(0, 8)}: drafts generated. Review and approve before sending.`, link: "/digest-builder" });
  }
  return { digest_id: digestId, items: itemRows.length };
}

/** Regenerates one part of an existing digest: market_pulse, insight, both (pulse_insight, from the ticked items if any), or all items of a section. */
export async function regenerateSection(ctx: Ctx) {
  const { sb, job } = ctx;
  const { digest_id, section } = job.payload as { digest_id: string; section: string };
  const { data: digest, error } = await sb.from("digests").select("*").eq("id", digest_id).single();
  if (error || !digest) throw new Error("digest not found");
  if (digest.status === "sent") throw new Error("A sent digest cannot be modified");
  const { dev, prefs } = await loadDeveloper(ctx, digest.developer_id);
  const lang = digest.language ?? "en";
  const { data: items } = await sb.from("digest_items").select("*, item:intelligence_items(*)").eq("digest_id", digest_id).eq("is_removed", false).order("position");
  const all = (items ?? []).filter((i: any) => i.item);
  if (!all.length) throw new Error("Digest has no items to base the text on");
  const ticked = all.filter((i: any) => i.is_selected);
  const live = ticked.length ? ticked : all;

  const isBoth = section === "pulse_insight";
  const isPulse = section === "market_pulse" || isBoth, isInsight = section === "insight" || isBoth;
  const target = isPulse || isInsight ? [] : all.filter((i: any) => i.section === section);
  if (!isPulse && !isInsight && !target.length) throw new Error(`No items in section ${section}`);
  const payloadItems = (isPulse || isInsight ? live : all).map((i: any) => ({ ...itemPayload(i.item, i.section), headline: i.headline, summary: i.summary }));

  const user = `DEVELOPER PROFILE\n${profileText(dev, prefs)}\n\nITEMS (the only allowed source of facts)\n${JSON.stringify(payloadItems, null, 1)}\n\nTASK: rewrite only: ${isBoth ? "market_pulse and cobuildy_insight" : isPulse ? "market_pulse" : isInsight ? "cobuildy_insight" : `the texts of items in section "${section}" (${target.map((t: any) => t.item_id).join(", ")})`}. Take a fresh angle and avoid repeating other sections.`;
  const res = await runLlm(ctx, isPulse || isInsight ? "digest" : "digest_items", "digest_section", {
    system: SYSTEM(lang), user, toolName: "write_digest", toolDescription: "Write the requested digest part",
    schema: schemaFor({ pulse: isPulse, insight: isInsight, itemIds: target.map((t: any) => t.item_id) }, WORDS[prefs.detail_level ?? "standard"] ?? 45), maxTokens: 6000,
  }, { type: "digest", id: digest_id });
  const out = res.data;

  const content = { ...(digest.content ?? {}) };
  content.ru = { ...(content.ru ?? {}) };
  content.ru_stale = { ...(content.ru_stale ?? {}) };
  if (isPulse) { content.market_pulse = out.market_pulse; content.ru.market_pulse = out.market_pulse_ru ?? ""; content.ru_stale.market_pulse = false; }
  if (isInsight) { content.insight = out.cobuildy_insight; content.ru.insight = out.cobuildy_insight_ru ?? ""; content.ru_stale.insight = false; }
  let gotItems = out.items;
  if (typeof gotItems === "string") { try { gotItems = JSON.parse(gotItems); } catch { gotItems = []; } }
  for (const t of Array.isArray(gotItems) ? gotItems : []) {
    await sb.from("digest_items").update({ headline: t.headline, summary: t.summary, why_relevant: t.why_it_matters, impact: t.impact, translation_ru: ruOf(t), translation_stale: false }).eq("digest_id", digest_id).eq("item_id", t.item_id);
  }
  const version = (digest.current_version ?? 0) + 1;
  const { data: snap } = await sb.from("digest_items").select("*").eq("digest_id", digest_id).order("section").order("position");
  await sb.from("digest_versions").insert({ digest_id, version, kind: "ai", content: { ...content, items: snap }, note: `Regenerated ${section}` });
  const { error: ue } = await sb.from("digests").update({ content, current_version: version, html: null, status: digest.status === "generated" ? "generated" : "in_review" }).eq("id", digest_id);
  if (ue) throw new Error(ue.message);
  return { regenerated: section };
}
