export type Category =
  | 'Academic'
  | 'Career'
  | 'Research'
  | 'Art'
  | 'Sports'
  | 'Tech'
  | 'Social'
  | 'Food';

export type Building = {
  id: string;
  name: string;
};

export const categories: Category[] = [
  'Academic',
  'Career',
  'Research',
  'Art',
  'Sports',
  'Tech',
  'Social',
  'Food',
];

export const mapChips: Category[] = ['Career', 'Research', 'Social'];

const BACKEND_BUILDINGS: Record<string, string> = {
  'Huntsman Hall': 'huntsman',
  'Houston Hall': 'houston',
  'Towne Building': 'towne',
  'Van Pelt Library': 'vanpelt',
  'Levine Hall': 'levine',
};

export function campusBuildingId(name: string | null | undefined) {
  if (!name) return null;
  return BACKEND_BUILDINGS[name] ?? null;
}

export const buildings: Building[] = [
  { id: 'huntsman', name: 'Huntsman' },
  { id: 'houston', name: 'Houston Hall' },
  { id: 'towne', name: 'Towne' },
  { id: 'vanpelt', name: 'Van Pelt' },
  { id: 'levine', name: 'Levine' },
];

export const recentSearches = ['Houston Hall', 'Biotech', 'Research'];
