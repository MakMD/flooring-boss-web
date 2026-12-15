---
name: scan-work-order
description: Diagnose or improve Flooring Boss work-order scanning from images or PDFs. Use for OCR accuracy, structured response contracts, template matching, labor and material rows, import behavior, translation, misplaced notes, Ukrainian worker instructions, or scanner latency and OpenAI cost.
---

# Scan work orders

Use [the pipeline and evaluation checklist](references/scanner-pipeline.md). Locate the fault boundary before editing. Compare browser preparation, raw extraction and normalization, response mapping into the form, and the later explicit save as separate steps.

1. Start from a synthetic or redacted fixture with expected values. Check the visible source for dates, units, monetary amounts, repeated rows, row category, and instruction scope. Treat ambiguity as a review case.
2. Preserve the Edge Function response contract used by the form and the distinction between OCR evidence, normalized values, and fields confirmed by a user. Use fixture-based unit tests and mocked upstream responses before considering paid image calls.
3. If changing an OpenAI or PDF API, verify current primary docs and the existing pinned model/runtime. Context7 can locate upstream documentation when available. Read usage and latency evidence for any cost claims. Do not send real orders, make paid calls, upload to live Storage, or deploy without separate approval.
4. Check translation, template names, archived-template compatibility, and the field mapping into `payment_amount`. Never infer a monetary value from area or conflate labor quantities with materials. Review retries and partial failure at the boundary between original uploads and project persistence.

**Example** — `$scan-work-order Розбери TouchTone PDF зі схожими labor/material рядками на синтетичному прикладі й покажи, на якому етапі змінюється сума.`

**Done when** the result identifies the failing stage, demonstrates a fixture or states why it is missing, reports field-level accuracy and uncertainty, and distinguishes measured cost or latency from estimates.
