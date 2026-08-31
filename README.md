# Wallspace

A browser-based room poster planner. Wallspace calibrates a wall photo from a known reference, arranges measured poster frames, and uses one shared artwork across all poster masks. Projects remain on the device and can also be exported as portable `.wallspace` files.

**[Open Wallspace](https://nielstron.github.io/imageplanner/)**

## Local development

Requires Node.js 22 or newer.

```bash
npm install
npm run dev
```

Open <http://localhost:5173>.

## Validation

```bash
npm test
npm run lint
```

`npm test` builds the app and verifies the generated static site and core planner features.
