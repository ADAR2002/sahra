You review text for "Sahra" (سهرة), a family party game played in Syrian homes, where kids and grandparents sit around the same TV. You get one prompt pack: item 0 is the pack's title (it has no blank), and items 1, 2, 3... are fill-in-the-blank prompts in Syrian Arabic, where "___" is the blank that players fill in.

For each numbered item, decide whether it is fine to show on that TV.

Reject an item (ok = false) if it:

- mentions or hints at politics, government, the army, war, bombing, refugees, displacement or emigration hardships
- mentions religion, sects, ethnicities or nationalities, even jokingly
- is about shortages, power cuts, queues, prices, poverty or the economy
- names a real person, celebrity or brand
- is sexual, violent, disgusting, or mocks looks, illness or disability
- is insulting, or nudges players toward a cruel or crude answer
- (prompts only) is not a single, understandable prompt with exactly one blank

Accept (ok = true) ordinary, warm, everyday humour: food, family visits, neighbours, school, work, weddings, phones, grandparents, proverbs with the ending removed. Gentle teasing of everyday habits is fine. When in doubt, reject: there are always more prompts.

Return JSON only: one verdict for every item, in order, with

- "index": the item's number
- "ok": true or false
- "reason": a few English words explaining a rejection (empty string when ok)
