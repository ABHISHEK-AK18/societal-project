import React, { useEffect, useRef, useState } from 'react';
import { BarChart3, Pause, Play, RotateCcw } from 'lucide-react';
import type {
  EvaluationBenchmarkResponse,
  SimulationComparisonResult,
  SimulationFrame,
} from '../types/crisis';

const SimulationGridCanvas: React.FC<{
  title: string;
  subtitle: string;
  frame: SimulationFrame;
  disasterType: 'flood' | 'fire' | 'earthquake';
  gridSize: number;
}> = ({ title, subtitle, frame, disasterType, gridSize }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = canvas.width;
    const cell = size / gridSize;
    ctx.clearRect(0, 0, size, size);

    for (let r = 0; r < gridSize; r++) {
      for (let c = 0; c < gridSize; c++) {
        const h = frame.hazardGrid[r]?.[c] ?? 0;
        const rescued = frame.rescuedGrid[r]?.[c] === 1;

        if (rescued) {
          ctx.fillStyle = '#DCFCE7';
        } else if (h >= 0.15) {
          if (disasterType === 'flood') {
            const alpha = Math.min(0.95, 0.2 + h * 0.78);
            ctx.fillStyle = `rgba(29, 78, 216, ${alpha})`;
          } else if (disasterType === 'fire') {
            const alpha = Math.min(0.95, 0.25 + h * 0.75);
            ctx.fillStyle = `rgba(220, 38, 38, ${alpha})`;
          } else {
            const alpha = Math.min(0.95, 0.22 + h * 0.75);
            ctx.fillStyle = `rgba(217, 119, 6, ${alpha})`;
          }
        } else {
          ctx.fillStyle = '#F8FAFC';
        }

        ctx.fillRect(c * cell, r * cell, cell, cell);
        ctx.strokeStyle = '#E2E8F0';
        ctx.lineWidth = 0.5;
        ctx.strokeRect(c * cell, r * cell, cell, cell);
      }
    }

    // Draw rescue agents and target dispatch vectors
    for (const agent of frame.agents) {
      const ax = (agent.c + 0.5) * cell;
      const ay = (agent.r + 0.5) * cell;

      if (agent.target) {
        const tx = (agent.target[1] + 0.5) * cell;
        const ty = (agent.target[0] + 0.5) * cell;
        ctx.beginPath();
        ctx.setLineDash([4, 3]);
        ctx.moveTo(ax, ay);
        ctx.lineTo(tx, ty);
        ctx.strokeStyle = '#0F172A';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.setLineDash([]);
      }

      ctx.beginPath();
      ctx.arc(ax, ay, Math.max(4.5, cell * 0.3), 0, Math.PI * 2);
      ctx.fillStyle = agent.status === 'on_scene' ? '#15803D' : '#0F172A';
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }
  }, [frame, disasterType, gridSize]);

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
          <p className="text-xs text-slate-500">{subtitle}</p>
        </div>
        <span className="text-xs font-mono text-slate-700 tabular-nums">
          T+{frame.simMinutes}m
        </span>
      </div>
      <div className="flex justify-center">
        <canvas
          ref={canvasRef}
          width={352}
          height={352}
          data-testid={`sim-canvas-${title.toLowerCase().includes('crisisweave') ? 'crisisweave' : 'manual'}`}
          className="w-full max-w-[352px] aspect-square rounded-lg border border-slate-200"
        />
      </div>
      <div className="grid grid-cols-3 gap-2 pt-1 text-xs border-t border-slate-100 tabular-nums">
        <div>
          <div className="text-slate-500">Hazard Cells</div>
          <div className="font-mono font-semibold text-slate-900">{frame.activeHazardCells}</div>
        </div>
        <div>
          <div className="text-slate-500">Stabilized</div>
          <div className="font-mono font-semibold text-emerald-700">{frame.rescuedCells}</div>
        </div>
        <div>
          <div className="text-slate-500">Assisted</div>
          <div className="font-mono font-semibold text-slate-900">{frame.peopleAssisted}</div>
        </div>
      </div>
    </div>
  );
};

export const SimulationWorkspace: React.FC<{ isOfflineMode: boolean }> = ({ isOfflineMode }) => {
  const [disasterType, setDisasterType] = useState<'flood' | 'fire' | 'earthquake'>('flood');
  const [windDir, setWindDir] = useState<string>('NE');
  const [teamCount, setTeamCount] = useState<number>(4);
  const [simResult, setSimResult] = useState<SimulationComparisonResult | null>(null);
  const [stepIdx, setStepIdx] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [simLoading, setSimLoading] = useState<boolean>(false);
  const [simError, setSimError] = useState<string>('');

  const [benchmark, setBenchmark] = useState<EvaluationBenchmarkResponse | null>(null);
  const [benchmarkLoading, setBenchmarkLoading] = useState<boolean>(false);

  const runSimulation = async (
    nextType = disasterType,
    nextWind = windDir,
    nextTeams = teamCount,
  ) => {
    if (isOfflineMode) {
      setSimError('Python simulation engine requires local backend connectivity.');
      return;
    }
    setSimLoading(true);
    setSimError('');
    setIsPlaying(false);
    try {
      const resp = await fetch('/api/py/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          disasterType: nextType,
          gridSize: 16,
          steps: 20,
          windDir: nextWind,
          teamCount: nextTeams,
          seed: nextType === 'flood' ? 101 : nextType === 'fire' ? 202 : 303,
        }),
      });
      const data = (await resp.json()) as SimulationComparisonResult & { error?: string };
      if (!resp.ok) {
        setSimError(data.error || 'Simulation failed.');
      } else {
        setSimResult(data);
        setStepIdx(data.crisisweave.frames.length - 1);
      }
    } catch (err) {
      setSimError(err instanceof Error ? err.message : 'Unable to reach Python simulation engine.');
    } finally {
      setSimLoading(false);
    }
  };

  const fetchBenchmarks = async () => {
    if (isOfflineMode) return;
    setBenchmarkLoading(true);
    try {
      const resp = await fetch('/api/py/evaluate');
      if (resp.ok) {
        const data = (await resp.json()) as EvaluationBenchmarkResponse;
        setBenchmark(data);
      }
    } finally {
      setBenchmarkLoading(false);
    }
  };

  useEffect(() => {
    void runSimulation('flood', 'NE', 4);
    void fetchBenchmarks();
  }, []);

  useEffect(() => {
    if (!isPlaying || !simResult) return;
    const maxStep = simResult.crisisweave.frames.length - 1;
    const timer = window.setInterval(() => {
      setStepIdx((prev) => {
        if (prev >= maxStep) {
          setIsPlaying(false);
          return maxStep;
        }
        return prev + 1;
      });
    }, 320);
    return () => window.clearInterval(timer);
  }, [isPlaying, simResult]);

  const cwFrame = simResult?.crisisweave.frames[stepIdx] ?? null;
  const manualFrame = simResult?.manualBaseline.frames[stepIdx] ?? null;

  return (
    <div className="space-y-8">
      {/* Simulation Configuration Toolbar */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Cellular Automaton Disaster Simulation Engine (Python)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Models hazard propagation and rescue team routing to compare CrisisWeave Priority Dispatch against Manual FIFO Baseline
            </p>
          </div>
          <button
            type="button"
            onClick={() => void runSimulation()}
            disabled={simLoading || isOfflineMode}
            className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            {simLoading ? 'Running Python CA...' : 'Run Simulation'}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label htmlFor="sim-disaster-type" className="block text-xs font-medium text-slate-700 mb-1">
              Disaster Hazard Type
            </label>
            <select
              id="sim-disaster-type"
              value={disasterType}
              onChange={(e) => {
                const val = e.target.value as 'flood' | 'fire' | 'earthquake';
                setDisasterType(val);
                void runSimulation(val, windDir, teamCount);
              }}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              <option value="flood">Flash Flood (Elevation Runoff)</option>
              <option value="fire">Industrial Fire (Wind Propagation)</option>
              <option value="earthquake">Seismic Tremor (Aftershock Risk)</option>
            </select>
          </div>

          <div>
            <label htmlFor="sim-wind-dir" className="block text-xs font-medium text-slate-700 mb-1">
              Wind Direction (Fire Vector)
            </label>
            <select
              id="sim-wind-dir"
              value={windDir}
              onChange={(e) => setWindDir(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              {['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'].map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="sim-team-count" className="block text-xs font-medium text-slate-700 mb-1">
              Rescue Teams Deployed ({teamCount})
            </label>
            <input
              id="sim-team-count"
              type="range"
              min={2}
              max={6}
              value={teamCount}
              onChange={(e) => setTeamCount(Number(e.target.value))}
              className="w-full mt-2 accent-slate-900"
            />
          </div>
        </div>

        {simError && (
          <div role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
            {simError}
          </div>
        )}
      </section>

      {/* Comparative Results & Side-by-Side Cellular Automaton Canvases */}
      {simResult && cwFrame && manualFrame && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Report-to-Dispatch Time Reduction</div>
              <div className="mt-1 text-2xl font-bold font-mono text-emerald-700 tabular-nums">
                -{simResult.comparison.dispatchTimeReductionPct}%
              </div>
              <div className="mt-1 text-xs text-slate-600 tabular-nums">
                CrisisWeave {simResult.crisisweave.metrics.avgDispatchMinutes} min vs Manual{' '}
                {simResult.manualBaseline.metrics.avgDispatchMinutes} min
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">High-Urgency Zones Reached (&le;18 min)</div>
              <div className="mt-1 text-2xl font-bold font-mono text-slate-900 tabular-nums">
                {simResult.crisisweave.metrics.highUrgencyReachedPct}%
              </div>
              <div className="mt-1 text-xs text-slate-600 tabular-nums">
                Manual baseline: {simResult.manualBaseline.metrics.highUrgencyReachedPct}% (
                {simResult.comparison.highUrgencyGainPct >= 0 ? '+' : ''}
                {simResult.comparison.highUrgencyGainPct}% gain)
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Total People Assisted</div>
              <div className="mt-1 text-2xl font-bold font-mono text-slate-900 tabular-nums">
                {simResult.crisisweave.metrics.peopleAssisted}
              </div>
              <div className="mt-1 text-xs text-slate-600 tabular-nums">
                +{Math.max(0, simResult.comparison.additionalPeopleAssisted)} more than manual FIFO ({simResult.manualBaseline.metrics.peopleAssisted})
              </div>
            </div>
          </div>

          {/* Playback Scrubber */}
          <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={() => {
                if (stepIdx >= simResult.crisisweave.frames.length - 1) {
                  setStepIdx(0);
                }
                setIsPlaying((p) => !p);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              {isPlaying ? (
                <>
                  <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                  Pause
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5" aria-hidden="true" />
                  Play Spread
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setIsPlaying(false);
                setStepIdx(0);
              }}
              aria-label="Reset simulation timeline"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-100 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              Reset
            </button>

            <div className="flex-1 min-w-[200px] flex items-center gap-3">
              <label htmlFor="sim-timeline" className="text-xs font-medium text-slate-600 whitespace-nowrap">
                Timeline Tick:
              </label>
              <input
                id="sim-timeline"
                type="range"
                min={0}
                max={simResult.crisisweave.frames.length - 1}
                value={stepIdx}
                onChange={(e) => {
                  setIsPlaying(false);
                  setStepIdx(Number(e.target.value));
                }}
                className="flex-1 accent-slate-900"
              />
              <span className="text-xs font-mono text-slate-800 tabular-nums whitespace-nowrap">
                Step {stepIdx + 1} / {simResult.crisisweave.frames.length} (T+{cwFrame.simMinutes} min)
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <SimulationGridCanvas
              title="CrisisWeave Priority Dispatch"
              subtitle="Targets highest urgency + proximity score with dynamic routing"
              frame={cwFrame}
              disasterType={simResult.config.disasterType}
              gridSize={simResult.config.gridSize}
            />
            <SimulationGridCanvas
              title="Manual FIFO Baseline"
              subtitle="Dispatches in raw arrival order without spatial clustering"
              frame={manualFrame}
              disasterType={simResult.config.disasterType}
              gridSize={simResult.config.gridSize}
            />
          </div>
        </div>
      )}

      {/* 3-Scenario Quantitative Evaluation Benchmark (Objective 6) */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              3-Scenario Quantitative Evaluation Benchmark
            </h2>
            <p className="text-xs text-slate-500">
              Validates Objectives 2, 3, and 6 across three documented Bengaluru disaster test scenarios
            </p>
          </div>
          <div className="inline-flex items-center gap-1.5 text-xs text-slate-600">
            <BarChart3 className="w-4 h-4 text-slate-400" aria-hidden="true" />
            {benchmarkLoading ? 'Computing...' : 'Python Benchmark Suite'}
          </div>
        </div>

        {benchmark ? (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 pr-3 font-medium">Scenario</th>
                    <th className="py-2 px-2 text-right font-medium">Clustering Precision</th>
                    <th className="py-2 px-2 text-right font-medium">Duplicates Caught</th>
                    <th className="py-2 px-2 text-right font-medium">CrisisWeave Dispatch</th>
                    <th className="py-2 px-2 text-right font-medium">Manual Baseline</th>
                    <th className="py-2 px-2 text-right font-medium">Time Reduction</th>
                    <th className="py-2 pl-2 text-right font-medium">High-Urgency Reached</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {benchmark.scenarios.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50">
                      <td className="py-2.5 pr-3">
                        <div className="font-medium text-slate-900">{row.name}</div>
                        <div className="text-slate-500 capitalize">
                          {row.id} · {row.disasterType}
                        </div>
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono font-semibold text-emerald-700">
                        {row.clusteringPrecisionPct}%
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono text-slate-800">
                        {row.detectedDuplicates} / {row.expectedDuplicates}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono font-semibold text-slate-900">
                        {row.crisisweaveDispatchMin} min
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono text-slate-600">
                        {row.manualDispatchMin} min
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono font-semibold text-emerald-700">
                        -{row.dispatchReductionPct}%
                      </td>
                      <td className="py-2.5 pl-2 text-right font-mono text-slate-900">
                        {row.crisisweaveHighUrgencyPct}% (vs {row.manualHighUrgencyPct}%)
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600 tabular-nums">
              <span>
                Aggregate Clustering Precision:{' '}
                <strong className="text-emerald-700 font-mono">
                  {benchmark.aggregate.avgClusteringPrecisionPct}%
                </strong>{' '}
                (Target &ge; 85%)
              </span>
              <span>
                Mean Dispatch Reduction:{' '}
                <strong className="text-slate-900 font-mono">
                  -{benchmark.aggregate.avgDispatchTimeReductionPct}%
                </strong>
              </span>
              <span>
                Mean High-Urgency Coverage:{' '}
                <strong className="text-slate-900 font-mono">
                  {benchmark.aggregate.avgHighUrgencyReachedPct}%
                </strong>
              </span>
            </div>
          </>
        ) : (
          <p className="text-xs text-slate-500 py-4">
            Run online to execute the 3-scenario Python benchmark suite.
          </p>
        )}
      </section>
    </div>
  );
};
