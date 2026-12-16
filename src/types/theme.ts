export type ThemeId =
  | 'clinical-teal'
  | 'brand-blue-green'
  | 'midnight-navy'
  | 'warm-ivory'
  | 'dark-slate';

export interface ThemeOption {
  id: ThemeId;
  name: string;
  description: string;
  swatches: [string, string, string]; // [background, accent, secondary/sidebar]
  darkSidebar: boolean;
  isDark: boolean;
}

export const WORKSPACE_THEMES: ThemeOption[] = [
  {
    id: 'clinical-teal',
    name: 'Clinical Teal',
    description: 'Clean white workspace with medical teal accents',
    swatches: ['#F8FAFC', '#0F766E', '#FFFFFF'],
    darkSidebar: false,
    isDark: false,
  },
  {
    id: 'brand-blue-green',
    name: 'Healthcare Brand',
    description: 'Signature Royal Blue & Leaf Green theme',
    swatches: ['#F3F7FC', '#004A99', '#2E9618'],
    darkSidebar: false,
    isDark: false,
  },
  {
    id: 'midnight-navy',
    name: 'Midnight Sidebar',
    description: 'Executive navy sidebar with crisp sapphire cards',
    swatches: ['#F1F5F9', '#1D4ED8', '#0B1F3A'],
    darkSidebar: true,
    isDark: false,
  },
  {
    id: 'warm-ivory',
    name: 'Warm Ivory',
    description: 'Soft warm stone surface with forest emerald',
    swatches: ['#FAF8F4', '#047857', '#EFEAE1'],
    darkSidebar: false,
    isDark: false,
  },
  {
    id: 'dark-slate',
    name: 'Dark Ops',
    description: 'Low-glare dark workspace for extended shifts',
    swatches: ['#0B1120', '#0D9488', '#1E293B'],
    darkSidebar: true,
    isDark: true,
  },
];

const THEME_STORAGE_KEY = 'hs_workspace_theme';

export function loadStoredTheme(): ThemeId {
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    if (raw && WORKSPACE_THEMES.some((t) => t.id === raw)) {
      return raw as ThemeId;
    }
  } catch {
    // Ignore storage errors
  }
  return 'brand-blue-green';
}

export function saveStoredTheme(themeId: ThemeId): void {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, themeId);
  } catch {
    // Ignore storage errors
  }
}

export function applyThemeToDocument(themeId: ThemeId): void {
  document.documentElement.setAttribute('data-theme', themeId);
}
