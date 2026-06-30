export type Tab = 'explore' | 'saved' | 'trips';

export type Route =
  | { screen: 'city'; cityId: string }
  | { screen: 'trip'; tripId: string }
  | { screen: 'newTrip' }
  | { screen: 'share'; tripId: string };

export type SheetKind =
  | { kind: 'passport' }
  | { kind: 'addTrip'; saveId: string; saveName: string }
  | { kind: 'addDay'; tripId: string; dayN: number }
  | { kind: 'join' }
  | null;
