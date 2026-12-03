import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';

dotenv.config();

const PORT = 3000;
const PYTHON_PORT = Number(process.env.PYTHON_ENGINE_PORT || 8001);
const PYTHON_BASE_URL = `http://127.0.0.1:${PYTHON_PORT}`;
const IS_PROD = process.env.NODE_ENV === 'production';

// Server-side Gemini SDK client (never exposed to browser)
function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in the server environment.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

let pythonProc: ChildProcess | null = null;

function startPythonEngine(): void {
  const scriptPath = path.resolve(process.cwd(), 'python_backend', 'server.py');
  pythonProc = spawn('python3', [scriptPath], {
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: false,
    env: {
      ...process.env,
      PYTHON_ENGINE_PORT: String(PYTHON_PORT),
    },
  });

  pythonProc.stdout?.on('data', (chunk) => {
    process.stdout.write(chunk);
  });

  pythonProc.stderr?.on('data', (chunk) => {
    process.stderr.write(chunk);
  });

  pythonProc.on('exit', (code) => {
    console.warn(`[CrisisWeave] Python engine exited with code ${code}`);
    pythonProc = null;
  });
}

async function waitForPythonEngine(maxAttempts = 25): Promise<boolean> {
  for (let i = 0; i < maxAttempts; i++) {
    try {
      const resp = await fetch(`${PYTHON_BASE_URL}/py/health`);
      if (resp.ok) {
        return true;
      }
    } catch {
      // Wait and retry
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  return false;
}

async function proxyToPython(req: Request, res: Response, pyPath: string): Promise<void> {
  try {
    const method = req.method.toUpperCase();
    const init: RequestInit = {
      method,
      headers: { 'Content-Type': 'application/json' },
    };
    if (method !== 'GET' && method !== 'HEAD') {
      init.body = JSON.stringify(req.body ?? {});
    }
    const pyResp = await fetch(`${PYTHON_BASE_URL}${pyPath}`, init);
    const text = await pyResp.text();
    res.status(pyResp.status).type('application/json').send(text);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Python engine unavailable';
    res.status(503).json({ error: `Python backend unreachable: ${message}` });
  }
}

async function startServer(): Promise<void> {
  startPythonEngine();
  const pyReady = await waitForPythonEngine();
  if (!pyReady) {
    console.warn('[CrisisWeave] Python backend did not respond within startup timeout.');
  }

  const app = express();
  app.use(express.json({ limit: '512kb' }));

  app.get('/api/health', async (_req: Request, res: Response) => {
    let pythonStatus = 'offline';
    let pythonRuntime = 'unknown';
    try {
      const r = await fetch(`${PYTHON_BASE_URL}/py/health`);
      if (r.ok) {
        const j = (await r.json()) as { status?: string; runtime?: string };
        pythonStatus = j.status || 'ok';
        pythonRuntime = j.runtime || 'Python 3';
      }
    } catch {
      pythonStatus = 'offline';
    }
    res.json({
      status: 'ok',
      pythonEngine: pythonStatus,
      pythonRuntime,
      mapsGroundingReady: Boolean(process.env.GEMINI_API_KEY),
    });
  });

  // Python Data Processing & Simulation Routes
  app.post('/api/py/process-reports', (req, res) => void proxyToPython(req, res, '/py/process-reports'));
  app.post('/api/py/parse-sms', (req, res) => void proxyToPython(req, res, '/py/parse-sms'));
  app.post('/api/py/simulate', (req, res) => void proxyToPython(req, res, '/py/simulate'));
  app.get('/api/py/evaluate', (req, res) => void proxyToPython(req, res, '/py/evaluate'));

  // Google Maps Grounding via Gemini 4 Hydrogen (server-side @google/genai)
  app.post('/api/maps-grounding', async (req: Request, res: Response) => {
    const { query, lat, lng, zoneName, category } = req.body ?? {};
    const safeLat = typeof lat === 'number' && Number.isFinite(lat) && lat >= -90 && lat <= 90 ? lat : 13.1007;
    const safeLng = typeof lng === 'number' && Number.isFinite(lng) && lng >= -180 && lng <= 180 ? lng : 77.5963;
    const safeZone = typeof zoneName === 'string' ? zoneName.slice(0, 100) : 'Yelahanka, Bengaluru';
    const safeCategory = typeof category === 'string' ? category.slice(0, 40) : 'emergency';
    const userPrompt =
      typeof query === 'string' && query.trim().length >= 3
        ? query.trim().slice(0, 320)
        : `Find the nearest hospitals, fire stations, emergency shelters, and open relief hubs near ${safeZone} for a ${safeCategory} response. Provide brief, practical guidance on distance and access roads.`;

    try {
      const ai = getGeminiClient();
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: userPrompt,
        config: {
          tools: [{ googleMaps: {} }],
          toolConfig: {
            retrievalConfig: {
              latLng: {
                latitude: safeLat,
                longitude: safeLng,
              },
            },
          },
        },
      });

      const rawChunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      const places: Array<{ title: string; uri: string; snippets: string[] }> = [];
      for (const chunk of rawChunks) {
        const mapsObj = (chunk as {
          maps?: {
            uri?: string;
            title?: string;
            placeAnswerSources?: { reviewSnippets?: Array<{ content?: string }> };
          };
        }).maps;
        if (mapsObj?.uri) {
          const snippets = (mapsObj.placeAnswerSources?.reviewSnippets ?? [])
            .map((s) => s.content)
            .filter((s): s is string => typeof s === 'string' && s.trim().length > 0);
          places.push({
            title: mapsObj.title || 'Google Maps Location',
            uri: mapsObj.uri,
            snippets,
          });
        }
      }

      res.json({
        summary: response.text ?? '',
        places,
        coordinates: { lat: safeLat, lng: safeLng },
      });
    } catch (err) {
      const rawMessage = err instanceof Error ? err.message : 'Maps grounding lookup failed';
      const isQuota =
        rawMessage.includes('429') ||
        rawMessage.includes('RESOURCE_EXHAUSTED') ||
        rawMessage.toLowerCase().includes('quota');
      const coordQuery = `${safeLat.toFixed(5)},${safeLng.toFixed(5)}`;
      const directMapsLinks = [
        {
          title: `Nearest Hospitals near ${safeZone}`,
          uri: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`hospital emergency near ${coordQuery}`)}`,
        },
        {
          title: `Fire Stations near ${safeZone}`,
          uri: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`fire station near ${coordQuery}`)}`,
        },
        {
          title: `Relief Shelters & Community Centers near ${safeZone}`,
          uri: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`community hall shelter near ${coordQuery}`)}`,
        },
      ];
      res.status(isQuota ? 429 : 502).json({
        error: isQuota
          ? 'Live AI Maps Grounding is temporarily rate-limited on the current API quota. Use the direct Google Maps emergency infrastructure links below.'
          : 'Unable to reach live Maps Grounding right now. Use the direct Google Maps emergency infrastructure links below.',
        quotaLimited: isQuota,
        directMapsLinks,
      });
    }
  });

  if (IS_PROD) {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`[CrisisWeave Server] Running on http://localhost:${PORT}`);
  });

  const cleanup = () => {
    if (pythonProc) {
      pythonProc.kill('SIGTERM');
    }
    httpServer.close();
    process.exit(0);
  };

  process.on('SIGINT', cleanup);
  process.on('SIGTERM', cleanup);
}

startServer().catch((err) => {
  console.error('[CrisisWeave] Failed to start server:', err);
  process.exit(1);
});
