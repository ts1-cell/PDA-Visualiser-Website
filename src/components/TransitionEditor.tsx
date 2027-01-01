'use client';

// Transition table with add/remove and conflict highlighting.

import React, { useState } from 'react';

import type { DeterminismConflict, Transition } from '../types/pda';
import { formatTransition } from '../engine';
import { nextTransitionId } from '../lib/definition';

interface TransitionEditorProps {
  transitions: Transition[];
  onUpdate: (transitions: Transition[]) => void;
  conflictKinds: ReadonlyMap<string, DeterminismConflict['kind']>;
}

const FIELDS = [
  ['from', 'From state', 'q0'],
  ['read', 'Read', 'ε'],
  ['pop', 'Pop', 'ε'],
  ['push', 'Push', 'ε'],
  ['to', 'To state', 'q1'],
];

export const TransitionEditor: React.FC<TransitionEditorProps> = ({
  transitions,
  onUpdate,
  conflictKinds,
}) => {
  const [formData, setFormData] = useState<Record<string, string>>({
    from: '',
    read: '',
    pop: '',
    push: '',
    to: '',
  });

  const set = (key: string, value: string) =>
    setFormData(prev => ({ ...prev, [key]: value }));

  const add = () => {
    // `read` is left alone: a space can be a real input symbol.
    const from = formData.from.trim();
    const to = formData.to.trim();
    if (!from || !to) return;
    onUpdate([
      ...transitions,
      {
        id: nextTransitionId(transitions),
        from,
        read: formData.read || 'ε',
        pop: formData.pop.trim() || 'ε',
        push: formData.push.trim() || 'ε',
        to,
      },
    ]);
    setFormData({ from: '', read: '', pop: '', push: '', to: '' });
  };

  const remove = (id: string) =>
    onUpdate(transitions.filter(t => t.id !== id));

  return (
    <div className="sidebar-section">
      <h3 className="sidebar-title">Add Transition</h3>
      <div className="form-grid transition-form">
        {FIELDS.map(([key, label, placeholder]) => (
          <label key={key} className="form-label">
            {label}
            <input
              type="text"
              className="form-input"
              placeholder={placeholder}
              value={formData[key]}
              onChange={e => set(key, e.target.value)}
            />
          </label>
        ))}
      </div>
      <button type="button" className="btn btn-primary btn-full" onClick={add}>
        Add Transition
      </button>

      {transitions.length > 0 && (
        <>
          <h3 className="sidebar-title mt-4">Transitions ({transitions.length})</h3>
          <div className="transition-list">
            {transitions.map(t => (
              <div
                key={t.id}
                className={`transition-item${
                  conflictKinds.has(t.id) ? ` conflict-${conflictKinds.get(t.id)}` : ''
                }`}
              >
                {/* Full δ(q, a, X) → (p, γ) form: the target state has to be
                    visible or the list cannot be proof-read. */}
                <span>{formatTransition(t)}</span>
                <button
                  type="button"
                  className="transition-remove"
                  onClick={() => remove(t.id)}
                  aria-label={`Remove transition ${t.id}`}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
};
