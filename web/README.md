# Connected Site: handover framework UI

Next.js app for the ISPE × Takeda hackathon pitch ("One connected pharma site").

```bash
npm install
npm run dev     # http://localhost:3000
npm run build   # static build of all pages
```

## Structure

- `lib/content.ts`: all the content (checkpoints, handovers, interfaces, failures, pilot, research). Edit text here.
- `lib/nav.ts`: page order for the pitch. The pager and the ← → keys follow it.
- `components/`: interactive pieces (route map, swimlane, lifecycle stepper, handover tabs, filters, device mock-ups).
- `app/<page>/page.tsx`: one page per part of the pitch.
- `app/globals.css`: design tokens (one accent for signed handovers, red for failures, four area tints). Light and dark.
