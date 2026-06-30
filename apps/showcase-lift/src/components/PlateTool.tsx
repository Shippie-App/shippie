/**
 * Plate calculator tool (N2).
 * Type any target weight + pick bar → see plates per side.
 * Reuses solvePlates from utils/plate-calc.ts.
 */
import { useEffect, useRef, useState } from 'react';
import {
  solvePlates,
  DEFAULT_PLATES_KG,
  DEFAULT_PLATES_LB,
  DEFAULT_BAR_KG,
  DEFAULT_BAR_LB,
} from '../utils/plate-calc.ts';
import { useEscapeKey } from '../lib/use-escape-key.ts';
import type { Unit } from '../db/schema.ts';

interface Props {
  defaultUnit: Unit;
  onClose: () => void;
}

export function PlateTool({ defaultUnit, onClose }: Props) {
  const [unit, setUnit] = useState<Unit>(defaultUnit);
  const [target, setTarget] = useState('');
  const [bar, setBar] = useState(defaultUnit === 'lb' ? DEFAULT_BAR_LB : DEFAULT_BAR_KG);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeRef.current?.focus();
  }, []);

  useEscapeKey(onClose);

  // Update bar default when unit changes
  useEffect(() => {
    setBar(unit === 'lb' ? DEFAULT_BAR_LB : DEFAULT_BAR_KG);
  }, [unit]);

  const plates = unit === 'lb' ? DEFAULT_PLATES_LB : DEFAULT_PLATES_KG;
  const targetNum = parseFloat(target);
  const breakdown = !isNaN(targetNum) && targetNum > 0
    ? solvePlates({ targetLoad: targetNum, barWeight: bar, plates })
    : null;

  return (
    <div
      className="lift-sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Plate calculator"
      onClick={onClose}
    >
      <div className="lift-sheet lift-plate-tool" onClick={(e) => e.stopPropagation()}>
        <header className="lift-sheet__head">
          <p className="lift-sheet__title">Plate calculator</p>
          <p className="lift-sheet__sub">Load any bar — plates per side</p>
        </header>

        <div className="lift-sheet__row">
          <label>
            <span className="lift-sheet__label">Unit</span>
            <select
              className="lift-sheet__input"
              value={unit}
              onChange={(e) => setUnit(e.target.value as Unit)}
            >
              <option value="kg">kg</option>
              <option value="lb">lb</option>
            </select>
          </label>
          <label>
            <span className="lift-sheet__label">Bar ({unit})</span>
            <input
              type="number"
              inputMode="decimal"
              step="0.5"
              min="0"
              className="lift-sheet__input"
              value={bar}
              onChange={(e) => setBar(Number(e.target.value))}
            />
          </label>
        </div>

        <label>
          <span className="lift-sheet__label">Target ({unit})</span>
          <input
            type="number"
            inputMode="decimal"
            step="0.5"
            min="0"
            className="lift-sheet__input lift-plate-tool__target"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            placeholder={`e.g. ${unit === 'kg' ? '100' : '225'}`}
          />
        </label>

        {breakdown ? (
          <div className="lift-plate-tool__result">
            <p className="lift-plate-tool__achieved">
              {breakdown.exact ? (
                <span>Exactly {breakdown.achievedLoad} {unit}</span>
              ) : (
                <span>Closest: {breakdown.achievedLoad} {unit} (can't hit target exactly)</span>
              )}
            </p>
            <p className="lift-plate-tool__side-label">Each side:</p>
            {breakdown.plates.length === 0 ? (
              <p className="lift-plate-tool__empty">Bar only</p>
            ) : (
              <ul className="lift-plate-tool__plates">
                {breakdown.plates.map((p, i) => (
                  <li key={i} className="lift-plate-tool__plate">
                    {p} {unit}
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <p className="lift-plate-tool__prompt">Enter a target weight above.</p>
        )}

        <div className="lift-sheet__actions">
          <button
            ref={closeRef}
            type="button"
            className="lift-secondary-btn"
            onClick={onClose}
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
