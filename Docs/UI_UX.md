# UI/UX Comandante

## Foundations

- Brand orange: `#C2410C` with white text; hover `#9A3412`. Focus uses a visible 3 px blue ring.
- Inter at 16 px for interface text and Plus Jakarta Sans for headings (24–28 px). Labels use readable sentence case; amounts and timers use tabular numerals.
- Spacing tokens: 4, 8, 12, 16, 24 and 32 px. Standard radii are 6 and 8 px. Shadows are reserved for overlays.
- Dark surface, text, muted and border tokens are defined in CSS, but no dark mode is enabled.

## Layout and interaction

- At 1200 px and above, keep the 224 px white sidebar. At 768–1199 px, use the compact expandable navigation. At mobile widths, use full-width operational panels and dialogs.
- Keep existing forms, filters, API-backed fields, role rules and totals. Refreshes retain current data and drafts within their resource context; switching context clears prior data.
- Use inline field errors, visible loading/disabled states, accessible table headers with amounts right-aligned, and sticky actions in operational drawers. Table navigation remains a labeled list of links and does not depend on dragging.
- Interactive targets are at least 44 × 44 px. Dialogs use native focus handling, Escape, focus restoration and existing dirty-draft confirmation. Follow-up forms open inline in the current dialog, never as nested dialogs.
- Use 120–180 ms transitions and respect reduced motion. Show initial loading feedback while retaining content during refreshes. Announce success only after the server confirms the operation.

## Validation

Run `npm run build` and the existing Playwright mock suite with `playwright.mock.config.ts`; do not use the default DB-backed Playwright config for UI checks. Review screenshots at 1440, 768 and 375 px for overflow, focus and navigation. These checks do not constitute WCAG certification.
