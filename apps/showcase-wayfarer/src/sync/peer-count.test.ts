/**
 * Phase 5 — peerCount propagation test.
 *
 * The Share screen's "N travellers" comes from relay state: the relay
 * provider counts `peer-joined`/`peer-left` and pushes the new count to
 * subscribers, which the hook turns into React state and App threads into
 * the Share screen prop.
 *
 * We can't open a real WebSocket here, so we inject a fake WebSocket global
 * and drive the relay through hello → peer-joined → peer-left, asserting the
 * subscriber receives the updated peerCount each time. This is the exact
 * subscribe contract `useSharedTrip` relies on.
 */
import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import * as Y from 'yjs';
import { bindRelayProvider } from './relay-provider.ts';

// --- Fake WebSocket ---------------------------------------------------------

type Listener = (ev: any) => void;

class FakeWebSocket {
  static OPEN = 1;
  static instances: FakeWebSocket[] = [];
  readyState = 0;
  sent: string[] = [];
  private listeners: Record<string, Listener[]> = {};
  constructor(public url: string) {
    FakeWebSocket.instances.push(this);
  }
  addEventListener(type: string, fn: Listener) {
    (this.listeners[type] ??= []).push(fn);
  }
  send(data: string) { this.sent.push(data); }
  close() {
    this.readyState = 3;
    this.emit('close', {});
  }
  // test drivers:
  open() {
    this.readyState = 1;
    this.emit('open', {});
  }
  serverMessage(obj: unknown) {
    this.emit('message', { data: JSON.stringify(obj) });
  }
  private emit(type: string, ev: any) {
    for (const fn of this.listeners[type] ?? []) fn(ev);
  }
}

const realWS = (globalThis as any).WebSocket;

beforeEach(() => {
  FakeWebSocket.instances = [];
  (globalThis as any).WebSocket = FakeWebSocket;
});
afterEach(() => {
  (globalThis as any).WebSocket = realWS;
});

const tick = () => new Promise((r) => setTimeout(r, 5));

describe('relay peerCount propagation', () => {
  it('peer-joined / peer-left update peerCount and notify subscribers', async () => {
    const doc = new Y.Doc();
    const relay = bindRelayProvider({
      doc,
      roomId: 'wayfarer-test',
      passphrase: 'mango · river · temple · rain · silk · seven',
      signalUrlBase: 'ws://localhost/__shippie/signal',
    });

    const seen: number[] = [];
    const unsub = relay.subscribe((s) => seen.push(s.peerCount));

    // The provider constructed exactly one FakeWebSocket.
    expect(FakeWebSocket.instances).toHaveLength(1);
    const ws = FakeWebSocket.instances[0]!;
    ws.open();
    await tick();

    // First subscriber callback fires immediately with peerCount 0.
    expect(seen[0]).toBe(0);

    // A peer joins → count becomes 1.
    ws.serverMessage({ t: 'peer-joined', peerId: 'peerA' });
    await tick();
    expect(relay.peerCount).toBe(1);
    expect(seen[seen.length - 1]).toBe(1);

    // Another joins → 2.
    ws.serverMessage({ t: 'peer-joined', peerId: 'peerB' });
    await tick();
    expect(relay.peerCount).toBe(2);

    // One leaves → back to 1.
    ws.serverMessage({ t: 'peer-left', peerId: 'peerA' });
    await tick();
    expect(relay.peerCount).toBe(1);
    expect(seen[seen.length - 1]).toBe(1);

    unsub();
    relay.destroy();
  });

  it('the relay sends ciphertext (base64 relay frames), never plaintext Yjs', async () => {
    const doc = new Y.Doc();
    const relay = bindRelayProvider({
      doc,
      roomId: 'wayfarer-cipher',
      passphrase: 'amber · harbor · lantern · dune · willow · tide',
      signalUrlBase: 'ws://localhost/__shippie/signal',
    });

    const ws = FakeWebSocket.instances[0]!;
    ws.open();
    // allow PBKDF2 key derivation to resolve
    await new Promise((r) => setTimeout(r, 40));

    // A local doc edit triggers an outbound relay frame.
    doc.getMap('meta').set('name', 'Secret Trip');
    await new Promise((r) => setTimeout(r, 40));

    const relayFrames = ws.sent
      .map((s) => JSON.parse(s))
      .filter((m) => m.t === 'relay');
    expect(relayFrames.length).toBeGreaterThanOrEqual(1);
    // The payload is base64 of nonce||ciphertext — it must NOT contain the
    // plaintext trip name.
    for (const f of relayFrames) {
      expect(typeof f.payload).toBe('string');
      const decoded = atob(f.payload);
      expect(decoded.includes('Secret Trip')).toBe(false);
    }

    relay.destroy();
  });

  it('buffers inbound relay frames that arrive before the AES key derives, then applies them (join race regression)', async () => {
    const pass = 'crimson · clove · meadow · tagine · grove · bazaar';

    // Sender: derive key, edit the doc, capture the encrypted relay frame(s).
    const docA = new Y.Doc();
    const sender = bindRelayProvider({
      doc: docA, roomId: 'wayfarer-race', passphrase: pass,
      signalUrlBase: 'ws://localhost/__shippie/signal',
    });
    const wsA = FakeWebSocket.instances[0]!;
    wsA.open();
    await new Promise((r) => setTimeout(r, 160)); // PBKDF2 key derivation
    docA.getMap('meta').set('name', 'Race Trip');
    await new Promise((r) => setTimeout(r, 60));
    const frames = wsA.sent
      .map((s) => JSON.parse(s))
      .filter((m) => m.t === 'relay')
      .map((m) => m.payload as string);
    expect(frames.length).toBeGreaterThanOrEqual(1);

    // Receiver: deliver those frames the instant the socket opens — BEFORE its
    // own PBKDF2 key has derived. The old code dropped them (join lost the snapshot).
    const docB = new Y.Doc();
    const receiver = bindRelayProvider({
      doc: docB, roomId: 'wayfarer-race', passphrase: pass,
      signalUrlBase: 'ws://localhost/__shippie/signal',
    });
    const wsB = FakeWebSocket.instances[FakeWebSocket.instances.length - 1]!;
    wsB.open();
    for (const payload of frames) wsB.serverMessage({ t: 'relay', payload });

    // Key isn't ready yet → not applied synchronously (it was buffered, not dropped).
    expect(docB.getMap('meta').get('name')).toBeUndefined();

    // Once the key derives, the buffer drains and the update applies.
    await new Promise((r) => setTimeout(r, 220));
    expect(docB.getMap('meta').get('name')).toBe('Race Trip');

    sender.destroy();
    receiver.destroy();
  });
});
