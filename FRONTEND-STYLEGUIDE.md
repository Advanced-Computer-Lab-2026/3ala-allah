# Frontend styleguide

The whole app follows one styleguide: clean SaaS monochrome with a deep-teal primary action (the "Product UI
Styleguide" reference image). Use it for every new page so the app looks like one product.

## Where the values live

**`frontend/src/theme/tokens.js` is the only place colours, radius, shadows and fonts are defined.**

* Tailwind reads it (`frontend/tailwind.config.js`), so Tailwind classes already use the styleguide.
  `gray-*` is the warm grey scale, `primary-*` is teal, and the old `blue-*` classes now map to teal too.
* The same values are written as CSS variables on `:root`, for pages styled with plain `.css` files
  (`components/*/*.css`): `var(--primary-600)`, `var(--gray-200)`, `var(--error-text)`, `var(--font-sans)` …

Never type a hex colour in a page. Use a class or a variable from the tables below.

## Colour tokens

| Use | Tailwind class | CSS variable |
|-----|----------------|--------------|
| Primary action (buttons, active tab, links) | `bg-primary-600` / hover `primary-500` / pressed `primary-700` | `--primary-600`, `--primary-500`, `--primary-700` |
| Selected row, soft accent fill | `bg-primary-50` | `--primary-50` |
| Page background | (set on `body`) | `--surface-page` |
| Card, table, input background | `bg-white` | `--surface-card` |
| Borders | `border-gray-200` (cards), `border-gray-300` (inputs) | `--gray-200`, `--gray-300` |
| Text | `text-gray-900` main, `text-gray-600` secondary, `text-gray-400` placeholder | `--gray-900`, `--gray-600`, `--gray-400` |
| Success / Info / Warning / Error | `bg-success-bg border-success-border text-success-text` (same for `info`, `warning`, `error`) | `--success-bg`, `--success-border`, `--success-text`, `--success-icon` … |

## Type, spacing, radius, elevation

* Font: Inter (falls back to the system font). Page title 28px bold, card title 17px semibold, body 14px.
* Spacing steps: 4, 8, 16, 24, 48px (`gap-1`, `gap-2`, `gap-4`, `gap-6`, `gap-12`).
* Radius: 8px default (`rounded`), 12px for cards (`rounded-lg`), pills for chips (`rounded-full`).
* Elevation: `shadow-elev-1` cards, `shadow-elev-2` menus, `shadow-elev-3` dialogs and the login card, `shadow-elev-4` overlays.
* Focus ring: teal, 3px, applied automatically to inputs, selects, textareas and anything focused by keyboard.

## Components (React, `frontend/src/ui.jsx`)

Use these instead of styling by hand:

| Styleguide item | Component |
|-----------------|-----------|
| Buttons: primary / secondary / tertiary | `<Button>` (primary), `<Button variant="secondary">`, `<Button variant="tertiary">`, `variant="danger"` |
| Link that looks like a button (downloads, exports) | `<a className={linkButton('secondary')}>` |
| Inputs | `className={inputClass}` |
| Chips / status pills | `<Badge tone="green\|amber\|red\|blue\|gray\|primary">`, `<StatusBadge status="Processed" />` |
| Tabs | `<Tabs tabs={[…]} active={…} onChange={…} />` |
| Alerts | `<Alert tone="success\|info\|warning\|error">`, or `<OkText>` / `<ErrorText>` |
| Cards | `<Card title="…" actions={…}>` |
| Page with title and actions | `<Page title="…" subtitle="…" actions={…}>` |
| Tables | `<Table columns={…} rows={…} rowKey={…} onRowClick={…} />` and `<Pager>` |

The `blue` and `ghost` button variants still work. They are the older names for `primary` and `secondary`.

## Pages that use plain CSS files

`components/Account`, `Catalogue`, `Offerings` and `frontend/src/pages/advising.css` keep their own class names
but read every colour and font from the variables above, so they already match. When you add a rule there,
write `color: var(--gray-600)`, not `color: #6b7280`.

`public/offerings.html` is the old standalone Sprint 1 page and is not part of the React app; it was left unchanged.
