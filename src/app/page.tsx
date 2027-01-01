'use client';

// Main page: state, handlers, hooks.

import { useCallback, useMemo, useRef, useState } from 'react';

import type { DeterminismConflict, DeterminismReport, ExecutionMode, PDADefinition, Transition } from '../types/pda';
import {
  analyseDeterminism,
  cloneDefinition,
  exampleByKey,
  examples,
  validateDefinition,
  validateInput,
} from '../engine';
import { usePDASimulation } from '../hooks/usePDASimulation';
import type { DefinitionDraft } from '../lib/definition';
import {
  parseDraft,
  parseDefinitionFile,
  serialiseDefinition,
  toDraft,
} from '../lib/definition';
import { AnalysisPanel } from '../components/AnalysisPanel';
import { DefinitionEditor } from '../components/DefinitionEditor';
import { InputTape } from '../components/InputTape';
import { PlaybackControls } from '../components/PlaybackControls';
import { StackPanel } from '../components/StackPanel';
import { StateDiagram } from '../components/StateDiagram';
import { StepLog } from '../components/StepLog';
import { TransitionEditor } from '../components/TransitionEditor';

import { useKeyboard } from '../hooks/useKeyboard';
import { useTheme } from '../hooks/useTheme';
import { HowItWorks } from '../components/HowItWorks';

/** Blank slate used by Clear All. */
const EMPTY_DRAFT: DefinitionDraft = {
  states: 'q0, q1*',
  inputAlphabet: 'a, b',
  stackAlphabet: 'Z0, A',
  initialStackSymbol: 'Z0',
  acceptance: 'final-state',
};

const FIRST_EXAMPLE = examples[0];

export default function Home() {
  const { theme, toggleTheme } = useTheme();

  // Seeded straight from the first example rather than loaded in a mount effect.
  // Doing it in an effect meant the first render simulated a machine with no
  // transitions, so the server-rendered banner read "Rejected" until hydration.
  const [name, setName] = useState(FIRST_EXAMPLE.definition.name);
  const [draft, setDraft] = useState<DefinitionDraft>(() =>
    toDraft(FIRST_EXAMPLE.definition)
  );
  const [transitions, setTransitions] = useState<Transition[]>(() =>
    FIRST_EXAMPLE.definition.transitions.map(t => ({ ...t }))
  );
  const [testInput, setTestInput] = useState(FIRST_EXAMPLE.testString);
  const [mode, setMode] = useState<ExecutionMode>(FIRST_EXAMPLE.mode);
  const [selectedExample, setSelectedExample] = useState<string>(FIRST_EXAMPLE.key);

  const [setupOpen, setSetupOpen] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const definition = useMemo<PDADefinition | null>(() => {
    try {
      return parseDraft(draft, transitions, name);
    } catch {
      return null;
    }
  }, [draft, transitions, name]);

  const validationIssues = useMemo(() => {
    if (definition === null) return [];
    return [
      ...validateDefinition(definition),
      ...validateInput(definition, testInput),
    ];
  }, [definition, testInput]);

  const determinismReport = useMemo<DeterminismReport | null>(() => {
    return definition === null ? null : analyseDeterminism(definition);
  }, [definition]);

  const hasErrors =
    validationIssues.some(i => i.severity === 'error') || definition === null;

  const simulation = usePDASimulation({
    definition: hasErrors ? null : definition,
    input: testInput,
    mode,
  });

  const { trace, frontier, selectedBranch, stepIndex, lastStep } = simulation;
  const atEnd = stepIndex >= lastStep;

  const loadExample = useCallback((key: string) => {
    const example = exampleByKey[key];
    const def = cloneDefinition(example.definition);
    setName(def.name);
    setDraft(toDraft(def));
    setTransitions([...def.transitions]);
    setTestInput(example.testString);
    setMode(example.mode);
    setSelectedExample(key);
  }, []);

  // Hand edits mean the machine is no longer the example it came from.
  const updateDraft = useCallback((next: DefinitionDraft) => {
    setDraft(next);
    setSelectedExample('');
  }, []);

  const updateTransitions = useCallback((next: Transition[]) => {
    setTransitions(next);
    setSelectedExample('');
  }, []);

  const saveConfig = useCallback(() => {
    if (definition === null) return;
    const json = serialiseDefinition(definition, testInput, mode);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${name.replace(/\s+/g, '-')}.pda.json`;
    a.click();
    URL.revokeObjectURL(url);
  }, [definition, testInput, mode, name]);

  const loadConfig = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = evt => {
      try {
        const { definition: loaded, testString, mode: loadedMode } = parseDefinitionFile(
          evt.target?.result as string
        );
        setName(loaded.name);
        setDraft(toDraft(loaded));
        setTransitions([...loaded.transitions]);
        setTestInput(testString);
        setMode(loadedMode);
        setSelectedExample('');
      } catch (err) {
        alert(`Failed to load: ${String(err)}`);
      }
    };
    reader.readAsText(file);
    event.target.value = '';
  }, []);

  const clearAll = useCallback(() => {
    setName('Custom PDA');
    setDraft(EMPTY_DRAFT);
    setTransitions([]);
    setTestInput('');
    setSelectedExample('');
  }, []);

  useKeyboard({
    onReset: simulation.reset,
    onStepForward: simulation.stepForward,
    onStepBackward: simulation.stepBackward,
    onTogglePlay: simulation.togglePlay,
  });

  // Hard conflicts are set last so they win when a transition has both kinds.
  const conflictKinds = new Map<string, DeterminismConflict['kind']>();
  for (const kind of ['soft', 'hard'] as const) {
    for (const conflict of determinismReport?.conflicts ?? []) {
      if (conflict.kind !== kind) continue;
      for (const id of conflict.transitionIds) conflictKinds.set(id, kind);
    }
  }

  // Diagram state: which nodes are active, which transitions fire to reach them.
  const activeStates = useMemo(
    () =>
      new Set(
        frontier
          .filter(i => trace?.nodes[i].status !== 'dead-end')
          .map(i => trace?.nodes[i].config.state ?? '')
      ),
    [trace, frontier]
  );
  const acceptedStates = useMemo(
    () =>
      new Set(
        frontier
          .filter(i => trace?.nodes[i].status === 'accepted')
          .map(i => trace?.nodes[i].config.state ?? '')
      ),
    [trace, frontier]
  );
  const deadStates = useMemo(
    () =>
      new Set(
        frontier
          .filter(i => trace?.nodes[i].status === 'dead-end')
          .map(i => trace?.nodes[i].config.state ?? '')
      ),
    [trace, frontier]
  );
  const activeTransitionIds = useMemo(
    () =>
      new Set(
        frontier
          // Dead branches stay in the frontier, but they moved on an earlier step.
          .filter(i => trace?.nodes[i].depth === stepIndex)
          .flatMap(i => (trace?.nodes[i].via ? [trace.nodes[i].via!.id] : []))
      ),
    [trace, frontier, stepIndex]
  );

  const analysis = (
    <AnalysisPanel issues={validationIssues} determinismReport={determinismReport} />
  );

  return (
    <div className="app">
      <header className="app-header">
        <div className="app-title">
          <h1>PDA Visualiser</h1>
          <span className="app-subtitle">Interactive Pushdown Automata Simulator</span>
        </div>
        <button
          type="button"
          className="theme-toggle"
          onClick={toggleTheme}
          aria-label="Toggle theme"
        >
          {theme === 'dark' ? '☀\uFE0E' : '☾'}
        </button>
      </header>

      <div className="app-body">
        <aside className="sidebar">
          <div className="sidebar-section">
            <h3 className="sidebar-title">Examples</h3>
            <div className="example-grid">
              {examples.map(example => (
                <button
                  key={example.key}
                  type="button"
                  className={`example-card${
                    example.key === selectedExample ? ' active' : ''
                  }`}
                  onClick={() => loadExample(example.key)}
                >
                  <span className="example-name">{example.definition.name}</span>
                  <span className="example-desc">{example.description}</span>
                  <span className={`example-mode mode-${example.mode}`}>
                    {example.mode.toUpperCase()}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            className="btn btn-secondary btn-full setup-toggle"
            onClick={() => setSetupOpen(!setupOpen)}
            aria-expanded={setupOpen}
          >
            {setupOpen ? 'Hide machine editor' : 'Edit machine'}
          </button>

          <div className={`setup${setupOpen ? ' open' : ''}`}>
            <div className="sidebar-section">
              <h3 className="sidebar-title">Import / Export</h3>
              <div className="file-actions">
                <button
                  type="button"
                  className="btn btn-secondary btn-full"
                  onClick={() => fileInputRef.current?.click()}
                >
                  ↑ Load from file
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-full"
                  onClick={saveConfig}
                  disabled={definition === null}
                >
                  ↓ Save to file
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,.pda.json"
                  onChange={loadConfig}
                  style={{ display: 'none' }}
                />
              </div>
            </div>

            <DefinitionEditor draft={draft} onUpdate={updateDraft} onClear={clearAll} />
            <TransitionEditor
              transitions={transitions}
              onUpdate={updateTransitions}
              conflictKinds={conflictKinds}
            />
          </div>
        </aside>

        <main className="main-content">
          <div className="stage">
            <div className="viz-panel">
              <div className="viz-panel-header">
                <span className="viz-panel-title">State Diagram</span>
                <div className="mode-toggle">
                  <label>
                    <input
                      type="radio"
                      value="dpda"
                      checked={mode === 'dpda'}
                      onChange={() => setMode('dpda')}
                    />
                    DPDA
                  </label>
                  <label>
                    <input
                      type="radio"
                      value="npda"
                      checked={mode === 'npda'}
                      onChange={() => setMode('npda')}
                    />
                    NPDA
                  </label>
                </div>
              </div>
              {definition && (
                <StateDiagram
                  definition={definition}
                  state={{ active: activeStates, accepted: acceptedStates, dead: deadStates, activeTransitions: activeTransitionIds }}
                  theme={theme}
                  stepIndex={stepIndex}
                  stepMs={simulation.speedMs}
                />
              )}
            </div>
            <StackPanel
              trace={trace}
              frontier={frontier}
              mode={mode}
              selectedBranch={selectedBranch}
              onSelectBranch={simulation.selectBranch}
              initialStackSymbol={definition?.initialStackSymbol ?? null}
            />
          </div>

          <InputTape input={testInput} position={trace?.nodes[selectedBranch ?? 0].config.inputPosition ?? 0} />

          {/* An error disables Play, so the reason goes above the controls. */}
          {hasErrors && analysis}

          <div className="viz-panel">
            <div className="viz-panel-header">
              <span className="viz-panel-title">Simulation</span>
              {trace && (
                <span className={`verdict${atEnd ? ` verdict-${trace.verdict}` : ''}`}>
                  {atEnd ? trace.verdict : stepIndex === 0 ? 'ready' : 'running'}
                </span>
              )}
            </div>
            <div className="viz-panel-content">
              <PlaybackControls simulation={simulation} disabled={hasErrors}>
                <label className="input-row">
                  <span>Input</span>
                  <input
                    type="text"
                    className="form-input"
                    value={testInput}
                    onChange={e => setTestInput(e.target.value)}
                    placeholder="Type input string"
                    aria-label="Input string"
                  />
                </label>
              </PlaybackControls>
              {trace && (
                <p className="sim-message">
                  {atEnd ? trace.message : 'Play or step to the end to see the result.'}
                </p>
              )}
            </div>
          </div>

          {!hasErrors && analysis}

          <StepLog trace={trace} path={simulation.selectedPath} />
          <HowItWorks />
        </main>
      </div>
    </div>
  );
}