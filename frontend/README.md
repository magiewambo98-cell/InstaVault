# InstaVault frontend

React 19 + Vite. See the [main README](../README.md) for setup, structure and deployment.

```bash
npm install
npm run dev      # http://localhost:5173, expects the backend on http://localhost:5000
npm run lint
npm test         # workspace-logic tests
npm run build    # production build in dist/
```

Set `VITE_API_URL` (see `.env.example`) to point at a deployed backend.
