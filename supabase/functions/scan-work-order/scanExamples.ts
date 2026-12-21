// Curated, anonymized patterns only. No customer documents, free-form edits or holdout examples.
const cases = [
  [/\bno prep required\b/i, /vent openings/i, /price includes removal/i,
    "No prep required + do not cut vent openings + removal included → keep all conditions with installation, no inferred extra charges."],
  [/\btreads? only\b/i, /builder to install/i, /risers?|stringers?/i,
    "Treads only; builder installs risers/stringers → stair labor covers treads alone. Retain the exclusion and responsible party."],
  [/silicone to acrylic/i, /glue or mud/i, /lvp installer/i,
    "Seal acrylic surrounds, not over glue or mud → keep BOTH the obligation and conditional prohibition with LVP. Never make it a blanket ban."],
  [/do not install in any bathrooms/i, /tile/i,
    "Do not install in bathrooms, they are tile → exclude bathrooms from floor install, do not infer a separate tile charge."],
  [/perpendicular to (?:the )?front entry door/i, /concrete/i, /flatness/i,
    "Perpendicular to entry door over concrete → retain door direction and concrete flatness check in installation instructions."],
  [/shuffling appliances/i, /price includes/i,
    "Price includes shuffling appliances → attach to the floor job, no new paid work without a printed charge."],
  [/50\s*\/\s*50 brick/i, /wall tile/i,
    "Brick pattern + align with wall tile → both are floor layout requirements, not wall installation."],
  [/excluding (?:the )?bedrooms/i, /tread|riser/i, /front entry/i,
    "Entry + stair + main floor excluding bedrooms → separate tread/riser instructions from floor areas. Preserve the bedroom exclusion."],
  [/general prep work/i, /leveler/i, /sand(?:ing)?/i,
    "Installer supplies leveler for sanding and leveling → attach supply duty to prep, not the adjacent LVP install."],
  [/replace 1 or 2 boards/i, /top of (?:the )?stairs/i,
    "Replace one or two boards at top of stairs → repair with an uncertain count, not new stair installation."],
  [/basement bathroom only/i, /front to back/i,
    "Basement bathroom only → keep the room limit and front-to-back direction. Never copy product quantity into labor."],
  [/\bdo not silicone[.! -]+(?:silicone is to be done by|[\w-]+ will silicone)/i,
    "Another company seals after installation → keep the prohibition on the relevant installer job. Do not add a silicone charge."],
  [/\bperpendicular to (?:the )?joists/i, /upper bath|main floor|throughout the unit/i,
    "Room list + perpendicular to joists → transfer the full list, exclusions and direction from the product note to compatible floor labor, not stock."],
  [/front to back/i, /upper baths?|2nd floor bathrooms/i, /laundry/i,
    "Front to back in all listed rooms → keep the direction, bathrooms and laundry with the correct floor installation."],
  [/install (?:stair nosing|topmount vent)/i, /payable status/i,
    "A card for installing a fitting is work even at zero. Preserve distinct completed and scheduled cards, ignore payment status as a task."],
] as const;

export function relevantExamples(text: string) {
  const input = text.slice(0, 28000).replace(/\s+/g, " ");
  const selected: string[] = [];
  if (/click\s*install/i.test(input)) {
    const ids = new Set(Array.from(input.matchAll(/\bline\s*(?:number|#)?\s*:?\s*(\d+)\b/gi), m => m[1]));
    if (ids.size > 1) selected.push("Repeated click installs with distinct printed line IDs remain separate even with identical quantities and totals.");
  }
  for (const entry of cases) {
    if (entry.every(rule => typeof rule === "string" || rule.test(input))) {
      selected.push(String(entry[entry.length - 1]));
      if (selected.length === 2) break;
    }
  }
  return selected;
}

export function exampleContext(examples: string[]) {
  return examples.length
    ? "\nAnalogies only. Use only facts stated in this order. Never use examples as evidence:\n" + examples.join("\n")
    : "";
}

type Extracted = {
  work_types: { id: string; category: string }[];
  instructions: { id: string }[];
};

// A malformed or conflicting link must not suppress the scanner's ordinary fallback.
export function validateLinks(result: Extracted, semantic: unknown) {
  if (!semantic || typeof semantic !== "object") return { semantic: null, rejected: 0 };
  const raw = semantic as Record<string, unknown>;
  const work = new Set(result.work_types.filter(r => r.category === "labor").map(r => r.id));
  const stock = new Set(result.work_types.filter(r => ["material", "accessory"].includes(r.category)).map(r => r.id));
  const notes = new Set(result.instructions.map(n => n.id));
  let rejected = 0;
  function filter(input: unknown, key: string, sources: Set<string>) {
    if (!Array.isArray(input)) return [];
    const duplicates = new Set<string>();
    const seen = new Set<string>();
    for (const link of input) {
      const id = link?.[key];
      if (seen.has(id)) duplicates.add(id);
      seen.add(id);
    }
    return input.filter(link => {
      const id = link?.[key];
      const ok = sources.has(id) && !duplicates.has(id) &&
        (work.has(link.work_id) || (key === "note_id" && link.work_id === ""));
      if (!ok) rejected++;
      return ok;
    });
  }
  const material_links = filter(raw.material_links, "source_id", stock);
  const note_links = filter(raw.note_links, "note_id", notes);
  return { semantic: { material_links, note_links }, rejected };
}
