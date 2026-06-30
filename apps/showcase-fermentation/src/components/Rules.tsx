// Ferment — calculators. Five tabs: Baker's %, DDT, Brine, Beer, Q10.
// All maths flows through the pure calculators in lib/calculators.ts.

import { useState } from 'react';
import {
  bakersWeights,
  desiredDoughWaterTemp,
  frictionFactor,
  brineSalt,
  beerAbvAndAttenuation,
  type MixingMethod,
} from '../lib/calculators.ts';
import { q10Rate } from '../lib/engine.ts';
import { C, FONT } from '../lib/theme.ts';

type RuleTab = 'bakers' | 'ddt' | 'brine' | 'beer' | 'q10';

export function Rules({ roomTempC, onRoomTemp }: { roomTempC: number; onRoomTemp: (v: number) => void }) {
  const [tab, setTab] = useState<RuleTab>('bakers');
  const tabs: Array<{ id: RuleTab; lbl: string }> = [
    { id: 'bakers', lbl: "Baker's %" },
    { id: 'ddt', lbl: 'DDT' },
    { id: 'brine', lbl: 'Brine' },
    { id: 'beer', lbl: 'Beer' },
    { id: 'q10', lbl: 'Q10' },
  ];

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <div style={{ display: 'flex', overflowX: 'auto', borderBottom: `1px solid ${C.border}`, flexShrink: 0, background: C.surface }}>
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            style={{
              padding: '12px 14px',
              border: 'none',
              background: 'transparent',
              whiteSpace: 'nowrap',
              fontSize: 12,
              fontWeight: tab === t.id ? 500 : 400,
              color: tab === t.id ? C.amber : C.muted,
              borderBottom: tab === t.id ? `2px solid ${C.amber}` : '2px solid transparent',
            }}
          >
            {t.lbl}
          </button>
        ))}
      </div>
      <div style={{ flex: 1, overflowY: 'auto', padding: 16 }}>
        {tab === 'bakers' && <BakersTab />}
        {tab === 'ddt' && <DdtTab />}
        {tab === 'brine' && <BrineTab />}
        {tab === 'beer' && <BeerTab />}
        {tab === 'q10' && <Q10Tab roomTempC={roomTempC} onRoomTemp={onRoomTemp} />}
      </div>
    </div>
  );
}

function H3({ children }: { children: React.ReactNode }) {
  return <h3 style={{ fontFamily: FONT.display, fontSize: 14, fontWeight: 500, color: C.ink, marginBottom: 3 }}>{children}</h3>;
}
function Note({ children }: { children: React.ReactNode }) {
  return <p style={{ fontSize: 10, color: C.muted, marginBottom: 14, lineHeight: 1.5 }}>{children}</p>;
}

function NumberField({
  label,
  value,
  onChange,
  min,
  max,
  step,
  unit,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
  step: number;
  unit?: string;
}) {
  return (
    <div style={{ marginBottom: 11 }}>
      <label style={{ display: 'block', fontSize: 10, color: C.muted, marginBottom: 3, fontWeight: 500, letterSpacing: '0.04em' }}>
        {label}
      </label>
      <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
        <input
          className="ferment-input"
          type="number"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => {
            const v = parseFloat(e.target.value);
            if (!Number.isNaN(v)) onChange(v);
          }}
          style={{ flex: 1 }}
        />
        {unit && <span style={{ fontSize: 11, color: C.muted, minWidth: 20 }}>{unit}</span>}
      </div>
    </div>
  );
}

function ResultRow({ label, value, highlight }: { label: string; value: string; highlight?: boolean }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', padding: '6px 0', borderBottom: `1px solid ${C.borderL}` }}>
      <span style={{ fontSize: 11, color: C.mid }}>{label}</span>
      <span style={{ fontSize: 14, fontFamily: FONT.mono, fontWeight: 500, color: highlight ? C.amber : C.ink }}>{value}</span>
    </div>
  );
}

function BakersTab() {
  const [flour, setFlour] = useState(700);
  const [hydration, setHydration] = useState(78);
  const [saltPct, setSaltPct] = useState(2.1);
  const [starterPct, setStarterPct] = useState(20);
  const w = bakersWeights({ flour, hydration, saltPct, starterPct });
  return (
    <div>
      <H3>Baker's Percentage</H3>
      <Note>All ingredients expressed as % of flour weight.</Note>
      <NumberField label="Flour weight" value={flour} onChange={setFlour} min={100} max={5000} step={10} unit="g" />
      <NumberField label="Hydration" value={hydration} onChange={setHydration} min={50} max={100} step={0.5} unit="%" />
      <NumberField label="Salt" value={saltPct} onChange={setSaltPct} min={1} max={3} step={0.1} unit="%" />
      <NumberField label="Starter / Levain" value={starterPct} onChange={setStarterPct} min={5} max={50} step={1} unit="%" />
      <div style={{ marginTop: 14, padding: 12, background: C.bgDark, borderRadius: 8, border: `1px solid ${C.border}` }}>
        <div style={{ fontSize: 9, color: C.faint, textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 6, fontWeight: 600 }}>Weights</div>
        <ResultRow label="Flour" value={`${w.flour}g`} />
        <ResultRow label="Water" value={`${w.water}g`} highlight />
        <ResultRow label="Salt" value={`${w.salt}g`} />
        <ResultRow label="Starter" value={`${w.starter}g`} />
        <ResultRow label="Total dough" value={`${w.total}g`} highlight />
      </div>
    </div>
  );
}

function DdtTab() {
  const [room, setRoom] = useState(22);
  const [flourTemp, setFlourTemp] = useState(22);
  const [ddt, setDdt] = useState(25);
  const [method, setMethod] = useState<MixingMethod>('hand');
  const ff = frictionFactor(method);
  const wt = desiredDoughWaterTemp({ ddt, roomTemp: room, flourTemp, frictionFactor: ff });
  const bg = wt < 5 ? C.coldBg : wt > 42 ? C.tcBg : C.amberBg;
  return (
    <div>
      <H3>Desired Dough Temperature</H3>
      <Note>Water temp = DDT × 3 − room − flour − friction.</Note>
      <NumberField label="Room temp" value={room} onChange={setRoom} min={15} max={35} step={0.5} unit="°C" />
      <NumberField label="Flour temp" value={flourTemp} onChange={setFlourTemp} min={15} max={35} step={0.5} unit="°C" />
      <NumberField label="Target DDT" value={ddt} onChange={setDdt} min={22} max={30} step={0.5} unit="°C" />
      <div style={{ marginBottom: 12 }}>
        <label style={{ display: 'block', fontSize: 10, color: C.muted, marginBottom: 5, fontWeight: 500, letterSpacing: '0.04em' }}>
          Mixing method
        </label>
        <div style={{ display: 'flex', gap: 5 }}>
          {(['hand', 'stand', 'spiral'] as MixingMethod[]).map((m) => (
            <button
              key={m}
              onClick={() => setMethod(m)}
              style={{
                flex: 1,
                padding: '8px 4px',
                minHeight: 36,
                borderRadius: 5,
                border: `1px solid ${method === m ? C.amber : C.border}`,
                background: method === m ? C.amberBg : C.surface,
                fontSize: 10,
                color: method === m ? C.amber : C.mid,
                fontWeight: method === m ? 500 : 400,
              }}
            >
              {{ hand: 'Hand', stand: 'Stand mixer', spiral: 'Spiral' }[m]}
            </button>
          ))}
        </div>
      </div>
      <div style={{ padding: '14px 16px', background: bg, borderRadius: 8, textAlign: 'center', marginTop: 14 }}>
        <div style={{ fontSize: 10, color: C.muted, marginBottom: 4 }}>Target water temperature</div>
        <div style={{ fontFamily: FONT.mono, fontSize: 38, fontWeight: 500, color: C.amber, lineHeight: 1 }}>{wt}°C</div>
        <div style={{ fontSize: 10, color: C.muted, marginTop: 4 }}>Friction factor: +{ff}°C</div>
      </div>
    </div>
  );
}

function BrineTab() {
  const [veg, setVeg] = useState(800);
  const [water, setWater] = useState(1000);
  const [pct, setPct] = useState(3.5);
  const r = brineSalt({ vegetableWeight: veg, waterWeight: water, salinityPct: pct });
  const ok = pct >= 2 && pct <= 4;
  return (
    <div>
      <H3>Brine Salinity</H3>
      <Note>Salinity % = salt / (water + salt) × 100</Note>
      <NumberField label="Vegetable weight" value={veg} onChange={setVeg} min={100} max={5000} step={10} unit="g" />
      <NumberField label="Water weight" value={water} onChange={setWater} min={100} max={5000} step={10} unit="g" />
      <NumberField label="Target salinity" value={pct} onChange={setPct} min={1} max={8} step={0.1} unit="%" />
      <div style={{ marginTop: 14, padding: 12, background: C.bgDark, borderRadius: 8 }}>
        <ResultRow label="Salt needed" value={`${r.salt}g`} highlight />
        <ResultRow label="Total brine" value={`${r.totalBrine}g`} />
        <ResultRow label="Actual salinity" value={`${r.actualSalinity}%`} />
      </div>
      <div style={{ marginTop: 10, padding: '8px 11px', background: ok ? C.sageBg : C.amberBg, borderRadius: 6, fontSize: 10, color: ok ? C.sage : C.amber, lineHeight: 1.5 }}>
        {ok
          ? '✓ Brine in range (2–4%) for most lacto-ferments.'
          : pct < 2
            ? '⚠ Below 2% — risk of spoilage. Increase salt.'
            : '⚠ Above 4% — may inhibit lacto bacteria.'}
      </div>
    </div>
  );
}

function BeerTab() {
  const [og, setOg] = useState(1.052);
  const [fg, setFg] = useState(1.01);
  const r = beerAbvAndAttenuation({ og, fg });
  return (
    <div>
      <H3>Beer Gravity & ABV</H3>
      <Note>ABV = (OG − FG) × 131.25 · Attenuation = (OG − FG) / (OG − 1) × 100</Note>
      <NumberField label="Original gravity" value={og} onChange={setOg} min={1.02} max={1.12} step={0.001} unit="SG" />
      <NumberField label="Final gravity" value={fg} onChange={setFg} min={1.0} max={1.03} step={0.001} unit="SG" />
      <div style={{ marginTop: 14, padding: 12, background: C.bgDark, borderRadius: 8 }}>
        <ResultRow label="ABV" value={`${r.abv}%`} highlight />
        <ResultRow label="Apparent attenuation" value={`${r.attenuation}%`} />
        <ResultRow label="Points fermented" value={`${r.points} pts`} />
      </div>
    </div>
  );
}

function Q10Tab({ roomTempC, onRoomTemp }: { roomTempC: number; onRoomTemp: (v: number) => void }) {
  const rate = q10Rate(roomTempC);
  const r20 = q10Rate(20);
  const r28 = q10Rate(28);
  const bg = rate > 1.1 ? C.amberBg : rate < 0.9 ? C.coldBg : C.bgDark;
  const col = rate > 1.1 ? C.amber : rate < 0.9 ? C.cold : C.mid;
  return (
    <div>
      <H3>Q10 Temperature Rule</H3>
      <Note>
        Fermentation rate doubles roughly every 10°C. Q10=2, reference=24°C. The Kitchen Temp slider on the timeline shares this
        value.
      </Note>
      <div style={{ marginBottom: 14 }}>
        <label style={{ display: 'block', fontSize: 10, color: C.muted, marginBottom: 5, fontWeight: 500, letterSpacing: '0.04em' }}>
          Room temperature
        </label>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <input
            type="range"
            min={14}
            max={30}
            step={0.5}
            value={roomTempC}
            aria-label="Room temperature"
            onChange={(e) => onRoomTemp(parseFloat(e.target.value))}
            style={{ flex: 1, accentColor: C.amber }}
          />
          <span style={{ fontSize: 12, fontFamily: FONT.mono, color: C.amber, minWidth: 40 }}>{roomTempC}°C</span>
        </div>
      </div>
      <div style={{ padding: '14px 16px', background: bg, borderRadius: 8, textAlign: 'center', marginBottom: 14 }}>
        <div style={{ fontSize: 10, color: C.muted, marginBottom: 4 }}>Fermentation rate</div>
        <div style={{ fontFamily: FONT.mono, fontSize: 38, fontWeight: 500, color: col, lineHeight: 1 }}>×{rate.toFixed(2)}</div>
        <div style={{ fontSize: 10, color: C.muted, marginTop: 4 }}>
          {rate > 1 ? 'Faster than reference' : rate < 1 ? 'Slower than reference' : 'At reference speed'}
        </div>
      </div>
      <div style={{ padding: 10, background: C.bgDark, borderRadius: 7 }}>
        <ResultRow label="At 20°C" value={`×${r20.toFixed(2)} — slower`} />
        <ResultRow label="At 24°C" value="×1.00 — reference" />
        <ResultRow label="At 28°C" value={`×${r28.toFixed(2)} — faster`} />
      </div>
    </div>
  );
}
