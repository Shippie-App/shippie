/**
 * Glow — single store hook. Loads everything from the local DB once, exposes
 * data + actions, and emits cross-app intents through the Shippie SDK.
 *
 * Intents are emitted on meaningful user actions only, and carry PII-light
 * rows (no raw notes, no photos). They let /today and sibling apps react.
 */
import { useCallback, useEffect, useState } from 'react';
import type { ShippieIframeSdk } from '@shippie/iframe-sdk';
import { resolveLocalDb } from './db/runtime.ts';
import {
  addCheckin as dbAddCheckin,
  addProduct as dbAddProduct,
  addPhoto as dbAddPhoto,
  addRoutineStep as dbAddRoutineStep,
  deleteProduct as dbDeleteProduct,
  deletePhoto as dbDeletePhoto,
  deleteRoutineStep as dbDeleteRoutineStep,
  getGoals,
  getPrefs,
  getProfile,
  listCheckins,
  listPhotos,
  listProducts,
  listRoutineSteps,
  recordDermExport,
  reorderStep as dbReorderStep,
  saveProfile,
  savePrefs,
  saveScanResult,
  setGoals,
  updateProduct as dbUpdateProduct,
  updateRoutineStep as dbUpdateRoutineStep,
  type CheckinInput,
  type ProductInput,
  type RoutineStepInput,
} from './db/queries.ts';
import type {
  AvoidItem,
  Checkin,
  GoalKey,
  PrefsView,
  Product,
  ProgressPhoto,
  RoutineStep,
  ScanResult,
  SkinProfileView,
} from './db/schema.ts';
import { deletePhotoFile, savePhoto } from './lib/files.ts';

export interface Store {
  ready: boolean;
  prefs: PrefsView;
  profile: SkinProfileView;
  goals: GoalKey[];
  products: Product[];
  routine: RoutineStep[];
  checkins: Checkin[];
  photos: ProgressPhoto[];
  avoid: AvoidItem[];
  reload(): Promise<void>;
  completeOnboarding(profile: SkinProfileView, goals: GoalKey[], aiConsent: boolean): Promise<void>;
  setAiConsent(value: boolean): Promise<void>;
  updateProfile(profile: SkinProfileView, goals: GoalKey[]): Promise<void>;
  setAvoid(avoid: AvoidItem[]): Promise<void>;
  addProduct(input: ProductInput): Promise<string>;
  updateProduct(id: string, input: Partial<ProductInput>): Promise<void>;
  deleteProduct(id: string): Promise<void>;
  addRoutineStep(input: RoutineStepInput): Promise<void>;
  updateRoutineStep(id: string, input: Partial<RoutineStepInput>): Promise<void>;
  deleteRoutineStep(id: string): Promise<void>;
  reorderStep(id: string, dir: 'up' | 'down'): Promise<void>;
  addCheckin(input: CheckinInput): Promise<void>;
  addPhoto(file: File | Blob, week?: number): Promise<void>;
  deletePhotoRow(id: string, fileKey?: string | null): Promise<void>;
  saveScan(input: Omit<ScanResult, 'id' | 'created_at'>): Promise<void>;
  recordExport(rangeWeeks: number, summary: string): Promise<void>;
}

export function useStore(shippie: Pick<ShippieIframeSdk, 'intent'>): Store {
  const db = resolveLocalDb();
  const [ready, setReady] = useState(false);
  const [prefs, setPrefs] = useState<PrefsView>({ aiConsent: false, onboardingComplete: false, lastCheckinWeek: 0, avoid: [] });
  const [profile, setProfile] = useState<SkinProfileView>({ skinType: null, concerns: [], sensitivityNotes: '' });
  const [goals, setGoalsState] = useState<GoalKey[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [routine, setRoutine] = useState<RoutineStep[]>([]);
  const [checkins, setCheckins] = useState<Checkin[]>([]);
  const [photos, setPhotos] = useState<ProgressPhoto[]>([]);

  const reload = useCallback(async () => {
    const [p, pr, g, prod, rt, ci, ph] = await Promise.all([
      getPrefs(db),
      getProfile(db),
      getGoals(db),
      listProducts(db),
      listRoutineSteps(db),
      listCheckins(db),
      listPhotos(db),
    ]);
    setPrefs(p);
    setProfile(pr);
    setGoalsState(g);
    setProducts(prod);
    setRoutine(rt);
    setCheckins(ci);
    setPhotos(ph);
    setReady(true);
  }, [db]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const emit = useCallback(
    (intent: string, rows: ReadonlyArray<unknown>) => {
      try {
        shippie.intent.broadcast(intent, rows);
      } catch {
        /* outside the container this is a no-op */
      }
    },
    [shippie],
  );

  const completeOnboarding = useCallback(
    async (newProfile: SkinProfileView, newGoals: GoalKey[], aiConsent: boolean) => {
      await saveProfile(db, newProfile);
      await setGoals(db, newGoals);
      await savePrefs(db, { aiConsent, onboardingComplete: true });
      emit('skin-profile-created', [
        { skin_type: newProfile.skinType, concerns: newProfile.concerns, goals: newGoals },
      ]);
      await reload();
    },
    [db, emit, reload],
  );

  const setAiConsent = useCallback(
    async (value: boolean) => {
      await savePrefs(db, { aiConsent: value });
      await reload();
    },
    [db, reload],
  );

  const updateProfile = useCallback(
    async (newProfile: SkinProfileView, newGoals: GoalKey[]) => {
      await saveProfile(db, newProfile);
      await setGoals(db, newGoals);
      await reload();
    },
    [db, reload],
  );

  const setAvoid = useCallback(
    async (avoid: AvoidItem[]) => {
      await savePrefs(db, { avoid });
      await reload();
    },
    [db, reload],
  );

  const addProduct = useCallback(
    async (input: ProductInput) => {
      const id = await dbAddProduct(db, input);
      emit('skincare-product-added', [{ name: input.name, category: input.category ?? null }]);
      await reload();
      return id;
    },
    [db, emit, reload],
  );

  const updateProduct = useCallback(
    async (id: string, input: Partial<ProductInput>) => {
      await dbUpdateProduct(db, id, input);
      await reload();
    },
    [db, reload],
  );

  const deleteProduct = useCallback(
    async (id: string) => {
      await dbDeleteProduct(db, id);
      await reload();
    },
    [db, reload],
  );

  const addRoutineStep = useCallback(
    async (input: RoutineStepInput) => {
      await dbAddRoutineStep(db, input);
      emit('skincare-routine-updated', [{ change: 'added', step: input.name, time_of_day: input.time_of_day }]);
      await reload();
    },
    [db, emit, reload],
  );

  const updateRoutineStep = useCallback(
    async (id: string, input: Partial<RoutineStepInput>) => {
      await dbUpdateRoutineStep(db, id, input);
      emit('skincare-routine-updated', [{ change: 'edited' }]);
      await reload();
    },
    [db, emit, reload],
  );

  const deleteRoutineStep = useCallback(
    async (id: string) => {
      await dbDeleteRoutineStep(db, id);
      emit('skincare-routine-updated', [{ change: 'removed' }]);
      await reload();
    },
    [db, emit, reload],
  );

  const reorderStep = useCallback(
    async (id: string, dir: 'up' | 'down') => {
      await dbReorderStep(db, id, dir);
      await reload();
    },
    [db, reload],
  );

  const addCheckin = useCallback(
    async (input: CheckinInput) => {
      await dbAddCheckin(db, input);
      // PII-light row: aggregate scores only, never the free-text note.
      emit('skin-checkin-logged', [
        {
          redness: input.redness,
          texture: input.texture,
          hydration: input.hydration,
          breakouts: input.breakouts,
          sensitivity: input.sensitivity,
        },
      ]);
      await reload();
    },
    [db, emit, reload],
  );

  const addPhoto = useCallback(
    async (file: File | Blob, week?: number) => {
      const fileKey = await savePhoto(file);
      await dbAddPhoto(db, { file_key: fileKey, week });
      await reload();
    },
    [db, reload],
  );

  const deletePhotoRow = useCallback(
    async (id: string, fileKey?: string | null) => {
      await deletePhotoFile(fileKey);
      await dbDeletePhoto(db, id);
      await reload();
    },
    [db, reload],
  );

  const saveScan = useCallback(
    async (input: Omit<ScanResult, 'id' | 'created_at'>) => {
      await saveScanResult(db, input);
      await reload();
    },
    [db, reload],
  );

  const recordExport = useCallback(
    async (rangeWeeks: number, summary: string) => {
      await recordDermExport(db, { range_weeks: rangeWeeks, summary });
      emit('derm-report-exported', [{ range_weeks: rangeWeeks }]);
    },
    [db, emit],
  );

  return {
    ready,
    prefs,
    profile,
    goals,
    products,
    routine,
    checkins,
    photos,
    avoid: prefs.avoid,
    reload,
    completeOnboarding,
    setAiConsent,
    updateProfile,
    setAvoid,
    addProduct,
    updateProduct,
    deleteProduct,
    addRoutineStep,
    updateRoutineStep,
    deleteRoutineStep,
    reorderStep,
    addCheckin,
    addPhoto,
    deletePhotoRow,
    saveScan,
    recordExport,
  };
}
