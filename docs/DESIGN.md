# Design System & Visual Direction (`snip/`)

## Visual Concept

`snip/` is a utilitarian, editorial developer tool modeled after a printed technical reference sheet. Warm paper surfaces, near-black ink, crisp 1px hairlines, and a single vermilion accent keep attention on the two objects that matter: short links and real click data. Short URLs are treated as typographic specimens rather than buried form outputs, rendered large in monospace with muted domain prefixes, full-ink codes, character counts, and an inline QR matrix.

> Direction read: developer-tool web app for engineers and technical recruiters, in a utilitarian printed-reference-sheet language, built on IBM Plex Sans + IBM Plex Mono, warm paper (`#F6F4EF`) + near-black ink (`#141414`) + vermilion accent (`#C83A1F`), anchored by the monospace short-link specimen.

## Dials

- **Landing page:** variance 5, motion 3, density 4 (asymmetric split layout, specification ledger on the right, ruled recent-links list below).
- **Dashboard & Analytics:** variance 3, motion 2, density 7 (tabular workspace, hairline dividers, high information clarity).

## Color Tokens

All colors live in `frontend/src/styles/tokens.css` as CSS custom properties. Every foreground/background pair meets or exceeds WCAG 2.1 AA (4.5:1 normal text, 3:1 large text and UI boundaries).

| Token | Light Value | Usage |
| --- | --- | --- |
| `--bg-paper` | `#F6F4EF` | Primary page canvas |
| `--bg-surface` | `#FCFBF8` | Elevated inputs, specimen box, table surface, modals |
| `--bg-subtle` | `#ECE8DF` | Hover rows, secondary buttons, skeleton base, code pills |
| `--ink-primary` | `#141414` | Primary copy, headings, short codes (contrast 16.9:1 on paper) |
| `--ink-secondary` | `#4A4640` | Secondary labels, domains, axis ticks (contrast 8.6:1 on paper) |
| `--ink-muted` | `#635E57` | Helper text, timestamps, quiet metadata (contrast 5.9:1 on paper) |
| `--border-hairline` | `#D8D2C5` | 1px structural rules, dividers, table rows |
| `--border-strong` | `#AEA696` | Interactive control borders, hover rules |
| `--accent` | `#C83A1F` | Primary CTA, active nav indicator, chart series (contrast 5.1:1 on paper; white text on accent is 5.3:1) |
| `--accent-hover` | `#AC2E16` | Accent hover state |
| `--accent-soft` | `#F8E5E0` | Accent focus wash, subtle highlight tint |
| `--status-active-bg` | `#E3EFE6` | Active badge background |
| `--status-active-ink` | `#1A5C32` | Active badge text (contrast 7.2:1) |
| `--status-warn-bg` | `#F7EEDB` | Expiring / rate-limit notice background |
| `--status-warn-ink` | `#7A4D09` | Expiring / rate-limit text (contrast 6.7:1) |
| `--status-danger-bg` | `#F8E4E2` | Expired / error background |
| `--status-danger-ink` | `#962217` | Error / destructive text (contrast 6.9:1) |

### Dark Theme (`[data-theme="dark"]`, Default)

Dark theme is enabled by default (`<html data-theme="dark">`), with a persisted light-theme toggle in the header. It rebinds the same semantic tokens without changing any component styles, preserving WCAG AA contrast across every surface and chart:

- Canvas `--bg-paper: #141311`, surface `--bg-surface: #1D1B18`, subtle `--bg-subtle: #282520`
- Ink `--ink-primary: #F3EFE8`, secondary `#C6BFB4`, muted `#9D9589` (6.3:1 on canvas)
- Accent `--accent: #EE6A4E` with `--accent-ink: #141311` (6.0:1 contrast both on canvas and inside primary buttons)

## Typography

Two typefaces only, self-hosted via `@fontsource` (zero third-party font requests, strict CSP compatible):

- **UI & Headings:** `IBM Plex Sans` (weights 400, 500, 600), fallback `-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`.
- **Codes, URLs, & Data:** `IBM Plex Mono` (weights 400, 500, 600), fallback `ui-monospace, SFMono-Regular, Menlo, monospace`. All numeric metrics use `font-variant-numeric: tabular-nums`.

### Type Scale

| Token | Size | Line Height | Usage |
| --- | --- | --- | --- |
| `--text-xs` | `12px` | `1.4` | Table column headers, badges, chart ticks, metadata (minimum size anywhere) |
| `--text-sm` | `14px` | `1.5` | Dense table cells, secondary controls, form errors, captions |
| `--text-base` | `16px` | `1.6` | Body copy, form inputs, primary descriptions (measure 60-72ch) |
| `--text-lg` | `20px` | `1.35` | Section titles, modal/drawer headings, specimen URL on small screens |
| `--text-xl` | `28px` | `1.2` | Dashboard/detail page titles, specimen short link on desktop |
| `--text-2xl` | `40px` | `1.1` | Landing H1 (`clamp(30px, 4.5vw, 40px)`, tracking `-0.025em`) |

## Spacing, Radii, and Elevation

- **Spacing scale (4px base):** `4, 8, 12, 16, 20, 24, 32, 48, 64px` (`--space-1` through `--space-16`). Tighter inside related groups, generous between distinct sections.
- **Corner radius:** consistent `6px` (`--radius-md`) for inputs, buttons, modals, specimen frame, and panels; `4px` (`--radius-sm`) for inline badges and table controls.
- **Borders & Shadows:** flat 1px `--border-hairline` everywhere. Shadows are reserved strictly for floating layers (menus, modals, drawers, toasts), tinted with warm ink (`rgba(20, 20, 20, 0.12)`).
- **Icons:** `lucide-react` only, uniform `strokeWidth={1.5}`, never emoji.

## Motion & Interaction Craft

- **Curves:** `--ease-out: cubic-bezier(0.23, 1, 0.32, 1)`, `--ease-in-out: cubic-bezier(0.77, 0, 0.175, 1)`, `--ease-drawer: cubic-bezier(0.32, 0.72, 0, 1)`.
- **Properties:** animate only `transform`, `opacity`, and subtle color/border transitions; never `transition: all`.
- **Feedback:** pressable buttons scale to `0.97` on `:active` (150ms `--ease-out`). Copy buttons crossfade label/icon with a subtle `2px` blur over 150ms.
- **Overlays:** modals enter centered from `scale(0.96)` + `opacity: 0` (200ms); dropdown menus scale from their trigger edge (`transform-origin`); toasts use interruptible CSS transitions and pause timers on hover or hidden tab.
- **Tooltips:** 350ms delay on initial hover, instant reveal (`data-instant`) when moving to adjacent tooltips within 400ms.
- **Touch & Reduced Motion:** hover-only polish gated behind `@media (hover: hover) and (pointer: fine)`. `@media (prefers-reduced-motion: reduce)` removes position/scale motion while keeping gentle opacity feedback. Keyboard shortcuts trigger immediately with zero animation.

## Reusable Component Library (`frontend/src/components/ui/`)

Built once, styled with CSS Modules on top of `tokens.css`, and reused across every page:

1. `Button` / `IconButton` (primary, secondary, ghost, danger variants; sm, md, lg sizes; loading + disabled states; minimum 44px touch height on mobile)
2. `Field`, `Input`, `Select` (label above input, hint or specific error below, focus-visible ring, never placeholder-as-label)
3. `Badge` (active, expired, disabled, neutral variants)
4. `Table` (dense hairline-ruled data table on desktop, automatic compact stacked row layout below 640px)
5. `Modal` & `Drawer` (focus trap, Escape close, backdrop click, return focus to trigger)
6. `Menu` (origin-aware keyboard-navigable dropdown menu for row actions and account menu)
7. `Tooltip` (delay on first hover, instant warm window for adjacent tooltips)
8. `Toast` (`aria-live="polite"`, optional Undo action, pauses on hover/hidden tab)
9. `Skeleton` (shape-matched placeholders for every async view)
10. `EmptyState` (plain statement of what is empty and one concrete next step)
11. `CopyButton` (clipboard write with blur crossfade feedback and `aria-live` announcement)
12. `QrCode` (client-side SVG/Canvas matrix via `qrcode`, crisp paper/ink palette, PNG download)

## Layout & Responsive Rules

- **Container:** max-width `1120px`, horizontal padding `16px` on phones (`>= 360px`) and `24px` on tablet/desktop.
- **Header:** single horizontal bar, `64px` height, brand wordmark left (`snip/`), navigation center/right, account menu right. Active nav item marked with an underline indicator in `--accent`.
- **Breakpoints:** `< 640px` (phone single-column, compact table rows, 44px tap targets), `640px-959px` (tablet), `>= 960px` (desktop split landing, full data table, multi-column analytics breakdowns).
- **Zero horizontal overflow** at 360px, 375px, 768px, and 1280px. Long URLs truncate cleanly with domain emphasis and full URL on hover/focus.
