# APEX Speciality Clinic: practice dashboard (demo)

A dermatology clinic management dashboard covering leads CRM, appointment calendar, patients, payments, reports and settings. It runs entirely in the browser and keeps its data in `localStorage`. There is no backend and you need no API keys.

- **Live:** `/apex-clinic/admin/` on the site's GitHub Pages address (public site: `/apex-clinic/`)
- **Stack:** React 18 · TypeScript · Vite 6 · Tailwind CSS v4 · React Router (hash) · Recharts · framer-motion · react-hook-form + zod · Lucide

## How website leads reach the dashboard

The public site (`apex-clinic/index.html`) saves each consultation request to `localStorage["apex.leads"]`. The dashboard is served from the same origin. It imports any new rows on load, on window focus, and when another tab changes that key (the `storage` event). Imported rows are tagged with source **Website**. Manual leads (walk-in, phone, WhatsApp, Instagram, referral) are added in the Leads module. Both kinds go into the same CRM.

Because the data lives in the browser, a lead submitted on one device only appears in a dashboard opened in the same browser. That's fine for a demo. A production version would swap `src/data/store.tsx` for an API with the same `DataApi` interface (`src/types.ts`).

## Develop

```bash
cd apex-admin
npm install
npm run dev      # http://localhost:5173
npm run build    # type-checks, then writes ../apex-clinic/admin (commit this for GitHub Pages)
```

## Structure

```
src/
  types.ts                 domain contract (types, constants, DataApi)
  data/                    localStorage store, seed generator, selectors, website sync
  components/ui/           design-system primitives (Button, Card, Modal, SlideOver, Toast…)
  components/layout/       sidebar, top bar, ⌘K search, notifications
  features/appointments/   shared scheduling modal
  pages/                   overview, leads, appointments, patients, payments, reports, settings, login
```

The demo data is fictional. Phone numbers use the `90000 xxxxx` range, emails use `example.com`, and dates are generated relative to today. Settings → Data lets you reset it.

## Credits

- **[@abhee7](https://github.com/abhee7)**: practice dashboard and the website-to-dashboard lead integration
- **Parth Patil ([@parthh001](https://github.com/parthh001))**: the original APEX Speciality Clinic website and portfolio this project builds on
