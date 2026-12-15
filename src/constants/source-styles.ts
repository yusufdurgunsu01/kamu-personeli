export interface SourceVisualStyle {
  color: string;
  icon: string;
}

const DEFAULT_STYLE: SourceVisualStyle = {
  color: '#2563EB',
  icon: '📌',
};

export const SOURCE_STYLES: Record<string, SourceVisualStyle> = {
  all: { color: '#0F2A5F', icon: '🏛️' },
  'kariyer-kapisi': { color: '#2563EB', icon: '💼' },
  osym: { color: '#DC2626', icon: '📝' },
  'resmi-gazete': { color: '#0D9488', icon: '📰' },
  iskur: { color: '#EA580C', icon: '🛠️' },
  bakanliklar: { color: '#7C3AED', icon: '🏢' },
  universiteler: { color: '#0284C7', icon: '🎓' },
  belediyeler: { color: '#16A34A', icon: '🏙️' },
};

export function getSourceStyle(slug: string): SourceVisualStyle {
  return SOURCE_STYLES[slug] ?? DEFAULT_STYLE;
}
