import { describe, expect, it } from 'vitest';
import { presealScan } from './preseal-scan';

const enc = (s: string) => new TextEncoder().encode(s);

describe('presealScan', () => {
  it('blocks third-party storage (Supabase) in an HTML/text artefact', () => {
    const r = presealScan(enc("import { createClient } from '@supabase/supabase-js'; supabase.from('x')"), 'text/html');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/supabase/i);
  });

  it('blocks third-party analytics/tracking', () => {
    const r = presealScan(enc('<script src="https://www.googletagmanager.com/gtm.js"></script>gtag("config")'), 'text/html');
    expect(r.ok).toBe(false);
  });

  it('blocks third-party auth', () => {
    const r = presealScan(enc("import { ClerkProvider } from '@clerk/clerk-react';"), 'text/javascript');
    expect(r.ok).toBe(false);
  });

  it('blocks an ad network SDK', () => {
    const r = presealScan(enc('(adsbygoogle = window.adsbygoogle || []).push({})'), 'text/html');
    expect(r.ok).toBe(false);
  });

  it('allows benign HTML content', () => {
    const r = presealScan(enc('<!doctype html><h1>Hello — a private note for you</h1>'), 'text/html');
    expect(r.ok).toBe(true);
  });

  it('allows plain text with an innocuous word like "supabased" only as a substring? no — guards exact tokens', () => {
    // benign prose that does not match the import/usage patterns
    const r = presealScan(enc('We met at a supa cool cafe and shared firebase-free recipes.'), 'text/plain');
    expect(r.ok).toBe(true);
  });

  it('allows (skips) binary formats without scanning', () => {
    // bytes that, if decoded as text, could incidentally contain a pattern —
    // binary mimes are not scanned at all
    const r = presealScan(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]), 'image/png');
    expect(r.ok).toBe(true);
    const pdf = presealScan(new Uint8Array([0x25, 0x50, 0x44, 0x46]), 'application/pdf');
    expect(pdf.ok).toBe(true);
  });
});
