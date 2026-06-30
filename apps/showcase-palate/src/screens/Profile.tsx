// palate. — Taste Profile screen
// Edit the user's TasteProfile. Persisted to state.tasteProfile via
// onSave callback → App.tsx → PalateState → vault snapshot.
//
// profileToConstraints is exported for use in Remix.tsx ("use my profile")
// and for unit tests.

import React, { useState } from 'react';
import type { TasteProfile, Constraint } from '../lib/recipe-types.ts';

// ── Pure helper (exported for unit tests and Remix screen) ────────────────────

/**
 * Map a TasteProfile to an array of Constraints for use in the remix engine.
 * Only fields that `applyConstraints` and the AI prompt builder understand
 * are included. defaultServings is deliberately excluded to avoid conflicts
 * with the Remix screen's own servings input.
 */
export function profileToConstraints(profile: TasteProfile): Constraint[] {
  const out: Constraint[] = [];
  for (const d of profile.diet) {
    out.push({ kind: 'diet', value: d });
  }
  for (const a of profile.allergies) {
    out.push({ kind: 'allergy', value: a });
  }
  if (profile.skill) {
    out.push({ kind: 'skill', value: profile.skill });
  }
  if (profile.budget) {
    out.push({ kind: 'budget', value: profile.budget });
  }
  return out;
}

// ── Screen ────────────────────────────────────────────────────────────────────

interface Props {
  profile: TasteProfile;
  onSave: (profile: TasteProfile) => void;
  onBack: () => void;
}

/** Parse a comma-separated string into a trimmed, non-empty string array. */
function parseList(raw: string): string[] {
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

export function Profile({ profile, onSave, onBack }: Props) {
  const [diet, setDiet] = useState(profile.diet.join(', '));
  const [allergies, setAllergies] = useState(profile.allergies.join(', '));
  const [dislikes, setDislikes] = useState(profile.dislikes.join(', '));
  const [cuisinesLoved, setCuisinesLoved] = useState(profile.cuisinesLoved.join(', '));
  const [equipment, setEquipment] = useState(profile.equipment.join(', '));
  const [skill, setSkill] = useState<TasteProfile['skill']>(profile.skill);
  const [defaultServings, setDefaultServings] = useState(String(profile.defaultServings));
  const [budget, setBudget] = useState<TasteProfile['budget'] | ''>(profile.budget ?? '');

  function handleSave() {
    const parsed = Number(defaultServings);
    onSave({
      diet: parseList(diet),
      allergies: parseList(allergies),
      dislikes: parseList(dislikes),
      cuisinesLoved: parseList(cuisinesLoved),
      equipment: parseList(equipment),
      skill,
      defaultServings: !isNaN(parsed) && parsed > 0 ? parsed : profile.defaultServings,
      budget: budget || undefined,
    });
    onBack();
  }

  return (
    <div className="profile-screen">
      <div className="profile-header">
        <button type="button" className="profile-back-btn" onClick={onBack}>
          ← back
        </button>
        <h2 className="profile-title">taste profile</h2>
      </div>

      <p className="profile-hint">
        Your profile lets you quickly apply your preferences to any remix.
        This data stays on your device.
      </p>

      <section className="profile-section">
        <label className="profile-field-label" htmlFor="profile-diet">
          diet preferences <span className="profile-hint-inline">(comma-separated)</span>
        </label>
        <input
          id="profile-diet"
          className="profile-input"
          type="text"
          placeholder="e.g. dairy-free, vegan"
          value={diet}
          onChange={(e) => setDiet(e.target.value)}
        />
      </section>

      <section className="profile-section">
        <label className="profile-field-label" htmlFor="profile-allergies">
          allergies <span className="profile-hint-inline">(comma-separated)</span>
        </label>
        <input
          id="profile-allergies"
          className="profile-input"
          type="text"
          placeholder="e.g. nuts, egg, shellfish"
          value={allergies}
          onChange={(e) => setAllergies(e.target.value)}
        />
      </section>

      <section className="profile-section">
        <label className="profile-field-label" htmlFor="profile-dislikes">
          dislikes <span className="profile-hint-inline">(comma-separated)</span>
        </label>
        <input
          id="profile-dislikes"
          className="profile-input"
          type="text"
          placeholder="e.g. coriander, blue cheese"
          value={dislikes}
          onChange={(e) => setDislikes(e.target.value)}
        />
      </section>

      <section className="profile-section">
        <label className="profile-field-label" htmlFor="profile-cuisines">
          cuisines I love <span className="profile-hint-inline">(comma-separated)</span>
        </label>
        <input
          id="profile-cuisines"
          className="profile-input"
          type="text"
          placeholder="e.g. Italian, Japanese, Mexican"
          value={cuisinesLoved}
          onChange={(e) => setCuisinesLoved(e.target.value)}
        />
      </section>

      <section className="profile-section">
        <label className="profile-field-label" htmlFor="profile-equipment">
          kitchen equipment <span className="profile-hint-inline">(comma-separated)</span>
        </label>
        <input
          id="profile-equipment"
          className="profile-input"
          type="text"
          placeholder="e.g. stand mixer, wok, air fryer"
          value={equipment}
          onChange={(e) => setEquipment(e.target.value)}
        />
      </section>

      <section className="profile-section">
        <label className="profile-field-label" htmlFor="profile-skill">
          skill level
        </label>
        <select
          id="profile-skill"
          className="profile-select"
          value={skill}
          onChange={(e) => setSkill(e.target.value as TasteProfile['skill'])}
        >
          <option value="beginner">beginner</option>
          <option value="home">home cook</option>
          <option value="confident">confident cook</option>
        </select>
      </section>

      <section className="profile-section">
        <label className="profile-field-label" htmlFor="profile-servings">
          default servings
        </label>
        <input
          id="profile-servings"
          className="profile-input profile-input--narrow"
          type="number"
          min={1}
          max={20}
          value={defaultServings}
          onChange={(e) => setDefaultServings(e.target.value)}
        />
      </section>

      <section className="profile-section">
        <label className="profile-field-label" htmlFor="profile-budget">
          budget
        </label>
        <select
          id="profile-budget"
          className="profile-select"
          value={budget}
          onChange={(e) => setBudget(e.target.value as TasteProfile['budget'] | '')}
        >
          <option value="">not set</option>
          <option value="thrifty">thrifty</option>
          <option value="standard">standard</option>
          <option value="splurge">splurge</option>
        </select>
      </section>

      <button type="button" className="profile-save-btn" onClick={handleSave}>
        save profile
      </button>
    </div>
  );
}
