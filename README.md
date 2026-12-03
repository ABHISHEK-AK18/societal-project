# CrisisWeave — Community Crisis Simulation & Response Intelligence

**BMS Institute of Technology and Management (BMSIT&M), Yelahanka, Bengaluru**  
Department of Computer Science and Engineering · Academic Year 2026–27 · Batch 18  
**Domain:** Safety, Accessibility and Social Inclusion (SDG 11 — Sustainable Cities & Communities)  
**Project Guide:** Prof. Belji T  
**Team:** Shravana A N (`1TD25CS277`), Abhishek A K (`1TE25CS009`), Mourya Reddy T M (`1TE25CS165`), Prajwal N Poojari (`26UG1BYCS483-T`)

---

## Overview

CrisisWeave is an explainable, human-in-the-loop disaster reporting, spatial clustering, urgency prioritization, rescue tracking, and hazard simulation platform built for resilient operation in both connected and network-isolated regions.

Every automated decision—near-duplicate report merging, DBSCAN-style spatial clustering, and weighted urgency scoring—exposes its exact mathematical breakdown and can be overridden by a human coordinator with a mandatory rationale recorded in an immutable audit log.

---

## System Architecture

```
React 19 + Vite PWA (IndexedDB Offline Outbox + Service Worker + Google Maps)
        │
        ├── Express Gateway (server.ts, Port 3000)
        │       ├── /api/py/* ─────────► Python 3 Processing Engine (Port 8001, stdlib-only)
        │       │                         • Haversine deduplication & spatial clustering
        │       │                         • Explainable urgency scoring & coordinator overrides
        │       │                         • Structured & free-text SMS parser
        │       │                         • Cellular Automaton + Agent-Based Rescue Simulator
        │       │                         • 3-scenario Evaluation Benchmark
        │       └── /api/maps-grounding ► Gemini API + Google Maps Grounding (nearby relief hubs)
        │
        └── Firebase Authentication & Firestore (Hardened RBAC Security Rules)
```

---

## Core Capabilities

1. **Coordinator Dashboard & Live Google Maps Tracking**
   - Tracks ranked affected zones and rescue unit locations on an interactive Google Map (`@vis.gl/react-google-maps`, `AdvancedMarker`) with an instant offline vector grid fallback for isolated deployments.
   - Displays transparent urgency factor breakdowns (severity, affected population, vulnerable groups, time elapsed, report density) with one-click Coordinator Manual Override and mandatory rationale logging.
   - Tracks rescue teams (availability, ETA, assignment) and relief supply inventories (water, medical kits, rescue boats, dry rations, solar lamps).
   - Queries real-world nearby hospitals, relief shelters, and fire stations using Google Maps Grounding (`/api/maps-grounding`).

2. **Resilient Citizen Web & SMS Intake (Offline-First PWA)**
   - Progressive Web App with Workbox service worker, Web App Manifest, and in-app install prompt.
   - Store-and-forward IndexedDB outbox: reports submitted during network outages are safely persisted locally, processed via a client-side fallback clustering engine, and automatically synced to the Python backend & Firestore on reconnection with zero data loss.
   - Structured & free-text SMS payload parser (achieves ≥ 90% automated field capture on benchmark SMS strings).

3. **Disaster Simulation & Evaluation Workspace**
   - 2D Cellular Automaton hazard spread (`flood`, `fire`, `earthquake`) paired with side-by-side Agent-Based Rescue Simulation comparing **CrisisWeave Priority Dispatch** against a **Manual FIFO Baseline**.
   - Reproducible 3-scenario benchmark suite verifying clustering precision, average dispatch-time reduction, and SMS capture rates.

4. **Field Operative Authentication & Governance**
   - Firebase Google Sign-In with role-based access control (`citizen`, `field_operative`, `coordinator`, `admin`) enforced by hardened `firestore.rules`.
   - PII isolation in an owner/admin-only private subcollection, immutable audit logs, and live coordinator weight tuning.

---

## Local Setup & Running

### Prerequisites
- **Node.js 20+** and **npm**
- **Python 3.9+** (uses only the Python standard library—no `pip install` or virtual environment required)

### Start Locally

```bash
npm install
npm run dev
```

`npm run dev` runs `tsx server.ts`, which automatically spawns the Python 3 processing engine (`python_backend/server.py` on `127.0.0.1:8001`) and serves the Express API + Vite frontend on **`http://localhost:3000`**.

### Environment Variables (`.env.example`)
- `GEMINI_API_KEY`: Server-side key for `/api/maps-grounding` (Google Maps Grounding).
- `VITE_GOOGLE_MAPS_API_KEY`: Browser key for the Maps JavaScript API.
- `PYTHON_ENGINE_PORT` *(optional)*: Defaults to `8001`.

---

## Running Tests & Verification

### 1. Python Backend Unit Tests
```bash
python3 -m unittest discover -s python_backend -p 'test_*.py' -v
```
Tests Haversine accuracy, near-duplicate report merging, explainable urgency override reconciliation, SMS parsing accuracy (≥ 90%), simulation dispatch-time improvement, and 3-scenario evaluation metrics.

### 2. TypeScript Logic & Firestore Security Rules Tests
```bash
npx tsx --test src/utils/crisisLogic.test.ts firestore.rules.test.ts
```

### 3. Firestore Rules Static Lint
```bash
npx eslint firestore.rules
```

### 4. Production Build & Type Check
```bash
npm run lint
npm run build
```

---

## Testing Offline Store-and-Forward

1. Open the app at `http://localhost:3000` and switch to **Citizen & SMS Report**.
2. Toggle **Simulate Network Outage** (or disable networking in browser DevTools).
3. Submit a distress report—confirm it is queued in the **Offline Outbox (IndexedDB)** and immediately reflected in local clustering.
4. Click **Restore Connectivity**—confirm the queued report flushes automatically to the Python backend and clears the outbox with zero data loss.
